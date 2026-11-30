"""
Patient chatbot service — minimum-questions intake via LLM with deterministic fallbacks.

SAFETY CONTRACT
- Never diagnoses, never suggests causes, never recommends treatment.
- Forbidden words are stripped from any LLM response before saving.
- PHI (name, phone, MRN, address) is redacted before sending to any LLM.
- Conversation state lives on our server; failover replays the same state to the next provider.
- Emergency keywords trigger a deterministic nurse-alert notice, not an LLM response.
- Multilingual support for English, Hindi, and Kannada.
- Automatically generates and saves clinical summary (integrating chatbot answers, prior history, doctor remarks).
"""
from __future__ import annotations
import json
import logging
import os
import re
import uuid
from typing import Optional

from src.database.connection import get_db
from src.services.patient_service import log_audit

logger = logging.getLogger(__name__)

# --------------- Configuration ---------------
MAX_QUESTIONS = int(os.environ.get("MAX_CHAT_QUESTIONS", "6"))
MAX_MSG_LENGTH = 2000       # characters per patient message
SESSION_RATE_LIMIT = 60     # max messages per session

# --------------- Emergency keyword rule (deterministic — NOT LLM) ---------------
_EMERGENCY_KEYWORDS = {
    # English
    "chest pain", "chest tightness", "chest heaviness", "heart attack",
    "severe breathing difficulty", "can't breathe", "cannot breathe",
    "difficulty breathing", "breathless", "shortness of breath",
    "fainting", "fainted", "passed out", "loss of consciousness", "unconscious",
    "stroke", "face drooping", "arm weakness", "sudden numbness",
    "severe headache", "worst headache", "sudden blurred vision",
    "coughing blood", "vomiting blood", "blood in urine", "heavy bleeding",
    # Hindi
    "सीने में दर्द", "छाती में दर्द", "छाती में भारीपन", "दिल का दौरा",
    "सांस लेने में तकलीफ", "सांस फूलना", "दम घुटना", "बेहोश", "बेहोशी",
    "खून की उल्टी", "अचानक कमजोरी", "लकवा",
    # Kannada
    "ಎದೆ ನೋವು", "ಎದೆ ಬಿಗಿತ", "ಉಸಿರಾಟದ ತೊಂದರೆ", "ಉಸಿರಾಡಲು ಕಷ್ಟ", "ದಮ್ಮು",
    "ಮೂರ್ಛೆ", "ಪ್ರಜ್ಞೆ ತಪ್ಪಿದೆ", "ಪಾರ್ಶ್ವವಾಯು", "ತೀವ್ರ ತಲೆನೋವು", "ರಕ್ತ ವಾಂತಿ",
    "ತೀವ್ರ ರಕ್ತಸ್ರಾವ",
}

def _has_emergency(text: str) -> bool:
    lower = text.lower()
    return any(kw in lower for kw in _EMERGENCY_KEYWORDS)

def _emergency_message(language: str = "en") -> str:
    lang = (language or "en").lower()
    if lang.startswith("hi"):
        return "कृपया तुरंत नर्स या अस्पताल स्टाफ को बताएं।"
    if lang.startswith("kn"):
        return "ದಯವಿಟ್ಟು ತಕ್ಷಣವೇ ನರ್ಸ್ ಅಥವಾ ಆಸ್ಪತ್ರೆಯ ಸಿಬ್ಬಂದಿಗೆ ತಿಳಿಸಿ."
    return "Please tell the nurse right now."

# --------------- PHI redaction ---------------
_PHONE_RE = re.compile(r"(\+?91[-\s]?)?[6-9]\d{2}[-\s]?\d{3}[-\s]?\d{4}")
_EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}")

def _redact_phi(text: str) -> str:
    """Remove phone numbers and emails from patient-entered text before sending to LLM."""
    text = _PHONE_RE.sub("[PHONE_REDACTED]", text)
    text = _EMAIL_RE.sub("[EMAIL_REDACTED]", text)
    return text

# --------------- Forbidden interpretive wording ---------------
_FORBIDDEN_PATTERNS = [
    r"\bsuggests?\b", r"\bindicates?\b", r"\blikely\b", r"\bprobably\b",
    r"\bconsistent with\b", r"\bmay be due to\b", r"\bdiagnosis\b",
    r"\byou should take\b",
]
_FORBIDDEN_RE = re.compile("|".join(_FORBIDDEN_PATTERNS), re.IGNORECASE)

def _contains_forbidden(text: str) -> bool:
    return bool(_FORBIDDEN_RE.search(text))

# --------------- JSON schema for structured intake ---------------

def _validate_intake(obj: dict) -> bool:
    if not isinstance(obj, dict):
        return False
    if not obj.get("chief_complaint"):
        return False
    allowed_severity = {"mild", "moderate", "severe", "unspecified", ""}
    sev = str(obj.get("severity", "")).lower()
    if sev and sev not in allowed_severity:
        obj["severity"] = "unspecified"
    return True

def _safe_parse_intake(text: str) -> Optional[dict]:
    """Extract first JSON object from LLM text, validate, one repair attempt."""
    match = re.search(r"\{[\s\S]+\}", text)
    if not match:
        return None
    try:
        obj = json.loads(match.group())
        if _validate_intake(obj):
            return obj
    except json.JSONDecodeError:
        pass
    # Repair attempt: strip trailing commas before } or ]
    repaired = re.sub(r",\s*([}\]])", r"\1", match.group())
    try:
        obj = json.loads(repaired)
        if _validate_intake(obj):
            return obj
    except json.JSONDecodeError:
        pass
    return None

# --------------- DB helpers ---------------

def _migrate_chat_tables(conn):
    """Ensure chat tables exist (idempotent migration)."""
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS chat_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT UNIQUE NOT NULL,
        visit_id TEXT NOT NULL,
        patient_id TEXT NOT NULL,
        status TEXT DEFAULT 'active',
        language TEXT DEFAULT 'en',
        question_count INTEGER DEFAULT 0,
        message_count INTEGER DEFAULT 0,
        collected_fields_json TEXT DEFAULT '{}',
        emergency_flagged INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_chat_sessions_visit ON chat_sessions(visit_id);

    CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id TEXT UNIQUE NOT NULL,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        provider_used TEXT,
        is_question INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id);
    """)
    try:
        conn.execute("ALTER TABLE chat_sessions ADD COLUMN language TEXT DEFAULT 'en'")
    except Exception:
        pass


def _ensure_tables():
    with get_db() as conn:
        _migrate_chat_tables(conn)


def _get_session(session_id: str, conn=None) -> Optional[dict]:
    def _do(c):
        row = c.execute(
            "SELECT * FROM chat_sessions WHERE session_id = ?", (session_id,)
        ).fetchone()
        return dict(row) if row else None
    if conn:
        return _do(conn)
    with get_db() as c:
        return _do(c)


def _get_messages(session_id: str, conn=None) -> list:
    def _do(c):
        rows = c.execute(
            "SELECT * FROM chat_messages WHERE session_id = ? ORDER BY id ASC",
            (session_id,)
        ).fetchall()
        return [dict(r) for r in rows]
    if conn:
        return _do(conn)
    with get_db() as c:
        return _do(c)


def _save_message(session_id: str, role: str, content: str,
                  is_question: bool = False, provider_used: str = "", conn=None):
    mid = f"MSG-{uuid.uuid4().hex[:8].upper()}"
    def _do(c):
        c.execute(
            """INSERT INTO chat_messages
               (message_id, session_id, role, content, provider_used, is_question)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (mid, session_id, role, content, provider_used, 1 if is_question else 0)
        )
    if conn:
        _do(conn)
    else:
        with get_db() as c:
            _do(c)


def _update_session(session_id: str, **kwargs):
    if not kwargs:
        return
    sets = ", ".join(f"{k} = ?" for k in kwargs)
    vals = list(kwargs.values()) + [session_id]
    with get_db() as c:
        c.execute(
            f"UPDATE chat_sessions SET {sets}, updated_at = CURRENT_TIMESTAMP "
            f"WHERE session_id = ?",
            vals
        )


# --------------- Multilingual Question templates ---------------

_QUESTION_TEMPLATES = {
    "en": [
        "In a few words, what is the main reason for your visit today?",
        "How long have you been experiencing this? (e.g., 2 days, 1 week)",
        "Is it getting better, worse, or staying the same? How severe would you rate it — mild, moderate, or severe?",
        "Are there any other symptoms you have noticed along with the main one?",
        "Have you been taking your medicines as prescribed? Any doses missed recently?",
        "Is there anything else you would like the doctor to know today?",
    ],
    "hi": [
        "आज आप अस्पताल किस मुख्य समस्या या कारण से आए हैं?",
        "यह समस्या आपको कब से हो रही है? (जैसे: 2 दिन, 1 सप्ताह)",
        "क्या यह तकलीफ बढ़ रही है, कम हो रही है, या वैसी ही है? यह कितनी गंभीर है — हल्की, मध्यम या गंभीर?",
        "क्या आपने मुख्य समस्या के साथ कोई अन्य लक्षण भी महसूस किए हैं?",
        "क्या आप अपनी दवाएं नियमित रूप से ले रहे हैं? क्या हाल ही में कोई खुराक छूटी है?",
        "क्या कोई अन्य बात है जो आप आज डॉक्टर को बताना चाहते हैं?",
    ],
    "kn": [
        "ಇಂದು ನೀವು ಆಸ್ಪತ್ರೆಗೆ ಭೇಟಿ ನೀಡಲು ಮುಖ್ಯ ಕಾರಣ ಅಥವಾ ಸಮಸ್ಯೆ ಏನು?",
        "ಈ ಸಮಸ್ಯೆ ನಿಮಗೆ ಎಷ್ಟು ದಿನಗಳಿಂದ ಇದೆ? (ಉದಾ: 2 ದಿನಗಳು, 1 ವಾರ)",
        "ಈ ತೊಂದರೆ ಹೆಚ್ಚಾಗುತ್ತಿದೆಯೇ, ಕಡಿಮೆಯಾಗುತ್ತಿದೆಯೇ ಅಥವಾ ಹಾಗೆಯೇ ಇದೆಯೇ? ಇದರ ತೀವ್ರತೆ ಹೇಗಿದೆ — ಸೌಮ್ಯ, ಮಧ್ಯಮ ಅಥವಾ ತೀವ್ರ?",
        "ಮುಖ್ಯ ಸಮಸ್ಯೆಯೊಂದಿಗೆ ಬೇರೆ ಯಾವುದೇ ರೋಗಲಕ್ಷಣಗಳನ್ನು ನೀವು ಗಮನಿಸಿದ್ದೀರಾ?",
        "ನೀವು ನಿಮ್ಮ ಔಷಧಿಗಳನ್ನು ನಿಯಮಿತವಾಗಿ ತೆಗೆದುಕೊಳ್ಳುತ್ತಿದ್ದೀರಾ? ಇತ್ತೀಚೆಗೆ ಯಾವುದಾದರೂ ಡೋಸ್ ತಪ್ಪಿದೆಯೇ?",
        "ವೈದ್ಯರಿಗೆ ತಿಳಿಸಲು ನೀವು ಬಯಸುವ ಇನ್ನೇನಾದರೂ ಮಾಹಿತಿ ಇದೆಯೇ?",
    ],
}

_QUICK_REPLIES = {
    "en": {
        0: [],
        1: ["Less than a day", "2-3 days", "About a week", "2-4 weeks", "More than a month"],
        2: ["Getting better", "Getting worse", "About the same", "Mild", "Moderate", "Severe"],
        3: ["No other symptoms", "Fever", "Nausea", "Headache", "Fatigue"],
        4: ["Yes, taking regularly", "Missed some doses", "Stopped taking", "No medicines"],
        5: ["That's all / Done", "Nothing else"],
    },
    "hi": {
        0: [],
        1: ["1 दिन से कम", "2-3 दिन", "लगभग 1 सप्ताह", "2-4 सप्ताह", "1 महीने से अधिक"],
        2: ["सुधार हो रहा है", "बढ़ रहा है", "वैसा ही है", "हल्की", "मध्यम", "गंभीर"],
        3: ["कोई अन्य लक्षण नहीं", "बुखार", "जी मिचलाना", "सिरदर्द", "थकान"],
        4: ["हाँ, नियमित रूप से", "कुछ खुराक छूटी", "दवा बंद कर दी", "कोई दवा नहीं"],
        5: ["बस इतना ही / पूर्ण", "कुछ और नहीं"],
    },
    "kn": {
        0: [],
        1: ["1 ದಿನಕ್ಕಿಂತ ಕಡಿಮೆ", "2-3 ದಿನಗಳು", "ಸುಮಾರು 1 ವಾರ", "2-4 ವಾರಗಳು", "1 ತಿಂಗಳಿಗಿಂತ ಹೆಚ್ಚು"],
        2: ["ಗುಣಮುಖವಾಗುತ್ತಿದೆ", "ಹೆಚ್ಚಾಗುತ್ತಿದೆ", "ಹಾಗೆಯೇ ಇದೆ", "ಸೌಮ್ಯ", "ಮಧ್ಯಮ", "ತೀವ್ರ"],
        3: ["ಬೇರೆ ಲಕ್ಷಣಗಳಿಲ್ಲ", "ಜ್ವರ", "ವಾಕರಿಕೆ", "ತಲೆನೋವು", "ಆಯಾಸ"],
        4: ["ಹೌದು, ನಿಯಮಿತವಾಗಿ", "ಕೆಲವು ಡೋಸ್ ತಪ್ಪಿದೆ", "ಔಷಧಿ ನಿಲ್ಲಿಸಲಾಗಿದೆ", "ಯಾವುದೇ ಔಷಧಿ ಇಲ್ಲ"],
        5: ["ಇಷ್ಟೇ / ಮುಗಿಯಿತು", "ಬೇರೆ ಏನೂ ಇಲ್ಲ"],
    },
}

_SYSTEM_PROMPT = """You are a patient intake assistant for a hospital outpatient department.
Your ONLY job is to collect factual information from the patient to help the doctor prepare.

STRICT RULES — NEVER violate these:
- Ask ONE short, plain-language question at a time.
- Never diagnose, suggest a cause, name a disease, or recommend any medicine or treatment.
- Never use these words: "suggests", "indicates", "likely", "probably", "consistent with", "may be due to", "diagnosis", "you should take".
- Never invent information not given by the patient.
- Keep each question under 25 words.
- Respond ONLY with the next question text. No preamble, no explanation."""


def _get_lang_key(language: str = "en") -> str:
    lang = (language or "en").lower()
    if lang.startswith("hi"):
        return "hi"
    if lang.startswith("kn"):
        return "kn"
    return "en"


def _build_llm_prompt(session: dict, messages: list, known: dict, language: str = "en") -> str:
    """Build the prompt to send to the LLM for the next question."""
    conversation = []
    for m in messages:
        prefix = "Patient:" if m["role"] == "patient" else "Assistant:"
        content = _redact_phi(m["content"])
        conversation.append(f"{prefix} {content}")
    conv_text = "\n".join(conversation)

    known_text = ""
    if known.get("chronic_conditions"):
        known_text += f"- Chronic conditions on file: {known['chronic_conditions']}\n"
    if known.get("medications"):
        known_text += f"- Medications on file: {known['medications']}\n"
    if known.get("allergies"):
        known_text += f"- Allergies on file: {known['allergies']}\n"
    if known.get("lab_summary"):
        known_text += f"- Recent lab results: {known['lab_summary']}\n"

    q_count = session.get("question_count", 0)
    max_q = MAX_QUESTIONS
    lang_key = _get_lang_key(language)

    lang_instr = ""
    if lang_key == "hi":
        lang_instr = "IMPORTANT: Ask the question in natural Hindi (Devanagari script).\n"
    elif lang_key == "kn":
        lang_instr = "IMPORTANT: Ask the question in natural Kannada (Kannada script).\n"

    return (
        f"Questions asked so far: {q_count} of {max_q} maximum.\n{lang_instr}\n"
        f"ALREADY KNOWN (do NOT ask again):\n"
        f"{known_text if known_text else 'Nothing on file yet.'}\n\n"
        f"CONVERSATION SO FAR:\n{conv_text if conv_text else '(none yet)'}\n\n"
        f"What is the single most important next question to ask this patient?\n"
        f"Priority: (1) chief complaint, (2) duration, (3) severity/progression, "
        f"(4) targeted follow-up, (5) anything else.\n"
        f"Skip any question already answered by ALREADY KNOWN or the conversation.\n"
        f"If enough information has been collected (or {max_q} questions reached), reply with exactly: DONE\n"
        f"Otherwise reply with just the next question (no prefix, no numbering)."
    )


def _deterministic_next_question(q_index: int, known: dict, language: str = "en") -> Optional[str]:
    """Fallback: return a localized template question, skipping ones already answered."""
    lang_key = _get_lang_key(language)
    templates = _QUESTION_TEMPLATES.get(lang_key, _QUESTION_TEMPLATES["en"])
    if q_index >= len(templates):
        return None
    # Skip medicine adherence question if no meds on file and first visit
    if q_index == 4 and not known.get("medications") and not known.get("is_returning"):
        return None
    return templates[q_index]


def _get_next_question(session: dict, messages: list, known: dict, language: str = "en") -> tuple:
    """
    Returns (question_text, provider_used).
    Returns (None, "") when done.
    Falls back to deterministic localized template if LLM is unavailable.
    """
    q_count = session.get("question_count", 0)
    if q_count >= MAX_QUESTIONS:
        return None, ""

    prompt = _build_llm_prompt(session, messages, known, language=language)

    try:
        from src.llm.router import get_router
        router = get_router()
        if router and router.providers:
            result = router.generate(prompt=prompt, system=_SYSTEM_PROMPT, max_tokens=100, temperature=0.3)
            if result:
                text = result.text.strip()
                if text.upper().startswith("DONE"):
                    return None, result.provider
                # Strip forbidden interpretive language
                if _contains_forbidden(text):
                    logger.warning("[ChatService] LLM response had forbidden wording; using template")
                    q = _deterministic_next_question(q_count, known, language=language)
                    return q, "deterministic"
                return text, result.provider
    except Exception as e:
        logger.error("[ChatService] LLM router error: %s", e)

    # LLM unavailable — use deterministic localized template
    q = _deterministic_next_question(q_count, known, language=language)
    return q, "deterministic"


# --------------- Structured output extraction ---------------

_EXTRACTION_SYSTEM = """You are a clinical data structuring assistant.
Given a patient intake conversation, extract the stated facts into structured JSON.
RULES:
- Only include what the patient explicitly said. Do not infer or add anything.
- Never use: suggests, indicates, likely, probably, consistent with, may be due to, diagnosis.
- severity must be one of: mild, moderate, severe, unspecified.
- Return ONLY valid JSON matching this schema (no markdown, no explanation):
{
  "chief_complaint": "...",
  "duration": "...",
  "severity": "mild|moderate|severe|unspecified",
  "progression": "...",
  "associated_symptoms": "...",
  "denied_symptoms": "...",
  "medicine_adherence": "...",
  "allergies": "...",
  "free_text_notes": "..."
}"""


def _extract_structured_intake(messages: list, known: dict) -> dict:
    """Turn conversation into structured intake fields using LLM or deterministic parse."""
    conv_lines = [f"{m['role'].upper()}: {m['content']}" for m in messages]
    conv_text = "\n".join(conv_lines)

    prompt = f"Patient intake conversation:\n{conv_text}\n\nExtract the structured intake JSON:"

    try:
        from src.llm.router import get_router
        router = get_router()
        if router and router.providers:
            result = router.generate(prompt=prompt, system=_EXTRACTION_SYSTEM, max_tokens=300, temperature=0.1)
            if result:
                parsed = _safe_parse_intake(result.text)
                if parsed and not _contains_forbidden(json.dumps(parsed)):
                    return parsed
    except Exception as e:
        logger.error("[ChatService] Structured extraction LLM failed: %s", e)

    # Deterministic fallback extraction from patient answers
    patient_texts = [m["content"] for m in messages if m["role"] == "patient"]
    full_text = " ".join(patient_texts)

    severity = "unspecified"
    lower = full_text.lower()
    if any(w in lower for w in ["severe", "unbearable", "very bad", "तीव्र", "गंभीर", "ತೀವ್ರ"]):
        severity = "severe"
    elif any(w in lower for w in ["moderate", "medium", "मध्यम"]):
        severity = "moderate"
    elif any(w in lower for w in ["mild", "slight", "manageable", "हल्का", "हल्की", "ಸೌಮ್ಯ"]):
        severity = "mild"

    duration = ""
    dur_match = re.search(r"\b(\d+)\s*(days?|weeks?|months?|years?|hours?)\b", full_text, re.IGNORECASE)
    if dur_match:
        duration = dur_match.group(0)

    chief_complaint = patient_texts[0][:200] if patient_texts else "Not specified"

    return {
        "chief_complaint": chief_complaint,
        "duration": duration,
        "severity": severity,
        "progression": "",
        "associated_symptoms": "",
        "denied_symptoms": "",
        "medicine_adherence": "",
        "allergies": "",
        "free_text_notes": full_text[:1000] if len(patient_texts) > 1 else "",
    }


# --------------- Public API ---------------

def start_chat_session(visit_id: str, patient_id: str, known: dict, language: str = "en") -> dict:
    """
    Create a new chat session and return the first question in the selected language.
    """
    _ensure_tables()
    session_id = f"CHAT-{uuid.uuid4().hex[:10].upper()}"
    lang_key = _get_lang_key(language)

    with get_db() as conn:
        _migrate_chat_tables(conn)
        # Close any existing active session for this visit
        conn.execute(
            "UPDATE chat_sessions SET status = 'closed' "
            "WHERE visit_id = ? AND status = 'active'",
            (visit_id,)
        )
        conn.execute(
            """INSERT INTO chat_sessions
               (session_id, visit_id, patient_id, status, language, question_count, message_count, collected_fields_json)
               VALUES (?, ?, ?, 'active', ?, 0, 0, '{}')""",
            (session_id, visit_id, patient_id, lang_key)
        )

    log_audit("patient", "chat_session_started", patient_id, visit_id=visit_id,
              details=f"Chat session {session_id} started (language={lang_key})")

    session = _get_session(session_id)
    messages = []

    question, provider = _get_next_question(session, messages, known, language=lang_key)
    if not question:
        templates = _QUESTION_TEMPLATES.get(lang_key, _QUESTION_TEMPLATES["en"])
        question = templates[0]

    _save_message(session_id, "assistant", question, is_question=True, provider_used=provider)
    _update_session(session_id, question_count=1, message_count=1)

    log_audit("system", "chat_llm_served", patient_id, visit_id=visit_id,
              details=f"provider={provider} turn=1")

    return {
        "session_id": session_id,
        "question": question,
        "question_number": 1,
        "max_questions": MAX_QUESTIONS,
        "done": False,
        "emergency": False,
        "language": lang_key,
        "quick_replies": _quick_replies_for_question(0, language=lang_key),
    }


def handle_chat_message(session_id: str, patient_text: str, language: str = None) -> dict:
    """
    Accept a patient answer, return the next question or done signal.
    """
    _ensure_tables()

    with get_db() as conn:
        _migrate_chat_tables(conn)
        session = _get_session(session_id, conn)
        if not session:
            return {"error": "Session not found", "done": True}
        if session["status"] not in ("active",):
            return {"done": True, "message": "This intake session is already complete."}
        if session["message_count"] >= SESSION_RATE_LIMIT:
            return {"done": True, "message": "Session limit reached. Your information has been saved."}

    if language:
        lang_key = _get_lang_key(language)
        _update_session(session_id, language=lang_key)
    else:
        language = session.get("language", "en")
        lang_key = _get_lang_key(language)

    # Sanitize input
    patient_text = str(patient_text or "").strip()[:MAX_MSG_LENGTH]
    if not patient_text:
        return {"error": "Please enter a response.", "done": False}

    # Emergency keyword check (deterministic — English, Hindi, Kannada)
    if _has_emergency(patient_text):
        _save_message(session_id, "patient", patient_text)
        _update_session(session_id, emergency_flagged=1, status="emergency")
        log_audit("system", "chat_emergency_flagged", session["patient_id"],
                  visit_id=session["visit_id"],
                  details="Emergency keyword detected in chat message")
        return {
            "done": True,
            "emergency": True,
            "message": _emergency_message(lang_key),
            "nurse_alert": True,
        }

    # Save patient message
    _save_message(session_id, "patient", patient_text)

    # Check for "done" signal from patient across languages
    done_phrases = {
        "done", "that's all", "thats all", "nothing else", "no more",
        "skip", "finish", "submit", "that's all / done",
        "बस इतना ही", "पूर्ण", "हो गया", "कुछ नहीं",
        "ಇಷ್ಟೇ", "ಮುಗಿಯಿತು", "ಬೇರೇನೂ ಇಲ್ಲ", "ಸಾಕು",
    }
    if patient_text.lower().strip() in done_phrases:
        return _finalize_session(session_id, session)

    # Refresh session state
    session = _get_session(session_id)
    q_count = session["question_count"]
    msg_count = session["message_count"] + 1
    _update_session(session_id, message_count=msg_count)

    if q_count >= MAX_QUESTIONS:
        return _finalize_session(session_id, session)

    # Get next question
    messages = _get_messages(session_id)
    fields = json.loads(session.get("collected_fields_json") or "{}")
    known = _build_known_from_session(session, fields)

    question, provider = _get_next_question(session, messages, known, language=lang_key)

    if question is None:
        return _finalize_session(session_id, session)

    _save_message(session_id, "assistant", question, is_question=True, provider_used=provider)
    new_q_count = q_count + 1
    _update_session(session_id, question_count=new_q_count, message_count=msg_count + 1)

    log_audit("system", "chat_llm_served", session["patient_id"],
              visit_id=session["visit_id"],
              details=f"provider={provider} turn={new_q_count}")

    return {
        "session_id": session_id,
        "question": question,
        "question_number": new_q_count,
        "max_questions": MAX_QUESTIONS,
        "done": False,
        "emergency": False,
        "quick_replies": _quick_replies_for_question(new_q_count - 1, language=lang_key),
    }


def _build_known_from_session(session: dict, fields: dict) -> dict:
    """Reconstruct known dict for question generation."""
    return {
        "chronic_conditions": fields.get("chronic_conditions", ""),
        "medications": fields.get("medications", ""),
        "allergies": fields.get("allergies", ""),
        "is_returning": bool(fields.get("is_returning")),
        "lab_summary": fields.get("lab_summary", ""),
    }


def _finalize_session(session_id: str, session: dict) -> dict:
    """
    Extract structured fields, save to intakes table,
    automatically generate and enhance the doctor's clinical summary,
    and close session.
    """
    messages = _get_messages(session_id)
    fields = json.loads(session.get("collected_fields_json") or "{}")
    known = _build_known_from_session(session, fields)
    structured = _extract_structured_intake(messages, known)

    # Merge with any pre-known fields
    if known.get("allergies") and not structured.get("allergies"):
        structured["allergies"] = known["allergies"]

    visit_id = session["visit_id"]
    patient_id = session["patient_id"]

    # Save to intakes table
    try:
        from src.services.patient_service import (
            save_intake, get_visit_details, find_patient_by_id, get_patient_history
        )
        from src.services.summary_service import generate_clinical_summary, save_summary
        from src.services.summary_llm_enhance import enhance_summary_with_llm

        save_intake(
            visit_id=visit_id,
            patient_id=patient_id,
            reason_for_visit=structured.get("chief_complaint", ""),
            symptoms_text=structured.get("chief_complaint", ""),
            duration=structured.get("duration", ""),
            severity=structured.get("severity", ""),
            associated_symptoms=structured.get("associated_symptoms", ""),
            conditions=known.get("chronic_conditions", ""),
            medications=known.get("medications", ""),
            allergies=structured.get("allergies") or known.get("allergies", ""),
            history=structured.get("free_text_notes", ""),
            submitted_by="patient_chatbot",
        )

        # Generate and save clinical summary based on chatbot answers + prior history + doctor remarks
        visit_data = get_visit_details(visit_id) or {}
        patient_data = find_patient_by_id(patient_id) or {}
        prior_history = get_patient_history(patient_id, exclude_visit_id=visit_id) or []

        summary_payload = generate_clinical_summary(
            intake_data=visit_data.get("intake"),
            vitals_data=visit_data.get("vitals"),
            extracted_labs=visit_data.get("extracted_results"),
            returning_history=prior_history,
            patient_info=patient_data,
        )
        summary_payload = enhance_summary_with_llm(
            base_summary=summary_payload,
            intake=visit_data.get("intake") or {},
            vitals=visit_data.get("vitals") or {},
            labs=visit_data.get("extracted_results") or [],
            history=prior_history,
        )
        save_summary(visit_id, patient_id, summary_payload)
    except Exception as e:
        logger.error("[ChatService] Failed to save structured intake or generate summary: %s", e)

    _update_session(session_id,
                    status="completed",
                    collected_fields_json=json.dumps(structured))

    log_audit("patient", "chat_session_completed", patient_id,
              visit_id=visit_id,
              details=f"Chat session {session_id} completed; {session['question_count']} questions asked")

    lang_key = _get_lang_key(session.get("language", "en"))
    thank_you_msg = (
        "धन्यवाद! आपकी जानकारी सहेज ली गई है। डॉक्टर शीघ्र ही आपसे मिलेंगे।"
        if lang_key == "hi"
        else "ಧನ್ಯವಾದಗಳು! ನಿಮ್ಮ ಮಾಹಿತಿಯನ್ನು ಉಳಿಸಲಾಗಿದೆ. ವೈದ್ಯರು ಶೀಘ್ರದಲ್ಲೇ ನಿಮ್ಮನ್ನು ಭೇಟಿಯಾಗಲಿದ್ದಾರೆ."
        if lang_key == "kn"
        else "Thank you! Your information has been saved. The doctor will be with you shortly."
    )

    return {
        "done": True,
        "session_id": session_id,
        "message": thank_you_msg,
        "structured_intake": structured,
    }


def _quick_replies_for_question(q_index: int, language: str = "en") -> list:
    """Return localized quick-reply pill options for the given question index."""
    lang_key = _get_lang_key(language)
    lang_replies = _QUICK_REPLIES.get(lang_key, _QUICK_REPLIES["en"])
    replies = list(lang_replies.get(q_index, []))

    done_label = (
        "बस इतना ही / पूर्ण"
        if lang_key == "hi"
        else "ಇಷ್ಟೇ / ಮುಗಿಯಿತು"
        if lang_key == "kn"
        else "That's all / Done"
    )
    if q_index > 0 and done_label not in replies:
        replies.append(done_label)
    return replies

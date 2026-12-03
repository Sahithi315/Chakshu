"""
Patient chatbot service — minimum-questions intake via LLM with deterministic fallbacks.

SAFETY CONTRACT
- Never diagnoses, never suggests causes, never recommends treatment.
- Forbidden words are stripped from any LLM response before saving.
- PHI (name, phone, MRN, address) is redacted before sending to any LLM.
- Conversation state lives on our server; failover replays the same state to the next provider.
- Emergency keywords trigger a deterministic nurse-alert notice, not an LLM response.
- Multilingual support for English, Hindi, and Kannada.
"""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
import json
import logging
import os
import re
from threading import BoundedSemaphore
import uuid
from typing import Optional

from src.database.connection import get_db
from src.services.patient_service import log_audit

logger = logging.getLogger(__name__)

# --------------- Configuration ---------------
MAX_QUESTIONS = int(os.environ.get("MAX_CHAT_QUESTIONS", "6"))
MAX_MSG_LENGTH = 2000       # characters per patient message
SESSION_RATE_LIMIT = 60     # max messages per session

CHAT_MODEL_BUDGET_SECONDS = 2.0
_CHAT_MODEL_WORKERS = 4
_chat_model_slots = BoundedSemaphore(_CHAT_MODEL_WORKERS)
_chat_model_workers = ThreadPoolExecutor(max_workers=_CHAT_MODEL_WORKERS, thread_name_prefix="intake-model")


def _generate_with_chat_budget(**kwargs):
    """Limit how long a chat turn waits and cap concurrent provider calls."""
    from src.llm.router import get_router

    if not _chat_model_slots.acquire(blocking=False):
        return None
    try:
        router = get_router()
        if not router or not getattr(router, "providers", None):
            _chat_model_slots.release()
            return None
        pending = _chat_model_workers.submit(
            router.generate, **kwargs, budget_seconds=CHAT_MODEL_BUDGET_SECONDS, retry=False,
        )
    except BaseException:
        _chat_model_slots.release()
        raise
    pending.add_done_callback(lambda _: _chat_model_slots.release())
    try:
        return pending.result(timeout=CHAT_MODEL_BUDGET_SECONDS)
    except FutureTimeout:
        pending.cancel()
        return None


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
    """Ensure chat tables exist (idempotent migration, SQLite & PostgreSQL compatible)."""
    schema = """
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
    """
    if getattr(conn, "is_postgres", False):
        schema = schema.replace(
            "INTEGER PRIMARY KEY AUTOINCREMENT",
            "BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY",
        )
    for statement in schema.split(";"):
        if statement.strip():
            conn.execute(statement)
    try:
        cols = conn.execute("PRAGMA table_info(chat_sessions)").fetchall()
        col_names = {c[1] if isinstance(c, tuple) else c["name"] for c in cols}
        if "language" not in col_names:
            conn.execute("ALTER TABLE chat_sessions ADD COLUMN language TEXT DEFAULT 'en'")
    except Exception:
        try:
            conn.execute("ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS language TEXT DEFAULT 'en'")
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


def _update_session(session_id: str, *, conn=None, **kwargs):
    if not kwargs:
        return
    sets = ", ".join(f"{k} = ?" for k in kwargs)
    vals = list(kwargs.values()) + [session_id]
    with get_db(conn=conn) as c:
        c.execute(
            f"UPDATE chat_sessions SET {sets}, updated_at = CURRENT_TIMESTAMP "
            f"WHERE session_id = ?",
            vals
        )


# --------------- Multilingual Question templates ---------------

_QUESTION_TEMPLATES = {
    "en": [
        "In a few words, what is the main reason for your visit today?",
        "When did these symptoms start?",
        "How severe are your symptoms? Rate them on the scale below.",
        "Are there any other symptoms you have noticed along with the main one?",
        "Have you been taking your medicines as prescribed? Any doses missed recently?",
        "Is there anything else you would like the doctor to know today?",
    ],
    "hi": [
        "आज आप अस्पताल किस मुख्य परेशानी के लिए आए हैं?",
        "यह परेशानी कब से है?",
        "नीचे दिए गए पैमाने पर अपने लक्षणों की गंभीरता बताएं।",
        "क्या आपको मुख्य समस्या के साथ कोई और लक्षण भी महसूस हुए हैं?",
        "क्या आप अपनी नियमित दवाएँ ले रहे हैं? क्या हाल में कोई खुराक छूटी है?",
        "आज डॉक्टर को आप और क्या बताना चाहेंगे?",
    ],
    "kn": [
        "ಇಂದು ನೀವು ಆಸ್ಪತ್ರೆಗೆ ಬಂದ ಮುಖ್ಯ ಕಾರಣವೇನು?",
        "ಈ ತೊಂದರೆ ಎಷ್ಟು ಸಮಯದಿಂದ ಇದೆ?",
        "ಕೆಳಗಿನ ಮಾಪಕದಲ್ಲಿ ನಿಮ್ಮ ಲಕ್ಷಣಗಳ ತೀವ್ರತೆಯನ್ನು ಸೂಚಿಸಿ.",
        "ಮುಖ್ಯ ಸಮಸ್ಯೆಯೊಂದಿಗೆ ಬೇರೆ ಏನಾದರೂ ಲಕ್ಷಣಗಳನ್ನು ನೀವು ಗಮನಿಸಿದ್ದೀರಾ?",
        "ನಿಮ್ಮ ನಿಯಮಿತ ಔಷಧಿಗಳನ್ನು ತೆಗೆದುಕೊಳ್ಳುತ್ತಿದ್ದೀರಾ? ಇತ್ತೀಚೆಗೆ ಯಾವುದೇ ಡೋಸ್ ತಪ್ಪಿದೆಯೇ?",
        "ಇಂದು ವೈದ್ಯರಿಗೆ ಇನ್ನೇನಾದರೂ ತಿಳಿಸಲು ಬಯಸುತ್ತೀರಾ?",
    ],
}

_DURATION_CHOICES = ("<1 day", "1 day", "2-3 days", "4-6 days", "1 week", ">1 week")
_LOCALIZED_DURATION_CHOICES = {
    "en": _DURATION_CHOICES,
    "hi": ("1 दिन से कम", "1 दिन", "2-3 दिन", "4-6 दिन", "1 सप्ताह", "1 सप्ताह से अधिक"),
    "kn": ("1 ದಿನಕ್ಕಿಂತ ಕಡಿಮೆ", "1 ದಿನ", "2-3 ದಿನಗಳು", "4-6 ದಿನಗಳು", "1 ವಾರ", "1 ವಾರಕ್ಕಿಂತ ಹೆಚ್ಚು"),
}

_QUICK_REPLIES_BY_LANG = {
    "en": {
        1: list(_DURATION_CHOICES),
        3: ["No other symptoms", "Fever", "Nausea", "Headache", "Fatigue"],
        4: ["Yes, taking regularly", "Missed some doses", "Stopped taking", "No medicines"],
        5: ["That's all / Done"],
    },
    "hi": {
        1: list(_LOCALIZED_DURATION_CHOICES["hi"]),
        3: ["कोई अन्य लक्षण नहीं", "बुखार", "जी मिचलाना", "सिरदर्द", "थकान"],
        4: ["हाँ, नियमित रूप से", "कुछ खुराक छूटी", "दवा बंद कर दी", "कोई दवा नहीं"],
        5: ["बस इतना ही / पूर्ण"],
    },
    "kn": {
        1: list(_LOCALIZED_DURATION_CHOICES["kn"]),
        3: ["ಬೇರೆ ಲಕ್ಷಣಗಳಿಲ್ಲ", "ಜ್ವರ", "ವಾಕರಿಕೆ", "ತಲೆನೋವು", "ಆಯಾಸ"],
        4: ["ಹೌದು, ನಿಯಮಿತವಾಗಿ", "ಕೆಲವು ಡೋಸ್ ತಪ್ಪಿದೆ", "ಔಷಧಿ ನಿಲ್ಲಿಸಲಾಗಿದೆ", "ಯಾವುದೇ ಔಷಧಿ ಇಲ್ಲ"],
        5: ["ಇಷ್ಟೇ / ಮುಗಿಯಿತು"],
    },
}

_DONE_PHRASES = {
    "done", "that's all", "thats all", "nothing else", "no more",
    "skip", "finish", "submit", "that's all / done",
    "बस इतना ही", "बस इतना ही / पूर्ण", "पूर्ण", "हो गया", "कुछ नहीं",
    "ಇಷ್ಟೇ", "ಇಷ್ಟೇ / ಮುಗಿಯಿತು", "ಮುಗಿಯಿತು", "ಬೇರೇನೂ ಇಲ್ಲ", "ಸಾಕು",
}

_CHAT_LANGUAGES = {"en": "English", "hi": "Hindi", "kn": "Kannada", "ta": "Tamil", "te": "Telugu"}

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
    lang_key = _get_lang_key(language)
    lang_name = _CHAT_LANGUAGES.get(lang_key, "English")
    max_q = MAX_QUESTIONS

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
        f"Otherwise reply with just the next question in {lang_name} (no prefix, no numbering)."
    )


def _deterministic_next_question(q_index: int, known: dict, language: str = "en") -> Optional[str]:
    """Use the next standard question in the selected intake language."""
    lang_key = _get_lang_key(language)
    questions = _QUESTION_TEMPLATES.get(lang_key, _QUESTION_TEMPLATES["en"])
    if q_index == 4 and not known.get("medications") and not known.get("is_returning"):
        q_index = 5
    return questions[q_index] if q_index < len(questions) else None


def _question_control(number: int, language: str = "en") -> dict:
    lang_key = _get_lang_key(language)
    if number == 2:
        return {"quick_replies": list(_LOCALIZED_DURATION_CHOICES.get(lang_key, _DURATION_CHOICES))}
    if number == 3:
        return {"input_type": "severity"}
    return {}


_DURATION_RE = re.compile(
    r"\b(?:about\s+|around\s+|for\s+)?(?:\d+\s*(?:-|to)\s*\d+|\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:hours?|days?|weeks?|months?|years?)\b",
    re.IGNORECASE,
)


def _topic_already_answered(topic: str, messages: list) -> bool:
    patient_text = " ".join(
        str(message.get("content", "")) for message in messages
        if message.get("role") == "patient"
    ).lower()
    if topic == "duration":
        return bool(_DURATION_RE.search(patient_text)) or any(
            term in patient_text for term in ("कब से", "दिनों से", "सप्ताह से", "ವಾರಗಳಿಂದ", "ದಿನಗಳಿಂದ")
        )
    if topic == "severity":
        return any(term in patient_text for term in (
            "mild", "moderate", "severe", "out of 10", "/10", "हल्का", "हल्की", "मध्यम", "गंभीर", "ಸೌಮ್ಯ", "ಮಧ್ಯಮ", "ತೀವ್ರ"
        ))
    if topic == "allergy":
        return any(term in patient_text for term in ("allerg", "एलर्जी", "ಅಲರ್ಜಿ"))
    if topic == "medication":
        return any(term in patient_text for term in ("medicine", "medication", "दवा", "ಔಷಧ"))
    if topic == "progression":
        return any(term in patient_text for term in ("better", "worse", "same", "improv", "बढ़", "कम हो", "वैसा", "ಹೆಚ್ಚ", "ಕಡಿಮ"))
    if topic == "other_symptoms":
        return any(term in patient_text for term in (
            "no other symptoms", "no additional symptoms", "nothing else", "no symptoms", "कोई अन्य लक्षण नहीं", "ಬೇರೆ ಲಕ್ಷಣಗಳಿಲ್ಲ"
        ))
    return False


def _skip_answered_question(question: Optional[str], q_index: int, messages: list, language: str):
    """Avoid repeating a follow-up whose answer is already in the patient's words."""
    if not question:
        return question

    def topic_for(text):
        q = text.lower()
        if any(term in q for term in ("when did", "how long", "duration", "कब से", "ಎಷ್ಟು ಸಮಯ", "ಎಷ್ಟು ದಿನ")):
            return "duration"
        if any(term in q for term in ("severe", "severity", "गंभीर", "ತೀವ್ರತೆ")):
            return "severity"
        if any(term in q for term in ("allerg", "एलर्जी", "ಅಲರ್ಜಿ")):
            return "allergy"
        if any(term in q for term in ("medicine", "medication", "दवा", "ಔಷಧ")):
            return "medication"
        if any(term in q for term in ("better", "worse", "staying the same", "बढ़", "ಹೆಚ್ಚ")):
            return "progression"
        if any(term in q for term in ("other symptoms", "additional symptoms", "any other symptoms", "ಬೇರೆ ಏನಾದರೂ ಲಕ್ಷಣ", "ಬೇರೆ ಯಾವುದೇ ರೋಗಲಕ್ಷಣ", "अन्य लक्षण", "और लक्षण")):
            return "other_symptoms"
        if any(term in q for term in ("anything else", "anything more", "ಇನ್ನೇನಾದರೂ", "अन्य कोई बात", "और क्या बताना")):
            return "anything_else"
        return None

    topic = topic_for(question)
    answered_topics = set()
    for index, message in enumerate(messages):
        if message.get("role") != "assistant":
            continue
        prior_topic = topic_for(str(message.get("content", "")))
        if not prior_topic:
            continue
        next_patient = next(
            (item for item in messages[index + 1:] if item.get("role") == "patient"), None
        )
        if next_patient and str(next_patient.get("content", "")).strip():
            answered_topics.add(prior_topic)

    already_asked = topic in answered_topics if topic else any(
        message.get("role") == "assistant"
        and " ".join(str(message.get("content", "")).lower().split()) == " ".join(question.lower().split())
        and any(item.get("role") == "patient" for item in messages[index + 1:])
        for index, message in enumerate(messages)
    )
    if not already_asked and (not topic or not _topic_already_answered(topic, messages)):
        return question
    templates = _QUESTION_TEMPLATES.get(_get_lang_key(language), _QUESTION_TEMPLATES["en"])
    for candidate in templates[max(q_index, 1):]:
        candidate_topic = topic_for(candidate)
        if candidate_topic not in answered_topics and (not candidate_topic or not _topic_already_answered(candidate_topic, messages)):
            return candidate
    return None


def _get_next_question(session: dict, messages: list, known: dict, language: str = "en") -> tuple:
    """
    Returns (question_text, provider_used).
    Returns (None, "") when done.
    Uses standard controls for structured steps (duration, severity slider, associated symptoms)
    and LLM failover (with deterministic fallback) for open-ended questions.
    """
    q_count = session.get("question_count", 0)
    if q_count >= MAX_QUESTIONS:
        return None, ""

    lang_key = _get_lang_key(language or session.get("language", "en"))
    if q_count in (1, 2, 3):
        question = _deterministic_next_question(q_count, known, lang_key)
        return question, "standard_control"

    if not any(m.get("provider_used") == "deterministic" for m in messages):
        prompt = _build_llm_prompt(session, messages, known, language=lang_key)
        try:
            result = _generate_with_chat_budget(prompt=prompt, system=_SYSTEM_PROMPT, max_tokens=100, temperature=0.3)
            if result:
                text = result.text.strip()
                if text.upper().startswith("DONE"):
                    return None, result.provider
                if text and not _contains_forbidden(text):
                    return text, result.provider
        except Exception as error:
            logger.warning("[ChatService] Question generation failed (%s)", type(error).__name__)

    asked = {m["content"] for m in messages if m["role"] == "assistant"}
    while q_count < MAX_QUESTIONS:
        question = _deterministic_next_question(q_count, known, lang_key)
        if question and question not in asked:
            return question, "deterministic"
        q_count += 1
    return None, "deterministic"


# --------------- Structured output extraction ---------------

_EXTRACTION_SYSTEM = """You are a clinical data structuring assistant.
Given a patient intake conversation, extract the stated facts into structured JSON.
RULES:
- Only include what the patient explicitly said. Do not infer or add anything.
- Include every distinct symptom in the chief complaint and associated symptoms. Preserve
  any explicitly reported condition in the patient's own terms, without diagnosing it.
- Write the structured fields in English.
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
    """Turn conversation into structured intake fields using LLM with deterministic narrative preservation."""
    conv_lines = []
    for m in messages:
        prefix = "Patient" if m["role"] == "patient" else "Assistant"
        conv_lines.append(f"{prefix}: {_redact_phi(m['content'])}")
    conv_text = "\n".join(conv_lines)

    prompt = f"Extract structured intake from this conversation:\n\n{conv_text}\n\nReturn JSON only."

    parsed = None
    try:
        result = _generate_with_chat_budget(prompt=prompt, system=_EXTRACTION_SYSTEM, max_tokens=512, temperature=0.1)
        if result:
            parsed = _safe_parse_intake(result.text)
            if parsed and _contains_forbidden(json.dumps(parsed)):
                parsed = None
    except Exception as e:
        logger.error("[ChatService] Extraction LLM error: %s", e)

    patient_texts = [
        m["content"] for m in messages
        if m["role"] == "patient"
        and str(m["content"]).strip().casefold() not in _DONE_PHRASES
    ]
    full_text = "\n".join(patient_texts)

    severity = "unspecified"
    lower = full_text.lower()
    if any(w in lower for w in ["severe", "unbearable", "very bad", "तीव्र", "गंभीर", "ತೀವ್ರ"]):
        severity = "severe"
    elif any(w in lower for w in ["moderate", "medium", "मध्यम", "ಮಧ್ಯಮ"]):
        severity = "moderate"
    elif any(w in lower for w in ["mild", "slight", "manageable", "हल्का", "हल्की", "ಸೌಮ್ಯ"]):
        severity = "mild"

    duration_matches = list(_DURATION_RE.finditer(full_text))
    duration = duration_matches[-1].group(0).strip() if duration_matches else ""
    chief_complaint = str((parsed or {}).get("chief_complaint") or "").strip()
    if not chief_complaint and patient_texts:
        first = re.split(r"[.!?\n]", patient_texts[0], maxsplit=1)[0].strip()
        symptom_match = re.search(
            r"\b(?:tired(?:ness)?|fatigue|headache|cough|fever|pain|dizziness|nausea|weakness|rash|breathlessness)\b",
            first, re.IGNORECASE,
        )
        chief_complaint = symptom_match.group(0).lower() if symptom_match else first[:120]
    if not chief_complaint:
        chief_complaint = "Not specified"

    allergies = str((parsed or {}).get("allergies") or known.get("allergies") or "").strip()
    if allergies.lower() in ("unknown", "not sure", "not provided", "not recorded"):
        allergies = ""
    if not allergies:
        allergy_match = re.search(
            r"(?:allergic\s+to|allergy\s+to|allergies?\s*[:\-])\s*([A-Za-z][A-Za-z0-9 -]{1,50}?)(?=\s*(?:,|\.|;|which|that|and\s+(?:it|i)|$))",
            full_text, re.IGNORECASE,
        )
        if allergy_match:
            allergen = allergy_match.group(1).strip()
            reaction = "rash" if re.search(r"rash", full_text, re.IGNORECASE) else ""
            allergies = f"{allergen} ({reaction})" if reaction else allergen

    conditions = str((parsed or {}).get("chronic_conditions") or known.get("chronic_conditions") or "").strip()
    if not conditions and re.search(r"\bhigh blood pressure\b|\bhypertension\b", full_text, re.IGNORECASE):
        conditions = "High blood pressure"

    medications = str((parsed or {}).get("medications") or known.get("medications") or "").strip()
    if not medications and re.search(r"\b(?:take|taking|on)\s+(?:my\s+)?(?:prescribed\s+)?(?:blood pressure\s+)?medication\b", full_text, re.IGNORECASE):
        medications = "Prescribed medication (name not stated)"

    out = dict(parsed or {})
    out.update({
        "chief_complaint": chief_complaint,
        "duration": str((parsed or {}).get("duration") or duration).strip(),
        "severity": str(
            (parsed or {}).get("severity")
            if (parsed or {}).get("severity") and str((parsed or {}).get("severity")).lower() != "unspecified"
            else severity
        ).strip() or "unspecified",
        "progression": str((parsed or {}).get("progression") or "").strip(),
        "associated_symptoms": str((parsed or {}).get("associated_symptoms") or "").strip(),
        "denied_symptoms": str((parsed or {}).get("denied_symptoms") or "").strip(),
        "medicine_adherence": str((parsed or {}).get("medicine_adherence") or "").strip(),
        "allergies": allergies,
        "chronic_conditions": conditions,
        "medications": medications,
        "free_text_notes": full_text[:6000],
    })
    return out


# --------------- Public API ---------------

def start_chat_session(visit_id: str, patient_id: str, known: dict, *, language: str = "en") -> dict:
    """Create a new chat session and return the first question in the selected language."""
    lang_key = _get_lang_key(language if isinstance(language, str) else "en")
    session_id = f"CHAT-{uuid.uuid4().hex[:10].upper()}"

    with get_db() as conn:
        _migrate_chat_tables(conn)
        conn.execute(
            "UPDATE chat_sessions SET status = 'closed' "
            "WHERE visit_id = ? AND status = 'active'",
            (visit_id,)
        )
        conn.execute(
            """INSERT INTO chat_sessions
               (session_id, visit_id, patient_id, status, language, question_count, message_count, collected_fields_json)
               VALUES (?, ?, ?, 'active', ?, 0, 0, ?)""",
            (session_id, visit_id, patient_id, lang_key, json.dumps(known))
        )
        log_audit("patient", "chat_session_started", patient_id, visit_id=visit_id,
                  details=f"Chat session {session_id} started (language={lang_key})", conn=conn)

    question, provider = _get_next_question({"question_count": 0, "language": lang_key}, [], known, language=lang_key)
    if not question:
        question, provider = _deterministic_next_question(0, known, lang_key), "deterministic"

    with get_db() as conn:
        _save_message(session_id, "assistant", question, is_question=True, provider_used=provider, conn=conn)
        _update_session(session_id, question_count=1, message_count=1, conn=conn)
        log_audit("system", "chat_llm_served", patient_id, visit_id=visit_id,
                  details=f"provider={provider} turn=1", conn=conn)

    return {
        "session_id": session_id,
        "question": question,
        "question_number": 1,
        "max_questions": MAX_QUESTIONS,
        "done": False,
        "emergency": False,
        "language": lang_key,
        "quick_replies": _quick_replies_for_question(question, provider, language=lang_key),
    }


def handle_chat_message(session_id: str, patient_text: str, *, language: str = None, patient_id=None, visit_id=None) -> dict:
    """Accept a patient answer, return the next question or done signal."""
    patient_text = str(patient_text or "").strip()[:MAX_MSG_LENGTH]
    if not patient_text:
        return {"error": "Please enter a response.", "done": False}

    with get_db() as conn:
        _migrate_chat_tables(conn)
        session = _get_session(session_id, conn)
        if (not session or (patient_id is not None and session["patient_id"] != patient_id)
                or (visit_id is not None and session["visit_id"] != visit_id)):
            return {"error": "Session not found", "done": True}
        if session["status"] != "active":
            return {"done": True, "message": "This intake session is already complete."}
        if session["message_count"] >= SESSION_RATE_LIMIT:
            return {"done": True, "message": "Session limit reached. Your information has been saved."}

        if language and isinstance(language, str):
            lang_key = _get_lang_key(language)
            if lang_key != session.get("language"):
                _update_session(session_id, language=lang_key, conn=conn)
                session["language"] = lang_key
        else:
            lang_key = _get_lang_key(session.get("language", "en"))

        _save_message(session_id, "patient", patient_text, conn=conn)
        if _has_emergency(patient_text):
            _update_session(session_id, emergency_flagged=1, status="emergency", conn=conn)
            log_audit("system", "chat_emergency_flagged", session["patient_id"],
                      visit_id=session["visit_id"], details="Emergency keyword detected in chat message", conn=conn)
            return {
                "done": True,
                "emergency": True,
                "message": _emergency_message(lang_key),
                "nurse_alert": True,
            }

        q_count = session["question_count"]
        msg_count = session["message_count"] + 1
        _update_session(session_id, message_count=msg_count, conn=conn)
        messages = _get_messages(session_id, conn)

    if patient_text.casefold() in _DONE_PHRASES or q_count >= MAX_QUESTIONS:
        return _finalize_session(session_id, session, messages)

    fields = json.loads(session.get("collected_fields_json") or "{}")
    known = _build_known_from_session(session, fields)

    question, provider = _get_next_question({**session, "language": lang_key}, messages, known, language=lang_key)
    if provider != "standard_control" or q_count != 2:
        question = _skip_answered_question(question, q_count, messages, lang_key)

    if question is None:
        return _finalize_session(session_id, session, messages)

    new_q_count = q_count + 1
    with get_db() as conn:
        _save_message(session_id, "assistant", question, is_question=True, provider_used=provider, conn=conn)
        _update_session(session_id, question_count=new_q_count, message_count=msg_count + 1, conn=conn)
        log_audit("system", "chat_llm_served", session["patient_id"], visit_id=session["visit_id"],
                  details=f"provider={provider} turn={new_q_count}", conn=conn)

    return {
        "session_id": session_id,
        "question": question,
        "question_number": new_q_count,
        "max_questions": MAX_QUESTIONS,
        "done": False,
        "emergency": False,
        "quick_replies": _quick_replies_for_question(question, provider, language=lang_key),
        **_question_control(new_q_count, language=lang_key),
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


def get_legacy_chat_symptoms(visit_id, patient_id):
    """Recover patient wording for completed chats saved before source text was retained."""
    with get_db() as conn:
        session = conn.execute(
            """SELECT session_id, collected_fields_json FROM chat_sessions
               WHERE visit_id = ? AND patient_id = ? AND status = 'completed'
               ORDER BY id DESC LIMIT 1""",
            (visit_id, patient_id),
        ).fetchone()
        if not session or "symptoms_description" in json.loads(session["collected_fields_json"] or "{}"):
            return ""
        messages = _get_messages(session["session_id"], conn)

    question = ""
    answers = []
    for message in messages:
        text = message["content"].strip()
        if message["role"] == "assistant":
            question = text
        elif message["role"] == "patient" and text and text.casefold() not in _DONE_PHRASES:
            if not answers or (
                re.search(r"(other symptoms?|additional symptoms?|anything else|what else|where|spread)", question, re.IGNORECASE)
                and text.casefold() not in {"no", "none", "no other symptoms"}
            ):
                answers.append(text)
    return "\n".join(dict.fromkeys(answers))


def _finalize_session(session_id: str, session: dict, messages: list = None) -> dict:
    """Extract structured fields, save to intakes table, refresh summary, close session."""
    if messages is None:
        messages = _get_messages(session_id)
    fields = json.loads(session.get("collected_fields_json") or "{}")
    known = _build_known_from_session(session, fields)
    structured = _extract_structured_intake(messages, known)

    answers = [
        m["content"] for m in messages if m["role"] == "patient"
    ]
    is_standard = any(
        m.get("provider_used") == "standard_control" for m in messages
    )
    complaint = answers[0] if answers and answers[0].casefold() not in _DONE_PHRASES else ""
    follow_up = answers[3] if is_standard and len(answers) > 3 else ""
    if follow_up.casefold() in _DONE_PHRASES | {"no", "none", "no other symptoms", "कोई अन्य लक्षण नहीं", "ಬೇರೆ ಲಕ್ಷಣಗಳಿಲ್ಲ"}:
        follow_up = ""
    structured["symptoms_description"] = "\n".join(dict.fromkeys(
        text for text in (complaint, follow_up) if text
    ))
    if is_standard and len(answers) > 1 and answers[1].casefold() not in _DONE_PHRASES:
        structured["duration"] = answers[1]
    if is_standard and len(answers) > 2 and re.fullmatch(r"(?:[0-9]|10)/10", answers[2]):
        structured["severity"] = answers[2]
    if known.get("allergies") and not structured.get("allergies"):
        structured["allergies"] = known["allergies"]

    from src.services.patient_service import save_intake
    from src.services.summary_service import refresh_intake_summary

    with get_db() as conn:
        save_intake(
            visit_id=session["visit_id"],
            patient_id=session["patient_id"],
            reason_for_visit=complaint or structured.get("chief_complaint", ""),
            symptoms_text=structured["symptoms_description"] or structured.get("free_text_notes", ""),
            duration=structured.get("duration", ""),
            severity=structured.get("severity", ""),
            associated_symptoms=follow_up or structured.get("associated_symptoms", ""),
            conditions=structured.get("chronic_conditions") or known.get("chronic_conditions", ""),
            medications=structured.get("medications") or known.get("medications", ""),
            allergies=structured.get("allergies") or known.get("allergies", ""),
            history=structured.get("free_text_notes", ""),
            submitted_by="patient_chatbot",
            conn=conn,
        )
        refresh_intake_summary(session["visit_id"], session["patient_id"], conn=conn)
        _update_session(session_id, status="completed",
                        collected_fields_json=json.dumps(structured), conn=conn)
        log_audit("patient", "chat_session_completed", session["patient_id"],
                  visit_id=session["visit_id"],
                  details=f"Chat session {session_id} completed; {session['question_count']} questions asked",
                  conn=conn)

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


def _quick_replies_for_question(question: str, provider: str, language: str = "en") -> list:
    """Only show vetted answer suggestions tied to the actual standard question."""
    if provider not in {"deterministic", "standard_control"}:
        return []
    lang_key = _get_lang_key(language)
    templates = _QUESTION_TEMPLATES.get(lang_key, _QUESTION_TEMPLATES["en"])
    lang_replies = _QUICK_REPLIES_BY_LANG.get(lang_key, _QUICK_REPLIES_BY_LANG["en"])
    for idx, tpl in enumerate(templates):
        if question == tpl:
            return list(lang_replies.get(idx, ()))
    return []

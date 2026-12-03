"""Pre-consultation clinical summary generator with single-card 10-15s brief matching clinical PRD design."""
from datetime import datetime
import json
import re
from src.database.connection import get_db
from src.services.clinical_text import clean_clinical_entry
from src.services.patient_service import get_patient_history, log_audit


_TEMPORAL_STOP_WORDS = {
    "and", "the", "with", "from", "this", "that", "these", "those", "patient", "visit", "today",
    "since", "have", "has", "had", "having", "been", "being", "am", "is", "are", "was", "were",
    "does", "did", "doing", "reported", "reports", "complaint", "symptom", "symptoms", "follow", "check", "for",
    "day", "days", "week", "weeks", "month", "months", "hour", "hours", "mild",
    "moderate", "severe", "less", "than", "sensation", "current", "ongoing"
}

_TEMPORAL_ALIASES = {
    "vomit": "vomiting", "vomited": "vomiting", "vomiting": "vomiting", "emesis": "vomiting",
    "nauseous": "nausea", "nauseated": "nausea", "breathless": "breathlessness",
    "dyspnea": "breathlessness", "headaches": "headache", "coughing": "cough",
    "tingling": "tingling", "tingle": "tingling", "numb": "numbness", "numbness": "numbness"
}


def _temporal_keywords(text):
    words = re.findall(r"[a-zA-Z]+", str(text or "").lower())
    normalized = []
    for word in words:
        word = _TEMPORAL_ALIASES.get(word, word)
        if word.endswith("s") and len(word) > 5 and word not in {"diabetes", "breathlessness"}:
            word = word[:-1]
        if len(word) >= 4 and word not in _TEMPORAL_STOP_WORDS:
            normalized.append(word)
    return set(normalized)


def _duration_hours(value):
    text = str(value or "").strip().lower()
    if not text:
        return None
    number_match = re.search(r"(\d+(?:\.\d+)?)", text)
    word_numbers = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6}
    amount = float(number_match.group(1)) if number_match else next((n for word, n in word_numbers.items() if word in text), None)
    if amount is None:
        return None
    multiplier = 1 if "hour" in text else 24 if "day" in text else 168 if "week" in text else 720 if "month" in text else None
    if multiplier is None:
        return None
    hours = amount * multiplier
    return hours * 0.75 if "less than" in text else hours


def build_temporal_reasoning(intake_data, vitals_data=None, returning_history=None):
    """Compare current evidence with prior visits without producing a diagnosis."""
    intake = intake_data or {}
    vitals = vitals_data or {}
    history = returning_history or []
    current_text = " ".join(str(intake.get(key) or "") for key in (
        "reason_for_visit", "symptoms_text", "associated_symptoms"
    ))
    current_terms = _temporal_keywords(current_text)

    result = {
        "status": "no_prior_visits" if not history else "no_related_presentation",
        "headline": "No earlier hospital visit is available for comparison." if not history else "No similar symptom wording was found in earlier visits.",
        "evidence_terms": [],
        "similar_visit": None,
        "changes": [],
        "vital_trends": []
    }

    candidates = []
    for index, prior in enumerate(history):
        prior_intake = prior.get("intake") or {}
        prior_text = " ".join(str(prior_intake.get(key) or "") for key in (
            "reason_for_visit", "symptoms_text", "associated_symptoms"
        ))
        overlap = sorted(current_terms & _temporal_keywords(prior_text))
        if overlap:
            candidates.append((len(overlap), -index, overlap, prior, prior_intake))

    if not candidates:
        documented_history = str(intake.get("previous_history") or "").strip()
        if documented_history:
            result["changes"].append(documented_history)
        return result

    _, _, overlap, prior, prior_intake = max(candidates, key=lambda candidate: (candidate[0], candidate[1]))
    prior_date = str(prior.get("created_at") or "")[:10] or "an earlier visit"
    result.update({
        "status": "related_presentation_found",
        "headline": f"Related symptom wording was documented on {prior_date}.",
        "evidence_terms": overlap,
        "similar_visit": {
            "visit_id": prior.get("visit_id"),
            "date": prior_date,
            "reason": prior_intake.get("reason_for_visit") or prior_intake.get("symptoms_text") or "Earlier presentation",
            "duration": prior_intake.get("duration") or "Not recorded",
            "severity": prior_intake.get("severity") or "Not recorded",
            "status": prior.get("status")
        }
    })

    current_duration = _duration_hours(intake.get("duration"))
    prior_duration = _duration_hours(prior_intake.get("duration"))
    if current_duration and prior_duration:
        if current_duration > prior_duration * 1.25:
            result["changes"].append("Current duration is longer than the related earlier presentation.")
        elif current_duration < prior_duration * 0.75:
            result["changes"].append("Current duration is shorter than the related earlier presentation.")
        else:
            result["changes"].append("Current and earlier durations are broadly similar.")

    severity_rank = {"mild": 1, "moderate": 2, "severe": 3}
    current_severity = severity_rank.get(str(intake.get("severity") or "").lower())
    prior_severity = severity_rank.get(str(prior_intake.get("severity") or "").lower())
    if current_severity and prior_severity:
        direction = "higher" if current_severity > prior_severity else "lower" if current_severity < prior_severity else "unchanged"
        result["changes"].append(f"Reported severity is {direction} compared with that visit.")

    prior_vitals = prior.get("vitals") or {}
    vital_specs = [
        ("Blood pressure", "bp_systolic", "mmHg", 5),
        ("Pulse", "heart_rate", "bpm", 5),
        ("Temperature", "temperature", "°F", 0.4),
        ("SpO₂", "spo2", "%", 1),
        ("Blood sugar", "blood_sugar", "mg/dL", 10)
    ]
    for label, key, unit, meaningful_delta in vital_specs:
        current_value, previous_value = vitals.get(key), prior_vitals.get(key)
        if current_value is None or previous_value is None:
            continue
        delta = round(float(current_value) - float(previous_value), 1)
        direction = "stable" if abs(delta) < meaningful_delta else "higher" if delta > 0 else "lower"
        result["vital_trends"].append({
            "label": label, "current": current_value, "previous": previous_value,
            "unit": unit, "delta": delta, "direction": direction
        })

    return result


def _detect_red_flags(symptoms_lower, vitals, conditions_lower):
    """Detect acute clinical red flag combinations requiring prioritized doctor review."""
    red_flags = []
    has_chest = any(w in symptoms_lower for w in ["chest pain", "chest tightness", "chest heaviness", "angina"])
    has_exertion = any(w in symptoms_lower for w in ["walking", "stairs", "exertion", "running"])
    has_sweat = any(w in symptoms_lower for w in ["sweat", "sweating", "diaphoresis"])
    has_sob = any(w in symptoms_lower for w in ["breathlessness", "shortness of breath", "dyspnea"])

    if has_chest and (has_exertion or has_sweat or has_sob):
        red_flags.append("Chest pain / heaviness with exertion or autonomic symptoms -> prioritize cardiovascular review.")

    if any(w in symptoms_lower for w in ["fever", "high fever"]) and any(w in symptoms_lower for w in ["stiff neck", "neck stiffness", "confusion", "altered mental"]):
        red_flags.append("High fever with neurological signs -> urgent meningeal evaluation.")

    if vitals:
        sys_bp = vitals.get("bp_systolic")
        dia_bp = vitals.get("bp_diastolic")
        if sys_bp and sys_bp >= 160:
            red_flags.append(f"Severe Hypertension recorded (BP: {sys_bp}/{dia_bp} mmHg).")
        spo2 = vitals.get("spo2")
        if spo2 and spo2 < 93:
            red_flags.append(f"Hypoxia noted (SpO2 {spo2}%). Immediate oxygenation check advised.")

    return " ".join(red_flags) if red_flags else None


def _format_ordinal(n):
    if 11 <= (n % 100) <= 13:
        suffix = "th"
    else:
        suffix = {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def generate_clinical_summary(intake_data, vitals_data=None, extracted_labs=None, returning_history=None, patient_info=None):
    """
    Generate the 10-15 second concise single summary card (matching Team 404 Vision PRD design),
    plus full structured evidence.
    """
    intake = intake_data or {}
    vitals = vitals_data or {}
    labs = extracted_labs or []
    history = returning_history or []
    pinfo = patient_info or {}

    # Patient demographics
    name = pinfo.get("name") or intake.get("patient_name") or "Patient"
    age = pinfo.get("age") or intake.get("patient_age") or "-"
    patient_id = pinfo.get("patient_id") or intake.get("patient_id") or "MRN-PENDING"
    visit_count = len(history) + 1
    visit_ordinal = _format_ordinal(visit_count)

    # 1. Header line
    header = f"PATIENT: {name}, {age} | MRN {patient_id} | {visit_ordinal} visit"

    # 2. TODAY section
    reason = intake.get("reason_for_visit", "").strip()
    symptoms_text = intake.get("symptoms_text", "").strip()
    duration = intake.get("duration", "").strip()
    severity = intake.get("severity", "").strip()
    associated = intake.get("associated_symptoms", "").strip()

    today_lines = []
    if symptoms_text:
        today_lines.append(f"{symptoms_text}" + (f" for {duration}" if duration and duration.lower() not in symptoms_text.lower() else "") + ".")
    elif reason:
        today_lines.append(f"{reason}" + (f" for {duration}" if duration else "") + ".")
    elif history:
        today_lines.append(f"Follow-up consultation ({visit_ordinal} visit). Patient checked in; triage intake questionnaire pending.")
    else:
        today_lines.append("Initial consultation. Patient registered; triage intake questionnaire pending.")

    if associated:
        today_lines.append(f"Associated: {associated}.")
    today_text = " ".join(today_lines)

    # 3. RELEVANT HISTORY section
    conditions = clean_clinical_entry(intake.get("medical_conditions"))
    medications = clean_clinical_entry(intake.get("current_medications"))

    # If current intake has no chronic conditions or medications, inherit from past visits / doctor records
    if (not conditions or conditions.lower() in ("none", "none declared")) and history:
        for pv in history:
            pv_in = pv.get("intake") or {}
            pv_cond = clean_clinical_entry(pv_in.get("medical_conditions"))
            if pv_cond and pv_cond.lower() not in ("none", "none declared"):
                conditions = f"{pv_cond} (on hospital record)"
                break

    if (not medications or medications.lower() in ("none", "none declared")) and history:
        for pv in history:
            pv_in = pv.get("intake") or {}
            pv_med = clean_clinical_entry(pv_in.get("current_medications"))
            pv_doc = pv.get("doctor_notes") or {}
            pv_plan = pv_doc.get("plan", "").strip()
            if pv_med and pv_med.lower() not in ("none", "none declared"):
                medications = f"{pv_med} (prior hospital record)"
                break
            elif pv_plan and any(w in pv_plan.lower() for w in ["tab", "mg", "continue", "daily", "bd", "od"]):
                medications = f"{pv_plan} (prescribed at prior visit)"
                break

    history_bullets = []
    if conditions and conditions.lower() not in ("none declared", "none"):
        history_bullets.append(conditions)
    if medications and medications.lower() not in ("none declared", "none"):
        history_bullets.append(f"On {medications}")
    allergies = clean_clinical_entry(intake.get("known_allergies"))
    if allergies and allergies.lower() not in ("none", "none declared", "no known allergies", "no known drug allergies"):
        history_bullets.append(f"Allergy: {allergies}")

    # Prior diagnostics from current labs or past visit labs
    if labs:
        key_labs = [f"{l.get('test_name', l.get('test', 'Test'))} {l.get('test_value', l.get('value', ''))} {l.get('unit','')}".strip() for l in labs[:2]]
        history_bullets.append(f"Recent lab findings: {', '.join(key_labs)}")
    elif history:
        # Check past labs
        for pv in history:
            pv_labs = pv.get("extracted_results") or []
            if pv_labs:
                past_key_labs = [f"{l.get('test_name', l.get('test', 'Test'))} {l.get('test_value', l.get('value', ''))} {l.get('unit','')}".strip() for l in pv_labs[:2]]
                p_date = pv.get("created_at", "")[:10]
                history_bullets.append(f"Previous lab findings ({p_date}): {', '.join(past_key_labs)}")
                break

    if not history_bullets:
        history_bullets.append("No significant chronic conditions or routine medications declared.")

    # 4. SAME COMPLAINT BEFORE section (Longitudinal past visit data including doctor writings & problems)
    same_complaint_bullets = []
    if history:
        for idx, pv in enumerate(history[:3], 1):
            p_date = pv.get("created_at", "")[:10]
            p_token = pv.get("token_number", "")
            p_intake = pv.get("intake") or {}
            p_notes = pv.get("doctor_notes") or {}
            p_reason = p_intake.get("reason_for_visit") or p_intake.get("symptoms_text") or "General medical consultation"
            p_dur = p_intake.get("duration", "")
            p_exam = p_notes.get("clinical_notes", "").strip()
            p_plan = p_notes.get("plan", "").strip()

            header_part = f"{p_date}" + (f" (Token {p_token})" if p_token else "") + f": Presented with \"{p_reason}\"" + (f" ({p_dur})" if p_dur else "")
            same_complaint_bullets.append(header_part)

            if p_exam:
                same_complaint_bullets.append(f"  - Prior Doctor Exam: {p_exam}")
            if p_plan:
                same_complaint_bullets.append(f"  - Prior Doctor Advice & Rx: {p_plan}")

            # Include lab reports recorded at that past visit
            pv_labs = pv.get("extracted_results") or []
            if pv_labs:
                labs_summary = ", ".join(f"{l.get('test_name', l.get('test', ''))}: {l.get('test_value', l.get('value', ''))} {l.get('unit', '')}".strip() for l in pv_labs[:2])
                same_complaint_bullets.append(f"  - Prior Lab Evidence: {labs_summary}")
    else:
        same_complaint_bullets.append("First recorded presentation for this complaint in this hospital.")

    # 5. RED FLAG section
    sym_all = f"{reason} {symptoms_text} {associated}".lower()
    red_flag_text = _detect_red_flags(sym_all, vitals, (conditions or "").lower())

    # 6. CONFIRM IN ROOM section (and information gaps)
    confirm_in_room = []
    allergies = intake.get("known_allergies", "").strip()
    if not allergies or allergies.lower() in ("unknown", "not sure", "not provided"):
        # Check past visits for recorded allergy
        past_allergy = None
        for pv in history:
            pv_al = (pv.get("intake") or {}).get("known_allergies", "").strip()
            if pv_al and pv_al.lower() not in ("unknown", "not sure", "not provided", ""):
                past_allergy = pv_al
                break
        if past_allergy:
            confirm_in_room.append(f"Known allergy check from prior record: {past_allergy}")
        else:
            confirm_in_room.append("Confirm Allergy status before prescribing (currently unrecorded).")
    else:
        confirm_in_room.append(f"Known allergy check: {allergies}")

    # Longitudinal verification questions
    if history:
        most_recent_pv = history[0]
        recent_plan = (most_recent_pv.get("doctor_notes") or {}).get("plan", "").strip()
        recent_reason = (most_recent_pv.get("intake") or {}).get("reason_for_visit", "").strip()
        if recent_plan:
            plan_brief = recent_plan[:70] + ("..." if len(recent_plan) > 70 else "")
            confirm_in_room.append(f"Check adherence to previous advice: \"{plan_brief}\"")
        if recent_reason:
            confirm_in_room.append(f"Assess whether prior symptom (\"{recent_reason[:45]}\") has resolved, improved, or recurred.")

    if not duration or duration.lower() in ("unknown", "not sure"):
        confirm_in_room.append("Confirm Duration/onset of current symptoms.")

    if medications and medications.lower() not in ("none", "none declared"):
        confirm_in_room.append("Current medicine adherence and dosage timing.")
    else:
        confirm_in_room.append("Clarify any over-the-counter or unlisted medications.")

    if any(w in sym_all for w in ["pain", "heaviness", "ache"]):
        confirm_in_room.append("Any pain at rest or nocturnal aggravation?")

    # Format into complete text card (Image 4 exact format!)
    raw_card_parts = [
        header,
        "",
        "TODAY",
        today_text,
        "",
        "RELEVANT HISTORY",
        "\n".join(f"- {b}" for b in history_bullets),
        "",
        "SAME COMPLAINT BEFORE",
        "\n".join(f"- {b}" for b in same_complaint_bullets)
    ]
    if red_flag_text:
        raw_card_parts.extend(["", "⚠️ RED FLAG", red_flag_text])
    raw_card_parts.extend(["", "CONFIRM IN ROOM", "\n".join(f"- {c}" for c in confirm_in_room)])

    raw_card_text = "\n".join(raw_card_parts)

    # 7. Lab categorization
    abnormal_labs = []
    normal_labs = []
    for l in labs:
        test = l.get("test", "Test")
        val = l.get("value", "")
        unit = l.get("unit", "")
        rng = l.get("reference_range", "")
        note = l.get("range_note", "")
        item_repr = {
            "test": test,
            "value": f"{val} {unit}".strip(),
            "reference_range": rng,
            "range_note": note,
            "source_line": l.get("source_line", "")
        }
        if note or "high" in str(l.get("source_line", "")).lower() or "low" in str(l.get("source_line", "")).lower():
            abnormal_labs.append(item_repr)
        else:
            normal_labs.append(item_repr)

    # Nurse vitals summary text for backward compatibility
    nurse_vitals_summary = []
    if vitals:
        if vitals.get("bp_systolic") and vitals.get("bp_diastolic"):
            nurse_vitals_summary.append(f"Blood Pressure: {vitals['bp_systolic']}/{vitals['bp_diastolic']} mmHg")
        if vitals.get("heart_rate"):
            nurse_vitals_summary.append(f"Heart Rate: {vitals['heart_rate']} bpm")
        if vitals.get("temperature"):
            nurse_vitals_summary.append(f"Temperature: {vitals['temperature']} °F" + (" (Febrile)" if float(vitals['temperature']) >= 100.4 else ""))
        if vitals.get("spo2"):
            nurse_vitals_summary.append(f"SpO2: {vitals['spo2']}%")
        if vitals.get("blood_sugar"):
            nurse_vitals_summary.append(f"Blood Sugar: {vitals['blood_sugar']} mg/dL")

    temporal_reasoning = build_temporal_reasoning(intake, vitals, history)

    payload = {
        "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "model_mode": "evidence_linked_single_card",
        "disclaimer": "AI-Assisted Pre-Consultation Summary Card. Designed for 10-15s clinical situational awareness. Not for autonomous diagnosis.",
        "single_card": {
            "header": header,
            "today": today_text,
            "relevant_history": history_bullets,
            "same_complaint_before": same_complaint_bullets,
            "red_flag": red_flag_text,
            "confirm_in_room": confirm_in_room,
            "raw_text": raw_card_text
        },
        "patient_reported": {
            "reason_for_visit": reason,
            "symptoms_description": symptoms_text,
            "duration": duration or "Unspecified",
            "severity": severity or "Unspecified",
            "associated_symptoms": associated or "None",
            "chronic_conditions": conditions or "None",
            "current_medications": medications or "None",
            "known_allergies": allergies or "Not provided"
        },
        "nurse_vitals": nurse_vitals_summary or ["Vitals not yet recorded by nursing staff"],
        "lab_evidence": {
            "abnormal_results": abnormal_labs,
            "in_range_results": normal_labs,
            "total_extracted": len(labs)
        },
        "temporal_reasoning": temporal_reasoning,
        "information_gaps": confirm_in_room,
        "concise_brief": today_text
    }
    return payload


def refresh_intake_summary(visit_id, patient_id, *, conn):
    """Build the brief from current evidence without opening the full visit or running OCR."""
    patient = conn.execute("SELECT * FROM patients WHERE patient_id = ?", (patient_id,)).fetchone()
    intake = conn.execute("SELECT * FROM intakes WHERE visit_id = ?", (visit_id,)).fetchone()
    vitals = conn.execute("SELECT * FROM vitals WHERE visit_id = ?", (visit_id,)).fetchone()
    labs = conn.execute(
        "SELECT * FROM extracted_results WHERE visit_id = ? ORDER BY id", (visit_id,),
    ).fetchall()
    history = get_patient_history(patient_id, exclude_visit_id=visit_id, conn=conn, audit=False)
    summary = generate_clinical_summary(
        dict(intake or {}), dict(vitals or {}), [dict(row) for row in labs],
        returning_history=history, patient_info=dict(patient or {}),
    )
    save_summary(visit_id, patient_id, summary, conn=conn)
    return summary


def save_summary(visit_id, patient_id, summary_payload, db_path=None, conn=None):
    """Persist generated pre-consultation summary in database."""
    summary_id = f"SUM-{visit_id}"
    summary_json = json.dumps(summary_payload, indent=2)

    def _do_save(c):
        c.execute(
            """
            INSERT INTO summaries (summary_id, visit_id, patient_id, summary_json, model_mode)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(visit_id) DO UPDATE SET
                summary_json = excluded.summary_json,
                model_mode = excluded.model_mode,
                created_at = CURRENT_TIMESTAMP
            """,
            (summary_id, visit_id, patient_id, summary_json, summary_payload.get("model_mode", "single_card"))
        )
        log_audit("system", "summary_generated", patient_id, visit_id=visit_id, details="Single-card summary generated", conn=c)

    if conn is not None:
        _do_save(conn)
    else:
        with get_db(db_path) as c:
            _do_save(c)
    return summary_id

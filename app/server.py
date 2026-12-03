"""Fast and robust ASGI backend server for CareVision.

Uses Starlette and Uvicorn. Exposes REST API and serves the React frontend.
"""

import uuid
from pathlib import Path
import asyncio
from contextlib import asynccontextmanager
from functools import lru_cache
import json
import logging
import os
import sys
import urllib.parse
from urllib.error import URLError

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.middleware.cors import CORSMiddleware
from starlette.responses import JSONResponse, FileResponse, Response
from starlette.routing import Route, Mount
from starlette.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

from src.database.connection import get_db
from src.database.schema import init_db
from src.database.postgres import database_url, settings
from src.services.namcs_archive import get_archive_profile, search_archive
from src.services.patient_service import (
    register_or_get_patient, find_patient_by_phone, find_patient_by_id,
    create_visit, get_active_visits, get_visit_details, get_patient_history,
    record_vitals, save_intake, PatientNameConflictError, normalize_phone,
    checkin_returning_patient, lookup_patient_by_phone_and_name,
    get_patient_complete_timeline, verify_and_get_returning_patient,
    normalize_patient_id
)
from src.services.report_service import (
    store_and_register_report, get_reports_for_visit, get_reports_for_patient,
    get_report_by_id, get_cloud_report_content, report_processing_path, ReportValidationError
)
from src.services.ocr_service import process_report_file, is_tesseract_available
from src.services.summary_service import generate_clinical_summary, save_summary, build_temporal_reasoning
from src.services.doctor_service import (
    record_doctor_decision, save_doctor_notes, get_longitudinal_labs
)
from src.services.prescription_safety_service import check_prescription_safety
from src.services.workflow_chat import TOPICS, workflow_answer
<<<<<<< HEAD
from src.services.clinical_text import clean_clinical_entry
from src.services.intake_questions import (
    MAX_ANSWER_LENGTH, MAX_DESCRIPTION_LENGTH, MAX_FOLLOWUPS, QUESTIONS,
    next_question, summarize_visit_reason, translate_patient_text,
=======
from src.services.intake_questions import (
    MAX_ANSWER_LENGTH, MAX_DESCRIPTION_LENGTH, MAX_FOLLOWUPS, QUESTIONS,
    next_question, summarize_visit_reason,
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
)
from src.services.auth_service import (
    authenticate_staff, create_staff_session, create_patient_session,
    get_staff_session, get_patient_session, revoke_staff_session
)
from src.services.chat_service import start_chat_session, handle_chat_message
from src.services.summary_llm_enhance import enhance_summary_with_llm
# Cached symptom extractor
_extractor = None

def get_extractor():
    global _extractor
    if _extractor is None:
        from src.symptoms.infer import Extractor
        model_path = ROOT / "models" / "modernbert_f100_s1"
        if model_path.is_dir():
            _extractor = Extractor(str(model_path), fallback_to_baseline=True)
        else:
            _extractor = Extractor(fallback_to_baseline=True)
    return _extractor


@lru_cache(maxsize=512)
def extract_symptom_text(text):
    """Reuse symptom extraction for unchanged intake text across queue refreshes."""
    return get_extractor().extract(text)


async def warm_clinical_services():
    """Load the symptom model before the first doctor opens a patient."""
    await asyncio.to_thread(get_extractor)


logger = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def application_lifespan(app):
    if database_url():
        await asyncio.to_thread(init_db)
    await warm_clinical_services()
    yield


# ---------------- API HANDLERS ----------------

def bearer_token(request):
    header = request.headers.get("authorization", "")
    scheme, _, token = header.partition(" ")
    return token.strip() if scheme.lower() == "bearer" else ""


def require_staff(request, *roles):
    identity = get_staff_session(bearer_token(request))
    if not identity:
        return None, JSONResponse({"error": "Staff authentication required"}, status_code=401)
    if roles and identity["role"] not in roles:
        return None, JSONResponse({"error": "You do not have access to this resource"}, status_code=403)
    return identity, None


def require_patient(request, patient_id=None, visit_id=None):
    identity = get_patient_session(bearer_token(request))
    if not identity:
        return None, JSONResponse({"error": "Patient encounter session required"}, status_code=401)
    if patient_id and identity["patient_id"] != patient_id:
        return None, JSONResponse({"error": "Patient session does not match this record"}, status_code=403)
    if visit_id and identity["visit_id"] != visit_id:
        return None, JSONResponse({"error": "Patient session does not match this visit"}, status_code=403)
    return identity, None


async def local_demo_password(request):
    if (
        os.environ.get("CHAKSHU_LOCAL_DEMO_AUTOFILL") != "1"
        or not request.client
        or request.client.host not in {"127.0.0.1", "::1"}
        or request.url.hostname not in {"localhost", "127.0.0.1", "::1"}
        or request.headers.get("sec-fetch-site") != "same-origin"
    ):
        raise HTTPException(404)
    role = request.path_params["role"]
    config_key = {"doctor": "CHAKSHU_DOCTOR_PASSWORD", "nurse": "CHAKSHU_NURSE_PASSWORD"}.get(role)
    password = settings().get(config_key) if config_key else None
    if not password:
        raise HTTPException(404)
    return JSONResponse({"password": password}, headers={"Cache-Control": "no-store"})


async def staff_login(request):
    body = await request.json()
    identity = authenticate_staff(body.get("username", ""), body.get("password", ""))
    if not identity:
        return JSONResponse({"error": "Invalid username or password"}, status_code=401)
    token, expires_at = create_staff_session(identity["staff_id"])
    return JSONResponse({"token": token, "expires_at": expires_at, "user": identity})


async def staff_me(request):
    identity, error = require_staff(request)
    return error or JSONResponse({"user": identity})


async def staff_logout(request):
    identity, error = require_staff(request)
    if error:
        return error
    revoke_staff_session(bearer_token(request))
    return JSONResponse({"status": "signed_out"})

async def health(request):
    from src.llm.router import get_router
    try:
        llm_status = get_router().status()
    except Exception:
        llm_status = []
    return JSONResponse({
        "status": "healthy",
        "tesseract_available": is_tesseract_available(),
        "model_mode": get_extractor().mode,
        "database": "supabase_connected" if database_url() else "sqlite_connected",
        "llm_providers": llm_status,
    })


async def workflow_chat(request):
    _, error = await asyncio.to_thread(require_staff, request, "doctor", "nurse")
    if error:
        return error
    topic = (await request.json()).get("topic")
    if not isinstance(topic, str) or topic not in TOPICS:
        return JSONResponse({"error": "Choose a workflow question."}, status_code=400)
    try:
        answer = await asyncio.to_thread(workflow_answer, topic)
    except (OSError, ValueError) as exc:
        logger.warning("Gemini workflow help unavailable (%s)", getattr(exc, "code", type(exc).__name__))
        return JSONResponse({"answer": TOPICS[topic], "source": "guide"})
    return JSONResponse({"answer": answer, "source": "gemini"})


async def list_visits(request):
    """Retrieve active visit queue."""
    identity, error = require_staff(request, "doctor", "nurse")
    if error:
        return error
    needs_vitals = request.query_params.get("needs_vitals", "").lower() in {"1", "true", "yes"}
    if needs_vitals and identity["role"] != "nurse":
        return JSONResponse({"error": "The vitals queue is available to nursing staff only"}, status_code=403)
    visits = get_active_visits(needs_vitals=needs_vitals)
    return JSONResponse(visits)


async def get_visit(request):
    """Get complete details for a specific visit."""
    identity, error = require_staff(request, "doctor")
    if error:
        return error
    visit_id = request.path_params["visit_id"]
    data = get_visit_details(visit_id)
    if not data:
        return JSONResponse({"error": "Visit not found"}, status_code=404)
    intake = data.get("intake") or {}
    symptom_source = ". ".join(
        str(value).strip()
        for value in (
            intake.get("reason_for_visit"),
            intake.get("symptoms_text"),
            intake.get("associated_symptoms")
        )
        if str(value or "").strip()
    )
    data["symptom_extraction"] = extract_symptom_text(symptom_source) if symptom_source else {
        "text": "", "symptoms": [], "durations": [], "severities": [], "extractor_mode": get_extractor().mode
    }
    if data.get("summary") is not None:
        data["summary"]["temporal_reasoning"] = build_temporal_reasoning(
            intake, data.get("vitals") or {}, data.get("past_visits") or []
        )
    return JSONResponse(data)


async def search_patients(request):
    """Search patients by query (phone, name, patient_id) with normalization for hyphens and smart dashes."""
    identity, error = require_staff(request, "doctor")
    if error:
        return error
    q = request.query_params.get("q", "").strip()
    records_search = request.query_params.get("records") == "1"
    archive_matches = await asyncio.to_thread(search_archive, q) if records_search and q else []
    with get_db() as conn:
        if not q:
            rows = conn.execute("SELECT * FROM patients WHERE patient_id NOT LIKE 'NAMCS-%' ORDER BY registered_at DESC LIMIT 25").fetchall()
            return JSONResponse([dict(r) for r in rows])

        q_norm = normalize_patient_id(q)
        q_phone = normalize_phone(q)
        compact_q = q_norm.replace("-", "").replace(" ", "").lower()

        rows = conn.execute(
            """
            SELECT * FROM patients
            WHERE patient_id NOT LIKE 'NAMCS-%'
              AND (phone LIKE ?
               OR phone LIKE ?
               OR LOWER(name) LIKE ?
               OR LOWER(patient_id) LIKE ?
               OR LOWER(patient_id) LIKE ?)
            ORDER BY registered_at DESC LIMIT 25
            """,
            (f"%{q}%", f"%{q_phone}%", f"%{q.lower()}%", f"%{q.lower()}%", f"%{q_norm.lower()}%")
        ).fetchall()

        results = [dict(r) for r in rows]
        # If no direct matches, attempt fuzzy compact match on patient ID
        if not results and compact_q:
            all_rows = conn.execute("SELECT * FROM patients WHERE patient_id NOT LIKE 'NAMCS-%' ORDER BY registered_at DESC LIMIT 50").fetchall()
            for r in all_rows:
                db_compact = str(r["patient_id"] or "").replace("-", "").replace(" ", "").lower()
                if compact_q in db_compact:
                    results.append(dict(r))

        existing = {match["patient_id"] for match in archive_matches}
        return JSONResponse((archive_matches + [row for row in results if row["patient_id"] not in existing])[:25])


async def get_patient(request):
    """Retrieve patient details and prior visit history safely."""
    identity, error = require_staff(request, "doctor")
    if error:
        return error
    try:
        raw_id = request.path_params.get("patient_id", "")
        patient_id = urllib.parse.unquote(raw_id).strip()
        p = find_patient_by_id(patient_id)
        if not p:
            return JSONResponse({"error": f"Patient record '{patient_id}' not found"}, status_code=404)
        canonical_id = p["patient_id"]
        history = get_patient_history(canonical_id)
        trends = get_longitudinal_labs(canonical_id)
        return JSONResponse({
            "patient": p,
            "history": history,
            "longitudinal_labs": trends
        })
    except Exception as e:
        return JSONResponse({"error": "Failed to retrieve patient details"}, status_code=500)


async def register_patient_endpoint(request):
    """Register patient and issue an OPD visit token with conflict handling."""
    body = await request.json()
    phone = body.get("phone", "").strip()
    name = body.get("name", "").strip()
    age = body.get("age")
    gender = body.get("gender")
    force_new = bool(body.get("force_new", False))
    confirm_existing = bool(body.get("confirm_existing", False))

    if not phone or not name:
        return JSONResponse({"error": "Phone and Name are required"}, status_code=400)

    try:
        patient, is_new = register_or_get_patient(
            phone=phone,
            name=name,
            age=age,
            gender=gender,
            force_new=force_new,
            confirm_existing=confirm_existing
        )
    except PatientNameConflictError as err:
        return JSONResponse({
            "status": "name_conflict",
            "error": str(err),
            "existing_patient": err.existing_patient
        }, status_code=409)

    visit = create_visit(patient["patient_id"])
    past_visits = get_patient_history(patient["patient_id"], exclude_visit_id=visit["visit_id"])

    # Generate initial single summary card immediately (incorporates past doctor notes & records)
    initial_summary = generate_clinical_summary(
        intake_data={},
        vitals_data={},
        extracted_labs=[],
        returning_history=past_visits,
        patient_info=patient
    )
    save_summary(visit["visit_id"], patient["patient_id"], initial_summary)
    visit["summary"] = initial_summary
    patient_token, patient_token_expires_at = create_patient_session(
        patient["patient_id"], visit["visit_id"]
    )

    return JSONResponse({
        "status": "success",
        "patient": patient,
        "visit": visit,
        "is_new": is_new,
        "past_visits": past_visits,
        "patient_token": patient_token,
        "patient_token_expires_at": patient_token_expires_at
    })


async def visit_reason_endpoint(request):
    """Suggest a short visit reason from a consenting patient's description."""
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict) or not isinstance(body.get("visit_id"), str) or not body["visit_id"]:
        return JSONResponse({"error": "An encounter is required."}, status_code=400)
    _, error = await asyncio.to_thread(require_patient, request, visit_id=body["visit_id"])
    if error:
        return error
    if body.get("consent") is not True:
        return JSONResponse({"error": "Consent is required."}, status_code=400)
    description = body.get("description")
    if not isinstance(description, str) or not description.strip() or len(description) > MAX_DESCRIPTION_LENGTH:
        return JSONResponse({"error": "Enter a description of up to 6,000 characters."}, status_code=400)
    try:
        reason = await asyncio.to_thread(summarize_visit_reason, description)
    except (URLError, TimeoutError, ValueError):
        return JSONResponse({"error": "Couldn't summarize the description. You can enter a reason yourself."}, status_code=503)
    return JSONResponse({"reason": reason})


<<<<<<< HEAD
async def translate_patient_text_endpoint(request):
    """Translate patient-reported text on demand for an authenticated clinician."""
    identity, error = require_staff(request, "doctor")
    if error:
        return error
    try:
        body = await request.json()
    except ValueError:
        body = None
    text = body.get("text") if isinstance(body, dict) else None
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_DESCRIPTION_LENGTH:
        return JSONResponse({"error": "Select patient text of up to 6,000 characters."}, status_code=400)
    try:
        translation = await asyncio.to_thread(translate_patient_text, text)
    except (URLError, TimeoutError, ValueError) as exc:
        logger.warning("[PatientTranslation] Could not translate clinician-requested text (%s)", type(exc).__name__)
        return JSONResponse({"error": "English translation is unavailable right now. The original text is unchanged."}, status_code=503)
    return JSONResponse({"translation": translation, "language": "en"})


=======
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
async def intake_question_endpoint(request):
    """Select a follow-up for the patient's current encounter."""
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict) or not isinstance(body.get("visit_id"), str) or not body["visit_id"]:
        return JSONResponse({"error": "An encounter is required."}, status_code=400)
    identity, error = await asyncio.to_thread(require_patient, request, visit_id=body["visit_id"])
    if error:
        return error
    consent = bool(body.get("consent", False))
    language = body.get("language", "en")
    reason = body.get("reason", "")
    answers = body.get("answers", {})
    if (not isinstance(reason, str) or not reason.strip() or len(reason) > MAX_ANSWER_LENGTH
        or not isinstance(answers, dict) or len(answers) > MAX_FOLLOWUPS
        or any(key not in QUESTIONS or not isinstance(value, str) or len(value) > MAX_ANSWER_LENGTH
               for key, value in answers.items())):
        return JSONResponse({"error": "Invalid guided intake answers."}, status_code=400)
    result = await asyncio.to_thread(
        next_question,
        reason.strip(),
        answers,
        language=language,
        consent=consent,
    )
    # Bind chat session and reply to authenticated visit in audit log
    try:
        with get_db() as conn:
            conn.execute(
                """
                INSERT INTO audit_logs (event_type, user_id, details)
                VALUES (?, ?, ?)
                """,
                (
                    "guided_intake_question",
                    identity.get("patient_id", "patient"),
                    json.dumps({
                        "visit_id": body["visit_id"],
                        "language": language,
                        "consent": consent,
                        "question_id": result.get("question_id"),
                        "source": result.get("source"),
                        "urgent": result.get("urgent", False),
                    }),
                ),
            )
    except Exception as log_err:
        logger.debug("[IntakeQuestion] Audit logging failed: %s", log_err)
    return JSONResponse(result)


async def save_intake_endpoint(request):
    """Save patient intake form and generate single summary card."""
    body = await request.json()
    visit_id = body.get("visit_id")
    patient_id = body.get("patient_id")

    if not visit_id or not patient_id:
        return JSONResponse({"error": "visit_id and patient_id are required"}, status_code=400)
    identity, error = require_patient(request, patient_id=patient_id, visit_id=visit_id)
    if error:
        return error

    intake_id = save_intake(
        visit_id=visit_id,
        patient_id=patient_id,
        reason_for_visit=body.get("reason_for_visit", ""),
        symptoms_text=body.get("symptoms_text", ""),
        duration=body.get("duration", ""),
        severity=body.get("severity", ""),
        associated_symptoms=body.get("associated_symptoms", ""),
        conditions=body.get("medical_conditions", ""),
        medications=body.get("current_medications", ""),
        allergies=body.get("known_allergies", ""),
        history=body.get("previous_history", ""),
        submitted_by=body.get("submitted_by", "patient")
    )

    # Re-generate and save clinical summary card
    visit_data = get_visit_details(visit_id)
    patient_data = find_patient_by_id(patient_id)
    prior_history = get_patient_history(patient_id, exclude_visit_id=visit_id)

    summary_payload = generate_clinical_summary(
        intake_data=visit_data.get("intake"),
        vitals_data=visit_data.get("vitals"),
        extracted_labs=visit_data.get("extracted_results"),
        returning_history=prior_history,
        patient_info=patient_data
    )
    summary_payload = enhance_summary_with_llm(
        base_summary=summary_payload,
        intake=visit_data.get("intake") or {},
        vitals=visit_data.get("vitals") or {},
        labs=visit_data.get("extracted_results") or [],
        history=prior_history,
    )
    save_summary(visit_id, patient_id, summary_payload)

    return JSONResponse({
        "status": "success",
        "intake_id": intake_id,
        "summary": summary_payload
    })


async def save_vitals_endpoint(request):
    """Record nurse vitals and re-generate clinical summary card."""
    body = await request.json()
    visit_id = body.get("visit_id")
    patient_id = body.get("patient_id")

    if not visit_id or not patient_id:
        return JSONResponse({"error": "visit_id and patient_id are required"}, status_code=400)
    identity, error = require_staff(request, "nurse")
    if error:
        return error

    record_vitals(
        visit_id=visit_id,
        patient_id=patient_id,
        bp_systolic=body.get("bp_systolic"),
        bp_diastolic=body.get("bp_diastolic"),
        heart_rate=body.get("heart_rate"),
        temperature=body.get("temperature"),
        spo2=body.get("spo2"),
        blood_sugar=body.get("blood_sugar"),
        recorded_by=identity["staff_id"]
    )

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO nurse_queue_completions (visit_id, patient_id, recorded_by)
            VALUES (?, ?, ?)
            ON CONFLICT(visit_id) DO UPDATE SET
                patient_id = excluded.patient_id,
                recorded_by = excluded.recorded_by,
                completed_at = CURRENT_TIMESTAMP
            """,
            (visit_id, patient_id, identity["staff_id"])
        )

    # Re-generate and save clinical summary card
    visit_data = get_visit_details(visit_id)
    patient_data = find_patient_by_id(patient_id)
    prior_history = get_patient_history(patient_id, exclude_visit_id=visit_id)

    summary_payload = generate_clinical_summary(
        intake_data=visit_data.get("intake"),
        vitals_data=visit_data.get("vitals"),
        extracted_labs=visit_data.get("extracted_results"),
        returning_history=prior_history,
        patient_info=patient_data
    )
    save_summary(visit_id, patient_id, summary_payload)

    return JSONResponse({
        "status": "success",
        "summary": summary_payload
    })


async def upload_report_endpoint(request):
    """Handle multipart file upload for medical reports (PDF/JPG/PNG)."""
    form = await request.form()
    file = form.get("file")
    patient_id = form.get("patient_id")
    visit_id = form.get("visit_id")
    group_id = form.get("group_id")

    if not file or not patient_id or not visit_id:
        return JSONResponse({"error": "file, patient_id, and visit_id are required"}, status_code=400)
    identity, error = require_patient(request, patient_id=patient_id, visit_id=visit_id)
    if error:
        return error

    filename = file.filename
    content = await file.read()

    try:
        rep_rec, is_new = store_and_register_report(
            file_bytes=content,
            filename=filename,
            patient_id=patient_id,
            visit_id=visit_id,
            group_id=group_id
        )

        # Extract lab records, medications, and findings via structured PDF or OCR
        try:
            with report_processing_path(rep_rec) as report_path:
                extraction_res = process_report_file(str(report_path))
        except Exception as ocr_err:
            with get_db() as conn:
                conn.execute(
                    "UPDATE reports SET extraction_status = 'Failed', error_message = ? WHERE report_id = ?",
                    (str(ocr_err), rep_rec["report_id"])
                )
            raise
        doc_type = extraction_res.get("doc_type", "Medical Report")
        ext_status = "Completed" if extraction_res.get("status") in ["success", "warning"] else "Failed"
        findings_count = extraction_res.get("findings_count", 0)

        # Insert extracted items into DB
        with get_db() as conn:
            conn.execute(
                """
                UPDATE reports SET doc_type = ?, extraction_status = ?, findings_count = ?, error_message = ?
                WHERE report_id = ?
                """,
                (doc_type, ext_status, findings_count, extraction_res.get("message", ""), rep_rec["report_id"])
            )

            extracted_rows = extraction_res.get("extracted_rows", [])
            conn.execute("DELETE FROM extracted_results WHERE report_id = ?", (rep_rec["report_id"],))
            for r in extracted_rows:
                eid = f"EXT-{os.urandom(4).hex()}"
                conn.execute(
                    """
                    INSERT OR IGNORE INTO extracted_results (
                        extract_id, report_id, patient_id, visit_id, test_name, test_value,
                        unit, reference_range, range_note, page, bbox_json, source_line, quote_ok, extraction_method
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (eid, rep_rec["report_id"], patient_id, visit_id, r["test"], r["value"],
                     r.get("unit", ""), r.get("reference_range", ""), r.get("range_note", ""),
                     r.get("page", 1), json.dumps(r.get("bbox", [])), r.get("source_line", ""),
                     1 if r.get("quote_ok", True) else 0, r.get("extraction_method", "ocr"))
                )

            med_rows = extraction_res.get("extracted_medications", [])
            conn.execute("DELETE FROM extracted_medications WHERE report_id = ?", (rep_rec["report_id"],))
            for m in med_rows:
                mid = f"MED-{uuid.uuid4().hex[:8].upper()}"
                sr_json = json.dumps(m["source_region"]) if m.get("source_region") else None
                fc_json = json.dumps(m["field_confidences"]) if m.get("field_confidences") else None
                orig_ocr = json.dumps({
                    "medicine_name": m["medicine_name"],
                    "medicine_type": m.get("medicine_type", "Not specified"),
                    "strength": m.get("strength", "Not specified"),
                    "dosage": m.get("dosage", "Not specified"),
                    "frequency": m.get("frequency", "Not specified"),
                    "timing": m.get("timing", "Not specified"),
                    "duration": m.get("duration", "Not specified"),
                    "quantity": m.get("quantity", "Not specified"),
                    "route": m.get("route", "Not specified"),
                    "raw_text": m.get("raw_text", m.get("source_line", "")),
                    "confidence": float(m.get("confidence", 80.0)),
                })
                conn.execute(
                    """
                    INSERT INTO extracted_medications (
                        med_id, report_id, patient_id, visit_id, medicine_name, dosage,
                        frequency, timing, duration, route, instructions, source_line,
                        raw_text, confidence, confidence_level, is_handwritten, page,
                        verification_status, extraction_method, medicine_type, strength, quantity,
                        source_region_json, field_confidences_json, original_ocr_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (mid, rep_rec["report_id"], patient_id, visit_id, m["medicine_name"],
                     m.get("dosage", "Not specified"), m.get("frequency", "Not specified"),
                     m.get("timing", "Not specified"), m.get("duration", "Not specified"),
                     m.get("route", "Not specified"), m.get("instructions", "Not specified"),
                     m.get("source_line", ""), m.get("raw_text", m.get("source_line", "")),
                     float(m.get("confidence", 80.0)), m.get("confidence_level", "medium"),
                     int(m.get("is_handwritten", 0)), int(m.get("page", 1)),
                     m.get("verification_status", "unverified"), m.get("extraction_method", "ocr"),
                     m.get("medicine_type", "Not specified"), m.get("strength", "Not specified"),
                     m.get("quantity", "Not specified"), sr_json, fc_json, orig_ocr)
                )

            findings = extraction_res.get("document_findings", [])
            conn.execute("DELETE FROM document_findings WHERE report_id = ?", (rep_rec["report_id"],))
            for f in findings:
                fid = f"FND-{uuid.uuid4().hex[:8].upper()}"
                f_sr_json = json.dumps(f["source_region"]) if f.get("source_region") else None
                conn.execute(
                    """
                    INSERT INTO document_findings (
                        finding_id, report_id, patient_id, visit_id, category, title, detail,
                        severity, is_automated, source_line, source_region_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (fid, rep_rec["report_id"], patient_id, visit_id,
                     f.get("category", "diagnostic_observation"), f.get("title", "Clinical Finding"),
                     f.get("detail", ""), f.get("severity", "info"),
                     1 if f.get("is_automated", 1) else 0, f.get("source_line", ""), f_sr_json)
                )

        # Recompile summary card
        visit_data = get_visit_details(visit_id)
        patient_data = find_patient_by_id(patient_id)
        prior_history = get_patient_history(patient_id, exclude_visit_id=visit_id)

        summary_payload = generate_clinical_summary(
            intake_data=visit_data.get("intake"),
            vitals_data=visit_data.get("vitals"),
            extracted_labs=visit_data.get("extracted_results"),
            returning_history=prior_history,
            patient_info=patient_data
        )
        save_summary(visit_id, patient_id, summary_payload)

        return JSONResponse({
            "status": "success",
            "report": rep_rec,
            "is_new": is_new,
            "extraction": extraction_res,
            "summary": summary_payload
        })
    except ReportValidationError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    except Exception as e:
        return JSONResponse({"error": f"Failed to upload report: {str(e)}"}, status_code=500)


async def tag_symptoms_endpoint(request):
    """Run symptom extractor on patient text."""
    patient_identity = get_patient_session(bearer_token(request))
    staff_identity = get_staff_session(bearer_token(request))
    if not patient_identity and not staff_identity:
        return JSONResponse({"error": "Authentication required"}, status_code=401)
    body = await request.json()
    text = body.get("text", "").strip()
    if not text:
        return JSONResponse({"symptoms": [], "durations": [], "severities": []})

    extractor = get_extractor()
    spans = extractor.spans([text])[0]
    extracted = extractor.extract(text)
    return JSONResponse(extracted)


async def save_decision_endpoint(request):
    """Record doctor decision: confirm, correct, or reject."""
    identity, error = require_staff(request, "doctor")
    if error:
        return error
    body = await request.json()
    visit_id = body.get("visit_id")
    patient_id = body.get("patient_id")
    item_id = body.get("item_id")
    part_type = body.get("part_type", "symptom")
    decision = body.get("decision")  # confirmed, corrected, rejected
    corrected_value = body.get("corrected_value")

    if not visit_id or not patient_id or not item_id or not decision:
        return JSONResponse({"error": "Missing required fields"}, status_code=400)

    record_doctor_decision(
        visit_id=visit_id,
        patient_id=patient_id,
        item_id=item_id,
        part_type=part_type,
        decision=decision,
        corrected_value=corrected_value
    )
    return JSONResponse({"status": "success"})


async def save_notes_endpoint(request):
    """Save doctor consultation notes and complete visit."""
    identity, error = require_staff(request, "doctor")
    if error:
        return error
    body = await request.json()
    visit_id = body.get("visit_id")
    patient_id = body.get("patient_id")
    clinical_notes = body.get("clinical_notes", "").strip()
    plan = body.get("plan", "").strip()
    doctor_id = identity["staff_id"]

    if not visit_id or not patient_id or not clinical_notes:
        return JSONResponse({"error": "visit_id, patient_id, and clinical_notes are required"}, status_code=400)

    save_doctor_notes(
        visit_id=visit_id,
        patient_id=patient_id,
        clinical_notes=clinical_notes,
        plan=plan,
        doctor_id=doctor_id
    )

    # Re-generate and save updated summary for this visit reflecting completed doctor evaluation
    visit_data = get_visit_details(visit_id)
    patient_data = find_patient_by_id(patient_id)
    prior_history = get_patient_history(patient_id, exclude_visit_id=visit_id)

    summary_payload = generate_clinical_summary(
        intake_data=visit_data.get("intake") or {},
        vitals_data=visit_data.get("vitals") or {},
        extracted_labs=visit_data.get("extracted_results") or [],
        returning_history=prior_history,
        patient_info=patient_data
    )
    save_summary(visit_id, patient_id, summary_payload)

    return JSONResponse({
        "status": "success",
        "visit_status": "completed",
        "summary": summary_payload
    })


async def prescription_safety_endpoint(request):
    """Run non-autonomous checks on doctor-entered structured medicines."""
    identity, error = require_staff(request, "doctor")
    if error:
        return error
    body = await request.json()
    return JSONResponse(check_prescription_safety(body.get("medications", []), body.get("allergies", "")))


# --------------- CHAT ENDPOINTS ---------------

async def chat_start_endpoint(request):
    """Start a chat session for the current visit. Returns first question."""
    identity, error = require_patient(request)
    if error:
        return error

    visit_id = identity["visit_id"]
    patient_id = identity["patient_id"]

    # Build known fields from patient history to skip unnecessary questions
    try:
        patient_data = find_patient_by_id(patient_id)
        prior_history = get_patient_history(patient_id, exclude_visit_id=visit_id)

        # Extract known info from most recent visit
        conditions, medications, allergies = "", "", ""
        is_returning = len(prior_history) > 0
        lab_summary = ""

        for pv in prior_history[:1]:
            pv_in = pv.get("intake") or {}
            conditions = clean_clinical_entry(pv_in.get("medical_conditions"))
            medications = clean_clinical_entry(pv_in.get("current_medications"))
            allergies = clean_clinical_entry(pv_in.get("known_allergies"))
            # Build lab summary from prior visit
            pv_labs = pv.get("extracted_results") or []
            if pv_labs:
                lab_summary = "; ".join(
                    f"{l.get('test_name', l.get('test', ''))}: {l.get('test_value', l.get('value', ''))} {l.get('unit', '')}".strip()
                    for l in pv_labs[:3]
                )

        known = {
            "chronic_conditions": conditions,
            "medications": medications,
            "allergies": allergies,
            "is_returning": is_returning,
            "lab_summary": lab_summary,
        }
    except Exception:
        known = {}

    language = "en"
    try:
        body = await request.json()
        if isinstance(body, dict):
            language = body.get("language", "en")
    except Exception:
        pass

    result = start_chat_session(visit_id=visit_id, patient_id=patient_id, known=known, language=language)
    return JSONResponse(result)


async def chat_message_endpoint(request):
    """Submit a patient answer; receive next question or done signal."""
    identity, error = require_patient(request)
    if error:
        return error

    body = await request.json()
    session_id = body.get("session_id", "").strip()
    patient_text = body.get("message", "").strip()
    language = body.get("language")

    if not session_id:
        return JSONResponse({"error": "session_id is required"}, status_code=400)
    if not patient_text:
        return JSONResponse({"error": "message is required"}, status_code=400)

    result = handle_chat_message(session_id=session_id, patient_text=patient_text, language=language)
    return JSONResponse(result)


async def checkin_returning_endpoint(request):
    """Check in a returning patient by permanent MRN with phone verification."""
    body = await request.json()
    patient_id = body.get("patient_id", "").strip()
    phone = body.get("verification_phone", "").strip()

    if not patient_id:
        return JSONResponse({"error": "Permanent Patient ID (MRN) is required"}, status_code=400)

    try:
        result = checkin_returning_patient(patient_id, verification_phone=phone or None)
        token, expires_at = create_patient_session(
            result["patient"]["patient_id"], result["visit"]["visit_id"]
        )
        result["patient_token"] = token
        result["patient_token_expires_at"] = expires_at
        return JSONResponse(result)
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    except Exception as e:
        return JSONResponse({"error": f"Failed to check in returning patient: {str(e)}"}, status_code=500)


async def lookup_patient_endpoint(request):
    """Lookup patient MRN when patient forgot their ID."""
    body = await request.json()
    phone = body.get("phone", "").strip()
    name = body.get("name", "").strip()

    if not phone:
        return JSONResponse({"error": "Registered phone number is required for lookup"}, status_code=400)

    results = lookup_patient_by_phone_and_name(phone, name=name)
    return JSONResponse({"patients": results})


async def get_patient_records_endpoint(request):
    """Retrieve full longitudinal profile and chronological visit timeline for Patient Records tab safely."""
    identity, error = require_staff(request, "doctor")
    if error:
        return error
    try:
        raw_id = request.path_params.get("patient_id", "")
        patient_id = urllib.parse.unquote(raw_id).strip()
        if not patient_id:
            return JSONResponse({"error": "Patient identifier is required"}, status_code=400)

        profile = await asyncio.to_thread(get_archive_profile, patient_id)
        if profile is None:
            profile = get_patient_complete_timeline(patient_id)
        if not profile:
            return JSONResponse({"error": f"Patient record '{patient_id}' was not found in the hospital system"}, status_code=404)
        return JSONResponse(profile)
    except Exception as e:
        return JSONResponse(
            {"error": "An error occurred while retrieving medical records. Please try again or contact hospital administration."},
            status_code=500
        )


async def download_report_endpoint(request):
    """Securely serve uploaded report file for viewing or download."""
    token = bearer_token(request) or request.query_params.get("token", "")
    identity = get_staff_session(token) or get_patient_session(token)
    if not identity:
        identity, error = require_staff(request, "doctor")
        if error:
            return error
    report_id = request.path_params["report_id"]
    rep = get_report_by_id(report_id)
    if not rep:
        return JSONResponse({"error": "Report not found"}, status_code=404)
    if identity.get("patient_id") and identity["patient_id"] != rep["patient_id"]:
        return JSONResponse({"error": "Report not found"}, status_code=404)
    if database_url():
        content = await asyncio.to_thread(get_cloud_report_content, report_id)
        if content is None:
            return JSONResponse({"error": "Report file is missing"}, status_code=404)
        filename = urllib.parse.quote(rep["filename"], safe="")
        return Response(content, media_type="application/octet-stream", headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{filename}",
            "Cache-Control": "no-store",
        })
    path = Path(rep["storage_path"])
    if not path.exists():
        return JSONResponse({"error": "Report file is missing from storage disk"}, status_code=404)
    return FileResponse(path=str(path), filename=rep["filename"], content_disposition_type="inline")


async def download_report_region_endpoint(request):
    """Serve a cropped PNG snippet of a specific normalized region [x, y, w, h] from an uploaded image report."""
    token = bearer_token(request) or request.query_params.get("token", "")
    identity = get_staff_session(token) or get_patient_session(token)
    if not identity:
        identity, error = require_staff(request, "doctor")
        if error:
            return error
    report_id = request.path_params["report_id"]
    rep = get_report_by_id(report_id)
    if not rep:
        return JSONResponse({"error": "Report not found"}, status_code=404)
    path = Path(rep["storage_path"])
    if not path.exists():
        return JSONResponse({"error": "Report file is missing from storage disk"}, status_code=404)

    try:
        rx = float(request.query_params.get("x", 0.0))
        ry = float(request.query_params.get("y", 0.0))
        rw = float(request.query_params.get("w", 1.0))
        rh = float(request.query_params.get("h", 1.0))
    except ValueError:
        return JSONResponse({"error": "Invalid region coordinates"}, status_code=400)

    try:
        import io
        from PIL import Image, ImageOps
        with Image.open(path) as img:
            img = ImageOps.exif_transpose(img).convert("RGB")
            iw, ih = img.size
            pad_x = max(14, int(iw * 0.02))
            pad_y = max(12, int(ih * 0.015))
            x0 = max(0, int(rx * iw) - pad_x)
            y0 = max(0, int(ry * ih) - pad_y)
            x1 = min(iw, int((rx + rw) * iw) + pad_x)
            y1 = min(ih, int((ry + rh) * ih) + pad_y)
            if x1 <= x0 + 5 or y1 <= y0 + 5:
                crop = img
            else:
                crop = img.crop((x0, y0, x1, y1))
            buf = io.BytesIO()
            crop.save(buf, format="PNG")
            return Response(content=buf.getvalue(), media_type="image/png")
    except Exception as e:
        return JSONResponse({"error": f"Unable to crop document region: {e}"}, status_code=500)


# ---------------- ROUTE SETUP ----------------

routes = [
    Route("/api/health", health, methods=["GET"]),
    Route("/api/workflow-chat", workflow_chat, methods=["POST"]),
    Route("/api/auth/staff/local-demo/{role}", local_demo_password),
    Route("/api/auth/staff/login", staff_login, methods=["POST"]),
    Route("/api/auth/staff/me", staff_me, methods=["GET"]),
    Route("/api/auth/staff/logout", staff_logout, methods=["POST"]),
    Route("/api/visits", list_visits, methods=["GET"]),
    Route("/api/visits/{visit_id}", get_visit, methods=["GET"]),
    Route("/api/patients", search_patients, methods=["GET"]),
    Route("/api/patients/register", register_patient_endpoint, methods=["POST"]),
    Route("/api/patients/checkin-returning", checkin_returning_endpoint, methods=["POST"]),
    Route("/api/patients/lookup", lookup_patient_endpoint, methods=["POST"]),
    Route("/api/patients/{patient_id}/records", get_patient_records_endpoint, methods=["GET"]),
    Route("/api/patients/{patient_id}", get_patient, methods=["GET"]),
    Route("/api/intake", save_intake_endpoint, methods=["POST"]),
    Route("/api/intake/visit-reason", visit_reason_endpoint, methods=["POST"]),
<<<<<<< HEAD
    Route("/api/doctor/translate-patient-text", translate_patient_text_endpoint, methods=["POST"]),
=======
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
    Route("/api/intake/question", intake_question_endpoint, methods=["POST"]),
    Route("/api/vitals", save_vitals_endpoint, methods=["POST"]),
    Route("/api/reports/upload", upload_report_endpoint, methods=["POST"]),
    Route("/api/reports/{report_id}/file", download_report_endpoint, methods=["GET"]),
    Route("/api/reports/{report_id}/region", download_report_region_endpoint, methods=["GET"]),
    Route("/api/symptoms/tag", tag_symptoms_endpoint, methods=["POST"]),
    Route("/api/doctor/decision", save_decision_endpoint, methods=["POST"]),
    Route("/api/doctor/notes", save_notes_endpoint, methods=["POST"]),
    Route("/api/doctor/prescription-safety", prescription_safety_endpoint, methods=["POST"]),
    Route("/api/chat/start", chat_start_endpoint, methods=["POST"]),
    Route("/api/chat/message", chat_message_endpoint, methods=["POST"]),
]

# Static frontend files mount if production build exists
class SPAStaticFiles(StaticFiles):
    """Serve index.html for client-side routes while preserving asset 404s."""
    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except HTTPException as exc:
            if exc.status_code == 404 and "." not in Path(path).name:
                return await super().get_response("index.html", scope)
            raise


dist_dir = ROOT / "frontend" / "dist"
if dist_dir.is_dir():
    routes.append(Mount("/", app=SPAStaticFiles(directory=str(dist_dir), html=True), name="static"))

middleware = [
    Middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )
]

app = Starlette(debug=not bool(database_url()), routes=routes, middleware=middleware, lifespan=application_lifespan)

if __name__ == "__main__":
    import uvicorn
    print("Starting CareVision API on http://127.0.0.1:8000")
    uvicorn.run("app.server:app", host="127.0.0.1", port=8000, reload=False)

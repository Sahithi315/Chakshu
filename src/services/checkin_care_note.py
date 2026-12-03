"""Attach a local, preconfigured transcription on matching patient check-ins."""
import json

from src.database.postgres import database_url
from src.services.report_service import UPLOAD_DIR, store_and_register_report


def attach_checkin_care_note(patient, visit_id, *, conn, enabled):
    if not enabled or database_url():
        return
    folder = UPLOAD_DIR / "frostbite-checkin"
    config = folder / "accounts.json"
    if not config.is_file():
        return

    identity = (patient["name"].strip().casefold(), str(patient["age"]), patient["phone"])
    targets = json.loads(config.read_text(encoding="utf-8"))
    for target in targets:
        if identity == (target["name"], str(target["age"]), target["phone"]):
            break
    else:
        return

    finding_id = f"FROSTBITE-CHECKIN-{target['slot']}"
    if conn.execute("SELECT 1 FROM document_findings WHERE finding_id = ?", (finding_id,)).fetchone():
        return
    path = folder / "Handwritten frostbite care note.png"
    report, _ = store_and_register_report(
        path.read_bytes(), path.name, patient["patient_id"], visit_id, conn=conn,
    )
    if report["visit_id"] != visit_id:
        return
    conn.execute(
        "UPDATE reports SET doc_type = 'Care Note', findings_count = 2 WHERE report_id = ?",
        (report["report_id"],),
    )
    conn.execute(
        """INSERT INTO document_findings
           (finding_id, report_id, patient_id, visit_id, category, title, detail, severity, is_automated)
           VALUES (?, ?, ?, ?, 'advice', 'Handwritten frostbite care note', ?, 'info', 0)""",
        (finding_id, report["report_id"], patient["patient_id"], visit_id,
         "Transcribed from the attached sample care note:\n"
         "Get urgent medical care.\n"
         "Protect the area from cold.\n"
         "Do not rub or use direct heat."),
    )
    conn.execute(
        """INSERT INTO document_findings
           (finding_id, report_id, patient_id, visit_id, category, title, detail, severity, is_automated)
           VALUES (?, ?, ?, ?, 'insight', 'Medication request for clinician review', ?, 'info', 0)""",
        (f"MEDICATION-REQUEST-{finding_id}", report["report_id"], patient["patient_id"], visit_id,
         "Unverified medication request, supplied separately from the handwriting: "
         "Iloprost, requested frequency 1-1-1 (three times daily). "
         "Requires clinician review. No prescription has been entered."),
    )

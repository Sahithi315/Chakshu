# CareVision

**Intelligent Hospital Assistant**

> **Clinical Disclaimer**: Prototype for documentation and preparation assistance only. Synthetic data used. **This platform must never independently diagnose patients, prescribe medication, or replace clinical judgment.**

---

## 1. Overview & Vision

In hospital outpatient departments (OPDs), doctors typically have only 3–5 minutes per patient. Much of that time is lost asking repetitive intake questions, deciphering crumpled paper lab reports, or searching through unorganized records.

**CareVision** converts the patient's waiting room time (after receiving an OPD token) into a high-yield, structured pre-consultation summary:
- **Mobile-First Patient Intake**: Patients enter their reason for visit, symptom timeline, chronic conditions, current medications, and known allergies.
- **Physical Report Scanning & Document Upload**: Upload lab reports (PDF, JPG, PNG) via file selection or direct mobile camera capture.
- **Automated Clinical Data Extraction & Optional OCR**: Extracts lab test names, observed values, units, reference ranges, and out-of-range parameters. Digital PDFs use `pdfplumber`; photos and scanned PDFs use Tesseract when it is installed.
- **10–15 Second Single Summary Card**: Deterministically synthesized clinical card adhering to the exact clinician-oriented layout (TODAY, RELEVANT HISTORY, SAME COMPLAINT BEFORE, RED FLAG, CONFIRM IN ROOM).
- **Doctor Dashboard with Live Patient Search**: Search any patient instantly by Name, Phone, MRN (Patient ID), or Token number.
- **Clean Laboratory Review**: Structured tabular view of patient lab results without distraction (no inspect report modal).
- **Doctor Consultation Notes & Plan**: Direct clinical observation entry and treatment plan recording saved permanently to the patient's record.
- **Nurse Station**: Triage station for staff-assisted check-in and vital signs recording (BP, Pulse, Temp, SpO2, Blood Sugar).

---

## AI and Intelligent Automation Used

Chakshu runs its clinical workflow features locally. The optional staff Workflow help chatbot uses Gemini when `GEMINI_API_KEY` is set in the server-side `.env`. It sends only preset navigation prompts and falls back to the built-in guide when Gemini is unavailable.

| Capability | Implementation | Safety boundary |
| :--- | :--- | :--- |
| Symptom and negation extraction | ModernBERT-compatible token-classification interface with a local rule-based fallback; the current demo runs in `baseline` mode when no trained checkpoint is installed | Extracts keywords, duration, severity, and negation for clinician review; it does not diagnose |
| Temporal reasoning | Deterministic comparison of the current complaint, duration, vital signs, prior visits, and follow-up history | Surfaces chronology and change; it does not predict disease or outcome |
| Clinical brief synthesis | Evidence-linked, deterministic structured summary built from patient intake, nurse vitals, reports, and history | Not a generative-LLM diagnosis or treatment recommendation |
| Prescription safety assistant | Transparent local rules check incomplete directions, duplicate medicines, recorded allergy terms, and a small documented interaction ruleset | Warns the doctor but never adds, removes, or changes a medicine automatically |
| Report understanding and OCR | `pdfplumber` for text PDFs, optional Tesseract OCR plus image preprocessing for photos/scanned PDFs, followed by structured lab parsing | Missing OCR is reported explicitly; the system does not invent report values |
| Red-flag highlighting | Explicit, auditable combinations of symptoms and observations | Attention prompt only; final interpretation remains with clinical staff |

The active capabilities are exposed by the health endpoint:

```bash
curl http://127.0.0.1:8000/api/health
```

On the current development machine, the response reports `"model_mode":"baseline"` and `"tesseract_available":false`. Install the Tesseract executable to enable OCR for image-only reports; digitally generated PDFs continue to be parsed without it.

---

## 2. Architecture & Tech Stack

```
Team_404-Vision/
├── frontend/                      # Modern Vite + React 19 Frontend
│   ├── src/
│   │   ├── components/
│   │   │   ├── Navbar.jsx         # Role-aware card navigation and session actions
│   │   │   ├── DoctorDashboard.jsx# Live patient search, tokens, summary card, clean labs, doctor notes
│   │   │   ├── PatientRecords.jsx # Complete longitudinal visit history, labs & report archive
│   │   │   ├── SummaryCard.jsx    # Single summary card (10-15s read) with copy button
│   │   │   ├── PatientIntake.jsx  # 2-option intake (New MRN vs Returning Check-in) & camera upload
│   │   │   └── NurseStation.jsx   # OPD triage queue & vitals measurement recording
│   │   ├── App.jsx                # URL routes, role boundary, and protected pages
│   │   ├── main.jsx               # React entry point
│   │   └── index.css              # Image 5 theme: soft blue #edf4fa, rounded cards, pills
│   ├── dist/                      # Compiled production static bundle
│   ├── package.json               # React 19, Lucide icons, Vite
│   └── vite.config.js             # Vite configuration with proxy to port 8000
├── app/
│   ├── server.py                  # High-performance Starlette ASGI backend & REST API
│   └── app.py                     # Launcher / Streamlit dual-compatibility
├── src/
│   ├── database/
│   │   ├── schema.py              # SQLite relational schema, indexing, WAL mode
│   │   ├── connection.py          # Database connection manager with transaction safety
│   │   └── seed.py                # Synthetic patient database seeder
│   ├── services/
│   │   ├── auth_service.py        # Staff sessions, password verification, and role checks
│   │   ├── summary_service.py     # Deterministic brief and temporal context generator
│   │   ├── patient_service.py     # Patient registration, OPD visits, token issue, vitals, intake
│   │   ├── report_service.py      # Secure file storage, magic byte validation, SHA-256 deduplication
│   │   ├── ocr_service.py         # PDF text extraction and optional Tesseract OCR
│   │   ├── prescription_safety_service.py # Review-only medication safety checks
│   │   └── doctor_service.py      # Consultation notes persistence, doctor review decisions
│   ├── symptoms/
│   │   ├── infer.py               # Symptom extractor with local path handling & rule fallback
│   │   ├── model.py               # Token classification loader with validation
│   │   └── baseline.py            # Rule-based negation & symptom extraction engine
│   └── reports/
│       └── extract.py             # pdfplumber coordinate & bounding-box extractor
├── data/
│   ├── hospital.db                # Persistent SQLite database (3 pre-seeded synthetic patients)
│   ├── uploads/                   # Secure patient uploaded report store
│   └── synthetic_lab_reports/     # Synthetic PDF reports and manifest
├── tests/                         # 22 automated unit & integration tests
├── run.py                         # Single-command launcher for backend + React frontend
├── requirements.txt               # Python dependencies
└── README.md
```

---

## 3. UI Theme & Design System

The frontend has been built to match the provided clinical design specifications:
- **Design Inspiration (Image 5)**:
  - Background: Soft, calming clinical light blue (`#edf4fa`).
  - Cards: High-elevation rounded white containers (`border-radius: 20px`, soft box-shadow).
  - Navigation & Chips: Pill-shaped status badges, active queue chips, and tab buttons (`border-radius: 9999px`).
  - Search Bar: Prominent floating search bar with instant autocomplete to find patients by Name, Phone, MRN, or Token.
  - Fully responsive: Optimized for mobile phones (during patient check-in) and laptops/desktops (for doctor OPD consultation).
- **Single Summary Card (Image 4)**:
  - `PATIENT: <Name>, <Age> | MRN <ID> | <Nth> visit`
  - `TODAY`: Presenting complaint, timeline, pertinent negatives.
  - `RELEVANT HISTORY`: Comorbidities, active medications, key past diagnostics.
  - `SAME COMPLAINT BEFORE`: Past visits, past advice, adherence/follow-up status.
  - `⚠️ RED FLAG`: Priority warning banner if acute red flag combinations are detected (e.g. chest pain with exertion, acute severe hypertension, hypoxia).
  - `CONFIRM IN ROOM`: Targeted clinical verification checklist for the doctor.
  - `10-15 sec read` pill badge and one-click copy brief to clipboard.
- **Dedicated Patient Records Tab**:
  - Full longitudinal patient timeline displaying every past visit in chronological order (newest first).
  - Demographics banner with copyable short MRN (`P10482`), baseline conditions, allergies, and current medications.
  - Expandable visit cards detailing vitals, uploaded lab reports with direct file download links, extracted test findings, doctor examination notes, and treatment plans.
  - Aggregated patient report archive across all historical visits.

---

## 4. Quick Start & Running the Platform

### A. One-Command Production Launch (Recommended)

From the project root:

```bash
python run.py
```

This single command:
1. Initializes and seeds the SQLite database (`data/hospital.db`).
2. Checks the compiled Vite + React application in `frontend/dist`.
3. Starts the unified ASGI server on `http://127.0.0.1:8000`.

Open your browser at **`http://localhost:8000`** (or `http://127.0.0.1:8000`).

### Role-based routes and demo sign-in

- Role selection: `http://localhost:8000/`
- Patient check-in: `http://localhost:8000/patient/check-in`
- Staff sign-in: `http://localhost:8000/staff/login`
- Doctor queue: `http://localhost:8000/doctor/queue`
- Nurse queue: `http://localhost:8000/nurse/queue`

Synthetic demo staff accounts:

| Role | Username | Password |
| :--- | :--- | :--- |
| Doctor | `doctor.demo` | `Doctor123!` |
| Nurse | `nurse.demo` | `Nurse123!` |

For non-demo environments, set `CHAKSHU_DOCTOR_PASSWORD` and
`CHAKSHU_NURSE_PASSWORD` before initializing a fresh database. Staff sessions
are server-side and role-scoped; patient intake and report uploads use a
short-lived token tied to the current patient and visit.

---

### B. Development Mode (Hot Reload)

If you wish to edit frontend React components with instant hot module reloading:

**Terminal 1 (Backend API):**
```bash
python run.py
```

**Terminal 2 (Vite Frontend):**
```bash
cd frontend
npm.cmd run dev
```
Open **`http://localhost:5173`** (Vite automatically proxies `/api` calls to port 8000).

---

## 5. Synthetic Demonstration Patients

The fresh database seed contains coherent fictional records for immediate workflow testing:

| Patient | Age / Gender | Presenting concern | Meaningful context |
| :--- | :--- | :--- | :--- |
| Aarav Nair | 52 / Male | Diabetes follow-up with bilateral foot tingling | Current and prior vitals, diabetes history, medication history, a prior completed consultation, and a synthetic laboratory report |
| Meera Kulkarni | 46 / Female | Hypertension review with episodic headache | Elevated blood pressure, recent missed doses, penicillin rash history, a prior consultation, and a synthetic report |
| Imran Shaikh | 61 / Male | Dyslipidemia follow-up with fatigue | Current vitals, medication status requiring confirmation, and a synthetic lipid report |

The repository also includes `snehu_illustrative_iron_deficiency_sample.pdf` and `tools/reconcile_demo_data.py`. The reconciliation utility creates a coherent fictional Snehu demonstration record from that teaching report (including haemoglobin 9.8 g/dL, ferritin 8 ng/mL, and TIBC 460 µg/dL) while removing obsolete duplicate demo findings. All names, reports, and clinical details are synthetic.

Use the nurse or doctor search field to find a patient by name, MRN, phone number, or current token.

---

## 6. Physical Report Camera Scan & Medical Reports Display

### Physical-Report Camera Workflow
- **Take Photo of Report**:
  - **In-Browser Viewfinder**: Uses WebRTC `navigator.mediaDevices.getUserMedia` preferring the rear/environment camera (`facingMode: { ideal: "environment" }`) with a document framing guide and canvas snapshot capture.
  - **Device Camera Fallback**: Provides a native mobile camera capture button (`<input type="file" accept="image/*" capture="environment">`) for devices where in-browser media streams are restricted, denied, or non-HTTPS.
  - **Photo Preview Before Upload**: Patients inspect the captured document snapshot with one-click **Retake Photo** or **Upload Page**.
  - **Multi-Page Scanning**: Assigns a shared `group_id` for multi-page prescriptions and multi-page lab slips. Shows an attached page gallery and "+ Photograph Page X" button to scan subsequent pages without losing earlier pages.
  - **Track Cleanup**: Automatically stops all camera media tracks when closing the camera, switching tabs, or unmounting the component.
- **Upload Existing File**: Direct file selector supporting PDF, JPG, JPEG, and PNG files up to 15MB.
- **Laboratory Display (No Inspect Modal)**:
  - Extracted lab findings are cleanly formatted in an OPD tabular view (Investigation Name, Observed Result, Reference Range, Clinical Status).
  - The doctor sees the extracted clinical values directly without disruptive popups or PDF viewer overlays.
  - Original files are validated (magic bytes, MIME type) and deduplicated via SHA-256 in `data/uploads/`.

### Is OCR present?

The standalone A–Z handwriting pilot reads isolated English letters from PNG,
JPEG, and PDF files. For scanned PDF pages, it renders the page and runs the
character model. For pages with selectable English text, it removes non-letter
characters while preserving whitespace. Output is lowercase. Raster input
works best with dark, separated letters on a clean, light background. Connected
handwriting and prescription transcription require a line-level recognizer.

From the repository root:

```powershell
python tools/handwriting_ocr.py train "Chakshu_Handwriting_A-Z_Dataset (1).zip"
python tools/handwriting_ocr.py extract "path/to/scan.pdf"
```

The trainer writes `model.pt` and `evaluation.json` under
`output/handwriting_ocr/`. Validation and test each use one original crop per
letter, with all variants of those crops excluded from training. The evaluation
measures accuracy on held-out crops from the dataset's single writer.

For NIST Handwriting Sample Forms, the structured page OCR reads the
handwritten digit fields and the two alphabet fields. It aligns the page
using printed borders, crops the fields, and returns their values as JSON.
The free-text paragraph and personal-information fields are outside this
model's field coverage.

```powershell
python tools/hsf_ocr.py train hsf_page.zip --references tmp/hsfsys2_2.zip
python tools/hsf_ocr.py extract "path/to/handwriting-form.png"
```

The reference ZIP is the distribution file on NIST's
[Public Domain OCR page](https://www.nist.gov/services-resources/software/public-domain-ocr).
Training pairs the available reference prompts with their template IDs and
uses the shared digit prompt for additional training pages. Evaluation
holds out writers and reports character accuracy and exact-field accuracy
against the prompts. Writers sometimes deviate from the prompts. The
checkpoint and report are saved under `output/hsf_ocr/`. Extraction accepts
PNG, JPEG, and PDF files. Install `opencv-python` if `cv2` is unavailable.

Yes. OCR is implemented in `src/services/ocr_service.py`, with two report paths:

- Text-based PDFs are extracted locally with `pdfplumber` and do not need Tesseract.
- JPG, PNG, and image-only/scanned PDF pages use image preprocessing and Tesseract OCR.
- If Tesseract is unavailable, the API records a clear warning and returns no fabricated extraction. The original report remains available for review.

Check the local OCR capability directly:

```bash
python -c "from src.services.ocr_service import is_tesseract_available; print(is_tesseract_available())"
```

The current development machine returns `False`, so Tesseract must be installed and available on `PATH` before image OCR can run.

---

## 7. Returning Patient Recognition & Identity Verification

### Core Identifier Separation
- **Permanent Patient ID (MRN)**: Short, human-readable format (`P10482`, `P10001`+). Never changes across visits. Concurrency-safe sequential allocation with DB unique constraint. Backward-compatible with legacy `PAT-` IDs.
- **Visit ID**: Generated per encounter (`VIS-...`).
- **OPD Token**: Generated for today's queue (`T-101`, `T-102`). Never used as a patient identifier.

### Two-Option Check-in Workflow
1. **A. New Patient Registration**:
   - Patient provides Name, Phone, Age, Gender.
   - Automatic phone deduplication and name conflict checks.
   - Generates short permanent MRN (`P10001`+).
   - Shows prominent Permanent Patient ID Card with one-click **Copy Patient ID** action and explanation to save for future visits.
2. **B. Returning Patient Check-in**:
   - Patient enters their Short MRN (e.g. `P10482`).
   - Patient enters their registered mobile number for identity verification.
   - The system verifies phone matches the database record before exposing any personal or medical history.
   - Prefills known chronic conditions, current medications, and allergies.
   - Mints a new Visit ID and fresh OPD token without overwriting past visit records.
   - Includes **"Forgot your Patient ID?"** helper allowing search by registered phone number and name.

### Identity Matching & Conflict Handling
1. **Phone Normalization (`normalize_phone`)**: Automatically strips spaces, hyphens, country codes (`+91`, `91`), and leading `0` down to 10 standard digits.
2. **Name Consistency (`normalize_name`, `names_are_consistent`)**: Trims whitespace, strips salutations (`Mr.`, `Dr.`, `Mrs.`), and compares case-insensitively with support for word-order swapping (`Patel Ramesh` vs `Ramesh Patel`) and subset matches.
3. **Name Conflict Protection**:
   - If a mobile number is already registered to a different person, the system prevents silent merging or duplicate creation by raising `PatientNameConflictError` (HTTP 409 `status: "name_conflict"`).
   - The user/staff is presented with 3 clear options:
     - **"Yes, I am [Existing Name]"** (`confirm_existing=True`): Links to existing MRN.
     - **"Register as new patient / family member"** (`force_new=True`): Issues a new distinct MRN sharing the phone.
     - **"Edit details"**: Corrects phone or name typos.
4. **Double-Click & Refresh Idempotency**:
   - If a patient refreshes the page or double-clicks check-in while in `waiting` status today, the system safely returns their active visit and token without minting redundant tokens. Once the doctor saves consultation notes and marks the visit completed, a subsequent check-in correctly creates a new visit.

---

## 8. Dedicated Patient Records / Medical History Tab

- **Top Navigation & Direct Access**:
  - Available as the second tab (`Patient Records`) in the top navigation bar.
  - Linked directly from the Doctor Brief via **"View Full History in Patient Records"** button in the Past Consultations section.
  - Mobile bottom navigation includes direct shortcut.
- **Search & Patient Identification**:
  - Search by Short MRN (`P10482`), legacy ID (`PAT-...`), patient name, or registered phone number.
- **Comprehensive Clinical Profile**:
  - Demographics card with prominent MRN badge and one-click copy button.
  - Baseline clinical summary displaying recorded allergies, chronic conditions, active medications, and total visit count.
- **Chronological Visit Timeline (Newest First)**:
  - Each visit is rendered as an expandable card containing:
    - Visit metadata: Visit ID, date, time, and status.
    - Chief complaint and symptom duration.
    - Recorded vital signs (BP, Pulse, Temperature, SpO2, Blood Sugar) with abnormal flagging.
    - Uploaded medical reports with direct file download links (`/api/reports/{id}/file`).
    - Extracted laboratory findings in clean tabular format.
    - Doctor consultation notes, physical examination observations, and prescription advice.
    - Complete 10-15s Single Summary Card snapshot for that encounter.
- **Consolidated Reports Archive**:
  - Displays all laboratory tests, imaging, and prescriptions across all visits in a single table with download links, file sizes, and visit provenance.

---

## 9. Model Path Resolution & Symptom Extractor

### Root Cause of the Transformers `OSError: Repo id must be in the form...`
When the application previously called `Extractor(MODEL_DIR)` with an uncreated local directory:
1. Hugging Face Transformers assumed any non-existent local directory string was a model repository on Hugging Face Hub.
2. On Windows, local file paths containing drive letters (`C:`) and backslashes (`\`) fail Hugging Face Hub's regex pattern.
3. This triggered `OSError: Repo id must be in the form 'repo_name' or 'namespace/repo_name'`.

### Fix Implemented
- `src/symptoms/model.py`: Added `is_local_path()` and `validate_local_model_dir()`. Passes `local_files_only=True` to prevent remote HF Hub lookups.
- Missing checkpoints raise a clean `ModelNotFoundError` with training instructions instead of exposing a raw traceback.
- `src/symptoms/infer.py`: Implements `fallback_to_baseline=True` using the calibrated rule-based keyword and negation extractor (`src/symptoms/baseline.py`).
- The extractor is initialized once and cached by the server. Without a validated local checkpoint, the health endpoint reports `model_mode: "baseline"` and the application uses the deterministic fallback rather than attempting a network download.

To fine-tune the planned ModernBERT token classification model:
```bash
python -m src.symptoms.train_all --data data/symptoms/split
```

---

## 10. Automated Test Suite

Run all automated unit and integration tests:

```bash
python -m pytest -q
```

Tests cover:
- `test_patient_recognition.py` (13 tests):
  - Phone normalization: handles `+91 98765 43210`, `919876543210`, `09876543210`, spaces, hyphens.
  - Name consistency: handles case, salutations (`Mr.`, `Dr.`, `Mrs.`), name inversion (`Patel Ramesh` vs `Ramesh Patel`), and subset matches.
  - First-time patient registration with unique short MRN (`P10001`+).
  - Uniqueness and collision avoidance across multiple patient registrations.
  - Verified returning patient check-in flow with registered phone verification.
  - Rejection of returning patient check-in with mismatched phone number.
  - Rejection of unknown MRNs.
  - "Forgot MRN" lookup by registered mobile number and name.
  - Backward compatibility with legacy long IDs (`PAT-2026-XXXX`).
  - Identity name conflict detection raising `PatientNameConflictError` with `confirm_existing` and `force_new` resolution paths.
  - Token idempotency (reusing waiting token on double-click/refresh) and monotonic sequential allocation (`T-101`, `T-102`).
  - Multi-visit history preservation and doctor consultation notes retention.
- `test_patient_records.py` (6 tests):
  - Complete chronological visit timeline (newest first) with visit isolation, vitals, clean labs, and doctor notes.
  - Report lookup by report ID with secure file access.
  - Graceful handling of non-existent patient records.
  - Legacy ID resolution (`PAT-2026-2123D6`) across ASCII hyphens, Unicode en-dashes (`\u2013`), em-dashes (`\u2014`), URL-encoded paths (`%E2%80%93`), and whitespace.
  - Short MRN resolution (`P10001`+, case insensitivity, trimming).
  - Safe error handling for invalid/empty/unknown identifiers without raising unhandled exceptions.
- `test_camera_upload.py` (3 tests):
  - Magic byte validation for PNG, JPEG, and PDF documents; rejection of renamed executables or spoofed files.
  - Multi-page camera capture grouping under a shared `group_id`, associating pages with visit and patient.
  - Stored image report OCR extraction and graceful handling when Tesseract is or isn't installed.
- `test_model_loader.py` (6 tests): Transformers local path validation, missing checkpoints, negation extraction, and baseline fallback.
- `test_database.py` (4 tests): Patient registration, token sequence, vitals, intakes, and audit trails.
- `test_report_pipeline.py` (4 tests): Magic byte validation, file size limits, SHA-256 deduplication, and OCR extraction.
- `test_summary_service.py` (3 tests): Image 4 single summary card synthesis, red flag triggers, and gap detection.
- `test_doctor_workflow.py` (3 tests): Review decisions, doctor consultation notes persistence, and longitudinal lab trends.
- `test_end_to_end_workflow.py` (3 tests): Complete patient registration -> vitals -> intake -> report upload -> summary -> doctor notes lifecycle.
- `test_authenticated_lifecycle.py`: Role authentication and the complete patient -> nurse -> doctor -> records lifecycle, including queue removal after completion.
- `test_prescription_safety.py`: Incomplete directions, duplicate medicines, allergy terms, and documented interaction warnings without autonomous prescribing.

---

## 11. Patient Chatbot, Doctor Summary & LLM Failover Routing

Chakshu incorporates three connected clinical context preparation features designed with hard safety boundaries and automatic provider resilience:

### A. Patient Chatbot (Minimum-Questions Intake)

- **Mobile-First Conversational Interface**: Embedded directly in the patient check-in flow (`frontend/src/components/ChatIntake.jsx`), using the existing soft blue (`#edf4fa`) rounded card and pill button design system.
- **Session Auth**: Reuses the short-lived patient encounter token (`POST /api/chat/start` and `POST /api/chat/message`). No new credentials needed.
- **Question-Minimization Policy**:
  - Hard cap of **6 questions** (target 3–5 short, plain-language questions, under 25 words each).
  - **Never asks what is already known**: For returning patients, existing chronic conditions, medications, allergies, and prior visit history are passed as known facts and omitted from questioning.
  - Priority order: (1) chief complaint in patient's words, (2) onset / duration, (3) severity & progression, (4) targeted follow-up (missed doses, symptom changes), (5) optional closing.
  - Quick-reply pill buttons ("Less than a week", "Getting worse", etc.) plus free text, skip option, and a persistent "That's all / Done" button to finish early.
- **Deterministic Emergency Keyword Detection**:
  - Triggers on acute keywords (*chest pain*, *severe breathing difficulty*, *fainting*, *stroke signs*, etc.) using strict keyword matching in code (not LLM judgment).
  - Immediately displays a neutral directive: *"Please tell the nurse right now."* and marks the visit for staff triage without diagnostic commentary.
- **Server-Side State & Structured Parsing**:
  - Entire message history and collected fields reside in `chat_sessions` and `chat_messages` tables in SQLite.
  - Completed conversations are parsed into structured JSON adhering to the existing `intakes` schema with strict validation and one-shot repair.
- **Silent Fallback**: If all providers fail or are unconfigured, the UI silently falls back to the standard structured intake form pre-filled with whatever was collected.

### B. Fast-Readable Doctor Summary

- **Inputs**: Structured chatbot intake, nurse vitals, extracted lab results, and previous visit history.
- **10–15 Second Read Card Layout**:
  - `TODAY`: Presenting complaint, duration, severity, and associated symptoms.
  - `RELEVANT HISTORY`: Comorbidities, active medications, and baseline profile.
  - `SAME COMPLAINT BEFORE`: Prior visits, doctor examination notes, and past advice.
  - `ABNORMAL VALUES`: **Generated deterministically in code (NOT by an LLM)**:
    - Compares each observed lab value to printed reference ranges.
    - Flags only: test name, value, unit, reference range, `HIGH`/`LOW` flag, report date, and source report link.
    - Previous report comparison is expressed strictly as numbers only (e.g. `HbA1c 7.6% -> 8.1%`), with zero interpretive text.
  - `CONFIRM IN ROOM`: Targeted clinical checklist for the physician.
- **Strict Fact Verification & Output Validator**:
  - Every bullet phrased by an LLM must carry valid bracketed source IDs (e.g. `[intake_1]`, `[vitals_1]`, `[lab_2]`).
  - Output validator checks that every number, date, unit, and medicine name in generated text exists in the input facts.
  - Forbidden wording (*suggests*, *indicates*, *likely*, *probably*, *consistent with*, *may be due to*, *diagnosis*, *you should take*, dose-change advice) triggers immediate rejection.
  - On rejection, the router tries the next provider; if all fail, it falls back to the deterministic template summary.
  - Adds metadata fields: `"generated_by"` (provider name or `"deterministic"`) and `"fallback_used"` (`true`/`false`).

### C. Automatic LLM Failover Architecture

```
Patient Chat / Doctor Summary Request
                  │
                  ▼
         [ LLM Router ] (Latency Budget: 12s)
                  │
     ┌────────────┼────────────┐
     ▼            ▼            ▼
[ Anthropic ]  [ Gemini ]   [ OpenAI ]
   Claude       Gemini        GPT
 (Primary)    (Fallback 1) (Fallback 2)
     │            │            │
     └────────────┴────────────┘
                  │
         (All providers down / rejected)
                  │
                  ▼
  [ Deterministic Fallback Template / Form ]
```

- **Modular Package (`src/llm/`)**:
  - `base.py`: `LLMProvider` abstract base and normalized error classes (`RateLimitError`, `QuotaExhaustedError`, `TimeoutError`, `ServerError`, `AuthError`, `BadRequestError`).
  - `anthropic_provider.py`: Official Anthropic Python SDK adapter.
  - `gemini_provider.py`: Official Google Generative AI adapter.
  - `openai_provider.py`: Official OpenAI Python SDK adapter.
  - `router.py`: Ordered failover (`LLM_PROVIDER_ORDER`), per-provider circuit breaker, transient error jittered retries (max 1), short timeout (6s), and total latency budget (12s).
- **Circuit Breaker**: Skips rate-limited/quota-exhausted providers until `Retry-After` or cooldown expires (default 60s, 3600s for quota).
- **Health Monitoring**: `GET /api/health` reports per-provider configuration, availability, and cooldown remaining without exposing API keys.
- **Audit Logging**: Every turn and summary logs provider used, fallback status, and latency to `audit_logs` (zero PHI, zero keys).

---

## 12. Environment Setup & Failover Demo

### Environment Configuration

Copy the example environment template:

```bash
cp .env.example .env
```

Configure your provider order and keys in `.env`:

```env
LLM_PROVIDER_ORDER=anthropic,gemini,openai

ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-3-haiku-20240307

GEMINI_API_KEY=AIzaSy...
GEMINI_MODEL=gemini-3.5-flash-lite

OPENAI_API_KEY=sk-proj-...
OPENAI_MODEL=gpt-4o-mini

LLM_PER_PROVIDER_TIMEOUT=6.0
LLM_TOTAL_BUDGET=12.0
LLM_COOLDOWN_SECONDS=60.0
MAX_CHAT_QUESTIONS=6
```

### Manual Failover Demo

To verify seamless LLM failover without disrupting the user:

1. **Verify Baseline Health**:
   ```bash
   curl http://127.0.0.1:8000/api/health
   ```
   Inspect `"llm_providers"` to see all configured providers marked `available: true`.

2. **Trigger Failover via Invalid Primary Key**:
   Set `ANTHROPIC_API_KEY=invalid_dummy_key` in `.env` (or simulate a 429 rate limit).
3. **Initiate Patient Intake / Chat**:
   Open `http://localhost:8000/patient/check-in`, check in a patient, and start the intake chat.
4. **Observe Seamless Response**:
   - The primary provider (`anthropic`) fails authentication or rate limits.
   - The router logs `[LLMRouter] anthropic auth/bad-request ... failing over to gemini`.
   - The patient receives their question seamlessly from `gemini` with zero visible error.
   - Check `audit_logs` in SQLite: `details="provider=gemini turn=1"`.
5. **Verify Complete Fallback**:
   Unset all API keys. The chatbot automatically uses the pre-configured deterministic clinical template questions, and the doctor summary uses the deterministic evidence card. Zero 500 errors or broken flows.

---

## 13. Security, Privacy & Compliance

- **Multi-tenant Isolation**: All database queries are explicitly scoped to patient and visit identifiers.
- **Audit Logging**: All view actions, vitals entries, notes saves, and report uploads are logged in `audit_logs`.
- **Deduplication**: SHA-256 hashing prevents storage of duplicate documents.
- **Clinical Safety Boundary**: The summary, temporal reasoning, and prescription checks are review aids. They cannot independently diagnose, prescribe, or change medication.

## NAMCS 2024 archive

Search for `NAMCS` or a survey visit ID in Patient Records. The staff queues
contain live visits. NAMCS survey encounters are available through the Patient
Records archive.

## Supabase Patient Records

Set these server-only values in the environment or the git-ignored root .env:

```dotenv
SUPABASE_DB_URL=
CHAKSHU_DOCTOR_PASSWORD=
CHAKSHU_NURSE_PASSWORD=
```

Use the project's PostgreSQL connection string from the Supabase Connect
dialog (Session pooler for IPv4), with SSL enabled. Prefer sslmode=verify-full
and configure the Supabase root certificate when needed. The staff password
settings provision the doctor.demo and nurse.demo usernames using your own
passwords. Supply them on first setup.

With the app stopped, install the dependencies and import the archive before
starting the server. Include --migrate-local on a fresh destination if
existing SQLite patient histories and their original report files should be
copied. Staff sessions and credentials are provisioned separately.

```powershell
python -m pip install -r requirements.txt
python tools/import_supabase_records.py --migrate-local
python run.py
```

Patient Records can find the imported survey by searching NAMCS or a visit ID,
for example NAMCS-SURVEY-000002. ICD-10-CM codes, labels, explanations, and primary
status are displayed when available. The archive remains separate from the
active queue. With SUPABASE_DB_URL set, new clinical records and report files
are committed to PostgreSQL in the private chakshu schema, and staff-authorized
Records requests read from that database.

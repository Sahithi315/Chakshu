"""Gemini answers to fixed questions about the Chakshu workflow."""

import json
<<<<<<< HEAD
import time
import os
from urllib.parse import quote
from urllib.error import HTTPError
=======
import os
from urllib.parse import quote
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
from urllib.request import Request, urlopen

from dotenv import dotenv_values

from src.database.postgres import ROOT


TOPICS = {
    "intake": "Open Patient Check-in, register or verify the MRN, then complete the intake questions and select Save & Proceed to Report Upload.",
    "reports": "After saving intake, use the Reports step to upload a PDF or photo. Wait for the upload result, then select Finish Check-in.",
    "queue": "Sign in as nurse to record vitals or as doctor to open the visit queue and review a patient's intake and summary.",
    "records": "In the doctor workspace, open Patient Records and search by MRN or name. Select the patient to review their visit history.",
}


def workflow_answer(topic):
    return gemini_text(
        "Rewrite these Chakshu navigation directions as a friendly, concise answer. "
        "Keep the steps and labels accurate. Use plain text and only the information provided. "
        + TOPICS[topic]
    )


def gemini_text(prompt, *, generation_config=None):
    settings = {**dotenv_values(ROOT / ".env"), **os.environ}
    key = settings.get("GEMINI_API_KEY")
    if not key:
        raise ValueError("Gemini is not configured")
    model = quote(settings.get("GEMINI_MODEL") or "gemini-3.5-flash-lite", safe="")
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": generation_config or {"maxOutputTokens": 256},
    }
    request = Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
    )
<<<<<<< HEAD
    for attempt in range(2):
        try:
            with urlopen(request, timeout=12) as response:
                data = json.load(response)
            break
        except HTTPError as error:
            if error.code not in {429, 500, 502, 503, 504} or attempt == 1:
                raise
            time.sleep(0.5)
=======
    with urlopen(request, timeout=12) as response:
        data = json.load(response)
>>>>>>> 7a841058e60fc6de36bb3d14ea0c518d9c5049f0
    candidates = data.get("candidates") or []
    parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
    answer = " ".join(part.get("text", "") for part in parts if not part.get("thought")).strip()
    if not answer:
        raise ValueError("Gemini returned an empty answer")
    return answer

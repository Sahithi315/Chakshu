"""Gemini answers to fixed questions about the Chakshu workflow."""

import json
import os
import time
from urllib.error import HTTPError
from urllib.parse import quote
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


def gemini_text(prompt, *, generation_config=None, timeout=12, model_name=None, document=None):
    settings = {**dotenv_values(ROOT / ".env"), **os.environ}
    keys = tuple(dict.fromkeys(
        value.strip()
        for name in ("GEMINI_API_KEY", "GEMINI_FALLBACK_API_KEY")
        if (value := settings.get(name, "")) and value.strip()
    ))
    if not keys:
        raise ValueError("Gemini is not configured")
    model = quote(model_name or settings.get("GEMINI_MODEL") or "gemini-3.5-flash-lite", safe="")
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": generation_config or {"maxOutputTokens": 256},
    }
    if document:
        from base64 import b64encode

        mime_type, content = document
        payload["contents"][0]["parts"].append({
            "inlineData": {"mimeType": mime_type, "data": b64encode(content).decode("ascii")}
        })
    body = json.dumps(payload).encode()
    deadline = time.monotonic() + timeout
    for index, key in enumerate(keys):
        request = Request(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
            data=body,
            headers={"Content-Type": "application/json", "x-goog-api-key": key},
        )
        try:
            with urlopen(request, timeout=max(0.001, deadline - time.monotonic())) as response:
                data = json.load(response)
        except HTTPError as error:
            if error.code != 429 or index == len(keys) - 1 or time.monotonic() >= deadline:
                raise
            error.close()
        else:
            break
    candidates = data.get("candidates") or []
    parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
    answer = " ".join(part.get("text", "") for part in parts if not part.get("thought")).strip()
    if not answer:
        raise ValueError("Gemini returned an empty answer")
    return answer

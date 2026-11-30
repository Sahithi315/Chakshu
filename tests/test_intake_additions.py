"""Tests for the 3 intake additions:
1. Built-in questions available when Gemini fails or patient declines consent; external failover only when consented.
2. Every session/reply bound to authenticated visit; urgent prompt before any model call; follow-up limit and skip option kept.
3. Questions in patient's selected language (Hindi & English), saving answers for care team.
"""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, MagicMock

from starlette.testclient import TestClient

from src.database import schema
from src.database.connection import get_db
from src.services.intake_questions import (
    QUESTIONS, QUESTIONS_HI, MAX_FOLLOWUPS,
    next_question, is_urgent, summarize_visit_reason,
)


class IntakeAdditionsTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.original_db = schema.DEFAULT_DB_PATH
        schema.DEFAULT_DB_PATH = Path(self.temp_dir.name) / "test_intake.db"
        schema.init_db()

        from app.server import app
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        schema.DEFAULT_DB_PATH = self.original_db
        self.temp_dir.cleanup()

    # 1. Built-in questions & consent handling
    def test_declined_consent_uses_builtin_questions_locally(self):
        """When patient declines consent, built-in questions are served locally without calling Gemini."""
        with patch("src.services.intake_questions.gemini_text") as mock_gemini:
            res = next_question(
                reason="Mild backache",
                answers={},
                language="en",
                consent=False,
            )
            # Gemini must NOT be called
            mock_gemini.assert_not_called()
            self.assertEqual(res["source"], "builtin")
            self.assertIn(res["question_id"], QUESTIONS)
            self.assertEqual(res["question"], QUESTIONS[res["question_id"]])
            self.assertEqual(res["max_questions"], MAX_FOLLOWUPS)

    def test_gemini_failure_falls_back_to_builtin_questions(self):
        """When Gemini fails, fallback to built-in questions seamlessly."""
        with patch("src.services.intake_questions.gemini_text", side_effect=TimeoutError("Gemini timed out")):
            res = next_question(
                reason="Routine checkup",
                answers={},
                language="en",
                consent=True,
            )
            self.assertIn(res["source"], ["fallback", "builtin"])
            self.assertIn(res["question_id"], QUESTIONS)
            self.assertEqual(res["question"], QUESTIONS[res["question_id"]])

    def test_external_failover_when_consented(self):
        """When consented and Gemini fails, external failover router is tried."""
        fake_router = MagicMock()
        fake_provider = MagicMock()
        fake_provider.name = "anthropic"
        fake_router.providers = [fake_provider]
        fake_res = MagicMock()
        fake_res.text = json.dumps({"question_id": "location"})
        fake_res.provider = "anthropic"
        fake_router.generate.return_value = fake_res

        with patch("src.services.intake_questions.gemini_text", side_effect=Exception("Gemini 503")), \
             patch("src.llm.get_default_router", return_value=fake_router):
            res = next_question(
                reason="Knee stiffness",
                answers={},
                language="en",
                consent=True,
            )
            self.assertEqual(res["question_id"], "location")
            self.assertEqual(res["source"], "anthropic")
            self.assertEqual(res["question"], QUESTIONS["location"])

    # 2. Urgent prompts before any model call
    def test_urgent_prompt_before_any_model_call_english(self):
        """Urgent keyword (chest pain) returns urgent alert before calling any model."""
        with patch("src.services.intake_questions.gemini_text") as mock_gemini:
            res = next_question(
                reason="Sudden severe chest pain spreading to arm",
                answers={},
                language="en",
                consent=True,
            )
            # Must NOT call Gemini or any model
            mock_gemini.assert_not_called()
            self.assertTrue(res.get("urgent"))
            self.assertIn("Please tell the nurse", res.get("urgent_notice"))
            self.assertEqual(res["source"], "urgent_safety")

    def test_urgent_prompt_before_any_model_call_hindi(self):
        """Urgent Hindi keyword (सीने में दर्द) returns urgent alert in Hindi before calling any model."""
        with patch("src.services.intake_questions.gemini_text") as mock_gemini:
            res = next_question(
                reason="मुझे सीने में तेज दर्द हो रहा है",
                answers={},
                language="hi",
                consent=True,
            )
            mock_gemini.assert_not_called()
            self.assertTrue(res.get("urgent"))
            self.assertIn("नर्स", res.get("urgent_notice"))
            self.assertEqual(res["source"], "urgent_safety")

    def test_urgent_detector_keywords(self):
        """Test variety of urgent symptoms in English and Hindi."""
        self.assertTrue(is_urgent("Chest pain since 1 hour"))
        self.assertTrue(is_urgent("Difficulty breathing and shortness of breath"))
        self.assertTrue(is_urgent("Patient fainted in the waiting area"))
        self.assertTrue(is_urgent("सांस लेने में तकलीफ"))
        self.assertTrue(is_urgent("छाती में दर्द"))
        self.assertTrue(is_urgent("मरीज बेहोश हो गया"))
        self.assertFalse(is_urgent("Mild knee pain for 2 weeks"))
        self.assertFalse(is_urgent("Routine health checkup"))

    # 3. Multilingual questions (Hindi & English)
    def test_questions_in_hindi_selected_language(self):
        """When Hindi is selected, questions are returned in Hindi."""
        res = next_question(
            reason="कमर दर्द",
            answers={},
            language="hi",
            consent=False,
        )
        self.assertIn(res["question_id"], QUESTIONS_HI)
        self.assertEqual(res["question"], QUESTIONS_HI[res["question_id"]])
        # Verify question is actually in Devanagari Hindi
        self.assertTrue(any('\u0900' <= char <= '\u097F' for char in res["question"]))

    def test_followup_limit_and_skip(self):
        """Respect MAX_FOLLOWUPS = 3 and allow skipping questions."""
        answers = {
            "triggers": "Walking makes it worse",
            "change": "",  # Skipped question (empty answer)
            "impact": "Hard to sleep",
        }
        res = next_question(
            reason="Back pain",
            answers=answers,
            language="en",
            consent=False,
        )
        self.assertTrue(res.get("done"))
        self.assertEqual(res.get("max_questions"), 3)

    # 4. Authenticated visit binding via API
    def test_intake_question_endpoint_requires_auth(self):
        """Endpoint rejects requests without valid encounter auth token."""
        res = self.client.post("/api/intake/question", json={
            "visit_id": "V-FAKE",
            "reason": "Headache",
            "answers": {},
            "consent": False,
        })
        self.assertEqual(res.status_code, 401)

    def test_intake_question_endpoint_authenticated_flow(self):
        """Authenticated patient gets questions even with consent=False."""
        reg = self.client.post("/api/patients/register", json={
            "name": "Intake Test Patient",
            "phone": "9888877771",
            "age": 30,
            "gender": "Female",
        }).json()
        token = reg["patient_token"]
        visit_id = reg["visit"]["visit_id"]

        # Call with consent = False (declined consent)
        q_res = self.client.post(
            "/api/intake/question",
            json={
                "visit_id": visit_id,
                "reason": "Mild fever and cough",
                "answers": {},
                "consent": False,
                "language": "hi",
            },
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(q_res.status_code, 200)
        data = q_res.json()
        self.assertEqual(data["source"], "builtin")
        self.assertIn(data["question_id"], QUESTIONS_HI)
        self.assertEqual(data["question"], QUESTIONS_HI[data["question_id"]])

    def test_saving_answers_for_care_team(self):
        """Guided answers are saved to the visit intake and visible in clinical summary."""
        reg = self.client.post("/api/patients/register", json={
            "name": "Answers Care Team Patient",
            "phone": "9888877772",
            "age": 42,
            "gender": "Male",
        }).json()
        token = reg["patient_token"]
        patient_id = reg["patient"]["patient_id"]
        visit_id = reg["visit"]["visit_id"]

        guided_answers_text = (
            "Does it come and go, or is it there all the time?\nIt comes and goes mostly in the evening.\n\n"
            "What makes it better or worse, if anything?\nRest makes it slightly better."
        )

        intake_res = self.client.post(
            "/api/intake",
            json={
                "patient_id": patient_id,
                "visit_id": visit_id,
                "reason_for_visit": "Evening abdominal discomfort",
                "symptoms_text": f"Patient reports stomach pain.\n\n{guided_answers_text}",
                "duration": "1 to 2 weeks",
                "severity": "Mild (manageable)",
            },
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(intake_res.status_code, 200)
        summary = intake_res.json().get("summary", {})
        # Today section or raw facts must contain the intake answers
        with get_db() as conn:
            row = conn.execute("SELECT * FROM intakes WHERE visit_id = ?", (visit_id,)).fetchone()
            self.assertIsNotNone(row)
            self.assertIn("evening", row["symptoms_text"].lower())
            self.assertIn("rest", row["symptoms_text"].lower())


if __name__ == "__main__":
    unittest.main()

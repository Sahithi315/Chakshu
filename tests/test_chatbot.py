"""
Tests for patient chatbot intake service:
- Question cap compliance (<= 6)
- Skips already known fields
- Stops early on Done
- Emergency keyword triggers neutral nurse notice
- Structured output parsing
- Redaction of patient PHI before sending to LLM
- Seamless conversation continuation after mid-chat failover
- All providers fail -> graceful fallback
"""
from __future__ import annotations
import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch, MagicMock

from src.database.schema import init_db
from src.database.connection import get_db
from src.services.patient_service import (
    register_or_get_patient, create_visit, get_visit_details,
)
from src.services.chat_service import (
    start_chat_session, handle_chat_message, _has_emergency, _redact_phi,
    _safe_parse_intake, _extract_structured_intake, _skip_answered_question,
    _QUESTION_TEMPLATES, MAX_QUESTIONS,
)
from src.llm.base import LLMResult, RateLimitError
from src.llm.router import LLMRouter, _circuit_breaker


class FakeProvider:
    def __init__(self, name: str, responses: list = None):
        self.name = name
        self.responses = list(responses or [])
        self.call_count = 0
        self.prompts = []

    def is_configured(self):
        return True

    def generate(self, prompt, system="", max_tokens=1024, temperature=0.3, timeout=6.0, validator=None):
        self.call_count += 1
        self.prompts.append(prompt)
        if not self.responses:
            return LLMResult(text="Next question?", provider=self.name, model="fake", latency_ms=5.0)
        resp = self.responses.pop(0)
        if isinstance(resp, Exception):
            raise resp
        return LLMResult(text=str(resp), provider=self.name, model="fake", latency_ms=5.0)


class TestChatbot(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        for target, value in (
            ("src.database.postgres.database_url", None),
            ("src.database.connection.database_url", None),
            ("src.database.schema.DEFAULT_DB_PATH", Path(temp.name) / "chat.db"),
            ("src.llm.router.get_router", LLMRouter([])),
        ):
            patcher = patch(target, value) if isinstance(value, Path) else patch(target, return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)
        init_db()
        _circuit_breaker._cooldown_until.clear()
        _circuit_breaker._unhealthy.clear()
        # Register a test patient and visit
        p_res, _ = register_or_get_patient("9876543210", "Test Patient", 35, "Female")
        self.patient = p_res
        self.visit = create_visit(self.patient["patient_id"], allow_duplicate_today=True)

    def test_emergency_keyword_triggers_nurse_notice(self):
        """Emergency keywords immediately return nurse notice without diagnosing."""
        # 1. Deterministic helper
        self.assertTrue(_has_emergency("I have severe chest pain and breathlessness"))
        self.assertTrue(_has_emergency("Patient feels fainting"))
        self.assertFalse(_has_emergency("Mild headache for 2 days"))

        # 2. In-session chat message
        res = start_chat_session(self.visit["visit_id"], self.patient["patient_id"], {})
        session_id = res["session_id"]

        reply = handle_chat_message(session_id, "I have sudden chest pain and can't breathe")
        self.assertTrue(reply["done"])
        self.assertTrue(reply["emergency"])
        self.assertIn("Please tell the nurse right now", reply["message"])

        # Forbidden wording should NOT appear
        self.assertNotIn("diagnosis", reply["message"].lower())
        self.assertNotIn("likely", reply["message"].lower())

    def test_phi_redaction(self):
        """Phone numbers and emails must be redacted before sending to LLM."""
        text = "Call me at 9876543210 or email test.user@hospital.org"
        redacted = _redact_phi(text)
        self.assertNotIn("9876543210", redacted)
        self.assertNotIn("test.user@hospital.org", redacted)
        self.assertIn("[PHONE_REDACTED]", redacted)
        self.assertIn("[EMAIL_REDACTED]", redacted)

    def test_intake_preserves_narrative_and_extracts_allergy_history(self):
        narrative = (
            "I have been more tired for about a week. I have high blood pressure and take prescribed medication. "
            "I am allergic to penicillin, which caused a rash."
        )
        messages = [{"role": "patient", "content": narrative}]
        with patch("src.llm.router.get_router", return_value=None):
            intake = _extract_structured_intake(messages, {})
        self.assertEqual(intake["duration"], "about a week")
        self.assertIn("penicillin", intake["allergies"].lower())
        self.assertIn("rash", intake["allergies"].lower())
        self.assertEqual(intake["chronic_conditions"], "High blood pressure")
        self.assertIn("medication", intake["medications"].lower())
        self.assertEqual(intake["free_text_notes"], narrative)

    def test_duration_question_is_skipped_when_patient_already_stated_duration(self):
        question = _QUESTION_TEMPLATES["en"][1]
        messages = [{"role": "patient", "content": "I have had this for about a week."}]
        next_question = _skip_answered_question(question, 1, messages, "en")
        self.assertNotEqual(next_question, question)
        self.assertIn("severe", next_question.lower())

    def test_chat_does_not_repeat_a_question_after_patient_answers_no(self):
        repeated = _QUESTION_TEMPLATES["en"][3]
        messages = [
            {"role": "assistant", "content": repeated},
            {"role": "patient", "content": "No other symptoms"},
        ]
        next_question = _skip_answered_question(repeated, 3, messages, "en")
        self.assertIsNotNone(next_question)
        self.assertNotEqual(next_question, repeated)

    def test_never_exceeds_question_cap(self):
        """Chatbot never asks more than MAX_QUESTIONS (hard cap 6)."""
        res = start_chat_session(self.visit["visit_id"], self.patient["patient_id"], {})
        session_id = res["session_id"]

        q_count = 1
        for i in range(10):
            reply = handle_chat_message(session_id, f"Answer number {i+1}")
            if reply.get("done"):
                break
            q_count += 1

        self.assertLessEqual(q_count, MAX_QUESTIONS)

    def test_patient_stops_early_on_done(self):
        """Patient typing 'done' or 'that's all' immediately finalizes the session."""
        res = start_chat_session(self.visit["visit_id"], self.patient["patient_id"], {})
        session_id = res["session_id"]

        reply = handle_chat_message(session_id, "That's all / Done")
        self.assertTrue(reply["done"])
        self.assertIn("structured_intake", reply)

    def test_skips_known_fields_from_history(self):
        """Returning patient with known chronic conditions/meds skips asking for them."""
        known = {
            "chronic_conditions": "Hypertension, Type 2 Diabetes",
            "medications": "Metformin 500mg, Amlodipine 5mg",
            "allergies": "Penicillin",
            "is_returning": True,
        }
        provider = FakeProvider("gemini", ["What brings you in today?"])
        with patch("src.llm.router.get_router", return_value=LLMRouter([provider])):
            res = start_chat_session(self.visit["visit_id"], self.patient["patient_id"], known)
        self.assertEqual(res["question"], "What brings you in today?")
        self.assertIn("Chronic conditions on file:", provider.prompts[0])
        self.assertIn("Metformin 500mg", provider.prompts[0])
        self.assertEqual(res["quick_replies"], [])

    def test_mid_chat_failover_seamless(self):
        primary = FakeProvider("anthropic", ["What brings you in today?", RateLimitError("429")])
        backup = FakeProvider("gemini", ["Does walking change your symptoms?"])
        with patch("src.llm.router.get_router", return_value=LLMRouter([primary, backup])):
            start = start_chat_session(self.visit["visit_id"], self.patient["patient_id"], {})
            session_id = start["session_id"]
            self.assertEqual(start["question"], "What brings you in today?")
            duration = handle_chat_message(session_id, "I have an ulcer and a headache")
            self.assertEqual(duration["quick_replies"], ["<1 day", "1 day", "2-3 days", "4-6 days", "1 week", ">1 week"])
            severity = handle_chat_message(session_id, "2-3 days")
            self.assertEqual(severity["input_type"], "severity")
            handle_chat_message(session_id, "7/10")
            followup = handle_chat_message(session_id, "Fever too")
            self.assertEqual(followup["question"], "Does walking change your symptoms?")
            final = handle_chat_message(session_id, "Done")

        self.assertTrue(final["done"])
        intake = get_visit_details(self.visit["visit_id"])["intake"]
        self.assertEqual(intake["reason_for_visit"], "I have an ulcer and a headache")
        self.assertIn("Fever too", intake["symptoms_text"])
        self.assertEqual(intake["severity"], "7/10")
        self.assertEqual(intake["duration"], "2-3 days")

    def test_all_providers_fail_uses_deterministic_template(self):
        """When all LLM providers fail, chatbot uses deterministic template questions."""
        p1 = FakeProvider("anthropic", [RateLimitError("429")])
        p2 = FakeProvider("gemini", [RateLimitError("429")])
        test_router = LLMRouter([p1, p2])

        with patch("src.llm.router.get_router", return_value=test_router):
            res = start_chat_session(self.visit["visit_id"], self.patient["patient_id"], {})
            self.assertIsNotNone(res["question"])
            # Fallback template question
            self.assertIn("main reason", res["question"].lower())

            # Next answer should also get deterministic template question without error
            reply = handle_chat_message(res["session_id"], "Mild knee discomfort")
            self.assertFalse(reply.get("done"))
            self.assertIn("start", reply["question"].lower())
            self.assertIn("2-3 days", reply["quick_replies"])

    def test_structured_intake_saved_to_db(self):
        """Completed chatbot intake saves structured fields into database intakes table."""
        res = start_chat_session(self.visit["visit_id"], self.patient["patient_id"], {})
        session_id = res["session_id"]

        # Simulate full conversation then finalize
        handle_chat_message(session_id, "Persistent dry cough")
        handle_chat_message(session_id, "3 weeks")
        final = handle_chat_message(session_id, "done")

        self.assertTrue(final["done"])
        # Check intake in database
        visit_data = get_visit_details(self.visit["visit_id"])
        intake = visit_data.get("intake")
        self.assertIsNotNone(intake)
        self.assertIn("cough", (intake.get("reason_for_visit") or "").lower())


if __name__ == "__main__":
    unittest.main()

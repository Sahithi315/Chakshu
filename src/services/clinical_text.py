"""Small validation helpers for patient-entered clinical text."""

import re


def clean_clinical_entry(value):
    """Drop an obvious single-token keyboard mash while preserving clinical abbreviations."""
    text = " ".join(str(value or "").split())
    if re.fullmatch(r"[bcdfghjklmnpqrstvwxyz]{7,}", text, flags=re.IGNORECASE):
        return ""
    return text

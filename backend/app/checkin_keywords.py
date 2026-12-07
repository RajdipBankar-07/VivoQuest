"""
Symptom & note keyword configuration for daily patient check-ins.

STATUS: NEEDS CLINICAL REVIEW
This keyword list is intended for triage routing (setting alert_level=ADVISE_DOCTOR
and notifying the assigned nurse). VivoQuest never diagnoses conditions.
"""

from __future__ import annotations

# NEEDS CLINICAL REVIEW — edit this list to add/update English, Hindi, and Marathi keywords.
CHECKIN_ALERT_KEYWORDS: list[dict[str, object]] = [
    {"category": "fever", "terms": ["fever", "ताप", "बुखार"]},
    {"category": "pain", "terms": ["pain", "दुखणे", "दर्द"]},
    {"category": "breathless", "terms": ["breathless", "दम लागणे", "सांस"]},
    {"category": "chest_pain", "terms": ["chest pain", "छातीत दुखणे"]},
    {"category": "dizzy", "terms": ["dizzy", "चक्कर"]},
    {"category": "vomiting", "terms": ["vomiting", "उलटी"]},
    {"category": "bleeding", "terms": ["bleeding", "रक्त"]},
]


def detect_checkin_keywords(note: str, symptoms: list[str] | None = None) -> list[str]:
    """Return deduplicated matched keywords from symptoms and free-text note."""
    haystack_parts = [note or ""]
    if symptoms:
        haystack_parts.extend(str(s) for s in symptoms if s)
    haystack = " ".join(haystack_parts).strip()
    if not haystack:
        return []

    haystack_lower = haystack.lower()
    matched: list[str] = []
    seen: set[str] = set()
    for group in CHECKIN_ALERT_KEYWORDS:
        for term in group["terms"]:  # type: ignore[index]
            term_str = str(term).strip()
            if not term_str:
                continue
            if term_str.lower() in haystack_lower and term_str not in seen:
                seen.add(term_str)
                matched.append(term_str)
    return matched

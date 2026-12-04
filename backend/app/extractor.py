"""Replaceable discharge-summary plan extractor (fake implementation for Phase 5)."""


def extract_plan(file_bytes: bytes, file_name: str, mime_type: str) -> dict:
    """Extract a structured care plan from a discharge summary file.

    Returns a dict with: visits, medicines, nutrition_advice, follow_up.
    """
    _ = (file_bytes, file_name, mime_type)
    return {
        "visits": {
            "pattern": "Every day for 3 days, then every 2 days for 1 week",
            "dates": [
                "2026-12-05",
                "2026-12-06",
                "2026-12-07",
                "2026-12-09",
                "2026-12-11",
                "2026-12-13",
            ],
        },
        "medicines": [
            {
                "name": "Amoxicillin-Clavulanate 625 mg",
                "dose": "1 tablet",
                "timing": "Twice daily after meals",
                "duration": "5 days",
            },
            {
                "name": "Paracetamol 500 mg",
                "dose": "1 tablet",
                "timing": "When needed for fever (max 3/day)",
                "duration": "As needed",
            },
            {
                "name": "Metformin 500 mg",
                "dose": "1 tablet",
                "timing": "Twice daily after meals",
                "duration": "Continue",
            },
        ],
        "nutrition_advice": [
            "High-protein soft diet: dal, eggs, curd, khichdi",
            "Drink 2 litres of fluids daily",
            "Avoid sugar and fried food",
        ],
        "follow_up": {
            "date": "2026-12-16",
            "doctor": "Dr. Mehta",
            "notes": "Repeat blood test (CBC) before review",
        },
    }

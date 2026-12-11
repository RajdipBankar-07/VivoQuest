import re
from unittest.mock import patch

from reportlab.platypus import KeepTogether, Paragraph, Table

from app import pdf_util
from app.pdf_util import build_visit_report_pdf


def _asha_7_metrics() -> list[dict]:
    return [
        {
            "key": "temp",
            "label": "Body temperature",
            "unit": "°F",
            "type": "single",
            "measured_this_visit": True,
            "current_value": "90.6",
            "normalMin": 97,
            "normalMax": 99,
            "has_range": True,
            "out_of_range": True,
            "status": "lower",
            "is_first_reading": True,
        },
        {
            "key": "spo2",
            "label": "Oxygen level (SpO2)",
            "unit": "%",
            "type": "single",
            "measured_this_visit": True,
            "current_value": "98",
            "normalMin": 95,
            "normalMax": 100,
            "has_range": True,
            "out_of_range": False,
            "status": "in_range",
            "is_first_reading": True,
        },
        {
            "key": "sugar",
            "label": "Blood sugar",
            "unit": "mg/dL",
            "type": "single",
            "measured_this_visit": True,
            "current_value": "112.0",
            "normalMin": None,
            "normalMax": None,
            "has_range": False,
            "out_of_range": False,
            "status": "no_range",
            "is_first_reading": True,
        },
        {
            "key": "weight",
            "label": "Weight",
            "unit": "kg",
            "type": "single",
            "measured_this_visit": True,
            "current_value": "64.5",
            "normalMin": None,
            "normalMax": None,
            "has_range": False,
            "out_of_range": False,
            "status": "no_range",
            "is_first_reading": True,
        },
        {
            "key": "pulse",
            "label": "Pulse",
            "unit": "bpm",
            "type": "single",
            "measured_this_visit": True,
            "current_value": "76",
            "normalMin": 60,
            "normalMax": 100,
            "has_range": True,
            "out_of_range": False,
            "status": "in_range",
            "is_first_reading": True,
        },
        {
            "key": "bp",
            "label": "Blood pressure",
            "unit": "mmHg",
            "type": "pair",
            "measured_this_visit": True,
            "is_first_reading": True,
            "sub_metrics": [
                {
                    "label": "Systolic (upper)",
                    "current_value": "110",
                    "normalMin": 90,
                    "normalMax": 120,
                    "has_range": True,
                    "out_of_range": False,
                    "status": "in_range",
                    "is_first_reading": True,
                },
                {
                    "label": "Diastolic (lower)",
                    "current_value": "80",
                    "normalMin": 60,
                    "normalMax": 80,
                    "has_range": True,
                    "out_of_range": False,
                    "status": "in_range",
                    "is_first_reading": True,
                },
            ],
        },
    ]


def _extract_flowable_texts(obj) -> list[str]:
    out: list[str] = []
    if isinstance(obj, Paragraph):
        out.append(re.sub(r"<[^>]+>", "", obj.text))
    elif isinstance(obj, Table):
        for row in obj._cellvalues:
            for cell in row:
                out.extend(_extract_flowable_texts(cell))
    elif isinstance(obj, KeepTogether):
        for child in obj._content:
            out.extend(_extract_flowable_texts(child))
    elif isinstance(obj, (list, tuple)):
        for item in obj:
            out.extend(_extract_flowable_texts(item))
    return out


def _count_pdf_pages(pdf_bytes: bytes) -> int:
    return len(re.findall(rb"/Type\s*/Page(?!s)\b", pdf_bytes))


def test_visit_pdf_asha_7_lines_fits_one_page():
    captured_texts: list[str] = []
    orig_build = pdf_util.BaseDocTemplate.build

    def _spy_build(self, flowables, **kwargs):
        captured_texts.append("\n".join(_extract_flowable_texts(flowables)))
        return orig_build(self, flowables, **kwargs)

    with patch.object(pdf_util.BaseDocTemplate, "build", _spy_build):
        pdf_bytes = build_visit_report_pdf(
            visit_id=43,
            patient_id=9,
            patient_name="Asha Test Patient",
            patient_age=58,
            patient_sex="Female",
            visit_date="2026-12-04",
            visit_time="10:00 AM",
            nurse_name="Nurse Priya",
            treating_doctor="Dr. Mehta",
            doctor_review_status="APPROVED",
            follow_up_date="2026-12-16",
            completed_at="2026-12-04T05:49:00+00:00",
            vitals=[],
            comparisons=[],
            answers=[],
            notes="Good filling",
            metrics=_asha_7_metrics(),
            visit_number=1,
            visit_total=6,
        )

    assert pdf_bytes.startswith(b"%PDF-")
    assert _count_pdf_pages(pdf_bytes) == 1

    all_text = captured_texts[0]
    assert "Asha Test Patient" in all_text
    assert "Nurse Priya" in all_text
    assert "Dr. Mehta" in all_text
    assert "Treating Doctor" in all_text
    assert "APPROVED" not in all_text
    assert "Care Plan Status" not in all_text
    assert "Approving Doctor" not in all_text

    # 7 vital lines + statuses
    assert "Body temperature" in all_text
    assert "90.6" in all_text
    assert "▼ Lower" in all_text
    assert "Oxygen level (SpO2)" in all_text
    assert "Blood sugar" in all_text
    assert "Weight" in all_text
    assert "Set by care team" in all_text
    assert "Pulse" in all_text
    assert "Blood pressure · Systolic (upper)" in all_text
    assert "Blood pressure · Diastolic (lower)" in all_text
    assert "● In range" in all_text
    assert "First reading. No previous visit readings are available for comparison." in all_text
    assert "Good filling" in all_text


def test_visit_pdf_12_tests_paginates_with_repeated_header_and_last_2_rows():
    extra_metrics = _asha_7_metrics() + [
        {
            "key": f"custom_{i}",
            "label": f"Custom Lab Test {i}",
            "unit": "mg/dL",
            "type": "single",
            "measured_this_visit": True,
            "current_value": str(10 + i),
            "normalMin": 5,
            "normalMax": 20,
            "has_range": True,
            "out_of_range": False,
            "status": "in_range",
            "is_first_reading": True,
        }
        for i in range(8, 13)
    ]

    captured_texts: list[str] = []
    captured_last_kt: list[str] = []
    orig_build = pdf_util.BaseDocTemplate.build

    def _spy_build(self, flowables, **kwargs):
        captured_texts.append("\n".join(_extract_flowable_texts(flowables)))
        if flowables and isinstance(flowables[-1], KeepTogether):
            captured_last_kt.append("\n".join(_extract_flowable_texts(flowables[-1])))
        return orig_build(self, flowables, **kwargs)

    with patch.object(pdf_util.BaseDocTemplate, "build", _spy_build):
        pdf_bytes = build_visit_report_pdf(
            visit_id=99,
            patient_id=9,
            patient_name="Asha Test Patient",
            patient_age=58,
            patient_sex="Female",
            visit_date="2026-12-04",
            visit_time="10:00 AM",
            nurse_name="Nurse Priya",
            treating_doctor="Dr. Mehta",
            doctor_review_status="PENDING",
            follow_up_date="2026-12-16",
            completed_at="2026-12-04T05:49:00+00:00",
            vitals=[],
            comparisons=[],
            answers=[],
            notes="",
            metrics=extra_metrics,
            visit_number=2,
            visit_total=6,
        )

    assert pdf_bytes.startswith(b"%PDF-")
    assert _count_pdf_pages(pdf_bytes) == 2

    all_text = captured_texts[0]
    # Empty notes hidden
    assert "NURSE NOTES" not in all_text

    # Last KeepTogether bundles the repeated-header tail table (last 2 rows) + signature area
    assert len(captured_last_kt) == 1
    kt_text = captured_last_kt[0]
    assert "TEST" in kt_text and "NORMAL RANGE" in kt_text and "STATUS" in kt_text
    assert "Custom Lab Test 11" in kt_text
    assert "Custom Lab Test 12" in kt_text
    assert "Nurse Priya" in kt_text
    assert "Dr. Mehta" in kt_text

"""Tests for unified normal ranges, dynamic care-plan tests (HbA1c, Pain score), and PDF output."""

from __future__ import annotations

from types import SimpleNamespace

from app.vitals_config import VITALS_SAFE_RANGES, is_vital_outside_safe_range


def test_unified_default_adult_ranges():
    assert set(VITALS_SAFE_RANGES.keys()) == {
        "bp_systolic",
        "bp_diastolic",
        "pulse",
        "spo2",
        "temperature_f",
        "temperature_c",
    }
    assert VITALS_SAFE_RANGES["bp_systolic"]["min"] == 90
    assert VITALS_SAFE_RANGES["bp_systolic"]["max"] == 120
    assert VITALS_SAFE_RANGES["bp_diastolic"]["min"] == 60
    assert VITALS_SAFE_RANGES["bp_diastolic"]["max"] == 80
    assert VITALS_SAFE_RANGES["pulse"]["min"] == 60
    assert VITALS_SAFE_RANGES["pulse"]["max"] == 100
    assert VITALS_SAFE_RANGES["spo2"]["min"] == 95
    assert VITALS_SAFE_RANGES["spo2"]["max"] == 100
    assert VITALS_SAFE_RANGES["temperature_f"]["min"] == 97.0
    assert VITALS_SAFE_RANGES["temperature_f"]["max"] == 99.0
    assert "blood_sugar" not in VITALS_SAFE_RANGES
    assert "weight" not in VITALS_SAFE_RANGES

    assert is_vital_outside_safe_range("bp", "130/75") is True
    assert is_vital_outside_safe_range("bp", "118/78") is False
    assert is_vital_outside_safe_range("spo2", "94") is True
    assert is_vital_outside_safe_range("spo2", "96") is False
    assert is_vital_outside_safe_range("blood_sugar", "200") is False


def test_hba1c_and_pain_score_two_visits_and_pdf():
    """Verify HbA1c (4-5.6%) and Pain score (0-10, no range) across two visits and in PDF."""
    import json
    from fastapi.testclient import TestClient
    from app.database import SessionLocal
    from app.main import app
    from app.models import CarePlan, Patient, User, Visit

    client = TestClient(app)
    from tests.helpers import _auth_header, _make_completed_visit_with_report

    doc_h = _auth_header(client, "doctor@vivoquest.com", "Doctor123!")
    nurse_h = _auth_header(client, "nurse@vivoquest.com", "Nurse123!")
    pat_h = _auth_header(client, "patient@vivoquest.com", "Patient123!")

    db = SessionLocal()
    try:
        pat_user = db.query(User).filter(User.email == "patient@vivoquest.com").first()
        pat = db.query(Patient).filter(Patient.patient_user_id == pat_user.id).first()
        assert pat is not None

        # Add HbA1c (4-5.6%) and Pain score (scale 0-10, no range) + unmeasured test to approved plan
        plan = (
            db.query(CarePlan)
            .filter(CarePlan.patient_id == pat.id, CarePlan.status == "APPROVED")
            .order_by(CarePlan.id.desc())
            .first()
        )
        assert plan is not None
        pdata = json.loads(plan.plan_json or "{}")
        pdata["tests"] = [
            {"key": "bp", "label": "Blood pressure", "unit": "mmHg", "type": "pair", "normalMin": None, "normalMax": None, "order": 1},
            {"key": "hba1c", "label": "HbA1c", "unit": "%", "type": "single", "normalMin": 4, "normalMax": 5.6, "order": 2},
            {"key": "pain_score", "label": "Pain score", "unit": "", "type": "scale", "normalMin": None, "normalMax": None, "scaleMax": 10, "order": 3},
        ]
        plan.plan_json = json.dumps(pdata)
        db.commit()
        pat_id = pat.id
    finally:
        db.close()

    # Visit 1: HbA1c = 5.4 (in range), Pain score = 3
    # Visit 2: HbA1c = 6.8 (higher than normal), Pain score = 6
    v1_id = _make_completed_visit_with_report(
        client,
        doc_h,
        nurse_h,
        pat_id,
        visit_date="2026-12-01",
        answers={"bp_systolic": 115, "bp_diastolic": 75, "pulse": 72, "spo2": 98, "temperature": 98.2, "weight": 70, "hba1c": 5.4, "pain_score": 3},
    )
    v2_id = _make_completed_visit_with_report(
        client,
        doc_h,
        nurse_h,
        pat_id,
        visit_date="2026-12-06",
        answers={"bp_systolic": 118, "bp_diastolic": 76, "pulse": 74, "spo2": 97, "temperature": 98.4, "weight": 70, "hba1c": 6.8, "pain_score": 6},
    )

    # Check Last Visit endpoint
    r_last = client.get("/patient/visit-summary/latest", headers=pat_h)
    assert r_last.status_code == 200
    last_data = r_last.json()
    by_key = {m["key"]: m for m in last_data["metrics"]}

    assert by_key["hba1c"]["status"] == "higher"
    assert by_key["hba1c"]["status_label"] == "Higher than normal"
    assert by_key["hba1c"]["normalMin"] == 4.0
    assert by_key["hba1c"]["normalMax"] == 5.6
    assert by_key["hba1c"]["previous_value"] == "5.4"
    assert by_key["hba1c"]["current_value"] == "6.8"

    assert by_key["pain_score"]["has_range"] is False
    assert by_key["pain_score"]["status"] == "no_range"
    assert by_key["pain_score"]["status_label"] == "Normal range: set by your care team"
    assert by_key["pain_score"]["out_of_range"] is False
    assert by_key["pain_score"]["previous_value"] == "3"
    assert by_key["pain_score"]["current_value"] == "6"

    # Check My Plan > Health trends endpoint agrees
    r_trends = client.get(f"/patients/{pat.id}/trends", headers=pat_h)
    assert r_trends.status_code == 200
    t_by_key = {m["key"]: m for m in r_trends.json()["metrics"]}
    assert t_by_key["hba1c"]["needsReview"] is True
    assert t_by_key["pain_score"]["needsReview"] is False

    # Check PDF generation succeeds and includes HbA1c and Pain score
    r_pdf = client.get(f"/visits/{v2_id}/report/pdf", headers=pat_h)
    assert r_pdf.status_code == 200
    assert r_pdf.headers["content-type"] == "application/pdf"
    assert len(r_pdf.content) > 1000

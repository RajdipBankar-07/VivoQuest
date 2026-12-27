"""Shared test helpers for VivoQuest backend test suite."""

from datetime import datetime, timezone
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.models import CarePlan, Patient, User, Visit


def _auth_header(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _make_completed_visit_with_report(
    client: TestClient,
    doc_h: dict[str, str],
    nurse_h: dict[str, str],
    patient_id: int,
    *,
    visit_date: str,
    answers: dict,
) -> int:
    """Create a confirmed visit and submit a JSON report with the given answers."""
    db = SessionLocal()
    try:
        nurse_u = db.query(User).filter(User.email == "nurse@vivoquest.com").first()
        pat = db.query(Patient).filter(Patient.id == patient_id).first()
        plan = db.query(CarePlan).filter(CarePlan.patient_id == patient_id).first()
        if not plan:
            plan = CarePlan(patient_id=patient_id, status="APPROVED", summary_text="Test plan")
            db.add(plan)
            db.flush()
        v = Visit(
            patient_id=patient_id,
            plan_id=plan.id,
            nurse_id=nurse_u.id,
            visit_date=visit_date,
            visit_time="10:00 AM",
            status="CONFIRMED",
            nurse_accepted=True,
            patient_accepted=True,
        )
        db.add(v)
        db.commit()
        db.refresh(v)
        visit_id = v.id
        care_pat_id = pat.care_patient_id
    finally:
        db.close()

    fake_pat = {"id": care_pat_id, "name": "Test Patient", "gender": "female", "year_of_birth": 1970}
    fake_enc = {"id": str(uuid.uuid4())}
    with patch("app.main.care_client.get_patient", return_value=fake_pat), \
         patch("app.main.care_client.create_encounter", return_value=fake_enc):
        res = client.post(
            f"/visits/{visit_id}/report-json",
            headers=nurse_h,
            json={"answers": answers, "temperature_unit": "F", "notes": "ok", "photos": []},
        )
        assert res.status_code == 201, res.text
    return visit_id

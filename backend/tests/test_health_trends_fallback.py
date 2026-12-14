"""Tests for My Plan > Health trends fallback, generic metrics, and alert deduplication."""

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from app.alerts_service import evaluate_visit_report_alerts
from app.auth import hash_password
from app.database import SessionLocal
from app.main import app
from app.models import HealthAlert, Patient, Role, User, Visit, VisitReport
from app.seed import seed_roles_and_admin


def _login(client: TestClient, email: str) -> str:
    res = client.post("/auth/login", json={"email": email, "password": "TestPass123!"})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def _setup_patient(email: str, name: str) -> tuple[int, int, int]:
    db = SessionLocal()
    try:
        seed_roles_and_admin(db, hash_password)
        pat_role = db.query(Role).filter(Role.name == "patient").first()
        nurse_role = db.query(Role).filter(Role.name == "nurse").first()
        u = db.query(User).filter(User.email == email).first()
        if not u:
            u = User(email=email, full_name=name, password_hash=hash_password("TestPass123!"), role_id=pat_role.id, is_active=True)
            db.add(u)
            db.flush()
        nu = db.query(User).filter(User.email == "ht_nurse@vivoquest.com").first()
        if not nu:
            nu = User(email="ht_nurse@vivoquest.com", full_name="HT Nurse", password_hash=hash_password("TestPass123!"), role_id=nurse_role.id, is_active=True)
            db.add(nu)
            db.flush()
        pat = db.query(Patient).filter(Patient.patient_user_id == u.id).first()
        if not pat:
            pat = Patient(care_patient_id=f"care-ht-{u.id}", patient_user_id=u.id, created_by=u.id, assigned_nurse_id=nu.id)
            db.add(pat)
            db.flush()
        db.commit()
        return u.id, pat.id, nu.id
    finally:
        db.close()


def test_trends_returns_snapshot_and_earlier_generic_metrics_when_care_offline():
    _, pat_id, nurse_id = _setup_patient("ht_pat1@vivoquest.com", "Health Trends Patient")
    d1 = (datetime.now(timezone.utc) - timedelta(days=9)).date().isoformat()
    d2 = (datetime.now(timezone.utc) - timedelta(days=2)).date().isoformat()

    db = SessionLocal()
    try:
        db.query(HealthAlert).filter(HealthAlert.patient_id == pat_id).delete()
        old_vids = [v.id for v in db.query(Visit).filter(Visit.patient_id == pat_id).all()]
        if old_vids:
            db.query(VisitReport).filter(VisitReport.visit_id.in_(old_vids)).delete(synchronize_session=False)
            db.query(Visit).filter(Visit.id.in_(old_vids)).delete(synchronize_session=False)

        v1 = Visit(patient_id=pat_id, nurse_id=nurse_id, visit_date=d1, visit_time="10:00 AM", status="COMPLETED")
        v2 = Visit(patient_id=pat_id, nurse_id=nurse_id, visit_date=d2, visit_time="10:00 AM", status="COMPLETED")
        db.add_all([v1, v2])
        db.flush()

        import json
        r1 = VisitReport(
            visit_id=v1.id,
            submitted_by=nurse_id,
            sync_status="SYNCED",
            care_encounter_id="enc-1",
            report_json=json.dumps({
                "visit_id": v1.id,
                "visit_date": d1,
                "vitals": [
                    {"key": "bp", "name": "Blood pressure", "value": "130/85", "unit": "mmHg"},
                    {"key": "blood_sugar", "name": "Blood sugar", "value": "145", "unit": "mg/dL"},
                ],
                "answers": [],
            }),
        )
        r2 = VisitReport(
            visit_id=v2.id,
            submitted_by=nurse_id,
            sync_status="SYNCED",
            care_encounter_id="enc-2",
            report_json=json.dumps({
                "visit_id": v2.id,
                "visit_date": d2,
                "vitals": [
                    {"key": "bp", "name": "Blood pressure", "value": "160/150", "unit": "mmHg"},
                    {"key": "pulse", "name": "Pulse", "value": "180", "unit": "bpm"},
                    {"key": "spo2", "name": "Oxygen level (SpO2)", "value": "80", "unit": "%"},
                    {"key": "temperature", "name": "Body temperature", "value": "86.0", "unit": "°F"},
                    {"key": "weight", "name": "Weight", "value": "85.0", "unit": "kg"},
                ],
                "answers": [],
            }),
        )
        db.add_all([r1, r2])
        db.commit()

        # Verify alert deduplication on repeated evaluation
        rep_payload = {"visit_id": v2.id, "visit_date": d2, "vitals": json.loads(r2.report_json)["vitals"], "answers": [], "notes": ""}
        evaluate_visit_report_alerts(db, visit=v2, current_report=rep_payload, previous_report=None)
        c1 = db.query(HealthAlert).filter(HealthAlert.patient_id == pat_id).count()
        evaluate_visit_report_alerts(db, visit=v2, current_report=rep_payload, previous_report=None)
        c2 = db.query(HealthAlert).filter(HealthAlert.patient_id == pat_id).count()
        assert c1 > 0
        assert c2 == c1
    finally:
        db.close()

    client = TestClient(app)
    tok = _login(client, "ht_pat1@vivoquest.com")
    with patch("app.main._build_report_from_care", side_effect=httpx.ConnectError("CARE offline")):
        res = client.get(f"/patients/{pat_id}/trends", headers={"Authorization": f"Bearer {tok}"})
    assert res.status_code == 200, res.text
    data = res.json()
    keys = {m["key"] for m in data["metrics"]}
    assert {"bp", "pulse", "spo2", "temperature", "weight", "blood_sugar"}.issubset(keys)
    bp = next(m for m in data["metrics"] if m["key"] == "bp")
    assert len(bp["readings"]) == 2
    assert all("recorded_at" in r for r in bp["readings"])


def test_new_patient_with_no_readings_returns_empty_metrics():
    _, pat_id, _ = _setup_patient("ht_empty@vivoquest.com", "Empty Patient")
    client = TestClient(app)
    tok = _login(client, "ht_empty@vivoquest.com")
    res = client.get(f"/patients/{pat_id}/trends", headers={"Authorization": f"Bearer {tok}"})
    assert res.status_code == 200
    assert res.json()["metrics"] == []
    assert res.json()["points"] == []

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from app.alerts_service import (
    evaluate_visit_report_alerts,
    sync_missed_medicine_alerts,
)
from app.database import SessionLocal
from app.models import CarePlan, Patient, Reminder, User, Visit
from app.pdf_util import build_visit_report_pdf


def test_pdf_generator_multi_section_and_comparison():
    pdf = build_visit_report_pdf(
        visit_id=43,
        patient_id=9,
        patient_name="Asha Devi",
        patient_age=68,
        patient_sex="female",
        visit_date="2026-04-02",
        visit_time="10:00 AM",
        nurse_name="Nurse Priya",
        treating_doctor="Dr. Mehta",
        doctor_review_status="APPROVED",
        follow_up_date="2026-04-10",
        completed_at="2026-04-02T10:45:00+00:00",
        vitals=[
            {"name": "Blood pressure", "value": "152/94", "unit": "mmHg", "highlight": True},
            {"name": "Pulse", "value": "82", "unit": "bpm", "highlight": False},
        ],
        comparisons=[
            {
                "vital_key": "bp_systolic",
                "label": "Blood Pressure (Systolic)",
                "current_value": "152",
                "unit": "mmHg",
                "previous_value": "120",
                "previous_date": "2026-03-28",
                "delta": 32.0,
                "direction": "increasing",
                "change_text": "+32 mmHg (increased)",
                "status": "attention",
            }
        ],
        answers=[{"label": "Wound clean", "value": "Yes", "highlight": False}],
        notes="Patient advised to rest and monitor blood pressure.",
        photo_count=0,
    )
    assert pdf.startswith(b"%PDF-1.4")
    assert b"Page 1 of 1" in pdf
    assert b"VIVOQUEST HOME CARE" in pdf
    assert b"Asha Devi" in pdf


def test_health_alerts_comparison_missed_dose_and_critical_lock():
    db = SessionLocal()
    try:
        admin = db.query(User).filter(User.email == "admin@vivoquest.com").first()
        pat = Patient(care_patient_id="care-alert-test-1", created_by=admin.id)
        db.add(pat)
        db.commit()
        db.refresh(pat)

        pf_dummy_plan = CarePlan(
            patient_id=pat.id,
            file_id=1,
            status="APPROVED",
            plan_json='{"follow_up": {"date": "2026-04-10", "doctor": "Dr. Rao"}}',
            created_by=admin.id,
        )
        # Use existing file if present, else skip FK by querying first file or creating patient_file
        from app.models import PatientFile

        pf = db.query(PatientFile).first()
        if not pf:
            pf = PatientFile(
                patient_id=pat.id,
                care_file_id="care-file-alert-1",
                file_name="d.pdf",
                mime_type="application/pdf",
                size_bytes=100,
                uploaded_by=admin.id,
            )
            db.add(pf)
            db.commit()
            db.refresh(pf)
        pf_dummy_plan.file_id = pf.id
        db.add(pf_dummy_plan)
        db.commit()
        db.refresh(pf_dummy_plan)

        visit = Visit(
            patient_id=pat.id,
            plan_id=pf_dummy_plan.id,
            visit_date="2026-04-02",
            visit_time="10:00 AM",
            status="COMPLETED",
        )
        db.add(visit)
        db.commit()
        db.refresh(visit)

        prev_rep = {
            "visit_id": 1,
            "visit_date": "2026-03-28",
            "vitals": [{"name": "Blood pressure", "value": "118/76", "unit": "mmHg"}],
            "answers": [],
        }
        curr_rep = {
            "visit_id": visit.id,
            "visit_date": "2026-04-02",
            "vitals": [{"name": "Blood pressure", "value": "188/118", "unit": "mmHg"}],
            "answers": [],
        }
        alerts = evaluate_visit_report_alerts(db, visit=visit, current_report=curr_rep, previous_report=prev_rep)
        assert any(a.alert_type == "vital_threshold" and a.is_critical for a in alerts)

        rem = Reminder(
            patient_id=pat.id,
            plan_id=pf_dummy_plan.id,
            reminder_type="medicine",
            title="Metformin",
            dose="500 mg",
            timing="After breakfast",
            time_of_day="morning",
            is_active=True,
        )
        db.add(rem)
        db.commit()

        # Before 8:00 AM + 90m grace -> NO missed alert
        tz = ZoneInfo("Asia/Kolkata")
        early_dt = datetime(2026, 4, 2, 8, 30, tzinfo=tz)
        sync_missed_medicine_alerts(db, pat.id, now_local=early_dt)
        from app.models import HealthAlert

        assert (
            db.query(HealthAlert)
            .filter(HealthAlert.patient_id == pat.id, HealthAlert.alert_type == "missed_medication")
            .count()
            == 0
        )

        # After 9:30 AM -> missed alert created
        late_dt = datetime(2026, 4, 2, 10, 0, tzinfo=tz)
        sync_missed_medicine_alerts(db, pat.id, now_local=late_dt)
        assert (
            db.query(HealthAlert)
            .filter(HealthAlert.patient_id == pat.id, HealthAlert.alert_type == "missed_medication")
            .count()
            == 1
        )
    finally:
        db.close()


def test_patient_nurse_messaging_rbac_and_trends():
    import uuid
    from unittest.mock import patch
    from fastapi.testclient import TestClient
    from app.main import app

    with TestClient(app) as client:
        admin_h = {"Authorization": f"Bearer {client.post('/auth/login', json={'email': 'admin@vivoquest.com', 'password': 'Admin123!'}).json()['access_token']}"}
        n1_res = client.post("/admin/users", headers=admin_h, json={"email": "nurse_msg1@vivoquest.com", "full_name": "Nurse Msg 1", "password": "User123!", "role": "nurse", "work_phone": "+919800000001"})
        n2_res = client.post("/admin/users", headers=admin_h, json={"email": "nurse_msg2@vivoquest.com", "full_name": "Nurse Msg 2", "password": "User123!", "role": "nurse", "work_phone": "+919800000001"})
        p_res = client.post("/admin/users", headers=admin_h, json={"email": "pat_msg1@vivoquest.com", "full_name": "Patient Msg 1", "password": "User123!", "role": "patient"})

        n1_tok = client.post("/auth/login", json={"email": "nurse_msg1@vivoquest.com", "password": "User123!"}).json()["access_token"]
        n2_tok = client.post("/auth/login", json={"email": "nurse_msg2@vivoquest.com", "password": "User123!"}).json()["access_token"]
        p_tok = client.post("/auth/login", json={"email": "pat_msg1@vivoquest.com", "password": "User123!"}).json()["access_token"]

        n1_h = {"Authorization": f"Bearer {n1_tok}"}
        n2_h = {"Authorization": f"Bearer {n2_tok}"}
        pat_h = {"Authorization": f"Bearer {p_tok}"}
        n1_id = n1_res.json()["id"] if n1_res.status_code == 201 else client.get("/auth/me", headers=n1_h).json()["id"]
        pat_uid = p_res.json()["id"] if p_res.status_code == 201 else client.get("/auth/me", headers=pat_h).json()["id"]

        with patch("app.main.care_client.create_patient", return_value={"id": str(uuid.uuid4()), "name": "Msg Patient", "gender": "male", "year_of_birth": 1968, "phone_number": "+919876543288", "address": "Pune"}):
            patient_id = client.post("/admin/patients", headers=admin_h, json={"name": "Msg Patient", "age": 58, "sex": "male", "phone": "+919876543288", "address": "Pune"}).json()["id"]

        client.post(f"/admin/patients/{patient_id}/link-user", headers=admin_h, json={"user_id": pat_uid})
        client.post(f"/admin/patients/{patient_id}/assign-nurse", headers=admin_h, json={"nurse_id": n1_id})

        # Patient sends message to assigned nurse
        sent = client.post("/messages", headers=pat_h, json={"body": "Hello Nurse, knee feels better today."})
        assert sent.status_code == 201
        assert sent.json()["is_mine"] is True

        # Unassigned nurse is blocked (403)
        assert client.get(f"/messages?patient_id={patient_id}", headers=n2_h).status_code == 403
        assert client.post("/messages", headers=n2_h, json={"body": "Unauthorized", "patient_id": patient_id}).status_code == 403

        # Assigned nurse reads thread -> marks incoming read
        thread_n1 = client.get(f"/messages?patient_id={patient_id}", headers=n1_h)
        assert thread_n1.status_code == 200
        assert len(thread_n1.json()["messages"]) == 1

        # Trends endpoint works for linked patient & assigned nurse
        tr = client.get(f"/patients/{patient_id}/trends", headers=pat_h)
        assert tr.status_code == 200
        assert tr.json()["summary_status"] == "insufficient_data"
        assert client.get(f"/patients/{patient_id}/trends", headers=n2_h).status_code == 403

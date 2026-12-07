import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import Visit


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={"email": email, "full_name": role, "password": "User123!", "role": role, **({"work_phone": "+919800000001"} if role == "nurse" else {})},
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_completed_cancelled_visit_locks_and_non_draft_plan_409():
    fake_patient = {
        "id": str(uuid.uuid4()),
        "name": "Phase10A Patient",
        "gender": "female",
        "year_of_birth": 1972,
        "phone_number": "+919876543211",
        "address": "Pune",
    }
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    fake_enc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_10a@vivoquest.com", "nurse")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_10a@vivoquest.com", "patient")

        with patch("app.main.care_client.create_patient", return_value=fake_patient):
            patient_id = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Phase10A Patient", "age": 54, "sex": "female", "phone": "+919876543211", "address": "Pune"},
            ).json()["id"]

        # Empty-state check on GET /doctor/patients/{id} before any plan/files/visits
        with patch("app.main.care_client.get_patient", return_value=fake_patient):
            empty_doc = client.get(f"/doctor/patients/{patient_id}", headers=doctor_h)
        assert empty_doc.status_code == 200
        ed = empty_doc.json()
        assert ed["approved_plan"] is None
        assert ed["files"] == []
        assert ed["visits"] == []
        assert ed["completed_reports"] == []
        assert ed["vitals_trend"] == []
        assert ed["doctor_notes"] == []

        client.post(f"/admin/patients/{patient_id}/link-user", headers=admin_h, json={"user_id": pat_uid})
        assert client.get(f"/patients/{patient_id}/plans", headers=pat_h).json() == []
        assert client.get("/visits", headers=pat_h).json() == []
        assert client.get("/reminders", headers=pat_h).json() == []

        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            file_id = client.post(
                f"/patients/{patient_id}/files",
                headers=admin_h,
                files={"file": ("d.pdf", sample_pdf, "application/pdf")},
            ).json()["id"]

        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan_id = client.post(f"/patients/{patient_id}/files/{file_id}/draft-plan", headers=admin_h).json()["id"]
            plan_id_2 = client.post(f"/patients/{patient_id}/files/{file_id}/draft-plan", headers=admin_h)
            # Only create a second draft after rejecting the first or let's reject plan_id?
            # Wait: create_draft_plan returns 409 if a DRAFT already exists, so approve plan_id first!

        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            app_res = client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h)
        assert app_res.status_code == 200

        # Editing an APPROVED plan must return 409
        edit_approved = client.put(
            f"/doctor/plans/{plan_id}",
            headers=doctor_h,
            json={
                "visits": {"pattern": "daily", "dates": ["2026-12-10"]},
                "medicines": [],
                "nutrition_advice": [],
                "follow_up": {"date": "", "doctor": ""},
            },
        )
        assert edit_approved.status_code == 409

        # Create another draft, reject it, and verify editing REJECTED plan returns 409
        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            rej_plan_id = client.post(f"/patients/{patient_id}/files/{file_id}/draft-plan", headers=admin_h).json()["id"]
        assert (
            client.post(f"/doctor/plans/{rej_plan_id}/reject", headers=doctor_h, json={"reason": "Outdated"}).status_code
            == 200
        )
        edit_rejected = client.put(
            f"/doctor/plans/{rej_plan_id}",
            headers=doctor_h,
            json={
                "visits": {"pattern": "daily", "dates": ["2026-12-10"]},
                "medicines": [],
                "nutrition_advice": [],
                "follow_up": {"date": "", "doctor": ""},
            },
        )
        assert edit_rejected.status_code == 409

        # Create visits, assign nurse, confirm visit #1, and verify reschedule works BEFORE completion
        visits = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()
        visit_id = visits[0]["id"]
        client.post(f"/admin/patients/{patient_id}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id})
        client.post(f"/visits/{visit_id}/accept", headers=nurse_h)
        client.post(f"/visits/{visit_id}/accept", headers=pat_h)

        resched = client.post(
            f"/visits/{visit_id}/propose-time",
            headers=pat_h,
            json={"visit_date": "2026-12-20", "visit_time": "05:00 PM", "reason": "Evening preferred"},
        )
        assert resched.status_code == 200
        client.post(f"/visits/{visit_id}/accept", headers=nurse_h)
        client.post(f"/visits/{visit_id}/accept", headers=pat_h)

        # Complete the visit
        with (
            patch("app.main.care_client.create_encounter", return_value=fake_enc),
            patch("app.main.care_client.create_observation", side_effect=[{"id": f"o-{i}"} for i in range(6)]),
            patch("app.main.care_client.upload_visit_note", return_value={"id": "n-1"}),
        ):
            sub = client.post(
                f"/visits/{visit_id}/report-json",
                headers=nurse_h,
                json={
                    "answers": {
                        "bp_systolic": 120,
                        "bp_diastolic": 80,
                        "pulse": 75,
                        "temperature": 98.4,
                        "spo2": 98,
                        "weight": 60,
                    },
                    "temperature_unit": "F",
                    "notes": "All good",
                    "photos": [],
                },
            )
        assert sub.status_code == 201

        # Accept and propose-time on COMPLETED visit must return 409
        assert client.post(f"/visits/{visit_id}/accept", headers=nurse_h).status_code == 409
        assert client.post(f"/visits/{visit_id}/accept", headers=pat_h).status_code == 409
        assert (
            client.post(
                f"/visits/{visit_id}/propose-time",
                headers=nurse_h,
                json={"visit_date": "2026-12-21", "visit_time": "10:00 AM", "reason": "Try"},
            ).status_code
            == 409
        )

        # Mark a visit CANCELLED and verify accept/propose-time also return 409
        db = SessionLocal()
        try:
            v = db.query(Visit).filter(Visit.id == visit_id).first()
            v.status = "CANCELLED"
            db.commit()
        finally:
            db.close()

        assert client.post(f"/visits/{visit_id}/accept", headers=pat_h).status_code == 409
        assert (
            client.post(
                f"/visits/{visit_id}/propose-time",
                headers=pat_h,
                json={"visit_date": "2026-12-22", "visit_time": "10:00 AM", "reason": "Try"},
            ).status_code
            == 409
        )

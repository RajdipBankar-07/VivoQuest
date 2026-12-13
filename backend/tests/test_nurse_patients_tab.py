"""Tests for Nurse Patients tab: High/Low report ranges and 6-hour patient reminder."""

from datetime import datetime, timedelta
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from app.main import app
from app.schedule_util import IST


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str) -> tuple[int, dict[str, str]]:
    r = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "password": "Password123!",
            "full_name": name,
            "role": role,
            **({"work_phone": "+919800000001"} if role == "nurse" else {}),
        },
    )
    h = _login(client, email, "Password123!")
    uid = r.json()["id"] if r.status_code == 201 else client.get("/auth/me", headers=h).json()["id"]
    return uid, h


def test_nurse_patients_needs_review_ranges_and_reminder_cooldown():
    tag = uuid.uuid4().hex[:6]
    fake_pat = {
        "id": str(uuid.uuid4()),
        "name": f"PatientsTab Pat {tag}",
        "gender": "female",
        "year_of_birth": 1968,
        "phone_number": "+919833334444",
        "address": "Khardi, Mumbai",
    }
    today = datetime.now(IST).date()
    d1 = (today + timedelta(days=1)).isoformat()
    d2 = (today + timedelta(days=2)).isoformat()

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")

        nid, nh = _ensure_user(client, admin_h, f"nurse_pt_{tag}@vivoquest.com", "nurse", "Nurse Asha")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_pt_{tag}@vivoquest.com", "patient", fake_pat["name"])

        assert client.put(
            f"/admin/nurses/{nid}/profile",
            headers=admin_h,
            json={"city": "Mumbai", "skills": ["general"], "is_active": True, "work_phone": "+919800088888"},
        ).status_code == 200

        with patch("app.main.care_client.create_patient", return_value=fake_pat):
            p = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": fake_pat["name"], "age": 58, "sex": "female", "phone": "+919833334444", "address": "Khardi, Mumbai"},
            )
            assert p.status_code == 201
            pid = p.json()["id"]
        assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200

        with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
            fid = client.post(f"/patients/{pid}/files", headers=admin_h, files={"file": ("ds.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(b"%PDF-1.4\n%%EOF\n", "application/pdf")):
            plan_id = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h).json()["id"]
        assert client.put(
            f"/doctor/plans/{plan_id}",
            headers=doctor_h,
            json={"visits": {"pattern": "two", "dates": [d1, d2]}, "medicines": [], "nutrition_advice": [], "follow_up": {"date": d2, "doctor": "Dr. Pat"}},
        ).status_code == 200
        with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
        visits = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()
        v1, v2 = visits[0], visits[1]
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": nid}).status_code == 200

        # Nurse accepts v1 and v2; patient has NOT accepted -> both are waiting for patient
        assert client.post(f"/visits/{v1['id']}/accept", headers=nh).status_code == 200
        assert client.post(f"/visits/{v2['id']}/accept", headers=nh).status_code == 200

        # Send reminder for v1 -> succeeds and sets 6h cooldown
        rem1 = client.post(f"/nurse/visits/{v1['id']}/remind-patient", headers=nh)
        assert rem1.status_code == 200, rem1.text
        assert "reminded_at" in rem1.json()
        assert any("Please confirm your visit on" in n["text"] for n in client.get("/notifications", headers=pat_h).json())

        # Second reminder within 6 hours -> 429
        rem2 = client.post(f"/nurse/visits/{v1['id']}/remind-patient", headers=nh)
        assert rem2.status_code == 429

        # Patient accepts v1 & nurse submits report with High BP/Pulse and Low SpO2
        assert client.post(f"/visits/{v1['id']}/accept", headers=pat_h).status_code == 200
        with patch("app.main.care_client.create_encounter", return_value={"id": str(uuid.uuid4())}), \
             patch("app.main.care_client.create_observation", return_value={"id": str(uuid.uuid4())}), \
             patch("app.main.care_client.upload_visit_photo", return_value={"id": str(uuid.uuid4())}):
            sub = client.post(
                f"/visits/{v1['id']}/report",
                headers=nh,
                data={
                    "bp_systolic": 160,
                    "bp_diastolic": 150,
                    "pulse": 180,
                    "weight": 60.0,
                    "blood_sugar": 100.0,
                    "spo2": 80,
                    "temperature": 86.0,
                    "notes": "Flagged vitals",
                },
            )
            assert sub.status_code == 201, sub.text

        # GET /nurse/patients returns normal_range & HIGH/LOW flags on latest_report.vitals
        with patch("app.main.care_client.get_patient", return_value=fake_pat), \
             patch("app.main.care_client.get_observations", return_value=[
                 {"main_code": {"display": "Blood pressure panel"}, "value": {"value": "160/150", "unit": {"code": "mmHg"}}},
                 {"main_code": {"display": "Heart rate"}, "value": {"value": "180", "unit": {"code": "bpm"}}},
                 {"main_code": {"display": "Oxygen saturation in Arterial blood by Pulse oximetry"}, "value": {"value": "80", "unit": {"code": "%"}}},
                 {"main_code": {"display": "Body temperature"}, "value": {"value": "86.0", "unit": {"code": "°F"}}},
             ]):
            pats = client.get("/nurse/patients", headers=nh).json()
            row = next(x for x in pats if x["id"] == pid)
            vitals = row["latest_report"]["vitals"]
            bp_v = next(v for v in vitals if "Blood" in v["name"])
            assert bp_v["highlight"] is True
            assert bp_v["flag"] == "HIGH"
            assert "90" in (bp_v["normal_range"] or "")
            spo2_v = next(v for v in vitals if "SpO2" in v["name"])
            assert spo2_v["flag"] == "LOW"
            assert "95" in (spo2_v["normal_range"] or "")

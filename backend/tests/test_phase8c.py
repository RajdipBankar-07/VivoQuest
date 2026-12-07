import base64
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import Reminder
from app.reminders_util import backfill_approved_plan_reminders, parse_times_of_day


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
    h = _login_headers(client, email, "User123!")
    uid = res.json()["id"] if res.status_code == 201 else client.get("/auth/me", headers=h).json()["id"]
    return uid, h


def test_timing_splitter_and_backfill_idempotency():
    assert parse_times_of_day("Twice daily after meals") == ["Morning", "Night"]
    assert parse_times_of_day("Thrice daily") == ["Morning", "Afternoon", "Night"]
    assert parse_times_of_day("When needed for fever") == ["When needed"]
    assert parse_times_of_day("Every 6 hours custom") == ["Every 6 hours custom"]

    db = SessionLocal()
    try:
        first = backfill_approved_plan_reminders(db)
        second = backfill_approved_plan_reminders(db)
        assert first >= 0
        assert second == 0
    finally:
        db.close()


def test_json_3_photos_friendly_labels_temp_units_and_family_perms():
    fake_patient = {
        "id": str(uuid.uuid4()),
        "name": "Phase8C Patient",
        "gender": "female",
        "year_of_birth": 1972,
        "phone_number": "+919876543212",
        "address": "BLR",
    }
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    fake_enc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"
    sample_jpg_b64 = base64.b64encode(b"\xff\xd8\xff\xe0\x00\x10JFIF").decode("ascii")

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_8c@vivoquest.com", "nurse")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_8c@vivoquest.com", "patient")

        with patch("app.main.care_client.create_patient", return_value=fake_patient):
            patient_id = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Phase8C Patient", "age": 54, "sex": "female", "phone": "+919876543212", "address": "BLR"},
            ).json()["id"]

        client.post(f"/admin/patients/{patient_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            file_id = client.post(
                f"/patients/{patient_id}/files",
                headers=admin_h,
                files={"file": ("d.pdf", sample_pdf, "application/pdf")},
            ).json()["id"]

        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan_id = client.post(f"/patients/{patient_id}/files/{file_id}/draft-plan", headers=admin_h).json()["id"]

        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h)

        # Backfill running again creates 0 duplicates
        db = SessionLocal()
        try:
            assert backfill_approved_plan_reminders(db) == 0
            rems = db.query(Reminder).filter(Reminder.plan_id == plan_id).all()
            assert len(rems) >= 6
        finally:
            db.close()

        visit_id = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()[0]["id"]
        client.post(f"/admin/patients/{patient_id}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id})
        client.post(f"/visits/{visit_id}/accept", headers=nurse_h)
        client.post(f"/visits/{visit_id}/accept", headers=pat_h)

        # 1. Temperature validation per unit
        bad_c = {
            "bp_systolic": 120,
            "bp_diastolic": 80,
            "pulse": 76,
            "weight": 62,
            "blood_sugar": 110,
            "spo2": 98,
            "temperature": 98.5,
            "temperature_unit": "C",
            "notes": "test",
            "photos": [],
        }
        assert client.post(f"/visits/{visit_id}/report-json", headers=nurse_h, json=bad_c).status_code == 400

        # 2. Max 3 photos enforced
        too_many = {
            **bad_c,
            "temperature_unit": "F",
            "photos": [
                {"file_name": f"p{i}.jpg", "content_type": "image/jpeg", "data_base64": sample_jpg_b64}
                for i in range(4)
            ],
        }
        assert client.post(f"/visits/{visit_id}/report-json", headers=nurse_h, json=too_many).status_code == 400

        # 3. Valid JSON report with 3 photos and 98.5 F
        good = {
            **bad_c,
            "temperature": 98.5,
            "temperature_unit": "F",
            "photos": [
                {"file_name": f"p{i}.jpg", "content_type": "image/jpeg", "data_base64": sample_jpg_b64}
                for i in range(3)
            ],
        }
        with (
            patch("app.main.care_client.create_encounter", return_value=fake_enc),
            patch("app.main.care_client.create_observation", side_effect=[{"id": str(uuid.uuid4())} for _ in range(6)]),
            patch("app.main.care_client.upload_visit_photo", side_effect=[{"id": str(uuid.uuid4())} for _ in range(3)]) as m_ph,
            patch("app.main.care_client.upload_visit_note", return_value={"id": str(uuid.uuid4())}),
        ):
            ok = client.post(f"/visits/{visit_id}/report-json", headers=nurse_h, json=good)
            assert ok.status_code == 201
            assert ok.json()["status"] == "COMPLETED"
            assert len(ok.json()["care_photo_ids"]) == 3
            assert m_ph.call_count == 3

        # 4. Friendly labels & 98.5 °F unit in GET /visits/{id}/report
        fake_obs = [
            {"main_code": {"display": "Blood pressure panel"}, "value": {"value": "120/80 mmHg", "unit": {"display": ""}}},
            {"main_code": {"display": "Heart rate"}, "value": {"value": "76", "unit": {"display": "bpm"}}},
            {"main_code": {"display": "Oxygen saturation in Arterial blood by Pulse oximetry"}, "value": {"value": "98", "unit": {"display": "%"}}},
            {"main_code": {"display": "Body temperature"}, "value": {"value": "98.5", "unit": {"code": "[degF]", "display": "deg"}}},
        ]
        with (
            patch("app.main.care_client.get_observations", return_value=fake_obs),
            patch("app.main.care_client.get_visit_note_text", return_value="test"),
        ):
            rep = client.get(f"/visits/{visit_id}/report", headers=pat_h)
            assert rep.status_code == 200
            vitals = rep.json()["vitals"]
            names = [v["name"] for v in vitals]
            assert "Blood pressure" in names
            assert "Pulse" in names
            assert "Oxygen level (SpO2)" in names
            temp_v = next(v for v in vitals if v["name"] == "Body temperature")
            assert temp_v["value"] == "98.5"
            assert temp_v["unit"] == "°F"

        # 5. Family permissions default OFF, enforced on backend, and editable later
        inv = client.post(
            f"/patients/{patient_id}/family",
            headers=pat_h,
            json={"full_name": "Meera Fam", "email": "meera_8c@vivoquest.com"},
        )
        assert inv.status_code == 201
        assert inv.json()["can_view_plan"] is False
        assert inv.json()["can_tick_reminders"] is False
        consent_id = inv.json()["id"]
        fam_h = _login_headers(client, "meera_8c@vivoquest.com", inv.json()["temporary_password"])

        assert client.get(f"/patients/{patient_id}/plans", headers=fam_h).status_code == 403
        assert client.get("/reminders", headers=fam_h).status_code == 403

        # Enable both permissions
        upd = client.patch(
            f"/patients/{patient_id}/family/{consent_id}",
            headers=pat_h,
            json={"can_view_plan": True, "can_tick_reminders": True},
        )
        assert upd.status_code == 200
        assert client.get(f"/patients/{patient_id}/plans", headers=fam_h).status_code == 200
        fam_rems = client.get("/reminders", headers=fam_h).json()
        assert len(fam_rems) > 0
        assert client.post(f"/reminders/{fam_rems[0]['id']}/done", headers=fam_h).json()["done_today"] is True

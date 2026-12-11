from datetime import datetime, timedelta, timezone
import json
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.alerts_service import CLINIC_TZ
from app.database import SessionLocal
from app.main import app
from app.models import CarePlan, Patient, PatientFile, Reminder, ReminderTick


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={"email": email, "full_name": full_name, "password": "User123!", "role": role},
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_this_weeks_medicines_rules():
    fake_p = {
        "id": str(uuid.uuid4()),
        "name": "Week Meds Patient",
        "gender": "male",
        "year_of_birth": 1960,
        "phone_number": "+919800000099",
        "address": "Pune",
    }

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doc_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        pat_uid, pat_h = _ensure_user(
            client, admin_h, "pat_week_meds@vivoquest.com", "patient", "Pat Week Meds"
        )

        with patch("app.main.care_client.create_patient", return_value=fake_p):
            p_id = client.post(
                "/admin/patients",
                headers=admin_h,
                json={
                    "name": "Week Meds Patient",
                    "age": 66,
                    "sex": "male",
                    "phone": "+919800000099",
                    "address": "Pune",
                },
            ).json()["id"]
        client.post(f"/admin/patients/{p_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        now_local = datetime.now(CLINIC_TZ)
        today_local = now_local.date()
        four_days_ago = today_local - timedelta(days=4)
        two_days_ago = today_local - timedelta(days=2)
        yesterday = today_local - timedelta(days=1)

        db = SessionLocal()
        try:
            # Clear existing test state if reused
            db.query(ReminderTick).filter(ReminderTick.patient_id == p_id).delete()
            db.query(Reminder).filter(Reminder.patient_id == p_id).delete()
            db.query(CarePlan).filter(CarePlan.patient_id == p_id).delete()

            plan_json = {
                "medicines": [
                    {
                        "name": "Metformin 500 mg",
                        "timing": "Morning, Night",
                        "duration": "continue",
                    },
                    {
                        "name": "Paracetamol 500 mg",
                        "timing": "When needed",
                        "duration": "",
                    },
                ]
            }
            pf = PatientFile(
                patient_id=p_id,
                file_name="discharge.pdf",
                mime_type="application/pdf",
                size_bytes=123,
                care_file_id=str(uuid.uuid4()),
                uploaded_by=1,
            )
            db.add(pf)
            db.flush()

            plan = CarePlan(
                patient_id=p_id,
                file_id=pf.id,
                plan_json=json.dumps(plan_json),
                status="APPROVED",
                reviewed_at=datetime(
                    four_days_ago.year, four_days_ago.month, four_days_ago.day, 8, 0, tzinfo=CLINIC_TZ
                ),
                created_by=1,
                reviewed_by=1,
            )
            db.add(plan)
            db.flush()

            rem_morn = Reminder(
                patient_id=p_id,
                reminder_type="medicine",
                title="Metformin 500 mg",
                time_of_day="Morning",
                is_active=True,
            )
            rem_night = Reminder(
                patient_id=p_id,
                reminder_type="medicine",
                title="Metformin 500 mg",
                time_of_day="Night",
                is_active=True,
            )
            rem_prn = Reminder(
                patient_id=p_id,
                reminder_type="medicine",
                title="Paracetamol 500 mg",
                time_of_day="When needed",
                is_active=True,
            )
            db.add_all([rem_morn, rem_night, rem_prn])
            db.flush()

            # Two days ago: missed morning, took night -> breaks streak before yesterday
            db.add(
                ReminderTick(
                    reminder_id=rem_night.id,
                    patient_id=p_id,
                    tick_date=two_days_ago.isoformat(),
                    taken_at=datetime(
                        two_days_ago.year, two_days_ago.month, two_days_ago.day, 21, 5, tzinfo=CLINIC_TZ
                    ),
                )
            )
            # Yesterday: took both morning (late at 11:30 AM) and night (on time at 9:10 PM) -> streak = 1
            db.add(
                ReminderTick(
                    reminder_id=rem_morn.id,
                    patient_id=p_id,
                    tick_date=yesterday.isoformat(),
                    taken_at=datetime(
                        yesterday.year, yesterday.month, yesterday.day, 11, 30, tzinfo=CLINIC_TZ
                    ),
                )
            )
            db.add(
                ReminderTick(
                    reminder_id=rem_night.id,
                    patient_id=p_id,
                    tick_date=yesterday.isoformat(),
                    taken_at=datetime(
                        yesterday.year, yesterday.month, yesterday.day, 21, 10, tzinfo=CLINIC_TZ
                    ),
                )
            )
            db.commit()
            rem_morn_id = rem_morn.id
        finally:
            db.close()

        # Query 7-day range ending tomorrow
        from_iso = (today_local - timedelta(days=5)).isoformat()
        to_iso = (today_local + timedelta(days=1)).isoformat()
        r1 = client.get(f"/patient/medicine-history?from={from_iso}&to={to_iso}", headers=pat_h)
        assert r1.status_code == 200
        d1 = r1.json()

        # 5. No yellow developer warning is ever shown (even for Paracetamol with empty duration)
        assert d1["schedule_warnings"] == []
        assert d1["streak"] == 1

        days_map = {x["date"]: x for x in d1["days"]}

        # Paracetamol appears under AS_NEEDED on today and is NOT counted in expected (only 2 for Metformin)
        today_obj = days_map[today_local.isoformat()]
        assert today_obj["expected"] == 2
        assert any(
            dose["medicine"] == "Paracetamol 500 mg" and dose["status"] == "AS_NEEDED"
            for dose in today_obj["doses"]
        )

        # Yesterday shows taken_late=True for morning (11:30 vs 8:00 AM) and taken_late=False for night (9:10 vs 9:00 PM)
        y_obj = days_map[yesterday.isoformat()]
        assert y_obj["taken"] == 2 and y_obj["expected"] == 2
        y_morn = next(x for x in y_obj["doses"] if x["slot"] == "Morning")
        y_night = next(x for x in y_obj["doses"] if x["slot"] == "Night")
        assert y_morn["status"] == "TAKEN" and y_morn["taken_late"] is True
        assert y_night["status"] == "TAKEN" and y_night["taken_late"] is False

        # Two days ago shows Morning MISSED and Night TAKEN
        d2_obj = days_map[two_days_ago.isoformat()]
        assert any(x["slot"] == "Morning" and x["status"] == "MISSED" for x in d2_obj["doses"])
        assert any(x["slot"] == "Night" and x["status"] == "TAKEN" for x in d2_obj["doses"])

        # 1. Mark Metformin morning as Done today -> today's taken increments and taken_at is populated
        done_res = client.post(f"/reminders/{rem_morn_id}/done", headers=pat_h)
        assert done_res.status_code == 200

        r2 = client.get(f"/patient/medicine-history?from={from_iso}&to={to_iso}", headers=pat_h)
        assert r2.status_code == 200
        today_after = {x["date"]: x for x in r2.json()["days"]}[today_local.isoformat()]
        assert today_after["taken"] == 1
        morn_after = next(x for x in today_after["doses"] if x["slot"] == "Morning")
        assert morn_after["status"] == "TAKEN"
        assert morn_after["taken_at"] is not None

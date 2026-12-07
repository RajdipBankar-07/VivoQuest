from datetime import datetime, timedelta, timezone
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.alerts_service import CLINIC_TZ
from app.cleanup_early_ticks import find_early_ticks_for_today
from app.database import SessionLocal
from app.main import app
from app.models import AuditLog, CareEpisode, Patient, Reminder, ReminderTick, Visit, VisitReport


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str | None = None):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={"email": email, "full_name": full_name or role, "password": "User123!", "role": role, **({"work_phone": "+919800000001"} if role == "nurse" else {})},
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


class _FrozenDateTime(datetime):
    _fixed_local: datetime = datetime(2026, 12, 5, 10, 0, tzinfo=CLINIC_TZ)

    @classmethod
    def now(cls, tz=None):
        if tz is None:
            return cls._fixed_local.replace(tzinfo=None)
        return cls._fixed_local.astimezone(tz)


def test_tick_window_episodes_and_report_soft_delete():
    fake_p = {"id": str(uuid.uuid4()), "name": "Ep Patient", "gender": "female", "year_of_birth": 1966, "phone_number": "+919800000022", "address": "Pune"}
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doc_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_p13@vivoquest.com", "nurse", "Nurse P13")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_p13@vivoquest.com", "patient", "Pat P13")

        with patch("app.main.care_client.create_patient", return_value=fake_p):
            p_id = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Ep Patient", "age": 59, "sex": "female", "phone": "+919800000022", "address": "Pune"},
            ).json()["id"]
        client.post(f"/admin/patients/{p_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        inv = client.post(
            f"/patients/{p_id}/family",
            headers=pat_h,
            json={"full_name": "Fam P13", "email": "fam_p13@vivoquest.com"},
        )
        assert inv.status_code == 201
        fam_h = _login_headers(client, "fam_p13@vivoquest.com", inv.json()["temporary_password"])

        # Upload & approve Plan 1
        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            f_id = client.post(f"/patients/{p_id}/files", headers=admin_h, files={"file": ("d.pdf", sample_pdf, "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan1_id = client.post(f"/patients/{p_id}/files/{f_id}/draft-plan", headers=admin_h).json()["id"]
        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            assert client.post(f"/doctor/plans/{plan1_id}/approve", headers=doc_h).status_code == 200

        # ------------------------------------------------------------------
        # 1. Tick window tests (using deterministic server clock)
        # ------------------------------------------------------------------
        _FrozenDateTime._fixed_local = datetime(2026, 12, 5, 10, 0, tzinfo=CLINIC_TZ)  # 10:00 AM IST
        with patch("app.main.datetime", _FrozenDateTime):
            rems = client.get("/reminders", headers=pat_h).json()
            night_rem = next(r for r in rems if (r["time_of_day"] or "").lower() == "night")
            morning_rem = next(r for r in rems if (r["time_of_day"] or "").lower() == "morning")
            prn_rem = next(r for r in rems if (r["time_of_day"] or "").lower() == "when needed")
            daily_rem = next(r for r in rems if r["reminder_type"] == "nutrition")

            assert morning_rem["can_tick"] is True
            assert morning_rem["available_from"] == "8:00 AM"
            assert night_rem["can_tick"] is False
            assert night_rem["available_from"] == "9:00 PM"
            assert prn_rem["can_tick"] is True
            assert daily_rem["can_tick"] is True

            # Night dose at 10:00 AM -> 422 "Available from 9:00 PM"
            early_res = client.post(f"/reminders/{night_rem['id']}/done", headers=pat_h)
            assert early_res.status_code == 422
            assert "Available from 9:00 PM" in early_res.json()["detail"]

            # Morning, Daily, and When needed succeed at 10:00 AM with server clock
            assert client.post(f"/reminders/{morning_rem['id']}/done", headers=pat_h).status_code == 200
            assert client.post(f"/reminders/{prn_rem['id']}/done", headers=pat_h).status_code == 200
            assert client.post(f"/reminders/{daily_rem['id']}/done", headers=pat_h).status_code == 200

        # At 9:05 PM IST, Night dose succeeds even after slot time
        _FrozenDateTime._fixed_local = datetime(2026, 12, 5, 21, 5, tzinfo=CLINIC_TZ)
        with patch("app.main.datetime", _FrozenDateTime):
            ok_night = client.post(f"/reminders/{night_rem['id']}/done", headers=pat_h)
            assert ok_night.status_code == 200

        # Verify early-tick cleanup helper detects an inserted early tick for today
        db = SessionLocal()
        try:
            now_local = datetime.now(CLINIC_TZ)
            today_str = now_local.date().isoformat()
            # Insert an artificial early tick (01:00 AM IST for Morning 8:00 AM slot)
            rem_m = db.query(Reminder).filter(Reminder.id == morning_rem["id"]).first()
            early_tick = db.query(ReminderTick).filter(ReminderTick.reminder_id == rem_m.id, ReminderTick.tick_date == today_str).first()
            if not early_tick:
                early_tick = ReminderTick(
                    reminder_id=rem_m.id,
                    patient_id=p_id,
                    tick_date=today_str,
                    taken_at=datetime(now_local.year, now_local.month, now_local.day, 1, 0, tzinfo=CLINIC_TZ).astimezone(timezone.utc),
                )
                db.add(early_tick)
            else:
                early_tick.taken_at = datetime(now_local.year, now_local.month, now_local.day, 1, 0, tzinfo=CLINIC_TZ).astimezone(timezone.utc)
            db.commit()
            found = find_early_ticks_for_today(db)
            assert any(t.id == early_tick.id for t, _, _ in found)
        finally:
            db.close()

        # ------------------------------------------------------------------
        # 2. Care episodes & Soft delete
        # ------------------------------------------------------------------
        visits1 = client.post(f"/admin/plans/{plan1_id}/create-visits", headers=admin_h).json()
        assert len(visits1) >= 2
        client.post(f"/admin/patients/{p_id}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id})

        # Open episode returns all visits via ?scope=current
        cur_v = client.get("/patient/visits?scope=current", headers=pat_h).json()
        assert len(cur_v) == len(visits1)

        # Complete first visit; leave remaining visits open -> episode stays OPEN
        v0_id = visits1[0]["id"]
        client.post(f"/visits/{v0_id}/accept", headers=nurse_h)
        client.post(f"/visits/{v0_id}/accept", headers=pat_h)
        with (
            patch("app.main.care_client.create_encounter", return_value={"id": str(uuid.uuid4())}),
            patch("app.main.care_client.create_observation", side_effect=[{"id": str(uuid.uuid4())} for _ in range(6)]),
            patch("app.main.care_client.upload_visit_note", return_value={"id": str(uuid.uuid4())}),
        ):
            r0 = client.post(
                f"/visits/{v0_id}/report-json",
                headers=nurse_h,
                json={"bp_systolic": "120", "bp_diastolic": "80", "pulse": "74", "weight": "60", "blood_sugar": "105", "spo2": "98", "temperature": "98.4", "notes": "All good"},
            )
            assert r0.status_code == 201
            rep0_id = r0.json()["id"]

        # Delete blocked with 409 while episode is open
        del_blocked = client.delete(f"/patient/reports/{rep0_id}", headers=pat_h)
        assert del_blocked.status_code == 409
        assert del_blocked.json()["detail"] == "You can remove reports after all visits in this care period are complete."

        # Complete remaining visits in Episode 1 -> episode closes automatically
        for v in visits1[1:]:
            vid = v["id"]
            client.post(f"/visits/{vid}/accept", headers=nurse_h)
            client.post(f"/visits/{vid}/accept", headers=pat_h)
            with (
                patch("app.main.care_client.create_encounter", return_value={"id": str(uuid.uuid4())}),
                patch("app.main.care_client.create_observation", side_effect=[{"id": str(uuid.uuid4())} for _ in range(6)]),
                patch("app.main.care_client.upload_visit_note", return_value={"id": str(uuid.uuid4())}),
            ):
                rr = client.post(
                    f"/visits/{vid}/report-json",
                    headers=nurse_h,
                    json={"bp_systolic": "120", "bp_diastolic": "80", "pulse": "74", "weight": "60", "blood_sugar": "105", "spo2": "98", "temperature": "98.4", "notes": "Done"},
                )
                assert rr.status_code == 201

        # Open episode is now empty
        assert client.get("/patient/visits?scope=current", headers=pat_h).json() == []

        # History endpoint returns closed Episode 1 grouped with its reports
        hist = client.get("/patient/reports?scope=history", headers=pat_h).json()
        assert len(hist) == 1
        assert hist[0]["visit_count"] == len(visits1)
        assert len(hist[0]["reports"]) == len(visits1)

        # Creating visits from a new Plan 2 opens a NEW episode
        with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
            f2_id = client.post(f"/patients/{p_id}/files", headers=admin_h, files={"file": ("d2.pdf", sample_pdf, "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan2_id = client.post(f"/patients/{p_id}/files/{f2_id}/draft-plan", headers=admin_h).json()["id"]
        with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
            assert client.post(f"/doctor/plans/{plan2_id}/approve", headers=doc_h).status_code == 200
        visits2 = client.post(f"/admin/plans/{plan2_id}/create-visits", headers=admin_h).json()
        cur_v2 = client.get("/patient/visits?scope=current", headers=pat_h).json()
        assert len(cur_v2) == len(visits2)

        # Soft-delete report 0 from closed Episode 1 -> hides for patient & family, admin still sees it
        del_ok = client.delete(f"/patient/reports/{rep0_id}", headers=pat_h)
        assert del_ok.status_code == 200
        assert del_ok.json()["hidden"] is True

        hist_after = client.get("/patient/reports?scope=history", headers=pat_h).json()
        assert all(r["report_id"] != rep0_id for r in hist_after[0]["reports"])
        assert client.get(f"/visits/{v0_id}/report", headers=pat_h).status_code == 404
        assert client.get(f"/visits/{v0_id}/report", headers=fam_h).status_code == 404

        with (
            patch("app.main.care_client.get_patient", return_value=fake_p),
            patch("app.main.care_client.get_observations", return_value=[]),
            patch("app.main.care_client.get_visit_note_text", return_value=""),
        ):
            assert client.get(f"/visits/{v0_id}/report", headers=admin_h).status_code == 200

        db = SessionLocal()
        try:
            assert db.query(AuditLog).filter(AuditLog.action == "patient_report_hidden").first() is not None
        finally:
            db.close()

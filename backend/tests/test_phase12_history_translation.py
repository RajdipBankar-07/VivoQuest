from datetime import datetime, timedelta, timezone
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.alerts_service import CLINIC_TZ
from app.database import SessionLocal
from app.main import app
from app.models import CarePlan, Patient, Reminder, ReminderTick
from app.translator import TranslationResult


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


class _SuccessTranslator:
    def translate_to_english(self, text: str, source_lang: str) -> TranslationResult:
        if source_lang == "mr":
            return TranslationResult(translated_en="I have chest pain since morning", status="DONE")
        return TranslationResult(translated_en=text, status="DONE")


class _FailTranslator:
    def translate_to_english(self, _text: str, _source_lang: str) -> TranslationResult:
        return TranslationResult(translated_en=None, status="FAILED")


def test_medicine_history_translation_and_care_request_dates():
    fake_p = {"id": str(uuid.uuid4()), "name": "History Patient", "gender": "female", "year_of_birth": 1965, "phone_number": "+919800000011", "address": "Pune"}
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doc_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_p12@vivoquest.com", "nurse", "Nurse P12")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_p12@vivoquest.com", "patient", "Pat P12")

        with patch("app.main.care_client.create_patient", return_value=fake_p):
            p_id = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "History Patient", "age": 60, "sex": "female", "phone": "+919800000011", "address": "Pune"},
            ).json()["id"]
        client.post(f"/admin/patients/{p_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        db = SessionLocal()
        try:
            p_row = db.query(Patient).filter(Patient.id == p_id).first()
            p_row.assigned_nurse_id = nurse_id
            db.commit()
        finally:
            db.close()

        # Upload & approve plan (extracted medicines include Morning/Night + When needed)
        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            f_id = client.post(f"/patients/{p_id}/files", headers=admin_h, files={"file": ("d.pdf", sample_pdf, "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan_id = client.post(f"/patients/{p_id}/files/{f_id}/draft-plan", headers=admin_h).json()["id"]
        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doc_h).status_code == 200

        # Backdate plan reviewed_at by 3 days so we can test NO_DATA vs MISSED
        today_local = datetime.now(CLINIC_TZ).date()
        three_days_ago = today_local - timedelta(days=3)
        two_days_ago = today_local - timedelta(days=2)
        yesterday = today_local - timedelta(days=1)
        four_days_ago = today_local - timedelta(days=4)

        db = SessionLocal()
        try:
            plan = db.query(CarePlan).filter(CarePlan.id == plan_id).first()
            plan.reviewed_at = datetime.now(timezone.utc) - timedelta(days=3)
            rems = db.query(Reminder).filter(Reminder.patient_id == p_id, Reminder.reminder_type == "medicine").all()
            sched_rems = [r for r in rems if (r.time_of_day or "").lower() != "when needed"]
            prn_rem = next(r for r in rems if (r.time_of_day or "").lower() == "when needed")
            assert len(sched_rems) >= 1

            # Tick all scheduled reminders on two_days_ago (so tick_tracking_since == two_days_ago)
            # Leave yesterday unticked -> yesterday becomes MISSED!
            for r in sched_rems:
                db.add(
                    ReminderTick(
                        reminder_id=r.id,
                        patient_id=p_id,
                        tick_date=two_days_ago.isoformat(),
                        taken_at=datetime.now(timezone.utc) - timedelta(days=2),
                    )
                )
            # Tick PRN medicine on yesterday -> AS_NEEDED_TAKEN, excluded from totals
            db.add(
                ReminderTick(
                    reminder_id=prn_rem.id,
                    patient_id=p_id,
                    tick_date=yesterday.isoformat(),
                    taken_at=datetime.now(timezone.utc) - timedelta(days=1),
                )
            )
            db.commit()
        finally:
            db.close()

        # 1. Medicine history: NO_DATA before plan start / before tick tracking, MISSED on yesterday, AS_NEEDED_TAKEN excluded
        hist = client.get(
            f"/patient/medicine-history?from={four_days_ago.isoformat()}&to={today_local.isoformat()}",
            headers=pat_h,
        )
        assert hist.status_code == 200
        hdata = hist.json()
        days_by_date = {d["date"]: d for d in hdata["days"]}

        # Before plan start (4 days ago) and before tick tracking (3 days ago) -> NO_DATA, never MISSED
        assert all(d["status"] == "NO_DATA" for d in days_by_date[four_days_ago.isoformat()]["doses"])
        assert all(d["status"] == "NO_DATA" for d in days_by_date[three_days_ago.isoformat()]["doses"])

        # Two days ago -> all scheduled doses TAKEN
        d2 = days_by_date[two_days_ago.isoformat()]
        assert d2["expected"] > 0 and d2["taken"] == d2["expected"]

        # Yesterday -> scheduled doses MISSED, PRN dose AS_NEEDED_TAKEN and NOT counted in expected/taken
        d1 = days_by_date[yesterday.isoformat()]
        assert d1["taken"] == 0
        assert d1["expected"] == d2["expected"]
        assert any(d["status"] == "AS_NEEDED_TAKEN" for d in d1["doses"])
        assert any(d["status"] == "MISSED" for d in d1["doses"])

        # 2. Medicine history RBAC: family without can_tick_reminders -> 403; with permission -> 200
        inv = client.post(
            f"/patients/{p_id}/family",
            headers=pat_h,
            json={"full_name": "Fam P12", "email": "fam_p12@vivoquest.com"},
        )
        assert inv.status_code == 201
        consent_id = inv.json()["id"]
        fam_h = _login_headers(client, "fam_p12@vivoquest.com", inv.json()["temporary_password"])
        assert client.get("/patient/medicine-history", headers=fam_h).status_code == 403
        assert client.patch(
            f"/patients/{p_id}/family/{consent_id}",
            headers=pat_h,
            json={"can_view_plan": True, "can_tick_reminders": True},
        ).status_code == 200
        assert client.get("/patient/medicine-history", headers=fam_h).status_code == 200

        # 3. Care request start_date validation: today or past -> 422, tomorrow -> 201
        bad_cr = client.post(
            "/patient/care-requests",
            headers=pat_h,
            json={"care_type": "FEW_HOURS", "start_date": today_local.isoformat(), "duration_text": "3 hours", "note": "Need help"},
        )
        assert bad_cr.status_code == 422
        tomorrow = (today_local + timedelta(days=1)).isoformat()

        # 4. Translation success & keyword check on translated_en, plus failure path
        with patch("app.main.get_translator", return_value=_SuccessTranslator()):
            chk_ok = client.post(
                "/patient/checkins",
                headers=pat_h,
                json={
                    "mood": "NOT_WELL",
                    "symptoms": [],
                    "note": "मला सकाळपासून अस्वस्थ वाटत आहे",
                    "original_text": "मला सकाळपासून अस्वस्थ वाटत आहे",
                    "original_lang": "mr",
                    "input_method": "VOICE",
                },
            )
            assert chk_ok.status_code == 200
            cdata = chk_ok.json()
            assert cdata["translation_status"] == "DONE"
            assert cdata["translated_en"] == "I have chest pain since morning"
            assert cdata["alert_level"] == "ADVISE_DOCTOR"
            assert "chest pain" in cdata["alert_keywords"]

            # Nurse sees original_text, translated_en, original_lang
            n_chks = client.get(f"/nurse/patients/{p_id}/checkins", headers=nurse_h).json()
            assert n_chks[0]["original_lang"] == "mr"
            assert n_chks[0]["translated_en"] == "I have chest pain since morning"

        # Translation failure path -> still saves with FAILED and preserves original_text
        with patch("app.main.get_translator", return_value=_FailTranslator()):
            cr_fail = client.post(
                "/patient/care-requests",
                headers=pat_h,
                json={
                    "care_type": "FULL_DAY",
                    "start_date": tomorrow,
                    "duration_text": "1 day",
                    "note": "घरी मदतीची गरज आहे",
                    "original_text": "घरी मदतीची गरज आहे",
                    "original_lang": "mr",
                    "input_method": "VOICE",
                },
            )
            assert cr_fail.status_code == 201
            cr_data = cr_fail.json()
            assert cr_data["translation_status"] == "FAILED"
            assert cr_data["translated_en"] is None
            assert cr_data["original_text"] == "घरी मदतीची गरज आहे"

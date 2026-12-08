"""Tests for How Are You Feeling: auto-detect language, single-per-day upsert, escalation, and 9 AM reminder."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.main import _detect_lang_from_text, app


def test_marathi_detection():
    assert _detect_lang_from_text("मला श्वास घ्यायला त्रास होतोय", "auto") == "mr"


def test_checkin_upsert_escalation_and_daily_reminder():
    from app.database import SessionLocal
    from app.main import CLINIC_TZ, sync_daily_checkin_reminder
    from app.models import Notification, Patient, PatientCheckin, User
    from tests.test_phase23_trends_ranges import _auth_header

    client = TestClient(app)
    pat_h = _auth_header(client, "patient@vivoquest.com", "patient123")
    nurse_h = _auth_header(client, "nurse@vivoquest.com", "nurse123")
    today_str = datetime.now(CLINIC_TZ).date().isoformat()

    # 1. Quick check-in "OKAY"
    r1 = client.post(
        "/patient/checkins",
        headers=pat_h,
        json={"mood": "OKAY", "symptoms": [], "note": "", "input_method": "TYPED", "checkin_date": today_str},
    )
    assert r1.status_code == 200
    c1 = r1.json()
    assert c1["mood"] == "OKAY"

    # 2. Update same day with Marathi voice text + "Breathless" -> updates same row, escalates to nurse
    r2 = client.post(
        "/patient/checkins",
        headers=pat_h,
        json={
            "mood": "NOT_WELL",
            "symptoms": ["Breathless"],
            "note": "मला श्वास घ्यायला त्रास होतोय",
            "original_text": "मला श्वास घ्यायला त्रास होतोय",
            "original_lang": "auto",
            "input_method": "VOICE",
            "checkin_date": today_str,
        },
    )
    assert r2.status_code == 200
    c2 = r2.json()
    assert c2["id"] == c1["id"]
    assert c2["original_lang"] == "mr"
    assert c2["original_text"] == "मला श्वास घ्यायला त्रास होतोय"
    assert c2["escalated"] is True
    assert "Your nurse has been notified" in (c2["advice_message"] or "")

    # Nurse received notification
    n_notifs = client.get("/notifications", headers=nurse_h).json()
    assert any("Patient reported: Not well · Breathless" in n["text"] for n in n_notifs)

    # 3. Daily reminder is NOT sent because patient already checked in today
    db = SessionLocal()
    try:
        pat_user = db.query(User).filter(User.email == "patient@vivoquest.com").first()
        pat = db.query(Patient).filter(Patient.patient_user_id == pat_user.id).first()
        count_before = db.query(PatientCheckin).filter(PatientCheckin.patient_id == pat.id, PatientCheckin.checkin_date == today_str).count()
        assert count_before == 1

        now_930 = datetime.now(CLINIC_TZ).replace(hour=9, minute=30, second=0, microsecond=0)
        sent = sync_daily_checkin_reminder(db, pat, pat_user, now_local=now_930)
        assert sent is False
    finally:
        db.close()

    # 4. Settings toggle for daily_checkin_reminder
    pref_res = client.patch(
        "/patient/notification-preferences",
        headers=pat_h,
        json={"daily_checkin_reminder": False},
    )
    assert pref_res.status_code == 200
    assert pref_res.json()["daily_checkin_reminder"] is False

"""Tests for Extra Care Request price-approval, translation, RBAC, and visit scheduling."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import _detect_lang_from_text, app


def test_detect_lang_from_text():
    assert _detect_lang_from_text("रुग्ण अंथरुणावर आहेत आणि घरी कोणीही नाही.", "auto") == "mr"
    assert _detect_lang_from_text("Patient needs help with food and medicines.", "auto") == "en"


def test_extra_care_price_approval_and_rbac_flow():
    from app.database import SessionLocal
    from app.models import FamilyConsent, Patient, Role, User
    from app.main import _sync_care_request_reminders_and_expiry
    from app.security import hash_password
    from tests.test_phase23_trends_ranges import _auth_header

    client = TestClient(app)
    admin_h = _auth_header(client, "admin@vivoquest.com", "admin123")
    pat_h = _auth_header(client, "patient@vivoquest.com", "patient123")

    # 1. Missing/short note and today's date rejected
    today_str = datetime.now(timezone.utc).date().isoformat()
    r_today = client.post(
        "/patient/care-requests",
        headers=pat_h,
        json={
            "care_type": "BED_CARE",
            "start_date": today_str,
            "duration_value": 3,
            "duration_unit": "days",
            "hours_per_day": 8,
            "note": "Patient is on bed rest and needs help.",
        },
    )
    assert r_today.status_code == 422
    assert "1 day" in r_today.json()["detail"]

    tomorrow_str = (datetime.now(timezone.utc).date() + timedelta(days=2)).isoformat()
    r_short = client.post(
        "/patient/care-requests",
        headers=pat_h,
        json={
            "care_type": "BED_CARE",
            "start_date": tomorrow_str,
            "duration_value": 3,
            "duration_unit": "days",
            "hours_per_day": 8,
            "note": "Too short",
        },
    )
    assert r_short.status_code == 422

    # 2. Bed care for 3 days -> Admin sends price -> Patient declines
    r_create = client.post(
        "/patient/care-requests",
        headers=pat_h,
        json={
            "care_type": "BED_CARE",
            "start_date": tomorrow_str,
            "duration_value": 3,
            "duration_unit": "days",
            "hours_per_day": 8,
            "note": "Patient is on bed rest and nobody is at home during the day.",
        },
    )
    assert r_create.status_code == 201
    req_data = r_create.json()
    assert req_data["status"] == "sent"
    assert req_data["price_total"] is None
    req_id = req_data["id"]

    # Admin cannot assign before patient agrees
    db = SessionLocal()
    try:
        nurse = db.query(User).join(Role).filter(Role.name == "nurse").first()
        nurse_id = nurse.id
    finally:
        db.close()

    r_early_assign = client.post(
        f"/admin/care-requests/{req_id}/assign",
        headers=admin_h,
        json={"assigned_nurse_id": nurse_id},
    )
    assert r_early_assign.status_code == 400

    # Admin sends price
    r_price = client.post(
        f"/admin/care-requests/{req_id}/offer-price",
        headers=admin_h,
        json={"price_total": 5400, "price_per_day": 1800, "admin_message": "Includes 8h/day care"},
    )
    assert r_price.status_code == 200
    assert r_price.json()["status"] == "price_offered"
    assert r_price.json()["price_total"] == 5400

    # Patient notified
    pat_notifs = client.get("/notifications", headers=pat_h).json()
    assert any("Your extra care price is ready" in n["text"] for n in pat_notifs)

    # Patient declines
    r_dec = client.post(f"/patient/care-requests/{req_id}/decline", headers=pat_h)
    assert r_dec.status_code == 200
    assert r_dec.json()["status"] == "patient_declined"

    # 3. Second request -> Patient agrees -> Admin assigns -> Visits appear
    r_create2 = client.post(
        "/patient/care-requests",
        headers=pat_h,
        json={
            "care_type": "BED_CARE",
            "start_date": tomorrow_str,
            "duration_value": 3,
            "duration_unit": "days",
            "hours_per_day": 8,
            "note": "रुग्ण अंथरुणावर आहेत आणि घरी कोणीही नाही.",
            "original_lang": "auto",
            "input_method": "VOICE",
        },
    )
    assert r_create2.status_code == 201
    req2 = r_create2.json()
    assert req2["original_lang"] == "mr"
    req2_id = req2["id"]

    client.post(
        f"/admin/care-requests/{req2_id}/offer-price",
        headers=admin_h,
        json={"price_total": 5400, "price_per_day": 1800},
    )
    r_agree = client.post(f"/patient/care-requests/{req2_id}/agree", headers=pat_h)
    assert r_agree.status_code == 200
    assert r_agree.json()["status"] == "patient_agreed"

    r_assign = client.post(
        f"/admin/care-requests/{req2_id}/assign",
        headers=admin_h,
        json={"assigned_nurse_id": nurse_id},
    )
    assert r_assign.status_code == 200
    confirmed = r_assign.json()
    assert confirmed["status"] == "confirmed"
    assert len(confirmed["confirmed_visit_ids"]) == 3

    # Visits appear in patient's Visits tab
    visits = client.get("/patient/visits", headers=pat_h).json()
    visit_ids = {v["id"] for v in visits}
    for vid in confirmed["confirmed_visit_ids"]:
        assert vid in visit_ids

"""Tests for Extra Care Request price-approval, translation, RBAC, and visit scheduling."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import uuid

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import _detect_lang_from_text, app
from app.models import Patient


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str):
    payload: dict = {"email": email, "full_name": name, "password": "User123!", "role": role}
    if role == "nurse":
        payload["work_phone"] = "+919820000299"
    res = client.post("/admin/users", headers=admin_h, json=payload)
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login(client, email, "User123!")).json()["id"]
    )
    return uid, _login(client, email, "User123!")


def test_detect_lang_from_text():
    assert _detect_lang_from_text("रुग्ण अंथरुणावर आहेत आणि घरी कोणीही नाही.", "auto") == "mr"
    assert _detect_lang_from_text("Patient needs help with food and medicines.", "auto") == "en"


def test_extra_care_price_approval_and_rbac_flow():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        tag = uuid.uuid4().hex[:6]
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_ec_{tag}@vivoquest.com", "patient", "EC Patient")
        nurse_uid, _ = _ensure_user(client, admin_h, f"nurse_ec_{tag}@vivoquest.com", "nurse", "EC Nurse")

        db = SessionLocal()
        try:
            pat = Patient(
                care_patient_id=f"care-ec-{tag}",
                created_by=1,
                patient_user_id=pat_uid,
                assigned_nurse_id=nurse_uid,
            )
            db.add(pat)
            db.commit()
        finally:
            db.close()

        # 0. Empty list returns 200 []
        r_empty = client.get("/patient/care-requests", headers=pat_h)
        assert r_empty.status_code == 200
        assert r_empty.json() == []

        # 1. Today's date & short note rejected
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
        assert r_create.status_code == 201, r_create.text
        req_data = r_create.json()
        assert req_data["status"] == "sent"
        assert req_data["price_total"] is None
        req_id = req_data["id"]

        # Admin cannot assign before patient agrees
        r_early = client.post(
            f"/admin/care-requests/{req_id}/assign",
            headers=admin_h,
            json={"assigned_nurse_id": nurse_uid},
        )
        assert r_early.status_code == 400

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

        # 3. Second request (Marathi) -> Patient agrees -> Admin assigns -> Visits appear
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
            json={"assigned_nurse_id": nurse_uid},
        )
        assert r_assign.status_code == 200
        confirmed = r_assign.json()
        assert confirmed["status"] == "confirmed"
        assert len(confirmed["confirmed_visit_ids"]) == 3

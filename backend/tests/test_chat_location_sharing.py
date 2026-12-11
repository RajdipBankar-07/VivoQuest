"""Tests for WhatsApp-style chat location & live-location sharing (RBAC, update, stop, expiry)."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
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


def test_chat_current_and_live_location_flow():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        tag = uuid.uuid4().hex[:6]
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_loc_{tag}@vivoquest.com", "patient", "Loc Patient")
        nurse_uid, nurse_h = _ensure_user(client, admin_h, f"nurse_loc_{tag}@vivoquest.com", "nurse", "Loc Nurse")

        db = SessionLocal()
        try:
            pat = Patient(
                care_patient_id=f"care-loc-{tag}",
                created_by=1,
                patient_user_id=pat_uid,
                assigned_nurse_id=nurse_uid,
            )
            db.add(pat)
            db.commit()
            db.refresh(pat)
            pat_id = pat.id
        finally:
            db.close()

        # 1. Send one-time current location
        r_cur = client.post(
            "/messages",
            headers=pat_h,
            json={"body": "Current location", "message_type": "LOCATION", "lat": 19.076, "lng": 72.8777},
        )
        assert r_cur.status_code == 201, r_cur.text
        cur = r_cur.json()
        assert cur["message_type"] == "LOCATION"
        assert cur["lat"] == 19.076
        assert cur["lng"] == 72.8777
        assert cur["live_is_active"] is False

        # 2. Start live location for 1 hour
        r_live = client.post(
            "/messages",
            headers=pat_h,
            json={
                "body": "Live location",
                "message_type": "LIVE_LOCATION",
                "lat": 19.076,
                "lng": 72.8777,
                "duration_minutes": 60,
                "duration_label": "1 hour",
            },
        )
        assert r_live.status_code == 201, r_live.text
        live = r_live.json()
        assert live["message_type"] == "LIVE_LOCATION"
        assert live["live_is_active"] is True
        assert live["live_duration_label"] == "1 hour"
        msg_id = live["id"]

        # 3. Update live location (overwrites latest coords, no history stored)
        r_upd = client.patch(
            f"/messages/{msg_id}/live-location",
            headers=pat_h,
            json={"lat": 19.081, "lng": 72.882},
        )
        assert r_upd.status_code == 200, r_upd.text
        assert r_upd.json()["lat"] == 19.081
        assert r_upd.json()["lng"] == 72.882

        # Assigned nurse sees updated coords
        r_nurse = client.get(f"/messages?patient_id={pat_id}", headers=nurse_h)
        assert r_nurse.status_code == 200
        nurse_live = [m for m in r_nurse.json()["messages"] if m["id"] == msg_id][0]
        assert nurse_live["lat"] == 19.081
        assert nurse_live["live_is_active"] is True

        # Doctor and Admin cannot access chat messages (403)
        assert client.get(f"/messages?patient_id={pat_id}", headers=doctor_h).status_code == 403
        assert client.get(f"/messages?patient_id={pat_id}", headers=admin_h).status_code == 403

        # 4. Stop live location
        r_stop = client.post(f"/messages/{msg_id}/stop-live", headers=pat_h)
        assert r_stop.status_code == 200
        assert r_stop.json()["live_is_active"] is False
        assert r_stop.json()["live_ended_at"] is not None

        # Further updates do not reactivate or overwrite after stop
        r_upd2 = client.patch(
            f"/messages/{msg_id}/live-location",
            headers=pat_h,
            json={"lat": 19.099, "lng": 72.899},
        )
        assert r_upd2.status_code == 200
        assert r_upd2.json()["live_is_active"] is False
        assert r_upd2.json()["lat"] == 19.081

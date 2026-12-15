"""Tests for bi-directional visit reschedule flow, proposal_version, and notifications."""

from datetime import datetime, timedelta
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import Visit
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
    if r.status_code == 201:
        uid = r.json()["id"]
    else:
        uid = client.get("/auth/me", headers=h).json()["id"]
    return uid, h


def test_bidirectional_reschedule_flow_and_latest_proposal_only():
    tag = uuid.uuid4().hex[:6]
    fake_pat = {
        "id": str(uuid.uuid4()),
        "name": f"Resched Pat {tag}",
        "gender": "female",
        "year_of_birth": 1966,
        "phone_number": "+919811113333",
        "address": "Powai, Mumbai",
    }
    d1 = (datetime.now(IST).date() + timedelta(days=2)).isoformat()
    d2 = (datetime.now(IST).date() + timedelta(days=3)).isoformat()

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, f"nurse_rs_{tag}@vivoquest.com", "nurse", f"Nurse RS {tag}")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_rs_{tag}@vivoquest.com", "patient", fake_pat["name"])

        with patch("app.main.care_client.create_patient", return_value=fake_pat):
            pr = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": fake_pat["name"], "age": 60, "sex": "female", "phone": fake_pat["phone_number"], "address": fake_pat["address"]},
            )
            assert pr.status_code == 201
            pat_id = pr.json()["id"]
        client.post(f"/admin/patients/{pat_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        with SessionLocal() as db:
            v = Visit(
                patient_id=pat_id,
                nurse_id=nurse_id,
                main_nurse_id=nurse_id,
                visit_date=d1,
                visit_time="10:00 AM",
                duration_minutes=60,
                status="CONFIRMED",
                nurse_accepted=True,
                patient_accepted=True,
            )
            db.add(v)
            db.commit()
            db.refresh(v)
            vid = v.id

        # 1. Nurse proposes a new time
        p1 = client.post(
            f"/visits/{vid}/propose-time",
            headers=nurse_h,
            json={"visit_date": d1, "visit_time": "04:00 PM", "reason": "Traffic delay"},
        )
        assert p1.status_code == 200, p1.text
        d_p1 = p1.json()
        assert d_p1["status"] == "PROPOSED"
        assert d_p1["proposed_by_role"] == "nurse"
        assert d_p1["nurse_accepted"] is True
        assert d_p1["patient_accepted"] is False
        assert d_p1["previous_visit_date"] == d1
        assert d_p1["previous_visit_time"] == "10:00 AM"
        assert d_p1["proposal_version"] == 1

        pat_notifs = client.get("/notifications", headers=pat_h).json()
        assert any(f"Visit #{vid}" in n["text"] and "04:00 PM" in n["text"] for n in pat_notifs)

        # 2. Patient accepts proposal v1 -> CONFIRMED immediately
        a1 = client.post(f"/visits/{vid}/accept", headers=pat_h, json={"proposal_version": 1})
        assert a1.status_code == 200, a1.text
        assert a1.json()["status"] == "CONFIRMED"
        assert a1.json()["proposed_by_role"] is None

        # 3. Patient proposes another time -> v2
        p2 = client.post(
            f"/visits/{vid}/propose-time",
            headers=pat_h,
            json={"visit_date": d2, "visit_time": "11:00 AM", "reason": "Doctor appointment"},
        )
        assert p2.status_code == 200, p2.text
        d_p2 = p2.json()
        assert d_p2["status"] == "PROPOSED"
        assert d_p2["proposed_by_role"] == "patient"
        assert d_p2["patient_accepted"] is True
        assert d_p2["nurse_accepted"] is False
        assert d_p2["previous_visit_time"] == "04:00 PM"
        assert d_p2["proposal_version"] == 2

        # 4. Stale proposal_version=1 cannot be accepted
        stale = client.post(f"/visits/{vid}/accept", headers=nurse_h, json={"proposal_version": 1})
        assert stale.status_code == 409

        # 5. Nurse accepts latest proposal_version=2 -> CONFIRMED
        a2 = client.post(f"/visits/{vid}/accept", headers=nurse_h, json={"proposal_version": 2})
        assert a2.status_code == 200, a2.text
        assert a2.json()["status"] == "CONFIRMED"

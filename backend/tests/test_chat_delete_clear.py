from datetime import datetime, timedelta, timezone
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import Patient, PatientMessage


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": full_name,
            "password": "User123!",
            "role": role,
            **({"work_phone": "+919800000015"} if role == "nurse" else {}),
        },
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_whatsapp_style_delete_and_clear_chat():
    fake_p = {
        "id": str(uuid.uuid4()),
        "name": "Chat Delete Patient",
        "gender": "female",
        "year_of_birth": 1970,
        "phone_number": "+919800000077",
        "address": "Pune",
    }

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        nurse_id, nurse_h = _ensure_user(
            client, admin_h, "nurse_chat_del@vivoquest.com", "nurse", "Nurse Chat Del"
        )
        pat_uid, pat_h = _ensure_user(
            client, admin_h, "pat_chat_del@vivoquest.com", "patient", "Pat Chat Del"
        )

        with patch("app.main.care_client.create_patient", return_value=fake_p):
            p_id = client.post(
                "/admin/patients",
                headers=admin_h,
                json={
                    "name": "Chat Delete Patient",
                    "age": 56,
                    "sex": "female",
                    "phone": "+919800000077",
                    "address": "Pune",
                },
            ).json()["id"]
        client.post(f"/admin/patients/{p_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        db = SessionLocal()
        try:
            p_row = db.query(Patient).filter(Patient.id == p_id).first()
            p_row.assigned_nurse_id = nurse_id
            db.query(PatientMessage).filter(PatientMessage.patient_id == p_id).delete()
            db.commit()
        finally:
            db.close()

        # Patient sends 4 messages + 1 live location
        m1 = client.post("/messages", headers=pat_h, json={"body": "Msg 1 for me only"}).json()
        m2 = client.post("/messages", headers=pat_h, json={"body": "Msg 2 for everyone"}).json()
        m3 = client.post("/messages", headers=pat_h, json={"body": "Msg 3 multi"}).json()
        m4 = client.post("/messages", headers=pat_h, json={"body": "Msg 4 multi"}).json()
        m_live = client.post(
            "/messages",
            headers=pat_h,
            json={
                "body": "Live location",
                "message_type": "LIVE_LOCATION",
                "lat": 18.52,
                "lng": 73.85,
                "duration_minutes": 60,
            },
        ).json()
        assert m_live["live_is_active"] is True

        # 1. Patient deletes m1 "for me": nurse still sees it
        r_for_me = client.post(
            "/messages/delete",
            headers=pat_h,
            json={"message_ids": [m1["id"]], "scope": "for_me"},
        )
        assert r_for_me.status_code == 200
        pat_msgs = client.get("/messages", headers=pat_h).json()["messages"]
        nurse_msgs = client.get(f"/messages?patient_id={p_id}", headers=nurse_h).json()["messages"]
        assert all(x["id"] != m1["id"] for x in pat_msgs)
        assert any(x["id"] == m1["id"] for x in nurse_msgs)

        # 2. Patient deletes m2 and m_live "for everyone" within 1 hour: both see "This message was deleted" & live stops
        r_for_all = client.post(
            "/messages/delete",
            headers=pat_h,
            json={"message_ids": [m2["id"], m_live["id"]], "scope": "for_everyone"},
        )
        assert r_for_all.status_code == 200
        pat_after = {x["id"]: x for x in client.get("/messages", headers=pat_h).json()["messages"]}
        nurse_after = {x["id"]: x for x in client.get(f"/messages?patient_id={p_id}", headers=nurse_h).json()["messages"]}
        assert pat_after[m2["id"]]["deleted_for_everyone"] is True
        assert pat_after[m2["id"]]["body"] == "This message was deleted"
        assert nurse_after[m2["id"]]["deleted_for_everyone"] is True
        assert nurse_after[m2["id"]]["body"] == "This message was deleted"
        assert nurse_after[m_live["id"]]["deleted_for_everyone"] is True
        assert nurse_after[m_live["id"]]["live_is_active"] is False

        # Admin audit preserves original body
        audit = client.get(f"/admin/patients/{p_id}/messages/audit", headers=admin_h).json()
        audit_m2 = next(x for x in audit if x["id"] == m2["id"])
        assert audit_m2["deleted_for_everyone"] is True
        assert audit_m2["body"] == "Msg 2 for everyone"

        # 3. After 1 hour, "Delete for everyone" is NOT offered and rejected by server
        db = SessionLocal()
        try:
            old_row = db.query(PatientMessage).filter(PatientMessage.id == m3["id"]).first()
            old_row.created_at = datetime.now(timezone.utc) - timedelta(minutes=65)
            db.commit()
        finally:
            db.close()

        pat_m3 = next(x for x in client.get("/messages", headers=pat_h).json()["messages"] if x["id"] == m3["id"])
        assert pat_m3["can_delete_for_everyone"] is False
        r_expired = client.post(
            "/messages/delete",
            headers=pat_h,
            json={"message_ids": [m3["id"]], "scope": "for_everyone"},
        )
        assert r_expired.status_code == 400

        # 5. Delete several messages at once ("for_me")
        r_multi = client.post(
            "/messages/delete",
            headers=pat_h,
            json={"message_ids": [m3["id"], m4["id"]], "scope": "for_me"},
        )
        assert r_multi.status_code == 200
        pat_ids = {x["id"] for x in client.get("/messages", headers=pat_h).json()["messages"]}
        assert m3["id"] not in pat_ids and m4["id"] not in pat_ids

        # 4. Nurse clears the chat: nurse sees 0 messages, patient's chat stays intact, new messages arrive normally
        r_clear = client.post("/messages/clear", headers=nurse_h, json={"patient_id": p_id})
        assert r_clear.status_code == 200
        assert client.get(f"/messages?patient_id={p_id}", headers=nurse_h).json()["messages"] == []
        assert len(client.get("/messages", headers=pat_h).json()["messages"]) >= 1

        m_new = client.post("/messages", headers=pat_h, json={"body": "After clear"}).json()
        nurse_new = client.get(f"/messages?patient_id={p_id}", headers=nurse_h).json()["messages"]
        assert len(nurse_new) == 1 and nurse_new[0]["id"] == m_new["id"]

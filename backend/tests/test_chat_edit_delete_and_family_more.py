import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import MESSAGE_EDIT_WINDOW_MINUTES, app
from app.models import FamilyConsent, Notification, Patient, PatientMessage, PatientMessageEditHistory


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str, do_login: bool = True):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": full_name,
            "password": "User123!",
            "role": role,
            **({"work_phone": "+919800000077"} if role == "nurse" else {}),
        },
    )
    if not do_login:
        return res.json()["id"], {}
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_chat_edit_delete_all_roles_and_family_more_endpoints():
    suffix = uuid.uuid4().hex[:6]
    fake_care_pat = {
        "id": str(uuid.uuid4()),
        "name": "Asha Test",
        "gender": "female",
        "year_of_birth": 1966,
        "phone_number": "+919876543210",
        "address": "BLR",
    }

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_cm_{suffix}@vivoquest.com", "patient", "Asha Test")
        nurse_uid, nurse_h = _ensure_user(client, admin_h, f"nurse_cm_{suffix}@vivoquest.com", "nurse", "Priya Nurse")
        fam_email = f"fam_cm_{suffix}@vivoquest.com"
        fam_uid, _ = _ensure_user(client, admin_h, fam_email, "family", "Rajdip Sen", do_login=False)

        with patch("app.main.care_client.create_patient", return_value=fake_care_pat):
            p_res = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Asha Test", "age": 60, "sex": "female", "phone": "+919876543210", "address": "BLR"},
            )
            patient_id = p_res.json()["id"]

        client.post(f"/admin/patients/{patient_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        db = SessionLocal()
        try:
            pat = db.query(Patient).filter(Patient.id == patient_id).first()
            pat.assigned_nurse_id = nurse_uid
            db.add(
                FamilyConsent(
                    patient_id=patient_id,
                    family_user_id=fam_uid,
                    granted_by_user_id=pat_uid,
                    relation="Son",
                    is_active=True,
                    chat_joined_at=datetime.now(timezone.utc) - timedelta(minutes=5),
                )
            )
            db.commit()
        finally:
            db.close()

        fam_h = _login_headers(client, fam_email, "User123!")

        # 1. Each role sends a message
        m_pat = client.post("/messages", headers=pat_h, json={"body": "Secret old patient text"}).json()
        m_nur = client.post("/messages", headers=nurse_h, json={"body": "Original nurse note", "patient_id": patient_id}).json()
        m_fam = client.post("/messages", headers=fam_h, json={"body": "Original family note"}).json()

        # 2. Cross-role edit & delete_for_everyone forbidden (403)
        for actor_h, target_id in [
            (pat_h, m_nur["id"]),
            (pat_h, m_fam["id"]),
            (nurse_h, m_pat["id"]),
            (nurse_h, m_fam["id"]),
            (fam_h, m_pat["id"]),
            (fam_h, m_nur["id"]),
        ]:
            assert client.post(f"/messages/{target_id}/edit", headers=actor_h, json={"body": "hacked"}).status_code == 403
            assert (
                client.post(
                    "/messages/delete",
                    headers=actor_h,
                    json={"message_ids": [target_id], "scope": "for_everyone"},
                ).status_code
                == 403
            )

        # 3. Each role can edit their own message, audit history is stored, and notification hides old text
        e_pat = client.post(f"/messages/{m_pat['id']}/edit", headers=pat_h, json={"body": "Updated patient text"})
        assert e_pat.status_code == 200
        assert e_pat.json()["is_edited"] is True
        assert e_pat.json()["body"] == "Updated patient text"

        e_nur = client.post(f"/messages/{m_nur['id']}/edit", headers=nurse_h, json={"body": "Updated nurse note"})
        assert e_nur.status_code == 200 and e_nur.json()["is_edited"] is True

        e_fam = client.post(f"/messages/{m_fam['id']}/edit", headers=fam_h, json={"body": "Updated family note"})
        assert e_fam.status_code == 200 and e_fam.json()["is_edited"] is True

        db = SessionLocal()
        try:
            hist = db.query(PatientMessageEditHistory).filter(PatientMessageEditHistory.message_id == m_pat["id"]).all()
            assert len(hist) == 1
            assert hist[0].old_body == "Secret old patient text"
            assert hist[0].new_body == "Updated patient text"

            fam_notifs = db.query(Notification).filter(Notification.user_id == fam_uid).all()
            assert any("edited a message" in n.text for n in fam_notifs)
            assert all("Secret old patient text" not in n.text for n in fam_notifs)

            # 4. Expired edit (> MESSAGE_EDIT_WINDOW_MINUTES) is rejected
            msg_row = db.query(PatientMessage).filter(PatientMessage.id == m_fam["id"]).first()
            msg_row.created_at = datetime.now(timezone.utc) - timedelta(minutes=MESSAGE_EDIT_WINDOW_MINUTES + 2)
            db.commit()
        finally:
            db.close()

        expired_res = client.post(f"/messages/{m_fam['id']}/edit", headers=fam_h, json={"body": "Too late"})
        assert expired_res.status_code == 400

        # 5. Delete for me & delete for everyone
        assert (
            client.post("/messages/delete", headers=fam_h, json={"message_ids": [m_nur["id"]], "scope": "for_me"}).status_code
            == 200
        )
        assert (
            client.post("/messages/delete", headers=nurse_h, json={"message_ids": [m_nur["id"]], "scope": "for_everyone"}).status_code
            == 200
        )
        pat_msgs = client.get("/messages", headers=pat_h).json()["messages"]
        nur_msg_for_pat = [m for m in pat_msgs if m["id"] == m_nur["id"]][0]
        assert nur_msg_for_pat["deleted_for_everyone"] is True
        assert nur_msg_for_pat["body"] == "This message was deleted"

        # 6. Family More: notification preferences (chat_muted), change password, leave care circle
        prefs = client.get("/family/notification-preferences", headers=fam_h).json()
        assert prefs["chat_muted"] is False
        assert prefs["safety_alerts_always_on"] is True
        prefs2 = client.patch("/family/notification-preferences", headers=fam_h, json={"chat_muted": True}).json()
        assert prefs2["chat_muted"] is True

        cp = client.post("/auth/change-password", headers=fam_h, json={"current_password": "User123!", "new_password": "NewUser123!"})
        assert cp.status_code == 200
        fam_h2 = _login_headers(client, fam_email, "NewUser123!")

        leave_res = client.post("/family/leave", headers=fam_h2)
        assert leave_res.status_code == 200
        assert client.get("/family/me", headers=fam_h2).status_code == 403

        db = SessionLocal()
        try:
            pat_notifs = db.query(Notification).filter(Notification.user_id == pat_uid).all()
            assert any("left the care circle" in n.text for n in pat_notifs)
        finally:
            db.close()

import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import CoverRequest, Visit


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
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
            **({"work_phone": "+919800000222"} if role == "nurse" else {}),
        },
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_stage3_care_circle_chat_privacy_cover_nurse_and_delete():
    tag = uuid.uuid4().hex[:6]
    fake_p = {"id": str(uuid.uuid4()), "name": f"ChatPat {tag}", "gender": "female", "year_of_birth": 1966, "phone_number": "+919876540000", "address": "BLR"}
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        n1_id, n1_h = _ensure_user(client, admin_h, f"n1_cc3_{tag}@vivoquest.com", "nurse", "Nurse One")
        n2_id, n2_h = _ensure_user(client, admin_h, f"n2_cc3_{tag}@vivoquest.com", "nurse", "Nurse Two")
        cov_id, cov_h = _ensure_user(client, admin_h, f"cov_cc3_{tag}@vivoquest.com", "nurse", "Cover Nurse")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_cc3_{tag}@vivoquest.com", "patient", f"Pat {tag}")

        for nid in (n1_id, n2_id, cov_id):
            client.put(
                f"/admin/nurses/{nid}/profile",
                headers=admin_h,
                json={"city": "Mumbai", "skills": ["general"], "is_active": True, "work_phone": "+919800000222"},
            )

        with patch("app.main.care_client.create_patient", return_value=fake_p):
            pid = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": f"Pat {tag}", "age": 60, "sex": "female", "phone": "+919876540000", "address": "BLR"},
            ).json()["id"]
        client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid})

        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            fid = client.post(f"/patients/{pid}/files", headers=admin_h, files={"file": ("d.pdf", sample_pdf, "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan_id = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h).json()["id"]
        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200

        visits = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()
        client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n1_id})
        v1_id = visits[0]["id"]

        # 1. Old private patient-nurse messages BEFORE family joins
        m_old = client.post("/messages", headers=pat_h, json={"body": "Secret old message before family"}).json()
        m_n1 = client.post("/messages", headers=n1_h, json={"patient_id": pid, "body": "Nurse One reply before family"}).json()
        assert m_old["sender_name"] == f"Pat {tag}"

        # 2. Family joins; must NOT see old messages; patient sees join notice once
        fam_email = f"fam_cc3_{tag}@vivoquest.com"
        inv = client.post(
            "/patient/family/invite",
            headers=pat_h,
            json={"full_name": "Kiran Son", "email": fam_email, "relation": "Son", "can_view_visits": True},
        )
        cid = inv.json()["id"]
        acc = client.post("/family/accept-invite", json={"invite_token": inv.json()["invite_token"], "new_password": "Password123!"})
        fam_h = {"Authorization": f"Bearer {acc.json()['access_token']}"}

        fam_msgs0 = client.get("/messages", headers=fam_h).json()
        assert fam_msgs0["messages"] == []

        pat_msgs0 = client.get("/messages", headers=pat_h).json()
        assert len(pat_msgs0["messages"]) == 2
        assert any("Kiran Son can now see new messages in this chat." in n for n in pat_msgs0["join_notices"])
        # Second fetch does not repeat join notice
        assert client.get("/messages", headers=pat_h).json()["join_notices"] == []

        # 3. Family sends a message -> push text has NO message content; nurse sees name/role, NOT email/phone
        with patch("app.main.send_push_to_user") as mock_push:
            m_fam = client.post("/messages", headers=fam_h, json={"body": "Private sugar reading 210"}).json()
            assert mock_push.called
            for call in mock_push.call_args_list:
                push_body = call.args[3]
                assert "210" not in push_body
                assert "New message from Kiran Son in your care chat" in push_body

        n1_view = client.get(f"/messages?patient_id={pid}", headers=n1_h).json()
        assert len(n1_view["messages"]) == 3
        for mem in n1_view["members"]:
            assert "email" not in mem
            assert "phone" not in mem
        assert any(mem["full_name"] == "Kiran Son" and mem["role"] == "family" for mem in n1_view["members"])

        # 4. Family CANNOT delete others' messages for everyone (403); CAN delete own for everyone; audit keeps it
        assert (
            client.post("/messages/delete", headers=fam_h, json={"message_ids": [m_old["id"]], "scope": "for_everyone"}).status_code
            == 403
        )
        assert (
            client.post("/messages/delete", headers=fam_h, json={"message_ids": [m_fam["id"]], "scope": "for_everyone"}).status_code
            == 200
        )
        audit = client.get(f"/admin/patients/{pid}/messages/audit", headers=admin_h).json()
        assert any(a["id"] == m_fam["id"] and a["deleted_for_everyone"] is True for a in audit)

        # Family sends another message before being removed
        m_fam2 = client.post("/messages", headers=fam_h, json={"body": "I will visit at 5pm"}).json()

        # 5. Cover nurse: BEFORE accepting (PENDING/EXPIRED) -> 403; AFTER accepting -> sees from accept time only; AFTER finish -> 403
        today_str = datetime.now(timezone.utc).date().isoformat()
        client.post(f"/visits/{v1_id}/propose-time", headers=n1_h, json={"visit_date": today_str, "visit_time": "10:00 AM", "reason": "Now"})
        client.post(f"/visits/{v1_id}/accept", headers=pat_h, json={"proposal_version": 1})
        assert client.post(f"/nurse/visits/{v1_id}/cannot-attend", headers=n1_h, json={"reason": "Sick"}).status_code == 200
        cov_req = client.post(
            f"/nurse/visits/{v1_id}/cover-requests",
            headers=n1_h,
            json={"candidate_nurse_id": cov_id, "note": "Need cover"},
        )
        assert cov_req.status_code == 201
        cov_req_id = cov_req.json()["id"]

        # Pending cover -> 403
        assert client.get(f"/messages?patient_id={pid}", headers=cov_h).status_code == 403

        # Accept cover -> sees only messages sent AFTER accept
        assert client.post(f"/nurse/cover-requests/{cov_req_id}/accept", headers=cov_h).status_code == 200
        assert client.get(f"/messages?patient_id={pid}", headers=cov_h).json()["messages"] == []
        m_cov = client.post("/messages", headers=cov_h, json={"patient_id": pid, "body": "On my way for cover"}).json()
        assert len(client.get(f"/messages?patient_id={pid}", headers=cov_h).json()["messages"]) == 1

        # Finish cover visit -> cover nurse loses chat access immediately (403)
        frozen_dt = datetime.fromisoformat(f"{today_str}T04:45:00+00:00")
        with patch("app.main.datetime") as mock_dt:
            mock_dt.now.return_value = frozen_dt
            mock_dt.side_effect = lambda *a, **kw: datetime(*a, **kw)
            mock_dt.strptime = datetime.strptime
            mock_dt.fromisoformat = datetime.fromisoformat
            assert client.post(f"/nurse/visits/{v1_id}/arrive", headers=cov_h, json={}).status_code == 200
            assert client.post(f"/nurse/visits/{v1_id}/finish", headers=cov_h, json={}).status_code == 200
        assert client.get(f"/messages?patient_id={pid}", headers=cov_h).status_code == 403

        # 6. Assigned nurse changes: Nurse One loses access (403); Nurse Two sees only messages from assignment onward
        client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n2_id})
        assert client.get(f"/messages?patient_id={pid}", headers=n1_h).status_code == 403
        assert client.get(f"/messages?patient_id={pid}", headers=n2_h).json()["messages"] == []
        client.post("/messages", headers=n2_h, json={"patient_id": pid, "body": "Hello, I am Nurse Two"}).json()
        assert len(client.get(f"/messages?patient_id={pid}", headers=n2_h).json()["messages"]) == 1

        # 7. Remove family member: chat hidden from them (403), their sent message stays for patient with sender_name
        assert client.delete(f"/patients/{pid}/family/{cid}", headers=pat_h).status_code == 200
        assert client.get("/messages", headers=fam_h).status_code == 403
        pat_after_rem = client.get("/messages", headers=pat_h).json()["messages"]
        kept = next(x for x in pat_after_rem if x["id"] == m_fam2["id"])
        assert kept["sender_name"] == "Kiran Son"
        assert kept["body"] == "I will visit at 5pm"

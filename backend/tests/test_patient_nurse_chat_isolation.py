"""Tests A-I for Patient-Nurse chat history isolation with future chat restoration."""

from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import PatientNurseConversation, Visit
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
    uid = r.json()["id"] if r.status_code == 201 else client.get("/auth/me", headers=h).json()["id"]
    return uid, h


def test_patient_nurse_chat_isolation_and_restoration():
    tag = uuid.uuid4().hex[:6]
    fake_pat = {
        "id": str(uuid.uuid4()),
        "name": f"ChatIso Patient {tag}",
        "gender": "female",
        "year_of_birth": 1962,
        "phone_number": "+919822223333",
        "address": "Bandra, Mumbai",
    }
    today = datetime.now(IST).date()
    d1 = (today + timedelta(days=1)).isoformat()
    d2 = (today + timedelta(days=3)).isoformat()

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")

        priya_id, priya_h = _ensure_user(client, admin_h, f"priya_iso_{tag}@vivoquest.com", "nurse", "Nurse Priya")
        asha_id, asha_h = _ensure_user(client, admin_h, f"asha_iso_{tag}@vivoquest.com", "nurse", "Nurse Asha")
        rahul_id, rahul_h = _ensure_user(client, admin_h, f"rahul_iso_{tag}@vivoquest.com", "nurse", "Nurse Rahul")
        unrel_id, unrel_h = _ensure_user(client, admin_h, f"unrel_iso_{tag}@vivoquest.com", "nurse", "Nurse Unrelated")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_iso_{tag}@vivoquest.com", "patient", fake_pat["name"])

        for nid in (priya_id, asha_id, rahul_id, unrel_id):
            assert client.put(
                f"/admin/nurses/{nid}/profile",
                headers=admin_h,
                json={"city": "Mumbai", "skills": ["general"], "is_active": True, "work_phone": "+919800099999"},
            ).status_code == 200

        with patch("app.main.care_client.create_patient", return_value=fake_pat):
            p = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": fake_pat["name"], "age": 63, "sex": "female", "phone": "+919822223333", "address": "Bandra, Mumbai"},
            )
            assert p.status_code == 201
            pid = p.json()["id"]
        assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200

        with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
            fid = client.post(f"/patients/{pid}/files", headers=admin_h, files={"file": ("ds.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(b"%PDF-1.4\n%%EOF\n", "application/pdf")):
            plan_id = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h).json()["id"]
        assert client.put(
            f"/doctor/plans/{plan_id}",
            headers=doctor_h,
            json={"visits": {"pattern": "two", "dates": [d1, d2]}, "medicines": [], "nutrition_advice": [], "follow_up": {"date": d2, "doctor": "Dr. Iso"}},
        ).status_code == 200
        with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
        visits = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()
        v1 = visits[0]

        # TEST A — First Priya assignment: Conversation A created, exchange messages
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": priya_id}).status_code == 200
        assert client.post("/messages", headers=pat_h, json={"body": "Hi Priya, first visit question"}).status_code == 201
        assert client.post("/messages", headers=priya_h, json={"patient_id": pid, "body": "Hello from Priya!"}).status_code == 201

        conv_a_pat = client.get("/messages", headers=pat_h).json()
        conv_a_id = conv_a_pat["conversation_id"]
        assert conv_a_pat["assigned_nurse"]["id"] == priya_id
        assert [m["body"] for m in conv_a_pat["messages"]] == ["Hi Priya, first visit question", "Hello from Priya!"]

        # TEST B & C — Transfer v1 to Asha -> Asha sees fresh Conversation B; Patient sees ONLY Conversation B
        cr = client.post(f"/nurse/visits/{v1['id']}/cover-requests", headers=priya_h, json={"candidate_nurse_id": asha_id, "note": ""})
        assert cr.status_code == 201
        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            assert client.post(f"/nurse/cover-requests/{cr.json()['id']}/accept", headers=asha_h).status_code == 200

        conv_b_asha = client.get(f"/messages?patient_id={pid}", headers=asha_h).json()
        conv_b_id = conv_b_asha["conversation_id"]
        assert conv_b_id != conv_a_id
        assert conv_b_asha["messages"] == []  # Fresh conversation, NO Priya messages!

        conv_b_pat = client.get("/messages", headers=pat_h).json()
        assert conv_b_pat["conversation_id"] == conv_b_id
        assert conv_b_pat["assigned_nurse"]["id"] == asha_id
        assert conv_b_pat["messages"] == []

        # Patient & Asha exchange messages in Conversation B
        assert client.post("/messages", headers=pat_h, json={"body": "Hi Asha, welcome!"}).status_code == 201
        assert client.post("/messages", headers=asha_h, json={"patient_id": pid, "body": "Happy to help, see you Sunday."}).status_code == 201

        # TEST D — Priya cannot see Asha's messages in Conversation B
        priya_view = client.get(f"/messages?patient_id={pid}", headers=priya_h).json()
        assert priya_view["conversation_id"] == conv_a_id
        assert all("Asha" not in m["body"] for m in priya_view["messages"])

        # TEST H — Unrelated nurse cannot access patient conversation
        assert client.get(f"/messages?patient_id={pid}", headers=unrel_h).status_code == 403

        # Mark v1 COMPLETED so v2 (Priya's visit) is the next upcoming visit -> TEST E: Priya returns!
        with SessionLocal() as db:
            v1_row = db.query(Visit).filter(Visit.id == v1["id"]).first()
            v1_row.status = "COMPLETED"
            v1_row.completed_at = datetime.now(timezone.utc)
            db.commit()

        # TEST E — Future Priya reassignment restores Conversation A with original messages (no Asha messages)
        conv_a_restored = client.get("/messages", headers=pat_h).json()
        assert conv_a_restored["conversation_id"] == conv_a_id
        assert conv_a_restored["assigned_nurse"]["id"] == priya_id
        assert [m["body"] for m in conv_a_restored["messages"]] == ["Hi Priya, first visit question", "Hello from Priya!"]

        # TEST F — Future Asha reassignment restores Conversation B with Asha's messages (no Priya messages)
        v2 = visits[1]
        cr2 = client.post(f"/nurse/visits/{v2['id']}/cover-requests", headers=priya_h, json={"candidate_nurse_id": asha_id, "note": ""})
        assert cr2.status_code == 201
        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            assert client.post(f"/nurse/cover-requests/{cr2.json()['id']}/accept", headers=asha_h).status_code == 200

        conv_b_restored = client.get("/messages", headers=pat_h).json()
        assert conv_b_restored["conversation_id"] == conv_b_id
        assert conv_b_restored["assigned_nurse"]["id"] == asha_id
        assert [m["body"] for m in conv_b_restored["messages"]] == ["Hi Asha, welcome!", "Happy to help, see you Sunday."]

        # TEST G — Another nurse (Rahul) gets separate Conversation C
        with SessionLocal() as db:
            v2_row = db.query(Visit).filter(Visit.id == v2["id"]).first()
            v2_row.nurse_id = rahul_id
            db.commit()
        conv_c_pat = client.get("/messages", headers=pat_h).json()
        conv_c_id = conv_c_pat["conversation_id"]
        assert conv_c_id not in (conv_a_id, conv_b_id)
        assert conv_c_pat["assigned_nurse"]["id"] == rahul_id
        assert conv_c_pat["messages"] == []

        # TEST I — Duplicate prevention: exactly 3 conversations for (pid, priya/asha/rahul)
        with SessionLocal() as db:
            convs = db.query(PatientNurseConversation).filter(PatientNurseConversation.patient_id == pid).all()
            assert len(convs) == 3
            assert {(c.patient_id, c.nurse_id) for c in convs} == {(pid, priya_id), (pid, asha_id), (pid, rahul_id)}

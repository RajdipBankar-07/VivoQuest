"""Tests for bi-directional visit transfer-back, multi-hop transfers, and per-visit nurse threads."""

from datetime import datetime, timedelta
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import Patient, Visit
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


def test_transfer_back_third_nurse_and_separate_visit_threads():
    tag = uuid.uuid4().hex[:6]
    fake_pat = {
        "id": str(uuid.uuid4()),
        "name": f"Transfer Patient {tag}",
        "gender": "female",
        "year_of_birth": 1965,
        "phone_number": "+919811119999",
        "address": "Andheri West, Mumbai",
    }
    d1 = (datetime.now(IST).date() + timedelta(days=1)).isoformat()
    d2 = (datetime.now(IST).date() + timedelta(days=2)).isoformat()

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")

        priya_id, priya_h = _ensure_user(client, admin_h, f"priya_tb_{tag}@vivoquest.com", "nurse", f"Nurse Priya {tag}")
        asha_id, asha_h = _ensure_user(client, admin_h, f"asha_tb_{tag}@vivoquest.com", "nurse", f"Nurse Asha {tag}")
        meera_id, meera_h = _ensure_user(client, admin_h, f"meera_tb_{tag}@vivoquest.com", "nurse", f"Nurse Meera {tag}")

        for nid, nh in ((priya_id, priya_h), (asha_id, asha_h), (meera_id, meera_h)):
            client.put(
                f"/admin/nurses/{nid}/profile",
                headers=admin_h,
                json={
                    "city": "Mumbai",
                    "service_zones": ["Andheri", "Bandra"],
                    "skills": ["general"],
                    "languages": ["English"],
                    "max_visits_per_day": 6,
                    "is_active": True,
                    "work_phone": "+919800000010",
                },
            )

        with patch("app.main.care_client.create_patient", return_value=fake_pat):
            r = client.post(
                "/admin/patients",
                headers=admin_h,
                json={
                    "name": fake_pat["name"],
                    "age": 60,
                    "sex": "female",
                    "phone": fake_pat["phone_number"],
                    "address": fake_pat["address"],
                },
            )
            assert r.status_code == 201, r.text
            pat_id = r.json()["id"]

        with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
            fid = client.post(
                f"/patients/{pat_id}/files",
                headers=admin_h,
                files={"file": ("ds.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")},
            ).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(b"%PDF-1.4\n%%EOF\n", "application/pdf")):
            plan_id = client.post(f"/patients/{pat_id}/files/{fid}/draft-plan", headers=admin_h).json()["id"]
        assert (
            client.put(
                f"/doctor/plans/{plan_id}",
                headers=doctor_h,
                json={
                    "visits": {"pattern": "two", "dates": [d1, d2]},
                    "medicines": [],
                    "nutrition_advice": [],
                    "follow_up": {"date": d2, "doctor": "Dr. Rep"},
                },
            ).status_code
            == 200
        )
        with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
        created_visits = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()
        assert len(created_visits) == 2
        assert client.post(f"/admin/patients/{pat_id}/assign-nurse", headers=admin_h, json={"nurse_id": priya_id}).status_code == 200

        with SessionLocal() as db:
            visits = db.query(Visit).filter(Visit.patient_id == pat_id).order_by(Visit.visit_date.asc()).all()
            assert len(visits) == 2
            v1_id, v2_id = visits[0].id, visits[1].id
            for v in visits:
                v.nurse_confirmed_at = datetime.now(IST)
                v.patient_confirmed_at = datetime.now(IST)
                v.status = "CONFIRMED"
            db.commit()

        # 1. Priya opens thread with Asha for Visit 1 and transfers Visit 1 to Asha
        th1_r = client.post(
            "/nurse/threads",
            headers=priya_h,
            json={"other_nurse_id": asha_id, "visit_id": v1_id, "topic": "Cover"},
        )
        assert th1_r.status_code in (200, 201), th1_r.text
        th1_id = th1_r.json()["id"]

        cov1 = client.post(
            f"/nurse/visits/{v1_id}/cover-requests",
            headers=priya_h,
            json={"candidate_nurse_id": asha_id, "note": "Transferring v1"},
        )
        assert cov1.status_code == 201, cov1.text
        cov1_id = cov1.json()["id"]

        acc1 = client.post(f"/nurse/cover-requests/{cov1_id}/accept", headers=asha_h)
        assert acc1.status_code == 200, acc1.text

        with SessionLocal() as db:
            v1 = db.query(Visit).filter(Visit.id == v1_id).first()
            assert v1.nurse_id == asha_id
            assert v1.main_nurse_id == priya_id

        # Asha has patient access now
        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            assert client.get(f"/patients/{pat_id}/visit-form", headers=asha_h).status_code == 200

        # 2. Asha opens the thread with Priya for Visit 1: she can transfer back to Priya!
        asha_th1 = client.get(f"/nurse/threads/{th1_id}/messages", headers=asha_h)
        assert asha_th1.status_code == 200, asha_th1.text
        meta_asha = asha_th1.json()["thread"]
        assert meta_asha["can_assign"] is True
        assert meta_asha["is_other_main_nurse"] is True
        assert meta_asha["current_nurse_id"] == asha_id

        # Asha sends transfer-back request to Priya
        cov_back = client.post(
            f"/nurse/visits/{v1_id}/cover-requests",
            headers=asha_h,
            json={"candidate_nurse_id": priya_id, "note": "Transfer back"},
        )
        assert cov_back.status_code == 201, cov_back.text
        cov_back_id = cov_back.json()["id"]

        # Priya sees incoming request on the same Visit 1 thread with the NEW request's id
        priya_th1 = client.get(f"/nurse/threads/{th1_id}/messages", headers=priya_h)
        assert priya_th1.status_code == 200
        meta_priya = priya_th1.json()["thread"]
        assert meta_priya["cover_request_id"] == cov_back_id
        assert meta_priya["cover_request_status"] == "PENDING"
        assert meta_priya["is_incoming"] is True
        assert meta_priya["can_assign"] is False

        # Priya accepts transfer back
        acc_back = client.post(f"/nurse/cover-requests/{cov_back_id}/accept", headers=priya_h)
        assert acc_back.status_code == 200, acc_back.text

        with SessionLocal() as db:
            v1 = db.query(Visit).filter(Visit.id == v1_id).first()
            assert v1.nurse_id == priya_id
            assert v1.main_nurse_id == priya_id

        # Asha loses access to the patient immediately after transferring away
        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            assert client.get(f"/patients/{pat_id}/visit-form", headers=asha_h).status_code == 403
            # Priya still has access
            assert client.get(f"/patients/{pat_id}/visit-form", headers=priya_h).status_code == 200

        # Thread meta now shows Back with Priya
        asha_th1_after = client.get(f"/nurse/threads/{th1_id}/messages", headers=asha_h).json()["thread"]
        assert asha_th1_after["is_back_with_main"] is True
        assert asha_th1_after["current_nurse_id"] == priya_id
        assert asha_th1_after["can_assign"] is False

        # 3. Same thread for Visit 2 between Priya and Asha (one chat per nurse pair)
        th2_r = client.post(
            "/nurse/threads",
            headers=priya_h,
            json={"other_nurse_id": asha_id, "visit_id": v2_id, "topic": "Cover v2"},
        )
        assert th2_r.status_code in (200, 201), th2_r.text
        th2_id = th2_r.json()["id"]
        assert th2_id == th1_id
        th2_msgs = client.get(f"/nurse/threads/{th2_id}/messages", headers=priya_h).json()
        assert th2_msgs["thread"]["visit_id"] == v2_id
        assert len(th2_msgs["cover_requests"]) >= 2
        assert any(cr["is_transferred_back"] is True for cr in th2_msgs["cover_requests"])

        # 4. Third nurse transfer: Priya transfers Visit 1 to Meera
        cov_meera = client.post(
            f"/nurse/visits/{v1_id}/cover-requests",
            headers=priya_h,
            json={"candidate_nurse_id": meera_id, "note": "To Meera"},
        )
        assert cov_meera.status_code == 201, cov_meera.text
        acc_meera = client.post(f"/nurse/cover-requests/{cov_meera.json()['id']}/accept", headers=meera_h)
        assert acc_meera.status_code == 200, acc_meera.text
        with SessionLocal() as db:
            v1 = db.query(Visit).filter(Visit.id == v1_id).first()
            assert v1.nurse_id == meera_id
            assert v1.main_nurse_id == priya_id

from concurrent.futures import ThreadPoolExecutor
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={"email": email, "full_name": role, "password": "User123!", "role": role, **({"work_phone": "+919800000001"} if role == "nurse" else {})},
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_double_clicks_and_concurrent_create_visits():
    fake_patient = {
        "id": str(uuid.uuid4()),
        "name": "Idem Patient",
        "gender": "female",
        "year_of_birth": 1970,
        "phone_number": "+919876543266",
        "address": "Bengaluru",
    }
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_idem@vivoquest.com", "nurse")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_idem@vivoquest.com", "patient")

        with patch("app.main.care_client.create_patient", return_value=fake_patient):
            patient_id = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Idem Patient", "age": 56, "sex": "female", "phone": "+919876543266", "address": "BLR"},
            ).json()["id"]

        client.post(f"/admin/patients/{patient_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            file_id = client.post(
                f"/patients/{patient_id}/files",
                headers=admin_h,
                files={"file": ("d.pdf", sample_pdf, "application/pdf")},
            ).json()["id"]

        # 1. Double Create Draft Plan
        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            d1 = client.post(f"/patients/{patient_id}/files/{file_id}/draft-plan", headers=admin_h)
            d2 = client.post(f"/patients/{patient_id}/files/{file_id}/draft-plan", headers=admin_h)
            assert d1.status_code == 201
            assert d2.status_code == 409
            plan_id = d1.json()["id"]

        # 2. Double Approve saves only once in CARE
        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc) as m_app:
            a1 = client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h)
            a2 = client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h)
            assert a1.status_code == 200
            assert a2.status_code == 409
            assert m_app.call_count == 1

        # 3. Two simultaneous Create Visits requests create only one set of 6 visits
        def _create_visits():
            with TestClient(app) as c:
                return c.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h)

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(_create_visits)
            f2 = pool.submit(_create_visits)
            statuses = sorted([f1.result().status_code, f2.result().status_code])
        assert statuses == [201, 409]

        # Sequential second click also returns 409 with clear message
        v_again = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h)
        assert v_again.status_code == 409
        assert v_again.json()["detail"] == "Visits already created for this plan"

        all_visits = client.get(f"/visits?patient_id={patient_id}", headers=admin_h).json()
        assert len(all_visits) == 6
        visit_id = all_visits[0]["id"]

        # 4. Double Assign Nurse creates no extra notifications
        as1 = client.post(f"/admin/patients/{patient_id}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id})
        assert as1.json()["proposed_count"] == 6
        notif_count_1 = len(client.get("/notifications", headers=nurse_h).json())

        as2 = client.post(f"/admin/patients/{patient_id}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id})
        assert as2.json()["proposed_count"] == 0
        notif_count_2 = len(client.get("/notifications", headers=nurse_h).json())
        assert notif_count_2 == notif_count_1

        # 5. Double Accept sends only one notification
        pat_notifs_before = len(client.get("/notifications", headers=pat_h).json())
        client.post(f"/visits/{visit_id}/accept", headers=nurse_h)
        client.post(f"/visits/{visit_id}/accept", headers=nurse_h)
        pat_notifs_after = len(client.get("/notifications", headers=pat_h).json())
        assert pat_notifs_after == pat_notifs_before + 1

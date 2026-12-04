import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, password: str = "User123!"):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={"email": email, "full_name": f"{role} {email}", "password": password, "role": role},
    )
    if res.status_code == 201:
        user_id = res.json()["id"]
    else:
        me = client.get("/auth/me", headers=_login_headers(client, email, password))
        user_id = me.json()["id"]
    return user_id, _login_headers(client, email, password)


def test_visit_handshake_pricing_notifications_and_isolation():
    fake_care_patient = {
        "id": str(uuid.uuid4()),
        "name": "Visit Test Patient",
        "gender": "female",
        "year_of_birth": 1970,
        "phone_number": "+919876543288",
        "address": "Bengaluru",
    }
    fake_care_file = {"id": str(uuid.uuid4())}
    fake_care_doc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")

        nurse1_id, nurse1_h = _ensure_user(client, admin_h, "nurse1_v@vivoquest.com", "nurse")
        _, nurse2_h = _ensure_user(client, admin_h, "nurse2_v@vivoquest.com", "nurse")
        pat1_uid, pat1_h = _ensure_user(client, admin_h, "pat1_v@vivoquest.com", "patient")
        _, pat2_h = _ensure_user(client, admin_h, "pat2_v@vivoquest.com", "patient")

        # Create patient and link pat1_uid
        with patch("app.main.care_client.create_patient", return_value=fake_care_patient):
            p_res = client.post(
                "/admin/patients",
                headers=admin_h,
                json={
                    "name": "Visit Test Patient",
                    "age": 55,
                    "sex": "female",
                    "phone": "+919876543288",
                    "address": "Bengaluru",
                },
            )
            assert p_res.status_code == 201
            patient_id = p_res.json()["id"]

        link_res = client.post(
            f"/admin/patients/{patient_id}/link-user",
            headers=admin_h,
            json={"user_id": pat1_uid},
        )
        assert link_res.status_code == 200

        # Verify patient-users & nurses lists and patient detail linked info
        pu_list = client.get("/admin/patient-users", headers=admin_h).json()
        assert any(u["id"] == pat1_uid for u in pu_list)
        n_list = client.get("/admin/nurses", headers=admin_h).json()
        assert any(u["id"] == nurse1_id for u in n_list)
        with patch("app.main.care_client.get_patient", return_value=fake_care_patient):
            detail = client.get(f"/admin/patients/{patient_id}", headers=admin_h).json()
            assert detail["patient_user_email"] == "pat1_v@vivoquest.com"

        # Assigning nurse before creating visits returns proposed_count == 0
        early_assign = client.post(
            f"/admin/patients/{patient_id}/assign-nurse",
            headers=admin_h,
            json={"nurse_id": nurse1_id},
        )
        assert early_assign.status_code == 200
        assert early_assign.json()["proposed_count"] == 0

        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_care_file):
            f_res = client.post(
                f"/patients/{patient_id}/files",
                headers=admin_h,
                files={"file": ("discharge.pdf", sample_pdf, "application/pdf")},
            )
            file_id = f_res.json()["id"]

        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            d_res = client.post(f"/patients/{patient_id}/files/{file_id}/draft-plan", headers=admin_h)
            plan_id = d_res.json()["id"]

        # 1. Cannot create visits from DRAFT plan
        assert client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).status_code == 400

        # Approve plan, then create visits -> UNASSIGNED
        with patch("app.main.care_client.upload_approved_plan", return_value=fake_care_doc):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200

        v_res = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h)
        assert v_res.status_code == 201
        visits = v_res.json()
        assert len(visits) == 6
        assert all(v["status"] == "UNASSIGNED" and v["visit_time"] == "10:00 AM" for v in visits)
        visit_id = visits[0]["id"]

        # 2. Assign nurse1 -> PROPOSED + notifications
        assign_res = client.post(
            f"/admin/patients/{patient_id}/assign-nurse",
            headers=admin_h,
            json={"nurse_id": nurse1_id},
        )
        assert assign_res.status_code == 200
        assert assign_res.json()["proposed_count"] == 6

        # 3. One side alone cannot confirm
        n_acc = client.post(f"/visits/{visit_id}/accept", headers=nurse1_h)
        assert n_acc.status_code == 200
        assert n_acc.json()["status"] == "NURSE_ACCEPTED"

        # 4. Both accept -> CONFIRMED
        p_acc = client.post(f"/visits/{visit_id}/accept", headers=pat1_h)
        assert p_acc.status_code == 200
        assert p_acc.json()["status"] == "CONFIRMED"

        # 5. Time change resets to PROPOSED and clears both acceptances
        prop = client.post(
            f"/visits/{visit_id}/propose-time",
            headers=pat1_h,
            json={"visit_date": "2026-12-06", "visit_time": "04:00 PM", "reason": "Doctor appointment in morning"},
        )
        assert prop.status_code == 200
        assert prop.json()["status"] == "PROPOSED"
        assert prop.json()["nurse_accepted"] is False
        assert prop.json()["patient_accepted"] is False

        # 6. Isolation: nurse2 and pat2 cannot see or act on this visit
        n2_list = client.get("/visits", headers=nurse2_h).json()
        assert all(v["id"] != visit_id for v in n2_list)
        assert client.post(f"/visits/{visit_id}/accept", headers=nurse2_h).status_code == 403

        p2_list = client.get("/visits", headers=pat2_h).json()
        assert all(v["id"] != visit_id for v in p2_list)
        assert client.post(f"/visits/{visit_id}/accept", headers=pat2_h).status_code == 403

        # 7. Notifications exist and can be marked read
        notifs = client.get("/notifications", headers=nurse1_h).json()
        assert len(notifs) > 0
        mark = client.post(f"/notifications/{notifs[0]['id']}/read", headers=nurse1_h)
        assert mark.status_code == 200
        assert mark.json()["is_read"] is True

        # 8. Pricing
        pr = client.put(
            f"/admin/patients/{patient_id}/pricing",
            headers=admin_h,
            json={"price_per_visit": 500},
        )
        assert pr.status_code == 200
        assert pr.json()["total_price"] == 3000

        # 9. Audit log recorded visit actions
        logs = client.get("/admin/audit-logs", headers=admin_h).json()
        actions = [entry["action"] for entry in logs]
        for expected in ("visits_created", "nurse_assigned", "visit_accepted", "visit_time_proposed", "pricing_updated"):
            assert expected in actions

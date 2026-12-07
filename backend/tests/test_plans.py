import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_headers: dict, email: str, role: str):
    res = client.post(
        "/admin/users",
        headers=admin_headers,
        json={"email": email, "full_name": role.title(), "password": "User123!", "role": role, **({"work_phone": "+919800000001"} if role == "nurse" else {})},
    )
    h = _login_headers(client, email, "User123!")
    uid = res.json()["id"] if res.status_code == 201 else client.get("/auth/me", headers=h).json()["id"]
    return uid, h


def test_draft_plan_doctor_approval_and_safety():
    fake_care_patient = {
        "id": str(uuid.uuid4()),
        "name": "Plan Test Patient",
        "gender": "female",
        "year_of_birth": 1968,
        "phone_number": "+919876543299",
        "address": "Bengaluru",
    }
    fake_care_file = {"id": str(uuid.uuid4())}
    fake_care_doc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        _, nurse_h = _ensure_user(client, admin_h, "nurse_plan@vivoquest.com", "nurse")
        pat_uid, patient_h = _ensure_user(client, admin_h, "patient_plan@vivoquest.com", "patient")
        _, family_h = _ensure_user(client, admin_h, "family_plan@vivoquest.com", "family")

        # Create patient + upload discharge summary
        with patch("app.main.care_client.create_patient", return_value=fake_care_patient):
            p_res = client.post(
                "/admin/patients",
                headers=admin_h,
                json={
                    "name": "Plan Test Patient",
                    "age": 58,
                    "sex": "female",
                    "phone": "+919876543299",
                    "address": "Bengaluru",
                },
            )
            assert p_res.status_code == 201
            patient_id = p_res.json()["id"]

        client.post(f"/admin/patients/{patient_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_care_file):
            f_res = client.post(
                f"/patients/{patient_id}/files",
                headers=admin_h,
                files={"file": ("discharge.pdf", sample_pdf, "application/pdf")},
            )
            assert f_res.status_code == 201
            file_id = f_res.json()["id"]

        # 1. Admin creates DRAFT plan
        with patch(
            "app.main.care_client.download_file_bytes",
            return_value=(sample_pdf, "application/pdf"),
        ):
            draft_res = client.post(
                f"/patients/{patient_id}/files/{file_id}/draft-plan",
                headers=admin_h,
            )
            assert draft_res.status_code == 201
            plan_id = draft_res.json()["id"]
            assert draft_res.json()["status"] == "DRAFT"

        # 2. Safety: nurse and patient MUST NOT see DRAFT plan; family gets 403
        for h in (nurse_h, patient_h):
            res = client.get(f"/patients/{patient_id}/plans", headers=h)
            assert res.status_code == 200
            assert res.json() == []
        assert client.get(f"/patients/{patient_id}/plans", headers=family_h).status_code == 403

        # 3. Only doctor can approve (admin, nurse, patient, family get 403)
        for h in (admin_h, nurse_h, patient_h, family_h):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=h).status_code == 403
            assert client.get("/doctor/plans", headers=h).status_code == 403

        # 4. Doctor edits and approves plan -> saved in CARE
        with patch("app.main.care_client.get_patient", return_value=fake_care_patient):
            doc_get = client.get(f"/doctor/plans/{plan_id}", headers=doctor_h)
            assert doc_get.status_code == 200
            plan_body = doc_get.json()["plan"]
            plan_body["nutrition_advice"].append("Low salt diet")

        edit_res = client.put(f"/doctor/plans/{plan_id}", headers=doctor_h, json=plan_body)
        assert edit_res.status_code == 200

        with patch("app.main.care_client.upload_approved_plan", return_value=fake_care_doc):
            app_res = client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h)
            assert app_res.status_code == 200
            approved = app_res.json()
            assert approved["status"] == "APPROVED"
            assert approved["care_document_id"] == fake_care_doc["id"]
            assert approved["reviewed_by"] is not None
            assert approved["reviewed_at"] is not None

        # 5. Nurse and patient now see ONLY the APPROVED plan; family still gets 403
        for h in (nurse_h, patient_h):
            res = client.get(f"/patients/{patient_id}/plans", headers=h)
            assert res.status_code == 200
            assert len(res.json()) == 1
            assert res.json()[0]["status"] == "APPROVED"
        assert client.get(f"/patients/{patient_id}/plans", headers=family_h).status_code == 403

        # 6. Create a second draft and reject it; nurse/patient/family must NOT see REJECTED
        with patch(
            "app.main.care_client.download_file_bytes",
            return_value=(sample_pdf, "application/pdf"),
        ):
            d2 = client.post(
                f"/patients/{patient_id}/files/{file_id}/draft-plan",
                headers=admin_h,
            )
            plan2_id = d2.json()["id"]

        rej_res = client.post(
            f"/doctor/plans/{plan2_id}/reject",
            headers=doctor_h,
            json={"reason": "Wrong medicine dosage"},
        )
        assert rej_res.status_code == 200
        assert rej_res.json()["status"] == "REJECTED"
        assert rej_res.json()["rejection_reason"] == "Wrong medicine dosage"

        for h in (nurse_h, patient_h):
            res = client.get(f"/patients/{patient_id}/plans", headers=h)
            statuses = [p["status"] for p in res.json()]
            assert statuses == ["APPROVED"]

        # 7. Audit log has draft, edit, approve, reject
        logs = client.get("/admin/audit-logs", headers=admin_h).json()
        actions = [entry["action"] for entry in logs]
        for expected in ("plan_draft_created", "plan_edited", "plan_approved", "plan_rejected"):
            assert expected in actions

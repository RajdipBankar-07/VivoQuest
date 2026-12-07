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
    uid = res.json()["id"] if res.status_code == 201 else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    return uid, _login_headers(client, email, "User123!")


def test_visit_report_validation_rbac_and_care_save():
    fake_patient = {"id": str(uuid.uuid4()), "name": "Report Patient", "gender": "female", "year_of_birth": 1970, "phone_number": "+919876543277", "address": "Bengaluru"}
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    fake_enc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"
    sample_jpg = b"\xff\xd8\xff\xe0\x00\x10JFIF"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse1_id, nurse1_h = _ensure_user(client, admin_h, "nurse1_rep@vivoquest.com", "nurse")
        _, nurse2_h = _ensure_user(client, admin_h, "nurse2_rep@vivoquest.com", "nurse")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_rep@vivoquest.com", "patient")

        with patch("app.main.care_client.create_patient", return_value=fake_patient):
            p_res = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Report Patient", "age": 56, "sex": "female", "phone": "+919876543277", "address": "Bengaluru"},
            )
            patient_id = p_res.json()["id"]

        client.post(f"/admin/patients/{patient_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            file_id = client.post(
                f"/patients/{patient_id}/files",
                headers=admin_h,
                files={"file": ("d.pdf", sample_pdf, "application/pdf")},
            ).json()["id"]

        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan_id = client.post(f"/patients/{patient_id}/files/{file_id}/draft-plan", headers=admin_h).json()["id"]

        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h)

        visit_id = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()[0]["id"]
        client.post(f"/admin/patients/{patient_id}/assign-nurse", headers=admin_h, json={"nurse_id": nurse1_id})

        valid_form = {
            "bp_systolic": "120",
            "bp_diastolic": "80",
            "pulse": "76",
            "weight": "64.5",
            "blood_sugar": "112",
            "spo2": "98",
            "temperature": "98.6",
            "notes": "Patient stable",
        }

        # 1. Non-confirmed visit is rejected
        r1 = client.post(f"/visits/{visit_id}/report", headers=nurse1_h, data=valid_form)
        assert r1.status_code == 400

        # Confirm visit
        client.post(f"/visits/{visit_id}/accept", headers=nurse1_h)
        client.post(f"/visits/{visit_id}/accept", headers=pat_h)

        # 2. Wrong nurse is rejected
        r2 = client.post(f"/visits/{visit_id}/report", headers=nurse2_h, data=valid_form)
        assert r2.status_code == 403

        # 3. Impossible vitals rejected
        bad_bp = {**valid_form, "bp_systolic": "350"}
        assert client.post(f"/visits/{visit_id}/report", headers=nurse1_h, data=bad_bp).status_code == 400

        bad_bp_low = {**valid_form, "bp_systolic": "20"}
        assert client.post(f"/visits/{visit_id}/report", headers=nurse1_h, data=bad_bp_low).status_code == 400

        bad_spo2 = {**valid_form, "spo2": "105"}
        assert client.post(f"/visits/{visit_id}/report", headers=nurse1_h, data=bad_spo2).status_code == 400

        # 4. Valid report saved in CARE -> visit COMPLETED
        with (
            patch("app.main.care_client.create_encounter", return_value=fake_enc) as m_enc,
            patch("app.main.care_client.create_observation", side_effect=[{"id": str(uuid.uuid4())} for _ in range(6)]) as m_obs,
            patch("app.main.care_client.upload_visit_photo", return_value={"id": str(uuid.uuid4())}) as m_ph,
            patch("app.main.care_client.upload_visit_note", return_value={"id": str(uuid.uuid4())}) as m_nt,
        ):
            ok = client.post(
                f"/visits/{visit_id}/report",
                headers=nurse1_h,
                data=valid_form,
                files=[("photos", ("wound.jpg", sample_jpg, "image/jpeg"))],
            )
            assert ok.status_code == 201
            body = ok.json()
            assert body["status"] == "COMPLETED"
            assert body["care_encounter_id"] == fake_enc["id"]
            assert len(body["care_observation_ids"]) == 6
            assert len(body["care_photo_ids"]) == 1
            assert body["care_note_id"] is not None
            m_enc.assert_called_once()
            assert m_obs.call_count == 6
            m_ph.assert_called_once()
            m_nt.assert_called_once()

        # Audit log recorded visit_report_submitted
        logs = client.get("/admin/audit-logs", headers=admin_h).json()
        assert any(e["action"] == "visit_report_submitted" for e in logs)

        # 5. Downloadable PDF medical report endpoint (RBAC + PDF output + audit log)
        sample_report = {
            "visit_id": visit_id,
            "patient_id": patient_id,
            "patient_name": "Report Patient",
            "visit_date": body.get("visit_date", "2026-04-01"),
            "visit_time": body.get("visit_time", "10:00"),
            "nurse_name": "nurse",
            "status": "COMPLETED",
            "completed_at": body.get("completed_at"),
            "vitals": [
                {"key": "bp_systolic", "label": "BP Systolic", "value": "120", "unit": "mmHg", "flag": "normal"},
                {"key": "pulse", "label": "Pulse", "value": "76", "unit": "bpm", "flag": "normal"},
            ],
            "answers": [{"question": "Wound clean", "answer": "Yes"}],
            "notes": "Patient stable",
            "photo_ids": [],
        }
        with patch("app.main._build_report_from_care", return_value=sample_report):
            pdf_ok = client.get(f"/visits/{visit_id}/report/pdf", headers=pat_h)
            assert pdf_ok.status_code == 200
            assert pdf_ok.headers["content-type"].startswith("application/pdf")
            assert pdf_ok.content.startswith(b"%PDF-1.4")

            # Unrelated nurse / unauthorized user is rejected
            pdf_forbidden = client.get(f"/visits/{visit_id}/report/pdf", headers=nurse2_h)
            assert pdf_forbidden.status_code == 403

        logs_after_pdf = client.get("/admin/audit-logs", headers=admin_h).json()
        assert any(e["action"] == "visit_report_pdf_downloaded" for e in logs_after_pdf)

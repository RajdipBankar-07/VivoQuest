import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_file_upload_validation_rbac_and_download():
    fake_care_patient = {
        "id": str(uuid.uuid4()),
        "name": "File Test Patient",
        "gender": "female",
        "year_of_birth": 1975,
        "phone_number": "+919876543211",
        "address": "Bengaluru",
    }
    fake_care_file = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_headers = _login_headers(client, "admin@vivoquest.com", "Admin123!")

        # Ensure a doctor user exists for RBAC check
        client.post(
            "/admin/users",
            headers=admin_headers,
            json={
                "email": "doctor_files@vivoquest.com",
                "full_name": "Dr. Files",
                "password": "Doctor123!",
                "role": "doctor",
            },
        )
        doctor_headers = _login_headers(client, "doctor_files@vivoquest.com", "Doctor123!")

        # Create a patient to attach files to
        with patch("app.main.care_client.create_patient", return_value=fake_care_patient):
            p_res = client.post(
                "/admin/patients",
                headers=admin_headers,
                json={
                    "name": "File Test Patient",
                    "age": 50,
                    "sex": "female",
                    "phone": "+919876543211",
                    "address": "Bengaluru",
                },
            )
            assert p_res.status_code == 201
            patient_id = p_res.json()["id"]

        # 1. Non-admin (doctor) cannot upload
        non_admin_res = client.post(
            f"/patients/{patient_id}/files",
            headers=doctor_headers,
            files={"file": ("summary.pdf", sample_pdf, "application/pdf")},
        )
        assert non_admin_res.status_code == 403

        # 2. Wrong file type is rejected
        bad_type_res = client.post(
            f"/patients/{patient_id}/files",
            headers=admin_headers,
            files={"file": ("notes.txt", b"hello", "text/plain")},
        )
        assert bad_type_res.status_code == 400

        # 3. File over 10 MB is rejected
        oversized = b"%PDF-1.4\n" + (b"0" * (10 * 1024 * 1024 + 1))
        too_large_res = client.post(
            f"/patients/{patient_id}/files",
            headers=admin_headers,
            files={"file": ("huge.pdf", oversized, "application/pdf")},
        )
        assert too_large_res.status_code == 413

        # 4. Valid PDF upload succeeds
        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_care_file) as mock_up:
            up_res = client.post(
                f"/patients/{patient_id}/files",
                headers=admin_headers,
                files={"file": ("discharge.pdf", sample_pdf, "application/pdf")},
            )
            assert up_res.status_code == 201
            uploaded = up_res.json()
            assert uploaded["care_file_id"] == fake_care_file["id"]
            assert uploaded["file_name"] == "discharge.pdf"
            assert "read_signed_url" not in uploaded
            mock_up.assert_called_once()
            file_id = uploaded["id"]

        # 5. List files (doctor can view, no CARE storage URL exposed)
        list_res = client.get(f"/patients/{patient_id}/files", headers=doctor_headers)
        assert list_res.status_code == 200
        files = list_res.json()
        assert len(files) == 1
        assert "read_signed_url" not in files[0]

        # 6. Protected download proxies bytes through backend
        with patch(
            "app.main.care_client.download_file_bytes",
            return_value=(sample_pdf, "application/pdf"),
        ) as mock_dl:
            dl_res = client.get(
                f"/patients/{patient_id}/files/{file_id}/download",
                headers=doctor_headers,
            )
            assert dl_res.status_code == 200
            assert dl_res.content == sample_pdf
            mock_dl.assert_called_once_with(fake_care_file["id"])

        # 7. Audit log recorded upload and download
        logs = client.get("/admin/audit-logs", headers=admin_headers).json()
        actions = [entry["action"] for entry in logs]
        assert "file_uploaded" in actions
        assert "file_downloaded" in actions

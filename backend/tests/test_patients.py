from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app


def _admin_headers(client: TestClient) -> dict[str, str]:
    res = client.post(
        "/auth/login",
        json={"email": "admin@vivoquest.com", "password": "Admin123!"},
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_patients_admin_only_and_care_roundtrip():
    fake_care_patient = {
        "id": "11111111-2222-3333-4444-555555555555",
        "name": "Ravi Kumar",
        "gender": "male",
        "year_of_birth": 1970,
        "phone_number": "+919876543219",
        "address": "10 MG Road, Bengaluru",
    }

    with TestClient(app) as client:
        # Unauthenticated cannot list or create
        assert client.get("/admin/patients").status_code == 401
        assert client.post("/admin/patients", json={}).status_code == 401

        headers = _admin_headers(client)

        with (
            patch("app.main.care_client.create_patient", return_value=fake_care_patient) as mock_create,
            patch("app.main.care_client.get_patient", return_value=fake_care_patient) as mock_get,
        ):
            create_res = client.post(
                "/admin/patients",
                headers=headers,
                json={
                    "name": "Ravi Kumar",
                    "year_of_birth": 1970,
                    "sex": "male",
                    "phone": "+919876543219",
                    "address": "10 MG Road, Bengaluru",
                },
            )
            assert create_res.status_code == 201
            created = create_res.json()
            assert created["care_patient_id"] == fake_care_patient["id"]
            assert created["name"] == "Ravi Kumar"
            mock_create.assert_called_once()

            list_res = client.get("/admin/patients", headers=headers)
            assert list_res.status_code == 200
            items = list_res.json()
            assert any(p["care_patient_id"] == fake_care_patient["id"] for p in items)
            mock_get.assert_called()

        # Verify audit_log recorded patient_created and patients_listed
        logs = client.get("/admin/audit-logs", headers=headers).json()
        actions = [entry["action"] for entry in logs]
        assert "patient_created" in actions
        assert "patients_listed" in actions

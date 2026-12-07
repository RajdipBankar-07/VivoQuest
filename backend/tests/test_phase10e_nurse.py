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


def test_nurse_visits_and_patients_rbac_and_isolation():
    fake_patient = {
        "id": str(uuid.uuid4()),
        "name": "Nurse10E Patient",
        "gender": "female",
        "year_of_birth": 1970,
        "phone_number": "+919876543255",
        "address": "12 MG Road, Pune",
    }
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse1_id, nurse1_h = _ensure_user(client, admin_h, "nurse1_10e@vivoquest.com", "nurse")
        _, nurse2_h = _ensure_user(client, admin_h, "nurse2_10e@vivoquest.com", "nurse")
        _, pat_h = _ensure_user(client, admin_h, "pat_10e@vivoquest.com", "patient")
        _, fam_h = _ensure_user(client, admin_h, "fam_10e@vivoquest.com", "family")

        for bad_h in (admin_h, doctor_h, pat_h, fam_h):
            assert client.get("/nurse/visits", headers=bad_h).status_code == 403
            assert client.get("/nurse/patients", headers=bad_h).status_code == 403

        with patch("app.main.care_client.create_patient", return_value=fake_patient):
            patient_id = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Nurse10E Patient", "age": 56, "sex": "female", "phone": "+919876543255", "address": "12 MG Road, Pune"},
            ).json()["id"]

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

        client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h)
        client.post(f"/admin/patients/{patient_id}/assign-nurse", headers=admin_h, json={"nurse_id": nurse1_id})

        with patch("app.main.care_client.get_patient", return_value=fake_patient):
            nv = client.get("/nurse/visits", headers=nurse1_h)
            np = client.get("/nurse/patients", headers=nurse1_h)
            n2v = client.get("/nurse/visits", headers=nurse2_h)
            n2p = client.get("/nurse/patients", headers=nurse2_h)

        assert nv.status_code == 200 and len(nv.json()) >= 1
        assert nv.json()[0]["patient_address"] == "12 MG Road, Pune"
        assert "General" in nv.json()[0]["template_names"]

        assert np.status_code == 200 and len(np.json()) == 1
        assert np.json()[0]["id"] == patient_id

        assert n2v.status_code == 200 and n2v.json() == []
        assert n2p.status_code == 200 and n2p.json() == []

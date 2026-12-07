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


def test_doctor_overview_and_enriched_patient_endpoints():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        _, nurse_h = _ensure_user(client, admin_h, "nurse_10d@vivoquest.com", "nurse")
        _, pat_h = _ensure_user(client, admin_h, "pat_10d@vivoquest.com", "patient")
        _, fam_h = _ensure_user(client, admin_h, "fam_10d@vivoquest.com", "family")

        # 1. /doctor/overview is doctor-only
        for bad_h in (admin_h, nurse_h, pat_h, fam_h):
            assert client.get("/doctor/overview", headers=bad_h).status_code == 403

        with (
            patch("app.main.care_client.get_patient", return_value={"name": "Patient"}),
            patch("app.main.care_client.get_observations", return_value=[]),
            patch("app.main.care_client.get_visit_note_text", return_value=""),
        ):
            ov_res = client.get("/doctor/overview", headers=doctor_h)
        assert ov_res.status_code == 200
        ov = ov_res.json()
        assert {
            "plans_waiting_approval",
            "patients_with_abnormal_vitals",
            "reports_received_today",
            "medicine_doses_missed_today",
        }.issubset(set(ov["stats"].keys()))
        assert isinstance(ov["plans_waiting"], list)
        assert isinstance(ov["recent_reports"], list)
        assert isinstance(ov["patients_needing_attention"], list)

        with (
            patch("app.main.care_client.get_patient", return_value={"name": "Patient"}),
            patch("app.main.care_client.get_observations", return_value=[]),
            patch("app.main.care_client.get_visit_note_text", return_value=""),
        ):
            pl_res = client.get("/doctor/patients", headers=doctor_h)
        assert pl_res.status_code == 200
        if pl_res.json():
            first = pl_res.json()[0]
            assert "last_bp" in first
            assert "has_abnormal_vital" in first

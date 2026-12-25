from fastapi.testclient import TestClient

from app.main import app


def _login_headers(client: TestClient, email: str, password: str, client_type: str = "app") -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password, "client": client_type})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict[str, str], email: str, role: str) -> None:
    payload = {"email": email, "full_name": f"{role.title()} WebTest", "password": "User123!", "role": role}
    if role == "nurse":
        payload["work_phone"] = "9876543210"
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json=payload,
    )
    assert res.status_code in (200, 201, 400, 409), res.text


def test_web_login_allows_doctor_and_admin_only():
    with TestClient(app) as client:
        # Doctor and admin can sign in on the web portal
        doc = client.post("/auth/web-login", json={"email": "doctor@vivoquest.com", "password": "Doctor123!"})
        assert doc.status_code == 200
        assert "access_token" in doc.json()
        assert doc.json()["user"]["role"] == "doctor"

        adm = client.post("/auth/web-login", json={"email": "admin@vivoquest.com", "password": "Admin123!"})
        assert adm.status_code == 200
        assert "access_token" in adm.json()
        assert adm.json()["user"]["role"] == "admin"


def test_web_login_blocks_nurse_patient_family_without_enumeration():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        _ensure_user(client, admin_h, "nurse_weblogin@vivoquest.com", "nurse")
        _ensure_user(client, admin_h, "patient_weblogin@vivoquest.com", "patient")
        _ensure_user(client, admin_h, "family_weblogin@vivoquest.com", "family")

        for email in (
            "nurse_weblogin@vivoquest.com",
            "patient_weblogin@vivoquest.com",
            "family_weblogin@vivoquest.com",
        ):
            # Wrong password -> generic 401 (no email enumeration)
            bad = client.post("/auth/web-login", json={"email": email, "password": "WrongPassword!"})
            assert bad.status_code == 401
            assert bad.json()["detail"] == "Invalid email or password"

            # Correct password -> 403 and NO token issued
            blocked = client.post("/auth/web-login", json={"email": email, "password": "User123!"})
            assert blocked.status_code == 403
            assert "access_token" not in blocked.json()
            assert "please download the vivoquest app" in blocked.json()["detail"].lower()


def test_mobile_login_keeps_working_and_mobile_tokens_blocked_on_web_only_apis():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        _ensure_user(client, admin_h, "nurse_weblogin@vivoquest.com", "nurse")

        # Mobile login still works for nurse
        mob_nurse_h = _login_headers(client, "nurse_weblogin@vivoquest.com", "User123!", client_type="mobile")
        assert client.get("/nurse/me", headers=mob_nurse_h).status_code == 200

        # Mobile token for doctor/admin is rejected on web-only /admin and /doctor APIs
        mob_admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!", client_type="mobile")
        mob_doc_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!", client_type="mobile")
        assert client.get("/admin/store/products", headers=mob_admin_h).status_code == 403
        assert client.get("/doctor/patients", headers=mob_doc_h).status_code == 403

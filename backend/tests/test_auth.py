from fastapi.testclient import TestClient

from app.main import app


def test_health():
    with TestClient(app) as client:
        res = client.get("/health")
        assert res.status_code == 200
        assert res.json() == {"status": "ok", "database": "connected"}


def test_login_rbac_and_audit_log():
    with TestClient(app) as client:
        # 1. Failed login is rejected and logged
        bad = client.post(
            "/auth/login",
            json={"email": "admin@vivoquest.com", "password": "wrong"},
        )
        assert bad.status_code == 401

        # 2. Admin login succeeds
        login_res = client.post(
            "/auth/login",
            json={"email": "admin@vivoquest.com", "password": "Admin123!"},
        )
        assert login_res.status_code == 200
        data = login_res.json()
        assert data["token_type"] == "bearer"
        assert data["user"]["role"] == "admin"
        admin_headers = {"Authorization": f"Bearer {data['access_token']}"}

        # 3. /auth/me requires token and returns current user
        assert client.get("/auth/me").status_code == 401
        me_res = client.get("/auth/me", headers=admin_headers)
        assert me_res.status_code == 200
        assert me_res.json()["email"] == "admin@vivoquest.com"

        # 4. Admin cannot access doctor-only route (403)
        assert client.get("/doctor/ping", headers=admin_headers).status_code == 403

        # 5. Admin creates a doctor user (or reuses if already present)
        doc_email = "doctor1@vivoquest.com"
        create_res = client.post(
            "/admin/users",
            headers=admin_headers,
            json={
                "email": doc_email,
                "full_name": "Dr. Rao",
                "password": "Doctor123!",
                "role": "doctor",
            },
        )
        assert create_res.status_code in (201, 400)

        # 6. Doctor logs in and can access /doctor/ping, but not /admin/audit-logs
        doc_login = client.post(
            "/auth/login",
            json={"email": doc_email, "password": "Doctor123!"},
        )
        assert doc_login.status_code == 200
        doc_headers = {"Authorization": f"Bearer {doc_login.json()['access_token']}"}

        assert client.get("/doctor/ping", headers=doc_headers).status_code == 200
        assert client.get("/admin/audit-logs", headers=doc_headers).status_code == 403

        # 7. Admin checks audit_log and sees login_success & login_failed entries
        logs_res = client.get("/admin/audit-logs", headers=admin_headers)
        assert logs_res.status_code == 200
        actions = [entry["action"] for entry in logs_res.json()]
        assert "login_success" in actions
        assert "login_failed" in actions

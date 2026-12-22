from fastapi.testclient import TestClient

from app.auth import create_access_token
from app.database import SessionLocal
from app.main import app
from app.models import User


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict[str, str], email: str, role: str) -> dict[str, str]:
    payload = {"email": email, "full_name": f"{role.title()} GroupD", "password": "User123!", "role": role}
    if role == "nurse":
        payload["work_phone"] = "9876543222"
    res = client.post("/admin/users", headers=admin_h, json=payload)
    assert res.status_code in (200, 201, 400, 409), res.text
    if role == "family":
        with SessionLocal() as db:
            u = db.query(User).filter(User.email == email).first()
            assert u is not None
            return {"Authorization": f"Bearer {create_access_token(u.id, 'family', u.token_version)}"}
    return _login_headers(client, email, "User123!")


def test_group_d_rbac_admin_only():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doc_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_h = _ensure_user(client, admin_h, "nurse_groupd@vivoquest.com", "nurse")
        pat_h = _ensure_user(client, admin_h, "pat_groupd@vivoquest.com", "patient")
        fam_h = _ensure_user(client, admin_h, "fam_groupd@vivoquest.com", "family")

        routes = [
            "/admin/reports",
            "/admin/settings",
            "/admin/concerns",
            "/admin/early-access",
            "/admin/early-access/export-csv",
        ]
        for r in routes:
            assert client.get(r).status_code == 401
            for h in (doc_h, nurse_h, pat_h, fam_h):
                assert client.get(r, headers=h).status_code == 403
            assert client.get(r, headers=admin_h).status_code == 200

        # Non-admin rejected on DELETE lead & PATCH settings/concerns
        for h in (doc_h, nurse_h, pat_h, fam_h):
            assert client.patch("/admin/settings", headers=h, json={"show_fixed_fee_to_patient": False}).status_code == 403
            assert client.delete("/admin/early-access/99999", headers=h).status_code == 403


def test_group_d_concerns_health_flag_settings_and_csv_safety():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")

        # Submit concern with XSS-like text and health keyword
        c_res = client.post(
            "/public/concerns",
            json={
                "reporter_name": "<script>alert(1)</script>",
                "contact": "9876543210",
                "city": "Pune",
                "category": "Clinical care",
                "description": "Patient had high fever and missed medicine dose <img src=x onerror=alert(1)>",
            },
        )
        assert c_res.status_code == 201
        concerns = client.get("/admin/concerns", headers=admin_h).json()
        mine = next(c for c in concerns if c["reporter_name"] == "<script>alert(1)</script>")
        assert mine["mentions_health_details"] is True

        # Retention validation + audit log
        assert client.patch("/admin/settings", headers=admin_h, json={"concern_retention_days": 5}).status_code == 400
        ok_s = client.patch("/admin/settings", headers=admin_h, json={"concern_retention_days": 180})
        assert ok_s.status_code == 200
        assert ok_s.json()["concern_retention_days"] == 180

        # Formula-safe CSV export for Early Access lead + delete on request
        lead_res = client.post(
            "/public/early-access",
            json={"name": "=CMD()", "email": "lead_d@vivoquest.com", "phone": "+1234", "message": "@SUM(1,2)"},
        )
        assert lead_res.status_code == 201
        csv_text = client.get("/admin/early-access/export-csv", headers=admin_h).text
        assert "'=CMD()" in csv_text
        assert "'@SUM(1,2)" in csv_text

        leads = client.get("/admin/early-access", headers=admin_h).json()
        lid = next(x["id"] for x in leads if x["email"] == "lead_d@vivoquest.com")
        assert client.delete(f"/admin/early-access/{lid}", headers=admin_h).status_code == 200

import re
import uuid
from unittest.mock import patch

from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from app.main import app


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, f"Login failed for {email}: {res.text}"
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str, do_login: bool = True):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": full_name,
            "password": "User123!",
            "role": role,
            **({"work_phone": "+919800000055"} if role == "nurse" else {}),
        },
    )
    if not do_login:
        return res.json()["id"], {}
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def _concrete_path(template: str) -> str:
    return re.sub(r"\{[^}]+\}", "1", template)


def test_every_admin_route_blocks_non_admin_and_unauth():
    suffix = uuid.uuid4().hex[:6]
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        _, pat_h = _ensure_user(client, admin_h, f"pat_all_{suffix}@vivoquest.com", "patient", "Pat All")
        _, nur_h = _ensure_user(client, admin_h, f"nur_all_{suffix}@vivoquest.com", "nurse", "Nur All")
        fam_email = f"fam_all_{suffix}@vivoquest.com"
        _ensure_user(client, admin_h, fam_email, "family", "Fam All", do_login=False)
        # Login might be 403 if no active consent, so just test with fake invalid token or create consent?
        # Even simpler: check every admin route dynamically for logged-out, patient, nurse.
        role_headers = [
            ("unauth", {}),
            ("patient", pat_h),
            ("nurse", nur_h),
        ]

        admin_routes: list[tuple[str, str]] = []
        for r in app.routes:
            if isinstance(r, APIRoute) and r.path.startswith("/admin"):
                for method in sorted(r.methods - {"HEAD", "OPTIONS"}):
                    admin_routes.append((method, r.path))

        failures: list[str] = []
        for method, path_tpl in admin_routes:
            url = _concrete_path(path_tpl)
            for role_name, hdr in role_headers:
                resp = client.request(method, url, headers=hdr)
                expected = (401,) if role_name == "unauth" else (401, 403)
                if resp.status_code not in expected:
                    failures.append(f"{role_name} {method} {path_tpl} -> {resp.status_code}")

        print(f"\nTESTED_ADMIN_ROUTES={len(admin_routes)}, FAILURES={len(failures)}", flush=True)
        for f in failures:
            print(f"FAIL: {f}", flush=True)
        assert len(admin_routes) > 0
        assert not failures, f"{len(failures)} admin route RBAC failures: {failures[:10]}"

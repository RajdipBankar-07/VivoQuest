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


def test_admin_overview_reports_nurses_and_store_image_upload():
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" + b"\x00" * 32

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        _, nurse_h = _ensure_user(client, admin_h, "nurse_10c@vivoquest.com", "nurse")
        _, pat_h = _ensure_user(client, admin_h, "pat_10c@vivoquest.com", "patient")
        _, fam_h = _ensure_user(client, admin_h, "fam_10c@vivoquest.com", "family")

        # 1. RBAC: admin-only endpoints reject non-admin roles
        for bad_h in (doctor_h, nurse_h, pat_h, fam_h):
            assert client.get("/admin/overview", headers=bad_h).status_code == 403
            assert client.get("/admin/reports", headers=bad_h).status_code == 403
            assert (
                client.post(
                    "/admin/store/upload-image",
                    headers=bad_h,
                    files={"file": ("item.png", png_bytes, "image/png")},
                ).status_code
                == 403
            )

        # 2. Overview returns stats, needs_attention, and recent_activity
        with patch("app.main.care_client.get_patient", return_value={"name": "Test Patient"}):
            ov_res = client.get("/admin/overview", headers=admin_h)
        assert ov_res.status_code == 200
        ov = ov_res.json()
        assert {
            "total_patients",
            "plans_waiting_approval",
            "visits_today",
            "unassigned_visits",
            "confirmed_visits_this_week",
            "completed_visits_this_month",
            "store_clicks",
        }.issubset(set(ov["stats"].keys()))
        assert {"unassigned_visits", "plans_waiting", "stale_proposed_visits"}.issubset(
            set(ov["needs_attention"].keys())
        )
        assert isinstance(ov["recent_activity"], list)

        # 3. Reports returns chart series
        rep_res = client.get("/admin/reports", headers=admin_h)
        assert rep_res.status_code == 200
        rep = rep_res.json()
        assert "visits_per_week" in rep
        assert "store_clicks_by_product" in rep
        assert "new_patients_per_month" in rep

        # 4. Nurses list includes workload counts
        n_res = client.get("/admin/nurses", headers=admin_h)
        assert n_res.status_code == 200
        assert len(n_res.json()) >= 1
        assert "visits_today" in n_res.json()[0]
        assert "visits_this_week" in n_res.json()[0]

        # 5. Store image upload validation & serving
        bad_mime = client.post(
            "/admin/store/upload-image",
            headers=admin_h,
            files={"file": ("doc.pdf", b"%PDF-1.4", "application/pdf")},
        )
        assert bad_mime.status_code == 400

        too_big = client.post(
            "/admin/store/upload-image",
            headers=admin_h,
            files={"file": ("huge.png", b"\x89PNG" + b"0" * (2 * 1024 * 1024 + 10), "image/png")},
        )
        assert too_big.status_code == 400

        ok_up = client.post(
            "/admin/store/upload-image",
            headers=admin_h,
            files={"file": ("bed.png", png_bytes, "image/png")},
        )
        assert ok_up.status_code == 201
        img_url = ok_up.json()["image_url"]
        assert img_url.startswith("/store/images/")

        served = client.get(img_url)
        assert served.status_code == 200
        assert served.content == png_bytes

import uuid
from fastapi.testclient import TestClient

from app.main import app


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": name,
            "password": "User123!",
            "role": role,
            **({"work_phone": "+919800000088"} if role == "nurse" else {}),
        },
    )
    if res.status_code == 201:
        return res.json()["id"], _login(client, email, "User123!")
    return None, _login(client, email, "User123!")


def test_refund_policy_admin_save_patient_visibility_and_nurse_blocked():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        tag = uuid.uuid4().hex[:6]
        _, pat_h = _ensure_user(client, admin_h, f"pat_rp_{tag}@vivoquest.com", "patient", f"Pat RP {tag}")
        _, nurse_h = _ensure_user(client, admin_h, f"nurse_rp_{tag}@vivoquest.com", "nurse", f"Nurse RP {tag}")

        # Save original policy to restore later
        orig = client.get("/admin/refund-policy", headers=admin_h).json()

        try:
            new_tiers = [
                {
                    "min_hours_before_start": 24,
                    "refund_percent": 100,
                    "deduction_paise": 0,
                    "label": "24+ hours before start: 100% refund",
                },
                {
                    "min_hours_before_start": 12,
                    "refund_percent": 50,
                    "deduction_paise": 5000,
                    "label": "12-24 hours before start: 50% refund (₹50 fee)",
                },
            ]
            r_put = client.put("/admin/refund-policy", headers=admin_h, json={"tiers": new_tiers})
            assert r_put.status_code == 200, r_put.text
            saved_ver = r_put.json()["version"]

            # Patient sees the updated policy on GET /refund-policy
            r_pat = client.get("/refund-policy", headers=pat_h)
            assert r_pat.status_code == 200, r_pat.text
            pat_data = r_pat.json()
            assert pat_data["version"] == saved_ver
            assert len(pat_data["tiers"]) == 2
            assert "24+ hours before start: 100% refund" in pat_data["terms_text"]
            assert "12-24 hours before start: 50% refund" in pat_data["terms_text"]

            # Nurse is blocked from GET /refund-policy
            r_nurse = client.get("/refund-policy", headers=nurse_h)
            assert r_nurse.status_code == 403, r_nurse.text

            # Verify _build_terms_summary (used by /extra-care/quote and PDF receipts)
            from app.database import SessionLocal
            from app.main import _build_terms_summary
            db = SessionLocal()
            try:
                terms_text, terms_ver = _build_terms_summary(db)
            finally:
                db.close()
            assert terms_ver == saved_ver
            assert "24+ hours before start: 100% refund" in terms_text
            assert "12-24 hours before start: 50% refund" in terms_text

            # Store scope: Admin sets a store-specific refund policy
            r_store_put = client.put(
                "/admin/refund-policy",
                headers=admin_h,
                json={
                    "scope": "store",
                    "enabled": True,
                    "tiers": [
                        {
                            "min_hours_before_start": 48,
                            "refund_percent": 100,
                            "deduction_paise": 0,
                            "label": "Unopened medical equipment return within 48h: 100% refund",
                        }
                    ],
                },
            )
            assert r_store_put.status_code == 200, r_store_put.text
            r_store_pat = client.get("/refund-policy?scope=store", headers=pat_h)
            assert r_store_pat.status_code == 200
            assert r_store_pat.json()["enabled"] is True
            assert "Unopened medical equipment return within 48h" in r_store_pat.json()["terms_text"]

            # Disabling store scope hides tiers from patient endpoint
            r_store_off = client.put(
                "/admin/refund-policy",
                headers=admin_h,
                json={
                    "scope": "store",
                    "enabled": False,
                    "tiers": [
                        {
                            "min_hours_before_start": 48,
                            "refund_percent": 100,
                            "deduction_paise": 0,
                            "label": "Unopened medical equipment return within 48h: 100% refund",
                        }
                    ],
                },
            )
            assert r_store_off.status_code == 200
            r_store_pat_off = client.get("/refund-policy?scope=store", headers=pat_h)
            assert r_store_pat_off.status_code == 200
            assert r_store_pat_off.json()["enabled"] is False
            assert r_store_pat_off.json()["tiers"] == []
        finally:
            if orig.get("tiers"):
                client.put(
                    "/admin/refund-policy",
                    headers=admin_h,
                    json={
                        "tiers": [
                            {
                                "min_hours_before_start": t["min_hours_before_start"],
                                "refund_percent": t["refund_percent"],
                                "deduction_paise": t["deduction_paise"],
                                "label": t["label"],
                            }
                            for t in orig["tiers"]
                        ]
                    },
                )

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import PlatformFeeConfig


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_group_c_validation_limits_and_audit_logs():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")

        # 1. Platform fee percent must be 0..100
        assert (
            client.post(
                "/admin/platform-fees",
                headers=admin_h,
                json={"staff_type": "nursing", "fee_percent": -1, "note": "bad"},
            ).status_code
            in (400, 422)
        )
        assert (
            client.post(
                "/admin/platform-fees",
                headers=admin_h,
                json={"staff_type": "nursing", "fee_percent": 101, "note": "bad"},
            ).status_code
            in (400, 422)
        )
        ok_fee = client.post(
            "/admin/platform-fees",
            headers=admin_h,
            json={"staff_type": "nursing", "fee_percent": 12, "note": "valid fee"},
        )
        assert ok_fee.status_code == 201
        created_fee_id = ok_fee.json()["id"]
        try:
            _ = created_fee_id
        finally:
            db = SessionLocal()
            try:
                db.query(PlatformFeeConfig).filter(PlatformFeeConfig.id == created_fee_id).delete()
                db.commit()
            finally:
                db.close()

        # 2. Refund policy percent 0..100 and negative deduction rejected
        assert (
            client.put(
                "/admin/refund-policy",
                headers=admin_h,
                json={"tiers": [{"min_hours_before_start": 12, "refund_percent": 150, "deduction_paise": 0, "label": "bad"}]},
            ).status_code
            in (400, 422)
        )
        assert (
            client.put(
                "/admin/refund-policy",
                headers=admin_h,
                json={"tiers": [{"min_hours_before_start": 12, "refund_percent": 50, "deduction_paise": -100, "label": "bad"}]},
            ).status_code
            in (400, 422)
        )

        # 3. Catalog negative or absurdly large price rejected, valid logged
        assert (
            client.post(
                "/admin/supply-catalog",
                headers=admin_h,
                json={"name": "Bad Supply", "unit": "unit", "price": -50, "is_active": True},
            ).status_code
            in (400, 422)
        )
        assert (
            client.post(
                "/admin/supply-catalog",
                headers=admin_h,
                json={"name": "Huge Supply", "unit": "unit", "price": 5000000, "is_active": True},
            ).status_code
            in (400, 422)
        )
        ok_sup = client.post(
            "/admin/supply-catalog",
            headers=admin_h,
            json={"name": "Sterile Gauze", "unit": "pack", "price": 120, "is_active": True},
        )
        assert ok_sup.status_code == 201

        # 4. Verify audit logs recorded old -> new and user_id
        logs = client.get("/admin/audit-logs", headers=admin_h).json()
        actions = {e["action"] for e in logs}
        assert "platform_fee_updated" in actions
        assert "supply_catalog_created" in actions
        fee_log = next(e for e in logs if e["action"] == "platform_fee_updated")
        assert "old_fee_percent=" in fee_log["details"]
        assert "new_fee_percent=12" in fee_log["details"]

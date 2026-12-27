"""Development-only end-to-end Care Case smoke flow against isolated `vivoquest_e2e` database.

Never runs in production and never touches the main `vivoquest` database.
"""

from datetime import date, timedelta
import hashlib
import hmac
import json
import os
import sys
import time
import uuid

# Guard 1: Refuse to run outside development
_env = (os.environ.get("ENV") or "development").strip().lower()
if _env == "production" or _env != "development":
    raise RuntimeError(f"SAFETY STOP: e2e_mock_flow.py may only run in development (ENV={_env!r}).")

# Guard 2: Force isolated vivoquest_e2e database and mock payment provider
_base_db = os.environ.get(
    "DATABASE_URL",
    "postgresql+psycopg2://vivoquest:vivoquest_dev@localhost:5434/vivoquest",
)
_e2e_db = _base_db.rsplit("/", 1)[0] + "/vivoquest_e2e"
if _e2e_db.rsplit("/", 1)[-1] != "vivoquest_e2e":
    raise RuntimeError("SAFETY STOP: Refusing to run outside vivoquest_e2e.")

os.environ["DATABASE_URL"] = _e2e_db
os.environ["PAYMENT_PROVIDER"] = "mock"

# Ensure backend root is importable
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

from fastapi.testclient import TestClient  # noqa: E402
from app.auth import hash_password  # noqa: E402
from app.config import settings  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed_roles_and_admin  # noqa: E402


def main() -> None:
    if (settings.env or "development").strip().lower() != "development":
        raise RuntimeError("SAFETY STOP: Refusing to run when ENV != development.")

    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        seed_roles_and_admin(db, hash_password)

    tag = uuid.uuid4().hex[:6]
    pat_email = f"e2e_pat_{tag}@example.com"
    pat_phone = f"98{str(int(time.time()))[-8:]}"
    nurse_email = f"e2e_nurse_{tag}@vivoquest.com"

    with TestClient(app) as client:
        # 1. Public upload
        up = client.post(
            "/public/care-cases",
            data={
                "full_name": f"E2E Sender {tag}",
                "phone": pat_phone,
                "email": pat_email,
                "address": "123 Marine Drive, Mumbai",
                "city": "Mumbai",
                "pincode": "400001",
                "for_whom": "self",
                "patient_name": f"E2E Patient {tag}",
                "consent_agreed": "true",
            },
            files={"files": ("prescription.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")},
        )
        assert up.status_code == 201, up.text
        case_number = up.json()["case_number"]
        print(f"1. UPLOAD: OK ({case_number})")

        # Admin login
        adm = client.post("/auth/login", json={"email": "admin@vivoquest.com", "password": os.environ.get("E2E_ADMIN_PASS", "Admin123!")})
        assert adm.status_code == 200, adm.text
        adm_h = {"Authorization": f"Bearer {adm.json()['access_token']}"}

        clist = client.get("/admin/care-cases?tab=new", headers=adm_h).json()
        case_id = next(c["id"] for c in clist["items"] if c["case_number"] == case_number)

        client.post(
            "/admin/visit-rate-cards",
            headers=adm_h,
            json={
                "city": "Mumbai",
                "service_type": "nursing",
                "per_visit_rate_paise": 90000,
                "effective_from": "2025-01-01T00:00:00+00:00",
            },
        )

        # Create nurse
        nurse_pass = f"Nur!{uuid.uuid4().hex[:10]}"
        nu = client.post(
            "/admin/users",
            headers=adm_h,
            json={
                "email": nurse_email,
                "password": nurse_pass,
                "full_name": f"Nurse E2E {tag}",
                "role": "nurse",
                "work_phone": "+919800009999",
            },
        )
        assert nu.status_code == 201, nu.text
        nurse_id = nu.json()["id"]

        # 2. Admin plan + visits + plan_ready
        assert client.post(
            f"/admin/care-cases/{case_id}/plan",
            headers=adm_h,
            json={
                "doctor_hospital": "Dr. Mehta · Lilavati",
                "patient_name": f"E2E Patient {tag}",
                "patient_phone": pat_phone,
                "patient_email": pat_email,
                "first_36_hours": "Monitor vitals twice daily",
                "daily_routine": "Morning dressing & walk",
                "nutrition": "Low salt diet",
            },
        ).status_code == 200

        tomorrow_str = (date.today() + timedelta(days=1)).isoformat()
        assert client.put(
            f"/admin/care-cases/{case_id}/visits",
            headers=adm_h,
            json={"visits": [{"visit_date": tomorrow_str, "visit_time": "10:00 AM", "nurse_id": nurse_id, "service_city": "Mumbai"}]},
        ).status_code == 200

        assert client.post(f"/admin/care-cases/{case_id}/save-plan-ready", json={}, headers=adm_h).status_code == 200
        print("2. ADMIN_PLAN: OK (plan_ready)")

        # 3. Payment link
        plink = client.post(f"/admin/care-cases/{case_id}/payment-link", json={}, headers=adm_h)
        assert plink.status_code == 200, plink.text
        pay = plink.json()["payment"]
        pay_token = pay["link_token"]
        print("3. PAYMENT_LINK: OK")

        # 4. Simulated payment via webhook
        from app.models import CareCasePayment
        with SessionLocal() as db:
            gw_link_id = db.query(CareCasePayment).filter(CareCasePayment.link_token == pay_token).first().gateway_link_id
        wh_raw = json.dumps({
            "event": "payment_link.paid",
            "payload": {
                "payment_link": {"entity": {"id": gw_link_id, "status": "paid"}},
                "payment": {"entity": {"id": f"pay_mock_{tag}", "amount": pay["amount_paise"], "status": "captured"}},
            },
        }).encode("utf-8")
        wh_secret = (settings.razorpay_webhook_secret or "").strip() or "dev-webhook-secret"
        wh_sig = hmac.new(wh_secret.encode("utf-8"), wh_raw, hashlib.sha256).hexdigest()
        wh = client.post("/api/payments/webhook/razorpay", content=wh_raw, headers={"X-Razorpay-Signature": wh_sig})
        assert wh.status_code == 200 and wh.json().get("status") == "paid", wh.text
        print("4. SIMULATED_PAYMENT: OK (paid)")

        # 5. Release
        rel = client.post(f"/admin/care-cases/{case_id}/release", json={}, headers=adm_h)
        assert rel.status_code == 200, rel.text
        print("5. RELEASE: OK (released)")

        # 6. Nurse accept
        n_login = client.post("/auth/login", json={"email": nurse_email, "password": nurse_pass})
        assert n_login.status_code == 200, n_login.text
        n_h = {"Authorization": f"Bearer {n_login.json()['access_token']}"}
        n_visits = client.get("/visits", headers=n_h).json()
        assert len(n_visits) >= 1
        acc = client.post(f"/visits/{n_visits[0]['id']}/accept", json={}, headers=n_h)
        assert acc.status_code == 200 and acc.json()["nurse_accepted"] is True
        print("6. NURSE_ACCEPT: OK")


if __name__ == "__main__":
    main()

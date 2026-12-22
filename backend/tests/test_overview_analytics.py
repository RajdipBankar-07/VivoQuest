from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient

from app.alerts_service import CLINIC_TZ
from app.auth import create_access_token
from app.database import SessionLocal
from app.main import app
from app.models import CareRequest, ExtraCarePayment, Patient, User


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict[str, str], email: str, role: str) -> dict[str, str]:
    payload = {"email": email, "full_name": f"{role.title()} AnalyticsTest", "password": "User123!", "role": role}
    if role == "nurse":
        payload["work_phone"] = "9876543211"
    res = client.post("/admin/users", headers=admin_h, json=payload)
    assert res.status_code in (200, 201, 400, 409), res.text
    if role == "family":
        with SessionLocal() as db:
            u = db.query(User).filter(User.email == email).first()
            assert u is not None
            return {"Authorization": f"Bearer {create_access_token(u.id, 'family', u.token_version)}"}
    return _login_headers(client, email, "User123!")


def test_admin_analytics_overview_is_admin_only_and_returns_aggregates():
    with TestClient(app) as client:
        # Unauthenticated rejected
        assert client.get("/admin/analytics/overview").status_code == 401

        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doc_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_h = _ensure_user(client, admin_h, "nurse_analytics@vivoquest.com", "nurse")
        pat_h = _ensure_user(client, admin_h, "pat_analytics@vivoquest.com", "patient")
        fam_h = _ensure_user(client, admin_h, "fam_analytics@vivoquest.com", "family")

        for h in (doc_h, nurse_h, pat_h, fam_h):
            assert client.get("/admin/analytics/overview", headers=h).status_code == 403

        res = client.get("/admin/analytics/overview", headers=admin_h)
        assert res.status_code == 200
        data = res.json()
        assert data["timezone"] == "Asia/Kolkata"
        assert len(data["visits_series"]) == 14
        assert len(data["orders_series"]) == 14
        assert isinstance(data["visits_by_status"], list)
        assert isinstance(data["nurse_workload"], list)
        assert "counts" in data


def test_admin_analytics_payment_paise_to_inr_conversion():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        before = client.get("/admin/analytics/overview", headers=admin_h).json()
        before_total_inr = before["counts"]["paid_payments_inr"]
        before_today_inr = before["orders_series"][-1]["payments_inr"]

        with SessionLocal() as db:
            admin_u = db.query(User).filter(User.email == "admin@vivoquest.com").first()
            assert admin_u is not None
            pat = db.query(Patient).first()
            created_pat = False
            if pat is None:
                import uuid
                pat = Patient(care_patient_id=f"test-pay-{uuid.uuid4().hex[:8]}", created_by=admin_u.id)
                db.add(pat)
                db.flush()
                created_pat = True
            cr = CareRequest(
                patient_id=pat.id,
                care_type="hourly",
                staff_type="nurse",
                start_date=datetime.now(CLINIC_TZ).date().isoformat(),
                start_time="10:00",
                duration_text="2 hours",
                status="paid",
                price_total=1250,
                price_total_paise=125000,
            )
            db.add(cr)
            db.flush()
            pay = ExtraCarePayment(
                care_request_id=cr.id,
                patient_id=pat.id,
                initiated_by=admin_u.id,
                amount_paise=125000,
                status="paid",
                expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
                created_at=datetime.now(timezone.utc),
            )
            db.add(pay)
            db.commit()

        after = client.get("/admin/analytics/overview", headers=admin_h).json()
        assert after["counts"]["paid_payments_inr"] == before_total_inr + 1250
        assert after["orders_series"][-1]["payments_inr"] == before_today_inr + 1250

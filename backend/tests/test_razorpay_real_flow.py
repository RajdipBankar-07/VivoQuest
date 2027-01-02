"""Tests for real Razorpay Checkout flow: order reuse, verify, webhook, duplicate auto-refund, and secret safety."""

from datetime import datetime, timedelta
import hashlib
import hmac
import json
from unittest.mock import MagicMock, patch
import uuid

from fastapi.testclient import TestClient

from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.models import AuditLog, CareRequest, ExtraCarePayment, PatientLocation, StaffOffer, User
from app.schedule_util import IST


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str) -> tuple[int, dict[str, str]]:
    r = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "password": "Password123!",
            "full_name": name,
            "role": role,
            **({"work_phone": "+919800000001"} if role == "nurse" else {}),
        },
    )
    h = _login(client, email, "Password123!")
    if r.status_code == 201:
        uid = r.json()["id"]
    else:
        uid = client.get("/auth/me", headers=h).json()["id"]
    return uid, h


def _setup_request(client: TestClient):
    tag = uuid.uuid4().hex[:6]
    fake_pat = {
        "id": str(uuid.uuid4()),
        "name": f"RZP Pat {tag}",
        "gender": "female",
        "year_of_birth": 1965,
        "phone_number": "+919811114444",
        "address": "Bandra West, Mumbai",
    }
    d1 = (datetime.now(IST).date() + timedelta(days=2)).isoformat()
    admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
    pat_uid, pat_h = _ensure_user(client, admin_h, f"rzp_pat_{tag}@vivoquest.com", "patient", fake_pat["name"])

    with patch("app.main.care_client.create_patient", return_value=fake_pat):
        pr = client.post(
            "/admin/patients",
            headers=admin_h,
            json={"name": fake_pat["name"], "age": 61, "sex": "female", "phone": fake_pat["phone_number"], "address": fake_pat["address"]},
        )
        assert pr.status_code == 201
        pat_id = pr.json()["id"]
    client.post(f"/admin/patients/{pat_id}/link-user", headers=admin_h, json={"user_id": pat_uid})
    db = SessionLocal()
    try:
        u = db.query(User).filter(User.id == pat_uid).first()
        if u and not u.phone:
            u.phone = fake_pat["phone_number"]
        if not db.query(PatientLocation).filter(PatientLocation.patient_id == pat_id).first():
            db.add(PatientLocation(patient_id=pat_id, home_lat=19.0596, home_lng=72.8295, label=fake_pat["address"]))
        db.commit()
    finally:
        db.close()

    client.post(
        "/admin/extra-care/rate-cards",
        headers=admin_h,
        json={
            "staff_type": "non_nursing",
            "day_hourly_rate_paise": 25000,
            "night_hourly_rate_paise": 35000,
            "night_start_hour": 20,
            "night_end_hour": 6,
            "minimum_hours": 2,
            "is_active": True,
        },
    )

    cr = client.post(
        "/patient/care-requests",
        headers=pat_h,
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": d1,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "hours",
            "note": "Need help with mobility and meals",
            "terms_accepted": True,
        },
    )
    assert cr.status_code == 201, cr.text
    return pat_h, cr.json()["id"]


def test_razorpay_order_reuse_verify_webhook_duplicate_refund_and_secret_safety():
    test_key_id = "rzp_test_unitkey123"
    test_secret = "unit_test_secret_abc"
    test_wh_secret = "unit_test_wh_xyz"

    with TestClient(app) as client:
        pat_h, cr_id = _setup_request(client)

        order_counter = {"n": 0}
        refund_calls: list[str] = []

        def _fake_post(url, auth=None, json=None, timeout=None):
            m = MagicMock()
            m.status_code = 200
            if "/v1/orders" in url:
                order_counter["n"] += 1
                m.json.return_value = {"id": f"order_rzp_{order_counter['n']}"}
            elif "/v1/payments/qr_codes" in url and "/close" not in url:
                m.json.return_value = {
                    "id": f"qr_{order_counter['n']}",
                    "image_url": f"https://rzp.io/i/qr_{order_counter['n']}",
                }
            elif "/refund" in url:
                refund_calls.append(url)
                m.json.return_value = {"id": f"rfnd_{len(refund_calls)}"}
            else:
                m.json.return_value = {"ok": True}
            return m

        with patch.object(settings, "payment_provider", "razorpay"), \
             patch.object(settings, "razorpay_key_id", test_key_id), \
             patch.object(settings, "razorpay_key_secret", test_secret), \
             patch.object(settings, "razorpay_webhook_secret", test_wh_secret), \
             patch("app.main.httpx.Client") as mock_hc_cls, \
             patch("app.main.httpx.post", side_effect=_fake_post):
            mock_hc = MagicMock()
            mock_hc.__enter__.return_value = mock_hc
            mock_hc.post.side_effect = _fake_post
            mock_hc_cls.return_value = mock_hc

            # 1. Order reuse: calling /pay twice returns the same order_id
            p1 = client.post(f"/patient/care-requests/{cr_id}/pay", headers=pat_h)
            assert p1.status_code == 200, p1.text
            d1 = p1.json()
            assert d1["provider"] == "razorpay"
            assert d1["key_id"] == test_key_id
            assert d1["order_id"] == "order_rzp_1"
            assert d1["qr_image_url"] == "https://rzp.io/i/qr_1"
            assert d1["test_mode"] is True
            assert test_secret not in json.dumps(d1)
            assert test_wh_secret not in json.dumps(d1)

            p2 = client.post(f"/patient/care-requests/{cr_id}/pay", headers=pat_h)
            assert p2.status_code == 200
            assert p2.json()["order_id"] == "order_rzp_1"
            assert order_counter["n"] == 1

            # mock-pay MUST return 403 in razorpay mode
            mp = client.post(f"/patient/care-requests/{cr_id}/mock-pay", headers=pat_h, json={"outcome": "paid"})
            assert mp.status_code == 403

            # 2. Changed amount creates a new order
            with SessionLocal() as db:
                cr_row = db.query(CareRequest).filter(CareRequest.id == cr_id).first()
                cr_row.price_total_paise = cr_row.price_total_paise + 10000
                db.commit()

            p3 = client.post(f"/patient/care-requests/{cr_id}/pay", headers=pat_h)
            assert p3.status_code == 200
            assert p3.json()["order_id"] == "order_rzp_2"
            assert order_counter["n"] == 2
            new_amt = p3.json()["amount_paise"]

            # 3. Verify signature: invalid -> 403, valid -> paid
            bad_v = client.post(
                f"/patient/care-requests/{cr_id}/payment/verify",
                headers=pat_h,
                json={
                    "razorpay_payment_id": "pay_abc123",
                    "razorpay_order_id": "order_rzp_2",
                    "razorpay_signature": "bad_sig_0000",
                },
            )
            assert bad_v.status_code == 403

            good_sig = hmac.new(
                test_secret.encode("utf-8"),
                b"order_rzp_2|pay_abc123",
                hashlib.sha256,
            ).hexdigest()
            good_v = client.post(
                f"/patient/care-requests/{cr_id}/payment/verify",
                headers=pat_h,
                json={
                    "razorpay_payment_id": "pay_abc123",
                    "razorpay_order_id": "order_rzp_2",
                    "razorpay_signature": good_sig,
                },
            )
            assert good_v.status_code == 200, good_v.text
            assert good_v.json()["status"] == "paid"

            # 4. Duplicate webhook on /api/payments/webhook/razorpay -> invalid sig 403, valid sig idempotent
            wh_body = json.dumps({
                "event": "payment.captured",
                "payload": {
                    "payment": {
                        "entity": {
                            "id": "pay_abc123",
                            "order_id": "order_rzp_2",
                            "amount": new_amt,
                            "status": "captured",
                        }
                    }
                },
            }).encode("utf-8")
            bad_wh = client.post(
                "/api/payments/webhook/razorpay",
                content=wh_body,
                headers={"X-Razorpay-Signature": "wrong", "Content-Type": "application/json"},
            )
            assert bad_wh.status_code == 403

            wh_sig = hmac.new(test_wh_secret.encode("utf-8"), wh_body, hashlib.sha256).hexdigest()
            offers_before = SessionLocal().query(StaffOffer).filter(StaffOffer.care_request_id == cr_id).count()
            dup_wh = client.post(
                "/api/payments/webhook/razorpay",
                content=wh_body,
                headers={"X-Razorpay-Signature": wh_sig, "Content-Type": "application/json"},
            )
            assert dup_wh.status_code == 200
            assert dup_wh.json().get("duplicate") is True
            offers_after = SessionLocal().query(StaffOffer).filter(StaffOffer.care_request_id == cr_id).count()
            assert offers_after == offers_before

            # 5. Second successful payment (e.g. QR paid after Checkout paid) -> auto-refunded!
            qr_wh_body = json.dumps({
                "event": "qr_code.credited",
                "payload": {
                    "qr_code": {"entity": {"id": "qr_2"}},
                    "payment": {"entity": {"id": "pay_second_qr_999", "amount": new_amt}},
                },
            }).encode("utf-8")
            qr_sig = hmac.new(test_wh_secret.encode("utf-8"), qr_wh_body, hashlib.sha256).hexdigest()
            dup2 = client.post(
                "/api/payments/webhook/razorpay",
                content=qr_wh_body,
                headers={"X-Razorpay-Signature": qr_sig, "Content-Type": "application/json"},
            )
            assert dup2.status_code == 200, dup2.text
            assert dup2.json().get("duplicate_refunded") is True
            assert any("pay_second_qr_999/refund" in u for u in refund_calls)
            with SessionLocal() as db:
                assert (
                    db.query(AuditLog)
                    .filter(
                        AuditLog.resource == f"care_request:{cr_id}",
                        AuditLog.action == "extra_care_duplicate_payment_refunded",
                    )
                    .count()
                    == 1
                )

"""Tests for WhatsApp Payment Link + Razorpay Standard Checkout Order flow."""

from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
from unittest.mock import MagicMock, patch
import uuid

from fastapi.testclient import TestClient

from app.auth import create_access_token, hash_password
from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.models import (
    CareCase,
    CareCaseDraftVisit,
    CareCasePayment,
    Role,
    User,
    VisitRateCard,
)


def _ensure_admin(db) -> int:
    role = db.query(Role).filter(Role.name == "admin").first()
    if not role:
        role = Role(name="admin", description="admin")
        db.add(role)
        db.commit()
        db.refresh(role)
    u = db.query(User).filter(User.email == "rzp_chk_admin@test.com").first()
    if u:
        return u.id
    u = User(
        email="rzp_chk_admin@test.com",
        full_name="Checkout Admin",
        password_hash=hash_password("AdminPass123!"),
        role_id=role.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u.id


def test_whatsapp_payment_link_razorpay_checkout_verify_receipt_and_migration():
    tag = uuid.uuid4().hex[:6]
    db = SessionLocal()
    try:
        admin_id = _ensure_admin(db)
        if not db.query(VisitRateCard).filter(VisitRateCard.city == "Mumbai", VisitRateCard.service_type == "nursing").first():
            db.add(
                VisitRateCard(
                    city="Mumbai",
                    service_type="nursing",
                    per_visit_rate_paise=9900,
                    effective_from=datetime(2025, 1, 1, tzinfo=timezone.utc),
                    is_active=True,
                )
            )
        case = CareCase(
            case_number=f"VQ-CC-CHK-{tag}",
            public_token=f"tok_chk_{tag}",
            full_name="Rohan Payer",
            phone="9876500444",
            email=f"rohan_{tag}@example.com",
            address="Secret Medical Street",
            city="Mumbai",
            for_whom="self",
            patient_name="Rohan Payer",
            patient_phone="9876500444",
            patient_email=f"rohan_{tag}@example.com",
            status="plan_ready",
            first_36_hours="SECRET CLINICAL NOTE",
            rate_per_visit_paise=9900,
            calculated_total_paise=9900,
            final_total_paise=9900,
        )
        db.add(case)
        db.flush()
        db.add(
            CareCaseDraftVisit(
                care_case_id=case.id,
                visit_number=1,
                visit_total=1,
                visit_date="2027-09-01",
                visit_time="10:00 AM",
                service_city="Mumbai",
                status="DRAFT",
            )
        )
        # Seed an old mock link that must NOT be reused as a Razorpay order
        old_mock_tok = f"mock_tok_{tag}"
        db.add(
            CareCasePayment(
                care_case_id=case.id,
                link_token=old_mock_tok,
                amount_paise=9900,
                currency="INR",
                status="active",
                provider="mock",
                gateway_link_id="plink_mock_old",
                gateway_short_url="",
                payer_email=case.email,
                payer_name=case.full_name,
                expires_at=datetime.now(timezone.utc) + timedelta(days=2),
                created_by=admin_id,
            )
        )
        db.commit()
        case_id = case.id
    finally:
        db.close()

    client = TestClient(app)
    adm_h = {"Authorization": f"Bearer {create_access_token(admin_id, 'admin')}"}
    test_kid = "rzp_test_chk_123"
    test_sec = "rzp_test_secret_xyz"
    test_wh_sec = "rzp_wh_secret_xyz"

    with patch.object(settings, "payment_provider", "razorpay"), \
         patch.object(settings, "razorpay_key_id", test_kid), \
         patch.object(settings, "razorpay_key_secret", test_sec), \
         patch.object(settings, "razorpay_webhook_secret", test_wh_sec), \
         patch.object(settings, "public_web_url", "https://care.example.com"):

        # 1. Old mock link cannot be used as a Razorpay order
        old_ord = client.post(f"/public/pay/{old_mock_tok}/order")
        assert old_ord.status_code == 409

        # 2. Admin generates new payment link (cancels old mock link)
        link_res = client.post(f"/admin/care-cases/{case_id}/payment-link", json={"force_new": True}, headers=adm_h)
        assert link_res.status_code == 200, link_res.text
        pay_info = link_res.json()["payment"]
        token = pay_info["link_token"]
        assert pay_info["payment_url"] == f"https://care.example.com/pay/{token}"
        assert f"https://care.example.com/pay/{token}" in pay_info["whatsapp_text"]

        # 3. Public summary has zero clinical info
        pub = client.get(f"/public/pay/{token}")
        assert pub.status_code == 200
        pub_j = pub.json()
        assert pub_j["case_number"] == f"VQ-CC-CHK-{tag}"
        assert pub_j["amount_paise"] == 9900
        assert pub_j["checkout_mode"] == "razorpay_order"
        assert "SECRET CLINICAL NOTE" not in pub.text

        # 4. Create Razorpay Order on Pay Now (mocked Razorpay Orders API)
        order_calls = {"n": 0}

        def _fake_rzp_post(url, auth=None, json=None, timeout=None):
            m = MagicMock()
            m.status_code = 200
            order_calls["n"] += 1
            m.json.return_value = {"id": f"order_chk_{order_calls['n']}", "amount": 9900, "currency": "INR", "status": "created"}
            return m

        with patch("app.payment_gateway.httpx.post", side_effect=_fake_rzp_post):
            o1 = client.post(f"/public/pay/{token}/order")
            assert o1.status_code == 200, o1.text
            o1_j = o1.json()
            assert o1_j["order_id"] == "order_chk_1"
            assert o1_j["key_id"] == test_kid
            assert test_sec not in json.dumps(o1_j)

            # Reuse same order on repeat click
            o2 = client.post(f"/public/pay/{token}/order")
            assert o2.status_code == 200
            assert o2.json()["order_id"] == "order_chk_1"
            assert order_calls["n"] == 1

        # 5. Verify signature: invalid -> 403, valid -> PAID
        bad_v = client.post(
            f"/public/pay/{token}/verify",
            json={
                "razorpay_order_id": "order_chk_1",
                "razorpay_payment_id": "pay_chk_999",
                "razorpay_signature": "bad_signature_value",
            },
        )
        assert bad_v.status_code == 403

        good_sig = hmac.new(test_sec.encode("utf-8"), b"order_chk_1|pay_chk_999", hashlib.sha256).hexdigest()
        good_v = client.post(
            f"/public/pay/{token}/verify",
            json={
                "razorpay_order_id": "order_chk_1",
                "razorpay_payment_id": "pay_chk_999",
                "razorpay_signature": good_sig,
            },
        )
        assert good_v.status_code == 200, good_v.text
        assert good_v.json()["status"] == "paid"
        assert good_v.json()["payment_id"] == "pay_chk_999"
        assert good_v.json()["order_id"] == "order_chk_1"

        # 6. Receipt PDF downloadable
        pdf_res = client.get(f"/public/pay/{token}/receipt.pdf")
        assert pdf_res.status_code == 200
        assert pdf_res.headers["content-type"] == "application/pdf"
        assert pdf_res.content.startswith(b"%PDF")

        # 7. Admin detail shows PAID, order/payment IDs, receipt PDF, and WhatsApp confirmation
        det = client.get(f"/admin/care-cases/{case_id}", headers=adm_h).json()["payment"]
        assert det["status"] == "paid"
        assert det["gateway_order_id"] == "order_chk_1"
        assert det["gateway_payment_id"] == "pay_chk_999"
        assert det["receipt_pdf_url"] == f"/public/pay/{token}/receipt.pdf"
        assert "is confirmed" in det["payment_confirmation_whatsapp_text"]
        assert det["payment_confirmation_whatsapp_url"].startswith("https://wa.me/919876500444?text=")

        # 8. Webhook order.paid for same order is idempotent
        wh_raw = json.dumps({
            "event": "order.paid",
            "payload": {"order": {"entity": {"id": "order_chk_1", "amount_paid": 9900}}},
        }).encode("utf-8")
        wh_sig = hmac.new(test_wh_sec.encode("utf-8"), wh_raw, hashlib.sha256).hexdigest()
        wh_res = client.post("/api/payments/webhook/razorpay", content=wh_raw, headers={"X-Razorpay-Signature": wh_sig})
        assert wh_res.status_code == 200
        assert wh_res.json().get("duplicate") is True

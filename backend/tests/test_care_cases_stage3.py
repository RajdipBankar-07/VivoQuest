from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json

from fastapi.testclient import TestClient

from app.auth import create_access_token, hash_password
from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.models import (
    AuditLog,
    CareCase,
    CareCaseDraftVisit,
    CareCasePayment,
    RefundPolicyTier,
    Role,
    User,
)


def _ensure_role(db, name: str) -> Role:
    r = db.query(Role).filter(Role.name == name).first()
    if not r:
        r = Role(name=name, description=name)
        db.add(r)
        db.commit()
        db.refresh(r)
    return r


def _ensure_user(db, email: str, role_name: str, full_name: str) -> int:
    u = db.query(User).filter(User.email == email).first()
    if u:
        return u.id
    role = _ensure_role(db, role_name)
    u = User(
        email=email,
        full_name=full_name,
        password_hash=hash_password("TestPass123!"),
        role_id=role.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u.id


def _sign_webhook(payload: dict) -> tuple[bytes, dict]:
    secret = (settings.razorpay_webhook_secret or "").strip() or "dev-webhook-secret"
    raw = json.dumps(payload).encode("utf-8")
    sig = hmac.new(secret.encode("utf-8"), raw, hashlib.sha256).hexdigest()
    return raw, {"X-Razorpay-Signature": sig, "Content-Type": "application/json"}


def test_stage3_payment_link_webhook_replay_expiry_and_refund():
    db = SessionLocal()
    try:
        admin = _ensure_user(db, "s3_admin@test.com", "admin", "S3 Admin")
        coord = _ensure_user(db, "s3_coord@test.com", "care_coordinator", "S3 Coord")
        nurse = _ensure_user(db, "s3_nurse@test.com", "nurse", "Priya Sharma")

        if db.query(RefundPolicyTier).count() == 0:
            db.add(
                RefundPolicyTier(
                    min_hours_before_start=24,
                    refund_percent=100,
                    deduction_paise=0,
                    label="At least 24 hours before start: 100% refund",
                )
            )

        case = CareCase(
            case_number="VQ-CC-9930",
            public_token="tok_s3_9930",
            full_name="Asha Tendulkar",
            phone="9876500030",
            email="asha9930@example.com",
            address="Secret Home Address",
            city="Mumbai",
            for_whom="self",
            status="plan_ready",
            doctor_hospital="Dr. Secret · Secret Hospital",
            first_36_hours="Secret 36h medical notes",
            daily_routine="Secret daily routine",
            nutrition="Secret nutrition",
            rate_per_visit_paise=80000,
            calculated_total_paise=240000,
            final_total_paise=240000,
        )
        db.add(case)
        db.flush()

        for i, d_str in enumerate(["2027-03-10", "2027-03-11", "2027-03-12"], start=1):
            db.add(
                CareCaseDraftVisit(
                    care_case_id=case.id,
                    visit_number=i,
                    visit_total=3,
                    visit_date=d_str,
                    visit_time="10:00 AM",
                    nurse_id=nurse,
                    service_city="Mumbai",
                    status="DRAFT",
                )
            )
        db.commit()
        db.refresh(case)
        case_id = case.id
    finally:
        db.close()

    client = TestClient(app)
    admin_hdr = {"Authorization": f"Bearer {create_access_token(admin, 'admin')}"}
    coord_hdr = {"Authorization": f"Bearer {create_access_token(coord, 'care_coordinator')}"}

    # 1. RBAC: care_coordinator cannot refund or mark-paid or release (only admin)
    assert client.post(f"/admin/care-cases/{case_id}/refund", json={"reason": "test"}, headers=coord_hdr).status_code == 403
    assert client.post(f"/admin/care-cases/{case_id}/mark-paid", json={"reason": "test reason"}, headers=coord_hdr).status_code == 403

    # 2. Send payment link (3-day expiry, no medical details)
    link_res = client.post(
        f"/admin/care-cases/{case_id}/payment-link",
        json={"base_url": "https://vivoquest.test"},
        headers=admin_hdr,
    )
    assert link_res.status_code == 200, link_res.text
    pay_info = link_res.json()["payment"]
    token = pay_info["link_token"]
    assert pay_info["days_left"] == 3
    assert "Secret" not in pay_info["whatsapp_text"]

    # 3. Public payment page hides all medical details & PII
    pub_res = client.get(f"/public/pay/{token}")
    assert pub_res.status_code == 200
    pub = pub_res.json()
    assert pub["patient_display"] == "Asha T."
    assert pub["visit_count"] == 3
    assert pub["nurse_name"] == "Priya S."
    assert pub["amount_paise"] == 240000
    pub_str = json.dumps(pub)
    assert "Secret" not in pub_str
    assert "9876500030" not in pub_str
    assert "asha9930@example.com" not in pub_str

    # 4. Invalid webhook signature rejected
    bad_raw = json.dumps({"event": "payment_link.paid", "payload": {"payment_link": {"entity": {"reference_id": "VQ-CC-9930"}}}}).encode()
    assert client.post("/payments/webhook", content=bad_raw, headers={"X-Razorpay-Signature": "bad"}).status_code == 403

    # 5. Amount mismatch rejected
    mismatch_raw, mismatch_hdr = _sign_webhook(
        {
            "event": "payment_link.paid",
            "payload": {
                "payment_link": {"entity": {"reference_id": "VQ-CC-9930", "amount_paid": 1000}},
                "payment": {"entity": {"id": "pay_1", "amount": 1000}},
            },
        }
    )
    assert client.post("/payments/webhook", content=mismatch_raw, headers=mismatch_hdr).status_code == 400

    # 6. Valid webhook transitions case -> paid
    ok_raw, ok_hdr = _sign_webhook(
        {
            "event": "payment_link.paid",
            "payload": {
                "payment_link": {"entity": {"reference_id": "VQ-CC-9930", "amount_paid": 240000}},
                "payment": {"entity": {"id": "pay_valid_1", "amount": 240000}},
            },
        }
    )
    wh1 = client.post("/payments/webhook", content=ok_raw, headers=ok_hdr)
    assert wh1.status_code == 200
    assert wh1.json()["status"] == "paid"

    # 7. Replay same webhook -> idempotent
    wh2 = client.post("/payments/webhook", content=ok_raw, headers=ok_hdr)
    assert wh2.status_code == 200
    assert wh2.json().get("duplicate") is True

    # 8. Duplicate different payment_id -> duplicate_refunded
    dup_raw, dup_hdr = _sign_webhook(
        {
            "event": "payment_link.paid",
            "payload": {
                "payment_link": {"entity": {"reference_id": "VQ-CC-9930", "amount_paid": 240000}},
                "payment": {"entity": {"id": "pay_valid_2", "amount": 240000}},
            },
        }
    )
    wh3 = client.post("/payments/webhook", content=dup_raw, headers=dup_hdr)
    assert wh3.status_code == 200
    assert wh3.json().get("duplicate_refunded") is True

    # 10. Refund follows policy & updates status
    ref_res = client.post(
        f"/admin/care-cases/{case_id}/refund",
        json={"reason": "Family cancelled before start"},
        headers=admin_hdr,
    )
    assert ref_res.status_code == 200
    assert ref_res.json()["status"] == "refunded"
    assert ref_res.json()["payment"]["refund_amount_paise"] == 240000

    # 11. Expiry check: expired link blocks checkout
    db = SessionLocal()
    try:
        exp_case = CareCase(
            case_number="VQ-CC-9931",
            public_token="tok_s3_9931",
            full_name="Ravi K",
            phone="9876500031",
            email="ravi9931@example.com",
            address="10 Road",
            city="Thane",
            for_whom="self",
            status="link_sent",
            final_total_paise=100000,
        )
        db.add(exp_case)
        db.flush()
        db.add(
            CareCasePayment(
                care_case_id=exp_case.id,
                link_token="expired_tok_9931",
                amount_paise=100000,
                status="active",
                expires_at=datetime.now(timezone.utc) - timedelta(hours=1),
            )
        )
        db.commit()
    finally:
        db.close()

    assert client.get("/public/pay/expired_tok_9931").json()["status"] == "expired"

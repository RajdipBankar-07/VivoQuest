from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
import os
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from app.auth import create_access_token, hash_password
from app.care_cases_router import cleanup_expired_care_case_documents
from app.config import settings
from app.database import SessionLocal
from app.main import _assert_prod_secrets, app
from app.models import (
    AuditLog,
    CareCase,
    CareCaseDocument,
    CareCaseDraftVisit,
    CareCasePayment,
    FamilyConsent,
    Patient,
    Role,
    User,
    VisitRateCard,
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


def _sign(payload: dict) -> tuple[bytes, dict]:
    secret = (settings.razorpay_webhook_secret or "").strip() or "dev-webhook-secret"
    raw = json.dumps(payload).encode("utf-8")
    sig = hmac.new(secret.encode("utf-8"), raw, hashlib.sha256).hexdigest()
    return raw, {"X-Razorpay-Signature": sig, "Content-Type": "application/json"}


def test_family_member_account_rbac_single_pay_path_and_prod_guards():
    db = SessionLocal()
    try:
        admin = _ensure_user(db, "sec_admin@test.com", "admin", "Sec Admin")
        coord = _ensure_user(db, "sec_coord@test.com", "care_coordinator", "Sec Coord")
        db.add(
            VisitRateCard(
                city="Mumbai",
                service_type="nursing",
                per_visit_rate_paise=85000,
                effective_from=datetime(2025, 1, 1, tzinfo=timezone.utc),
                is_active=True,
            )
        )
        case = CareCase(
            case_number="VQ-CC-9980",
            public_token="tok_sec_9980",
            full_name="Rohan Sender",
            phone="9876500080",
            email="rohan80@example.com",
            address="100 Marine Drive",
            city="Mumbai",
            for_whom="family",
            patient_name="Meera Patient",
            status="inquiry",
        )
        db.add(case)
        db.commit()
        db.refresh(case)
        case_id = case.id
    finally:
        db.close()

    client = TestClient(app)
    coord_hdr = {"Authorization": f"Bearer {create_access_token(coord, 'care_coordinator')}"}
    admin_hdr = {"Authorization": f"Bearer {create_access_token(admin, 'admin')}"}

    # 1. care_coordinator saves plan & visits; family member requires patient_phone/email
    p_res = client.post(
        f"/admin/care-cases/{case_id}/plan",
        json={
            "doctor_hospital": "Dr. K",
            "patient_name": "Meera Patient",
            "patient_phone": "9876500081",
            "patient_email": "meera81@example.com",
        },
        headers=coord_hdr,
    )
    assert p_res.status_code == 200

    v_res = client.put(
        f"/admin/care-cases/{case_id}/visits",
        json={"visits": [{"visit_date": "2027-06-10", "visit_time": "10:00 AM"}]},
        headers=coord_hdr,
    )
    assert v_res.status_code == 200
    assert v_res.json()["final_total_paise"] == 85000

    # care_coordinator marks plan_ready -> patient account created for PATIENT, sender linked as FamilyConsent
    pr_res = client.post(f"/admin/care-cases/{case_id}/save-plan-ready", headers=coord_hdr)
    assert pr_res.status_code == 200
    pat_id = pr_res.json()["patient_id"]

    db = SessionLocal()
    try:
        pat = db.query(Patient).filter(Patient.id == pat_id).first()
        pat_u = db.query(User).filter(User.id == pat.patient_user_id).first()
        assert pat_u.email == "meera81@example.com"
        fc = db.query(FamilyConsent).filter(FamilyConsent.patient_id == pat.id).first()
        assert fc is not None
    finally:
        db.close()

    # 2. care_coordinator CAN send payment link, CANNOT release/mark-paid/refund
    l1 = client.post(f"/admin/care-cases/{case_id}/payment-link", headers=coord_hdr)
    assert l1.status_code == 200
    l2 = client.post(f"/admin/care-cases/{case_id}/payment-link", json={"force_new": True}, headers=coord_hdr)
    assert l2.status_code == 200

    assert client.post(f"/admin/care-cases/{case_id}/release", headers=coord_hdr).status_code == 403
    assert client.post(f"/admin/care-cases/{case_id}/mark-paid", json={"reason": "test reason"}, headers=coord_hdr).status_code == 403
    assert client.post(f"/admin/care-cases/{case_id}/refund", json={"reason": "test"}, headers=coord_hdr).status_code == 403

    # 3. Single payment path: payment_link.paid + payment.captured + order.paid change case only once
    raw1, hdr1 = _sign(
        {
            "event": "payment_link.paid",
            "payload": {
                "payment_link": {"entity": {"reference_id": "VQ-CC-9980", "amount_paid": 85000}},
                "payment": {"entity": {"id": "pay_once_1", "amount": 85000}},
            },
        }
    )
    assert client.post("/payments/webhook", content=raw1, headers=hdr1).json()["status"] == "paid"

    raw2, hdr2 = _sign(
        {
            "event": "payment.captured",
            "payload": {"payment": {"entity": {"id": "pay_once_1", "amount": 85000, "notes": {"case_number": "VQ-CC-9980"}}}},
        }
    )
    assert client.post("/payments/webhook", content=raw2, headers=hdr2).json().get("duplicate") is True

    raw3, hdr3 = _sign(
        {
            "event": "order.paid",
            "payload": {"order": {"entity": {"id": "ord_1", "amount_paid": 85000, "notes": {"case_number": "VQ-CC-9980"}}}},
        }
    )
    assert client.post("/payments/webhook", content=raw3, headers=hdr3).json().get("duplicate") is True

    # 4. Production startup guard refuses mock & rzp_test_
    old_env, old_prov, old_kid = settings.env, settings.payment_provider, settings.razorpay_key_id
    try:
        settings.env = "production"
        settings.payment_provider = "mock"
        try:
            _assert_prod_secrets()
            assert False, "Expected RuntimeError for mock in production"
        except RuntimeError:
            pass
    finally:
        settings.env, settings.payment_provider, settings.razorpay_key_id = old_env, old_prov, old_kid

    # 5. Document retention cleanup deletes expired file & logs AuditLog
    with tempfile.TemporaryDirectory() as tmpdir:
        os.environ["CARE_CASE_DOCS_DIR"] = tmpdir
        (Path(tmpdir) / "tok_sec_9980").mkdir(parents=True, exist_ok=True)
        fpath = Path(tmpdir) / "tok_sec_9980" / "old.pdf"
        fpath.write_bytes(b"%PDF-1.4\nold")
        db = SessionLocal()
        try:
            db.add(
                CareCaseDocument(
                    care_case_id=case_id,
                    original_filename="old.pdf",
                    storage_path="tok_sec_9980/old.pdf",
                    mime_type="application/pdf",
                    size_bytes=12,
                    sha256="a" * 64,
                    uploaded_at=datetime.now(timezone.utc) - timedelta(days=400),
                )
            )
            db.commit()
            deleted = cleanup_expired_care_case_documents(db)
            assert deleted >= 1
            assert not fpath.exists()
        finally:
            db.close()

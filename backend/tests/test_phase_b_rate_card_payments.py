from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

from app.main import app, _seed_phase_a_defaults
from app.config import settings
from app.database import SessionLocal
from app.models import (
    AuditLog,
    ExtraCarePayment,
    ExtraCareRateCard,
    FamilyConsent,
    Patient,
    Role,
    User,
)
from app.auth import hash_password


def _ensure_user(db, email: str, role_name: str, full_name: str) -> int:
    role = db.query(Role).filter(Role.name == role_name).first()
    if not role:
        role = Role(name=role_name)
        db.add(role)
        db.flush()
    u = db.query(User).filter(User.email == email).first()
    if not u:
        u = User(
            email=email,
            password_hash=hash_password("Pass@1234"),
            full_name=full_name,
            role_id=role.id,
        )
        db.add(u)
        db.flush()
    db.commit()
    return u.id


def _ensure_patient(db, admin_id: int, pat_uid: int, nurse_id: int) -> int:
    pat = db.query(Patient).filter(Patient.patient_user_id == pat_uid).first()
    if not pat:
        pat = Patient(
            care_patient_id=f"care-phaseb-{pat_uid}",
            created_by=admin_id,
            patient_user_id=pat_uid,
            assigned_nurse_id=nurse_id,
        )
        db.add(pat)
        db.commit()
        db.refresh(pat)
    return pat.id


def _login(client: TestClient, email: str) -> str:
    res = client.post("/auth/login", json={"email": email, "password": "Pass@1234"})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def _setup_base_users():
    db = SessionLocal()
    try:
        _seed_phase_a_defaults(db)
        admin_id = _ensure_user(db, "pb_admin@vivoquest.com", "admin", "Admin PB")
        pat1_uid = _ensure_user(db, "pb_pat1@vivoquest.com", "patient", "Patient One PB")
        pat2_uid = _ensure_user(db, "pb_pat2@vivoquest.com", "patient", "Patient Two PB")
        fam_no_uid = _ensure_user(db, "pb_fam_no@vivoquest.com", "family", "Fam No PB")
        fam_yes_uid = _ensure_user(db, "pb_fam_yes@vivoquest.com", "family", "Fam Yes PB")
        nurse_id = _ensure_user(db, "pb_nurse@vivoquest.com", "nurse", "Nurse PB")
        pat1_id = _ensure_patient(db, admin_id, pat1_uid, nurse_id)
        _ensure_patient(db, admin_id, pat2_uid, nurse_id)

        for fuid, allow in [(fam_no_uid, False), (fam_yes_uid, True)]:
            fc = (
                db.query(FamilyConsent)
                .filter(FamilyConsent.patient_id == pat1_id, FamilyConsent.family_user_id == fuid)
                .first()
            )
            if not fc:
                db.add(
                    FamilyConsent(
                        patient_id=pat1_id,
                        family_user_id=fuid,
                        granted_by_user_id=pat1_uid,
                        is_active=True,
                        can_view_charges=allow,
                    )
                )
            else:
                fc.is_active = True
                fc.can_view_charges = allow
        db.commit()
    finally:
        db.close()


def _seed_rate_card(client: TestClient, admin_tok: str, *, day_paise=30000, night_paise=45000, min_h=2, flat_24h=600000):
    res = client.post(
        "/admin/extra-care/rate-cards",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "staff_type": "non_nursing",
            "day_hourly_rate_paise": day_paise,
            "night_hourly_rate_paise": night_paise,
            "night_start_hour": 22,
            "night_end_hour": 6,
            "minimum_hours": min_h,
            "flat_24h_rate_paise": flat_24h,
        },
    )
    assert res.status_code == 201, res.text
    return res.json()


def test_unconfigured_staff_type_returns_not_available():
    _setup_base_users()
    db = SessionLocal()
    try:
        db.query(ExtraCareRateCard).delete()
        db.commit()
    finally:
        db.close()

    client = TestClient(app)
    pat_tok = _login(client, "pb_pat1@vivoquest.com")
    av = client.get("/extra-care/availability", headers={"Authorization": f"Bearer {pat_tok}"})
    assert av.status_code == 200
    assert av.json()["non_nursing_available"] is False
    assert av.json()["nursing_available"] is False

    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat()
    q = client.post(
        "/extra-care/quote",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": future_date,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "hours",
        },
    )
    assert q.status_code == 400
    assert q.json()["detail"] == "Not available right now"


def test_quote_day_night_split_and_minimum_hours():
    _setup_base_users()
    client = TestClient(app)
    admin_tok = _login(client, "pb_admin@vivoquest.com")
    pat_tok = _login(client, "pb_pat1@vivoquest.com")
    _seed_rate_card(client, admin_tok, day_paise=30000, night_paise=45000, min_h=3)

    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat()
    # Request 1 hour at 9:00 PM -> minimum_hours=3 applies: 1 day hr (21..22) + 2 night hrs (22..24) = 120000 paise
    q = client.post(
        "/extra-care/quote",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": future_date,
            "start_time": "09:00 PM",
            "duration_value": 1,
            "duration_unit": "hours",
        },
    )
    assert q.status_code == 200, q.text
    d = q.json()
    assert d["minimum_hours_applied"] == 3
    assert d["day_hours"] == 1
    assert d["night_hours"] == 2
    assert d["total_hours"] == 3
    assert d["total_paise"] == 120000


def test_quote_24h_flat_rate():
    _setup_base_users()
    client = TestClient(app)
    admin_tok = _login(client, "pb_admin@vivoquest.com")
    pat_tok = _login(client, "pb_pat1@vivoquest.com")
    _seed_rate_card(client, admin_tok, flat_24h=550000)

    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat()
    q = client.post(
        "/extra-care/quote",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FULL_DAY",
            "start_date": future_date,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "24h",
        },
    )
    assert q.status_code == 200, q.text
    assert q.json()["total_paise"] == 1100000


def test_quote_enforces_24h_advance_notice():
    _setup_base_users()
    client = TestClient(app)
    admin_tok = _login(client, "pb_admin@vivoquest.com")
    pat_tok = _login(client, "pb_pat1@vivoquest.com")
    _seed_rate_card(client, admin_tok)

    today_date = datetime.now(timezone.utc).date().isoformat()
    q = client.post(
        "/extra-care/quote",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": today_date,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "hours",
        },
    )
    assert q.status_code == 422


def test_price_snapshot_unchanged_after_rate_card_update():
    _setup_base_users()
    client = TestClient(app)
    admin_tok = _login(client, "pb_admin@vivoquest.com")
    pat_tok = _login(client, "pb_pat1@vivoquest.com")
    _seed_rate_card(client, admin_tok, day_paise=30000, night_paise=45000, min_h=2)

    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat()
    cr = client.post(
        "/patient/care-requests",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": future_date,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "hours",
            "note": "Need help with meals and mobility",
            "terms_accepted": True,
        },
    )
    assert cr.status_code == 201, cr.text
    req_id = cr.json()["id"]
    assert cr.json()["price_total_paise"] == 60000

    # Admin doubles the rate card; existing request snapshot must NOT change
    _seed_rate_card(client, admin_tok, day_paise=60000, night_paise=90000, min_h=2)
    reqs = client.get("/patient/care-requests", headers={"Authorization": f"Bearer {pat_tok}"}).json()
    saved = next(r for r in reqs if r["id"] == req_id)
    assert saved["price_total_paise"] == 60000

    pay_res = client.post(f"/patient/care-requests/{req_id}/pay", headers={"Authorization": f"Bearer {pat_tok}"})
    assert pay_res.status_code == 200
    assert pay_res.json()["amount_paise"] == 60000


def test_webhook_valid_signature_duplicate_and_wrong_amount():
    _setup_base_users()
    client = TestClient(app)
    admin_tok = _login(client, "pb_admin@vivoquest.com")
    pat_tok = _login(client, "pb_pat1@vivoquest.com")
    _seed_rate_card(client, admin_tok, day_paise=30000, night_paise=45000, min_h=2)

    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat()
    cr = client.post(
        "/patient/care-requests",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": future_date,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "hours",
            "note": "Need help with bathing and meals",
            "terms_accepted": True,
        },
    ).json()
    req_id = cr["id"]
    order_id = client.post(f"/patient/care-requests/{req_id}/pay", headers={"Authorization": f"Bearer {pat_tok}"}).json()["gateway_order_id"]

    wh_secret = (settings.razorpay_webhook_secret or "dev-webhook-secret").encode("utf-8")

    # Wrong amount rejected (400)
    bad_amt = json.dumps({"gateway_order_id": order_id, "gateway_payment_id": "pay_1", "amount_paise": 100, "status": "paid"}).encode("utf-8")
    sig_bad_amt = hmac.new(wh_secret, bad_amt, hashlib.sha256).hexdigest()
    res_bad_amt = client.post("/payments/webhook", content=bad_amt, headers={"X-Razorpay-Signature": sig_bad_amt})
    assert res_bad_amt.status_code == 400

    # Valid signature + exact amount succeeds
    good_body = json.dumps({"gateway_order_id": order_id, "gateway_payment_id": "pay_2", "amount_paise": 60000, "status": "paid"}).encode("utf-8")
    sig_good = hmac.new(wh_secret, good_body, hashlib.sha256).hexdigest()
    res1 = client.post("/payments/webhook", content=good_body, headers={"X-Razorpay-Signature": sig_good})
    assert res1.status_code == 200
    assert res1.json()["status"] == "paid"

    # Duplicate event is a safe no-op
    res2 = client.post("/payments/webhook", content=good_body, headers={"X-Razorpay-Signature": sig_good})
    assert res2.status_code == 200
    assert res2.json()["duplicate"] is True

    # Receipt PDF works after paid
    pdf = client.get(f"/patient/care-requests/{req_id}/receipt.pdf", headers={"Authorization": f"Bearer {pat_tok}"})
    assert pdf.status_code == 200
    assert pdf.content.startswith(b"%PDF")


def test_webhook_invalid_signature_rejected():
    _setup_base_users()
    client = TestClient(app)
    body = json.dumps({"gateway_order_id": "order_x", "amount_paise": 60000, "status": "paid"}).encode("utf-8")
    res = client.post("/payments/webhook", content=body, headers={"X-Razorpay-Signature": "invalid_sig"})
    assert res.status_code == 403


def test_webhook_late_payment_after_expiry_flags_admin_review():
    _setup_base_users()
    client = TestClient(app)
    admin_tok = _login(client, "pb_admin@vivoquest.com")
    pat_tok = _login(client, "pb_pat1@vivoquest.com")
    _seed_rate_card(client, admin_tok, day_paise=30000, night_paise=45000, min_h=2)

    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat()
    cr = client.post(
        "/patient/care-requests",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": future_date,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "hours",
            "note": "Need help with bathing and meals",
            "terms_accepted": True,
        },
    ).json()
    req_id = cr["id"]
    pay_obj = client.post(f"/patient/care-requests/{req_id}/pay", headers={"Authorization": f"Bearer {pat_tok}"}).json()
    order_id = pay_obj["gateway_order_id"]

    # Force payment expiry in DB
    db = SessionLocal()
    try:
        p = db.query(ExtraCarePayment).filter(ExtraCarePayment.gateway_order_id == order_id).first()
        p.status = "expired"
        p.expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        db.commit()
    finally:
        db.close()

    # Late webhook arrives
    wh_secret = (settings.razorpay_webhook_secret or "dev-webhook-secret").encode("utf-8")
    late_body = json.dumps({"gateway_order_id": order_id, "gateway_payment_id": "pay_late_1", "amount_paise": 60000, "status": "paid"}).encode("utf-8")
    sig = hmac.new(wh_secret, late_body, hashlib.sha256).hexdigest()
    res = client.post("/payments/webhook", content=late_body, headers={"X-Razorpay-Signature": sig})
    assert res.status_code == 200
    assert res.json()["status"] == "late_paid_review"

    db = SessionLocal()
    try:
        aud = db.query(AuditLog).filter(AuditLog.action == "extra_care_late_payment_review", AuditLog.resource == f"care_request:{req_id}").first()
        assert aud is not None
    finally:
        db.close()


def test_family_without_charges_consent_cannot_pay():
    _setup_base_users()
    client = TestClient(app)
    admin_tok = _login(client, "pb_admin@vivoquest.com")
    pat_tok = _login(client, "pb_pat1@vivoquest.com")
    fam_no_tok = _login(client, "pb_fam_no@vivoquest.com")
    fam_yes_tok = _login(client, "pb_fam_yes@vivoquest.com")
    _seed_rate_card(client, admin_tok)

    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat()
    req_id = client.post(
        "/patient/care-requests",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": future_date,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "hours",
            "note": "Need help with bathing and meals",
            "terms_accepted": True,
        },
    ).json()["id"]

    assert client.post(f"/patient/care-requests/{req_id}/pay", headers={"Authorization": f"Bearer {fam_no_tok}"}).status_code == 403
    assert client.post(f"/patient/care-requests/{req_id}/pay", headers={"Authorization": f"Bearer {fam_yes_tok}"}).status_code == 200


def test_patient_cannot_pay_another_patients_request():
    _setup_base_users()
    client = TestClient(app)
    admin_tok = _login(client, "pb_admin@vivoquest.com")
    pat1_tok = _login(client, "pb_pat1@vivoquest.com")
    pat2_tok = _login(client, "pb_pat2@vivoquest.com")
    _seed_rate_card(client, admin_tok)

    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat()
    req_id = client.post(
        "/patient/care-requests",
        headers={"Authorization": f"Bearer {pat1_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": future_date,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "hours",
            "note": "Need help with bathing and meals",
            "terms_accepted": True,
        },
    ).json()["id"]

    assert client.post(f"/patient/care-requests/{req_id}/pay", headers={"Authorization": f"Bearer {pat2_tok}"}).status_code == 403
    assert client.get(f"/patient/care-requests/{req_id}/payment-status", headers={"Authorization": f"Bearer {pat2_tok}"}).status_code == 403


def test_mock_pay_disabled_when_test_mode_false_or_production():
    _setup_base_users()
    client = TestClient(app)
    admin_tok = _login(client, "pb_admin@vivoquest.com")
    pat_tok = _login(client, "pb_pat1@vivoquest.com")
    _seed_rate_card(client, admin_tok)

    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat()
    req_id = client.post(
        "/patient/care-requests",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": future_date,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "hours",
            "note": "Need help with bathing and meals",
            "terms_accepted": True,
        },
    ).json()["id"]
    client.post(f"/patient/care-requests/{req_id}/pay", headers={"Authorization": f"Bearer {pat_tok}"})

    orig_tm = settings.payment_test_mode
    orig_env = settings.env
    try:
        settings.payment_test_mode = False
        r1 = client.post(f"/patient/care-requests/{req_id}/mock-pay", headers={"Authorization": f"Bearer {pat_tok}"}, json={"outcome": "paid"})
        assert r1.status_code == 403
        st1 = client.get(f"/patient/care-requests/{req_id}/payment-status", headers={"Authorization": f"Bearer {pat_tok}"}).json()
        assert st1["test_mode"] is False

        settings.payment_test_mode = True
        settings.env = "production"
        r2 = client.post(f"/patient/care-requests/{req_id}/mock-pay", headers={"Authorization": f"Bearer {pat_tok}"}, json={"outcome": "paid"})
        assert r2.status_code == 403
        st2 = client.get(f"/patient/care-requests/{req_id}/payment-status", headers={"Authorization": f"Bearer {pat_tok}"}).json()
        assert st2["test_mode"] is False
    finally:
        settings.payment_test_mode = orig_tm
        settings.env = orig_env


def test_razorpay_order_creation_and_failure_handling():
    _setup_base_users()
    client = TestClient(app)
    admin_tok = _login(client, "pb_admin@vivoquest.com")
    pat_tok = _login(client, "pb_pat1@vivoquest.com")
    _seed_rate_card(client, admin_tok)

    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat()
    req_id = client.post(
        "/patient/care-requests",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": future_date,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "hours",
            "note": "Need help with bathing and meals",
            "terms_accepted": True,
        },
    ).json()["id"]

    orig_prov = settings.payment_provider
    orig_kid = settings.razorpay_key_id
    orig_ksec = settings.razorpay_key_secret
    try:
        settings.payment_provider = "razorpay"
        settings.razorpay_key_id = "rzp_test_123"
        settings.razorpay_key_secret = "rzp_secret_123"

        # 1. Razorpay API error must fail loudly (502), NOT fake an order
        mock_err = MagicMock()
        mock_err.status_code = 500
        with patch("app.main.httpx.Client") as mock_cli:
            mock_cli.return_value.__enter__.return_value.post.return_value = mock_err
            fail_res = client.post(f"/patient/care-requests/{req_id}/pay", headers={"Authorization": f"Bearer {pat_tok}"})
            assert fail_res.status_code == 502

        # 2. Razorpay API success returns real Razorpay order_id
        mock_ok = MagicMock()
        mock_ok.status_code = 200
        mock_ok.json.return_value = {"id": "order_RzpReal123"}
        mock_qr = MagicMock()
        mock_qr.status_code = 200
        mock_qr.json.return_value = {"id": "qr_RzpReal456", "image_url": "https://rzp.io/i/qr456"}
        with patch("app.main.httpx.Client") as mock_cli:
            mock_cli.return_value.__enter__.return_value.post.side_effect = [mock_ok, mock_qr]
            ok_res = client.post(f"/patient/care-requests/{req_id}/pay", headers={"Authorization": f"Bearer {pat_tok}"})
            assert ok_res.status_code == 200
            assert ok_res.json()["gateway_order_id"] == "order_RzpReal123"
            assert ok_res.json()["upi_qr_payload"] == "https://rzp.io/i/qr456"
    finally:
        settings.payment_provider = orig_prov
        settings.razorpay_key_id = orig_kid
        settings.razorpay_key_secret = orig_ksec

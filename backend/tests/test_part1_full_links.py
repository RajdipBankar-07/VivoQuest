"""Unit and integration tests for Part 1: full public links, prod guard, plural/Marathi wording, wa.me encoding, and recipients."""

from datetime import datetime, timezone
from urllib.parse import unquote
import uuid

from fastapi.testclient import TestClient

from app.auth import create_access_token, hash_password
from app.config import settings
from app.database import SessionLocal
from app.main import _assert_prod_secrets, app
from app.models import CareCase, CareCaseDraftVisit, Role, User, VisitRateCard
from app.whatsapp_templates import (
    build_public_web_url,
    build_wa_me_url,
    format_visit_count,
    is_local_public_web_url,
    payment_link_message,
)


def _ensure_admin(db) -> int:
    role = db.query(Role).filter(Role.name == "admin").first()
    if not role:
        role = Role(name="admin", description="admin")
        db.add(role)
        db.commit()
        db.refresh(role)
    u = db.query(User).filter(User.email == "p1_admin@test.com").first()
    if u:
        return u.id
    u = User(
        email="p1_admin@test.com",
        full_name="P1 Admin",
        password_hash=hash_password("AdminPass123!"),
        role_id=role.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u.id


def test_full_url_builder_and_local_detection():
    orig = settings.public_web_url
    try:
        settings.public_web_url = "https://care.example.com/"
        assert build_public_web_url("/pay/tok123") == "https://care.example.com/pay/tok123"
        assert build_public_web_url("pay/tok123") == "https://care.example.com/pay/tok123"
        assert build_public_web_url("https://other.example.com/x") == "https://other.example.com/x"
        assert is_local_public_web_url() is False

        settings.public_web_url = "http://localhost:3000"
        assert is_local_public_web_url() is True
        settings.public_web_url = ""
        assert is_local_public_web_url() is True
    finally:
        settings.public_web_url = orig


def test_prod_guard_public_web_url_and_missing_razorpay_keys():
    orig = (
        settings.env,
        settings.public_web_url,
        settings.payment_provider,
        settings.jwt_secret,
        settings.payout_encryption_key,
        settings.id_doc_signing_key,
        settings.razorpay_key_id,
        settings.razorpay_key_secret,
        settings.razorpay_webhook_secret,
    )
    try:
        settings.jwt_secret = "prod-jwt-secret-0123456789abcdef0123456789"
        settings.payout_encryption_key = "prod-payout-key-0123456789abcdef012345"
        settings.id_doc_signing_key = "prod-doc-key-0123456789abcdef0123456789"
        settings.payment_provider = "razorpay"
        settings.razorpay_key_id = "rzp_live_test123"
        settings.razorpay_key_secret = "live_secret_xyz"
        settings.razorpay_webhook_secret = "wh_secret_xyz"

        for non_dev in ("staging", "production"):
            settings.env = non_dev
            for bad_url in ("", "http://care.example.com", "https://localhost:3000"):
                settings.public_web_url = bad_url
                try:
                    _assert_prod_secrets()
                    assert False, f"Expected RuntimeError for env={non_dev}, public_web_url={bad_url!r}"
                except RuntimeError:
                    pass

            settings.public_web_url = "https://care.example.com"
            _assert_prod_secrets()

        # Missing Razorpay keys fail loudly at startup AND in get_payment_gateway()
        settings.razorpay_key_id = ""
        try:
            _assert_prod_secrets()
            assert False, "Expected RuntimeError for missing RAZORPAY_KEY_ID"
        except RuntimeError as exc:
            assert "RAZORPAY_KEY_ID" in str(exc)

        from fastapi import HTTPException
        from app.payment_gateway import get_payment_gateway
        try:
            get_payment_gateway()
            assert False, "Expected HTTPException 503 when Razorpay keys missing"
        except HTTPException as exc:
            assert exc.status_code == 503
            assert "Razorpay is not configured" in exc.detail
    finally:
        (
            settings.env,
            settings.public_web_url,
            settings.payment_provider,
            settings.jwt_secret,
            settings.payout_encryption_key,
            settings.id_doc_signing_key,
            settings.razorpay_key_id,
            settings.razorpay_key_secret,
            settings.razorpay_webhook_secret,
        ) = orig


def test_plural_wording_english_and_marathi_and_wa_me_encoding():
    orig = settings.public_web_url
    try:
        settings.public_web_url = "https://care.example.com"
        assert format_visit_count(1, "en") == "1 visit"
        assert format_visit_count(2, "en") == "2 visits"
        assert format_visit_count(1, "mr") == "1 भेट"
        assert format_visit_count(2, "mr") == "2 भेटी"

        msg_en = payment_link_message(
            first_name="Rohan Verma",
            patient_first_name="Asha Verma",
            visit_count=1,
            amount_rupees="900",
            payment_url="/pay/abc123",
            lang="en",
        )
        assert "Hello Rohan," in msg_en
        assert "Plan for Asha (1 visit)" in msg_en
        assert "https://care.example.com/pay/abc123" in msg_en

        msg_mr = payment_link_message(
            first_name="रोहन वर्मा",
            patient_first_name="आशा वर्मा",
            visit_count=2,
            amount_rupees="1,800",
            payment_url="/pay/abc123",
            lang="mr",
        )
        assert "2 भेटी" in msg_mr
        assert "https://care.example.com/pay/abc123" in msg_mr

        wa = build_wa_me_url("+91 98765-43210", f"Pay +91 {msg_mr}")
        assert wa.startswith("https://wa.me/919876543210?text=")
        assert "%2B" in wa
        assert "%20" in wa
        assert " " not in wa
        assert unquote(wa.split("?text=", 1)[1]) == f"Pay +91 {msg_mr}"
    finally:
        settings.public_web_url = orig


def test_recipients_self_and_family_member_payment_vs_app_links():
    orig = settings.public_web_url
    settings.public_web_url = "https://care.example.com"
    try:
        db = SessionLocal()
        try:
            admin_id = _ensure_admin(db)
            if not db.query(VisitRateCard).filter(VisitRateCard.city == "Mumbai", VisitRateCard.service_type == "nursing").first():
                db.add(
                    VisitRateCard(
                        city="Mumbai",
                        service_type="nursing",
                        per_visit_rate_paise=80000,
                        effective_from=datetime(2025, 1, 1, tzinfo=timezone.utc),
                        is_active=True,
                    )
                )

            tag = uuid.uuid4().hex[:6]
            self_case = CareCase(
                case_number=f"VQ-CC-S-{tag}",
                public_token=f"tok_s_{tag}",
                full_name="Asha Kulkarni",
                phone="9876500111",
                email=f"asha_{tag}@example.com",
                address="Mumbai",
                city="Mumbai",
                for_whom="self",
                patient_name="Asha Kulkarni",
                patient_phone="9876500111",
                patient_email=f"asha_{tag}@example.com",
                status="plan_ready",
                rate_per_visit_paise=80000,
                calculated_total_paise=80000,
                final_total_paise=80000,
            )
            fam_case = CareCase(
                case_number=f"VQ-CC-F-{tag}",
                public_token=f"tok_f_{tag}",
                full_name="Rohan Sender",
                phone="9876500222",
                email=f"rohan_{tag}@example.com",
                address="Mumbai",
                city="Mumbai",
                for_whom="family",
                patient_name="Asha Patient",
                patient_phone="9876500333",
                patient_email=f"asha_fam_{tag}@example.com",
                status="plan_ready",
                rate_per_visit_paise=80000,
                calculated_total_paise=80000,
                final_total_paise=80000,
            )
            db.add_all([self_case, fam_case])
            db.flush()
            db.add(CareCaseDraftVisit(care_case_id=self_case.id, visit_number=1, visit_total=1, visit_date="2027-08-01", visit_time="10:00 AM", service_city="Mumbai", status="DRAFT"))
            db.add(CareCaseDraftVisit(care_case_id=fam_case.id, visit_number=1, visit_total=1, visit_date="2027-08-01", visit_time="10:00 AM", service_city="Mumbai", status="DRAFT"))
            db.commit()
            self_id, fam_id = self_case.id, fam_case.id
        finally:
            db.close()

        client = TestClient(app)
        adm_h = {"Authorization": f"Bearer {create_access_token(admin_id, 'admin')}"}

        r_self = client.post(f"/admin/care-cases/{self_id}/payment-link", json={}, headers=adm_h)
        assert r_self.status_code == 200, r_self.text
        d_self = r_self.json()
        assert d_self["payment"]["whatsapp_url"].startswith("https://wa.me/919876500111?text=")
        assert "Hello Asha, Plan for Asha (1 visit)" in d_self["payment"]["whatsapp_text"]
        assert d_self["app_link_whatsapp_url"].startswith("https://wa.me/919876500111?text=")

        r_fam = client.post(f"/admin/care-cases/{fam_id}/payment-link", json={}, headers=adm_h)
        assert r_fam.status_code == 200, r_fam.text
        d_fam = r_fam.json()
        # Payment link goes to PAYER (Rohan, 9876500222), naming patient (Asha)
        assert d_fam["payment"]["whatsapp_url"].startswith("https://wa.me/919876500222?text=")
        assert "Hello Rohan, Plan for Asha (1 visit)" in d_fam["payment"]["whatsapp_text"]
        assert "https://care.example.com/pay/" in d_fam["payment"]["whatsapp_text"]
        # App link goes to PATIENT (Asha, 9876500333)
        assert d_fam["app_link_whatsapp_url"].startswith("https://wa.me/919876500333?text=")
        assert "Hello Asha," in d_fam["app_link_whatsapp_text"]
    finally:
        settings.public_web_url = orig


def test_unknown_patient_location_excludes_out_of_city_nurse():
    from app.matching_service import _staff_serves_patient_location
    from app.models import NurseProfile

    pune_nurse = NurseProfile(
        nurse_id=999,
        staff_type="non_nursing",
        city="Pune",
        service_zones=["Pune"],
        home_lat=18.5204,
        home_lng=73.8567,
        id_verification_status="VERIFIED",
        is_active=True,
    )
    assert _staff_serves_patient_location(pune_nurse, None, "", []) is False


def test_default_admin_password_refused_outside_development():
    from app.main import _assert_no_default_admin_outside_dev
    from app.seed import seed_roles_and_admin

    orig_env = settings.env
    try:
        settings.env = "development"
        with SessionLocal() as db:
            seed_roles_and_admin(db, hash_password)
            _assert_no_default_admin_outside_dev(db)

        for non_dev in ("staging", "production"):
            settings.env = non_dev
            with SessionLocal() as db:
                try:
                    _assert_no_default_admin_outside_dev(db)
                    assert False, f"Expected RuntimeError for default admin password in env={non_dev}"
                except RuntimeError as exc:
                    assert "default admin@vivoquest.com password" in str(exc)
    finally:
        settings.env = orig_env

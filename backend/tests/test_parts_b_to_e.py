from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json

from fastapi.testclient import TestClient

from app.auth import create_access_token, hash_password
from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.models import CareCase, CareCaseDraftVisit, CareCasePayment, RateLimitEvent, Role, User, VisitRateCard
from app.whatsapp_templates import app_link_message, build_wa_me_url, payment_link_message, reminder_message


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


def test_parts_b_to_e_gateway_email_rate_cards_legal_and_whatsapp():
    db = SessionLocal()
    try:
        db.query(RateLimitEvent).delete()
        admin = _ensure_user(db, "pe_admin@test.com", "admin", "PE Admin")
        coord = _ensure_user(db, "pe_coord@test.com", "care_coordinator", "PE Coord")

        # Case with no VisitRateCard in Navi Mumbai -> rate missing
        case_missing = CareCase(
            case_number="VQ-CC-9970",
            public_token="tok_pe_9970",
            full_name="Sunil D",
            phone="9876500070",
            email="sunil9970@example.com",
            address="10 Vashi",
            city="Navi Mumbai",
            service_type="non_nursing",
            status="plan_ready",
            rate_per_visit_paise=0,
            calculated_total_paise=0,
            final_total_paise=0,
        )
        db.add(case_missing)
        db.flush()
        db.add(
            CareCaseDraftVisit(
                care_case_id=case_missing.id,
                visit_number=1,
                visit_total=1,
                visit_date="2027-05-10",
                visit_time="10:00 AM",
                service_city="Navi Mumbai",
                status="DRAFT",
            )
        )
        db.commit()
        cm_id = case_missing.id
    finally:
        db.close()

    client = TestClient(app)
    admin_hdr = {"Authorization": f"Bearer {create_access_token(admin, 'admin')}"}
    coord_hdr = {"Authorization": f"Bearer {create_access_token(coord, 'care_coordinator')}"}

    # Part D: Missing rate blocks Send payment link with "Set the rate first"
    r_missing = client.post(f"/admin/care-cases/{cm_id}/payment-link", headers=admin_hdr)
    assert r_missing.status_code == 422
    assert "Set the rate first" in r_missing.json()["detail"]

    # Part D: Admin sets Navi Mumbai non_nursing rate (non-admin 403)
    assert (
        client.post(
            "/admin/visit-rate-cards",
            json={"city": "Navi Mumbai", "service_type": "non_nursing", "per_visit_rate_paise": 65000},
            headers=coord_hdr,
        ).status_code
        == 403
    )
    rc_res = client.post(
        "/admin/visit-rate-cards",
        json={
            "city": "Navi Mumbai",
            "service_type": "non_nursing",
            "per_visit_rate_paise": 65000,
            "effective_from": "2025-01-01",
            "note": "Initial",
        },
        headers=admin_hdr,
    )
    assert rc_res.status_code == 201

    # Re-save draft visit picks up 65000 paise, then send payment link freezes rate
    upd_v = client.put(
        f"/admin/care-cases/{cm_id}/visits",
        json={"visits": [{"visit_date": "2027-05-10", "visit_time": "10:00 AM"}]},
        headers=admin_hdr,
    )
    assert upd_v.status_code == 200
    assert upd_v.json()["final_total_paise"] == 65000

    link_res = client.post(f"/admin/care-cases/{cm_id}/payment-link", headers=admin_hdr)
    assert link_res.status_code == 200
    assert link_res.json()["rate_frozen_at"] is not None

    # Part B: payment_link.paid webhook (invalid sig -> 403, wrong amount -> 400, valid -> paid, replay -> duplicate)
    bad_raw = json.dumps({"event": "payment_link.paid", "payload": {"payment_link": {"entity": {"reference_id": "VQ-CC-9970"}}}}).encode()
    assert client.post("/payments/webhook", content=bad_raw, headers={"X-Razorpay-Signature": "bad"}).status_code == 403

    wrong_raw, wrong_hdr = _sign(
        {
            "event": "payment_link.paid",
            "payload": {
                "payment_link": {"entity": {"reference_id": "VQ-CC-9970", "amount_paid": 100}},
                "payment": {"entity": {"id": "pay_wrong", "amount": 100}},
            },
        }
    )
    assert client.post("/payments/webhook", content=wrong_raw, headers=wrong_hdr).status_code == 400

    ok_raw, ok_hdr = _sign(
        {
            "event": "payment_link.paid",
            "payload": {
                "payment_link": {"entity": {"reference_id": "VQ-CC-9970", "amount_paid": 65000}},
                "payment": {"entity": {"id": "pay_pl_ok", "amount": 65000}},
            },
        }
    )
    w1 = client.post("/payments/webhook", content=ok_raw, headers=ok_hdr)
    assert w1.status_code == 200
    assert w1.json()["status"] == "paid"

    w2 = client.post("/payments/webhook", content=ok_raw, headers=ok_hdr)
    assert w2.status_code == 200
    assert w2.json().get("duplicate") is True

    # Part C: Test email endpoint never exposes password
    te = client.post("/admin/settings/test-email", json={"to_email": "test@example.com"}, headers=admin_hdr)
    assert te.status_code == 200
    assert "password" not in te.text.lower()

    # Part E: Legal consent & retention settings & WhatsApp templates
    leg = client.get("/public/legal/consent")
    assert leg.status_code == 200
    assert "VivoQuest" in leg.json()["text"]

    ret = client.patch(
        "/admin/settings/retention",
        json={"document_retention_days": 180, "lead_retention_days": 90},
        headers=admin_hdr,
    )
    assert ret.status_code == 200
    assert ret.json()["document_retention_days"] == 180

    wa_msg = payment_link_message(first_name="Sunil", visit_count=1, amount_rupees="650", payment_url="/pay/tok")
    assert "wa.me/919876500070" in build_wa_me_url("9876500070", wa_msg)
    assert "diagnosis" not in wa_msg.lower()
    assert "VivoQuest" in app_link_message(first_name="Sunil", app_url="https://vivoquest.com/get-app")
    assert "VQ-CC-9970" in reminder_message(first_name="Sunil", case_number="VQ-CC-9970")

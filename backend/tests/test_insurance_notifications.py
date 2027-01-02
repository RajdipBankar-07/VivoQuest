"""Phase 7 — Insurance Assist Notifications, Outbox, Email, Push, Reminders & Localization Tests."""

from datetime import datetime, timedelta, timezone
import json
from unittest.mock import MagicMock, patch
import uuid

from fastapi.testclient import TestClient

from app.config import settings
from app.database import SessionLocal
from app.insurance_notifications import (
    dispatch_pending_outbox,
    emit_insurance_event,
    render_event_text,
    run_insurance_reminders,
)
from app.main import app
from app.models import (
    DeviceToken,
    InsuranceDocumentRequest,
    InsuranceNotificationOutbox,
    InsurancePolicy,
    Notification,
    NotificationPreference,
    Patient,
    Role,
    User,
)
from app.auth import create_access_token, hash_password

client = TestClient(app)


def _setup_users():
    db = SessionLocal()
    try:
        pat_role = db.query(Role).filter(Role.name == "patient").first()
        if not pat_role:
            pat_role = Role(name="patient")
            db.add(pat_role)
            db.flush()
        admin_role = db.query(Role).filter(Role.name == "admin").first()
        if not admin_role:
            admin_role = Role(name="admin")
            db.add(admin_role)
            db.flush()
        tag = uuid.uuid4().hex[:6]

        admin = db.query(User).filter(User.email == "ins_admin@test.local").first()
        if not admin:
            admin = User(
                email="ins_admin@test.local",
                password_hash=hash_password("Pass123!"),
                full_name="Ins Admin",
                role_id=admin_role.id,
                is_active=True,
            )
            db.add(admin)
            db.flush()

        u1 = User(
            email=f"p7_pat1_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="Phase7 Patient One",
            role_id=pat_role.id,
            is_active=True,
        )
        u2 = User(
            email=f"p7_pat2_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="Phase7 Patient Two",
            role_id=pat_role.id,
            is_active=True,
        )
        db.add_all([u1, u2])
        db.flush()

        p1 = Patient(care_patient_id=f"care-p7-1-{tag}", created_by=admin.id, patient_user_id=u1.id)
        p2 = Patient(care_patient_id=f"care-p7-2-{tag}", created_by=admin.id, patient_user_id=u2.id)
        db.add_all([p1, p2])
        db.commit()
        db.refresh(u1)
        db.refresh(u2)
        db.refresh(p1)
        db.refresh(p2)
        return {
            "tag": tag,
            "admin_id": admin.id,
            "admin_token": create_access_token(admin.id, "admin"),
            "u1_id": u1.id,
            "u2_id": u2.id,
            "p1_id": p1.id,
            "p2_id": p2.id,
            "t1": create_access_token(u1.id, "patient"),
            "t2": create_access_token(u2.id, "patient"),
        }
    finally:
        db.close()


def test_phase7_events_outbox_rollback_retries_and_privacy():
    ctx = _setup_users()
    tag = ctx["tag"]
    h1 = {"Authorization": f"Bearer {ctx['t1']}"}
    h2 = {"Authorization": f"Bearer {ctx['t2']}"}

    # 1. Localization EN, HI, MR + fallback
    en_t, en_b = render_event_text("insurance.claim.approved", "en")
    hi_t, hi_b = render_event_text("insurance.claim.approved", "hi")
    mr_t, mr_b = render_event_text("insurance.claim.approved", "mr")
    fb_t, _ = render_event_text("insurance.unknown.event", "mr")
    assert en_t == "Insurance Claim Approved" and "Settlement is awaited" in en_b
    assert hi_t == "बीमा दावा स्वीकृत" and "स्वीकृत" in hi_b
    assert mr_t == "विमा दावा मंजूर" and "मंजूर" in mr_b
    assert fb_t == "VivoQuest Insurance Update"

    # 2. Preferences + language update
    r_pref = client.patch(
        "/patient/notification-preferences",
        headers=h1,
        json={"insurance_in_app": True, "insurance_email": True, "insurance_push": True, "preferred_language": "mr"},
    )
    assert r_pref.status_code == 200
    assert r_pref.json()["preferred_language"] == "mr"
    assert client.patch("/patient/notification-preferences", headers=h1, json={"preferred_language": "xx"}).status_code == 422

    # 3. Transactional rollback must NOT persist notification or outbox row
    db = SessionLocal()
    try:
        u1 = db.query(User).filter(User.id == ctx["u1_id"]).first()
        emit_insurance_event(
            db,
            event_type="insurance.policy.created",
            event_ref=f"rb_{tag}",
            recipients=[(u1, "patient")],
            entity_type="insurance_policy",
            entity_id=999,
            navigation_target="insurance_policies:999",
        )
        db.rollback()
        assert db.query(Notification).filter(Notification.dedup_key.like(f"%rb_{tag}%")).count() == 0
        assert db.query(InsuranceNotificationOutbox).filter(InsuranceNotificationOutbox.event_ref == f"rb_{tag}").count() == 0
    finally:
        db.close()

    # 4. Emit event + duplicate protection + privacy-preserving push payload
    db = SessionLocal()
    try:
        u1 = db.query(User).filter(User.id == ctx["u1_id"]).first()
        n1 = emit_insurance_event(
            db,
            event_type="insurance.claim.approved",
            event_ref=f"dup_{tag}",
            recipients=[(u1, "patient")],
            entity_type="insurance_claim",
            entity_id=42,
            navigation_target="insurance_claim_detail:42",
            template_params={"claim_number": "VQ-IC-42", "policy_number": "SECRET12345"},
        )
        n2 = emit_insurance_event(
            db,
            event_type="insurance.claim.approved",
            event_ref=f"dup_{tag}",
            recipients=[(u1, "patient")],
            entity_type="insurance_claim",
            entity_id=42,
            navigation_target="insurance_claim_detail:42",
        )
        db.commit()
        assert len(n1) == 1 and len(n2) == 0

        push_row = (
            db.query(InsuranceNotificationOutbox)
            .filter(InsuranceNotificationOutbox.event_ref == f"dup_{tag}", InsuranceNotificationOutbox.channel == "push")
            .first()
        )
        assert push_row is not None
        push_payload = json.loads(push_row.payload_json)
        assert push_payload["title"] == "VivoQuest Insurance Update"
        assert "SECRET12345" not in push_row.payload_json
        assert "42" in str(push_payload["data"]["entity_id"])
    finally:
        db.close()

    # 5. Category filtering, unread count, pagination, IDOR protection, mark read & mark all read
    r_cnt = client.get("/notifications/unread-count", headers=h1)
    assert r_cnt.status_code == 200
    assert r_cnt.json()["insurance_unread_count"] >= 1

    r_list = client.get("/notifications?category=insurance&unread_only=true&limit=10&offset=0", headers=h1)
    assert r_list.status_code == 200
    items = r_list.json()
    assert len(items) >= 1 and all(x["category"] == "insurance" for x in items)
    nid = items[0]["id"]

    # Patient 2 cannot read or dismiss Patient 1's notification
    assert client.post(f"/notifications/{nid}/read", headers=h2).status_code == 404
    assert client.post(f"/notifications/{nid}/dismiss", headers=h2).status_code == 404

    r_read = client.post(f"/notifications/{nid}/read", headers=h1)
    assert r_read.status_code == 200 and r_read.json()["read_at"] is not None

    assert client.post("/notifications/read-all", headers=h1).status_code == 200
    assert client.get("/notifications/unread-count", headers=h1).json()["unread_count"] == 0

    # 6. Push token registration, invalid token cleanup (DeviceNotRegistered), retry limit & logout removal
    assert client.post("/auth/push-token", headers=h1, json={"token": f"ExponentPushToken[bad_{tag}]", "platform": "android"}).status_code == 200
    prev_push = settings.push_provider
    settings.push_provider = "expo"
    try:
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {"data": [{"status": "error", "details": {"error": "DeviceNotRegistered"}}]}
        db = SessionLocal()
        try:
            with patch("app.insurance_notifications.httpx.post", return_value=mock_resp):
                dispatch_pending_outbox(db, limit=20)
            assert db.query(DeviceToken).filter(DeviceToken.token == f"ExponentPushToken[bad_{tag}]").count() == 0
        finally:
            db.close()

        # Simulate email failure -> retry_scheduled -> permanently_failed after max_attempts
        db = SessionLocal()
        try:
            u1 = db.query(User).filter(User.id == ctx["u1_id"]).first()
            emit_insurance_event(
                db,
                event_type="insurance.refund.processed",
                event_ref=f"fail_{tag}",
                recipients=[(u1, "patient")],
                entity_type="insurance_refund",
                entity_id=77,
                navigation_target="insurance_payments_refunds",
            )
            db.commit()
            with patch("app.insurance_notifications._send_insurance_email_msg", side_effect=RuntimeError("SMTP down")):
                for _ in range(3):
                    row = (
                        db.query(InsuranceNotificationOutbox)
                        .filter(InsuranceNotificationOutbox.event_ref == f"fail_{tag}", InsuranceNotificationOutbox.channel == "email")
                        .first()
                    )
                    row.next_retry_at = datetime.now(timezone.utc) - timedelta(seconds=5)
                    db.commit()
                    dispatch_pending_outbox(db, limit=20)
            row = (
                db.query(InsuranceNotificationOutbox)
                .filter(InsuranceNotificationOutbox.event_ref == f"fail_{tag}", InsuranceNotificationOutbox.channel == "email")
                .first()
            )
            assert row.status == "permanently_failed" and row.attempt_count == 3
        finally:
            db.close()
    finally:
        settings.push_provider = prev_push

    assert client.post("/auth/push-token", headers=h1, json={"token": f"ExponentPushToken[ok_{tag}]", "platform": "android"}).status_code == 200
    r_del_tok = client.request("DELETE", "/auth/push-token", headers=h1, json={"token": f"ExponentPushToken[ok_{tag}]"})
    assert r_del_tok.status_code == 200 and r_del_tok.json()["deleted"] == 1

    # 7. Controlled reminders: expiring policy + open doc request >24h -> emitted once, stops when resolved
    db = SessionLocal()
    try:
        soon = (datetime.now(timezone.utc).date() + timedelta(days=5)).isoformat()
        pol = InsurancePolicy(
            patient_id=ctx["p1_id"],
            created_by_user_id=ctx["u1_id"],
            insurer_name="Care Health",
            policy_number_encrypted="enc",
            policy_number_hash=f"hash_{tag}",
            policy_number_last4="9999",
            policyholder_name="Phase7 Patient One",
            policy_type="individual",
            relationship_to_patient="self",
            sum_insured_paise=50000000,
            start_date="2026-01-01",
            expiry_date=soon,
            consent_given=True,
            is_active=True,
        )
        db.add(pol)
        db.flush()
        req = InsuranceDocumentRequest(
            policy_id=pol.id,
            patient_id=ctx["p1_id"],
            requested_by_user_id=ctx["admin_id"],
            doc_type="policy_document",
            reason="Blurry",
            instructions="Upload clear PDF",
            status="open",
            created_at=datetime.now(timezone.utc) - timedelta(hours=30),
        )
        db.add(req)
        db.commit()

        c1 = run_insurance_reminders(db)
        c2 = run_insurance_reminders(db)
        assert c1 >= 2
        assert c2 == 0  # Deduplicated on repeat run
    finally:
        db.close()

    # 8. Financial execution gate remains disabled
    assert settings.insurance_financial_execution_enabled is False

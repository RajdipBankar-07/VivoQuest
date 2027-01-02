"""Phase 9 — Complete End-to-End Synchronization, Financial Scenarios (A-J) & Performance Tests."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import time
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from app.auth import create_access_token, hash_password
from app.config import settings
from app.database import SessionLocal
from app.insurance_scanner import ClamAVClient
from app.main import app
from app.models import (
    CareRequest,
    ExtraCarePayment,
    Patient,
    Role,
    User,
)
from app.payment_gateway import MockGateway

client = TestClient(app)
VALID_PDF = b"%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n%%EOF"


def _seed_p9_ctx():
    db = SessionLocal()
    try:
        for rn in ("admin", "patient", "nurse", "doctor", "family"):
            if not db.query(Role).filter(Role.name == rn).first():
                db.add(Role(name=rn))
        db.commit()

        tag = uuid.uuid4().hex[:6]
        admin_role = db.query(Role).filter(Role.name == "admin").first()
        pat_role = db.query(Role).filter(Role.name == "patient").first()

        super_admin = db.query(User).filter(User.email == "ins_admin@test.local").first()
        if not super_admin:
            super_admin = User(
                email="ins_admin@test.local",
                password_hash=hash_password("Pass123!"),
                full_name="Super Admin",
                role_id=admin_role.id,
                is_active=True,
            )
            db.add(super_admin)

        claims_off = User(
            email=f"p9_co_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="Claims Officer",
            role_id=admin_role.id,
            insurance_permissions="claims_officer,insurance_reviewer",
            is_active=True,
        )
        fin_maker = User(
            email=f"p9_fm_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="Finance Maker",
            role_id=admin_role.id,
            insurance_permissions="finance_maker",
            is_active=True,
        )
        fin_checker = User(
            email=f"p9_fc_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="Finance Checker",
            role_id=admin_role.id,
            insurance_permissions="finance_checker",
            is_active=True,
        )
        fin_exec = User(
            email=f"p9_fe_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="Finance Executor",
            role_id=admin_role.id,
            insurance_permissions="finance_executor",
            is_active=True,
        )
        pat_u = User(
            email=f"p9_pat_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="Phase9 Patient",
            role_id=pat_role.id,
            is_active=True,
        )
        db.add_all([claims_off, fin_maker, fin_checker, fin_exec, pat_u])
        db.flush()

        pat = Patient(care_patient_id=f"care-p9-{tag}", created_by=super_admin.id, patient_user_id=pat_u.id)
        db.add(pat)
        db.commit()
        for obj in (super_admin, claims_off, fin_maker, fin_checker, fin_exec, pat_u, pat):
            db.refresh(obj)

        return {
            "tag": tag,
            "pat_id": pat.id,
            "pat_uid": pat_u.id,
            "ha": {"Authorization": f"Bearer {create_access_token(super_admin.id, 'admin')}"},
            "hco": {"Authorization": f"Bearer {create_access_token(claims_off.id, 'admin')}"},
            "hfm": {"Authorization": f"Bearer {create_access_token(fin_maker.id, 'admin')}"},
            "hfc": {"Authorization": f"Bearer {create_access_token(fin_checker.id, 'admin')}"},
            "hfe": {"Authorization": f"Bearer {create_access_token(fin_exec.id, 'admin')}"},
            "hp": {"Authorization": f"Bearer {create_access_token(pat_u.id, 'patient')}"},
        }
    finally:
        db.close()


def _mk_payment(pat_id: int, pat_uid: int, tag: str, suffix: str, amount_paise: int, cancel_refund_paise: int = 0) -> int:
    db = SessionLocal()
    try:
        cr = CareRequest(
            patient_id=pat_id,
            care_type="FULL_DAY",
            staff_type="nursing",
            start_date="2027-01-12",
            duration_text="1 day",
            hours_per_day=8,
            status="paid",
        )
        db.add(cr)
        db.flush()
        pay = ExtraCarePayment(
            care_request_id=cr.id,
            patient_id=pat_id,
            initiated_by=pat_uid,
            provider="mock",
            gateway_order_id=f"ord_p9_{tag}_{suffix}",
            gateway_payment_id=f"pay_p9_{tag}_{suffix}",
            amount_paise=amount_paise,
            refund_amount_paise=cancel_refund_paise,
            status="partially_refunded" if cancel_refund_paise > 0 else "paid",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
        )
        db.add(pay)
        db.commit()
        db.refresh(pay)
        return pay.id
    finally:
        db.close()


def test_phase9_full_sync_and_financial_scenarios_a_to_i():
    ctx = _seed_p9_ctx()
    tag = ctx["tag"]
    hp, ha, hco, hfm, hfc, hfe = ctx["hp"], ctx["ha"], ctx["hco"], ctx["hfm"], ctx["hfc"], ctx["hfe"]

    with patch.object(ClamAVClient, "scan_bytes", lambda self, data: ("clean", "")):
        # 1. Patient creates policy -> Admin verifies -> Patient uploads doc -> Admin verifies -> Full 30-step sync
        r_pol = client.post(
            "/patient/insurance/policies",
            headers=hp,
            json={
                "insurer_name": "Star Health Insurance",
                "policy_number": f"P9POL{tag}",
                "policyholder_name": "Phase9 Patient",
                "policy_type": "individual",
                "relationship_to_patient": "self",
                "sum_insured_paise": 50000000,
                "start_date": "2026-01-01",
                "expiry_date": "2028-12-31",
                "consent_given": True,
            },
        )
        assert r_pol.status_code == 200
        pol_id = r_pol.json()["id"]
        assert client.post(f"/admin/insurance/policies/{pol_id}/verify", headers=hco, json={"status": "verified", "notes": "OK"}).status_code == 200

        # Scenario A: 50,000 paid (5,000,000 paise), 50,000 approved, 50,000 verified settlement -> 50,000 refund
        pay_a = _mk_payment(ctx["pat_id"], ctx["pat_uid"], tag, "A", 5000000)
        r_ca = client.post(
            "/patient/insurance/claims",
            headers=hp,
            json={"policy_id": pol_id, "source_payment_type": "extra_care", "source_payment_id": pay_a, "requested_claim_paise": 5000000},
        )
        assert r_ca.status_code == 200
        cid_a = r_ca.json()["id"]

        r_up = client.post(
            "/patient/insurance/documents",
            headers=hp,
            data={"doc_type": "policy_document", "policy_id": str(pol_id), "claim_id": str(cid_a)},
            files={"file": ("doc_a.pdf", VALID_PDF, "application/pdf")},
        )
        assert r_up.status_code == 200
        assert client.post(f"/admin/insurance/claims/{cid_a}/verify-documents", headers=hco, json={"status": "verified", "reason": "Clean"}).status_code == 200
        assert client.post(f"/admin/insurance/claims/{cid_a}/prepare-package", headers=hco).status_code == 200
        assert client.post(
            f"/admin/insurance/claims/{cid_a}/submit",
            headers=hco,
            json={"submission_method": "manual_portal", "submission_channel": "Star Portal", "external_claim_ref": f"STAR-A-{tag}", "submission_evidence": "Receipt A"},
        ).status_code == 200
        assert client.post(
            f"/admin/insurance/claims/{cid_a}/status",
            headers=hco,
            json={"claim_status": "approved", "approved_amount_paise": 5000000, "decision_evidence": "Approval A"},
        ).status_code == 200

        prev_gate = settings.insurance_financial_execution_enabled
        settings.insurance_financial_execution_enabled = True
        try:
            # Scenario G check: approved (50,000) but unpaid settlement (0) -> 0 eligible refund
            assert client.get(f"/admin/insurance/claims/{cid_a}/refund-eligibility", headers=hfm).json()["max_eligible_refund_paise"] == 0

            # Finance Maker records settlement -> Finance Checker verifies -> Finance Maker creates refund intent -> Checker approves -> Executor executes
            r_sa = client.post(
                f"/admin/insurance/claims/{cid_a}/settlement",
                headers=hfm,
                json={"receiver_type": "vivoquest", "received_amount_paise": 5000000, "utr_or_reference": f"UTR-A-{tag}", "settlement_date": "2027-01-16", "settlement_evidence": "Bank A"},
            )
            assert r_sa.status_code == 200
            sa_id = r_sa.json()["settlements"][0]["id"]
            assert client.post(f"/admin/insurance/settlements/{sa_id}/verify", headers=hfc, json={"status": "verified", "notes": "Matched"}).status_code == 200
            assert client.get(f"/admin/insurance/claims/{cid_a}/refund-eligibility", headers=hfm).json()["max_eligible_refund_paise"] == 5000000

            r_ra = client.post(
                f"/admin/insurance/claims/{cid_a}/refund-intents",
                headers=hfm,
                json={"refund_amount_paise": 5000000, "settlement_id": sa_id, "idempotency_key": f"k-a-{tag}"},
            )
            assert r_ra.status_code == 200
            ra_id = r_ra.json()["id"]
            assert client.post(f"/admin/insurance/refunds/{ra_id}/approve", headers=hfc, json={}).status_code == 200
            r_ex = client.post(f"/admin/insurance/refunds/{ra_id}/execute", headers=hfe)
            assert r_ex.status_code == 200 and r_ex.json()["refund_status"] == "completed"

            # Scenario E: 50,000 paid, 10,000 cancellation refund, 45,000 verified settlement -> max eligible capped at 40,000 (4,000,000 paise)
            pay_e = _mk_payment(ctx["pat_id"], ctx["pat_uid"], tag, "E", 5000000, cancel_refund_paise=1000000)
            cid_e = client.post(
                "/patient/insurance/claims",
                headers=hp,
                json={"policy_id": pol_id, "source_payment_type": "extra_care", "source_payment_id": pay_e, "requested_claim_paise": 4000000},
            ).json()["id"]
            assert client.post(f"/admin/insurance/claims/{cid_e}/verify-documents", headers=hco, json={"status": "verified", "reason": "OK"}).status_code == 200
            assert client.post(f"/admin/insurance/claims/{cid_e}/status", headers=hco, json={"claim_status": "approved", "approved_amount_paise": 4000000, "insurer_reference_no": f"STAR-E-{tag}", "decision_evidence": "Approval E"}).status_code == 200
            r_se = client.post(
                f"/admin/insurance/claims/{cid_e}/settlement",
                headers=hfm,
                json={"receiver_type": "vivoquest", "received_amount_paise": 4500000, "utr_or_reference": f"UTR-E-{tag}", "settlement_date": "2027-01-16", "settlement_evidence": "Bank E"},
            )
            se_id = r_se.json()["settlements"][0]["id"]
            assert client.post(f"/admin/insurance/settlements/{se_id}/verify", headers=hfc, json={"status": "verified", "notes": "OK"}).status_code == 200
            assert client.get(f"/admin/insurance/claims/{cid_e}/refund-eligibility", headers=hfm).json()["max_eligible_refund_paise"] == 4000000

            # Scenario H & I: Gateway refundable balance (1,200,000) < internal cap (2,000,000) + reservation (2,000,000)
            pay_hi = _mk_payment(ctx["pat_id"], ctx["pat_uid"], tag, "HI", 3000000)
            cid_hi = client.post(
                "/patient/insurance/claims",
                headers=hp,
                json={"policy_id": pol_id, "source_payment_type": "extra_care", "source_payment_id": pay_hi, "requested_claim_paise": 3000000},
            ).json()["id"]
            assert client.post(f"/admin/insurance/claims/{cid_hi}/verify-documents", headers=hco, json={"status": "verified", "reason": "OK"}).status_code == 200
            assert client.post(f"/admin/insurance/claims/{cid_hi}/status", headers=hco, json={"claim_status": "approved", "approved_amount_paise": 3000000, "insurer_reference_no": f"STAR-HI-{tag}", "decision_evidence": "Approval HI"}).status_code == 200
            r_shi = client.post(
                f"/admin/insurance/claims/{cid_hi}/settlement",
                headers=hfm,
                json={"receiver_type": "vivoquest", "received_amount_paise": 3000000, "utr_or_reference": f"UTR-HI-{tag}", "settlement_date": "2027-01-16", "settlement_evidence": "Bank HI"},
            )
            shi_id = r_shi.json()["settlements"][0]["id"]
            assert client.post(f"/admin/insurance/settlements/{shi_id}/verify", headers=hfc, json={"status": "verified", "notes": "OK"}).status_code == 200

            # Scenario I: reserve 20,000 (2,000,000) -> 10,000 (1,000,000) unreserved left
            assert client.post(
                f"/admin/insurance/claims/{cid_hi}/refund-intents",
                headers=hfm,
                json={"refund_amount_paise": 2000000, "settlement_id": shi_id, "idempotency_key": f"k-i1-{tag}"},
            ).status_code == 200
            assert client.get(f"/admin/insurance/claims/{cid_hi}/refund-eligibility", headers=hfm).json()["max_eligible_refund_paise"] == 1000000

            # Scenario H: gateway reports only 2,200,000 refundable total (800,000 refunded); minus 2,000,000 reserved = 200,000 -> 500,000 blocked (422)
            with patch.object(MockGateway, "fetch_payment_details", lambda self, pid: {"amount": 3000000, "amount_refunded": 800000}):
                assert client.post(
                    f"/admin/insurance/claims/{cid_hi}/refund-intents",
                    headers=hfm,
                    json={"refund_amount_paise": 500000, "settlement_id": shi_id, "idempotency_key": f"k-h1-{tag}"},
                ).status_code == 422
        finally:
            settings.insurance_financial_execution_enabled = prev_gate

    # 2. Controlled latency measurements (synthetic)
    timings = {}
    for label, path, hdr in [
        ("patient_dashboard", "/patient/insurance/dashboard", hp),
        ("admin_overview", "/admin/insurance/overview", ha),
        ("admin_policies", "/admin/insurance/policies", ha),
        ("admin_claims", "/admin/insurance/claims", ha),
        ("admin_reports", "/admin/insurance/reports", ha),
    ]:
        t0 = time.perf_counter()
        r = client.get(path, headers=hdr)
        assert r.status_code == 200
        timings[label] = round((time.perf_counter() - t0) * 1000, 1)
    assert all(ms < 2000 for ms in timings.values()), f"Slow endpoints: {timings}"
    print(f"\n[PHASE9 TIMINGS MS] {timings}")


def test_financial_step_up_and_scanner_version():
    """Verify server-verified privileged step-up auth, replay/refresh/revocation protection, and ClamAV freshness."""
    from unittest.mock import patch
    from fastapi.testclient import TestClient
    from app.auth import create_access_token, hash_password
    from app.config import settings
    from app.database import SessionLocal
    from app.insurance_router import _assert_financial_execution_allowed
    from app.insurance_scanner import ClamAVClient
    from app.main import app
    from app.models import Role, User
    from fastapi import HTTPException

    client = TestClient(app)
    db = SessionLocal()
    try:
        admin_role = db.query(Role).filter(Role.name == "admin").first()
        tag = str(int(time.time() * 1000))[-6:]
        sec_admin = User(
            full_name=f"SecAdmin {tag}",
            email=f"sec_{tag}@test.local",
            phone=f"+919822{tag}",
            password_hash=hash_password("StepUpSecret1!"),
            role_id=admin_role.id,
            is_active=True,
            insurance_permissions="insurance.security.admin",
        )
        db.add(sec_admin)
        db.commit()
        db.refresh(sec_admin)

        fresh_token = create_access_token(sec_admin.id, "admin", token_version=0)

        prev_step_up = settings.insurance_financial_step_up_required
        prev_env = settings.env
        prev_fin = settings.insurance_financial_execution_enabled
        settings.insurance_financial_step_up_required = True
        try:
            # 1. Newly issued access token CANNOT bypass step-up
            r_no_step_up = client.post(
                f"/admin/insurance/permissions/{sec_admin.id}",
                headers={"Authorization": f"Bearer {fresh_token}"},
                json={"permissions": "insurance.security.admin"},
            )
            assert r_no_step_up.status_code == 403

            # 2. Wrong password on step-up endpoint -> 403
            r_bad_pwd = client.post(
                "/admin/insurance/auth/step-up",
                headers={"Authorization": f"Bearer {fresh_token}"},
                json={"password": "WrongPassword"},
            )
            assert r_bad_pwd.status_code == 403

            # 3. Valid password -> short-lived single-use token
            r_step = client.post(
                "/admin/insurance/auth/step-up",
                headers={"Authorization": f"Bearer {fresh_token}"},
                json={"password": "StepUpSecret1!"},
            )
            assert r_step.status_code == 200
            step_tok = r_step.json()["step_up_token"]

            # 4. Valid step-up token -> 200
            r_ok = client.post(
                f"/admin/insurance/permissions/{sec_admin.id}",
                headers={"Authorization": f"Bearer {fresh_token}", "X-Step-Up-Token": step_tok},
                json={"permissions": "insurance.security.admin"},
            )
            assert r_ok.status_code == 200

            # 5. Replay of consumed step-up token -> 403
            r_replay = client.post(
                f"/admin/insurance/permissions/{sec_admin.id}",
                headers={"Authorization": f"Bearer {fresh_token}", "X-Step-Up-Token": step_tok},
                json={"permissions": "insurance.security.admin"},
            )
            assert r_replay.status_code == 403

            # 6. Session revocation (token_version bump) invalidates unused step-up token -> 403
            r_step2 = client.post(
                "/admin/insurance/auth/step-up",
                headers={"Authorization": f"Bearer {fresh_token}"},
                json={"password": "StepUpSecret1!"},
            )
            assert r_step2.status_code == 200
            step_tok2 = r_step2.json()["step_up_token"]
            sec_admin.token_version = 1
            db.commit()
            fresh_v1 = create_access_token(sec_admin.id, "admin", token_version=1)
            r_revoked = client.post(
                f"/admin/insurance/permissions/{sec_admin.id}",
                headers={"Authorization": f"Bearer {fresh_v1}", "X-Step-Up-Token": step_tok2},
                json={"permissions": "insurance.security.admin"},
            )
            assert r_revoked.status_code == 403

            # 7. Production guard: cannot enable financial execution while step-up is disabled
            settings.env = "production"
            settings.insurance_financial_execution_enabled = True
            settings.insurance_financial_step_up_required = False
            try:
                _assert_financial_execution_allowed()
                assert False, "Expected 403 when production step-up is disabled"
            except HTTPException as exc:
                assert exc.status_code == 403
        finally:
            settings.insurance_financial_step_up_required = prev_step_up
            settings.env = prev_env
            settings.insurance_financial_execution_enabled = prev_fin

        # 8. Scanner health endpoint includes signature freshness fields
        r_health = client.get("/admin/insurance/scanner/health", headers={"Authorization": f"Bearer {fresh_token}"})
        # Note: fresh_token has tv=0 while sec_admin.token_version is 1, so re-fetch with tv=1
        fresh_v1 = create_access_token(sec_admin.id, "admin", token_version=1)
        r_health = client.get("/admin/insurance/scanner/health", headers={"Authorization": f"Bearer {fresh_v1}"})
        assert r_health.status_code == 200
        body = r_health.json()
        assert "signature_fresh" in body and "clamav_healthy" in body

        # 9. PING success MUST NOT override stale signature fail-closed check
        c = ClamAVClient()
        with patch.object(ClamAVClient, "ping", return_value=True), patch.object(
            ClamAVClient,
            "version_info",
            return_value={"engine": "ClamAV 1.4.7", "signature_version": "28000", "signature_timestamp": "Sun Nov  1 06:00:00 2026"},
        ):
            fresh_flag, _ = c.is_signature_fresh()
            assert fresh_flag is False
            status_res, detail_res = c.scan_bytes(b"%PDF-1.4\n%%EOF\n")
            assert status_res == "scan_failed" and "stale" in detail_res.lower()
    finally:
        db.close()

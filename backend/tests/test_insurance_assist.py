"""End-to-end tests for VivoQuest Insurance Assist (100% Upfront + Reimbursement)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from fastapi.testclient import TestClient
import pytest

from app.auth import create_access_token, hash_password
from app.config import settings
from app.database import SessionLocal
from app.insurance_scanner import ClamAVClient
from app.main import app
from app.models import (
    CareRequest,
    ExtraCarePayment,
    FamilyConsent,
    Patient,
    PatientFile,
    Role,
    User,
)

client = TestClient(app)


@pytest.fixture(autouse=True)
def _mock_clean_clamav_for_workflow_tests():
    with patch.object(ClamAVClient, "scan_bytes", lambda self, data: ("clean", "")):
        yield


def _seed_roles_and_users():
    db = SessionLocal()
    try:
        for role_name in ("admin", "patient", "nurse", "doctor", "family"):
            if not db.query(Role).filter(Role.name == role_name).first():
                db.add(Role(name=role_name))
        db.commit()

        admin_role = db.query(Role).filter(Role.name == "admin").first()
        pat_role = db.query(Role).filter(Role.name == "patient").first()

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

        admin2 = db.query(User).filter(User.email == "ins_admin2@test.local").first()
        if not admin2:
            admin2 = User(
                email="ins_admin2@test.local",
                password_hash=hash_password("Pass123!"),
                full_name="Ins Admin Two",
                role_id=admin_role.id,
                is_active=True,
            )
            db.add(admin2)

        pat_u1 = db.query(User).filter(User.email == "ins_pat1@test.local").first()
        if not pat_u1:
            pat_u1 = User(
                email="ins_pat1@test.local",
                password_hash=hash_password("Pass123!"),
                full_name="Patient One",
                role_id=pat_role.id,
                is_active=True,
            )
            db.add(pat_u1)

        pat_u2 = db.query(User).filter(User.email == "ins_pat2@test.local").first()
        if not pat_u2:
            pat_u2 = User(
                email="ins_pat2@test.local",
                password_hash=hash_password("Pass123!"),
                full_name="Patient Two",
                role_id=pat_role.id,
                is_active=True,
            )
            db.add(pat_u2)
        db.commit()
        db.refresh(admin)
        db.refresh(admin2)
        db.refresh(pat_u1)
        db.refresh(pat_u2)

        p1 = db.query(Patient).filter(Patient.patient_user_id == pat_u1.id).first()
        if not p1:
            p1 = Patient(care_patient_id="care-pat-ins-1", created_by=admin.id, patient_user_id=pat_u1.id)
            db.add(p1)
        p2 = db.query(Patient).filter(Patient.patient_user_id == pat_u2.id).first()
        if not p2:
            p2 = Patient(care_patient_id="care-pat-ins-2", created_by=admin.id, patient_user_id=pat_u2.id)
            db.add(p2)
        db.commit()
        db.refresh(p1)
        db.refresh(p2)

        pf1 = db.query(PatientFile).filter(PatientFile.care_file_id == "care-file-uuid-1").first()
        if not pf1:
            pf1 = PatientFile(
                patient_id=p1.id,
                care_file_id="care-file-uuid-1",
                file_name="discharge_summary.pdf",
                mime_type="application/pdf",
                size_bytes=1234,
                uploaded_by=admin.id,
            )
            db.add(pf1)

        pay1 = db.query(ExtraCarePayment).filter(ExtraCarePayment.gateway_order_id == "ord_ins_1").first()
        if not pay1:
            cr1 = CareRequest(
                patient_id=p1.id,
                care_type="FULL_DAY",
                staff_type="nursing",
                start_date="2027-01-05",
                duration_text="1 day",
                hours_per_day=8,
                status="paid",
            )
            db.add(cr1)
            db.flush()

            pay1 = ExtraCarePayment(
                care_request_id=cr1.id,
                patient_id=p1.id,
                initiated_by=pat_u1.id,
                provider="mock",
                gateway_order_id="ord_ins_1",
                gateway_payment_id="pay_ins_1",
                amount_paise=500000,  # Rs 5,000
                refund_amount_paise=100000,  # Rs 1,000 prior cancellation refund
                status="partially_refunded",
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            )
            db.add(pay1)

        pay2 = db.query(ExtraCarePayment).filter(ExtraCarePayment.gateway_order_id == "ord_ins_2").first()
        if not pay2:
            cr2 = CareRequest(
                patient_id=p1.id,
                care_type="NIGHT_SHIFT",
                staff_type="nursing",
                start_date="2027-01-06",
                duration_text="1 night",
                hours_per_day=12,
                status="paid",
            )
            db.add(cr2)
            db.flush()

            pay2 = ExtraCarePayment(
                care_request_id=cr2.id,
                patient_id=p1.id,
                initiated_by=pat_u1.id,
                provider="mock",
                gateway_order_id="ord_ins_2",
                gateway_payment_id="pay_ins_2",
                amount_paise=300000,  # Rs 3,000
                refund_amount_paise=0,
                status="paid",
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            )
            db.add(pay2)
        db.commit()
        db.refresh(pf1)
        db.refresh(pay1)
        db.refresh(pay2)

        return {
            "admin_token": create_access_token(admin.id, "admin"),
            "admin2_token": create_access_token(admin2.id, "admin"),
            "p1_token": create_access_token(pat_u1.id, "patient"),
            "p2_token": create_access_token(pat_u2.id, "patient"),
            "p1_id": p1.id,
            "pf1_id": pf1.id,
            "pay1_id": pay1.id,
            "pay2_id": pay2.id,
        }
    finally:
        db.close()


def test_insurance_policy_consent_masking_and_rbac():
    ctx = _seed_roles_and_users()
    h1 = {"Authorization": f"Bearer {ctx['p1_token']}"}
    h2 = {"Authorization": f"Bearer {ctx['p2_token']}"}

    # Consent required
    r_no_consent = client.post(
        "/patient/insurance/policies",
        headers=h1,
        json={
            "insurer_name": "Star Health Insurance",
            "policy_number": "SH123456789",
            "policyholder_name": "Patient One",
            "policy_type": "individual",
            "relationship_to_patient": "self",
            "sum_insured_paise": 50000000,
            "start_date": "2026-12-01",
            "expiry_date": "2027-11-30",
            "consent_given": False,
        },
    )
    assert r_no_consent.status_code == 422

    # Valid registration
    r_ok = client.post(
        "/patient/insurance/policies",
        headers=h1,
        json={
            "insurer_name": "Star Health Insurance",
            "policy_number": "SH123456789",
            "policyholder_name": "Patient One",
            "policy_type": "individual",
            "relationship_to_patient": "self",
            "sum_insured_paise": 50000000,
            "start_date": "2026-12-01",
            "expiry_date": "2027-11-30",
            "consent_given": True,
        },
    )
    assert r_ok.status_code == 200
    pol = r_ok.json()
    assert pol["policy_number_masked"] == "****6789"
    assert "SH123456789" not in str(pol)

    # Duplicate policy blocked
    r_dup = client.post(
        "/patient/insurance/policies",
        headers=h1,
        json={
            "insurer_name": "Star Health Insurance",
            "policy_number": "SH123456789",
            "policyholder_name": "Patient One",
            "policy_type": "individual",
            "relationship_to_patient": "self",
            "sum_insured_paise": 50000000,
            "start_date": "2026-12-01",
            "expiry_date": "2027-11-30",
            "consent_given": True,
        },
    )
    assert r_dup.status_code == 409

    # RBAC: Patient 2 cannot see Patient 1's policies or call admin routes
    assert client.get("/patient/insurance/policies", headers=h2).json() == []
    assert client.get("/admin/insurance/overview", headers=h1).status_code == 403


def test_insurance_document_validation_reuse_and_isolation():
    ctx = _seed_roles_and_users()
    h1 = {"Authorization": f"Bearer {ctx['p1_token']}"}
    h2 = {"Authorization": f"Bearer {ctx['p2_token']}"}

    # Reject mismatched magic bytes
    r_bad = client.post(
        "/patient/insurance/documents",
        headers=h1,
        data={"doc_type": "insurance_card"},
        files={"file": ("fake.pdf", b"NOT_A_PDF", "application/pdf")},
    )
    assert r_bad.status_code == 422

    # Accept valid PDF
    r_pdf = client.post(
        "/patient/insurance/documents",
        headers=h1,
        data={"doc_type": "insurance_card"},
        files={"file": ("card.pdf", b"%PDF-1.4\n%test\n", "application/pdf")},
    )
    assert r_pdf.status_code == 200
    doc_id = r_pdf.json()["id"]

    # Patient 1 can download; Patient 2 cannot
    assert client.get(f"/patient/insurance/documents/{doc_id}/download", headers=h1).status_code == 200
    assert client.get(f"/patient/insurance/documents/{doc_id}/download", headers=h2).status_code == 404

    # Reuse existing clinical PatientFile
    r_reuse = client.post(
        "/patient/insurance/documents/reuse",
        headers=h1,
        json={
            "doc_type": "discharge_summary",
            "source_type": "reused_patient_file",
            "source_doc_id": ctx["pf1_id"],
        },
    )
    assert r_reuse.status_code == 200
    assert r_reuse.json()["source_type"] == "reused_patient_file"


def test_claim_lifecycle_settlement_and_refund_guards():
    ctx = _seed_roles_and_users()
    h1 = {"Authorization": f"Bearer {ctx['p1_token']}"}
    ha = {"Authorization": f"Bearer {ctx['admin_token']}"}

    pol_id = client.get("/patient/insurance/policies", headers=h1).json()[0]["id"]
    assert client.post(
        f"/admin/insurance/policies/{pol_id}/verify",
        headers=ha,
        json={"status": "verified", "notes": "Valid policy"},
    ).status_code == 200

    # Raise Claim 1 on pay1 (paid 500000, prior cancellation refund 100000 -> cap 400000)
    # Attempting to request 450000 (> remaining claimable balance 400000) must be rejected (422)
    assert (
        client.post(
            "/patient/insurance/claims",
            headers=h1,
            json={
                "policy_id": pol_id,
                "source_payment_type": "extra_care",
                "source_payment_id": ctx["pay1_id"],
                "requested_claim_paise": 450000,
            },
        ).status_code
        == 422
    )

    r_c1 = client.post(
        "/patient/insurance/claims",
        headers=h1,
        json={
            "policy_id": pol_id,
            "source_payment_type": "extra_care",
            "source_payment_id": ctx["pay1_id"],
            "requested_claim_paise": 400000,
        },
    )
    assert r_c1.status_code == 200
    c1_id = r_c1.json()["id"]

    # Duplicate claim on same payment blocked
    r_dup = client.post(
        "/patient/insurance/claims",
        headers=h1,
        json={
            "policy_id": pol_id,
            "source_payment_type": "extra_care",
            "source_payment_id": ctx["pay1_id"],
        },
    )
    assert r_dup.status_code == 409

    # Financial execution is gated by default (403) until Phase 6
    assert client.post(f"/admin/insurance/claims/{c1_id}/refund", headers=ha, json={}).status_code == 403
    assert client.post(
        f"/admin/insurance/claims/{c1_id}/settlement",
        headers=ha,
        json={
            "receiver_type": "vivoquest",
            "received_amount_paise": 450000,
            "utr_or_reference": "UTR123",
            "settlement_date": "2027-01-15",
            "settlement_evidence": "Bank NEFT receipt UTR123",
        },
    ).status_code == 403

    # Enable financial execution in test scope to verify Phase 1 settlement & refund state-machine guards
    prev_gate = settings.insurance_financial_execution_enabled
    settings.insurance_financial_execution_enabled = True
    try:
        # Cannot refund after only doc verification
        assert client.post(
            f"/admin/insurance/claims/{c1_id}/verify-documents",
            headers=ha,
            json={"status": "verified", "reason": "All clear"},
        ).status_code == 200
        assert client.post(f"/admin/insurance/claims/{c1_id}/refund", headers=ha, json={}).status_code == 409

        # Cannot refund after only claim approval
        assert client.post(
            f"/admin/insurance/claims/{c1_id}/status",
            headers=ha,
            json={
                "claim_status": "approved",
                "approved_amount_paise": 400000,
                "insurer_reference_no": "INS-99",
                "decision_evidence": "Insurer approval letter #99",
            },
        ).status_code == 200
        assert client.post(f"/admin/insurance/claims/{c1_id}/refund", headers=ha, json={}).status_code == 409

        # Record settlement received by VivoQuest (450000, but RemainingCap is 400000 due to 100000 cancellation refund)
        ha2 = {"Authorization": f"Bearer {ctx['admin2_token']}"}
        r_set = client.post(
            f"/admin/insurance/claims/{c1_id}/settlement",
            headers=ha,
            json={
                "receiver_type": "vivoquest",
                "received_amount_paise": 450000,
                "utr_or_reference": "UTR123",
                "settlement_date": "2027-01-15",
                "settlement_evidence": "Bank NEFT receipt UTR123",
            },
        )
        assert r_set.status_code == 200
        set1_id = next(s["id"] for s in r_set.json()["settlements"] if s["utr_or_reference"] == "UTR123")
        # Maker-checker: same admin cannot verify own settlement
        assert client.post(
            f"/admin/insurance/settlements/{set1_id}/verify",
            headers=ha,
            json={"status": "verified", "notes": "Self-check"},
        ).status_code == 403
        # Independent second admin verifies settlement receipt
        r_ver = client.post(
            f"/admin/insurance/settlements/{set1_id}/verify",
            headers=ha2,
            json={"status": "verified", "notes": "Bank UTR123 matched"},
        )
        assert r_ver.status_code == 200
        assert r_ver.json()["eligible_refund_paise"] == 400000

        # Attempting to refund > RemainingCap (450000) is blocked
        assert client.post(
            f"/admin/insurance/claims/{c1_id}/refund",
            headers=ha,
            json={"refund_amount_paise": 450000},
        ).status_code == 422

        # Valid refund (400000) succeeds and idempotent repeat does not double refund
        r_ref1 = client.post(f"/admin/insurance/claims/{c1_id}/refund", headers=ha, json={})
        assert r_ref1.status_code == 200
        assert r_ref1.json()["refund_status"] == "completed"
        ref_tx = r_ref1.json()["refund_transaction_ref"]

        r_ref2 = client.post(f"/admin/insurance/claims/{c1_id}/refund", headers=ha, json={})
        assert r_ref2.status_code == 200
        assert r_ref2.json()["refund_transaction_ref"] == ref_tx

        # Claim 2: Paid directly to patient -> refund must be permanently blocked
        r_c2 = client.post(
            "/patient/insurance/claims",
            headers=h1,
            json={
                "policy_id": pol_id,
                "source_payment_type": "extra_care",
                "source_payment_id": ctx["pay2_id"],
            },
        )
        assert r_c2.status_code == 200
        c2_id = r_c2.json()["id"]
        client.post(f"/admin/insurance/claims/{c2_id}/verify-documents", headers=ha, json={"status": "verified", "reason": "OK"})
        client.post(
            f"/admin/insurance/claims/{c2_id}/status",
            headers=ha,
            json={
                "claim_status": "approved",
                "approved_amount_paise": 300000,
                "insurer_reference_no": "INS-DIRECT-1",
                "decision_evidence": "Direct settlement letter",
            },
        )
        r_set2 = client.post(
            f"/admin/insurance/claims/{c2_id}/settlement",
            headers=ha,
            json={
                "receiver_type": "patient",
                "received_amount_paise": 300000,
                "utr_or_reference": "DIRECT-1",
                "settlement_date": "2027-01-15",
                "settlement_evidence": "Direct settlement advice DIRECT-1",
            },
        )
        assert r_set2.status_code == 200
        assert r_set2.json()["settlement_status"] == "paid_directly_to_patient"
        assert r_set2.json()["refund_status"] == "not_eligible"
        assert client.post(f"/admin/insurance/claims/{c2_id}/refund", headers=ha, json={}).status_code == 409
    finally:
        settings.insurance_financial_execution_enabled = prev_gate


def test_phase4_doc_requests_resubmission_versions_family_and_consent_withdrawal():
    ctx = _seed_roles_and_users()
    h1 = {"Authorization": f"Bearer {ctx['p1_token']}"}
    ha = {"Authorization": f"Bearer {ctx['admin_token']}"}

    # Create a read-only family user with active FamilyConsent
    db = SessionLocal()
    try:
        fam_role = db.query(Role).filter(Role.name == "family").first()
        fam_u = db.query(User).filter(User.email == "ins_fam@test.local").first()
        if not fam_u:
            fam_u = User(
                email="ins_fam@test.local",
                password_hash=hash_password("Pass123!"),
                full_name="Family Reader",
                role_id=fam_role.id,
                is_active=True,
            )
            db.add(fam_u)
            db.commit()
            db.refresh(fam_u)
        fc = db.query(FamilyConsent).filter(FamilyConsent.family_user_id == fam_u.id).first()
        if not fc:
            db.add(
                FamilyConsent(
                    patient_id=ctx["p1_id"],
                    family_user_id=fam_u.id,
                    granted_by_user_id=ctx["p1_id"],
                    relation="spouse",
                    can_view_plan=True,
                    is_active=True,
                )
            )
            db.commit()
        fam_token = create_access_token(fam_u.id, "family")
    finally:
        db.close()

    hf = {"Authorization": f"Bearer {fam_token}"}
    # Family can read dashboard, but cannot write/upload/submit consent
    assert client.get("/patient/insurance/dashboard", headers=hf).status_code == 200
    assert (
        client.post(
            "/patient/insurance/documents",
            headers=hf,
            data={"doc_type": "insurance_card"},
            files={"file": ("card.pdf", b"%PDF-1.4\n%fam\n", "application/pdf")},
        ).status_code
        == 403
    )

    pol_id = client.get("/patient/insurance/policies", headers=h1).json()[0]["id"]
    claims = client.get("/patient/insurance/claims", headers=h1).json()
    c1_id = claims[0]["id"]

    # Upload initial doc v1 attached to claim
    r_up = client.post(
        "/patient/insurance/documents",
        headers=h1,
        data={"doc_type": "policy_document", "policy_id": str(pol_id), "claim_id": str(c1_id)},
        files={"file": ("policy_v1.pdf", b"%PDF-1.4\n%v1\n", "application/pdf")},
    )
    assert r_up.status_code == 200
    doc_v1_id = r_up.json()["id"]
    assert r_up.json()["version_number"] == 1

    # Verify download has private no-store cache headers
    dl_res = client.get(f"/patient/insurance/documents/{doc_v1_id}/download", headers=h1)
    assert dl_res.status_code == 200
    assert "no-store" in dl_res.headers.get("cache-control", "")

    # Admin requests additional document -> patient sees request & resubmits v2
    r_req = client.post(
        "/admin/insurance/document-requests",
        headers=ha,
        json={
            "claim_id": c1_id,
            "policy_id": pol_id,
            "doc_type": "policy_document",
            "reason": "First page blurry",
            "instructions": "Please upload a clearer copy of your policy.",
        },
    )
    # Uploading a new document to a verified claim triggers re-verification ('resubmitted'),
    # so requesting an additional document is now valid (200) and moves claim to 'additional_docs_required'
    assert r_req.status_code == 200
    assert client.get("/patient/insurance/dashboard", headers=h1).json()["open_document_requests_count"] >= 1

    # Verify invalid state transition: verify doc_v1, then try to reject it directly (409)
    assert client.post(
        f"/admin/insurance/documents/{doc_v1_id}/verify",
        headers=ha,
        json={"status": "verified", "reason": "Verified v1"},
    ).status_code == 200
    assert client.post(
        f"/admin/insurance/documents/{doc_v1_id}/verify",
        headers=ha,
        json={"status": "rejected", "reason": "Cannot reject verified directly"},
    ).status_code == 409

    # Patient resubmits doc -> creates v2, preserves v1, and triggers re-verification
    r_resub = client.post(
        f"/patient/insurance/documents/{doc_v1_id}/resubmit",
        headers=h1,
        files={"file": ("policy_v2.pdf", b"%PDF-1.4\n%v2\n", "application/pdf")},
    )
    assert r_resub.status_code == 200
    assert r_resub.json()["version_number"] == 2
    assert r_resub.json()["previous_document_id"] == doc_v1_id
    assert r_resub.json()["verification_status"] == "resubmitted"

    # Consent withdrawal prevents future claims while keeping policy/claim history
    r_wd = client.post(f"/patient/insurance/policies/{pol_id}/withdraw-consent", headers=h1)
    assert r_wd.status_code == 200
    assert r_wd.json()["consent_given"] is False
    consents = client.get("/patient/insurance/consents", headers=h1).json()
    assert any(c["status"] == "withdrawn" for c in consents)


def test_phase5_package_submission_queries_decisions_and_withdrawal():
    ctx = _seed_roles_and_users()
    h1 = {"Authorization": f"Bearer {ctx['p1_token']}"}
    ha = {"Authorization": f"Bearer {ctx['admin_token']}"}

    # Re-register a consented policy + fresh paid CareRequest for Phase 5 lifecycle test
    db = SessionLocal()
    try:
        pat_u1 = db.query(User).filter(User.email == "ins_pat1@test.local").first()
        cr3 = CareRequest(
            patient_id=ctx["p1_id"],
            care_type="FULL_DAY",
            staff_type="nursing",
            start_date="2027-01-10",
            duration_text="2 days",
            hours_per_day=8,
            status="paid",
        )
        db.add(cr3)
        db.flush()
        pay3 = ExtraCarePayment(
            care_request_id=cr3.id,
            patient_id=ctx["p1_id"],
            initiated_by=pat_u1.id,
            provider="mock",
            gateway_order_id="ord_ins_p5",
            gateway_payment_id="pay_ins_p5",
            amount_paise=600000,
            refund_amount_paise=0,
            status="paid",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
        )
        db.add(pay3)
        db.commit()
        db.refresh(pay3)
        pay3_id = pay3.id
    finally:
        db.close()

    r_pol = client.post(
        "/patient/insurance/policies",
        headers=h1,
        json={
            "insurer_name": "HDFC Ergo",
            "policy_number": "HE987654321",
            "policyholder_name": "Patient One",
            "policy_type": "individual",
            "relationship_to_patient": "self",
            "sum_insured_paise": 50000000,
            "start_date": "2026-12-01",
            "expiry_date": "2027-11-30",
            "consent_given": True,
        },
    )
    assert r_pol.status_code == 200
    pol_id = r_pol.json()["id"]

    r_doc = client.post(
        "/patient/insurance/documents",
        headers=h1,
        data={"doc_type": "policy_document", "policy_id": str(pol_id)},
        files={"file": ("policy_he.pdf", b"%PDF-1.4\n%he\n", "application/pdf")},
    )
    assert r_doc.status_code == 200
    doc_id = r_doc.json()["id"]

    r_cl = client.post(
        "/patient/insurance/claims",
        headers=h1,
        json={
            "policy_id": pol_id,
            "source_payment_type": "extra_care",
            "source_payment_id": pay3_id,
            "service_category": "home_nursing_visits",
            "requested_claim_paise": 600000,
            "document_ids": [doc_id],
        },
    )
    assert r_cl.status_code == 200
    cid = r_cl.json()["id"]
    assert r_cl.json()["claim_status"] == "submitted_to_vivoquest"

    # Verify docs -> prepare package -> submit manually
    assert client.post(f"/admin/insurance/claims/{cid}/verify-documents", headers=ha, json={"status": "verified", "reason": "OK"}).status_code == 200
    r_pkg = client.post(f"/admin/insurance/claims/{cid}/prepare-package", headers=ha)
    assert r_pkg.status_code == 200
    assert r_pkg.json()["package_ready"] is True
    assert r_pkg.json()["claim_status"] == "ready_for_submission"
    assert client.get(f"/admin/insurance/claims/{cid}/package", headers=ha).status_code == 200

    # Automated API submission blocked (403)
    assert (
        client.post(
            f"/admin/insurance/claims/{cid}/submit",
            headers=ha,
            json={
                "submission_method": "api",
                "submission_channel": "api.insurer.local",
                "external_claim_ref": "EXT-1",
                "submission_evidence": "API ack",
            },
        ).status_code
        == 403
    )

    # Manual portal submission succeeds, duplicate blocked (409)
    r_sub = client.post(
        f"/admin/insurance/claims/{cid}/submit",
        headers=ha,
        json={
            "submission_method": "manual_portal",
            "submission_channel": "https://portal.hdfcergo.example",
            "external_claim_ref": "HE-CLM-555",
            "tpa_name": "MediAssist",
            "tpa_reference_no": "MA-777",
            "submission_evidence": "Portal receipt #555",
        },
    )
    assert r_sub.status_code == 200
    assert r_sub.json()["claim_status"] == "submitted_to_insurer"
    assert r_sub.json()["insurer_reference_no"] == "HE-CLM-555"

    assert (
        client.post(
            f"/admin/insurance/claims/{cid}/submit",
            headers=ha,
            json={
                "submission_method": "manual_portal",
                "submission_channel": "https://portal.hdfcergo.example",
                "external_claim_ref": "HE-CLM-555",
                "submission_evidence": "Dup",
            },
        ).status_code
        == 409
    )

    # Insurer query -> patient uploads doc -> admin re-verifies -> admin submits query response
    r_q = client.post(
        f"/admin/insurance/claims/{cid}/queries",
        headers=ha,
        json={
            "query_reference": "Q-101",
            "received_date": "2027-01-12",
            "requested_info": "Need discharge summary",
            "requested_doc_type": "discharge_summary",
            "patient_instructions": "Please upload your hospital discharge summary.",
        },
    )
    assert r_q.status_code == 200
    assert r_q.json()["claim_status"] == "insurer_query_received"
    qid = r_q.json()["insurer_queries"][0]["id"]

    assert (
        client.post(
            "/patient/insurance/documents",
            headers=h1,
            data={"doc_type": "discharge_summary", "policy_id": str(pol_id), "claim_id": str(cid)},
            files={"file": ("ds.pdf", b"%PDF-1.4\n%ds\n", "application/pdf")},
        ).status_code
        == 200
    )
    assert client.post(f"/admin/insurance/claims/{cid}/verify-documents", headers=ha, json={"status": "verified", "reason": "DS verified"}).status_code == 200
    r_qr = client.post(
        f"/admin/insurance/claims/{cid}/queries/{qid}/respond",
        headers=ha,
        json={"supporting_evidence": "Uploaded DS to portal ref #Q-101-R"},
    )
    assert r_qr.status_code == 200
    assert r_qr.json()["claim_status"] == "additional_info_submitted"

    # Partial approval requires evidence & computes disallowed amount; settlement remains pending
    assert (
        client.post(
            f"/admin/insurance/claims/{cid}/status",
            headers=ha,
            json={"claim_status": "partially_approved", "approved_amount_paise": 450000},
        ).status_code
        == 422
    )
    r_pa = client.post(
        f"/admin/insurance/claims/{cid}/status",
        headers=ha,
        json={
            "claim_status": "partially_approved",
            "approved_amount_paise": 450000,
            "decision_date": "2027-01-15",
            "decision_evidence": "Approval letter #HE-450",
        },
    )
    assert r_pa.status_code == 200
    assert r_pa.json()["approved_amount_paise"] == 450000
    assert r_pa.json()["disallowed_amount_paise"] == 150000
    assert r_pa.json()["settlement_status"] == "pending"
    assert r_pa.json()["refund_status"] == "not_eligible"

    # Cannot close claim while settlement is pending (409)
    assert (
        client.post(
            f"/admin/insurance/claims/{cid}/status",
            headers=ha,
            json={"claim_status": "closed"},
        ).status_code
        == 409
    )


def test_phase6_partial_settlements_multi_refunds_timeout_webhooks_and_concurrency():
    from datetime import timezone, timedelta
    from unittest.mock import patch
    from fastapi import HTTPException
    from app.database import SessionLocal
    from app.models import ExtraCarePayment, CareRequest, Patient, User
    from app.payment_gateway import MockGateway, RefundResult

    ctx = _seed_roles_and_users()
    h1 = {"Authorization": f"Bearer {ctx['p1_token']}"}
    ha = {"Authorization": f"Bearer {ctx['admin_token']}"}
    ha2 = {"Authorization": f"Bearer {ctx['admin2_token']}"}

    db = SessionLocal()
    try:
        p1 = db.query(Patient).filter(Patient.id == ctx["p1_id"]).first()
        pat_u1 = db.query(User).filter(User.email == "ins_pat1@test.local").first()
        pay_p6 = db.query(ExtraCarePayment).filter(ExtraCarePayment.gateway_order_id == "ord_ins_p6").first()
        if not pay_p6:
            cr_p6 = CareRequest(
                patient_id=p1.id,
                care_type="FULL_DAY",
                staff_type="nursing",
                start_date="2027-01-05",
                duration_text="1 day",
                hours_per_day=8,
                status="paid",
            )
            db.add(cr_p6)
            db.flush()
            pay_p6 = ExtraCarePayment(
                care_request_id=cr_p6.id,
                patient_id=p1.id,
                initiated_by=pat_u1.id,
                provider="mock",
                gateway_order_id="ord_ins_p6",
                gateway_payment_id="pay_ins_p6",
                amount_paise=500000,
                refund_amount_paise=50000,
                status="partially_refunded",
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            )
            db.add(pay_p6)
            db.commit()
            db.refresh(pay_p6)
        pay_p6_id = pay_p6.id
    finally:
        db.close()

    r_pol = client.post(
        "/patient/insurance/policies",
        headers=h1,
        json={
            "insurer_name": "ICICI Lombard",
            "policy_number": "IL66778899",
            "policyholder_name": "Patient One",
            "policy_type": "individual",
            "relationship_to_patient": "self",
            "sum_insured_paise": 50000000,
            "start_date": "2026-01-01",
            "expiry_date": "2028-12-31",
            "consent_given": True,
            "consent_version": "v1",
        },
    )
    assert r_pol.status_code == 200
    pol_id = r_pol.json()["id"]

    r_c = client.post(
        "/patient/insurance/claims",
        headers=h1,
        json={
            "policy_id": pol_id,
            "source_payment_type": "extra_care",
            "source_payment_id": pay_p6_id,
            "requested_claim_paise": 450000,
        },
    )
    assert r_c.status_code == 200
    cid = r_c.json()["id"]

    assert client.post(f"/admin/insurance/claims/{cid}/verify-documents", headers=ha, json={"status": "verified", "reason": "OK"}).status_code == 200
    assert client.post(
        f"/admin/insurance/claims/{cid}/status",
        headers=ha,
        json={
            "claim_status": "approved",
            "approved_amount_paise": 400000,
            "insurer_reference_no": "ICICI-P6-1",
            "decision_evidence": "Approval Letter P6",
        },
    ).status_code == 200

    prev_gate = settings.insurance_financial_execution_enabled
    prev_env = settings.env
    prev_provider = settings.payment_provider
    prev_test_mode = settings.payment_test_mode
    settings.insurance_financial_execution_enabled = True
    try:
        # Production Razorpay live execution must be blocked even when feature flag is True
        settings.env = "production"
        settings.payment_provider = "razorpay"
        settings.payment_test_mode = False
        assert client.post(
            f"/admin/insurance/claims/{cid}/settlement",
            headers=ha,
            json={
                "receiver_type": "vivoquest",
                "received_amount_paise": 200000,
                "utr_or_reference": "UTR-PROD-BLK",
                "settlement_date": "2027-01-15",
                "settlement_evidence": "Prod block test evidence",
            },
        ).status_code == 403
        settings.env = prev_env
        settings.payment_provider = prev_provider
        settings.payment_test_mode = prev_test_mode

        # Installment 1: 200000 paise
        r_s1 = client.post(
            f"/admin/insurance/claims/{cid}/settlement",
            headers=ha,
            json={
                "receiver_type": "vivoquest",
                "received_amount_paise": 200000,
                "utr_or_reference": "UTR-P6-1",
                "payment_method": "neft",
                "settlement_date": "2027-01-15",
                "settlement_evidence": "NEFT receipt UTR-P6-1",
            },
        )
        assert r_s1.status_code == 200
        s1_id = next(s["id"] for s in r_s1.json()["settlements"] if s["utr_or_reference"] == "UTR-P6-1")
        assert client.post(f"/admin/insurance/settlements/{s1_id}/verify", headers=ha, json={"status": "verified"}).status_code == 403
        assert client.post(f"/admin/insurance/settlements/{s1_id}/verify", headers=ha2, json={"status": "verified", "notes": "NEFT matched"}).status_code == 200

        # Eligibility after 1st verified installment: min(cap=450000, funds=200000, approved=400000) = 200000
        r_elig1 = client.get(f"/admin/insurance/claims/{cid}/refund-eligibility", headers=ha)
        assert r_elig1.status_code == 200
        assert r_elig1.json()["max_eligible_refund_paise"] == 200000

        # Exceeding cap blocked (422)
        assert client.post(
            f"/admin/insurance/claims/{cid}/refund-intents",
            headers=ha,
            json={"refund_amount_paise": 250000, "idempotency_key": "k-over"},
        ).status_code == 422

        # Create refund intent 1 (200000), approve by admin2, execute with simulated 502 timeout -> reconciliation_required
        r_ri1 = client.post(
            f"/admin/insurance/claims/{cid}/refund-intents",
            headers=ha,
            json={"refund_amount_paise": 200000, "settlement_id": s1_id, "idempotency_key": "k-p6-1"},
        )
        assert r_ri1.status_code == 200
        ref1_id = r_ri1.json()["id"]
        assert client.post(f"/admin/insurance/refunds/{ref1_id}/approve", headers=ha2, json={"notes": "Approved"}).status_code == 200

        def _timeout_refund(self, payment_id, amount_paise, notes=None):
            raise HTTPException(status_code=502, detail="Gateway timeout")

        with patch.object(MockGateway, "refund", _timeout_refund):
            r_exec_fail = client.post(f"/admin/insurance/refunds/{ref1_id}/execute", headers=ha)
            assert r_exec_fail.status_code == 502
        assert client.get(f"/admin/insurance/claims/{cid}", headers=ha).json()["refund_status"] == "reconciliation_required"
        assert client.post(f"/admin/insurance/refunds/{ref1_id}/execute", headers=ha).status_code == 409

        # Reconcile via gateway fetch_payment_refunds
        with patch.object(
            MockGateway,
            "fetch_payment_refunds",
            lambda self, pid: [{"id": "rfnd_reconciled_1", "amount": 200000, "status": "processed", "notes": {"insurance_refund_ref": r_ri1.json()["refund_ref"]}}],
        ):
            r_rec = client.post(f"/admin/insurance/refunds/{ref1_id}/reconcile", headers=ha)
            assert r_rec.status_code == 200
            assert r_rec.json()["status"] == "completed"

        # Installment 2: 150000 paise -> verified -> refund intent 2 -> webhook refund.processed + idempotent duplicate
        r_s2 = client.post(
            f"/admin/insurance/claims/{cid}/settlement",
            headers=ha,
            json={
                "receiver_type": "vivoquest",
                "received_amount_paise": 150000,
                "utr_or_reference": "UTR-P6-2",
                "payment_method": "neft",
                "settlement_date": "2027-01-16",
                "settlement_evidence": "NEFT receipt UTR-P6-2",
            },
        )
        assert r_s2.status_code == 200
        s2_id = next(s["id"] for s in r_s2.json()["settlements"] if s["utr_or_reference"] == "UTR-P6-2")
        assert client.post(f"/admin/insurance/settlements/{s2_id}/verify", headers=ha2, json={"status": "verified", "notes": "Installment 2 matched"}).status_code == 200

        r_ri2 = client.post(
            f"/admin/insurance/claims/{cid}/refund-intents",
            headers=ha,
            json={"refund_amount_paise": 150000, "settlement_id": s2_id, "idempotency_key": "k-p6-2"},
        )
        assert r_ri2.status_code == 200
        ref2_id = r_ri2.json()["id"]
        assert client.post(f"/admin/insurance/refunds/{ref2_id}/approve", headers=ha2, json={}).status_code == 200

        with patch.object(
            MockGateway,
            "refund",
            lambda self, pid, amt, notes=None: RefundResult(refund_id="rfnd_wh_2", status="created"),
        ):
            r_exec2 = client.post(f"/admin/insurance/refunds/{ref2_id}/execute", headers=ha)
            assert r_exec2.status_code == 200
            assert r_exec2.json()["refund_status"] in ("processing", "completed")

        # Deliver Razorpay refund.processed webhook: unsigned must be 403, signed twice must succeed & deduplicate
        wh_payload = {
            "event": "refund.processed",
            "payload": {"refund": {"entity": {"id": "rfnd_wh_2", "payment_id": "pay_ins_p6", "amount": 150000, "status": "processed"}}},
        }
        assert client.post("/api/payments/webhook/razorpay", json=wh_payload, headers={"x-razorpay-event-id": "evt_p6_1"}).status_code == 403
        with patch.object(MockGateway, "verify_webhook", lambda self, body, sig: True):
            r_wh1 = client.post("/api/payments/webhook/razorpay", json=wh_payload, headers={"x-razorpay-event-id": "evt_p6_1", "X-Razorpay-Signature": "test_sig"})
            assert r_wh1.status_code == 200
            r_wh2 = client.post("/api/payments/webhook/razorpay", json=wh_payload, headers={"x-razorpay-event-id": "evt_p6_1", "X-Razorpay-Signature": "test_sig"})
            assert r_wh2.status_code == 200

        r_list_ref = client.get("/admin/insurance/refunds", headers=ha)
        assert r_list_ref.status_code == 200
        assert any(x["id"] == ref2_id and x["status"] == "completed" for x in r_list_ref.json())

        r_rep = client.get("/admin/insurance/reports", headers=ha)
        assert r_rep.status_code == 200
        assert r_rep.json()["total_settlement_received_paise"] >= 350000
        assert r_rep.json()["total_refunded_paise"] >= 350000
    finally:
        settings.insurance_financial_execution_enabled = prev_gate
        settings.env = prev_env
        settings.payment_provider = prev_provider
        settings.payment_test_mode = prev_test_mode


def test_phase6_1_concurrency_gateway_balance_gates_and_maker_checker():
    import uuid
    from concurrent.futures import ThreadPoolExecutor
    from datetime import timezone, timedelta
    from unittest.mock import patch
    from app.database import SessionLocal
    from app.models import ExtraCarePayment, CareRequest, Patient, User
    from app.payment_gateway import MockGateway, RazorpayGateway

    tag = uuid.uuid4().hex[:8]
    ctx = _seed_roles_and_users()
    h1 = {"Authorization": f"Bearer {ctx['p1_token']}"}
    ha = {"Authorization": f"Bearer {ctx['admin_token']}"}
    ha2 = {"Authorization": f"Bearer {ctx['admin2_token']}"}

    db = SessionLocal()
    try:
        p1 = db.query(Patient).filter(Patient.id == ctx["p1_id"]).first()
        pat_u1 = db.query(User).filter(User.email == "ins_pat1@test.local").first()
        cr_c = CareRequest(
            patient_id=p1.id,
            care_type="FULL_DAY",
            staff_type="nursing",
            start_date="2027-01-06",
            duration_text="1 day",
            hours_per_day=8,
            status="paid",
        )
        db.add(cr_c)
        db.flush()
        pay_c = ExtraCarePayment(
            care_request_id=cr_c.id,
            patient_id=p1.id,
            initiated_by=pat_u1.id,
            provider="mock",
            gateway_order_id=f"ord_ins_p61_{tag}",
            gateway_payment_id=f"pay_ins_p61_{tag}",
            amount_paise=400000,
            refund_amount_paise=0,
            status="paid",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
        )
        db.add(pay_c)
        db.commit()
        db.refresh(pay_c)
        pay_c_id = pay_c.id
    finally:
        db.close()

    r_pol = client.post(
        "/patient/insurance/policies",
        headers=h1,
        json={
            "insurer_name": "HDFC ERGO",
            "policy_number": "HE61616161",
            "policyholder_name": "Patient One",
            "policy_type": "individual",
            "relationship_to_patient": "self",
            "sum_insured_paise": 50000000,
            "start_date": "2026-01-01",
            "expiry_date": "2028-12-31",
            "consent_given": True,
            "consent_version": "v1",
        },
    )
    assert r_pol.status_code == 200
    pol_id = r_pol.json()["id"]

    r_c = client.post(
        "/patient/insurance/claims",
        headers=h1,
        json={
            "policy_id": pol_id,
            "source_payment_type": "extra_care",
            "source_payment_id": pay_c_id,
            "requested_claim_paise": 400000,
        },
    )
    assert r_c.status_code == 200
    cid = r_c.json()["id"]
    assert client.post(f"/admin/insurance/claims/{cid}/verify-documents", headers=ha, json={"status": "verified", "reason": "OK"}).status_code == 200
    assert client.post(
        f"/admin/insurance/claims/{cid}/status",
        headers=ha,
        json={"claim_status": "approved", "approved_amount_paise": 400000, "insurer_reference_no": "HE-61", "decision_evidence": "Approval HE-61"},
    ).status_code == 200

    prev_gate = settings.insurance_financial_execution_enabled
    prev_env = settings.env
    prev_provider = settings.payment_provider
    prev_test_mode = settings.payment_test_mode
    prev_key = settings.razorpay_key_id
    settings.insurance_financial_execution_enabled = True
    try:
        # 1. Environment & gateway gate checks
        settings.env = "staging"
        settings.payment_provider = "razorpay"
        settings.payment_test_mode = False
        assert client.post(
            f"/admin/insurance/claims/{cid}/settlement",
            headers=ha,
            json={"receiver_type": "vivoquest", "received_amount_paise": 200000, "utr_or_reference": "UTR-G1", "settlement_date": "2027-01-16", "settlement_evidence": "Receipt G1"},
        ).status_code == 403

        settings.payment_test_mode = True
        settings.razorpay_key_id = "rzp_live_forbidden"
        assert client.post(
            f"/admin/insurance/claims/{cid}/settlement",
            headers=ha,
            json={"receiver_type": "vivoquest", "received_amount_paise": 200000, "utr_or_reference": "UTR-G2", "settlement_date": "2027-01-16", "settlement_evidence": "Receipt G2"},
        ).status_code == 403

        settings.env = "production"
        settings.payment_provider = "mock"
        assert client.post(
            f"/admin/insurance/claims/{cid}/settlement",
            headers=ha,
            json={"receiver_type": "vivoquest", "received_amount_paise": 200000, "utr_or_reference": "UTR-G3", "settlement_date": "2027-01-16", "settlement_evidence": "Receipt G3"},
        ).status_code == 403

        settings.env = prev_env
        settings.payment_provider = prev_provider
        settings.payment_test_mode = prev_test_mode
        settings.razorpay_key_id = prev_key

        # Record & maker-checker verify 200000 paise settlement
        r_s = client.post(
            f"/admin/insurance/claims/{cid}/settlement",
            headers=ha,
            json={"receiver_type": "vivoquest", "received_amount_paise": 200000, "utr_or_reference": f"UTR-P61-{tag}", "settlement_date": "2027-01-16", "settlement_evidence": "Receipt P61"},
        )
        assert r_s.status_code == 200
        s_id = next(s["id"] for s in r_s.json()["settlements"] if s["utr_or_reference"] == f"UTR-P61-{tag}")
        assert client.post(f"/admin/insurance/settlements/{s_id}/verify", headers=ha2, json={"status": "verified", "notes": "OK"}).status_code == 200

        # 2. Gateway balance check: if MockGateway.fetch_payment_details reports only 100000 refundable, 150000 is blocked (422)
        with patch.object(MockGateway, "fetch_payment_details", lambda self, pid: {"amount": 400000, "amount_refunded": 300000, "status": "captured"}):
            assert client.post(
                f"/admin/insurance/claims/{cid}/refund-intents",
                headers=ha,
                json={"refund_amount_paise": 150000, "settlement_id": s_id, "idempotency_key": f"k-gw-cap-{tag}"},
            ).status_code == 422

        # If Razorpay test-mode cannot fetch payment details, block with 409
        settings.payment_provider = "razorpay"
        settings.payment_test_mode = True
        settings.razorpay_key_id = "rzp_test_unit"
        with patch.object(RazorpayGateway, "fetch_payment_details", lambda self, pid: None):
            assert client.post(
                f"/admin/insurance/claims/{cid}/refund-intents",
                headers=ha,
                json={"refund_amount_paise": 100000, "settlement_id": s_id, "idempotency_key": f"k-gw-none-{tag}"},
            ).status_code == 409
        settings.payment_provider = prev_provider
        settings.payment_test_mode = prev_test_mode
        settings.razorpay_key_id = prev_key

        # 3. PostgreSQL concurrent refund-intent creation: two threads each request 200000 -> only 1 succeeds
        def _create_intent(idx: int):
            return client.post(
                f"/admin/insurance/claims/{cid}/refund-intents",
                headers=ha,
                json={"refund_amount_paise": 200000, "settlement_id": s_id, "idempotency_key": f"k-conc-{tag}-{idx}"},
            )

        with ThreadPoolExecutor(max_workers=2) as pool:
            res_list = list(pool.map(_create_intent, [1, 2]))
        codes = sorted(r.status_code for r in res_list)
        assert codes[0] == 200 and codes[1] in (409, 422), f"Unexpected concurrent codes: {codes}"
        winner = next(r.json() for r in res_list if r.status_code == 200)
        win_id = winner["id"]

        # 4. Maker-checker on refund approval: creator (ha) cannot self-approve (403); ha2 can approve (200)
        assert client.post(f"/admin/insurance/refunds/{win_id}/approve", headers=ha, json={}).status_code == 403
        assert client.post(f"/admin/insurance/refunds/{win_id}/approve", headers=ha2, json={"notes": "Approved by admin2"}).status_code == 200

        # 5. Concurrent/subsequent cancellation refund on same ExtraCarePayment must be blocked (409) because 200000 is reserved (400000 - 200000 < 400000)
        assert client.post(f"/admin/extra-care-payments/{pay_c_id}/confirm-refund", headers=ha).status_code == 409

        # 6. Webhook currency mismatch triggers reconciliation_required
        bad_cur_wh = {
            "event": "refund.processed",
            "payload": {"refund": {"entity": {"id": f"rfnd_cur_bad_{tag}", "payment_id": f"pay_ins_p61_{tag}", "amount": 200000, "currency": "USD", "status": "processed", "notes": {"insurance_refund_ref": winner["refund_ref"]}}}},
        }
        with patch.object(MockGateway, "verify_webhook", lambda self, body, sig: True):
            r_cur = client.post("/api/payments/webhook/razorpay", json=bad_cur_wh, headers={"x-razorpay-event-id": f"evt_cur_bad_{tag}", "X-Razorpay-Signature": "sig"})
            assert r_cur.status_code == 200
            assert r_cur.json().get("reconciliation_required") is True
    finally:
        settings.insurance_financial_execution_enabled = prev_gate
        settings.env = prev_env
        settings.payment_provider = prev_provider
        settings.payment_test_mode = prev_test_mode
        settings.razorpay_key_id = prev_key





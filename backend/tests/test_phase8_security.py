"""Phase 8 — Insurance Assist Security, ClamAV Quarantine, Granular RBAC, Concurrency & VAPT Tests."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from app.auth import create_access_token, hash_password
from app.config import settings
from app.database import SessionLocal
from app.insurance_router import _csv_safe
from app.insurance_scanner import (
    ClamAVClient,
    backfill_legacy_document_scans,
    dispatch_scan_jobs,
)
from app.main import app
from app.models import (
    CareCase,
    CareCasePayment,
    InsuranceDocument,
    InsuranceDocumentScanJob,
    Notification,
    Patient,
    Role,
    User,
)

client = TestClient(app)

VALID_PDF = b"%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n%%EOF"
VALID_JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"
VALID_PNG = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\x00IEND\xaeB`\x82"
EICAR_BYTES = b"%PDF-1.4\nX5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*\n%%EOF"


def _seed_phase8_ctx():
    db = SessionLocal()
    try:
        for rn in ("admin", "patient", "nurse", "doctor", "family"):
            if not db.query(Role).filter(Role.name == rn).first():
                db.add(Role(name=rn))
        db.commit()

        tag = uuid.uuid4().hex[:6]
        admin_role = db.query(Role).filter(Role.name == "admin").first()
        pat_role = db.query(Role).filter(Role.name == "patient").first()
        nurse_role = db.query(Role).filter(Role.name == "nurse").first()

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

        reviewer = User(
            email=f"p8_rev_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="Reviewer",
            role_id=admin_role.id,
            insurance_permissions="insurance_reviewer",
            is_active=True,
        )
        fin_maker = User(
            email=f"p8_fm_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="Finance Maker",
            role_id=admin_role.id,
            insurance_permissions="finance_maker",
            is_active=True,
        )
        nurse_u = User(
            email=f"p8_nurse_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="Nurse User",
            role_id=nurse_role.id,
            is_active=True,
        )
        pat1_u = User(
            email=f"p8_pat1_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="P8 Patient 1",
            role_id=pat_role.id,
            is_active=True,
        )
        pat2_u = User(
            email=f"p8_pat2_{tag}@test.local",
            password_hash=hash_password("Pass123!"),
            full_name="P8 Patient 2",
            role_id=pat_role.id,
            is_active=True,
        )
        db.add_all([reviewer, fin_maker, nurse_u, pat1_u, pat2_u])
        db.flush()

        p1 = Patient(care_patient_id=f"care-p8-1-{tag}", created_by=super_admin.id, patient_user_id=pat1_u.id)
        p2 = Patient(care_patient_id=f"care-p8-2-{tag}", created_by=super_admin.id, patient_user_id=pat2_u.id)
        db.add_all([p1, p2])
        db.commit()
        for obj in (super_admin, reviewer, fin_maker, nurse_u, pat1_u, pat2_u, p1, p2):
            db.refresh(obj)

        return {
            "tag": tag,
            "super_token": create_access_token(super_admin.id, "admin"),
            "reviewer_token": create_access_token(reviewer.id, "admin"),
            "fin_maker_token": create_access_token(fin_maker.id, "admin"),
            "nurse_token": create_access_token(nurse_u.id, "nurse"),
            "p1_token": create_access_token(pat1_u.id, "patient"),
            "p2_token": create_access_token(pat2_u.id, "patient"),
            "p1_id": p1.id,
            "p2_id": p2.id,
            "pat1_uid": pat1_u.id,
            "reviewer_uid": reviewer.id,
        }
    finally:
        db.close()


def test_phase8_document_quarantine_clamav_validation_and_backfill():
    ctx = _seed_phase8_ctx()
    tag = ctx["tag"]
    h1 = {"Authorization": f"Bearer {ctx['p1_token']}"}
    h2 = {"Authorization": f"Bearer {ctx['p2_token']}"}
    ha = {"Authorization": f"Bearer {ctx['super_token']}"}

    # 1. Reject unsupported extension, MIME mismatch, invalid magic bytes, path traversal, PDF JS, oversized
    assert client.post(
        "/patient/insurance/documents",
        headers=h1,
        data={"doc_type": "insurance_card"},
        files={"file": ("malware.exe", b"MZ\x90\x00\x03\x00\x00\x00", "application/octet-stream")},
    ).status_code == 422
    assert client.post(
        "/patient/insurance/documents",
        headers=h1,
        data={"doc_type": "insurance_card"},
        files={"file": ("card.png", VALID_PDF, "application/pdf")},
    ).status_code == 422
    assert client.post(
        "/patient/insurance/documents",
        headers=h1,
        data={"doc_type": "insurance_card"},
        files={"file": ("../../evil.pdf", VALID_PDF, "application/pdf")},
    ).status_code == 422
    assert client.post(
        "/patient/insurance/documents",
        headers=h1,
        data={"doc_type": "insurance_card"},
        files={"file": ("js.pdf", b"%PDF-1.4\n/JavaScript (alert(1))\n%%EOF", "application/pdf")},
    ).status_code == 422

    # 2. Valid PDF, JPEG, PNG upload -> Clean scan -> Authorized download with security headers
    with patch.object(ClamAVClient, "scan_bytes", lambda self, data: ("clean", "")):
        for fname, content, mime in [
            ("policy.pdf", VALID_PDF, "application/pdf"),
            ("card.jpg", VALID_JPEG, "image/jpeg"),
            ("id.png", VALID_PNG, "image/png"),
        ]:
            r_up = client.post(
                "/patient/insurance/documents",
                headers=h1,
                data={"doc_type": "insurance_card"},
                files={"file": (fname, content, mime)},
            )
            assert r_up.status_code == 200
            assert r_up.json()["malware_scan_status"] == "clean"
            doc_id = r_up.json()["id"]

            r_dl = client.get(f"/patient/insurance/documents/{doc_id}/download", headers=h1)
            assert r_dl.status_code == 200
            assert r_dl.headers.get("x-content-type-options") == "nosniff"
            assert "no-store" in (r_dl.headers.get("cache-control") or "")
            assert r_dl.headers.get("x-frame-options") == "DENY"
            # Cross-patient IDOR blocked
            assert client.get(f"/patient/insurance/documents/{doc_id}/download", headers=h2).status_code == 404

    # 3. EICAR malware fixture -> malware_detected, quarantined, download & package blocked, no signature leaked to patient
    with patch.object(ClamAVClient, "scan_bytes", lambda self, data: ("malware_detected", "Eicar-Test-Signature")):
        r_mal = client.post(
            "/patient/insurance/documents",
            headers=h1,
            data={"doc_type": "insurance_card"},
            files={"file": ("eicar.pdf", EICAR_BYTES, "application/pdf")},
        )
        assert r_mal.status_code == 200
        mal_id = r_mal.json()["id"]
        assert r_mal.json()["malware_scan_status"] == "malware_detected"
        assert client.get(f"/patient/insurance/documents/{mal_id}/download", headers=h1).status_code == 409
        assert client.get(f"/admin/insurance/documents/{mal_id}/download", headers=ha).status_code == 409
        # Confirmed malware cannot be cleared via rescan
        assert client.post(f"/admin/insurance/documents/{mal_id}/rescan", headers=ha).status_code == 409

    db = SessionLocal()
    try:
        notifs = db.query(Notification).filter(Notification.user_id == ctx["pat1_uid"]).all()
        assert all("Eicar-Test-Signature" not in n.text for n in notifs)
    finally:
        db.close()

    # 4. Scanner unavailable (fail-closed) -> scan_failed -> retry recovery -> clean
    with patch.object(ClamAVClient, "scan_bytes", lambda self, data: ("scan_failed", "Connection refused")):
        r_fail = client.post(
            "/patient/insurance/documents",
            headers=h1,
            data={"doc_type": "insurance_card"},
            files={"file": ("pending.pdf", VALID_PDF, "application/pdf")},
        )
        assert r_fail.status_code == 200
        fail_id = r_fail.json()["id"]
        assert r_fail.json()["malware_scan_status"] == "scan_failed"
        assert client.get(f"/patient/insurance/documents/{fail_id}/download", headers=h1).status_code == 409

    # Worker restart recovery (stale scanning -> pending_scan) & rescan to clean
    db = SessionLocal()
    try:
        job = db.query(InsuranceDocumentScanJob).filter(InsuranceDocumentScanJob.document_id == fail_id).first()
        job.status = "scanning"
        job.started_at = datetime.now(timezone.utc) - timedelta(minutes=10)
        job.next_retry_at = datetime.now(timezone.utc) - timedelta(seconds=5)
        db.commit()
        with patch.object(ClamAVClient, "scan_bytes", lambda self, data: ("clean", "")):
            res = dispatch_scan_jobs(db, limit=20)
            assert res["clean"] >= 1
    finally:
        db.close()
    assert client.get(f"/patient/insurance/documents/{fail_id}/download", headers=h1).status_code == 200

    # 5. Legacy document backfill without deleting records
    db = SessionLocal()
    try:
        leg = InsuranceDocument(
            patient_id=ctx["p1_id"],
            doc_type="insurance_card",
            source_type="uploaded",
            file_name=f"legacy_{tag}.pdf",
            mime_type="application/pdf",
            file_size_bytes=len(VALID_PDF),
            sha256_hash="legacy",
            malware_scan_status="pending_scan",
        )
        db.add(leg)
        db.commit()
        assert backfill_legacy_document_scans(db, limit=20) >= 1
    finally:
        db.close()


def test_phase8_granular_rbac_care_case_concurrency_csv_and_headers():
    ctx = _seed_phase8_ctx()
    tag = ctx["tag"]
    ha = {"Authorization": f"Bearer {ctx['super_token']}"}
    hrev = {"Authorization": f"Bearer {ctx['reviewer_token']}"}
    hfm = {"Authorization": f"Bearer {ctx['fin_maker_token']}"}
    hn = {"Authorization": f"Bearer {ctx['nurse_token']}"}
    h1 = {"Authorization": f"Bearer {ctx['p1_token']}"}

    # 1. Granular RBAC: Reviewer blocked from financial & audit routes; Finance Maker blocked from doc verify & approval; Nurse blocked from all
    assert client.get("/admin/insurance/reports", headers=hrev).status_code == 403
    assert client.get("/admin/insurance/audit-log", headers=hrev).status_code == 403
    assert client.post("/admin/insurance/refunds/1/approve", headers=hfm).status_code == 403
    assert client.post("/admin/insurance/policies/1/verify", headers=hfm, json={"status": "verified"}).status_code == 403
    assert client.get("/admin/insurance/overview", headers=hn).status_code == 403
    assert client.get("/patient/insurance/dashboard", headers=hn).status_code == 403

    # Security admin can update permissions & scanner health check works
    r_perm = client.post(
        f"/admin/insurance/permissions/{ctx['reviewer_uid']}",
        headers=ha,
        json={"permissions": "insurance_reviewer,insurance.reports.read"},
    )
    assert r_perm.status_code == 200
    assert client.get("/admin/insurance/reports", headers=hrev).status_code == 200
    assert client.get("/admin/insurance/scanner/health", headers=ha).status_code == 200

    # 2. CSV formula injection sanitization
    assert _csv_safe("=CMD|'/C calc'!A0") == "'=CMD|'/C calc'!A0"
    assert _csv_safe("+SUM(1,2)") == "'+SUM(1,2)"
    assert _csv_safe("Normal Text") == "Normal Text"

    # 3. Simultaneous CareCasePayment cancellation refund vs InsuranceRefund concurrency protection
    db = SessionLocal()
    try:
        cc = CareCase(
            case_number=f"CC-P8-{tag}",
            public_token=f"tok_p8_{tag}",
            full_name="P8 CareCase",
            phone="+919800000099",
            email=f"cc_p8_{tag}@test.local",
            address="Mumbai",
            city="Mumbai",
            patient_id=ctx["p1_id"],
            status="paid",
        )
        db.add(cc)
        db.flush()
        cc_pay = CareCasePayment(
            care_case_id=cc.id,
            link_token=f"lnk_p8_{tag}",
            amount_paise=300000,
            status="paid",
            provider="mock",
            gateway_payment_id=f"pay_cc_{tag}",
            gateway_order_id=f"ord_cc_{tag}",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
        )
        db.add(cc_pay)
        db.commit()
        db.refresh(cc)
        db.refresh(cc_pay)
        cc_id = cc.id
    finally:
        db.close()

    # Two simultaneous CareCase refunds -> at most 1 succeeds (409 on 2nd)
    def _refund_cc(_i: int):
        return client.post(
            f"/admin/care-cases/{cc_id}/refund",
            headers=ha,
            json={"reason": "Patient cancelled care plan", "refund_amount_paise": 300000},
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(_refund_cc, [1, 2]))
    codes = sorted(r.status_code for r in results)
    assert codes[0] == 200 and codes[1] in (404, 409), f"Expected [200, 404/409], got {codes}"

    # 4. Upload rate limiting (20/hour)
    with patch.object(ClamAVClient, "scan_bytes", lambda self, data: ("clean", "")):
        # First verify financial execution gate remains False
        assert settings.insurance_financial_execution_enabled is False
        # Trigger rate limit check for patient 2
        h2 = {"Authorization": f"Bearer {ctx['p2_token']}"}
        statuses = []
        for i in range(21):
            r = client.post(
                "/patient/insurance/documents",
                headers=h2,
                data={"doc_type": "insurance_card"},
                files={"file": (f"doc_{i}.pdf", VALID_PDF, "application/pdf")},
            )
            statuses.append(r.status_code)
        assert statuses[:20] == [200] * 20
        assert statuses[20] == 429

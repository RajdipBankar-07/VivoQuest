"""VivoQuest Insurance Assist — 100% Upfront Payment + Insurance Reimbursement Router."""

from __future__ import annotations

import base64
from datetime import datetime, timedelta, timezone
import hashlib
import json
import logging
from pathlib import Path
import re
import secrets

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import log_audit, require_roles
from app.care_client import CareClient
from app.config import settings
from app.database import get_db
from app.insurance_scanner import (
    ClamAVClient,
    run_document_scan,
    sanitize_filename,
    store_in_quarantine,
    validate_document_structure,
)
from app.models import (
    AuditLog,
    CareCase,
    CareCaseDocument,
    CareCasePayment,
    CareRequest,
    ExtraCarePayment,
    FamilyConsent,
    FinancialStepUpGrant,
    InsuranceClaim,
    InsuranceClaimStatusHistory,
    InsuranceConsentRecord,
    InsuranceDocument,
    InsuranceDocumentRequest,
    InsuranceDocumentScanJob,
    InsuranceInsurerQuery,
    InsurancePolicy,
    InsuranceRefund,
    InsuranceSettlement,
    InsuranceWebhookEvent,
    Notification,
    Patient,
    PatientFile,
    RateLimitEvent,
    Role,
    User,
)
from app.payment_gateway import get_payment_gateway

logger = logging.getLogger(__name__)

router = APIRouter(tags=["insurance"])

UPFRONT_MODEL_NOTICE = (
    "Pay your healthcare fee upfront. We help you with insurance claims and eligible reimbursements."
)

ALLOWED_DOC_TYPES = {
    "policy_document",
    "insurance_card",
    "identity_doc",
    "claim_form",
    "prescription",
    "medical_report",
    "discharge_summary",
    "service_invoice",
    "payment_receipt",
    "visit_report",
    "supporting_medical",
    "insurer_other",
}
ALLOWED_MIME_TYPES = {"application/pdf", "image/jpeg", "image/png"}
MAX_DOC_BYTES = 10 * 1024 * 1024  # 10 MB

ALLOWED_SERVICE_CATEGORIES = {
    "home_nursing_visits",
    "home_healthcare_services",
    "doctor_consultations",
    "post_hospitalization_care",
    "rehabilitation_services",
    "physiotherapy",
    "medical_procedures",
    "prescribed_medical_services",
    "eligible_medical_supplies",
    "other_healthcare_services",
}

VALID_CLAIM_TRANSITIONS: dict[str, set[str]] = {
    "draft": {"submitted_to_vivoquest", "ready_for_submission", "under_review", "approved", "partially_approved", "rejected", "withdrawn"},
    "submitted_to_vivoquest": {"ready_for_submission", "under_review", "approved", "partially_approved", "rejected", "withdrawn"},
    "ready_for_submission": {"submitted_to_insurer", "withdrawn"},
    "submitted_to_insurer": {"under_review", "insurer_query_received", "approved", "partially_approved", "rejected", "withdrawal_requested"},
    "under_review": {"insurer_query_received", "approved", "partially_approved", "rejected", "withdrawal_requested"},
    "insurer_query_received": {"additional_info_submitted", "rejected", "withdrawal_requested"},
    "additional_info_submitted": {"under_review", "insurer_query_received", "approved", "partially_approved", "rejected", "withdrawal_requested"},
    "withdrawal_requested": {"withdrawn", "under_review"},
    "approved": {"closed"},
    "partially_approved": {"closed"},
    "rejected": set(),
    "withdrawn": set(),
    "closed": set(),
}


def _assert_claim_transition(current: str, target: str) -> None:
    if current == target:
        return
    allowed = VALID_CLAIM_TRANSITIONS.get(current, set())
    if target not in allowed:
        raise HTTPException(
            status_code=409,
            detail=f"Invalid claim status transition from '{current}' to '{target}'.",
        )

LOCAL_INSURANCE_STORAGE_DIR = Path(__file__).resolve().parent.parent / "insurance_uploads"

# Strict document/policy verification state machine
VALID_DOC_VERIFICATION_TRANSITIONS: dict[str, set[str]] = {
    "draft": {"submitted", "pending", "under_review", "verification_pending"},
    "pending": {"under_review", "verification_pending", "additional_docs_required", "verified", "rejected"},
    "submitted": {"under_review", "verification_pending", "additional_docs_required", "verified", "rejected"},
    "under_review": {"additional_docs_required", "verified", "rejected"},
    "verification_pending": {"under_review", "additional_docs_required", "verified", "rejected"},
    "additional_docs_required": {"resubmitted", "under_review", "verified", "rejected"},
    "resubmitted": {"under_review", "verification_pending", "additional_docs_required", "verified", "rejected"},
    "verified": {"resubmitted"},  # Only via explicit versioned resubmission
    "rejected": set(),
}


def _assert_doc_transition(current: str, target: str) -> None:
    if current == target:
        return
    allowed = VALID_DOC_VERIFICATION_TRANSITIONS.get(current, set())
    if target not in allowed:
        raise HTTPException(
            status_code=409,
            detail=f"Invalid verification status transition from '{current}' to '{target}'.",
        )


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _client_ip(request: Request | None) -> str:
    if not request:
        return ""
    fwd = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return fwd or (request.client.host if request.client else "")


def _mask_policy_number(last4: str) -> str:
    clean = (last4 or "").strip()
    return f"****{clean}" if clean else "****"


def _hash_policy_number(raw: str) -> str:
    normalized = re.sub(r"\s+", "", (raw or "").strip().upper())
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _obfuscate_policy_number(raw: str) -> str:
    return base64.b64encode((raw or "").strip().encode("utf-8")).decode("ascii")


def _validate_magic_bytes(data: bytes, mime_type: str) -> bool:
    if mime_type == "application/pdf":
        return data.startswith(b"%PDF-") and len(data) >= 8
    if mime_type == "image/jpeg":
        return data.startswith(b"\xff\xd8\xff") and len(data) >= 16
    if mime_type == "image/png":
        return data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) >= 16
    return False


def _resolve_patient_for_user(db: Session, user: User, write: bool = False) -> Patient:
    role_name = user.role.name if user.role else ""
    if role_name == "patient":
        pat = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
        if not pat:
            raise HTTPException(status_code=403, detail="No linked patient record")
        return pat
    if role_name == "family":
        if write:
            raise HTTPException(
                status_code=403,
                detail="Read-only family accounts cannot submit consent, upload documents, or create insurance claims.",
            )
        consent = (
            db.query(FamilyConsent)
            .filter(
                FamilyConsent.family_user_id == user.id,
                FamilyConsent.is_active.is_(True),
                FamilyConsent.can_view_plan.is_(True),
            )
            .first()
        )
        if not consent:
            raise HTTPException(status_code=403, detail="No active family consent for insurance access")
        pat = db.query(Patient).filter(Patient.id == consent.patient_id).first()
        if not pat:
            raise HTTPException(status_code=404, detail="Linked patient not found")
        return pat
    raise HTTPException(status_code=403, detail="Access denied")


def _patient_display_name(db: Session, patient_id: int) -> str:
    pat = db.query(Patient).filter(Patient.id == patient_id).first()
    if pat and pat.patient_user_id:
        u = db.query(User).filter(User.id == pat.patient_user_id).first()
        if u and u.full_name:
            return u.full_name
    return f"Patient #{patient_id}"


def _notify_patient(
    db: Session,
    patient: Patient,
    text: str,
    *,
    event_type: str = "",
    event_ref: str = "",
    entity_type: str = "",
    entity_id: int | None = None,
    navigation_target: str = "",
    template_params: dict | None = None,
) -> None:
    if not patient or not patient.patient_user_id:
        return
    u = db.query(User).filter(User.id == patient.patient_user_id).first()
    if not u:
        return
    if event_type:
        from .insurance_notifications import emit_insurance_event
        emit_insurance_event(
            db,
            event_type=event_type,
            event_ref=event_ref or f"{event_type}_{entity_id or patient.id}",
            recipients=[(u, "patient")],
            entity_type=entity_type,
            entity_id=entity_id,
            navigation_target=navigation_target,
            template_params=template_params,
        )
    else:
        db.add(
            Notification(
                user_id=patient.patient_user_id,
                text=text,
                category="insurance",
                entity_type=entity_type,
                entity_id=entity_id,
                navigation_target=navigation_target or "insurance_dashboard",
            )
        )


def _notify_admins(
    db: Session,
    text: str,
    *,
    event_type: str = "",
    event_ref: str = "",
    entity_type: str = "",
    entity_id: int | None = None,
    navigation_target: str = "",
    template_params: dict | None = None,
) -> None:
    admin_role = db.query(Role).filter(Role.name == "admin").first()
    if not admin_role:
        return
    admins = db.query(User).filter(User.role_id == admin_role.id, User.is_active.is_(True)).all()
    if event_type and admins:
        from .insurance_notifications import emit_insurance_event
        emit_insurance_event(
            db,
            event_type=event_type,
            event_ref=event_ref or f"{event_type}_{entity_id or 0}",
            recipients=[(a, "admin") for a in admins],
            entity_type=entity_type,
            entity_id=entity_id,
            navigation_target=navigation_target,
            template_params=template_params,
            admin_text_override=text,
        )
    else:
        for a in admins:
            db.add(
                Notification(
                    user_id=a.id,
                    text=text,
                    category="insurance",
                    entity_type=entity_type,
                    entity_id=entity_id,
                    navigation_target=navigation_target or "/admin/insurance",
                )
            )


def _safe_dispatch_outbox(db: Session) -> None:
    try:
        from .insurance_notifications import dispatch_pending_outbox
        dispatch_pending_outbox(db, limit=20)
    except Exception:
        pass


def _record_claim_history(
    db: Session,
    claim_id: int,
    track: str,
    from_status: str,
    to_status: str,
    actor_user_id: int | None,
    reason: str = "",
) -> None:
    db.add(
        InsuranceClaimStatusHistory(
            claim_id=claim_id,
            track=track,
            from_status=from_status,
            to_status=to_status,
            reason=reason,
            actor_user_id=actor_user_id,
        )
    )


def _get_payment_summary(
    db: Session,
    source_payment_type: str,
    source_payment_id: int,
    patient_id: int,
) -> dict:
    """Resolve upfront payment, prior cancellation refunds, and remaining refundable cap."""
    original_paid_paise = 0
    cancellation_refunded_paise = 0
    gateway_payment_id = ""
    label = ""

    if source_payment_type == "care_case":
        pay = db.query(CareCasePayment).filter(CareCasePayment.id == source_payment_id).first()
        if not pay:
            raise HTTPException(status_code=404, detail="Care case payment not found")
        case = db.query(CareCase).filter(CareCase.id == pay.care_case_id).first()
        if not case or case.patient_id != patient_id:
            raise HTTPException(status_code=403, detail="Payment does not belong to this patient")
        if pay.status not in ("paid", "partially_refunded", "refunded"):
            raise HTTPException(status_code=409, detail="Only paid services are eligible for insurance claims")
        original_paid_paise = int(pay.amount_paise or 0)
        cancellation_refunded_paise = int(pay.refund_amount_paise or 0)
        gateway_payment_id = pay.gateway_payment_id or ""
        label = f"Care Case {case.case_number}"
    elif source_payment_type == "extra_care":
        pay = db.query(ExtraCarePayment).filter(ExtraCarePayment.id == source_payment_id).first()
        if not pay:
            raise HTTPException(status_code=404, detail="Extra care payment not found")
        cr = db.query(CareRequest).filter(CareRequest.id == pay.care_request_id).first()
        if not cr or cr.patient_id != patient_id:
            raise HTTPException(status_code=403, detail="Payment does not belong to this patient")
        if pay.status not in ("paid", "partially_refunded", "refunded"):
            raise HTTPException(status_code=409, detail="Only paid services are eligible for insurance claims")
        original_paid_paise = int(pay.amount_paise or 0)
        cancellation_refunded_paise = int(pay.refund_amount_paise or 0)
        gateway_payment_id = pay.gateway_payment_id or ""
        label = f"Extra Care #{cr.id}"
    else:
        raise HTTPException(status_code=422, detail="Unsupported source_payment_type (expected care_case or extra_care)")

    insurance_refunded_paise = int(
        db.query(func.coalesce(func.sum(InsuranceRefund.refund_amount_paise), 0))
        .filter(
            InsuranceRefund.source_payment_type == source_payment_type,
            InsuranceRefund.source_payment_id == source_payment_id,
            InsuranceRefund.status == "completed",
        )
        .scalar()
        or 0
    )
    remaining_refundable_paise = max(
        0,
        original_paid_paise - cancellation_refunded_paise - insurance_refunded_paise,
    )
    return {
        "source_payment_type": source_payment_type,
        "source_payment_id": source_payment_id,
        "label": label,
        "original_paid_paise": original_paid_paise,
        "cancellation_refunded_paise": cancellation_refunded_paise,
        "insurance_refunded_paise": insurance_refunded_paise,
        "remaining_refundable_paise": remaining_refundable_paise,
        "gateway_payment_id": gateway_payment_id,
    }


def _serialize_doc_request(r: InsuranceDocumentRequest) -> dict:
    return {
        "id": r.id,
        "patient_id": r.patient_id,
        "policy_id": r.policy_id,
        "claim_id": r.claim_id,
        "doc_type": r.doc_type,
        "reason": r.reason,
        "instructions": r.instructions,
        "status": r.status,
        "resolved_at": r.resolved_at.isoformat() if r.resolved_at else None,
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


def _serialize_policy(p: InsurancePolicy, db: Session | None = None, include_details: bool = False) -> dict:
    payload = {
        "id": p.id,
        "patient_id": p.patient_id,
        "patient_name": _patient_display_name(db, p.patient_id) if db else f"Patient #{p.patient_id}",
        "insurer_name": p.insurer_name,
        "policy_number_masked": _mask_policy_number(p.policy_number_last4),
        "policyholder_name": p.policyholder_name,
        "policy_type": p.policy_type,
        "relationship_to_patient": p.relationship_to_patient,
        "sum_insured_paise": p.sum_insured_paise,
        "start_date": p.start_date,
        "expiry_date": p.expiry_date,
        "verification_status": p.verification_status,
        "verification_notes": p.verification_notes,
        "verified_at": p.verified_at.isoformat() if p.verified_at else None,
        "consent_given": p.consent_given,
        "consent_text_version": p.consent_text_version,
        "consent_timestamp": p.consent_timestamp.isoformat() if p.consent_timestamp else None,
        "consent_withdrawn_at": p.consent_withdrawn_at.isoformat() if p.consent_withdrawn_at else None,
        "is_active": p.is_active,
        "created_at": p.created_at.isoformat() if p.created_at else None,
    }
    if include_details and db is not None:
        docs = (
            db.query(InsuranceDocument)
            .filter(InsuranceDocument.policy_id == p.id)
            .order_by(InsuranceDocument.id.desc())
            .all()
        )
        reqs = (
            db.query(InsuranceDocumentRequest)
            .filter(InsuranceDocumentRequest.policy_id == p.id)
            .order_by(InsuranceDocumentRequest.id.desc())
            .all()
        )
        payload["documents"] = [_serialize_doc(d) for d in docs]
        payload["document_requests"] = [_serialize_doc_request(r) for r in reqs]
    return payload


def _serialize_doc(d: InsuranceDocument) -> dict:
    return {
        "id": d.id,
        "patient_id": d.patient_id,
        "policy_id": d.policy_id,
        "claim_id": d.claim_id,
        "doc_type": d.doc_type,
        "source_type": d.source_type,
        "reused_care_case_doc_id": d.reused_care_case_doc_id,
        "reused_patient_file_id": d.reused_patient_file_id,
        "file_name": d.file_name,
        "mime_type": d.mime_type,
        "file_size_bytes": d.file_size_bytes,
        "version_number": d.version_number,
        "previous_document_id": d.previous_document_id,
        "is_current_version": d.is_current_version,
        "verification_status": d.verification_status,
        "malware_scan_status": d.malware_scan_status or "pending_scan",
        "rejection_reason": d.rejection_reason,
        "verified_at": d.verified_at.isoformat() if d.verified_at else None,
        "created_at": d.created_at.isoformat() if d.created_at else None,
    }


INSURANCE_PERMISSION_PRESETS: dict[str, set[str]] = {
    "insurance_reviewer": {"insurance.policy.read", "insurance.policy.verify", "insurance.document.read", "insurance.document.verify"},
    "claims_officer": {"insurance.policy.read", "insurance.document.read", "insurance.claim.manage", "insurance.claim.submit"},
    "finance_maker": {"insurance.settlement.record", "insurance.refund.create", "insurance.reports.read"},
    "finance_checker": {"insurance.settlement.verify", "insurance.refund.approve", "insurance.reports.read"},
    "finance_executor": {"insurance.refund.execute", "insurance.refund.reconcile", "insurance.reports.read"},
    "auditor": {"insurance.reports.read", "insurance.audit.read", "insurance.policy.read", "insurance.document.read"},
}


def _csv_safe(val: object) -> str:
    s = str(val if val is not None else "")
    return f"'{s}" if s and s[0] in ("=", "+", "-", "@", "\t", "\r") else s


def require_insurance_permission(perm: str):
    """Enforce granular insurance/financial RBAC when user.insurance_permissions is configured."""
    def _dep(admin: User = Depends(require_roles("admin"))) -> User:
        raw = (getattr(admin, "insurance_permissions", "") or "").strip()
        if not raw:
            return admin
        perms: set[str] = set()
        for tok in raw.split(","):
            t = tok.strip()
            if not t:
                continue
            if t in INSURANCE_PERMISSION_PRESETS:
                perms |= INSURANCE_PERMISSION_PRESETS[t]
            else:
                perms.add(t)
        if "*" not in perms and perm not in perms:
            raise HTTPException(status_code=403, detail=f"Missing required permission: {perm}")
        return admin
    return _dep


class FinancialStepUpRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=128)


def enforce_financial_step_up(request: Request, admin: User, db: Session) -> None:
    """Enforce server-verified, short-lived, single-use privileged re-authentication when enabled."""
    if not settings.insurance_financial_step_up_required:
        return
    token = request.headers.get("X-Step-Up-Token", "").strip()
    if not token:
        raise HTTPException(
            status_code=403,
            detail="Privileged step-up token required. Re-authenticate via POST /admin/insurance/auth/step-up.",
        )
    from .auth import decode_access_token
    payload = decode_access_token(token)
    if not payload or payload.get("purpose") != "financial_step_up":
        raise HTTPException(status_code=403, detail="Invalid or expired step-up token.")
    try:
        sub_id = int(payload.get("sub", -1))
        tv = int(payload.get("tv", -1))
        jti = str(payload.get("jti", "")).strip()
    except (TypeError, ValueError):
        raise HTTPException(status_code=403, detail="Malformed step-up token.")
    if sub_id != admin.id or tv != int(getattr(admin, "token_version", 0)) or not jti:
        raise HTTPException(status_code=403, detail="Step-up token does not match active user session.")

    now = _utcnow()
    grant = (
        db.query(FinancialStepUpGrant)
        .filter(FinancialStepUpGrant.jti == jti)
        .with_for_update()
        .first()
    )
    if (
        not grant
        or grant.user_id != admin.id
        or int(grant.token_version) != int(getattr(admin, "token_version", 0))
        or grant.revoked_at is not None
        or grant.consumed_at is not None
        or (grant.expires_at.replace(tzinfo=timezone.utc) if grant.expires_at.tzinfo is None else grant.expires_at) <= now
    ):
        raise HTTPException(status_code=403, detail="Step-up grant is expired, revoked, or already consumed.")
    grant.consumed_at = now
    log_audit(
        db,
        action="admin_financial_step_up_consumed",
        user_id=admin.id,
        resource=f"step_up_grant:{grant.id}",
        details=f"jti={jti[:12]}..., path={request.url.path}",
        ip_address=_client_ip(request),
    )


@router.post("/admin/insurance/auth/step-up")
def admin_financial_step_up(
    body: FinancialStepUpRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Issue a short-lived, single-use, session-bound privileged step-up token after explicit password re-verification."""
    _check_ins_rate_limit(db, f"fin_step_up_{admin.id}", 5, timedelta(minutes=10))
    from .auth import verify_password
    import jwt as pyjwt

    if not admin.password_hash or not verify_password(body.password, admin.password_hash):
        log_audit(
            db,
            action="admin_financial_step_up_failed",
            user_id=admin.id,
            resource=f"user:{admin.id}",
            details="reason=invalid_password",
            ip_address=_client_ip(request),
        )
        db.commit()
        raise HTTPException(status_code=403, detail="Re-authentication failed.")

    now = _utcnow()
    ttl_min = max(1, int(getattr(settings, "insurance_financial_step_up_ttl_minutes", 10)))
    expires = now + timedelta(minutes=ttl_min)
    jti = secrets.token_hex(24)
    tv = int(getattr(admin, "token_version", 0))
    grant = FinancialStepUpGrant(
        jti=jti,
        user_id=admin.id,
        token_version=tv,
        auth_method="password",
        verified_at=now,
        expires_at=expires,
        ip_address=_client_ip(request),
    )
    db.add(grant)
    db.flush()
    step_up_jwt = pyjwt.encode(
        {
            "sub": str(admin.id),
            "tv": tv,
            "jti": jti,
            "purpose": "financial_step_up",
            "step_up_at": int(now.timestamp()),
            "exp": expires,
        },
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )
    log_audit(
        db,
        action="admin_financial_step_up_verified",
        user_id=admin.id,
        resource=f"step_up_grant:{grant.id}",
        details=f"jti={jti[:12]}..., ttl_min={ttl_min}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return {
        "step_up_token": step_up_jwt,
        "expires_at": expires.isoformat(),
        "ttl_seconds": ttl_min * 60,
        "single_use": True,
    }


def _check_ins_rate_limit(db: Session, bucket_key: str, limit: int, window: timedelta) -> None:
    now = _utcnow()
    cutoff = now - window
    cnt = (
        db.query(RateLimitEvent)
        .filter(RateLimitEvent.bucket_key == bucket_key, RateLimitEvent.created_at >= cutoff)
        .count()
    )
    if cnt >= limit:
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Please try again later.")
    db.add(RateLimitEvent(bucket_key=bucket_key, created_at=now))


def _serialize_claim(db: Session, c: InsuranceClaim, include_details: bool = False) -> dict:
    policy = db.query(InsurancePolicy).filter(InsurancePolicy.id == c.policy_id).first()
    refund = db.query(InsuranceRefund).filter(InsuranceRefund.claim_id == c.id).first()
    payload = {
        "id": c.id,
        "claim_number": c.claim_number,
        "patient_id": c.patient_id,
        "patient_name": _patient_display_name(db, c.patient_id),
        "policy_id": c.policy_id,
        "insurer_name": policy.insurer_name if policy else "",
        "policy_number_masked": _mask_policy_number(policy.policy_number_last4) if policy else "****",
        "source_payment_type": c.source_payment_type,
        "source_payment_id": c.source_payment_id,
        "total_service_fee_paise": c.total_service_fee_paise,
        "patient_paid_paise": c.patient_paid_paise,
        "requested_claim_paise": c.requested_claim_paise,
        "approved_amount_paise": c.approved_amount_paise,
        "settlement_received_paise": c.settlement_received_paise,
        "eligible_refund_paise": c.eligible_refund_paise,
        "patient_out_of_pocket_paise": c.patient_out_of_pocket_paise,
        "doc_verification_status": c.doc_verification_status,
        "claim_status": c.claim_status,
        "settlement_status": c.settlement_status,
        "refund_status": c.refund_status,
        "settlement_receiver": c.settlement_receiver,
        "insurer_reference_no": c.insurer_reference_no,
        "tpa_name": c.tpa_name,
        "tpa_reference_no": c.tpa_reference_no,
        "service_category": c.service_category,
        "coverage_status": c.coverage_status,
        "submission_method": c.submission_method,
        "submission_channel": c.submission_channel,
        "submitted_at": c.submitted_at.isoformat() if c.submitted_at else None,
        "submission_evidence": c.submission_evidence,
        "disallowed_amount_paise": c.disallowed_amount_paise,
        "decision_date": c.decision_date,
        "decision_evidence": c.decision_evidence,
        "package_ready": c.package_ready,
        "withdrawal_requested_at": c.withdrawal_requested_at.isoformat() if c.withdrawal_requested_at else None,
        "withdrawal_reason": c.withdrawal_reason,
        "rejection_reason": c.rejection_reason,
        "refund_transaction_ref": refund.gateway_refund_id if refund else "",
        "created_at": c.created_at.isoformat() if c.created_at else None,
        "updated_at": c.updated_at.isoformat() if c.updated_at else None,
    }
    if include_details:
        try:
            payload["package_manifest"] = json.loads(c.package_manifest_json or "{}")
        except Exception:
            payload["package_manifest"] = {}
        hist = (
            db.query(InsuranceClaimStatusHistory)
            .filter(InsuranceClaimStatusHistory.claim_id == c.id)
            .order_by(InsuranceClaimStatusHistory.id.asc())
            .all()
        )
        docs = (
            db.query(InsuranceDocument)
            .filter(InsuranceDocument.claim_id == c.id)
            .order_by(InsuranceDocument.id.desc())
            .all()
        )
        reqs = (
            db.query(InsuranceDocumentRequest)
            .filter(InsuranceDocumentRequest.claim_id == c.id)
            .order_by(InsuranceDocumentRequest.id.desc())
            .all()
        )
        settlements = (
            db.query(InsuranceSettlement)
            .filter(InsuranceSettlement.claim_id == c.id)
            .order_by(InsuranceSettlement.id.desc())
            .all()
        )
        queries = (
            db.query(InsuranceInsurerQuery)
            .filter(InsuranceInsurerQuery.claim_id == c.id)
            .order_by(InsuranceInsurerQuery.id.desc())
            .all()
        )
        payload["insurer_queries"] = [
            {
                "id": q.id,
                "query_reference": q.query_reference,
                "received_date": q.received_date,
                "requested_info": q.requested_info,
                "requested_doc_type": q.requested_doc_type,
                "response_deadline": q.response_deadline,
                "status": q.status,
                "supporting_evidence": q.supporting_evidence,
                "patient_instructions": q.patient_instructions,
                "response_notes": q.response_notes,
                "responded_at": q.responded_at.isoformat() if q.responded_at else None,
                "created_at": q.created_at.isoformat() if q.created_at else None,
            }
            for q in queries
        ]
        payload["status_history"] = [
            {
                "id": h.id,
                "track": h.track,
                "from_status": h.from_status,
                "to_status": h.to_status,
                "reason": h.reason,
                "created_at": h.created_at.isoformat() if h.created_at else None,
            }
            for h in hist
        ]
        payload["documents"] = [_serialize_doc(d) for d in docs]
        payload["document_requests"] = [_serialize_doc_request(r) for r in reqs]
        payload["settlements"] = [
            {
                "id": s.id,
                "receiver_type": s.receiver_type,
                "received_amount_paise": s.received_amount_paise,
                "utr_or_reference": s.utr_or_reference,
                "received_at": s.received_at.isoformat() if s.received_at else None,
                "notes": s.notes,
            }
            for s in settlements
        ]
    return payload


class PolicyCreateRequest(BaseModel):
    insurer_name: str = Field(..., min_length=2, max_length=160)
    policy_number: str = Field(..., min_length=4, max_length=64)
    policyholder_name: str = Field(..., min_length=2, max_length=160)
    policy_type: str = Field("individual", pattern="^(individual|family_floater)$")
    relationship_to_patient: str = Field("self", min_length=2, max_length=64)
    sum_insured_paise: int = Field(0, ge=0)
    start_date: str = Field(..., min_length=8, max_length=16)
    expiry_date: str = Field(..., min_length=8, max_length=16)
    consent_given: bool
    consent_text_version: str = Field("v2", max_length=32)


class ReuseDocRequest(BaseModel):
    doc_type: str
    source_type: str = Field(..., pattern="^(reused_care_case_doc|reused_patient_file)$")
    source_doc_id: int = Field(..., ge=1)
    policy_id: int | None = None
    claim_id: int | None = None


class ClaimCreateRequest(BaseModel):
    policy_id: int = Field(..., ge=1)
    source_payment_type: str = Field(..., pattern="^(care_case|extra_care)$")
    source_payment_id: int = Field(..., ge=1)
    service_category: str = Field("home_nursing_visits", max_length=48)
    requested_claim_paise: int | None = Field(None, ge=1)
    document_ids: list[int] = Field(default_factory=list)
    submit_now: bool = True


class ClaimWithdrawRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)


class ClaimSubmitRequest(BaseModel):
    submission_method: str = Field(..., pattern="^(manual_portal|authorized_email|api)$")
    submission_channel: str = Field(..., min_length=2, max_length=160)
    external_claim_ref: str = Field(..., min_length=2, max_length=120)
    tpa_name: str = Field("", max_length=120)
    tpa_reference_no: str = Field("", max_length=120)
    submission_evidence: str = Field(..., min_length=3, max_length=1000)


class InsurerQueryCreateRequest(BaseModel):
    query_reference: str = Field("", max_length=120)
    received_date: str = Field(..., min_length=8, max_length=16)
    requested_info: str = Field(..., min_length=3, max_length=1000)
    requested_doc_type: str = Field("", max_length=48)
    response_deadline: str = Field("", max_length=16)
    patient_instructions: str = Field(..., min_length=3, max_length=1000)


class InsurerQueryRespondRequest(BaseModel):
    supporting_evidence: str = Field(..., min_length=3, max_length=1000)
    response_notes: str = Field("", max_length=1000)


class PolicyVerifyRequest(BaseModel):
    status: str = Field(..., pattern="^(under_review|verified|rejected|additional_docs_required)$")
    notes: str = Field("", max_length=500)


class ClaimDocVerifyRequest(BaseModel):
    status: str = Field(
        ...,
        pattern="^(under_review|verification_pending|additional_docs_required|verified|rejected)$",
    )
    reason: str = Field("", max_length=500)


class SingleDocVerifyRequest(BaseModel):
    status: str = Field(..., pattern="^(under_review|verified|additional_docs_required|rejected)$")
    reason: str = Field("", max_length=500)


class DocumentRequestCreate(BaseModel):
    policy_id: int | None = None
    claim_id: int | None = None
    doc_type: str
    reason: str = Field(..., min_length=3, max_length=500)
    instructions: str = Field(..., min_length=3, max_length=1000)


class ClaimStatusUpdateRequest(BaseModel):
    claim_status: str = Field(
        ...,
        pattern="^(ready_for_submission|submitted_to_insurer|under_review|insurer_query_received|additional_info_submitted|partially_approved|approved|rejected|withdrawn|closed)$",
    )
    approved_amount_paise: int | None = Field(None, ge=0)
    disallowed_amount_paise: int | None = Field(None, ge=0)
    insurer_reference_no: str = Field("", max_length=120)
    decision_date: str = Field("", max_length=16)
    decision_evidence: str = Field("", max_length=1000)
    rejection_reason: str = Field("", max_length=500)


class SettlementCreateRequest(BaseModel):
    receiver_type: str = Field(..., pattern="^(vivoquest|patient)$")
    received_amount_paise: int = Field(..., ge=0)
    allocated_amount_paise: int | None = Field(None, ge=0)
    payment_method: str = Field("neft", max_length=32)
    utr_or_reference: str = Field(..., min_length=2, max_length=120)
    settlement_date: str = Field("", max_length=16)
    settlement_evidence: str = Field(..., min_length=3, max_length=1000)
    currency: str = Field("INR", pattern="^INR$")
    notes: str = Field("", max_length=500)


class SettlementVerifyRequest(BaseModel):
    status: str = Field(..., pattern="^(verified|reconciliation_required|disputed|reversed)$")
    notes: str = Field("", max_length=500)


class RefundIntentCreateRequest(BaseModel):
    refund_amount_paise: int | None = Field(None, ge=1)
    settlement_id: int | None = None
    idempotency_key: str = Field("", max_length=128)
    notes: str = Field("", max_length=500)


class InsuranceRefundRequest(BaseModel):
    refund_amount_paise: int | None = Field(None, ge=1)
    idempotency_key: str = Field("", max_length=128)
    notes: str = Field("", max_length=500)


# ---------------------------------------------------------------------------
# Patient & Family Endpoints
# ---------------------------------------------------------------------------


@router.get("/patient/insurance/dashboard")
def patient_insurance_dashboard(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=False)
    policies = (
        db.query(InsurancePolicy)
        .filter(InsurancePolicy.patient_id == patient.id, InsurancePolicy.is_active.is_(True))
        .order_by(InsurancePolicy.id.desc())
        .all()
    )
    claims = (
        db.query(InsuranceClaim)
        .filter(InsuranceClaim.patient_id == patient.id)
        .order_by(InsuranceClaim.id.desc())
        .all()
    )
    open_requests = (
        db.query(InsuranceDocumentRequest)
        .filter(InsuranceDocumentRequest.patient_id == patient.id, InsuranceDocumentRequest.status == "open")
        .order_by(InsuranceDocumentRequest.id.desc())
        .all()
    )
    total_refunded = sum(
        int(c.eligible_refund_paise or 0) for c in claims if c.refund_status == "completed"
    )
    return {
        "patient_id": patient.id,
        "upfront_model_notice": UPFRONT_MODEL_NOTICE,
        "policy_count": len(policies),
        "active_claim_count": sum(1 for c in claims if c.claim_status not in ("rejected",)),
        "completed_refund_paise": total_refunded,
        "open_document_requests_count": len(open_requests),
        "open_document_requests": [_serialize_doc_request(r) for r in open_requests],
        "policies": [_serialize_policy(p, db) for p in policies],
        "recent_claims": [_serialize_claim(db, c, include_details=False) for c in claims[:5]],
    }


@router.get("/patient/insurance/policies")
def patient_list_policies(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=False)
    policies = (
        db.query(InsurancePolicy)
        .filter(InsurancePolicy.patient_id == patient.id, InsurancePolicy.is_active.is_(True))
        .order_by(InsurancePolicy.id.desc())
        .all()
    )
    return [_serialize_policy(p, db, include_details=True) for p in policies]


@router.post("/patient/insurance/policies")
def patient_create_policy(
    body: PolicyCreateRequest,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=True)
    if not body.consent_given:
        raise HTTPException(
            status_code=422,
            detail="Explicit patient consent is required for insurance claim assistance and document sharing.",
        )
    if body.expiry_date < body.start_date:
        raise HTTPException(status_code=422, detail="Policy expiry date must be on or after start date.")
    clean_num = re.sub(r"\s+", "", body.policy_number.strip())
    num_hash = _hash_policy_number(clean_num)
    dup = (
        db.query(InsurancePolicy)
        .filter(
            InsurancePolicy.patient_id == patient.id,
            func.lower(InsurancePolicy.insurer_name) == body.insurer_name.strip().lower(),
            InsurancePolicy.policy_number_hash == num_hash,
            InsurancePolicy.is_active.is_(True),
        )
        .first()
    )
    if dup:
        raise HTTPException(status_code=409, detail="This insurance policy is already registered.")

    now = _utcnow()
    ip = _client_ip(request)
    p = InsurancePolicy(
        patient_id=patient.id,
        created_by_user_id=user.id,
        insurer_name=body.insurer_name.strip(),
        policy_number_encrypted=_obfuscate_policy_number(clean_num),
        policy_number_last4=clean_num[-4:],
        policy_number_hash=num_hash,
        policyholder_name=body.policyholder_name.strip(),
        policy_type=body.policy_type,
        relationship_to_patient=body.relationship_to_patient.strip(),
        sum_insured_paise=body.sum_insured_paise,
        start_date=body.start_date.strip(),
        expiry_date=body.expiry_date.strip(),
        verification_status="pending",
        consent_given=True,
        consent_text_version=body.consent_text_version,
        consent_timestamp=now,
        consent_ip=ip,
    )
    db.add(p)
    db.flush()
    db.add(
        InsuranceConsentRecord(
            patient_id=patient.id,
            policy_id=p.id,
            user_id=user.id,
            purpose="insurance_claim_assistance",
            consent_text_version=body.consent_text_version,
            status="active",
            consented_at=now,
            ip_address=ip,
        )
    )
    log_audit(
        db,
        action="insurance_policy_registered",
        user_id=user.id,
        resource=f"insurance_policy:{p.id}",
        details=f"insurer={p.insurer_name}, last4={p.policy_number_last4}, consent={body.consent_text_version}",
        ip_address=ip,
    )
    _notify_admins(
        db,
        f"New insurance policy #{p.id} registered for patient #{patient.id} ({p.insurer_name}).",
        event_type="insurance.policy.created",
        event_ref=f"policy_{p.id}_created",
        entity_type="insurance_policy",
        entity_id=p.id,
        navigation_target=f"/admin/insurance/policies/{p.id}",
    )
    _notify_patient(
        db,
        patient,
        "Your insurance policy has been submitted to VivoQuest for verification.",
        event_type="insurance.policy.created",
        event_ref=f"policy_{p.id}_created",
        entity_type="insurance_policy",
        entity_id=p.id,
        navigation_target=f"insurance_policies:{p.id}",
    )
    db.commit()
    _safe_dispatch_outbox(db)
    db.refresh(p)
    return _serialize_policy(p, db)


@router.get("/patient/insurance/consents")
def patient_list_consents(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=False)
    rows = (
        db.query(InsuranceConsentRecord)
        .filter(InsuranceConsentRecord.patient_id == patient.id)
        .order_by(InsuranceConsentRecord.id.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "policy_id": r.policy_id,
            "claim_id": r.claim_id,
            "purpose": r.purpose,
            "consent_text_version": r.consent_text_version,
            "status": r.status,
            "consented_at": r.consented_at.isoformat() if r.consented_at else None,
            "withdrawn_at": r.withdrawn_at.isoformat() if r.withdrawn_at else None,
        }
        for r in rows
    ]


@router.post("/patient/insurance/policies/{policy_id}/withdraw-consent")
def patient_withdraw_policy_consent(
    policy_id: int,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=True)
    p = db.query(InsurancePolicy).filter(InsurancePolicy.id == policy_id, InsurancePolicy.patient_id == patient.id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Policy not found")
    now = _utcnow()
    p.consent_given = False
    p.consent_withdrawn_at = now
    active_recs = (
        db.query(InsuranceConsentRecord)
        .filter(InsuranceConsentRecord.policy_id == p.id, InsuranceConsentRecord.status == "active")
        .all()
    )
    for r in active_recs:
        r.status = "withdrawn"
        r.withdrawn_at = now
    log_audit(
        db,
        action="insurance_consent_withdrawn",
        user_id=user.id,
        resource=f"insurance_policy:{p.id}",
        details="Patient withdrew insurance claim assistance consent",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_policy(p, db)


@router.get("/patient/insurance/document-requests")
def patient_list_document_requests(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=False)
    reqs = (
        db.query(InsuranceDocumentRequest)
        .filter(InsuranceDocumentRequest.patient_id == patient.id)
        .order_by(InsuranceDocumentRequest.id.desc())
        .all()
    )
    return [_serialize_doc_request(r) for r in reqs]


@router.get("/patient/insurance/reusable-documents")
def patient_list_reusable_documents(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=False)
    p_files = (
        db.query(PatientFile)
        .filter(PatientFile.patient_id == patient.id)
        .order_by(PatientFile.id.desc())
        .limit(25)
        .all()
    )
    cases = db.query(CareCase).filter(CareCase.patient_id == patient.id).all()
    case_ids = [c.id for c in cases]
    cc_docs = (
        db.query(CareCaseDocument)
        .filter(CareCaseDocument.care_case_id.in_(case_ids))
        .order_by(CareCaseDocument.id.desc())
        .limit(25)
        .all()
        if case_ids
        else []
    )
    return {
        "patient_files": [
            {
                "source_type": "reused_patient_file",
                "source_doc_id": f.id,
                "file_name": f.file_name,
                "mime_type": f.mime_type,
                "created_at": f.created_at.isoformat() if f.created_at else None,
            }
            for f in p_files
        ],
        "care_case_documents": [
            {
                "source_type": "reused_care_case_doc",
                "source_doc_id": d.id,
                "file_name": d.file_name,
                "mime_type": d.mime_type,
                "created_at": d.created_at.isoformat() if d.created_at else None,
            }
            for d in cc_docs
        ],
    }


@router.post("/patient/insurance/documents/reuse")
def patient_reuse_document(
    body: ReuseDocRequest,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    if body.doc_type not in ALLOWED_DOC_TYPES:
        raise HTTPException(status_code=422, detail="Invalid insurance doc_type")
    patient = _resolve_patient_for_user(db, user, write=True)

    if body.policy_id:
        pol = db.query(InsurancePolicy).filter(InsurancePolicy.id == body.policy_id, InsurancePolicy.patient_id == patient.id).first()
        if not pol:
            raise HTTPException(status_code=404, detail="Policy not found")
    if body.claim_id:
        cl = db.query(InsuranceClaim).filter(InsuranceClaim.id == body.claim_id, InsuranceClaim.patient_id == patient.id).first()
        if not cl:
            raise HTTPException(status_code=404, detail="Claim not found")

    if body.source_type == "reused_patient_file":
        pf = db.query(PatientFile).filter(PatientFile.id == body.source_doc_id, PatientFile.patient_id == patient.id).first()
        if not pf:
            raise HTTPException(status_code=404, detail="Patient file not found")
        doc = InsuranceDocument(
            patient_id=patient.id,
            policy_id=body.policy_id,
            claim_id=body.claim_id,
            doc_type=body.doc_type,
            source_type="reused_patient_file",
            reused_patient_file_id=pf.id,
            care_file_id=pf.care_file_id,
            file_name=pf.file_name,
            mime_type=pf.mime_type or "application/pdf",
            file_size_bytes=pf.size_bytes or 0,
            uploaded_by_user_id=user.id,
        )
    else:
        cd = db.query(CareCaseDocument).filter(CareCaseDocument.id == body.source_doc_id).first()
        if not cd:
            raise HTTPException(status_code=404, detail="Care case document not found")
        case = db.query(CareCase).filter(CareCase.id == cd.care_case_id, CareCase.patient_id == patient.id).first()
        if not case:
            raise HTTPException(status_code=403, detail="Document does not belong to this patient")
        doc = InsuranceDocument(
            patient_id=patient.id,
            policy_id=body.policy_id,
            claim_id=body.claim_id,
            doc_type=body.doc_type,
            source_type="reused_care_case_doc",
            reused_care_case_doc_id=cd.id,
            local_storage_key=cd.storage_key or "",
            file_name=cd.file_name,
            mime_type=cd.mime_type or "application/pdf",
            file_size_bytes=cd.file_size_bytes or 0,
            uploaded_by_user_id=user.id,
        )

    db.add(doc)
    db.flush()
    if doc.local_storage_key:
        run_document_scan(db, doc)
    db.commit()
    db.refresh(doc)
    return _serialize_doc(doc)


def _save_uploaded_doc_bytes(
    db: Session,
    patient: Patient,
    user: User,
    doc_type: str,
    file_name: str,
    mime_type: str,
    raw: bytes,
    policy_id: int | None = None,
    claim_id: int | None = None,
    version_number: int = 1,
    previous_document_id: int | None = None,
    verification_status: str = "pending",
) -> InsuranceDocument:
    sha256 = hashlib.sha256(raw).hexdigest()
    q_key = store_in_quarantine(raw)

    doc = InsuranceDocument(
        patient_id=patient.id,
        policy_id=policy_id,
        claim_id=claim_id,
        doc_type=doc_type,
        source_type="uploaded",
        care_file_id="",
        local_storage_key="",
        quarantine_storage_key=q_key,
        file_name=sanitize_filename(file_name)[:255],
        mime_type=mime_type,
        file_size_bytes=len(raw),
        sha256_hash=sha256,
        uploaded_by_user_id=user.id,
        version_number=version_number,
        previous_document_id=previous_document_id,
        is_current_version=True,
        verification_status=verification_status,
        malware_scan_status="pending_scan",
    )
    db.add(doc)
    db.flush()
    job = InsuranceDocumentScanJob(
        document_id=doc.id,
        sha256_hash=sha256,
        version_number=version_number,
        status="pending_scan",
    )
    db.add(job)
    db.flush()
    run_document_scan(db, doc, job=job)
    return doc


def _mark_requests_resubmitted(
    db: Session,
    patient_id: int,
    policy_id: int | None,
    claim_id: int | None,
    doc_type: str,
    actor_user_id: int,
) -> None:
    q = db.query(InsuranceDocumentRequest).filter(
        InsuranceDocumentRequest.patient_id == patient_id,
        InsuranceDocumentRequest.status == "open",
        InsuranceDocumentRequest.doc_type == doc_type,
    )
    if claim_id:
        q = q.filter(InsuranceDocumentRequest.claim_id == claim_id)
    elif policy_id:
        q = q.filter(InsuranceDocumentRequest.policy_id == policy_id)
    for req in q.all():
        req.status = "resubmitted"
        req.resolved_at = _utcnow()

    if policy_id:
        pol = db.query(InsurancePolicy).filter(InsurancePolicy.id == policy_id).first()
        if pol and pol.verification_status in ("additional_docs_required", "verified"):
            pol.verification_status = "resubmitted"
    if claim_id:
        cl = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).first()
        if cl:
            cl.package_ready = False
            if cl.doc_verification_status in ("additional_docs_required", "verified"):
                prev = cl.doc_verification_status
                cl.doc_verification_status = "resubmitted"
                _record_claim_history(db, cl.id, "document", prev, "resubmitted", actor_user_id, f"Patient resubmitted {doc_type}")


@router.post("/patient/insurance/documents")
async def patient_upload_document(
    request: Request,
    doc_type: str = Form(...),
    policy_id: int | None = Form(None),
    claim_id: int | None = Form(None),
    file: UploadFile = File(...),
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    if doc_type not in ALLOWED_DOC_TYPES:
        raise HTTPException(status_code=422, detail="Invalid insurance doc_type")
    patient = _resolve_patient_for_user(db, user, write=True)
    if policy_id:
        pol = db.query(InsurancePolicy).filter(InsurancePolicy.id == policy_id, InsurancePolicy.patient_id == patient.id).first()
        if not pol:
            raise HTTPException(status_code=404, detail="Policy not found")
    if claim_id:
        cl = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id, InsuranceClaim.patient_id == patient.id).first()
        if not cl:
            raise HTTPException(status_code=404, detail="Claim not found")

    raw = await file.read()
    safe_name, mime_type = validate_document_structure(raw, file.filename or "document", file.content_type or "")
    _check_ins_rate_limit(db, f"ins_upload:{patient.id}", 20, timedelta(hours=1))

    doc = _save_uploaded_doc_bytes(
        db=db,
        patient=patient,
        user=user,
        doc_type=doc_type,
        file_name=safe_name,
        mime_type=mime_type,
        raw=raw,
        policy_id=policy_id,
        claim_id=claim_id,
    )
    _mark_requests_resubmitted(db, patient.id, policy_id, claim_id, doc_type, user.id)
    db.flush()
    log_audit(
        db,
        action="insurance_document_uploaded",
        user_id=user.id,
        resource=f"insurance_document:{doc.id}",
        details=f"doc_type={doc_type}, version={doc.version_number}",
        ip_address=_client_ip(request),
    )
    _notify_admins(
        db,
        f"Patient #{patient.id} uploaded insurance document ({doc_type}).",
        event_type="insurance.document.uploaded",
        event_ref=f"doc_{doc.id}_uploaded",
        entity_type="insurance_document",
        entity_id=doc.id,
        navigation_target="/admin/insurance/verification",
    )
    db.commit()
    _safe_dispatch_outbox(db)
    db.refresh(doc)
    return _serialize_doc(doc)


@router.post("/patient/insurance/documents/{doc_id}/resubmit")
async def patient_resubmit_document(
    doc_id: int,
    request: Request,
    file: UploadFile = File(...),
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Create a new version of an existing document without silently overwriting verified versions."""
    patient = _resolve_patient_for_user(db, user, write=True)
    prev_doc = db.query(InsuranceDocument).filter(InsuranceDocument.id == doc_id, InsuranceDocument.patient_id == patient.id).first()
    if not prev_doc:
        raise HTTPException(status_code=404, detail="Document not found")

    raw = await file.read()
    safe_name, mime_type = validate_document_structure(raw, file.filename or prev_doc.file_name, file.content_type or "")
    _check_ins_rate_limit(db, f"ins_upload:{patient.id}", 20, timedelta(hours=1))

    prev_doc.is_current_version = False
    new_doc = _save_uploaded_doc_bytes(
        db=db,
        patient=patient,
        user=user,
        doc_type=prev_doc.doc_type,
        file_name=safe_name,
        mime_type=mime_type,
        raw=raw,
        policy_id=prev_doc.policy_id,
        claim_id=prev_doc.claim_id,
        version_number=int(prev_doc.version_number or 1) + 1,
        previous_document_id=prev_doc.id,
        verification_status="resubmitted",
    )
    _mark_requests_resubmitted(db, patient.id, prev_doc.policy_id, prev_doc.claim_id, prev_doc.doc_type, user.id)
    db.flush()
    log_audit(
        db,
        action="insurance_document_resubmitted",
        user_id=user.id,
        resource=f"insurance_document:{new_doc.id}",
        details=f"previous_doc={prev_doc.id}, version={new_doc.version_number}",
        ip_address=_client_ip(request),
    )
    _notify_admins(
        db,
        f"Patient #{patient.id} resubmitted {prev_doc.doc_type} (v{new_doc.version_number}).",
        event_type="insurance.document.resubmitted",
        event_ref=f"doc_{new_doc.id}_resubmitted",
        entity_type="insurance_document",
        entity_id=new_doc.id,
        navigation_target="/admin/insurance/verification",
    )
    db.commit()
    _safe_dispatch_outbox(db)
    db.refresh(new_doc)
    return _serialize_doc(new_doc)


def _stream_insurance_doc(doc: InsuranceDocument) -> Response:
    if (doc.malware_scan_status or "pending_scan") != "clean":
        raise HTTPException(
            status_code=409,
            detail="Document security scan is not complete or document is quarantined.",
        )
    safe_name = sanitize_filename(doc.file_name or "document")
    headers = {
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": f'attachment; filename="{safe_name}"',
    }
    if doc.care_file_id:
        content, ctype = CareClient().download_file_bytes(doc.care_file_id)
        return Response(content=content, media_type=ctype or doc.mime_type, headers=headers)
    if doc.local_storage_key:
        path = Path(__file__).resolve().parent.parent / "private_uploads" / "insurance" / Path(doc.local_storage_key).name
        if not path.exists():
            path = LOCAL_INSURANCE_STORAGE_DIR / Path(doc.local_storage_key).name
        if not path.exists():
            alt = Path(__file__).resolve().parent.parent / "care_case_uploads" / Path(doc.local_storage_key).name
            if alt.exists():
                path = alt
        if path.exists():
            return Response(content=path.read_bytes(), media_type=doc.mime_type, headers=headers)
    raise HTTPException(status_code=404, detail="Document file bytes not found")


@router.get("/patient/insurance/documents/{doc_id}/download")
def patient_download_document(
    doc_id: int,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=False)
    doc = db.query(InsuranceDocument).filter(InsuranceDocument.id == doc_id, InsuranceDocument.patient_id == patient.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return _stream_insurance_doc(doc)


@router.get("/patient/insurance/eligible-payments")
def patient_eligible_payments(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=False)
    items: list[dict] = []

    cases = db.query(CareCase).filter(CareCase.patient_id == patient.id).all()
    for c in cases:
        pays = (
            db.query(CareCasePayment)
            .filter(CareCasePayment.care_case_id == c.id, CareCasePayment.status.in_(("paid", "partially_refunded")))
            .all()
        )
        for p in pays:
            summary = _get_payment_summary(db, "care_case", p.id, patient.id)
            active_claim = (
                db.query(InsuranceClaim)
                .filter(
                    InsuranceClaim.source_payment_type == "care_case",
                    InsuranceClaim.source_payment_id == p.id,
                    InsuranceClaim.claim_status != "rejected",
                )
                .first()
            )
            items.append({**summary, "already_claimed": active_claim is not None, "claim_id": active_claim.id if active_claim else None})

    crs = db.query(CareRequest).filter(CareRequest.patient_id == patient.id).all()
    for cr in crs:
        pays = (
            db.query(ExtraCarePayment)
            .filter(ExtraCarePayment.care_request_id == cr.id, ExtraCarePayment.status.in_(("paid", "partially_refunded")))
            .all()
        )
        for p in pays:
            summary = _get_payment_summary(db, "extra_care", p.id, patient.id)
            active_claim = (
                db.query(InsuranceClaim)
                .filter(
                    InsuranceClaim.source_payment_type == "extra_care",
                    InsuranceClaim.source_payment_id == p.id,
                    InsuranceClaim.claim_status != "rejected",
                )
                .first()
            )
            items.append({**summary, "already_claimed": active_claim is not None, "claim_id": active_claim.id if active_claim else None})

    return items


@router.get("/patient/insurance/claims")
def patient_list_claims(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=False)
    claims = (
        db.query(InsuranceClaim)
        .filter(InsuranceClaim.patient_id == patient.id)
        .order_by(InsuranceClaim.id.desc())
        .all()
    )
    return [_serialize_claim(db, c, include_details=False) for c in claims]


@router.get("/patient/insurance/claims/{claim_id}")
def patient_get_claim(
    claim_id: int,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=False)
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id, InsuranceClaim.patient_id == patient.id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    return _serialize_claim(db, c, include_details=True)


@router.post("/patient/insurance/claims")
def patient_create_claim(
    body: ClaimCreateRequest,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=True)
    pol = db.query(InsurancePolicy).filter(
        InsurancePolicy.id == body.policy_id,
        InsurancePolicy.patient_id == patient.id,
        InsurancePolicy.is_active.is_(True),
    ).first()
    if not pol:
        raise HTTPException(status_code=404, detail="Insurance policy not found")
    if not pol.consent_given or pol.consent_withdrawn_at is not None:
        raise HTTPException(status_code=422, detail="Active patient consent is required before raising a claim.")

    pay_summary = _get_payment_summary(db, body.source_payment_type, body.source_payment_id, patient.id)
    existing = (
        db.query(InsuranceClaim)
        .filter(
            InsuranceClaim.source_payment_type == body.source_payment_type,
            InsuranceClaim.source_payment_id == body.source_payment_id,
            InsuranceClaim.claim_status != "rejected",
        )
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"An active insurance claim ({existing.claim_number}) already exists for this payment.",
        )

    if body.service_category not in ALLOWED_SERVICE_CATEGORIES:
        raise HTTPException(status_code=422, detail="Invalid healthcare service_category.")

    req_paise = body.requested_claim_paise or pay_summary["remaining_refundable_paise"]
    if req_paise <= 0:
        raise HTTPException(status_code=422, detail="No remaining claimable balance on this payment.")
    if req_paise > pay_summary["remaining_refundable_paise"]:
        raise HTTPException(status_code=422, detail="Requested claim amount cannot exceed remaining claimable payment balance.")

    claim_num = f"VQ-IC-{1000 + (db.query(func.count(InsuranceClaim.id)).scalar() or 0) + 1}-{secrets.token_hex(2).upper()}"
    c = InsuranceClaim(
        claim_number=claim_num,
        patient_id=patient.id,
        policy_id=pol.id,
        created_by_user_id=user.id,
        source_payment_type=body.source_payment_type,
        source_payment_id=body.source_payment_id,
        service_category=body.service_category,
        coverage_status="unknown",
        total_service_fee_paise=pay_summary["original_paid_paise"],
        patient_paid_paise=pay_summary["original_paid_paise"],
        requested_claim_paise=req_paise,
        patient_out_of_pocket_paise=pay_summary["original_paid_paise"],
        doc_verification_status="submitted" if body.submit_now else "draft",
        claim_status="submitted_to_vivoquest" if body.submit_now else "draft",
        settlement_status="not_applicable",
        refund_status="not_eligible",
    )
    db.add(c)
    db.flush()

    if body.document_ids:
        docs = (
            db.query(InsuranceDocument)
            .filter(InsuranceDocument.id.in_(body.document_ids), InsuranceDocument.patient_id == patient.id)
            .all()
        )
        for d in docs:
            d.claim_id = c.id

    _record_claim_history(db, c.id, "document", "", c.doc_verification_status, user.id, "Claim created")
    log_audit(
        db,
        action="insurance_claim_created",
        user_id=user.id,
        resource=f"insurance_claim:{c.id}",
        details=f"claim_number={c.claim_number}, requested_paise={c.requested_claim_paise}",
        ip_address=_client_ip(request),
    )
    _notify_admins(
        db,
        f"New insurance claim {c.claim_number} raised by patient #{patient.id}.",
        event_type="insurance.claim.created",
        event_ref=f"claim_{c.id}_created",
        entity_type="insurance_claim",
        entity_id=c.id,
        navigation_target=f"/admin/insurance/claims/{c.id}",
        template_params={"claim_number": c.claim_number},
    )
    _notify_patient(
        db,
        patient,
        f"Your insurance claim {c.claim_number} has been created.",
        event_type="insurance.claim.created",
        event_ref=f"claim_{c.id}_created",
        entity_type="insurance_claim",
        entity_id=c.id,
        navigation_target=f"insurance_claim_detail:{c.id}",
        template_params={"claim_number": c.claim_number},
    )
    db.commit()
    _safe_dispatch_outbox(db)
    db.refresh(c)
    return _serialize_claim(db, c, include_details=True)


@router.post("/patient/insurance/claims/{claim_id}/withdraw")
def patient_withdraw_claim(
    claim_id: int,
    body: ClaimWithdrawRequest,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=True)
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id, InsuranceClaim.patient_id == patient.id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    if c.claim_status in ("rejected", "withdrawn", "closed", "approved", "partially_approved"):
        raise HTTPException(status_code=409, detail=f"Claim in status '{c.claim_status}' cannot be withdrawn.")

    prev = c.claim_status
    pre_external = prev in ("draft", "submitted_to_vivoquest", "ready_for_submission")
    next_st = "withdrawn" if pre_external else "withdrawal_requested"
    _assert_claim_transition(prev, next_st)
    c.claim_status = next_st
    c.withdrawal_requested_at = _utcnow()
    c.withdrawal_reason = body.reason.strip()
    _record_claim_history(db, c.id, "claim", prev, next_st, user.id, body.reason.strip())
    log_audit(
        db,
        action="patient_insurance_claim_withdraw",
        user_id=user.id,
        resource=f"insurance_claim:{c.id}",
        details=f"from={prev}, to={next_st}",
        ip_address=_client_ip(request),
    )
    _notify_admins(
        db,
        f"Claim {c.claim_number} status updated to {next_st} by patient.",
        event_type=f"insurance.claim.{next_st}",
        event_ref=f"claim_{c.id}_{next_st}",
        entity_type="insurance_claim",
        entity_id=c.id,
        navigation_target=f"/admin/insurance/claims/{c.id}",
        template_params={"claim_number": c.claim_number},
    )
    db.commit()
    _safe_dispatch_outbox(db)
    return _serialize_claim(db, c, include_details=True)


@router.get("/patient/insurance/payments-refunds")
def patient_payments_and_refunds(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    patient = _resolve_patient_for_user(db, user, write=False)
    claims = (
        db.query(InsuranceClaim)
        .filter(InsuranceClaim.patient_id == patient.id)
        .order_by(InsuranceClaim.id.desc())
        .all()
    )
    rows = []
    for c in claims:
        pay_summary = _get_payment_summary(db, c.source_payment_type, c.source_payment_id, patient.id)
        serialized = _serialize_claim(db, c, include_details=False)
        serialized["cancellation_refunded_paise"] = pay_summary["cancellation_refunded_paise"]
        serialized["remaining_refundable_paise"] = pay_summary["remaining_refundable_paise"]
        rows.append(serialized)
    return {"upfront_model_notice": UPFRONT_MODEL_NOTICE, "items": rows}


# ---------------------------------------------------------------------------
# Admin Endpoints
# ---------------------------------------------------------------------------


@router.get("/admin/insurance/overview")
def admin_insurance_overview(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    return {
        "pending_policies": db.query(InsurancePolicy)
        .filter(InsurancePolicy.verification_status.in_(("pending", "under_review", "resubmitted")))
        .count(),
        "pending_doc_verification": db.query(InsuranceClaim)
        .filter(InsuranceClaim.doc_verification_status.in_(("submitted", "verification_pending", "under_review", "resubmitted")))
        .count(),
        "patient_resubmissions": db.query(InsuranceClaim)
        .filter(InsuranceClaim.doc_verification_status == "resubmitted")
        .count(),
        "additional_docs_required": db.query(InsuranceClaim)
        .filter(InsuranceClaim.doc_verification_status == "additional_docs_required")
        .count(),
        "claims_ready_for_submission": db.query(InsuranceClaim)
        .filter(InsuranceClaim.claim_status == "ready_for_insurer_submission")
        .count(),
        "claims_under_review": db.query(InsuranceClaim)
        .filter(InsuranceClaim.claim_status.in_(("submitted_to_insurer", "under_review")))
        .count(),
        "open_insurer_queries": db.query(InsuranceClaim)
        .filter(InsuranceClaim.claim_status == "insurer_query_received")
        .count(),
        "settlements_pending": db.query(InsuranceClaim)
        .filter(
            InsuranceClaim.claim_status.in_(("approved", "partially_approved")),
            InsuranceClaim.settlement_status == "pending",
        )
        .count(),
        "settlements_awaiting_verification": db.query(InsuranceSettlement)
        .filter(InsuranceSettlement.verification_status == "verification_pending")
        .count(),
        "refunds_pending": db.query(InsuranceClaim).filter(InsuranceClaim.refund_status.in_(("pending", "eligible"))).count(),
        "refunds_awaiting_approval": db.query(InsuranceRefund)
        .filter(InsuranceRefund.status == "pending_approval")
        .count(),
        "refunds_requiring_reconciliation": db.query(InsuranceRefund)
        .filter(InsuranceRefund.status == "reconciliation_required")
        .count(),
        "docs_pending_scan": db.query(InsuranceDocument)
        .filter(InsuranceDocument.malware_scan_status.in_(("pending_scan", "scanning")))
        .count(),
        "docs_scan_failed": db.query(InsuranceDocument)
        .filter(InsuranceDocument.malware_scan_status == "scan_failed")
        .count(),
        "docs_quarantined": db.query(InsuranceDocument)
        .filter(InsuranceDocument.malware_scan_status.in_(("malware_detected", "quarantined")))
        .count(),
    }


@router.get("/admin/insurance/policies")
def admin_list_policies(
    status_filter: str | None = Query(None),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    q = db.query(InsurancePolicy).order_by(InsurancePolicy.id.desc())
    if status_filter:
        q = q.filter(InsurancePolicy.verification_status == status_filter)
    return [_serialize_policy(p, db) for p in q.limit(200).all()]


@router.get("/admin/insurance/policies/{policy_id}")
def admin_get_policy(
    policy_id: int,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    p = db.query(InsurancePolicy).filter(InsurancePolicy.id == policy_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Policy not found")
    return _serialize_policy(p, db, include_details=True)


@router.post("/admin/insurance/policies/{policy_id}/verify")
def admin_verify_policy(
    policy_id: int,
    body: PolicyVerifyRequest,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.policy.verify")),
    db: Session = Depends(get_db),
):
    p = db.query(InsurancePolicy).filter(InsurancePolicy.id == policy_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Policy not found")
    if body.status in ("rejected", "additional_docs_required") and not body.notes.strip():
        raise HTTPException(status_code=422, detail="A clear reason/note is required for rejection or document requests.")
    _assert_doc_transition(p.verification_status, body.status)
    p.verification_status = body.status
    p.verification_notes = body.notes.strip()
    p.verified_by_user_id = admin.id
    p.verified_at = _utcnow()
    pat = db.query(Patient).filter(Patient.id == p.patient_id).first()
    if pat:
        pol_ev = (
            "insurance.policy.verified"
            if body.status == "verified"
            else "insurance.policy.rejected"
            if body.status == "rejected"
            else "insurance.policy.under_review"
            if body.status == "under_review"
            else "insurance.document.additional_required"
        )
        _notify_patient(
            db,
            pat,
            f"Insurance policy ({p.insurer_name} ****{p.policy_number_last4}) status: {body.status}.",
            event_type=pol_ev,
            event_ref=f"policy_{p.id}_{body.status}",
            entity_type="insurance_policy",
            entity_id=p.id,
            navigation_target=f"insurance_policies:{p.id}",
        )
    log_audit(
        db,
        action="admin_insurance_policy_verify",
        user_id=admin.id,
        resource=f"insurance_policy:{p.id}",
        details=f"status={body.status}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_policy(p, db, include_details=True)


@router.delete("/admin/insurance/policies/{policy_id}")
def admin_delete_policy(
    policy_id: int,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.policy.verify")),
    db: Session = Depends(get_db),
):
    """Permanently delete a policy when it has no linked claims or financial records."""
    p = db.query(InsurancePolicy).filter(InsurancePolicy.id == policy_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Policy not found")
    linked_claims = db.query(InsuranceClaim).filter(InsuranceClaim.policy_id == p.id).count()
    if linked_claims > 0:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot delete policy: {linked_claims} linked insurance claim(s) exist. Reject/archive instead to preserve audit integrity.",
        )

    docs = db.query(InsuranceDocument).filter(InsuranceDocument.policy_id == p.id).all()
    doc_ids = [d.id for d in docs]
    if doc_ids:
        db.query(InsuranceDocumentScanJob).filter(InsuranceDocumentScanJob.document_id.in_(doc_ids)).delete(synchronize_session=False)
    for d in docs:
        if d.local_storage_key:
            try:
                fp = _safe_local_doc_path(d.local_storage_key)
                if fp.exists():
                    fp.unlink()
            except Exception:
                pass
    db.query(InsuranceDocumentRequest).filter(InsuranceDocumentRequest.policy_id == p.id).delete(synchronize_session=False)
    db.query(InsuranceConsentRecord).filter(InsuranceConsentRecord.policy_id == p.id).delete(synchronize_session=False)
    db.query(InsuranceDocument).filter(InsuranceDocument.policy_id == p.id).delete(synchronize_session=False)

    insurer = p.insurer_name
    last4 = p.policy_number_last4
    pat_id = p.patient_id
    db.delete(p)
    log_audit(
        db,
        action="admin_insurance_policy_deleted",
        user_id=admin.id,
        resource=f"insurance_policy:{policy_id}",
        details=f"patient_id={pat_id}, insurer={insurer}, last4={last4}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return {"deleted": True, "policy_id": policy_id}


@router.get("/admin/insurance/verification-queue")
def admin_verification_queue(
    search: str | None = Query(None),
    status: str | None = Query(None),
    insurer: str | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    sort: str = Query("newest"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Server-side paginated, searchable, filterable document verification queue."""
    from sqlalchemy import or_

    # Real DB summary counts across all verification requests
    status_rows = (
        db.query(InsuranceClaim.doc_verification_status, func.count(InsuranceClaim.id))
        .group_by(InsuranceClaim.doc_verification_status)
        .all()
    )
    counts = {str(st or "pending"): int(cnt) for st, cnt in status_rows}
    summary = {
        "total": sum(counts.values()),
        "pending": counts.get("pending", 0) + counts.get("resubmitted", 0),
        "under_review": counts.get("under_review", 0),
        "additional_docs_required": counts.get("additional_docs_required", 0),
        "verified": counts.get("verified", 0),
        "rejected": counts.get("rejected", 0),
    }

    insurers = [
        r[0]
        for r in db.query(InsurancePolicy.insurer_name)
        .filter(InsurancePolicy.insurer_name != "")
        .distinct()
        .order_by(InsurancePolicy.insurer_name.asc())
        .all()
    ]

    q = (
        db.query(InsuranceClaim, InsurancePolicy, Patient, User)
        .join(InsurancePolicy, InsurancePolicy.id == InsuranceClaim.policy_id)
        .join(Patient, Patient.id == InsuranceClaim.patient_id)
        .outerjoin(User, User.id == Patient.patient_user_id)
    )

    if status and status != "all":
        if status == "pending":
            q = q.filter(InsuranceClaim.doc_verification_status.in_(["pending", "resubmitted"]))
        else:
            q = q.filter(InsuranceClaim.doc_verification_status == status)

    if insurer and insurer != "all":
        q = q.filter(InsurancePolicy.insurer_name == insurer)

    if search and search.strip():
        pat = f"%{search.strip()}%"
        q = q.filter(
            or_(
                InsuranceClaim.claim_number.ilike(pat),
                InsurancePolicy.insurer_name.ilike(pat),
                InsurancePolicy.policy_number_last4.ilike(pat),
                User.full_name.ilike(pat),
            )
        )

    if date_from and date_from.strip():
        try:
            df = datetime.strptime(date_from.strip()[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
            q = q.filter(InsuranceClaim.created_at >= df)
        except ValueError:
            pass

    if date_to and date_to.strip():
        try:
            dt = datetime.strptime(date_to.strip()[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc) + timedelta(days=1)
            q = q.filter(InsuranceClaim.created_at < dt)
        except ValueError:
            pass

    total_filtered = q.count()
    order_col = InsuranceClaim.id.asc() if sort == "oldest" else InsuranceClaim.id.desc()
    rows = q.order_by(order_col).offset((page - 1) * page_size).limit(page_size).all()

    claim_ids = [c.id for c, _, _, _ in rows]
    doc_counts: dict[int, int] = {}
    if claim_ids:
        for cid, cnt in (
            db.query(InsuranceDocument.claim_id, func.count(InsuranceDocument.id))
            .filter(InsuranceDocument.claim_id.in_(claim_ids), InsuranceDocument.is_current_version.is_(True))
            .group_by(InsuranceDocument.claim_id)
            .all()
        ):
            doc_counts[int(cid)] = int(cnt)

    items = [
        {
            "id": c.id,
            "claim_number": c.claim_number,
            "patient_id": c.patient_id,
            "patient_name": u.full_name if u and u.full_name else f"Patient #{c.patient_id}",
            "insurer_name": pol.insurer_name,
            "policy_number_masked": f"****{pol.policy_number_last4}",
            "document_count": doc_counts.get(c.id, 0),
            "doc_verification_status": c.doc_verification_status,
            "claim_status": c.claim_status,
            "created_at": c.created_at.isoformat() if c.created_at else None,
        }
        for c, pol, _, u in rows
    ]

    return {
        "summary": summary,
        "insurers": insurers,
        "items": items,
        "total": total_filtered,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, (total_filtered + page_size - 1) // page_size),
    }


@router.get("/admin/insurance/claims")
def admin_list_claims(
    claim_status: str | None = Query(None),
    doc_status: str | None = Query(None),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    q = db.query(InsuranceClaim).order_by(InsuranceClaim.id.desc())
    if claim_status:
        q = q.filter(InsuranceClaim.claim_status == claim_status)
    if doc_status:
        q = q.filter(InsuranceClaim.doc_verification_status == doc_status)
    return [_serialize_claim(db, c, include_details=False) for c in q.limit(200).all()]


@router.get("/admin/insurance/claims/{claim_id}")
def admin_get_claim(
    claim_id: int,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    return _serialize_claim(db, c, include_details=True)


@router.get("/admin/insurance/documents/{doc_id}/download")
def admin_download_document(
    doc_id: int,
    _admin: User = Depends(require_insurance_permission("insurance.document.read")),
    db: Session = Depends(get_db),
):
    doc = db.query(InsuranceDocument).filter(InsuranceDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return _stream_insurance_doc(doc)


@router.post("/admin/insurance/documents/{doc_id}/verify")
def admin_verify_single_document(
    doc_id: int,
    body: SingleDocVerifyRequest,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.document.verify")),
    db: Session = Depends(get_db),
):
    doc = db.query(InsuranceDocument).filter(InsuranceDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    if body.status in ("rejected", "additional_docs_required") and not body.reason.strip():
        raise HTTPException(status_code=422, detail="A clear reason is required when requesting documents or rejecting.")
    _assert_doc_transition(doc.verification_status, body.status)
    prev = doc.verification_status
    doc.verification_status = body.status
    doc.rejection_reason = body.reason.strip()
    doc.verified_by_user_id = admin.id
    doc.verified_at = _utcnow()
    log_audit(
        db,
        action="admin_insurance_single_doc_verified",
        user_id=admin.id,
        resource=f"insurance_document:{doc.id}",
        details=f"from={prev}, to={body.status}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_doc(doc)


@router.post("/admin/insurance/document-requests")
def admin_create_document_request(
    body: DocumentRequestCreate,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if body.doc_type not in ALLOWED_DOC_TYPES:
        raise HTTPException(status_code=422, detail="Invalid doc_type")
    if not body.policy_id and not body.claim_id:
        raise HTTPException(status_code=422, detail="Either policy_id or claim_id is required.")

    patient_id: int | None = None
    if body.claim_id:
        cl = db.query(InsuranceClaim).filter(InsuranceClaim.id == body.claim_id).first()
        if not cl:
            raise HTTPException(status_code=404, detail="Claim not found")
        patient_id = cl.patient_id
        prev = cl.doc_verification_status
        _assert_doc_transition(prev, "additional_docs_required")
        cl.doc_verification_status = "additional_docs_required"
        _record_claim_history(db, cl.id, "document", prev, "additional_docs_required", admin.id, body.instructions.strip())
    if body.policy_id:
        pol = db.query(InsurancePolicy).filter(InsurancePolicy.id == body.policy_id).first()
        if not pol:
            raise HTTPException(status_code=404, detail="Policy not found")
        patient_id = patient_id or pol.patient_id
        if not body.claim_id:
            _assert_doc_transition(pol.verification_status, "additional_docs_required")
            pol.verification_status = "additional_docs_required"
            pol.verification_notes = body.instructions.strip()

    req = InsuranceDocumentRequest(
        patient_id=patient_id,
        policy_id=body.policy_id,
        claim_id=body.claim_id,
        doc_type=body.doc_type,
        reason=body.reason.strip(),
        instructions=body.instructions.strip(),
        status="open",
        requested_by_user_id=admin.id,
    )
    db.add(req)
    db.flush()
    pat = db.query(Patient).filter(Patient.id == patient_id).first()
    if pat:
        _notify_patient(
            db,
            pat,
            f"Additional insurance document requested ({body.doc_type}): {body.instructions.strip()}",
            event_type="insurance.document.additional_required",
            event_ref=f"doc_req_{req.id}",
            entity_type="insurance_doc_request",
            entity_id=req.id,
            navigation_target=f"insurance_documents:{body.policy_id or ''}:{body.claim_id or ''}",
        )
    log_audit(
        db,
        action="admin_insurance_doc_requested",
        user_id=admin.id,
        resource=f"insurance_doc_request:{req.id}",
        details=f"doc_type={body.doc_type}, policy_id={body.policy_id}, claim_id={body.claim_id}",
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(req)
    return _serialize_doc_request(req)


@router.post("/admin/insurance/claims/{claim_id}/verify-documents")
def admin_verify_claim_documents(
    claim_id: int,
    body: ClaimDocVerifyRequest,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.document.verify")),
    db: Session = Depends(get_db),
):
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    if body.status in ("additional_docs_required", "rejected") and not body.reason.strip():
        raise HTTPException(status_code=422, detail="A clear reason is required when requesting documents or rejecting.")

    if body.status == "verified":
        current_docs = (
            db.query(InsuranceDocument)
            .filter(InsuranceDocument.claim_id == c.id, InsuranceDocument.is_current_version.is_(True))
            .all()
        )
        if not current_docs:
            raise HTTPException(
                status_code=422,
                detail="Cannot verify claim with no uploaded documents. Request additional documents instead.",
            )
        unsafe = [d for d in current_docs if (d.malware_scan_status or "pending_scan") != "clean"]
        if unsafe:
            raise HTTPException(
                status_code=422,
                detail="Cannot verify documents while uploaded files are unscanned, failed, or quarantined.",
            )

    prev = c.doc_verification_status
    _assert_doc_transition(prev, body.status)
    c.doc_verification_status = body.status
    if body.status == "rejected":
        c.rejection_reason = body.reason.strip()
    if body.status == "verified":
        open_reqs = (
            db.query(InsuranceDocumentRequest)
            .filter(InsuranceDocumentRequest.claim_id == c.id, InsuranceDocumentRequest.status != "resolved")
            .all()
        )
        for r in open_reqs:
            r.status = "resolved"
            r.resolved_at = _utcnow()

    _record_claim_history(db, c.id, "document", prev, body.status, admin.id, body.reason.strip())
    pat = db.query(Patient).filter(Patient.id == c.patient_id).first()
    if pat:
        doc_ev = (
            "insurance.document.verified"
            if body.status == "verified"
            else "insurance.document.rejected"
            if body.status == "rejected"
            else "insurance.document.additional_required"
        )
        _notify_patient(
            db,
            pat,
            f"Claim {c.claim_number} document status updated to {body.status}.",
            event_type=doc_ev,
            event_ref=f"claim_{c.id}_doc_{body.status}",
            entity_type="insurance_claim",
            entity_id=c.id,
            navigation_target=f"insurance_claim_detail:{c.id}",
            template_params={"claim_number": c.claim_number},
        )
    log_audit(
        db,
        action="admin_insurance_claim_docs_verified",
        user_id=admin.id,
        resource=f"insurance_claim:{c.id}",
        details=f"from={prev}, to={body.status}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_claim(db, c, include_details=True)


@router.post("/admin/insurance/claims/{claim_id}/prepare-package")
def admin_prepare_claim_package(
    claim_id: int,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    pol = db.query(InsurancePolicy).filter(InsurancePolicy.id == c.policy_id).first()
    if not pol or not pol.consent_given or pol.consent_withdrawn_at is not None:
        raise HTTPException(status_code=409, detail="Active patient consent is required to prepare a claim package.")
    if c.doc_verification_status != "verified":
        raise HTTPException(status_code=409, detail="All required claim documents must be verified before preparing the package.")

    docs = (
        db.query(InsuranceDocument)
        .filter(InsuranceDocument.claim_id == c.id, InsuranceDocument.is_current_version.is_(True))
        .all()
    )
    if not docs:
        raise HTTPException(status_code=409, detail="At least one verified document is required in the claim package.")
    unsafe = [d for d in docs if (d.malware_scan_status or "pending_scan") != "clean"]
    if unsafe:
        raise HTTPException(status_code=409, detail="All claim package documents must pass malware scanning before preparation.")

    manifest = {
        "claim_number": c.claim_number,
        "patient_id": c.patient_id,
        "policy_id": pol.id,
        "insurer_name": pol.insurer_name,
        "consent_version": pol.consent_text_version,
        "prepared_by_user_id": admin.id,
        "prepared_at": _utcnow().isoformat(),
        "documents": [
            {
                "id": d.id,
                "doc_type": d.doc_type,
                "file_name": d.file_name,
                "version_number": d.version_number,
                "verification_status": d.verification_status,
            }
            for d in docs
        ],
    }
    c.package_manifest_json = json.dumps(manifest)
    c.package_ready = True
    if c.claim_status in ("draft", "submitted_to_vivoquest"):
        prev = c.claim_status
        _assert_claim_transition(prev, "ready_for_submission")
        c.claim_status = "ready_for_submission"
        _record_claim_history(db, c.id, "claim", prev, "ready_for_submission", admin.id, "Claim package prepared")

    pat = db.query(Patient).filter(Patient.id == c.patient_id).first()
    if pat:
        _notify_patient(
            db,
            pat,
            f"Claim {c.claim_number} is ready for submission.",
            event_type="insurance.claim.ready_for_submission",
            event_ref=f"claim_{c.id}_ready",
            entity_type="insurance_claim",
            entity_id=c.id,
            navigation_target=f"insurance_claim_detail:{c.id}",
            template_params={"claim_number": c.claim_number},
        )
    log_audit(
        db,
        action="admin_insurance_package_prepared",
        user_id=admin.id,
        resource=f"insurance_claim:{c.id}",
        details=f"docs={len(docs)}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_claim(db, c, include_details=True)


@router.get("/admin/insurance/claims/{claim_id}/package")
def admin_get_claim_package(
    claim_id: int,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    if not c.package_ready:
        raise HTTPException(status_code=409, detail="Claim package is not prepared or needs re-verification.")
    return json.loads(c.package_manifest_json or "{}")


@router.post("/admin/insurance/claims/{claim_id}/submit")
def admin_submit_claim_to_insurer(
    claim_id: int,
    body: ClaimSubmitRequest,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.claim.submit")),
    db: Session = Depends(get_db),
):
    if body.submission_method == "api":
        raise HTTPException(status_code=403, detail="Automated external insurer API submission is disabled.")
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).with_for_update().first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    if c.submitted_at is not None or c.claim_status in ("submitted_to_insurer", "under_review", "approved", "partially_approved"):
        raise HTTPException(status_code=409, detail="Claim has already been submitted to the insurer.")
    pol = db.query(InsurancePolicy).filter(InsurancePolicy.id == c.policy_id).first()
    if not pol or not pol.consent_given or pol.consent_withdrawn_at is not None:
        raise HTTPException(status_code=409, detail="Active patient consent is required before external insurer submission.")
    if c.doc_verification_status != "verified" or not c.package_ready:
        raise HTTPException(status_code=409, detail="Claim documents must be verified and package prepared before submission.")

    prev = c.claim_status
    _assert_claim_transition(prev, "submitted_to_insurer")
    c.submission_method = body.submission_method
    c.submission_channel = body.submission_channel.strip()
    c.insurer_reference_no = body.external_claim_ref.strip()
    c.tpa_name = body.tpa_name.strip()
    c.tpa_reference_no = body.tpa_reference_no.strip()
    c.submission_evidence = body.submission_evidence.strip()
    c.submitted_at = _utcnow()
    c.submitted_by_user_id = admin.id
    c.claim_status = "submitted_to_insurer"
    _record_claim_history(
        db,
        c.id,
        "claim",
        prev,
        "submitted_to_insurer",
        admin.id,
        f"method={body.submission_method}, ref={c.insurer_reference_no}",
    )
    pat = db.query(Patient).filter(Patient.id == c.patient_id).first()
    if pat:
        _notify_patient(
            db,
            pat,
            f"Claim {c.claim_number} submitted to insurer (Ref: {c.insurer_reference_no}).",
            event_type="insurance.claim.submitted_to_insurer",
            event_ref=f"claim_{c.id}_submitted",
            entity_type="insurance_claim",
            entity_id=c.id,
            navigation_target=f"insurance_claim_detail:{c.id}",
            template_params={"claim_number": c.claim_number},
        )
    log_audit(
        db,
        action="admin_insurance_claim_submitted",
        user_id=admin.id,
        resource=f"insurance_claim:{c.id}",
        details=f"method={body.submission_method}, external_ref={c.insurer_reference_no}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_claim(db, c, include_details=True)


@router.post("/admin/insurance/claims/{claim_id}/queries")
def admin_record_insurer_query(
    claim_id: int,
    body: InsurerQueryCreateRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    prev = c.claim_status
    _assert_claim_transition(prev, "insurer_query_received")

    q = InsuranceInsurerQuery(
        claim_id=c.id,
        patient_id=c.patient_id,
        query_reference=body.query_reference.strip(),
        received_date=body.received_date.strip(),
        requested_info=body.requested_info.strip(),
        requested_doc_type=body.requested_doc_type.strip(),
        response_deadline=body.response_deadline.strip(),
        status="open",
        patient_instructions=body.patient_instructions.strip(),
        recorded_by_user_id=admin.id,
    )
    db.add(q)
    c.claim_status = "insurer_query_received"
    _record_claim_history(db, c.id, "claim", prev, "insurer_query_received", admin.id, body.requested_info.strip())

    if body.requested_doc_type.strip() in ALLOWED_DOC_TYPES:
        db.add(
            InsuranceDocumentRequest(
                patient_id=c.patient_id,
                policy_id=c.policy_id,
                claim_id=c.id,
                doc_type=body.requested_doc_type.strip(),
                reason=body.requested_info.strip(),
                instructions=body.patient_instructions.strip(),
                status="open",
                requested_by_user_id=admin.id,
            )
        )
        c.doc_verification_status = "additional_docs_required"

    pat = db.query(Patient).filter(Patient.id == c.patient_id).first()
    if pat:
        _notify_patient(
            db,
            pat,
            f"Insurer query received for {c.claim_number}: {body.patient_instructions.strip()}",
            event_type="insurance.claim.query_received",
            event_ref=f"claim_{c.id}_query_{c.updated_at.isoformat() if c.updated_at else 'now'}",
            entity_type="insurance_claim",
            entity_id=c.id,
            navigation_target=f"insurance_claim_detail:{c.id}",
            template_params={"claim_number": c.claim_number},
        )
    log_audit(
        db,
        action="admin_insurance_query_recorded",
        user_id=admin.id,
        resource=f"insurance_claim:{c.id}",
        details=f"query_ref={q.query_reference}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_claim(db, c, include_details=True)


@router.post("/admin/insurance/claims/{claim_id}/queries/{query_id}/respond")
def admin_submit_query_response(
    claim_id: int,
    query_id: int,
    body: InsurerQueryRespondRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    q = db.query(InsuranceInsurerQuery).filter(InsuranceInsurerQuery.id == query_id, InsuranceInsurerQuery.claim_id == c.id).first()
    if not q:
        raise HTTPException(status_code=404, detail="Insurer query not found")
    if c.doc_verification_status != "verified":
        raise HTTPException(status_code=409, detail="Documents must be re-verified before submitting query response to insurer.")

    prev = c.claim_status
    _assert_claim_transition(prev, "additional_info_submitted")
    q.status = "submitted_to_insurer"
    q.supporting_evidence = body.supporting_evidence.strip()
    q.response_notes = body.response_notes.strip()
    q.responded_at = _utcnow()
    c.claim_status = "additional_info_submitted"
    _record_claim_history(db, c.id, "claim", prev, "additional_info_submitted", admin.id, body.supporting_evidence.strip())
    log_audit(
        db,
        action="admin_insurance_query_response_submitted",
        user_id=admin.id,
        resource=f"insurance_claim:{c.id}",
        details=f"query_id={q.id}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_claim(db, c, include_details=True)


@router.post("/admin/insurance/claims/{claim_id}/status")
def admin_update_claim_status(
    claim_id: int,
    body: ClaimStatusUpdateRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    _assert_claim_transition(c.claim_status, body.claim_status)
    if body.claim_status not in ("rejected", "withdrawn", "closed") and c.doc_verification_status != "verified":
        raise HTTPException(status_code=409, detail="Documents must be verified before advancing claim status.")
    if body.claim_status == "rejected" and (not body.rejection_reason.strip() or not body.decision_evidence.strip()):
        raise HTTPException(status_code=422, detail="Rejection reason and supporting decision evidence are required.")
    if body.claim_status in ("approved", "partially_approved"):
        if not body.decision_evidence.strip() or not (body.insurer_reference_no.strip() or c.insurer_reference_no):
            raise HTTPException(status_code=422, detail="Insurer reference and decision evidence are required for approval.")
    if body.approved_amount_paise is not None and body.approved_amount_paise > c.patient_paid_paise:
        raise HTTPException(status_code=422, detail="Approved amount cannot exceed original paid amount.")
    if body.claim_status == "closed":
        if c.settlement_status == "pending" or c.refund_status == "pending":
            raise HTTPException(status_code=409, detail="Cannot close claim while settlement or refund obligations remain pending.")

    prev = c.claim_status
    c.claim_status = body.claim_status
    if body.approved_amount_paise is not None:
        c.approved_amount_paise = body.approved_amount_paise
        c.disallowed_amount_paise = max(0, c.requested_claim_paise - body.approved_amount_paise)
    if body.disallowed_amount_paise is not None:
        c.disallowed_amount_paise = body.disallowed_amount_paise
    if body.insurer_reference_no.strip():
        c.insurer_reference_no = body.insurer_reference_no.strip()
    if body.decision_date.strip():
        c.decision_date = body.decision_date.strip()
    if body.decision_evidence.strip():
        c.decision_evidence = body.decision_evidence.strip()
    if body.claim_status == "rejected":
        c.rejection_reason = body.rejection_reason.strip()
        c.settlement_status = "not_applicable"
        c.refund_status = "not_eligible"
    elif body.claim_status in ("approved", "partially_approved"):
        if c.settlement_status == "not_applicable":
            c.settlement_status = "pending"

    _record_claim_history(
        db,
        c.id,
        "claim",
        prev,
        body.claim_status,
        admin.id,
        body.rejection_reason.strip() or body.decision_evidence.strip(),
    )
    pat = db.query(Patient).filter(Patient.id == c.patient_id).first()
    if pat:
        st_map = {
            "under_review": "insurance.claim.under_review",
            "additional_info_submitted": "insurance.claim.additional_info_submitted",
            "approved": "insurance.claim.approved",
            "partially_approved": "insurance.claim.partially_approved",
            "rejected": "insurance.claim.rejected",
            "withdrawn": "insurance.claim.withdrawn",
            "closed": "insurance.claim.closed",
        }
        _notify_patient(
            db,
            pat,
            f"Claim {c.claim_number} status updated to {body.claim_status}.",
            event_type=st_map.get(body.claim_status, "insurance.claim.under_review"),
            event_ref=f"claim_{c.id}_status_{body.claim_status}",
            entity_type="insurance_claim",
            entity_id=c.id,
            navigation_target=f"insurance_claim_detail:{c.id}",
            template_params={"claim_number": c.claim_number},
        )
    log_audit(
        db,
        action="admin_insurance_claim_status",
        user_id=admin.id,
        resource=f"insurance_claim:{c.id}",
        details=f"from={prev}, to={body.claim_status}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_claim(db, c, include_details=True)


def _assert_financial_execution_allowed() -> None:
    if not settings.insurance_financial_execution_enabled:
        raise HTTPException(
            status_code=403,
            detail="Insurance financial execution is disabled until authorized enablement.",
        )
    env = (settings.env or "").strip().lower()
    if env == "production" and not settings.insurance_financial_step_up_required:
        raise HTTPException(
            status_code=403,
            detail="Production financial execution cannot be enabled while mandatory privileged step-up authentication is disabled.",
        )
    provider = (settings.payment_provider or "").strip().lower()
    if provider == "razorpay":
        if not settings.payment_test_mode:
            raise HTTPException(
                status_code=403,
                detail="Live Razorpay insurance refund execution is disabled across all environments.",
            )
        if not (settings.razorpay_key_id or "").strip().startswith("rzp_test_"):
            raise HTTPException(
                status_code=403,
                detail="Razorpay test-mode execution requires a valid rzp_test_ key configuration.",
            )
    elif provider == "mock":
        if env == "production":
            raise HTTPException(
                status_code=403,
                detail="Mock payment gateway is prohibited in production.",
            )
    else:
        raise HTTPException(
            status_code=403,
            detail="Unsupported or missing payment_provider configuration for financial execution.",
        )


def _compute_refund_eligibility(db: Session, c: InsuranceClaim, lock_payment: bool = False, check_gateway: bool = False) -> dict:
    """Authoritative integer-paise refund eligibility with optional payment-row FOR UPDATE lock."""
    if c.source_payment_type == "care_case":
        q = db.query(CareCasePayment).filter(CareCasePayment.id == c.source_payment_id)
        pay = q.with_for_update().first() if lock_payment else q.first()
        if not pay:
            raise HTTPException(status_code=404, detail="Care case payment not found")
        original_paid = int(pay.amount_paise or 0)
        cancel_refunded = int(pay.refund_amount_paise or 0)
        gw_payment_id = pay.gateway_payment_id or ""
    elif c.source_payment_type == "extra_care":
        q = db.query(ExtraCarePayment).filter(ExtraCarePayment.id == c.source_payment_id)
        pay = q.with_for_update().first() if lock_payment else q.first()
        if not pay:
            raise HTTPException(status_code=404, detail="Extra care payment not found")
        original_paid = int(pay.amount_paise or 0)
        cancel_refunded = int(pay.refund_amount_paise or 0)
        gw_payment_id = pay.gateway_payment_id or ""
    else:
        raise HTTPException(status_code=422, detail="Unsupported source_payment_type")

    completed_statuses = ("completed", "processed")
    reserved_statuses = ("pending_approval", "approved_for_processing", "reserved", "initiating", "processing", "reconciliation_required")

    pay_ins_completed = int(
        db.query(func.coalesce(func.sum(InsuranceRefund.refund_amount_paise), 0))
        .filter(
            InsuranceRefund.source_payment_type == c.source_payment_type,
            InsuranceRefund.source_payment_id == c.source_payment_id,
            InsuranceRefund.status.in_(completed_statuses),
        )
        .scalar()
        or 0
    )
    pay_ins_reserved = int(
        db.query(func.coalesce(func.sum(InsuranceRefund.refund_amount_paise), 0))
        .filter(
            InsuranceRefund.source_payment_type == c.source_payment_type,
            InsuranceRefund.source_payment_id == c.source_payment_id,
            InsuranceRefund.status.in_(reserved_statuses),
        )
        .scalar()
        or 0
    )
    remaining_payment_cap = max(0, original_paid - cancel_refunded - pay_ins_completed - pay_ins_reserved)

    verified_settlements = int(
        db.query(func.coalesce(func.sum(InsuranceSettlement.allocated_amount_paise), 0))
        .filter(
            InsuranceSettlement.claim_id == c.id,
            InsuranceSettlement.receiver_type == "vivoquest",
            InsuranceSettlement.verification_status == "verified",
        )
        .scalar()
        or 0
    )
    claim_ins_completed = int(
        db.query(func.coalesce(func.sum(InsuranceRefund.refund_amount_paise), 0))
        .filter(InsuranceRefund.claim_id == c.id, InsuranceRefund.status.in_(completed_statuses))
        .scalar()
        or 0
    )
    claim_ins_reserved = int(
        db.query(func.coalesce(func.sum(InsuranceRefund.refund_amount_paise), 0))
        .filter(InsuranceRefund.claim_id == c.id, InsuranceRefund.status.in_(reserved_statuses))
        .scalar()
        or 0
    )
    available_insurance_funds = max(0, verified_settlements - claim_ins_completed - claim_ins_reserved)
    remaining_approved = max(0, int(c.approved_amount_paise or 0) - claim_ins_completed - claim_ins_reserved)

    gateway_refundable_balance = remaining_payment_cap
    if check_gateway:
        gw = get_payment_gateway()
        if gw.provider_name == "razorpay" and gw_payment_id and not gw_payment_id.startswith(("manual_", "mock_")):
            details = gw.fetch_payment_details(gw_payment_id)
            if not isinstance(details, dict) or details.get("amount") is None:
                raise HTTPException(
                    status_code=409,
                    detail="Gateway refundable balance could not be verified; reconciliation required.",
                )
            gateway_refundable_balance = max(
                0,
                int(details.get("amount") or 0) - int(details.get("amount_refunded") or 0) - pay_ins_reserved,
            )
        elif gw_payment_id:
            details = gw.fetch_payment_details(gw_payment_id)
            if isinstance(details, dict) and details.get("amount") is not None:
                gateway_refundable_balance = max(
                    0,
                    int(details.get("amount") or 0) - int(details.get("amount_refunded") or 0) - pay_ins_reserved,
                )

    if c.settlement_receiver == "patient" or c.settlement_status == "paid_directly_to_patient":
        max_eligible = 0
    else:
        max_eligible = max(
            0,
            min(remaining_payment_cap, available_insurance_funds, remaining_approved, gateway_refundable_balance),
        )

    return {
        "original_captured_paise": original_paid,
        "completed_cancellation_refunds_paise": cancel_refunded,
        "completed_insurance_refunds_paise": pay_ins_completed,
        "reserved_pending_refunds_paise": pay_ins_reserved,
        "remaining_payment_cap_paise": remaining_payment_cap,
        "verified_settlements_paise": verified_settlements,
        "available_insurance_funds_paise": available_insurance_funds,
        "remaining_approved_claim_paise": remaining_approved,
        "gateway_refundable_balance_paise": gateway_refundable_balance,
        "max_eligible_refund_paise": max_eligible,
        "gateway_payment_id": gw_payment_id,
    }


def _recompute_claim_settlement_totals(db: Session, c: InsuranceClaim) -> None:
    verified_vq = int(
        db.query(func.coalesce(func.sum(InsuranceSettlement.allocated_amount_paise), 0))
        .filter(
            InsuranceSettlement.claim_id == c.id,
            InsuranceSettlement.receiver_type == "vivoquest",
            InsuranceSettlement.verification_status == "verified",
        )
        .scalar()
        or 0
    )
    direct_pt = (
        db.query(InsuranceSettlement)
        .filter(
            InsuranceSettlement.claim_id == c.id,
            InsuranceSettlement.receiver_type == "patient",
        )
        .first()
    )
    if direct_pt and verified_vq == 0:
        c.settlement_receiver = "patient"
        c.settlement_status = "paid_directly_to_patient"
        c.settlement_received_paise = int(direct_pt.received_amount_paise or 0)
        c.eligible_refund_paise = 0
        c.refund_status = "not_eligible"
        c.patient_out_of_pocket_paise = max(0, c.patient_paid_paise - c.settlement_received_paise)
        return

    c.settlement_received_paise = verified_vq
    if verified_vq > 0:
        c.settlement_receiver = "vivoquest"
        if c.approved_amount_paise > 0 and verified_vq < c.approved_amount_paise:
            c.settlement_status = "partially_settled"
        else:
            c.settlement_status = "verified_receipt"
        elig = _compute_refund_eligibility(db, c, lock_payment=False)
        c.eligible_refund_paise = elig["max_eligible_refund_paise"]
        if c.refund_status not in ("completed", "processed", "processing", "reconciliation_required"):
            c.refund_status = "eligible" if elig["max_eligible_refund_paise"] > 0 else "not_eligible"


@router.get("/admin/insurance/settlements")
def admin_list_settlements(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    rows = db.query(InsuranceSettlement).order_by(InsuranceSettlement.id.desc()).limit(200).all()
    return [
        {
            "id": s.id,
            "settlement_ref": s.settlement_ref,
            "claim_id": s.claim_id,
            "insurer_name": s.insurer_name,
            "tpa_name": s.tpa_name,
            "external_claim_ref": s.external_claim_ref,
            "currency": s.currency,
            "receiver_type": s.receiver_type,
            "payment_method": s.payment_method,
            "received_amount_paise": s.received_amount_paise,
            "allocated_amount_paise": s.allocated_amount_paise,
            "utr_or_reference": s.utr_or_reference,
            "settlement_date": s.settlement_date,
            "verification_status": s.verification_status,
            "recorded_by_user_id": s.recorded_by_user_id,
            "verified_by_user_id": s.verified_by_user_id,
            "verified_at": s.verified_at.isoformat() if s.verified_at else None,
            "received_at": s.received_at.isoformat() if s.received_at else None,
            "notes": s.notes,
        }
        for s in rows
    ]


@router.post("/admin/insurance/claims/{claim_id}/settlement")
def admin_record_settlement(
    claim_id: int,
    body: SettlementCreateRequest,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.settlement.record")),
    db: Session = Depends(get_db),
):
    _assert_financial_execution_allowed()
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    if c.claim_status not in ("approved", "partially_approved"):
        raise HTTPException(status_code=409, detail="Settlement can only be recorded for approved or partially approved claims.")

    utr = body.utr_or_reference.strip()
    dup_utr = (
        db.query(InsuranceSettlement)
        .filter(
            InsuranceSettlement.utr_or_reference == utr,
            InsuranceSettlement.claim_id == c.id,
            InsuranceSettlement.verification_status != "reversed",
        )
        .first()
    )
    if dup_utr:
        raise HTTPException(status_code=409, detail=f"Duplicate settlement reference '{utr}' already recorded for this claim.")

    alloc = body.allocated_amount_paise if body.allocated_amount_paise is not None else body.received_amount_paise
    if alloc > body.received_amount_paise:
        raise HTTPException(status_code=422, detail="Allocated amount cannot exceed actual received settlement amount.")

    # Check total allocated for same UTR across claims does not exceed received_amount_paise
    prior_utr_alloc = int(
        db.query(func.coalesce(func.sum(InsuranceSettlement.allocated_amount_paise), 0))
        .filter(
            InsuranceSettlement.utr_or_reference == utr,
            InsuranceSettlement.verification_status != "reversed",
        )
        .scalar()
        or 0
    )
    if prior_utr_alloc + alloc > body.received_amount_paise and prior_utr_alloc > 0:
        raise HTTPException(status_code=422, detail="Combined allocations for this UTR exceed received remittance amount.")

    pol = db.query(InsurancePolicy).filter(InsurancePolicy.id == c.policy_id).first()
    prev_settlement = c.settlement_status
    s_ref = f"VQ-STL-{c.id}-{secrets.token_hex(3).upper()}"

    if body.receiver_type == "patient":
        ver_status = "paid_directly_to_patient"
    else:
        total_vq_recorded = int(
            db.query(func.coalesce(func.sum(InsuranceSettlement.allocated_amount_paise), 0))
            .filter(
                InsuranceSettlement.claim_id == c.id,
                InsuranceSettlement.receiver_type == "vivoquest",
                InsuranceSettlement.verification_status != "reversed",
            )
            .scalar()
            or 0
        )
        if c.approved_amount_paise > 0 and (total_vq_recorded + alloc) > c.approved_amount_paise:
            ver_status = "reconciliation_required"
        else:
            ver_status = "verification_pending"

    settlement = InsuranceSettlement(
        settlement_ref=s_ref,
        claim_id=c.id,
        insurer_name=pol.insurer_name if pol else "",
        tpa_name=c.tpa_name,
        external_claim_ref=c.insurer_reference_no,
        currency=body.currency,
        receiver_type=body.receiver_type,
        payment_method=body.payment_method,
        received_amount_paise=body.received_amount_paise,
        allocated_amount_paise=alloc,
        utr_or_reference=utr,
        settlement_date=body.settlement_date.strip() or _utcnow().date().isoformat(),
        settlement_evidence=body.settlement_evidence.strip(),
        verification_status=ver_status,
        recorded_by_user_id=admin.id,
        notes=body.notes.strip(),
    )
    db.add(settlement)

    if body.receiver_type == "patient":
        c.settlement_receiver = "patient"
        c.settlement_status = "paid_directly_to_patient"
        c.settlement_received_paise = body.received_amount_paise
        c.eligible_refund_paise = 0
        c.refund_status = "not_eligible"
        c.patient_out_of_pocket_paise = max(0, c.patient_paid_paise - body.received_amount_paise)
    else:
        c.settlement_receiver = "vivoquest"
        c.settlement_status = ver_status

    _record_claim_history(
        db,
        c.id,
        "settlement",
        prev_settlement,
        c.settlement_status,
        admin.id,
        f"ref={s_ref}, utr={utr}, receiver={body.receiver_type}, alloc_paise={alloc}",
    )
    pat = db.query(Patient).filter(Patient.id == c.patient_id).first()
    if pat:
        stl_ev = (
            "insurance.settlement.paid_directly_to_patient"
            if body.receiver_type == "patient"
            else "insurance.settlement.recorded"
        )
        _notify_patient(
            db,
            pat,
            f"Claim {c.claim_number} settlement update: {c.settlement_status}.",
            event_type=stl_ev,
            event_ref=f"stl_{s_ref}",
            entity_type="insurance_claim",
            entity_id=c.id,
            navigation_target=f"insurance_claim_detail:{c.id}",
            template_params={"claim_number": c.claim_number},
        )
    if body.receiver_type == "vivoquest":
        _notify_admins(
            db,
            f"Settlement {s_ref} recorded for {c.claim_number}; independent verification required.",
            event_type="insurance.settlement.verification_pending",
            event_ref=f"stl_verify_{s_ref}",
            entity_type="insurance_settlement",
            entity_id=c.id,
            navigation_target="/admin/insurance/settlements",
            template_params={"claim_number": c.claim_number},
        )
    log_audit(
        db,
        action="admin_insurance_settlement_recorded",
        user_id=admin.id,
        resource=f"insurance_claim:{c.id}",
        details=f"settlement_ref={s_ref}, receiver={body.receiver_type}, alloc_paise={alloc}, status={ver_status}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_claim(db, c, include_details=True)


@router.post("/admin/insurance/settlements/{settlement_id}/verify")
def admin_verify_settlement(
    settlement_id: int,
    body: SettlementVerifyRequest,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.settlement.verify")),
    db: Session = Depends(get_db),
):
    _assert_financial_execution_allowed()
    enforce_financial_step_up(request, admin, db)
    s = db.query(InsuranceSettlement).filter(InsuranceSettlement.id == settlement_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Settlement not found")
    if s.recorded_by_user_id == admin.id and body.status == "verified":
        raise HTTPException(
            status_code=403,
            detail="Maker-checker policy: a different admin must verify this settlement receipt.",
        )
    s.verification_status = body.status
    s.verified_by_user_id = admin.id
    s.verified_at = _utcnow()
    if body.notes.strip():
        s.notes = body.notes.strip()
    db.flush()

    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == s.claim_id).first()
    if c:
        prev = c.settlement_status
        _recompute_claim_settlement_totals(db, c)
        if body.status in ("reconciliation_required", "disputed", "reversed"):
            c.settlement_status = body.status
            _recompute_claim_settlement_totals(db, c)
        _record_claim_history(db, c.id, "settlement", prev, c.settlement_status, admin.id, body.notes.strip() or f"Settlement {s.settlement_ref} {body.status}")
        pat = db.query(Patient).filter(Patient.id == c.patient_id).first()
        if pat:
            ver_ev = (
                "insurance.settlement.reconciliation_required"
                if body.status in ("reconciliation_required", "disputed", "reversed")
                else "insurance.settlement.partially_received"
                if c.settlement_status == "partially_settled"
                else "insurance.settlement.verified"
            )
            _notify_patient(
                db,
                pat,
                f"Claim {c.claim_number} settlement {body.status}.",
                event_type=ver_ev,
                event_ref=f"stl_{s.id}_{body.status}",
                entity_type="insurance_claim",
                entity_id=c.id,
                navigation_target=f"insurance_claim_detail:{c.id}",
                template_params={"claim_number": c.claim_number},
            )
    log_audit(
        db,
        action="admin_insurance_settlement_verified",
        user_id=admin.id,
        resource=f"insurance_settlement:{s.id}",
        details=f"status={body.status}, claim_id={s.claim_id}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_claim(db, c, include_details=True) if c else {"id": s.id, "verification_status": s.verification_status}


@router.get("/admin/insurance/claims/{claim_id}/refund-eligibility")
def admin_get_refund_eligibility(
    claim_id: int,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    return _compute_refund_eligibility(db, c, lock_payment=False)


@router.get("/admin/insurance/refunds")
def admin_list_refunds(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    rows = db.query(InsuranceRefund).order_by(InsuranceRefund.id.desc()).limit(200).all()
    return [
        {
            "id": r.id,
            "refund_ref": r.refund_ref,
            "claim_id": r.claim_id,
            "settlement_id": r.settlement_id,
            "patient_id": r.patient_id,
            "source_payment_type": r.source_payment_type,
            "source_payment_id": r.source_payment_id,
            "original_payment_id": r.original_payment_id,
            "idempotency_key": r.idempotency_key,
            "refund_amount_paise": r.refund_amount_paise,
            "status": r.status,
            "gateway_refund_id": r.gateway_refund_id,
            "gateway_status": r.gateway_status,
            "attempt_count": r.attempt_count,
            "failure_reason": r.failure_reason,
            "approved_by_user_id": r.approved_by_user_id,
            "processed_at": r.processed_at.isoformat() if r.processed_at else None,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.post("/admin/insurance/claims/{claim_id}/refund-intents")
def admin_create_refund_intent(
    claim_id: int,
    body: RefundIntentCreateRequest,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.refund.create")),
    db: Session = Depends(get_db),
):
    _assert_financial_execution_allowed()
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    if c.settlement_receiver == "patient" or c.settlement_status == "paid_directly_to_patient":
        raise HTTPException(status_code=409, detail="Insurance paid the patient directly; refund intent prohibited.")

    elig = _compute_refund_eligibility(db, c, lock_payment=True, check_gateway=True)
    if elig["max_eligible_refund_paise"] <= 0:
        raise HTTPException(status_code=409, detail="No verified eligible settlement funds available for refund.")

    target_paise = body.refund_amount_paise if body.refund_amount_paise is not None else elig["max_eligible_refund_paise"]
    if target_paise <= 0 or target_paise > elig["max_eligible_refund_paise"]:
        raise HTTPException(
            status_code=422,
            detail=f"Requested refund ({target_paise} paise) exceeds maximum eligible refund ({elig['max_eligible_refund_paise']} paise).",
        )

    idem_key = body.idempotency_key.strip() or f"ins_intent_{c.id}_{secrets.token_hex(6)}"
    dup = db.query(InsuranceRefund).filter(InsuranceRefund.idempotency_key == idem_key).first()
    if dup:
        return {"id": dup.id, "refund_ref": dup.refund_ref, "status": dup.status}

    r_ref = f"VQ-RFD-{c.id}-{secrets.token_hex(3).upper()}"
    row = InsuranceRefund(
        refund_ref=r_ref,
        claim_id=c.id,
        settlement_id=body.settlement_id,
        patient_id=c.patient_id,
        source_payment_type=c.source_payment_type,
        source_payment_id=c.source_payment_id,
        original_payment_id=elig["gateway_payment_id"],
        idempotency_key=idem_key,
        refund_amount_paise=target_paise,
        status="pending_approval",
        initiated_by_user_id=admin.id,
    )
    db.add(row)
    db.flush()
    log_audit(
        db,
        action="admin_insurance_refund_intent_created",
        user_id=admin.id,
        resource=f"insurance_refund:{row.id}",
        details=f"refund_ref={r_ref}, claim_id={c.id}, amount_paise={target_paise}",
        ip_address=_client_ip(request),
    )
    _notify_admins(
        db,
        f"Refund intent {r_ref} for {c.claim_number} requires independent approval.",
        event_type="insurance.refund.approval_required",
        event_ref=f"ref_{row.id}_approval_req",
        entity_type="insurance_refund",
        entity_id=row.id,
        navigation_target="/admin/insurance/refunds",
        template_params={"claim_number": c.claim_number},
    )
    db.commit()
    _safe_dispatch_outbox(db)
    db.refresh(row)
    return {"id": row.id, "refund_ref": row.refund_ref, "status": row.status, "refund_amount_paise": row.refund_amount_paise}


@router.post("/admin/insurance/refunds/{refund_id}/approve")
def admin_approve_refund_intent(
    refund_id: int,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.refund.approve")),
    db: Session = Depends(get_db),
):
    _assert_financial_execution_allowed()
    enforce_financial_step_up(request, admin, db)
    r = db.query(InsuranceRefund).filter(InsuranceRefund.id == refund_id).with_for_update().first()
    if not r:
        raise HTTPException(status_code=404, detail="Refund intent not found")
    if r.status != "pending_approval":
        raise HTTPException(status_code=409, detail=f"Refund intent in status '{r.status}' cannot be approved.")
    if r.initiated_by_user_id == admin.id:
        raise HTTPException(
            status_code=403,
            detail="Maker-checker policy: a different admin must approve this refund intent.",
        )
    r.status = "approved_for_processing"
    r.approved_by_user_id = admin.id
    r.approved_at = _utcnow()
    r.reserved_at = _utcnow()
    log_audit(
        db,
        action="admin_insurance_refund_approved",
        user_id=admin.id,
        resource=f"insurance_refund:{r.id}",
        details=f"refund_ref={r.refund_ref}",
        ip_address=_client_ip(request),
    )
    c_app = db.query(InsuranceClaim).filter(InsuranceClaim.id == r.claim_id).first()
    if c_app:
        pat_app = db.query(Patient).filter(Patient.id == c_app.patient_id).first()
        if pat_app:
            _notify_patient(
                db,
                pat_app,
                f"Insurance refund {r.refund_ref} approved for processing.",
                event_type="insurance.refund.approved",
                event_ref=f"ref_{r.id}_approved",
                entity_type="insurance_refund",
                entity_id=r.id,
                navigation_target="insurance_payments_refunds",
                template_params={"claim_number": c_app.claim_number},
            )
    db.commit()
    _safe_dispatch_outbox(db)
    return {"id": r.id, "refund_ref": r.refund_ref, "status": r.status}


def _execute_refund_intent_row(
    db: Session,
    r: InsuranceRefund,
    c: InsuranceClaim,
    admin_id: int | None,
    ip_address: str,
) -> InsuranceClaim:
    """Reserve payment cap under lock, release lock, execute gateway call, and handle timeouts safely."""
    if r.status in ("completed", "processed"):
        return c
    if r.status == "reconciliation_required":
        raise HTTPException(
            status_code=409,
            detail="Refund outcome is ambiguous and requires reconciliation before retrying.",
        )

    # Reserve under payment-row lock, then commit before network call
    r.status = "initiating"
    r.attempt_count = int(r.attempt_count or 0) + 1
    r.reserved_at = r.reserved_at or _utcnow()
    db.commit()

    gw = get_payment_gateway()
    gw_payment_id = r.original_payment_id
    try:
        if gw.provider_name == "razorpay" and gw_payment_id and not gw_payment_id.startswith(("manual_", "mock_")):
            ref_res = gw.refund(
                gw_payment_id,
                r.refund_amount_paise,
                notes={
                    "claim_number": c.claim_number,
                    "insurance_refund_ref": r.refund_ref,
                    "type": "insurance_reimbursement",
                },
            )
            gateway_refund_id = ref_res.refund_id or f"rfnd_{secrets.token_hex(6)}"
            gateway_status = ref_res.status or "processed"
        else:
            ref_res = gw.refund(
                gw_payment_id or "mock_pay",
                r.refund_amount_paise,
                notes={"claim_number": c.claim_number, "insurance_refund_ref": r.refund_ref},
            )
            gateway_refund_id = ref_res.refund_id or f"rfnd_ins_{secrets.token_hex(6)}"
            gateway_status = ref_res.status or "processed"
    except HTTPException as gw_exc:
        if gw_exc.status_code >= 500:
            # Ambiguous / timeout / lost response -> preserve reservation & require reconciliation
            r.status = "reconciliation_required"
            r.gateway_status = "unknown"
            r.failure_reason = str(gw_exc.detail)
            c.refund_status = "reconciliation_required"
            _record_claim_history(db, c.id, "refund", c.refund_status, "reconciliation_required", admin_id, str(gw_exc.detail))
            log_audit(
                db,
                action="admin_insurance_refund_reconciliation_required",
                user_id=admin_id,
                resource=f"insurance_refund:{r.id}",
                details=str(gw_exc.detail),
                ip_address=ip_address,
            )
            _notify_admins(
                db,
                f"Insurance refund {r.refund_ref} requires reconciliation after gateway timeout.",
                event_type="insurance.refund.reconciliation_required",
                event_ref=f"ref_{r.id}_recon",
                entity_type="insurance_refund",
                entity_id=r.id,
                navigation_target="/admin/insurance/refunds",
                template_params={"claim_number": c.claim_number},
            )
            pat_rec = db.query(Patient).filter(Patient.id == c.patient_id).first()
            if pat_rec:
                _notify_patient(
                    db,
                    pat_rec,
                    "Your refund requires additional verification.",
                    event_type="insurance.refund.reconciliation_required",
                    event_ref=f"ref_{r.id}_recon",
                    entity_type="insurance_refund",
                    entity_id=r.id,
                    navigation_target="insurance_payments_refunds",
                    template_params={"claim_number": c.claim_number},
                )
            db.commit()
            _safe_dispatch_outbox(db)
            raise HTTPException(status_code=502, detail="Gateway timeout/uncertain outcome; refund marked reconciliation_required.")
        r.status = "failed"
        r.gateway_status = "failed"
        r.failure_reason = str(gw_exc.detail)
        c.refund_status = "failed"
        db.commit()
        raise

    r.status = "completed"
    r.gateway_refund_id = gateway_refund_id
    r.gateway_status = gateway_status
    r.processed_at = _utcnow()

    total_claim_refunded = int(
        db.query(func.coalesce(func.sum(InsuranceRefund.refund_amount_paise), 0))
        .filter(InsuranceRefund.claim_id == c.id, InsuranceRefund.status.in_(("completed", "processed")))
        .scalar()
        or 0
    )
    prev_refund = c.refund_status
    c.refund_status = "completed"
    c.eligible_refund_paise = max(0, c.eligible_refund_paise - r.refund_amount_paise)
    c.patient_out_of_pocket_paise = max(0, c.patient_paid_paise - total_claim_refunded)
    _record_claim_history(
        db,
        c.id,
        "refund",
        prev_refund,
        "completed",
        admin_id,
        f"ref={gateway_refund_id}, amount_paise={r.refund_amount_paise}",
    )
    pat = db.query(Patient).filter(Patient.id == c.patient_id).first()
    if pat:
        _notify_patient(
            db,
            pat,
            f"Insurance refund of Rs {r.refund_amount_paise / 100:.2f} for {c.claim_number} completed ({gateway_refund_id}).",
            event_type="insurance.refund.processed",
            event_ref=f"ref_{r.id}_processed",
            entity_type="insurance_refund",
            entity_id=r.id,
            navigation_target="insurance_payments_refunds",
            template_params={"claim_number": c.claim_number},
        )
    log_audit(
        db,
        action="admin_insurance_refund_completed",
        user_id=admin_id,
        resource=f"insurance_claim:{c.id}",
        details=f"refund_ref={r.refund_ref}, refund_paise={r.refund_amount_paise}, gateway_refund_id={gateway_refund_id}",
        ip_address=ip_address,
    )
    db.commit()
    return c


@router.post("/admin/insurance/refunds/{refund_id}/execute")
def admin_execute_refund_intent(
    refund_id: int,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.refund.execute")),
    db: Session = Depends(get_db),
):
    _assert_financial_execution_allowed()
    enforce_financial_step_up(request, admin, db)
    r = db.query(InsuranceRefund).filter(InsuranceRefund.id == refund_id).with_for_update().first()
    if not r:
        raise HTTPException(status_code=404, detail="Refund intent not found")
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == r.claim_id).with_for_update().first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")
    if r.status in ("completed", "processed"):
        return _serialize_claim(db, c, include_details=True)
    if r.status not in ("approved_for_processing", "failed"):
        raise HTTPException(status_code=409, detail=f"Refund intent in status '{r.status}' cannot be executed.")

    _compute_refund_eligibility(db, c, lock_payment=True, check_gateway=True)
    updated_claim = _execute_refund_intent_row(db, r, c, admin.id, _client_ip(request))
    return _serialize_claim(db, updated_claim, include_details=True)


@router.post("/admin/insurance/refunds/{refund_id}/reconcile")
def admin_reconcile_refund(
    refund_id: int,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.refund.reconcile")),
    db: Session = Depends(get_db),
):
    _assert_financial_execution_allowed()
    enforce_financial_step_up(request, admin, db)
    r = db.query(InsuranceRefund).filter(InsuranceRefund.id == refund_id).with_for_update().first()
    if not r:
        raise HTTPException(status_code=404, detail="Refund intent not found")
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == r.claim_id).first()
    gw = get_payment_gateway()
    items = gw.fetch_payment_refunds(r.original_payment_id) if r.original_payment_id else []
    matched = None
    for it in items:
        if r.gateway_refund_id and it.get("id") == r.gateway_refund_id:
            matched = it
            break
        notes = it.get("notes") or {}
        if isinstance(notes, dict) and notes.get("insurance_refund_ref") == r.refund_ref:
            matched = it
            break

    if matched:
        st = str(matched.get("status") or "").lower()
        r.gateway_refund_id = str(matched.get("id") or r.gateway_refund_id)
        r.gateway_status = st
        if st == "processed":
            r.status = "completed"
            r.processed_at = _utcnow()
            if c:
                c.refund_status = "completed"
        elif st == "failed":
            r.status = "failed"
            if c:
                c.refund_status = "failed"
        log_audit(
            db,
            action="admin_insurance_refund_reconciled",
            user_id=admin.id,
            resource=f"insurance_refund:{r.id}",
            details=f"gateway_status={st}, gateway_refund_id={r.gateway_refund_id}",
            ip_address=_client_ip(request),
        )
        db.commit()
    return {"id": r.id, "refund_ref": r.refund_ref, "status": r.status, "gateway_refund_id": r.gateway_refund_id, "gateway_status": r.gateway_status}


@router.post("/admin/insurance/claims/{claim_id}/refund")
def admin_process_insurance_refund(
    claim_id: int,
    body: InsuranceRefundRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    _assert_financial_execution_allowed()
    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == claim_id).with_for_update().first()
    if not c:
        raise HTTPException(status_code=404, detail="Claim not found")

    if c.settlement_receiver == "patient" or c.settlement_status == "paid_directly_to_patient":
        raise HTTPException(
            status_code=409,
            detail="Insurance paid the patient directly; duplicate refund from VivoQuest is prohibited.",
        )

    idem_key = body.idempotency_key.strip() or f"ins_refund_claim_{c.id}"
    dup_key = db.query(InsuranceRefund).filter(InsuranceRefund.idempotency_key == idem_key).first()
    if dup_key:
        if dup_key.status in ("completed", "processed"):
            return _serialize_claim(db, c, include_details=True)
        if dup_key.status == "reconciliation_required":
            raise HTTPException(status_code=409, detail="Prior refund requires reconciliation before retrying.")

    elig = _compute_refund_eligibility(db, c, lock_payment=True, check_gateway=True)
    if elig["verified_settlements_paise"] <= 0:
        raise HTTPException(
            status_code=409,
            detail="Refund can only be initiated after verified insurance settlement is received by VivoQuest.",
        )

    target_paise = body.refund_amount_paise if body.refund_amount_paise is not None else elig["max_eligible_refund_paise"]
    if target_paise <= 0:
        raise HTTPException(status_code=422, detail="Eligible refund amount must be greater than zero.")
    if target_paise > elig["max_eligible_refund_paise"]:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Refund ({target_paise} paise) exceeds maximum eligible refund "
                f"({elig['max_eligible_refund_paise']} paise) after prior refunds and reservations."
            ),
        )

    r_ref = f"VQ-RFD-{c.id}-{secrets.token_hex(3).upper()}"
    refund_row = dup_key or InsuranceRefund(
        refund_ref=r_ref,
        claim_id=c.id,
        patient_id=c.patient_id,
        source_payment_type=c.source_payment_type,
        source_payment_id=c.source_payment_id,
        original_payment_id=elig["gateway_payment_id"],
        idempotency_key=idem_key,
        refund_amount_paise=target_paise,
        status="reserved",
        initiated_by_user_id=admin.id,
        approved_by_user_id=admin.id,
        approved_at=_utcnow(),
        reserved_at=_utcnow(),
    )
    if not dup_key:
        db.add(refund_row)
        db.flush()

    updated = _execute_refund_intent_row(db, refund_row, c, admin.id, _client_ip(request))
    return _serialize_claim(db, updated, include_details=True)


def handle_insurance_refund_webhook(
    db: Session,
    *,
    rzp_event: str,
    payload: dict,
    ref_entity: dict,
    ip_address: str = "",
) -> dict | None:
    """Safely process deduplicated Razorpay refund webhook events for InsuranceRefund."""
    ref_id = str(ref_entity.get("id") or "")
    pay_id = str(ref_entity.get("payment_id") or "")
    amount_paise = int(ref_entity.get("amount") or 0)
    notes = ref_entity.get("notes") if isinstance(ref_entity.get("notes"), dict) else {}
    ins_ref = str(notes.get("insurance_refund_ref") or "")

    r = None
    if ref_id:
        r = db.query(InsuranceRefund).filter(InsuranceRefund.gateway_refund_id == ref_id).with_for_update().first()
    if not r and ins_ref:
        r = db.query(InsuranceRefund).filter(InsuranceRefund.refund_ref == ins_ref).with_for_update().first()
    if not r:
        return None

    event_id = str(payload.get("event_id") or f"{rzp_event}:{ref_id}:{ref_entity.get('status') or ''}")
    if db.query(InsuranceWebhookEvent).filter(InsuranceWebhookEvent.event_id == event_id).first():
        return {"ok": True, "deduplicated": True, "insurance_refund_id": r.id}

    db.add(
        InsuranceWebhookEvent(
            event_id=event_id,
            event_type=rzp_event,
            gateway_refund_id=ref_id,
            gateway_payment_id=pay_id,
            amount_paise=amount_paise,
            status=str(ref_entity.get("status") or ""),
            payload_json=json.dumps({"event": rzp_event, "refund_id": ref_id, "payment_id": pay_id, "amount": amount_paise}),
        )
    )

    # Validate payment ID and amount consistency
    if r.original_payment_id and pay_id and r.original_payment_id != pay_id:
        r.status = "reconciliation_required"
        r.failure_reason = f"Webhook payment_id mismatch ({pay_id} != {r.original_payment_id})"
        db.commit()
        return {"ok": True, "reconciliation_required": True, "insurance_refund_id": r.id}

    if amount_paise and amount_paise != r.refund_amount_paise:
        r.status = "reconciliation_required"
        r.failure_reason = f"Webhook amount mismatch ({amount_paise} != {r.refund_amount_paise})"
        db.commit()
        return {"ok": True, "reconciliation_required": True, "insurance_refund_id": r.id}

    currency = str(ref_entity.get("currency") or "INR").upper()
    if currency != "INR":
        r.status = "reconciliation_required"
        r.failure_reason = f"Webhook currency mismatch ({currency} != INR)"
        db.commit()
        return {"ok": True, "reconciliation_required": True, "insurance_refund_id": r.id}

    # Do not overwrite confirmed terminal status with stale events
    if r.status in ("completed", "processed") and rzp_event == "refund.created":
        db.commit()
        return {"ok": True, "ignored_stale": True, "insurance_refund_id": r.id}

    c = db.query(InsuranceClaim).filter(InsuranceClaim.id == r.claim_id).first()
    if rzp_event == "refund.processed":
        r.status = "completed"
        r.gateway_refund_id = ref_id or r.gateway_refund_id
        r.gateway_status = "processed"
        r.processed_at = r.processed_at or _utcnow()
        if c:
            c.refund_status = "completed"
    elif rzp_event == "refund.failed":
        if r.status not in ("completed", "processed"):
            r.status = "failed"
            r.gateway_status = "failed"
            if c:
                c.refund_status = "failed"

    log_audit(
        db,
        action=f"insurance_webhook_{rzp_event.replace('.', '_')}",
        user_id=None,
        resource=f"insurance_refund:{r.id}",
        details=f"refund_id={ref_id}, status={r.status}",
        ip_address=ip_address,
    )
    if c and rzp_event in ("refund.processed", "refund.failed"):
        pat_wh = db.query(Patient).filter(Patient.id == c.patient_id).first()
        if pat_wh:
            wh_ev = "insurance.refund.processed" if rzp_event == "refund.processed" else "insurance.refund.failed"
            _notify_patient(
                db,
                pat_wh,
                f"Insurance refund {r.refund_ref} {r.status}.",
                event_type=wh_ev,
                event_ref=f"ref_{r.id}_{r.status}",
                entity_type="insurance_refund",
                entity_id=r.id,
                navigation_target="insurance_payments_refunds",
                template_params={"claim_number": c.claim_number},
            )
    db.commit()
    _safe_dispatch_outbox(db)
    return {"ok": True, "insurance_refund_id": r.id, "status": r.status}


@router.get("/admin/insurance/reports")
def admin_insurance_reports(
    _admin: User = Depends(require_insurance_permission("insurance.reports.read")),
    db: Session = Depends(get_db),
):
    claims = db.query(InsuranceClaim).all()
    verified_stl = int(
        db.query(func.coalesce(func.sum(InsuranceSettlement.allocated_amount_paise), 0))
        .filter(InsuranceSettlement.receiver_type == "vivoquest", InsuranceSettlement.verification_status == "verified")
        .scalar()
        or 0
    )
    unverified_stl = int(
        db.query(func.coalesce(func.sum(InsuranceSettlement.allocated_amount_paise), 0))
        .filter(InsuranceSettlement.receiver_type == "vivoquest", InsuranceSettlement.verification_status == "verification_pending")
        .scalar()
        or 0
    )
    direct_stl = int(
        db.query(func.coalesce(func.sum(InsuranceSettlement.received_amount_paise), 0))
        .filter(InsuranceSettlement.receiver_type == "patient")
        .scalar()
        or 0
    )
    completed_ref = int(
        db.query(func.coalesce(func.sum(InsuranceRefund.refund_amount_paise), 0))
        .filter(InsuranceRefund.status.in_(("completed", "processed")))
        .scalar()
        or 0
    )
    reserved_ref = int(
        db.query(func.coalesce(func.sum(InsuranceRefund.refund_amount_paise), 0))
        .filter(InsuranceRefund.status.in_(("approved_for_processing", "reserved", "initiating", "processing", "reconciliation_required")))
        .scalar()
        or 0
    )
    return {
        "total_claims": len(claims),
        "total_requested_paise": sum(int(c.requested_claim_paise or 0) for c in claims),
        "total_approved_paise": sum(int(c.approved_amount_paise or 0) for c in claims),
        "total_settlement_received_paise": verified_stl,
        "unverified_settlement_paise": unverified_stl,
        "direct_to_patient_settlement_paise": direct_stl,
        "total_refunded_paise": completed_ref,
        "reserved_refund_paise": reserved_ref,
        "paid_directly_to_patient_count": sum(1 for c in claims if c.settlement_status == "paid_directly_to_patient"),
        "financial_execution_enabled": settings.insurance_financial_execution_enabled,
    }


@router.get("/admin/insurance/audit-log")
def admin_insurance_audit_log(
    _admin: User = Depends(require_insurance_permission("insurance.audit.read")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(AuditLog)
        .filter(AuditLog.resource.like("insurance_%"))
        .order_by(AuditLog.id.desc())
        .limit(100)
        .all()
    )
    return [
        {
            "id": r.id,
            "action": r.action,
            "user_id": r.user_id,
            "resource": r.resource,
            "details": r.details,
            "ip_address": r.ip_address,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


class InsurancePermissionsUpdate(BaseModel):
    permissions: str = Field(..., max_length=500)


@router.post("/admin/insurance/permissions/{user_id}")
def admin_set_insurance_permissions(
    user_id: int,
    body: InsurancePermissionsUpdate,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.security.admin")),
    db: Session = Depends(get_db),
):
    enforce_financial_step_up(request, admin, db)
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    target.insurance_permissions = body.permissions.strip()
    log_audit(
        db,
        action="admin_insurance_permissions_updated",
        user_id=admin.id,
        resource=f"user:{target.id}",
        details=f"permissions={target.insurance_permissions}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return {"user_id": target.id, "insurance_permissions": target.insurance_permissions}


@router.post("/admin/insurance/documents/{doc_id}/rescan")
def admin_rescan_document(
    doc_id: int,
    request: Request,
    admin: User = Depends(require_insurance_permission("insurance.document.verify")),
    db: Session = Depends(get_db),
):
    doc = db.query(InsuranceDocument).filter(InsuranceDocument.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    if doc.malware_scan_status == "malware_detected":
        raise HTTPException(status_code=409, detail="Confirmed malware documents remain quarantined.")
    status = run_document_scan(db, doc)
    log_audit(
        db,
        action="admin_insurance_document_rescanned",
        user_id=admin.id,
        resource=f"insurance_document:{doc.id}",
        details=f"scan_status={status}",
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_doc(doc)


@router.get("/admin/insurance/scanner/health")
def admin_scanner_health(
    _admin: User = Depends(require_insurance_permission("insurance.security.admin")),
):
    client = ClamAVClient()
    healthy = client.ping() if settings.clamav_enabled else False
    fresh, ver = client.is_signature_fresh() if healthy else (False, {})
    return {
        "clamav_enabled": settings.clamav_enabled,
        "clamav_reachable": healthy,
        "signature_fresh": fresh,
        "clamav_healthy": bool(healthy and fresh),
        "max_signature_age_days": settings.clamav_max_signature_age_days,
        "max_scan_bytes": settings.clamav_max_scan_bytes,
        "engine": ver.get("engine"),
        "signature_version": ver.get("signature_version"),
        "signature_timestamp": ver.get("signature_timestamp"),
    }

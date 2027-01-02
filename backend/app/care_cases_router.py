"""Public prescription/discharge upload & admin/care_coordinator Care Cases inbox."""

from __future__ import annotations

import base64
from datetime import date, datetime, timedelta, timezone
import hashlib
import hmac
import io
import ipaddress
import json
import logging
import os
from pathlib import Path
import re
import secrets
import time
import uuid

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import Response
from PIL import Image, ImageOps
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.alerts_service import CLINIC_TZ
from app.auth import create_access_token, hash_password, log_audit, require_roles
from app.config import settings
from app.database import get_db
from app.discharge_plans_service import LOCATION_CATALOG
from app.email_service import (
    send_care_case_app_link_email,
    send_care_case_payment_link_email,
    send_care_case_receipt_email,
    send_password_reset_email,
    send_test_email,
)
from app.payment_gateway import get_payment_gateway, is_payment_test_mode
from app.pdf_util import generate_care_case_receipt_pdf_bytes
from app.whatsapp_templates import (
    app_link_message,
    build_public_web_url,
    build_wa_me_url,
    extract_first_name,
    is_local_public_web_url,
    is_manual_whatsapp,
    payment_confirmation_message,
    payment_link_message,
    reminder_message,
)
from app.models import (
    CareCase,
    CareCaseDocument,
    CareCaseDraftVisit,
    CareCasePayment,
    CareCasePlanVersion,
    CarePlan,
    FamilyConsent,
    Notification,
    NurseProfile,
    PasswordResetOTP,
    Patient,
    PatientFile,
    RateLimitEvent,
    RefundPolicyTier,
    Role,
    User,
    Visit,
    VisitRateCard,
)
from app.push_service import send_push_to_user
from app.sms_provider import get_sms_provider
from app.schedule_util import (
    IST,
    acquire_nurse_lock,
    compute_visit_window_utc,
    find_nurse_conflict,
    find_nurse_unavailability_conflict,
    parse_visit_start_ist,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["care-cases"])

ALLOWED_CITIES = ("Mumbai", "Thane", "Navi Mumbai")
ALLOWED_FOR_WHOM = ("self", "family")
CONSENT_TEXT_VERSION = "v1-2026-12"
MAX_FILES = 5
MAX_FILE_BYTES = 10 * 1024 * 1024  # 10 MB

CARE_CASE_STATUSES = (
    "inquiry",
    "plan_ready",
    "link_sent",
    "link_expired",
    "paid",
    "released",
    "active",
    "completed",
    "cancelled",
    "refunded",
)

TAB_STATUS_MAP: dict[str, tuple[str, ...]] = {
    "new": ("inquiry",),
    "plan_ready": ("plan_ready",),
    "awaiting_payment": ("link_sent", "link_expired"),
    "paid_confirm": ("paid",),
    "active": ("released", "active"),
    "completed": ("completed",),
}


def _docs_base_dir() -> Path:
    custom = (os.environ.get("CARE_CASE_DOCS_DIR") or "").strip()
    return Path(custom) if custom else Path("data/care_case_docs")


def _real_ip(request: Request) -> str:
    xff = (request.headers.get("x-forwarded-for") or "").strip()
    if xff:
        first_ip = xff.split(",")[0].strip()
        try:
            ipaddress.ip_address(first_ip)
            return first_ip
        except ValueError:
            pass
    return request.client.host if request.client else "unknown"


def _check_rate_limit(db: Session, bucket_key: str, limit: int, window: timedelta, now: datetime) -> bool:
    cutoff = now - window
    recent = (
        db.query(RateLimitEvent)
        .filter(RateLimitEvent.bucket_key == bucket_key, RateLimitEvent.created_at >= cutoff)
        .count()
    )
    if recent >= limit:
        return False
    db.add(RateLimitEvent(bucket_key=bucket_key, created_at=now))
    db.commit()
    return True


def _normalize_indian_phone(raw: str) -> str:
    digits = re.sub(r"\D", "", raw or "")
    if digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    elif digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if not re.fullmatch(r"[6-9]\d{9}", digits):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Please enter a valid 10-digit Indian mobile number.",
        )
    return digits


def _validate_email(raw: str) -> str:
    cleaned = (raw or "").strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", cleaned) or len(cleaned) > 255:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Please enter a valid email address.",
        )
    return cleaned


def _detect_magic_mime(raw: bytes) -> str | None:
    if raw.startswith(b"%PDF-"):
        return "application/pdf"
    if raw.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    return None


def _strip_image_metadata(raw: bytes, mime_type: str) -> bytes:
    """Re-encode JPEG/PNG to strip EXIF, GPS location, and auxiliary metadata."""
    try:
        with Image.open(io.BytesIO(raw)) as img:
            img.verify()
        with Image.open(io.BytesIO(raw)) as img:
            transposed = ImageOps.exif_transpose(img)
            out = io.BytesIO()
            if mime_type == "image/jpeg":
                rgb = transposed.convert("RGB")
                rgb.save(out, format="JPEG", quality=92, optimize=True)
            else:
                rgba = transposed.convert("RGBA") if transposed.mode in ("P", "RGBA", "LA") else transposed.convert("RGB")
                rgba.save(out, format="PNG", optimize=True)
            return out.getvalue()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="One of the uploaded images is corrupted or unreadable.",
        ) from exc


def _scan_bytes_for_malware(_raw: bytes) -> tuple[bool, str]:
    """Malware scanner hook. No ClamAV daemon is configured in this environment."""
    return True, "scanner_not_configured"


def _doc_signing_secret() -> bytes:
    raw = (settings.id_doc_signing_key or settings.jwt_secret or "").strip()
    return raw.encode("utf-8")


def create_care_case_doc_token(case_id: int, doc_id: int, user_id: int, ttl_seconds: int = 300) -> str:
    exp = int(time.time()) + ttl_seconds
    payload = f"cc:{case_id}:{doc_id}:{user_id}:{exp}"
    sig = hmac.new(_doc_signing_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    raw = f"{payload}:{sig}".encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii")


def verify_care_case_doc_token(token: str, case_id: int, doc_id: int) -> int | None:
    try:
        raw_bytes = base64.urlsafe_b64decode(token.encode("ascii"))
        if base64.urlsafe_b64encode(raw_bytes).decode("ascii") != token:
            return None
        decoded = raw_bytes.decode("utf-8")
        prefix, c_s, d_s, u_s, exp_s, sig = decoded.split(":", 5)
        if prefix != "cc" or int(c_s) != case_id or int(d_s) != doc_id or int(exp_s) < int(time.time()):
            return None
        payload = f"cc:{c_s}:{d_s}:{u_s}:{exp_s}"
        expected = hmac.new(_doc_signing_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        return int(u_s)
    except Exception:
        return None


def _to_ist_iso(dt: datetime | None) -> str | None:
    if not dt:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(CLINIC_TZ).isoformat()


def _serialize_case_summary(c: CareCase) -> dict:
    return {
        "id": c.id,
        "case_number": c.case_number,
        "full_name": c.full_name,
        "phone": c.phone,
        "email": c.email,
        "city": c.city,
        "pincode": c.pincode,
        "for_whom": c.for_whom,
        "status": c.status,
        "document_count": len(c.documents),
        "visit_count": len(c.draft_visits),
        "final_total_paise": c.final_total_paise,
        "created_at": _to_ist_iso(c.created_at),
        "updated_at": _to_ist_iso(c.updated_at),
    }


def _serialize_case_detail(c: CareCase, actor_user_id: int, db: Session | None = None) -> dict:
    docs = []
    for d in c.documents:
        tok = create_care_case_doc_token(c.id, d.id, actor_user_id, ttl_seconds=300)
        docs.append(
            {
                "id": d.id,
                "original_filename": d.original_filename,
                "mime_type": d.mime_type,
                "size_bytes": d.size_bytes,
                "uploaded_at": _to_ist_iso(d.uploaded_at),
                "open_url": f"/admin/care-cases/{c.id}/documents/{d.id}?t={tok}",
                "download_url": f"/admin/care-cases/{c.id}/documents/{d.id}?t={tok}&download=1",
            }
        )

    nurse_names: dict[int, str] = {}
    nurse_ids = {dv.nurse_id for dv in c.draft_visits if dv.nurse_id}
    if db is not None and nurse_ids:
        for u in db.query(User).filter(User.id.in_(nurse_ids)).all():
            nurse_names[u.id] = u.full_name

    draft_visits = [
        {
            "id": dv.id,
            "visit_number": dv.visit_number,
            "visits_in_plan": dv.visit_total,
            "visit_date": dv.visit_date,
            "visit_time": dv.visit_time,
            "nurse_id": dv.nurse_id,
            "nurse_name": nurse_names.get(dv.nurse_id, "") if dv.nurse_id else "",
            "service_city": dv.service_city,
            "service_area": dv.service_area,
            "status": dv.status,
        }
        for dv in c.draft_visits
    ]

    plan_versions = [
        {
            "id": pv.id,
            "version_number": pv.version_number,
            "doctor_hospital": pv.doctor_hospital,
            "first_36_hours": pv.first_36_hours,
            "daily_routine": pv.daily_routine,
            "nutrition": pv.nutrition,
            "edited_by_id": pv.edited_by_id,
            "created_at": _to_ist_iso(pv.created_at),
        }
        for pv in c.plan_versions
    ]

    payment_info = None
    if db is not None:
        latest_pay = (
            db.query(CareCasePayment)
            .filter(CareCasePayment.care_case_id == c.id)
            .order_by(CareCasePayment.id.desc())
            .first()
        )
        if latest_pay:
            now_utc = datetime.now(timezone.utc)
            exp_utc = latest_pay.expires_at
            if exp_utc.tzinfo is None:
                exp_utc = exp_utc.replace(tzinfo=timezone.utc)
            if latest_pay.status == "active" and exp_utc <= now_utc:
                latest_pay.status = "expired"
                if c.status == "link_sent":
                    c.status = "link_expired"
                db.commit()
            secs_left = max(0, (exp_utc - now_utc).total_seconds())
            days_left = int((secs_left + 86399) // 86400) if latest_pay.status == "active" and secs_left > 0 else 0
            pay_url = build_public_web_url(f"/pay/{latest_pay.link_token}")
            rupees_str = f"{latest_pay.amount_paise / 100:,.2f}".rstrip("0").rstrip(".")
            payer_first = extract_first_name(c.full_name)
            patient_first = extract_first_name(getattr(c, "patient_name", None) or c.full_name)
            payer_phone = c.phone
            wa_text = payment_link_message(
                first_name=payer_first,
                patient_first_name=patient_first,
                visit_count=len(c.draft_visits),
                amount_rupees=rupees_str,
                payment_url=pay_url,
            )
            conf_wa_text = (
                payment_confirmation_message(
                    first_name=payer_first,
                    case_number=c.case_number,
                    amount_rupees=rupees_str,
                    receipt_number=latest_pay.receipt_number or "",
                    receipt_url=f"/public/pay/{latest_pay.link_token}/receipt.pdf",
                )
                if latest_pay.status == "paid"
                else ""
            )
            payment_info = {
                "id": latest_pay.id,
                "link_token": latest_pay.link_token,
                "payment_url": pay_url,
                "amount_paise": latest_pay.amount_paise,
                "status": latest_pay.status,
                "expires_at": _to_ist_iso(latest_pay.expires_at),
                "days_left": days_left,
                "paid_at": _to_ist_iso(latest_pay.paid_at),
                "receipt_number": latest_pay.receipt_number,
                "receipt_pdf_url": f"/public/pay/{latest_pay.link_token}/receipt.pdf" if latest_pay.status == "paid" else None,
                "failure_reason": latest_pay.failure_reason,
                "refund_amount_paise": latest_pay.refund_amount_paise,
                "refund_reason": latest_pay.refund_reason,
                "refunded_at": _to_ist_iso(latest_pay.refunded_at),
                "whatsapp_text": wa_text,
                "whatsapp_url": build_wa_me_url(payer_phone, wa_text),
                "payment_confirmation_whatsapp_text": conf_wa_text,
                "payment_confirmation_whatsapp_url": build_wa_me_url(payer_phone, conf_wa_text) if conf_wa_text else "",
                "whatsapp_mode": "manual" if is_manual_whatsapp() else "auto",
                "is_local_public_url": is_local_public_web_url(),
                "provider": getattr(latest_pay, "provider", "mock"),
                "gateway_status": "created" if latest_pay.status == "active" else latest_pay.status,
                "gateway_short_url": getattr(latest_pay, "gateway_short_url", "") or "",
                "gateway_order_id": getattr(latest_pay, "gateway_order_id", "") or "",
                "gateway_payment_id": getattr(latest_pay, "gateway_payment_id", "") or "",
                "is_test_mode": is_payment_test_mode(),
                "smtp_configured": bool((settings.smtp_host or "").strip()),
            }

    checklist = {
        "paid": bool(payment_info and payment_info["status"] == "paid") or c.status in ("paid", "released", "active", "completed"),
        "account_ready": c.patient_id is not None,
        "app_link_sent": c.app_link_sent_at is not None,
        "patient_signed_in": c.patient_signed_in_at is not None,
        "nurse_accepted": False,
    }
    if db is not None and c.care_plan_id:
        checklist["nurse_accepted"] = (
            db.query(Visit)
            .filter(Visit.plan_id == c.care_plan_id, Visit.nurse_accepted.is_(True))
            .count()
            > 0
        )

    app_url = build_public_web_url(settings.app_download_url or "/get-app")
    patient_first = extract_first_name(getattr(c, "patient_name", None) or c.full_name)
    wa_phone = getattr(c, "patient_phone", None) or c.phone
    app_wa_text = app_link_message(first_name=patient_first, app_url=app_url)
    rem_wa_text = reminder_message(first_name=patient_first, case_number=c.case_number)

    return {
        "id": c.id,
        "case_number": c.case_number,
        "full_name": c.full_name,
        "phone": c.phone,
        "email": c.email,
        "address": c.address,
        "city": c.city,
        "service_area": c.service_area,
        "service_type": getattr(c, "service_type", "nursing"),
        "pincode": c.pincode,
        "for_whom": c.for_whom,
        "patient_name": getattr(c, "patient_name", ""),
        "patient_phone": getattr(c, "patient_phone", ""),
        "patient_email": getattr(c, "patient_email", ""),
        "consent_agreed": c.consent_agreed,
        "consent_text_version": c.consent_text_version,
        "consent_at": _to_ist_iso(c.consent_at),
        "source_page": c.source_page,
        "status": c.status,
        "notes": c.notes,
        "doctor_hospital": c.doctor_hospital,
        "first_36_hours": c.first_36_hours,
        "daily_routine": c.daily_routine,
        "nutrition": c.nutrition,
        "plan_version": c.plan_version,
        "plan_versions": plan_versions,
        "draft_visits": draft_visits,
        "rate_per_visit_paise": c.rate_per_visit_paise,
        "calculated_total_paise": c.calculated_total_paise,
        "final_total_paise": c.final_total_paise,
        "price_override_reason": c.price_override_reason,
        "rate_missing": bool(c.rate_per_visit_paise <= 0 and not c.price_override_reason),
        "rate_frozen_at": _to_ist_iso(getattr(c, "rate_frozen_at", None)),
        "payment": payment_info,
        "patient_id": c.patient_id,
        "care_plan_id": c.care_plan_id,
        "checklist": checklist,
        "app_download_url": app_url,
        "app_link_whatsapp_text": app_wa_text,
        "app_link_whatsapp_url": build_wa_me_url(wa_phone, app_wa_text),
        "reminder_whatsapp_text": rem_wa_text,
        "reminder_whatsapp_url": build_wa_me_url(wa_phone, rem_wa_text),
        "is_local_public_url": is_local_public_web_url(),
        "whatsapp_mode": "manual" if is_manual_whatsapp() else "auto",
        "retention_days": c.retention_days,
        "documents": docs,
        "created_at": _to_ist_iso(c.created_at),
        "updated_at": _to_ist_iso(c.updated_at),
    }


@router.post("/public/care-cases", status_code=status.HTTP_201_CREATED)
async def create_public_care_case(
    request: Request,
    full_name: str = Form(...),
    phone: str = Form(...),
    email: str = Form(...),
    address: str = Form(...),
    city: str = Form(...),
    pincode: str = Form(""),
    for_whom: str = Form("self"),
    patient_name: str = Form(""),
    consent_agreed: bool = Form(...),
    source_page: str = Form("/upload-prescription"),
    website_hp: str = Form(""),
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
):
    """Public prescription / discharge summary intake endpoint."""
    if (settings.env or "development").strip().lower() == "production" and _legal_placeholders_present():
        raise HTTPException(
            status_code=503,
            detail="Service intake is temporarily unavailable until legal notices are finalized.",
        )

    # Honeypot check (bots fill hidden fields)
    if (website_hp or "").strip():
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid submission.")

    now = datetime.now(timezone.utc)
    ip = _real_ip(request)

    if not _check_rate_limit(db, f"care_case_ip:{ip}", limit=10, window=timedelta(minutes=15), now=now):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many uploads from your connection. Please wait a few minutes and try again.",
        )

    name_clean = (full_name or "").strip()
    if len(name_clean) < 2 or len(name_clean) > 160:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Please enter full name.")

    phone_clean = _normalize_indian_phone(phone)
    phone_hash = hashlib.sha256(phone_clean.encode("utf-8")).hexdigest()[:24]
    if not _check_rate_limit(db, f"care_case_phone:{phone_hash}", limit=5, window=timedelta(minutes=60), now=now):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many uploads for this mobile number. Please wait before trying again.",
        )

    email_clean = _validate_email(email)
    address_clean = (address or "").strip()
    if len(address_clean) < 5 or len(address_clean) > 500:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Please enter a complete address.")

    city_clean = next((c for c in ALLOWED_CITIES if c.lower() == (city or "").strip().lower()), None)
    if not city_clean:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Service is currently available only in Mumbai, Thane, or Navi Mumbai.",
        )

    pincode_clean = re.sub(r"\D", "", pincode or "")
    if pincode_clean and len(pincode_clean) != 6:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Pincode must be 6 digits.")

    for_whom_clean = (for_whom or "self").strip().lower()
    if for_whom_clean not in ALLOWED_FOR_WHOM:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid 'sending for' selection.")

    if not consent_agreed:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Please agree to the privacy and contact consent before submitting.",
        )

    if not files or len(files) > MAX_FILES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Please upload between 1 and {MAX_FILES} files.",
        )

    prepared_files: list[tuple[str, str, bytes, str]] = []
    for up in files:
        raw = await up.read()
        if not raw:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Empty file uploaded.")
        if len(raw) > MAX_FILE_BYTES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Each file must be 10 MB or smaller.",
            )
        mime = _detect_magic_mime(raw)
        if mime not in ("application/pdf", "image/jpeg", "image/png"):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Only PDF, JPG, and PNG files are allowed.",
            )
        clean_ok, _scan_note = _scan_bytes_for_malware(raw)
        if not clean_ok:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="File failed security check.")
        if mime in ("image/jpeg", "image/png"):
            raw = _strip_image_metadata(raw, mime)
        safe_name = os.path.basename((up.filename or "document").strip())[:200] or "document"
        ext = ".pdf" if mime == "application/pdf" else (".jpg" if mime == "image/jpeg" else ".png")
        prepared_files.append((safe_name, mime, raw, ext))

    public_token = secrets.token_urlsafe(24)
    temp_number = f"VQ-CC-TMP-{secrets.token_hex(4).upper()}"

    case = CareCase(
        case_number=temp_number,
        public_token=public_token,
        full_name=name_clean,
        phone=phone_clean,
        email=email_clean,
        address=address_clean,
        city=city_clean,
        pincode=pincode_clean,
        for_whom=for_whom_clean,
        patient_name=(patient_name or "").strip()[:160],
        consent_agreed=True,
        consent_text_version=CONSENT_TEXT_VERSION,
        consent_at=now,
        source_page=(source_page or "/upload-prescription")[:120],
        status="inquiry",
        ip_address=ip[:64],
    )
    db.add(case)
    db.flush()

    case.case_number = f"VQ-CC-{case.id:04d}"

    base_dir = _docs_base_dir()
    case_dir = base_dir / public_token
    case_dir.mkdir(parents=True, exist_ok=True)

    for orig_name, mime, raw_bytes, ext in prepared_files:
        stored_name = f"{uuid.uuid4().hex}{ext}"
        rel_path = f"{public_token}/{stored_name}"
        abs_path = case_dir / stored_name
        abs_path.write_bytes(raw_bytes)
        digest = hashlib.sha256(raw_bytes).hexdigest()
        db.add(
            CareCaseDocument(
                care_case_id=case.id,
                original_filename=orig_name,
                storage_path=rel_path,
                mime_type=mime,
                size_bytes=len(raw_bytes),
                sha256=digest,
            )
        )

    # Bell notification for every active admin (no phone numbers or medical details)
    admin_users = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(Role.name == "admin", User.is_active.is_(True))
        .all()
    )
    notif_text = f"New care case {case.case_number} ({case.city}, {len(prepared_files)} doc{'s' if len(prepared_files) != 1 else ''})."
    for adm in admin_users:
        db.add(Notification(user_id=adm.id, text=notif_text))

    db.commit()
    db.refresh(case)

    log_audit(
        db,
        action="care_case_created",
        user_id=None,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}, city={case.city}, docs={len(prepared_files)}",
        ip_address=ip,
    )

    return {
        "ok": True,
        "case_number": case.case_number,
        "case_token": case.public_token,
        "callback_sla": "We will call you within 2 hours (8 am to 8 pm).",
    }


@router.get("/admin/care-cases")
def admin_list_care_cases(
    tab: str = Query("all"),
    search: str = Query(""),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    """List Care Cases with SQL-aggregated tab counts, search, and pagination (scales to 2,000+ cases)."""
    _ = actor
    status_rows = (
        db.query(CareCase.status, func.count(CareCase.id))
        .group_by(CareCase.status)
        .all()
    )
    by_status = {st: int(cnt) for st, cnt in status_rows}
    counts: dict[str, int] = {k: 0 for k in TAB_STATUS_MAP}
    counts["all"] = sum(by_status.values())
    for t_key, statuses in TAB_STATUS_MAP.items():
        counts[t_key] = sum(by_status.get(s, 0) for s in statuses)

    query = db.query(CareCase)
    if tab in TAB_STATUS_MAP:
        query = query.filter(CareCase.status.in_(TAB_STATUS_MAP[tab]))

    q = (search or "").strip()
    if q:
        like = f"%{q}%"
        query = query.filter(
            or_(
                CareCase.case_number.ilike(like),
                CareCase.full_name.ilike(like),
                CareCase.city.ilike(like),
                CareCase.email.ilike(like),
                CareCase.phone.ilike(like),
            )
        )

    total_matching = query.count()
    rows = query.order_by(CareCase.created_at.desc()).offset(offset).limit(limit).all()
    case_ids = [r.id for r in rows]

    doc_counts = (
        dict(
            db.query(CareCaseDocument.care_case_id, func.count(CareCaseDocument.id))
            .filter(CareCaseDocument.care_case_id.in_(case_ids))
            .group_by(CareCaseDocument.care_case_id)
            .all()
        )
        if case_ids
        else {}
    )
    visit_counts = (
        dict(
            db.query(CareCaseDraftVisit.care_case_id, func.count(CareCaseDraftVisit.id))
            .filter(CareCaseDraftVisit.care_case_id.in_(case_ids))
            .group_by(CareCaseDraftVisit.care_case_id)
            .all()
        )
        if case_ids
        else {}
    )

    items = [
        {
            "id": c.id,
            "case_number": c.case_number,
            "full_name": c.full_name,
            "phone": c.phone,
            "email": c.email,
            "city": c.city,
            "pincode": c.pincode,
            "for_whom": c.for_whom,
            "status": c.status,
            "document_count": int(doc_counts.get(c.id, 0)),
            "visit_count": int(visit_counts.get(c.id, 0)),
            "final_total_paise": c.final_total_paise,
            "created_at": _to_ist_iso(c.created_at),
            "updated_at": _to_ist_iso(c.updated_at),
        }
        for c in rows
    ]

    return {
        "counts": counts,
        "total": total_matching,
        "limit": limit,
        "offset": offset,
        "payment_test_mode": is_payment_test_mode(),
        "items": items,
    }


def _extract_pdf_text_lightweight(raw: bytes) -> str:
    """Best-effort pure-Python PDF text extractor for uncompressed/FlateDecode streams."""
    import zlib

    chunks: list[str] = []
    # Check raw text strings first
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", raw, flags=re.DOTALL):
        stream_bytes = m.group(1)
        text_bytes = stream_bytes
        try:
            text_bytes = zlib.decompress(stream_bytes)
        except Exception:
            pass
        # Extract PDF literal strings (...) inside Tj / TJ operators
        for sm in re.finditer(rb"\(([^()\\]*(?:\\.[^()\\]*)*)\)", text_bytes):
            s = sm.group(1).replace(rb"\(", b"(").replace(rb"\)", b")").replace(rb"\\", b"\\")
            decoded = s.decode("latin-1", errors="ignore").strip()
            if decoded:
                chunks.append(decoded)
    return " ".join(chunks).strip()


def _parse_discharge_text_sections(text: str) -> dict[str, str]:
    """Extract structured care fields from plain discharge summary text."""
    clean = re.sub(r"\s+", " ", text or "").strip()
    if len(clean) < 20:
        return {}

    def _grab(patterns: list[str]) -> str:
        for pat in patterns:
            m = re.search(pat, clean, flags=re.IGNORECASE)
            if m and m.group(1).strip():
                return m.group(1).strip(" :-;,.")
        return ""

    doc = _grab([
        r"(?:doctor|consultant|dr\.?)\s*[:\-]?\s*([A-Za-z.\s]{3,60}?)(?=\s+(?:hospital|patient|diagnosis|date|age|medications|medicines|diet|nutrition|exercise|workout|visits)\b|$)",
    ])
    hosp = _grab([
        r"(?:hospital|clinic|centre|center)\s*[:\-]?\s*([A-Za-z0-9,.\s]{3,70}?)(?=\s+(?:patient|doctor|diagnosis|date|medications|medicines|diet|nutrition|first\s*36)\b|$)",
    ])
    doctor_hospital = " — ".join(p for p in [f"Dr. {doc}" if doc and not doc.lower().startswith("dr") else doc, hosp] if p)

    medicines = _grab([
        r"(?:medications?|medicines?|rx|prescribed)\s*[:\-]\s*(.+?)(?=\s+(?:diet|nutrition|exercise|workout|physiotherapy|follow[\s\-]?up|visits|instructions|advice)\b|$)",
    ])
    nutrition = _grab([
        r"(?:diet|nutrition|food)\s*(?:advice|plan)?\s*[:\-]\s*(.+?)(?=\s+(?:exercise|workout|physiotherapy|follow[\s\-]?up|visits|medications?|medicines?)\b|$)",
    ])
    workout = _grab([
        r"(?:exercise|workout|physiotherapy|mobility|rehab)\s*(?:plan|advice)?\s*[:\-]\s*(.+?)(?=\s+(?:follow[\s\-]?up|visits|diet|nutrition|medications?|medicines?)\b|$)",
    ])
    first_36 = _grab([
        r"(?:first\s*36\s*hours|immediate\s*care|post[\s\-]?discharge\s*instructions?|care\s*instructions?)\s*[:\-]\s*(.+?)(?=\s+(?:medications?|medicines?|diet|nutrition|exercise|workout|follow[\s\-]?up)\b|$)",
    ])

    if not any([doctor_hospital, medicines, nutrition, workout, first_36]):
        return {}

    return {
        "doctor_hospital": doctor_hospital,
        "first_36_hours": first_36,
        "daily_medicines": medicines,
        "daily_workout": workout,
        "nutrition": nutrition,
    }


@router.get("/admin/care-cases/nurses")
def admin_list_care_case_nurses(
    city: str = Query("", max_length=64),
    area: str = Query("", max_length=64),
    visit_date: str = Query("", max_length=20),
    visit_time: str = Query("10:00 AM", max_length=24),
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    """List active nurses with city, service zones, and optional date/location availability."""
    _ = actor
    rows = (
        db.query(User, NurseProfile)
        .join(Role, User.role_id == Role.id)
        .outerjoin(NurseProfile, NurseProfile.nurse_id == User.id)
        .filter(Role.name == "nurse", User.is_active.is_(True))
        .order_by(User.full_name.asc())
        .all()
    )

    check_window: tuple[datetime, datetime, datetime] | None = None
    if visit_date.strip():
        try:
            check_window = compute_visit_window_utc(visit_date.strip(), visit_time.strip() or "10:00 AM")
        except ValueError:
            check_window = None

    items = []
    for u, prof in rows:
        if prof and not prof.is_active:
            continue
        n_city = (prof.city if prof and prof.city else "Mumbai").strip()
        n_zones = list(prof.service_zones or []) if prof else []
        zones_lower = {z.strip().lower() for z in n_zones if z}

        matches_city = (not city.strip()) or (n_city.lower() == city.strip().lower())
        matches_area = (not area.strip()) or (not zones_lower) or (area.strip().lower() in zones_lower)
        matches_location = matches_city and matches_area

        is_free = True
        busy_reason = ""
        if check_window is not None:
            start_utc, _, end_buf_utc = check_window
            c_visit, c_req = find_nurse_conflict(db, u.id, start_utc, end_buf_utc)
            unavail = find_nurse_unavailability_conflict(db, u.id, start_utc, end_buf_utc)
            if unavail:
                is_free = False
                busy_reason = "On leave"
            elif c_visit or c_req:
                is_free = False
                busy_reason = f"Busy on {visit_date.strip()}"

        if not matches_location:
            loc_label = f"Other area ({n_city})"
        elif not is_free:
            loc_label = busy_reason
        else:
            zone_hint = area.strip() if (area.strip() and matches_area) else n_city
            loc_label = f"Free · {zone_hint}" if check_window is not None else zone_hint

        items.append(
            {
                "id": u.id,
                "full_name": u.full_name,
                "city": n_city,
                "service_zones": n_zones,
                "staff_type": prof.staff_type if prof else "nursing",
                "matches_location": matches_location,
                "is_free": is_free,
                "availability_label": loc_label,
            }
        )

    items.sort(key=lambda x: (not x["matches_location"], not x["is_free"], x["full_name"].lower()))
    return {"items": items, "areas_by_city": LOCATION_CATALOG.get("Maharashtra", {})}


@router.post("/admin/care-cases/{case_id}/extract")
def admin_extract_care_case_document(
    case_id: int,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    """Read uploaded discharge summary and return structured fields for Admin to review & save."""
    _ = actor
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if not case.documents:
        raise HTTPException(status_code=404, detail="No documents uploaded for this case")

    parsed: dict[str, str] = {}
    source = "template_fallback"
    base_dir = _docs_base_dir()

    for doc in case.documents:
        fpath = base_dir / doc.storage_path
        if not fpath.is_file():
            continue
        raw = fpath.read_bytes()
        if doc.mime_type == "application/pdf":
            txt = _extract_pdf_text_lightweight(raw)
            if txt:
                parsed = _parse_discharge_text_sections(txt)
                if parsed:
                    source = "pdf_text"
                    break

    if not parsed:
        from app.extractor import extract_plan

        first_doc = case.documents[0]
        fpath = base_dir / first_doc.storage_path
        raw = fpath.read_bytes() if fpath.is_file() else b""
        plan_data = extract_plan(raw, first_doc.original_filename, first_doc.mime_type)
        meds = [
            f"- {m.get('name', '')} ({m.get('dose', '')}, {m.get('timing', '')}, {m.get('duration', '')})"
            for m in (plan_data.get("medicines") or [])
        ]
        nut = [f"- {line}" for line in (plan_data.get("nutrition_advice") or [])]
        fu = plan_data.get("follow_up") or {}
        parsed = {
            "doctor_hospital": f"{fu.get('doctor', 'Attending Doctor')}".strip(),
            "first_36_hours": fu.get("notes") or "Monitor vitals twice daily and ensure medication adherence.",
            "daily_medicines": "\n".join(meds),
            "daily_workout": "- Gentle assisted walking 10 mins twice daily\n- Deep breathing exercises",
            "nutrition": "\n".join(nut),
        }

    return {
        "source": source,
        "doctor_hospital": parsed.get("doctor_hospital", ""),
        "first_36_hours": parsed.get("first_36_hours", ""),
        "daily_medicines": parsed.get("daily_medicines", ""),
        "daily_workout": parsed.get("daily_workout", ""),
        "nutrition": parsed.get("nutrition", ""),
        "suggested_visit_count": 5,
    }


@router.get("/admin/care-cases/{case_id}")
def admin_get_care_case(
    case_id: int,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    return _serialize_case_detail(case, actor.id, db=db)


class CareCaseNotesUpdate(BaseModel):
    notes: str = Field("", max_length=4000)


@router.patch("/admin/care-cases/{case_id}/notes")
def admin_update_care_case_notes(
    case_id: int,
    body: CareCaseNotesUpdate,
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    case.notes = (body.notes or "").strip()
    case.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(case)
    log_audit(
        db,
        action="care_case_notes_updated",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


def _require_editable_case(case: CareCase | None) -> CareCase:
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status == "link_sent":
        raise HTTPException(
            status_code=409,
            detail="Payment link has been sent. Use 'Cancel link and edit' before making changes.",
        )
    if case.status not in ("inquiry", "plan_ready"):
        raise HTTPException(
            status_code=409,
            detail=f"Care case in status '{case.status}' cannot be edited.",
        )
    return case


def _get_visit_rate_paise_for_case(
    db: Session,
    *,
    city: str,
    service_type: str = "nursing",
    visit_time: str = "10:00 AM",
    as_of: datetime | None = None,
) -> int:
    """Use ONLY VisitRateCard (by city and service_type) active on the plan creation date."""
    _ = visit_time
    ref_time = as_of or datetime.now(timezone.utc)
    if ref_time.tzinfo is None:
        ref_time = ref_time.replace(tzinfo=timezone.utc)

    vrc = (
        db.query(VisitRateCard)
        .filter(
            VisitRateCard.city == city,
            VisitRateCard.service_type == service_type,
            VisitRateCard.is_active.is_(True),
            VisitRateCard.effective_from <= ref_time,
        )
        .order_by(VisitRateCard.effective_from.desc(), VisitRateCard.id.desc())
        .first()
    )
    return int(vrc.per_visit_rate_paise) if vrc else 0


def _validate_area_for_city(city: str, area: str) -> str:
    area_clean = (area or "").strip()
    if not area_clean:
        return ""
    city_areas = LOCATION_CATALOG.get("Maharashtra", {}).get(city, [])
    matched = next((a for a in city_areas if a.lower() == area_clean.lower()), None)
    if not matched:
        raise HTTPException(
            status_code=422,
            detail=f"Area '{area_clean}' is not in the controlled list for {city}.",
        )
    return matched


def _validate_nurse_for_visit(
    db: Session,
    nurse_id: int | None,
    city: str,
    area: str,
    visit_date: str,
    visit_time: str,
) -> None:
    if not nurse_id:
        return
    nurse_user = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(User.id == nurse_id, Role.name == "nurse", User.is_active.is_(True))
        .first()
    )
    if not nurse_user:
        raise HTTPException(status_code=422, detail=f"Selected nurse (#{nurse_id}) is not active.")
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_id).first()
    if prof:
        if not prof.is_active:
            raise HTTPException(status_code=422, detail=f"Nurse {nurse_user.full_name} is inactive.")
        if prof.city and prof.city.strip().lower() != city.strip().lower():
            raise HTTPException(
                status_code=422,
                detail=f"Nurse {nurse_user.full_name} serves {prof.city}, not {city}.",
            )
        if area and prof.service_zones:
            zones_lower = {z.strip().lower() for z in prof.service_zones if z}
            if zones_lower and area.strip().lower() not in zones_lower:
                raise HTTPException(
                    status_code=422,
                    detail=f"Nurse {nurse_user.full_name} does not cover {area} ({city}).",
                )

    acquire_nurse_lock(db, nurse_id)
    try:
        start_utc, _, end_buf_utc = compute_visit_window_utc(visit_date, visit_time)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"Invalid visit date or time: {exc}") from exc

    c_visit, c_req = find_nurse_conflict(db, nurse_id, start_utc, end_buf_utc)
    if c_visit:
        raise HTTPException(
            status_code=409,
            detail=f"Nurse {nurse_user.full_name} has an existing visit clash on {visit_date} at {visit_time}.",
        )
    if c_req:
        raise HTTPException(
            status_code=409,
            detail=f"Nurse {nurse_user.full_name} has an assigned care request clash on {visit_date}.",
        )
    unavail = find_nurse_unavailability_conflict(db, nurse_id, start_utc, end_buf_utc)
    if unavail:
        raise HTTPException(
            status_code=409,
            detail=f"Nurse {nurse_user.full_name} is marked unavailable on {visit_date} at {visit_time}.",
        )


def _validate_not_past_ist(visit_date: str, visit_time: str) -> None:
    try:
        start_ist = parse_visit_start_ist(visit_date, visit_time)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"Invalid visit date or time: {exc}") from exc
    today_ist = datetime.now(IST).date()
    if start_ist.date() < today_ist:
        raise HTTPException(
            status_code=422,
            detail=f"Past visit date '{visit_date}' is not allowed.",
        )


class CareCasePlanSave(BaseModel):
    doctor_hospital: str = Field("", max_length=500)
    first_36_hours: str = Field("", max_length=4000)
    daily_routine: str = Field("", max_length=4000)
    nutrition: str = Field("", max_length=4000)
    service_area: str = Field("", max_length=64)
    service_type: str = Field("nursing", pattern="^(nursing|non_nursing)$")
    patient_name: str = Field("", max_length=160)
    patient_phone: str = Field("", max_length=20)
    patient_email: str = Field("", max_length=255)


@router.post("/admin/care-cases/{case_id}/plan")
def admin_save_care_case_plan(
    case_id: int,
    body: CareCasePlanSave,
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    """Save manual care plan fields from document and record a version history snapshot."""
    case = _require_editable_case(db.query(CareCase).filter(CareCase.id == case_id).first())
    area_clean = _validate_area_for_city(case.city, body.service_area) if body.service_area else case.service_area

    if body.patient_name.strip():
        case.patient_name = body.patient_name.strip()
    if body.patient_phone.strip():
        case.patient_phone = _normalize_indian_phone(body.patient_phone)
    if body.patient_email.strip():
        case.patient_email = _validate_email(body.patient_email)

    next_ver = int(case.plan_version or 0) + 1
    case.doctor_hospital = (body.doctor_hospital or "").strip()
    case.first_36_hours = (body.first_36_hours or "").strip()
    case.daily_routine = (body.daily_routine or "").strip()
    case.nutrition = (body.nutrition or "").strip()
    case.service_area = area_clean
    case.service_type = body.service_type
    case.plan_version = next_ver
    case.updated_at = datetime.now(timezone.utc)

    db.add(
        CareCasePlanVersion(
            care_case_id=case.id,
            version_number=next_ver,
            doctor_hospital=case.doctor_hospital,
            first_36_hours=case.first_36_hours,
            daily_routine=case.daily_routine,
            nutrition=case.nutrition,
            edited_by_id=actor.id,
        )
    )
    db.commit()
    db.refresh(case)

    log_audit(
        db,
        action="care_case_plan_saved",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}, version={next_ver}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


class DraftVisitPatternRequest(BaseModel):
    mode: str = Field("daily", pattern="^(daily|weekdays)$")
    weekdays: list[int] = Field(default_factory=list)
    start_date: str = Field(..., min_length=10, max_length=10)
    visit_count: int = Field(..., ge=1, le=90)
    visit_time: str = Field("10:00 AM", min_length=3, max_length=16)
    nurse_id: int | None = None
    service_area: str = Field("", max_length=64)


@router.post("/admin/care-cases/{case_id}/visits/pattern")
def admin_generate_care_case_visits_pattern(
    case_id: int,
    body: DraftVisitPatternRequest,
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    """Generate N DRAFT visits from a pattern, checking past dates, city/area, and nurse clashes atomically."""
    case = _require_editable_case(db.query(CareCase).filter(CareCase.id == case_id).first())
    area_clean = _validate_area_for_city(case.city, body.service_area) if body.service_area else case.service_area

    try:
        cur_date = date.fromisoformat(body.start_date.strip()[:10])
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Invalid start_date (expected YYYY-MM-DD).") from exc

    generated_dates: list[str] = []
    if body.mode == "daily":
        for i in range(body.visit_count):
            generated_dates.append((cur_date + timedelta(days=i)).isoformat())
    else:
        valid_wd = sorted({w for w in body.weekdays if 0 <= w <= 6})
        if not valid_wd:
            raise HTTPException(status_code=422, detail="Select at least one weekday.")
        probe = cur_date
        guard = 0
        while len(generated_dates) < body.visit_count and guard < 400:
            if probe.weekday() in valid_wd:
                generated_dates.append(probe.isoformat())
            probe += timedelta(days=1)
            guard += 1

    # Single-transaction validation for all generated dates
    for d_str in generated_dates:
        _validate_not_past_ist(d_str, body.visit_time)
        _validate_nurse_for_visit(db, body.nurse_id, case.city, area_clean, d_str, body.visit_time)

    # Replace draft visits atomically
    db.query(CareCaseDraftVisit).filter(CareCaseDraftVisit.care_case_id == case.id).delete()
    total_n = len(generated_dates)
    for idx, d_str in enumerate(generated_dates, start=1):
        db.add(
            CareCaseDraftVisit(
                care_case_id=case.id,
                visit_number=idx,
                visit_total=total_n,
                visit_date=d_str,
                visit_time=body.visit_time.strip(),
                nurse_id=body.nurse_id,
                service_city=case.city,
                service_area=area_clean,
                status="DRAFT",
            )
        )

    rate_paise = _get_visit_rate_paise_for_case(
        db,
        city=case.city,
        service_type=getattr(case, "service_type", "nursing"),
        visit_time=body.visit_time,
        as_of=case.created_at,
    )
    calc_total = total_n * rate_paise
    case.service_area = area_clean
    case.rate_per_visit_paise = rate_paise
    case.calculated_total_paise = calc_total
    case.final_total_paise = calc_total
    case.price_override_reason = ""
    case.updated_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(case)

    log_audit(
        db,
        action="care_case_visits_generated",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}, count={total_n}, rate_paise={rate_paise}, total_paise={calc_total}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


class DraftVisitRowInput(BaseModel):
    visit_date: str = Field(..., min_length=10, max_length=10)
    visit_time: str = Field(..., min_length=3, max_length=16)
    nurse_id: int | None = None


class DraftVisitsBatchSave(BaseModel):
    visits: list[DraftVisitRowInput] = Field(..., min_length=1, max_length=90)
    service_area: str = Field("", max_length=64)


@router.put("/admin/care-cases/{case_id}/visits")
def admin_save_care_case_visits(
    case_id: int,
    body: DraftVisitsBatchSave,
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    """Save edited DRAFT visit rows in one atomic transaction with clash & past-date checks."""
    case = _require_editable_case(db.query(CareCase).filter(CareCase.id == case_id).first())
    area_clean = _validate_area_for_city(case.city, body.service_area) if body.service_area else case.service_area

    # Intra-batch clash check + DB clash check
    batch_windows: list[tuple[int, datetime, datetime]] = []
    for row in body.visits:
        d_str = row.visit_date.strip()[:10]
        t_str = row.visit_time.strip()
        _validate_not_past_ist(d_str, t_str)
        _validate_nurse_for_visit(db, row.nurse_id, case.city, area_clean, d_str, t_str)
        if row.nurse_id:
            s_utc, _, e_buf_utc = compute_visit_window_utc(d_str, t_str)
            for prev_nid, prev_s, prev_e in batch_windows:
                if prev_nid == row.nurse_id and s_utc < prev_e and prev_s < e_buf_utc:
                    raise HTTPException(
                        status_code=409,
                        detail=f"Nurse #{row.nurse_id} has overlapping draft visits on {d_str} at {t_str}.",
                    )
            batch_windows.append((row.nurse_id, s_utc, e_buf_utc))

    db.query(CareCaseDraftVisit).filter(CareCaseDraftVisit.care_case_id == case.id).delete()
    total_n = len(body.visits)
    for idx, row in enumerate(body.visits, start=1):
        db.add(
            CareCaseDraftVisit(
                care_case_id=case.id,
                visit_number=idx,
                visit_total=total_n,
                visit_date=row.visit_date.strip()[:10],
                visit_time=row.visit_time.strip(),
                nurse_id=row.nurse_id,
                service_city=case.city,
                service_area=area_clean,
                status="DRAFT",
            )
        )

    rate_paise = _get_visit_rate_paise_for_case(
        db,
        city=case.city,
        service_type=getattr(case, "service_type", "nursing"),
        visit_time=body.visits[0].visit_time,
        as_of=case.created_at,
    )
    calc_total = total_n * rate_paise
    case.service_area = area_clean
    case.rate_per_visit_paise = rate_paise
    case.calculated_total_paise = calc_total
    case.final_total_paise = calc_total
    case.price_override_reason = ""
    case.updated_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(case)

    log_audit(
        db,
        action="care_case_visits_saved",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}, count={total_n}, total_paise={calc_total}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


class CareCasePriceOverride(BaseModel):
    final_total_paise: int = Field(..., ge=0, le=50_000_000)
    reason: str = Field(..., min_length=3, max_length=500)


@router.patch("/admin/care-cases/{case_id}/price")
def admin_override_care_case_price(
    case_id: int,
    body: CareCasePriceOverride,
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    """Allow admin to override calculated price (in paise) with a mandatory audit-logged reason."""
    case = _require_editable_case(db.query(CareCase).filter(CareCase.id == case_id).first())
    old_paise = case.final_total_paise
    case.final_total_paise = int(body.final_total_paise)
    case.price_override_reason = body.reason.strip()
    case.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(case)

    log_audit(
        db,
        action="care_case_price_overridden",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"old_paise={old_paise}, new_paise={case.final_total_paise}, reason={case.price_override_reason}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


def _ensure_patient_and_user_for_case(db: Session, case: CareCase, actor_id: int) -> tuple[User, Patient]:
    """Create or reuse Patient & User for the PATIENT (never the sender when for_whom=='family').
    When for_whom=='family', also link the sender as a FamilyConsent member.
    """
    is_family = (case.for_whom or "self").lower() == "family"
    pat_name = (case.patient_name or "").strip() if is_family else case.full_name
    pat_phone = (case.patient_phone or "").strip() if is_family else (case.phone or "").strip()
    pat_email = (case.patient_email or "").strip().lower() if is_family else (case.email or "").strip().lower()

    if not pat_name:
        pat_name = case.full_name
    if not pat_email:
        # Placeholder email when only patient phone is known
        pat_email = f"patient-{case.id}-{secrets.token_hex(3)}@pending.vivoquest.local"

    pat_role = db.query(Role).filter(Role.name == "patient").first()
    if not pat_role:
        pat_role = Role(name="patient", description="Patient")
        db.add(pat_role)
        db.flush()

    usr = None
    pat = db.query(Patient).filter(Patient.id == case.patient_id).first() if case.patient_id else None
    if pat and pat.patient_user_id:
        usr = db.query(User).filter(User.id == pat.patient_user_id).first()

    if not usr:
        filters = [User.email == pat_email]
        if pat_phone:
            filters.append(User.phone == pat_phone)
        usr = db.query(User).filter(or_(*filters)).first()

    if not usr:
        usr = User(
            email=pat_email,
            full_name=pat_name,
            password_hash="!" + secrets.token_hex(24),
            role_id=pat_role.id,
            is_active=True,
            phone=pat_phone or None,
        )
        db.add(usr)
        db.flush()

    if not pat:
        pat = db.query(Patient).filter(Patient.patient_user_id == usr.id).first()
    if not pat:
        pat = Patient(
            care_patient_id=f"vq-cc-pat-{case.id}-{secrets.token_hex(4)}",
            created_by=actor_id,
            patient_user_id=usr.id,
            state="Maharashtra",
            city=case.city,
            service_zone=case.service_area,
            account_status="pending_payment",
        )
        db.add(pat)
        db.flush()

    case.patient_id = pat.id

    # Link sender as a FamilyConsent member when submitted for a family member
    if is_family:
        sender_email = (case.email or "").strip().lower()
        sender_phone = (case.phone or "").strip()
        fam_role = db.query(Role).filter(Role.name == "family").first()
        if not fam_role:
            fam_role = Role(name="family", description="Family")
            db.add(fam_role)
            db.flush()
        sender_usr = db.query(User).filter(or_(User.email == sender_email, User.phone == sender_phone)).first()
        if not sender_usr:
            sender_usr = User(
                email=sender_email,
                full_name=case.full_name,
                password_hash="!" + secrets.token_hex(24),
                role_id=fam_role.id,
                is_active=True,
                phone=sender_phone or None,
            )
            db.add(sender_usr)
            db.flush()
        existing_fc = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.patient_id == pat.id, FamilyConsent.family_user_id == sender_usr.id)
            .first()
        )
        if not existing_fc:
            db.add(
                FamilyConsent(
                    patient_id=pat.id,
                    family_user_id=sender_usr.id,
                    relation="Family",
                    can_view_visits=True,
                    can_view_charges=True,
                    can_view_plan=True,
                    can_tick_reminders=True,
                    granted_by_user_id=actor_id,
                )
            )

    return usr, pat


@router.post("/admin/care-cases/{case_id}/save-plan-ready")
def admin_mark_care_case_plan_ready(
    case_id: int,
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    """Mark CareCase as plan_ready once plan & draft visits exist, creating patient account in pending_payment."""
    case = _require_editable_case(db.query(CareCase).filter(CareCase.id == case_id).first())
    if (case.for_whom or "self").lower() == "family":
        if not (case.patient_name or "").strip() or (
            not (case.patient_phone or "").strip() and not (case.patient_email or "").strip()
        ):
            raise HTTPException(
                status_code=422,
                detail="For family member requests, patient's name and patient's own mobile or email are required.",
            )
    if not case.draft_visits:
        raise HTTPException(status_code=422, detail="Create at least one draft visit before marking plan ready.")
    _ensure_patient_and_user_for_case(db, case, actor.id)
    case.status = "plan_ready"
    case.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(case)

    log_audit(
        db,
        action="care_case_plan_ready",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}, visits={len(case.draft_visits)}, total_paise={case.final_total_paise}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


@router.post("/admin/care-cases/{case_id}/cancel-link")
def admin_cancel_care_case_link(
    case_id: int,
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    """Cancel an active payment link (link_sent -> plan_ready) so the admin can edit the plan."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status != "link_sent":
        raise HTTPException(status_code=409, detail="No active payment link to cancel.")
    active_links = db.query(CareCasePayment).filter(
        CareCasePayment.care_case_id == case.id,
        CareCasePayment.status == "active",
    ).all()

    gw = get_payment_gateway()
    for al in active_links:
        if al.gateway_link_id:
            gw.cancel_link(al.gateway_link_id)
        al.status = "cancelled"
        al.updated_at = datetime.now(timezone.utc)
    case.status = "plan_ready"
    case.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(case)

    log_audit(
        db,
        action="care_case_link_cancelled",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


class SendPaymentLinkRequest(BaseModel):
    base_url: str = Field("", max_length=255)
    force_new: bool = False


@router.post("/admin/care-cases/{case_id}/payment-link")
def admin_send_care_case_payment_link(
    case_id: int,
    request: Request,
    body: SendPaymentLinkRequest | None = None,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    """Create a 3-day tokenized payment link for a CareCase and optionally email it."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")

    force_new = bool(body.force_new) if body else False
    if case.status not in ("plan_ready", "link_expired") and not (case.status == "link_sent" and force_new):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot send payment link when case is '{case.status}'.",
        )
    if not case.draft_visits:
        raise HTTPException(status_code=422, detail="Save draft visits before sending a payment link.")
    if case.rate_per_visit_paise <= 0 and not case.price_override_reason:
        raise HTTPException(status_code=422, detail="Set the rate first")
    if case.final_total_paise <= 0:
        raise HTTPException(status_code=422, detail="Save a valid total before sending a payment link.")

    now = datetime.now(timezone.utc)

    gw = get_payment_gateway()
    old_active = db.query(CareCasePayment).filter(
        CareCasePayment.care_case_id == case.id,
        CareCasePayment.status == "active",
    ).all()
    for oa in old_active:
        if oa.gateway_link_id:
            gw.cancel_link(oa.gateway_link_id)
        oa.status = "cancelled"
        oa.updated_at = now

    token = secrets.token_urlsafe(32)
    expires_at = now + timedelta(days=3)
    base_override = (body.base_url if body else "").strip().rstrip("/") or None
    full_pay_url = build_public_web_url(f"/pay/{token}", base_override=base_override)
    cb_url = (
        full_pay_url
        if full_pay_url.startswith("http") and "localhost" not in full_pay_url and "127.0.0.1" not in full_pay_url
        else ""
    )

    if gw.provider_name == "razorpay":
        gw_link_id = ""
        gw_short_url = ""
    else:
        gw_res = gw.create_payment_link(
            amount_paise=case.final_total_paise,
            reference_id=case.case_number,
            description=f"VivoQuest care plan {case.case_number}",
            customer_name=case.full_name,
            customer_phone=case.phone,
            customer_email=case.email,
            expire_by_epoch=int(expires_at.timestamp()),
            callback_url=cb_url,
        )
        gw_link_id = gw_res.link_id
        gw_short_url = gw_res.short_url

    pay = CareCasePayment(
        care_case_id=case.id,
        link_token=token,
        amount_paise=case.final_total_paise,
        currency="INR",
        status="active",
        provider=gw.provider_name,
        gateway_link_id=gw_link_id,
        gateway_short_url=gw_short_url,
        payer_email=case.email,
        payer_name=case.full_name,
        expires_at=expires_at,
        created_by=actor.id,
    )
    db.add(pay)
    case.status = "link_sent"
    case.rate_frozen_at = now
    case.updated_at = now
    db.commit()
    db.refresh(case)

    base_override = (body.base_url if body else "").strip().rstrip("/") or None
    full_pay_url = build_public_web_url(f"/pay/{token}", base_override=base_override)
    rupees_str = f"{pay.amount_paise / 100:,.2f}".rstrip("0").rstrip(".")
    email_sent = send_care_case_payment_link_email(
        to_email=case.email,
        payer_name=extract_first_name(case.full_name),
        visit_count=len(case.draft_visits),
        amount_rupees=rupees_str,
        payment_url=full_pay_url,
    )

    log_audit(
        db,
        action="care_case_payment_link_sent",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}, amount_paise={pay.amount_paise}, email_sent={email_sent}",
        ip_address=_real_ip(request),
    )
    out = _serialize_case_detail(case, actor.id, db=db)
    out["email_sent"] = email_sent
    return out


class ActiveCarePlanUpdateBody(BaseModel):
    doctor_hospital: str = Field("", max_length=500)
    first_36_hours: str = Field("", max_length=4000)
    daily_routine: str = Field("", max_length=4000)
    nutrition: str = Field("", max_length=4000)


@router.patch("/admin/care-cases/{case_id}/active-plan")
def admin_update_active_care_plan(
    case_id: int,
    body: ActiveCarePlanUpdateBody,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: edit a released/active CareCase plan so changes reflect immediately in the Patient App."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status not in ("released", "active"):
        raise HTTPException(
            status_code=409,
            detail=f"Only released or active care plans can be live-edited (current status: {case.status}).",
        )

    now = datetime.now(timezone.utc)
    case.doctor_hospital = (body.doctor_hospital or "").strip()
    case.first_36_hours = (body.first_36_hours or "").strip()
    case.daily_routine = (body.daily_routine or "").strip()
    case.nutrition = (body.nutrition or "").strip()
    case.plan_version = (case.plan_version or 0) + 1
    case.updated_at = now

    db.add(
        CareCasePlanVersion(
            care_case_id=case.id,
            version_number=case.plan_version,
            doctor_hospital=case.doctor_hospital,
            first_36_hours=case.first_36_hours,
            daily_routine=case.daily_routine,
            nutrition=case.nutrition,
            edited_by_id=actor.id,
        )
    )

    if case.care_plan_id:
        cp = db.query(CarePlan).filter(CarePlan.id == case.care_plan_id).first()
        if cp:
            cp.plan_json = json.dumps({
                "doctor_hospital": case.doctor_hospital,
                "first_36_hours": case.first_36_hours,
                "daily_routine": case.daily_routine,
                "nutrition": case.nutrition,
                "care_case_number": case.case_number,
            })

    if case.patient_id:
        pat = db.query(Patient).filter(Patient.id == case.patient_id).first()
        if pat and pat.patient_user_id:
            db.add(Notification(user_id=pat.patient_user_id, text="Your care plan (medicines, nutrition, or routine) was updated by VivoQuest."))
        if case.care_plan_id:
            nurse_ids = {
                v.nurse_id
                for v in db.query(Visit).filter(Visit.plan_id == case.care_plan_id, Visit.nurse_id.isnot(None), Visit.status != "CANCELLED").all()
            }
            for nid in nurse_ids:
                db.add(Notification(user_id=nid, text=f"Care plan updated for {case.case_number}. Please check latest medicines & routine."))

    db.commit()
    db.refresh(case)
    log_audit(
        db,
        action="care_case_active_plan_updated",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"version={case.plan_version}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


@router.delete("/admin/care-cases/{case_id}/active-plan")
def admin_delete_active_care_plan(
    case_id: int,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: delete/cancel an active CarePlan from the Patient App while preserving completed visit audit history."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status not in ("released", "active"):
        raise HTTPException(
            status_code=409,
            detail=f"Only released or active care plans can be deleted from the app (current status: {case.status}).",
        )

    now = datetime.now(timezone.utc)
    notified_nurses: set[int] = set()
    if case.care_plan_id:
        cp = db.query(CarePlan).filter(CarePlan.id == case.care_plan_id).first()
        if cp:
            cp.status = "CANCELLED"
        open_visits = (
            db.query(Visit)
            .filter(
                Visit.plan_id == case.care_plan_id,
                Visit.status.notin_(("COMPLETED", "CANCELLED")),
            )
            .all()
        )
        for v in open_visits:
            if v.nurse_id:
                notified_nurses.add(v.nurse_id)
            v.status = "CANCELLED"

    case.doctor_hospital = ""
    case.first_36_hours = ""
    case.daily_routine = ""
    case.nutrition = ""
    case.status = "cancelled"
    case.updated_at = now

    if case.patient_id:
        pat = db.query(Patient).filter(Patient.id == case.patient_id).first()
        if pat and pat.patient_user_id:
            db.add(Notification(user_id=pat.patient_user_id, text="Your current care plan was removed by VivoQuest Admin."))
    for nid in notified_nurses:
        db.add(Notification(user_id=nid, text=f"Care plan {case.case_number} was cancelled by Admin."))

    db.commit()
    db.refresh(case)
    log_audit(
        db,
        action="care_case_active_plan_deleted",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


def _finalize_care_case_paid(
    db: Session,
    pay: CareCasePayment,
    case: CareCase,
    *,
    gateway_payment_id: str = "",
    actor_user_id: int | None = None,
    ip_address: str = "",
) -> CareCasePayment:
    now = datetime.now(timezone.utc)
    if pay.status == "paid":
        return pay

    pay.status = "paid"
    pay.paid_at = now
    if gateway_payment_id:
        pay.gateway_payment_id = gateway_payment_id
    if not pay.receipt_number:
        pay.receipt_number = f"VQ-CC-{case.id}-{pay.id}"
    pay.updated_at = now
    case.status = "paid"
    case.updated_at = now

    rupees_str = f"{pay.amount_paise / 100:,.2f}".rstrip("0").rstrip(".")
    paid_ist = now.astimezone(CLINIC_TZ).strftime("%d %b %Y, %I:%M %p IST")

    admin_users = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(Role.name == "admin", User.is_active.is_(True))
        .all()
    )
    for adm in admin_users:
        db.add(
            Notification(
                user_id=adm.id,
                text=f"Payment received for {case.case_number} (Rs {rupees_str}). Ready to confirm and release.",
            )
        )

    db.commit()
    db.refresh(pay)

    send_care_case_receipt_email(
        to_email=pay.payer_email or case.email,
        payer_name=pay.payer_name or case.full_name,
        receipt_number=pay.receipt_number or "",
        case_number=case.case_number,
        amount_rupees=rupees_str,
        paid_at_ist=paid_ist,
    )

    log_audit(
        db,
        action="care_case_payment_paid",
        user_id=actor_user_id,
        resource=f"care_case:{case.id}",
        details=f"payment_id={pay.id}, amount_paise={pay.amount_paise}, receipt={pay.receipt_number}",
        ip_address=ip_address,
    )
    return pay


class MarkPaidRequest(BaseModel):
    reason: str = Field(..., min_length=5, max_length=500)
    gateway_payment_id: str = Field("", max_length=128)


@router.post("/admin/care-cases/{case_id}/mark-paid")
def admin_mark_care_case_paid(
    case_id: int,
    body: MarkPaidRequest,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin fallback for delayed webhooks: mark CareCase paid with mandatory audit reason."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status not in ("link_sent", "link_expired"):
        raise HTTPException(status_code=409, detail=f"Cannot mark paid from status '{case.status}'.")

    pay = (
        db.query(CareCasePayment)
        .filter(CareCasePayment.care_case_id == case.id)
        .order_by(CareCasePayment.id.desc())
        .first()
    )
    if not pay:
        raise HTTPException(status_code=404, detail="No payment link found for this case.")

    _finalize_care_case_paid(
        db,
        pay,
        case,
        gateway_payment_id=body.gateway_payment_id.strip() or f"manual_{secrets.token_hex(6)}",
        actor_user_id=actor.id,
        ip_address=_real_ip(request),
    )
    log_audit(
        db,
        action="care_case_marked_paid_manual",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"reason={body.reason.strip()}",
        ip_address=_real_ip(request),
    )
    db.refresh(case)
    return _serialize_case_detail(case, actor.id, db=db)


class CareCaseRefundRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)
    refund_amount_paise: int | None = Field(None, ge=0)


@router.post("/admin/care-cases/{case_id}/refund")
def admin_refund_care_case(
    case_id: int,
    body: CareCaseRefundRequest,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Refund a paid CareCase to the original payer following RefundPolicyTier."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status not in ("paid", "released", "active"):
        raise HTTPException(status_code=409, detail=f"Case in status '{case.status}' cannot be refunded.")

    pay = (
        db.query(CareCasePayment)
        .filter(CareCasePayment.care_case_id == case.id, CareCasePayment.status == "paid")
        .order_by(CareCasePayment.id.desc())
        .with_for_update()
        .first()
    )
    if not pay:
        raise HTTPException(status_code=404, detail="No paid transaction found to refund.")

    # Compute policy-based refund if amount not explicitly specified
    refund_paise = pay.amount_paise
    if body.refund_amount_paise is not None:
        if body.refund_amount_paise > pay.amount_paise:
            raise HTTPException(status_code=422, detail="Refund amount cannot exceed paid amount.")
        refund_paise = body.refund_amount_paise
    elif case.draft_visits:
        first_v = sorted(case.draft_visits, key=lambda v: v.visit_date)[0]
        try:
            start_utc, _, _ = compute_visit_window_utc(first_v.visit_date, first_v.visit_time)
            hours_before = max(0.0, (start_utc - datetime.now(timezone.utc)).total_seconds() / 3600.0)
            tiers = db.query(RefundPolicyTier).order_by(RefundPolicyTier.min_hours_before_start.desc()).all()
            for t in tiers:
                if hours_before >= t.min_hours_before_start:
                    refund_paise = max(0, (pay.amount_paise * t.refund_percent) // 100 - t.deduction_paise)
                    break
        except Exception:
            refund_paise = pay.amount_paise

    from app.models import InsuranceRefund
    ins_committed = int(
        db.query(func.coalesce(func.sum(InsuranceRefund.refund_amount_paise), 0))
        .filter(
            InsuranceRefund.source_payment_type == "care_case",
            InsuranceRefund.source_payment_id == pay.id,
            InsuranceRefund.status.in_(
                ("completed", "processed", "pending_approval", "approved_for_processing", "reserved", "initiating", "processing", "reconciliation_required")
            ),
        )
        .scalar()
        or 0
    )
    if refund_paise > max(0, int(pay.amount_paise or 0) - ins_committed):
        raise HTTPException(
            status_code=409,
            detail="Cannot process cancellation refund: payment balance is already refunded or reserved by an active insurance refund.",
        )

    gw = get_payment_gateway()
    if gw.provider_name == "razorpay" and pay.gateway_payment_id and not pay.gateway_payment_id.startswith("manual_"):
        ref_res = gw.refund(
            pay.gateway_payment_id,
            refund_paise,
            notes={"care_case": case.case_number, "reason": body.reason.strip()},
        )
        gateway_refund_id = ref_res.refund_id or f"rfnd_{secrets.token_hex(6)}"
    else:
        gateway_refund_id = gw.refund(pay.gateway_payment_id or "mock", refund_paise).refund_id

    now = datetime.now(timezone.utc)
    pay.status = "refunded"
    pay.gateway_refund_id = gateway_refund_id
    pay.refund_amount_paise = refund_paise
    pay.refund_reason = body.reason.strip()
    pay.refunded_at = now
    pay.updated_at = now
    case.status = "refunded"
    case.updated_at = now
    db.commit()
    db.refresh(case)

    log_audit(
        db,
        action="care_case_refunded",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"refund_paise={refund_paise}, refund_id={gateway_refund_id}, reason={body.reason.strip()}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


def _format_patient_display(full_name: str) -> str:
    parts = [p for p in (full_name or "").strip().split() if p]
    if not parts:
        return "Patient"
    if len(parts) == 1:
        return parts[0]
    return f"{parts[0]} {parts[-1][0].upper()}."


def _format_date_range(visits: list[CareCaseDraftVisit]) -> str:
    if not visits:
        return "—"
    ordered = sorted(visits, key=lambda v: v.visit_date)
    d1 = date.fromisoformat(ordered[0].visit_date)
    d2 = date.fromisoformat(ordered[-1].visit_date)
    if d1 == d2:
        return d1.strftime("%d %b %Y")
    if d1.month == d2.month and d1.year == d2.year:
        return f"{d1.strftime('%d')} to {d2.strftime('%d %b %Y')}"
    return f"{d1.strftime('%d %b')} to {d2.strftime('%d %b %Y')}"


@router.get("/public/pay/{token}")
def public_get_payment_summary(
    token: str,
    request: Request,
    db: Session = Depends(get_db),
):
    """Public tokenized payment summary (zero medical details, rate-limited)."""
    now = datetime.now(timezone.utc)
    ip = _real_ip(request)
    if not _check_rate_limit(db, f"public_pay_ip:{ip}", limit=40, window=timedelta(minutes=5), now=now):
        raise HTTPException(status_code=429, detail="Too many requests. Please wait a moment.")

    pay = db.query(CareCasePayment).filter(CareCasePayment.link_token == token).first()
    if not pay:
        raise HTTPException(status_code=404, detail="Payment link not found")
    case = db.query(CareCase).filter(CareCase.id == pay.care_case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")

    exp_utc = pay.expires_at if pay.expires_at.tzinfo else pay.expires_at.replace(tzinfo=timezone.utc)
    if pay.status == "active" and exp_utc <= now:
        pay.status = "expired"
        if case.status == "link_sent":
            case.status = "link_expired"
        db.commit()

    nurse_display = "Assigned nurse"
    first_nid = next((dv.nurse_id for dv in case.draft_visits if dv.nurse_id), None)
    if first_nid:
        nu = db.query(User).filter(User.id == first_nid).first()
        if nu:
            nurse_display = _format_patient_display(nu.full_name)

    secs_left = max(0, (exp_utc - now).total_seconds())
    days_left = int((secs_left + 86399) // 86400) if pay.status == "active" and secs_left > 0 else 0

    return {
        "case_number": case.case_number,
        "patient_display": _format_patient_display(case.patient_name or case.full_name),
        "visit_count": len(case.draft_visits),
        "date_range": _format_date_range(case.draft_visits),
        "nurse_name": nurse_display,
        "amount_paise": pay.amount_paise,
        "currency": pay.currency,
        "status": pay.status,
        "expires_at": _to_ist_iso(exp_utc),
        "days_left": days_left,
        "payment_link_url": pay.gateway_short_url or None,
        "checkout_mode": "payment_link" if pay.gateway_short_url else "razorpay_order",
        "receipt_number": pay.receipt_number if pay.status == "paid" else None,
        "receipt_pdf_url": f"/public/pay/{token}/receipt.pdf" if pay.status == "paid" else None,
        "is_test_mode": is_payment_test_mode(),
        "provider": pay.provider,
    }


class PublicCheckoutVerifyBody(BaseModel):
    razorpay_order_id: str = Field(..., min_length=3, max_length=128)
    razorpay_payment_id: str = Field(..., min_length=3, max_length=128)
    razorpay_signature: str = Field(..., min_length=10, max_length=256)


@router.post("/public/pay/{token}/order")
def public_create_razorpay_order(
    token: str,
    request: Request,
    db: Session = Depends(get_db),
):
    """Create or reuse a Razorpay Order for Standard Checkout on /pay/{token}."""
    now = datetime.now(timezone.utc)
    ip = _real_ip(request)
    if not _check_rate_limit(db, f"public_pay_order_ip:{ip}", limit=30, window=timedelta(minutes=5), now=now):
        raise HTTPException(status_code=429, detail="Too many requests. Please wait a moment.")

    pay = db.query(CareCasePayment).filter(CareCasePayment.link_token == token).first()
    if not pay:
        raise HTTPException(status_code=404, detail="Payment link not found")
    case = db.query(CareCase).filter(CareCase.id == pay.care_case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")

    exp_utc = pay.expires_at if pay.expires_at.tzinfo else pay.expires_at.replace(tzinfo=timezone.utc)
    if pay.status == "active" and exp_utc <= now:
        pay.status = "expired"
        if case.status == "link_sent":
            case.status = "link_expired"
        db.commit()
    if pay.status == "paid":
        raise HTTPException(status_code=409, detail="This care plan has already been paid.")
    if pay.status != "active":
        raise HTTPException(status_code=410, detail=f"Payment link is {pay.status}.")

    gw = get_payment_gateway()
    if gw.provider_name == "razorpay" and pay.provider == "mock":
        raise HTTPException(
            status_code=409,
            detail="This old test link cannot be used for Razorpay payment. Please ask VivoQuest for a new link.",
        )

    if not pay.gateway_order_id:
        ord_res = gw.create_order(
            amount_paise=pay.amount_paise,
            receipt=case.case_number,
            notes={"case_number": case.case_number, "link_token": token},
        )
        pay.gateway_order_id = ord_res.order_id
        pay.updated_at = now
        db.commit()

    phone_digits = "".join(ch for ch in (case.phone or "") if ch.isdigit())
    contact = f"+91{phone_digits}" if len(phone_digits) == 10 else (case.phone or "")
    return {
        "key_id": settings.razorpay_key_id if gw.provider_name == "razorpay" else "rzp_test_mock",
        "order_id": pay.gateway_order_id,
        "amount_paise": pay.amount_paise,
        "currency": pay.currency,
        "case_number": case.case_number,
        "description": f"VivoQuest care plan {case.case_number}",
        "prefill": {
            "name": case.full_name,
            "email": case.email,
            "contact": contact,
        },
        "is_test_mode": is_payment_test_mode(),
    }


@router.post("/public/pay/{token}/verify")
def public_verify_razorpay_checkout(
    token: str,
    body: PublicCheckoutVerifyBody,
    request: Request,
    db: Session = Depends(get_db),
):
    """Verify Razorpay Standard Checkout signature on backend and mark CareCasePayment PAID."""
    pay = db.query(CareCasePayment).filter(CareCasePayment.link_token == token).first()
    if not pay:
        raise HTTPException(status_code=404, detail="Payment link not found")
    case = db.query(CareCase).filter(CareCase.id == pay.care_case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")

    if pay.status == "paid":
        return {
            "ok": True,
            "status": "paid",
            "receipt_number": pay.receipt_number,
            "order_id": pay.gateway_order_id,
            "payment_id": pay.gateway_payment_id,
        }
    if pay.status != "active":
        raise HTTPException(status_code=409, detail=f"Payment link is {pay.status}.")

    if not pay.gateway_order_id or pay.gateway_order_id != body.razorpay_order_id.strip():
        raise HTTPException(status_code=400, detail="Order ID mismatch.")

    gw = get_payment_gateway()
    if not gw.verify_payment_signature(
        body.razorpay_order_id.strip(),
        body.razorpay_payment_id.strip(),
        body.razorpay_signature.strip(),
    ):
        log_audit(
            db,
            action="care_case_checkout_signature_failed",
            user_id=None,
            resource=f"care_case:{case.id}",
            details=f"order_id={body.razorpay_order_id}",
            ip_address=_real_ip(request),
        )
        raise HTTPException(status_code=403, detail="Invalid payment signature.")

    _finalize_care_case_paid(
        db,
        pay,
        case,
        gateway_payment_id=body.razorpay_payment_id.strip(),
        ip_address=_real_ip(request),
    )
    return {
        "ok": True,
        "status": "paid",
        "receipt_number": pay.receipt_number,
        "order_id": pay.gateway_order_id,
        "payment_id": pay.gateway_payment_id,
    }


@router.get("/public/pay/{token}/receipt.pdf")
def public_download_payment_receipt_pdf(
    token: str,
    db: Session = Depends(get_db),
):
    """Download non-medical payment receipt PDF once payment is PAID."""
    pay = db.query(CareCasePayment).filter(CareCasePayment.link_token == token).first()
    if not pay:
        raise HTTPException(status_code=404, detail="Payment link not found")
    if pay.status != "paid":
        raise HTTPException(status_code=409, detail="Receipt is only available after payment.")
    case = db.query(CareCase).filter(CareCase.id == pay.care_case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")

    pdf_bytes = generate_care_case_receipt_pdf_bytes(
        receipt_number=pay.receipt_number or f"VQ-CC-{case.id}-{pay.id}",
        case_number=case.case_number,
        payer_name=_format_patient_display(pay.payer_name or case.full_name),
        visit_count=len(case.draft_visits),
        amount_paise=pay.amount_paise,
        currency=pay.currency,
        gateway_order_id=pay.gateway_order_id or "",
        gateway_payment_id=pay.gateway_payment_id or "",
        provider=pay.provider,
        paid_at_str=_to_ist_iso(pay.paid_at) or "",
    )
    fn = f"{pay.receipt_number or case.case_number}-receipt.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{fn}"',
            "Cache-Control": "no-store",
        },
    )


def handle_care_case_webhook_event(
    db: Session,
    *,
    pay: CareCasePayment,
    event_status: str,
    payment_id: str,
    paid_amount_raw: object,
    fail_reason: str,
    ip_address: str,
) -> dict:
    """Idempotent webhook processor for CareCasePayment."""
    now = datetime.now(timezone.utc)
    case = db.query(CareCase).filter(CareCase.id == pay.care_case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")

    # Already paid on this payment or another payment for the same case: idempotent / auto-refund
    case_already_paid = (
        db.query(CareCasePayment)
        .filter(CareCasePayment.care_case_id == pay.care_case_id, CareCasePayment.status == "paid")
        .first()
    )
    if pay.status == "paid" or case_already_paid:
        ref_paid = case_already_paid or pay
        if event_status == "paid" and payment_id and ref_paid.gateway_payment_id and ref_paid.gateway_payment_id != payment_id:
            log_audit(
                db,
                action="care_case_duplicate_payment_detected",
                user_id=None,
                resource=f"care_case:{case.id}",
                details=f"payment_id={ref_paid.id}, dup_gateway_id={payment_id}",
                ip_address=ip_address,
            )
            return {"ok": True, "duplicate_refunded": True, "status": ref_paid.status}
        return {"ok": True, "duplicate": True, "status": ref_paid.status}

    if event_status == "paid":
        if paid_amount_raw is None or int(paid_amount_raw) != pay.amount_paise:
            log_audit(
                db,
                action="care_case_webhook_amount_mismatch",
                user_id=None,
                resource=f"care_case:{case.id}",
                details=f"expected={pay.amount_paise}, got={paid_amount_raw}",
                ip_address=ip_address,
            )
            raise HTTPException(status_code=400, detail="Paid amount does not match order amount")

        exp_utc = pay.expires_at if pay.expires_at.tzinfo else pay.expires_at.replace(tzinfo=timezone.utc)
        if pay.status in ("expired", "cancelled") or exp_utc <= now:
            pay.status = "late_paid_review"
            pay.paid_at = now
            if payment_id:
                pay.gateway_payment_id = payment_id
            pay.failure_reason = "Late payment received after link expiry; Admin review required."
            pay.updated_at = now
            admin_users = (
                db.query(User)
                .join(Role, User.role_id == Role.id)
                .filter(Role.name == "admin", User.is_active.is_(True))
                .all()
            )
            for adm in admin_users:
                db.add(
                    Notification(
                        user_id=adm.id,
                        text=f"URGENT: Late payment received after expiry for {case.case_number}. Please review.",
                    )
                )
            db.commit()
            log_audit(
                db,
                action="care_case_late_payment_review",
                user_id=None,
                resource=f"care_case:{case.id}",
                details=f"payment_id={pay.id}, amount_paise={pay.amount_paise}",
                ip_address=ip_address,
            )
            return {"ok": True, "status": pay.status}

        _finalize_care_case_paid(
            db,
            pay,
            case,
            gateway_payment_id=payment_id,
            ip_address=ip_address,
        )
        return {"ok": True, "status": pay.status}

    # Failed payment: record failure reason, keep link active if still within 3 days
    pay.failure_reason = fail_reason or "Payment failed"
    pay.updated_at = now
    db.commit()
    log_audit(
        db,
        action="care_case_payment_failed",
        user_id=None,
        resource=f"care_case:{case.id}",
        details=f"payment_id={pay.id}, reason={pay.failure_reason}",
        ip_address=ip_address,
    )
    return {"ok": True, "status": "failed"}


def handle_care_case_payment_link_webhook(
    db: Session,
    *,
    rzp_event: str,
    payload: dict,
    ip_address: str,
) -> dict:
    """Handle Razorpay payment_link.paid / payment_link.expired / payment_link.cancelled webhooks."""
    pl = payload.get("payload") if isinstance(payload.get("payload"), dict) else {}
    link_entity = (pl.get("payment_link") or {}).get("entity") if isinstance(pl, dict) else None
    pay_entity = (pl.get("payment") or {}).get("entity") if isinstance(pl, dict) else None
    if not isinstance(link_entity, dict):
        return {"ok": True, "ignored": True}

    link_id = str(link_entity.get("id") or "")
    ref_id = str(link_entity.get("reference_id") or "")
    pay = None
    if link_id:
        pay = db.query(CareCasePayment).filter(CareCasePayment.gateway_link_id == link_id).first()
    if not pay and ref_id:
        case_ref = db.query(CareCase).filter(CareCase.case_number == ref_id).first()
        if case_ref:
            pay = (
                db.query(CareCasePayment)
                .filter(CareCasePayment.care_case_id == case_ref.id)
                .order_by(CareCasePayment.id.desc())
                .first()
            )
    if not pay:
        raise HTTPException(status_code=404, detail="Payment link not found")

    if rzp_event == "payment_link.paid":
        payment_id = str((pay_entity or {}).get("id") or "")
        paid_amount_raw = (pay_entity or {}).get("amount") or link_entity.get("amount_paid") or link_entity.get("amount")
        return handle_care_case_webhook_event(
            db,
            pay=pay,
            event_status="paid",
            payment_id=payment_id,
            paid_amount_raw=paid_amount_raw,
            fail_reason="",
            ip_address=ip_address,
        )

    case = db.query(CareCase).filter(CareCase.id == pay.care_case_id).first()
    now = datetime.now(timezone.utc)
    if rzp_event == "payment_link.expired":
        if pay.status == "active":
            pay.status = "expired"
            pay.updated_at = now
            if case and case.status == "link_sent":
                case.status = "link_expired"
                case.updated_at = now
            db.commit()
        return {"ok": True, "status": pay.status}

    if rzp_event == "payment_link.cancelled":
        if pay.status == "active":
            pay.status = "cancelled"
            pay.updated_at = now
            if case and case.status == "link_sent":
                case.status = "plan_ready"
                case.updated_at = now
            db.commit()
        return {"ok": True, "status": pay.status}

    return {"ok": True, "ignored": True}


def reconcile_unpaid_care_case_links(db: Session) -> dict:
    """Poll gateway for active unpaid payment links in case a webhook was missed."""

    gw = get_payment_gateway()
    active_links = (
        db.query(CareCasePayment)
        .filter(CareCasePayment.status == "active", CareCasePayment.gateway_link_id.isnot(None))
        .all()
    )
    checked = 0
    updated = 0
    for pay in active_links:
        if not pay.gateway_link_id or gw.provider_name != "razorpay":
            continue
        checked += 1
        try:
            st = gw.get_status(pay.gateway_link_id)
        except Exception:
            continue
        case = db.query(CareCase).filter(CareCase.id == pay.care_case_id).first()
        if not case:
            continue
        if st.status == "paid" and st.amount_paise == pay.amount_paise:
            _finalize_care_case_paid(db, pay, case, gateway_payment_id=st.payment_id)
            updated += 1
        elif st.status == "expired":
            pay.status = "expired"
            if case.status == "link_sent":
                case.status = "link_expired"
            db.commit()
            updated += 1
        elif st.status == "cancelled":
            pay.status = "cancelled"
            if case.status == "link_sent":
                case.status = "plan_ready"
            db.commit()
            updated += 1
    return {"checked": checked, "updated": updated}


@router.post("/admin/care-cases/reconcile-payments")
def admin_reconcile_care_case_payments(
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-triggered reconciliation of unpaid Razorpay payment links."""
    _ = actor
    return reconcile_unpaid_care_case_links(db)


# ---------------------------------------------------------------------------
# Stage 4: Confirm & Release to Patient App + Server Paywall + OTP Activation
# ---------------------------------------------------------------------------


@router.post("/admin/care-cases/{case_id}/release")
def admin_release_care_case(
    case_id: int,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Confirm and release a PAID CareCase: unlock patient account, promote draft visits, notify nurse, send app link."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status != "paid":
        raise HTTPException(
            status_code=409,
            detail="Case must be Paid before it can be released to the patient app.",
        )
    if not case.draft_visits:
        raise HTTPException(status_code=422, detail="No draft visits to release.")

    now = datetime.now(timezone.utc)
    pat_user, patient = _ensure_patient_and_user_for_case(db, case, actor.id)
    patient.account_status = "active"
    patient.city = case.city
    if case.service_area:
        patient.service_zone = case.service_area

    # Ensure a PatientFile reference exists for CarePlan.file_id
    p_file = db.query(PatientFile).filter(PatientFile.patient_id == patient.id).first()
    if not p_file:
        first_doc = case.documents[0] if case.documents else None
        p_file = PatientFile(
            patient_id=patient.id,
            care_file_id=f"cc-file-{case.id}-{secrets.token_hex(4)}",
            file_name=first_doc.original_filename if first_doc else f"{case.case_number}.pdf",
            mime_type=first_doc.mime_type if first_doc else "application/pdf",
            size_bytes=first_doc.size_bytes if first_doc else 0,
            uploaded_by=actor.id,
        )
        db.add(p_file)
        db.flush()

    plan_payload = {
        "doctor_hospital": case.doctor_hospital,
        "first_36_hours": case.first_36_hours,
        "daily_routine": case.daily_routine,
        "nutrition": case.nutrition,
        "care_case_number": case.case_number,
    }
    care_plan = CarePlan(
        patient_id=patient.id,
        file_id=p_file.id,
        status="APPROVED",
        plan_json=json.dumps(plan_payload),
        created_by=actor.id,
        reviewed_by=actor.id,
        reviewed_at=now,
        visit_count=len(case.draft_visits),
        service_state="Maharashtra",
        service_city=case.city,
        service_area=case.service_area or "Andheri West",
        scheduled_at=now,
    )
    db.add(care_plan)
    db.flush()
    case.care_plan_id = care_plan.id

    notified_nurse_ids: set[int] = set()
    total_n = len(case.draft_visits)
    for idx, dv in enumerate(sorted(case.draft_visits, key=lambda x: x.visit_number), start=1):
        start_utc, end_utc, _ = compute_visit_window_utc(dv.visit_date, dv.visit_time)
        v_status = "PROPOSED" if dv.nurse_id else "UNASSIGNED"
        db.add(
            Visit(
                patient_id=patient.id,
                plan_id=care_plan.id,
                main_nurse_id=dv.nurse_id,
                nurse_id=dv.nurse_id,
                visit_date=dv.visit_date,
                visit_time=dv.visit_time,
                visit_number=idx,
                visit_total=total_n,
                service_state="Maharashtra",
                service_city=dv.service_city or case.city,
                service_area=dv.service_area or case.service_area,
                status=v_status,
                nurse_accepted=False,
                patient_accepted=False,
                staff_type="nursing",
                price_total_paise=case.rate_per_visit_paise,
                scheduled_start_utc=start_utc,
                scheduled_end_utc=end_utc,
                assigned_at=now if dv.nurse_id else None,
            )
        )
        dv.status = "RELEASED"
        if dv.nurse_id:
            notified_nurse_ids.add(dv.nurse_id)

    case.status = "released"
    case.released_at = now
    case.app_link_sent_at = now
    if not case.app_link_token:
        case.app_link_token = secrets.token_urlsafe(24)
    case.updated_at = now

    for nid in notified_nurse_ids:
        db.add(
            Notification(
                user_id=nid,
                text=f"New home care visits assigned ({case.city}). Please review and accept.",
            )
        )

    db.commit()
    db.refresh(case)

    for nid in notified_nurse_ids:
        send_push_to_user(
            db,
            nid,
            "New visits assigned",
            "New visits assigned. Open VivoQuest.",
            data={"type": "care_case_released"},
        )

    app_url = build_public_web_url(settings.app_download_url or "/get-app")
    email_sent = send_care_case_app_link_email(
        to_email=pat_user.email or getattr(case, "patient_email", None) or case.email,
        patient_name=extract_first_name(case.patient_name or case.full_name),
        case_number=case.case_number,
        app_download_url=app_url,
    )

    log_audit(
        db,
        action="care_case_released",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}, visits={total_n}, email_sent={email_sent}",
        ip_address=_real_ip(request),
    )
    out = _serialize_case_detail(case, actor.id, db=db)
    out["email_sent"] = email_sent
    return out


class ActiveCarePlanUpdateBody(BaseModel):
    doctor_hospital: str = Field("", max_length=500)
    first_36_hours: str = Field("", max_length=4000)
    daily_routine: str = Field("", max_length=4000)
    nutrition: str = Field("", max_length=4000)


@router.patch("/admin/care-cases/{case_id}/active-plan")
def admin_update_active_care_plan(
    case_id: int,
    body: ActiveCarePlanUpdateBody,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: edit a released/active CareCase plan so changes reflect immediately in the Patient App."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status not in ("released", "active"):
        raise HTTPException(
            status_code=409,
            detail=f"Only released or active care plans can be live-edited (current status: {case.status}).",
        )

    now = datetime.now(timezone.utc)
    case.doctor_hospital = (body.doctor_hospital or "").strip()
    case.first_36_hours = (body.first_36_hours or "").strip()
    case.daily_routine = (body.daily_routine or "").strip()
    case.nutrition = (body.nutrition or "").strip()
    case.plan_version = (case.plan_version or 0) + 1
    case.updated_at = now

    db.add(
        CareCasePlanVersion(
            care_case_id=case.id,
            version_number=case.plan_version,
            doctor_hospital=case.doctor_hospital,
            first_36_hours=case.first_36_hours,
            daily_routine=case.daily_routine,
            nutrition=case.nutrition,
            edited_by_id=actor.id,
        )
    )

    if case.care_plan_id:
        cp = db.query(CarePlan).filter(CarePlan.id == case.care_plan_id).first()
        if cp:
            cp.plan_json = json.dumps({
                "doctor_hospital": case.doctor_hospital,
                "first_36_hours": case.first_36_hours,
                "daily_routine": case.daily_routine,
                "nutrition": case.nutrition,
                "care_case_number": case.case_number,
            })

    if case.patient_id:
        pat = db.query(Patient).filter(Patient.id == case.patient_id).first()
        if pat and pat.patient_user_id:
            db.add(Notification(user_id=pat.patient_user_id, text="Your care plan (medicines, nutrition, or routine) was updated by VivoQuest."))
        if case.care_plan_id:
            nurse_ids = {
                v.nurse_id
                for v in db.query(Visit).filter(Visit.plan_id == case.care_plan_id, Visit.nurse_id.isnot(None), Visit.status != "CANCELLED").all()
            }
            for nid in nurse_ids:
                db.add(Notification(user_id=nid, text=f"Care plan updated for {case.case_number}. Please check latest medicines & routine."))

    db.commit()
    db.refresh(case)
    log_audit(
        db,
        action="care_case_active_plan_updated",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"version={case.plan_version}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


@router.delete("/admin/care-cases/{case_id}/active-plan")
def admin_delete_active_care_plan(
    case_id: int,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: delete/cancel an active CarePlan from the Patient App while preserving completed visit audit history."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status not in ("released", "active"):
        raise HTTPException(
            status_code=409,
            detail=f"Only released or active care plans can be deleted from the app (current status: {case.status}).",
        )

    now = datetime.now(timezone.utc)
    notified_nurses: set[int] = set()
    if case.care_plan_id:
        cp = db.query(CarePlan).filter(CarePlan.id == case.care_plan_id).first()
        if cp:
            cp.status = "CANCELLED"
        open_visits = (
            db.query(Visit)
            .filter(
                Visit.plan_id == case.care_plan_id,
                Visit.status.notin_(("COMPLETED", "CANCELLED")),
            )
            .all()
        )
        for v in open_visits:
            if v.nurse_id:
                notified_nurses.add(v.nurse_id)
            v.status = "CANCELLED"

    case.doctor_hospital = ""
    case.first_36_hours = ""
    case.daily_routine = ""
    case.nutrition = ""
    case.status = "cancelled"
    case.updated_at = now

    if case.patient_id:
        pat = db.query(Patient).filter(Patient.id == case.patient_id).first()
        if pat and pat.patient_user_id:
            db.add(Notification(user_id=pat.patient_user_id, text="Your current care plan was removed by VivoQuest Admin."))
    for nid in notified_nurses:
        db.add(Notification(user_id=nid, text=f"Care plan {case.case_number} was cancelled by Admin."))

    db.commit()
    db.refresh(case)
    log_audit(
        db,
        action="care_case_active_plan_deleted",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


@router.post("/admin/care-cases/{case_id}/resend-app-link")
def admin_resend_care_case_app_link(
    case_id: int,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Resend app installation & OTP sign-in link for a released/active CareCase."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status not in ("released", "active", "completed"):
        raise HTTPException(status_code=409, detail="Case must be released before sending the app link.")

    case.app_link_sent_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(case)

    app_url = build_public_web_url(settings.app_download_url or "/get-app")
    email_sent = send_care_case_app_link_email(
        to_email=getattr(case, "patient_email", None) or case.email,
        patient_name=extract_first_name(case.patient_name or case.full_name),
        case_number=case.case_number,
        app_download_url=app_url,
    )
    log_audit(
        db,
        action="care_case_app_link_resent",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}, email_sent={email_sent}",
        ip_address=_real_ip(request),
    )
    out = _serialize_case_detail(case, actor.id, db=db)
    out["email_sent"] = email_sent
    return out


class ActiveCarePlanUpdateBody(BaseModel):
    doctor_hospital: str = Field("", max_length=500)
    first_36_hours: str = Field("", max_length=4000)
    daily_routine: str = Field("", max_length=4000)
    nutrition: str = Field("", max_length=4000)


@router.patch("/admin/care-cases/{case_id}/active-plan")
def admin_update_active_care_plan(
    case_id: int,
    body: ActiveCarePlanUpdateBody,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: edit a released/active CareCase plan so changes reflect immediately in the Patient App."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status not in ("released", "active"):
        raise HTTPException(
            status_code=409,
            detail=f"Only released or active care plans can be live-edited (current status: {case.status}).",
        )

    now = datetime.now(timezone.utc)
    case.doctor_hospital = (body.doctor_hospital or "").strip()
    case.first_36_hours = (body.first_36_hours or "").strip()
    case.daily_routine = (body.daily_routine or "").strip()
    case.nutrition = (body.nutrition or "").strip()
    case.plan_version = (case.plan_version or 0) + 1
    case.updated_at = now

    db.add(
        CareCasePlanVersion(
            care_case_id=case.id,
            version_number=case.plan_version,
            doctor_hospital=case.doctor_hospital,
            first_36_hours=case.first_36_hours,
            daily_routine=case.daily_routine,
            nutrition=case.nutrition,
            edited_by_id=actor.id,
        )
    )

    if case.care_plan_id:
        cp = db.query(CarePlan).filter(CarePlan.id == case.care_plan_id).first()
        if cp:
            cp.plan_json = json.dumps({
                "doctor_hospital": case.doctor_hospital,
                "first_36_hours": case.first_36_hours,
                "daily_routine": case.daily_routine,
                "nutrition": case.nutrition,
                "care_case_number": case.case_number,
            })

    if case.patient_id:
        pat = db.query(Patient).filter(Patient.id == case.patient_id).first()
        if pat and pat.patient_user_id:
            db.add(Notification(user_id=pat.patient_user_id, text="Your care plan (medicines, nutrition, or routine) was updated by VivoQuest."))
        if case.care_plan_id:
            nurse_ids = {
                v.nurse_id
                for v in db.query(Visit).filter(Visit.plan_id == case.care_plan_id, Visit.nurse_id.isnot(None), Visit.status != "CANCELLED").all()
            }
            for nid in nurse_ids:
                db.add(Notification(user_id=nid, text=f"Care plan updated for {case.case_number}. Please check latest medicines & routine."))

    db.commit()
    db.refresh(case)
    log_audit(
        db,
        action="care_case_active_plan_updated",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"version={case.plan_version}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


@router.delete("/admin/care-cases/{case_id}/active-plan")
def admin_delete_active_care_plan(
    case_id: int,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: delete/cancel an active CarePlan from the Patient App while preserving completed visit audit history."""
    case = db.query(CareCase).filter(CareCase.id == case_id).first()
    if not case:
        raise HTTPException(status_code=404, detail="Care case not found")
    if case.status not in ("released", "active"):
        raise HTTPException(
            status_code=409,
            detail=f"Only released or active care plans can be deleted from the app (current status: {case.status}).",
        )

    now = datetime.now(timezone.utc)
    notified_nurses: set[int] = set()
    if case.care_plan_id:
        cp = db.query(CarePlan).filter(CarePlan.id == case.care_plan_id).first()
        if cp:
            cp.status = "CANCELLED"
        open_visits = (
            db.query(Visit)
            .filter(
                Visit.plan_id == case.care_plan_id,
                Visit.status.notin_(("COMPLETED", "CANCELLED")),
            )
            .all()
        )
        for v in open_visits:
            if v.nurse_id:
                notified_nurses.add(v.nurse_id)
            v.status = "CANCELLED"

    case.doctor_hospital = ""
    case.first_36_hours = ""
    case.daily_routine = ""
    case.nutrition = ""
    case.status = "cancelled"
    case.updated_at = now

    if case.patient_id:
        pat = db.query(Patient).filter(Patient.id == case.patient_id).first()
        if pat and pat.patient_user_id:
            db.add(Notification(user_id=pat.patient_user_id, text="Your current care plan was removed by VivoQuest Admin."))
    for nid in notified_nurses:
        db.add(Notification(user_id=nid, text=f"Care plan {case.case_number} was cancelled by Admin."))

    db.commit()
    db.refresh(case)
    log_audit(
        db,
        action="care_case_active_plan_deleted",
        user_id=actor.id,
        resource=f"care_case:{case.id}",
        details=f"case_number={case.case_number}",
        ip_address=_real_ip(request),
    )
    return _serialize_case_detail(case, actor.id, db=db)


@router.get("/patient/care-case")
def patient_get_care_case(
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Return locked waiting-for-payment screen or unlocked care plan & visits for the authenticated patient."""
    patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
    if not patient:
        return {"locked": False, "has_care_case": False}

    case = (
        db.query(CareCase)
        .filter(CareCase.patient_id == patient.id)
        .order_by(CareCase.id.desc())
        .first()
    )
    if not case:
        return {"locked": False, "has_care_case": False}

    if case.status in ("cancelled", "refunded"):
        return {"locked": False, "has_care_case": False, "deleted": True}

    first_name = (user.full_name or case.full_name or "there").strip().split(" ")[0]
    if patient.account_status == "pending_payment" or case.status not in ("released", "active", "completed"):
        active_pay = (
            db.query(CareCasePayment)
            .filter(CareCasePayment.care_case_id == case.id, CareCasePayment.status == "active")
            .order_by(CareCasePayment.id.desc())
            .first()
        )
        return {
            "locked": True,
            "has_care_case": True,
            "status": "pending_payment",
            "patient_first_name": first_name,
            "payment_url": build_public_web_url(f"/pay/{active_pay.link_token}") if active_pay else None,
            "support_phone": "9240299624",
        }

    visits = []
    if case.care_plan_id:
        v_rows = (
            db.query(Visit)
            .filter(Visit.plan_id == case.care_plan_id, Visit.patient_id == patient.id)
            .order_by(Visit.visit_date.asc(), Visit.id.asc())
            .all()
        )
        n_ids = {v.nurse_id for v in v_rows if v.nurse_id}
        nurse_map = {u.id: u.full_name for u in db.query(User).filter(User.id.in_(n_ids)).all()} if n_ids else {}
        for v in v_rows:
            visits.append(
                {
                    "id": v.id,
                    "visit_number": v.visit_number,
                    "visits_in_plan": v.visit_total,
                    "visit_date": v.visit_date,
                    "visit_time": v.visit_time,
                    "status": v.status,
                    "nurse_name": nurse_map.get(v.nurse_id, "Assigned nurse") if v.nurse_id else "To be assigned",
                    "nurse_accepted": v.nurse_accepted,
                    "patient_accepted": v.patient_accepted,
                }
            )

    return {
        "locked": False,
        "has_care_case": True,
        "status": case.status,
        "patient_first_name": first_name,
        "case_number": case.case_number,
        "care_plan_id": case.care_plan_id,
        "doctor_hospital": case.doctor_hospital,
        "first_36_hours": case.first_36_hours,
        "daily_routine": case.daily_routine,
        "nutrition": case.nutrition,
        "visits": visits,
    }


def expire_unanswered_nurse_visits(db: Session) -> int:
    """Return PROPOSED visits where nurse did not accept within decline_window_minutes back to UNASSIGNED."""
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=int(settings.decline_window_minutes or 30))
    stale = (
        db.query(Visit)
        .filter(
            Visit.status == "PROPOSED",
            Visit.nurse_id.isnot(None),
            Visit.nurse_accepted.is_(False),
            Visit.assigned_at.isnot(None),
            Visit.assigned_at <= cutoff,
        )
        .all()
    )
    for v in stale:
        old_nid = v.nurse_id
        v.nurse_id = None
        v.status = "UNASSIGNED"
        v.needs_nurse = True
        v.change_reason = "Nurse did not respond within time limit"
        v.updated_at = datetime.now(timezone.utc)
        log_audit(
            db,
            action="visit_nurse_timeout_unassigned",
            user_id=None,
            resource=f"visit:{v.id}",
            details=f"previous_nurse_id={old_nid}",
        )
    if stale:
        db.commit()
    return len(stale)


def _activation_otp_hmac(key_str: str, otp_code: str) -> str:
    return hmac.new(
        settings.jwt_secret.encode("utf-8"),
        f"activate:{key_str}:{otp_code}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


class PatientOtpRequestBody(BaseModel):
    identifier: str = Field(..., min_length=3, max_length=255)


@router.post("/auth/patient-activation/request-otp")
def patient_activation_request_otp(
    body: PatientOtpRequestBody,
    request: Request,
    db: Session = Depends(get_db),
):
    """Send a single-use OTP to a patient's phone or email for first-time password creation."""
    now = datetime.now(timezone.utc)
    ip = _real_ip(request)
    if not _check_rate_limit(db, f"pat_otp_ip:{ip}", limit=10, window=timedelta(minutes=15), now=now):
        raise HTTPException(status_code=429, detail="Too many OTP requests. Please wait 15 minutes.")

    ident = (body.identifier or "").strip()
    is_email = "@" in ident
    if is_email:
        email_norm = ident.lower()
        usr = (
            db.query(User)
            .join(Role, User.role_id == Role.id)
            .filter(User.email == email_norm, Role.name == "patient", User.is_active.is_(True))
            .first()
        )
        key_str = email_norm
    else:
        phone_norm = _normalize_indian_phone(ident)
        usr = (
            db.query(User)
            .join(Role, User.role_id == Role.id)
            .filter(User.phone == phone_norm, Role.name == "patient", User.is_active.is_(True))
            .first()
        )
        key_str = phone_norm

    if not usr or not (usr.password_hash or "").startswith("!"):
        # Only accounts that have NEVER set a password may use OTP activation
        return {"ok": True, "delivery_channel": "none", "message": "If an account exists, an OTP has been sent."}

    phone_hash = hashlib.sha256((usr.phone or key_str).encode("utf-8")).hexdigest()[:24]
    if not _check_rate_limit(db, f"pat_otp_phone:{phone_hash}", limit=3, window=timedelta(minutes=15), now=now):
        raise HTTPException(status_code=429, detail="Too many OTP requests for this phone. Please wait 15 minutes.")

    ident_hash = hashlib.sha256(key_str.encode("utf-8")).hexdigest()[:24]
    if not _check_rate_limit(db, f"pat_otp_ident:{ident_hash}", limit=3, window=timedelta(minutes=15), now=now):
        raise HTTPException(status_code=429, detail="Too many OTP requests for this account. Please wait 15 minutes.")

    otp_code = f"{secrets.randbelow(900000) + 100000}"
    db.query(PasswordResetOTP).filter(PasswordResetOTP.email == key_str, PasswordResetOTP.used_at.is_(None)).update({"used_at": now})
    db.add(
        PasswordResetOTP(
            email=key_str,
            otp_hmac=_activation_otp_hmac(key_str, otp_code),
            expires_at=now + timedelta(minutes=15),
            attempts=0,
        )
    )
    db.commit()

    channel = "dev_console"
    if is_email:
        if send_password_reset_email(to_email=usr.email, otp_code=otp_code, expires_minutes=15):
            channel = "email"
    else:
        sms_res = get_sms_provider().send_otp(usr.phone or key_str, f"Your VivoQuest verification code is {otp_code}.")
        if sms_res.sent:
            channel = "sms"
        elif usr.email and send_password_reset_email(to_email=usr.email, otp_code=otp_code, expires_minutes=15):
            channel = "email"

    log_audit(
        db,
        action="patient_activation_otp_requested",
        user_id=usr.id,
        resource=f"user:{usr.id}",
        details=f"channel={channel}",
        ip_address=ip,
    )
    return {
        "ok": True,
        "delivery_channel": channel,
        "message": "If an account exists, an OTP has been sent.",
    }


class PatientOtpCompleteBody(BaseModel):
    identifier: str = Field(..., min_length=3, max_length=255)
    otp_code: str = Field(..., min_length=6, max_length=6)
    new_password: str = Field(..., min_length=8, max_length=128)


@router.post("/auth/patient-activation/complete")
def patient_activation_complete(
    body: PatientOtpCompleteBody,
    request: Request,
    db: Session = Depends(get_db),
):
    """Verify OTP, let patient set their own password (no default password), and return JWT."""
    ident = (body.identifier or "").strip()
    is_email = "@" in ident
    key_str = ident.lower() if is_email else _normalize_indian_phone(ident)

    now = datetime.now(timezone.utc)
    entry = (
        db.query(PasswordResetOTP)
        .filter(PasswordResetOTP.email == key_str, PasswordResetOTP.used_at.is_(None))
        .order_by(PasswordResetOTP.id.desc())
        .first()
    )
    if not entry:
        raise HTTPException(status_code=400, detail="Invalid or expired OTP.")
    exp_utc = entry.expires_at if entry.expires_at.tzinfo else entry.expires_at.replace(tzinfo=timezone.utc)
    if exp_utc <= now:
        entry.used_at = now
        db.commit()
        raise HTTPException(status_code=400, detail="OTP has expired.")
    if entry.attempts >= 5:
        entry.used_at = now
        db.commit()
        raise HTTPException(status_code=429, detail="Too many failed attempts. Request a new OTP.")

    expected = _activation_otp_hmac(key_str, body.otp_code.strip())
    if not hmac.compare_digest(entry.otp_hmac, expected):
        entry.attempts += 1
        if entry.attempts >= 5:
            entry.used_at = now
        db.commit()
        raise HTTPException(status_code=400, detail="Invalid OTP code.")

    usr = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(
            (User.email == key_str) if is_email else (User.phone == key_str),
            Role.name == "patient",
            User.is_active.is_(True),
        )
        .first()
    )
    if not usr or not (usr.password_hash or "").startswith("!"):
        raise HTTPException(status_code=403, detail="Account has already set a password. Please sign in normally.")

    entry.used_at = now
    usr.password_hash = hash_password(body.new_password)
    pat = db.query(Patient).filter(Patient.patient_user_id == usr.id).first()
    if pat:
        db.query(CareCase).filter(
            CareCase.patient_id == pat.id,
            CareCase.patient_signed_in_at.is_(None),
        ).update({"patient_signed_in_at": now})

    db.commit()
    token = create_access_token(usr.id, "patient", token_version=usr.token_version)
    log_audit(
        db,
        action="patient_activation_completed",
        user_id=usr.id,
        resource=f"user:{usr.id}",
        details="otp_verified_password_set",
        ip_address=_real_ip(request),
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "role": "patient",
        "user_id": usr.id,
        "full_name": usr.full_name,
    }


class TestEmailBody(BaseModel):
    to_email: str = Field(..., min_length=3, max_length=255)


@router.post("/admin/settings/test-email")
def admin_send_test_email(
    body: TestEmailBody,
    actor: User = Depends(require_roles("admin")),
):
    """Send a test email using server SMTP settings (never exposes SMTP_PASSWORD)."""
    _ = actor
    email_clean = _validate_email(body.to_email)
    sent, detail = send_test_email(email_clean)
    return {"ok": sent, "detail": detail}


class VisitRateCardCreate(BaseModel):
    city: str = Field(..., min_length=2, max_length=64)
    service_type: str = Field(..., pattern="^(nursing|non_nursing)$")
    per_visit_rate_paise: int = Field(..., gt=0, le=5_000_000)
    effective_from: str = Field("", max_length=32)  # ISO date or datetime; defaults to now
    note: str = Field("", max_length=500)


def _serialize_visit_rate_card(r: VisitRateCard) -> dict:
    return {
        "id": r.id,
        "city": r.city,
        "service_type": r.service_type,
        "per_visit_rate_paise": r.per_visit_rate_paise,
        "effective_from": _to_ist_iso(r.effective_from),
        "is_active": r.is_active,
        "note": r.note,
        "created_at": _to_ist_iso(r.created_at),
    }


@router.get("/admin/visit-rate-cards")
def admin_list_visit_rate_cards(
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """List per-visit rate cards by city and service_type with history."""
    _ = actor
    now = datetime.now(timezone.utc)
    rows = db.query(VisitRateCard).order_by(VisitRateCard.effective_from.desc(), VisitRateCard.id.desc()).all()
    current: dict[str, dict[str, dict | None]] = {
        c: {"nursing": None, "non_nursing": None} for c in ALLOWED_CITIES
    }
    for r in rows:
        eff = r.effective_from if r.effective_from.tzinfo else r.effective_from.replace(tzinfo=timezone.utc)
        if r.is_active and eff <= now and r.city in current and current[r.city].get(r.service_type) is None:
            current[r.city][r.service_type] = _serialize_visit_rate_card(r)
    return {
        "current": current,
        "history": [_serialize_visit_rate_card(r) for r in rows],
    }


@router.post("/admin/visit-rate-cards", status_code=status.HTTP_201_CREATED)
def admin_create_visit_rate_card(
    body: VisitRateCardCreate,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Create a per-visit rate card for a city + service_type with start date and audit log."""
    city_clean = next((c for c in ALLOWED_CITIES if c.lower() == body.city.strip().lower()), None)
    if not city_clean:
        raise HTTPException(status_code=422, detail="City must be Mumbai, Thane, or Navi Mumbai.")

    eff_dt = datetime.now(timezone.utc)
    if body.effective_from.strip():
        try:
            s = body.effective_from.strip()
            if len(s) == 10:
                eff_dt = datetime.combine(date.fromisoformat(s), datetime.min.time(), tzinfo=IST).astimezone(timezone.utc)
            else:
                eff_dt = datetime.fromisoformat(s)
                if eff_dt.tzinfo is None:
                    eff_dt = eff_dt.replace(tzinfo=IST)
                eff_dt = eff_dt.astimezone(timezone.utc)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Invalid effective_from date.") from exc

    row = VisitRateCard(
        city=city_clean,
        service_type=body.service_type,
        per_visit_rate_paise=int(body.per_visit_rate_paise),
        effective_from=eff_dt,
        is_active=True,
        note=body.note.strip(),
        created_by=actor.id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    log_audit(
        db,
        action="visit_rate_card_created",
        user_id=actor.id,
        resource=f"visit_rate_card:{row.id}",
        details=f"city={city_clean}, service_type={row.service_type}, paise={row.per_visit_rate_paise}, effective_from={eff_dt.isoformat()}",
        ip_address=_real_ip(request),
    )
    return _serialize_visit_rate_card(row)


ALLOWED_LEGAL_FILES = (
    "consent-text-v1.md",
    "privacy-notice.md",
    "terms.md",
    "retention-policy.md",
)


def _legal_dir() -> Path:
    return Path(__file__).resolve().parents[2] / "docs" / "legal"


def _legal_placeholders_present() -> list[str]:
    """Return filenames in docs/legal/ that still contain placeholder text."""
    found: list[str] = []
    base = _legal_dir()
    for fname in ALLOWED_LEGAL_FILES:
        fpath = base / fname
        if not fpath.is_file():
            found.append(fname)
            continue
        if "replace with the text from the lawyer" in fpath.read_text(encoding="utf-8").lower():
            found.append(fname)
    return found


@router.get("/public/legal/consent")
def public_get_consent_text():
    """Read consent text safely from fixed docs/legal/consent-text-v1.md (no path traversal)."""
    legal_path = _legal_dir() / "consent-text-v1.md"
    fallback = (
        "I agree that VivoQuest may read this document, store it privately and contact me "
        "by call or WhatsApp. If I send it for someone else, I have their permission."
    )
    text_out = fallback
    if legal_path.is_file():
        lines = [ln.strip() for ln in legal_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
        non_placeholder = [ln for ln in lines if not ln.lower().startswith("replace with the text")]
        if non_placeholder:
            text_out = " ".join(non_placeholder)
    return {"version": CONSENT_TEXT_VERSION, "text": text_out}


@router.get("/admin/settings/legal-status")
def admin_get_legal_status(actor: User = Depends(require_roles("admin"))):
    _ = actor
    placeholders = _legal_placeholders_present()
    return {
        "has_placeholders": len(placeholders) > 0,
        "placeholder_files": placeholders,
    }


def cleanup_expired_care_case_documents(db: Session) -> int:
    """Delete CareCaseDocument files & rows past their retention_days and log to AuditLog."""
    now = datetime.now(timezone.utc)
    base_dir = _docs_base_dir().resolve()
    docs = (
        db.query(CareCaseDocument, CareCase)
        .join(CareCase, CareCaseDocument.care_case_id == CareCase.id)
        .all()
    )
    deleted = 0
    for doc, case in docs:
        ret_days = int(getattr(case, "retention_days", 0) or settings.care_case_doc_retention_days or 365)
        up_at = doc.uploaded_at if doc.uploaded_at.tzinfo else doc.uploaded_at.replace(tzinfo=timezone.utc)
        if up_at + timedelta(days=ret_days) <= now:
            abs_path = (base_dir / doc.storage_path).resolve()
            if str(abs_path).startswith(str(base_dir)) and abs_path.is_file():
                try:
                    abs_path.unlink()
                except Exception:
                    pass
            db.delete(doc)
            log_audit(
                db,
                action="care_case_document_retention_deleted",
                user_id=None,
                resource=f"care_case:{case.id}",
                details=f"doc_id={doc.id}, retention_days={ret_days}",
            )
            deleted += 1
    if deleted:
        db.commit()
    return deleted


class RetentionSettingsUpdate(BaseModel):
    document_retention_days: int = Field(..., ge=30, le=3650)
    lead_retention_days: int = Field(..., ge=30, le=3650)


@router.get("/admin/settings/retention")
def admin_get_retention_settings(
    actor: User = Depends(require_roles("admin")),
):
    _ = actor
    return {
        "document_retention_days": settings.care_case_doc_retention_days,
        "lead_retention_days": settings.service_lead_retention_days,
    }


@router.patch("/admin/settings/retention")
def admin_update_retention_settings(
    body: RetentionSettingsUpdate,
    request: Request,
    actor: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    settings.care_case_doc_retention_days = int(body.document_retention_days)
    settings.service_lead_retention_days = int(body.lead_retention_days)
    log_audit(
        db,
        action="retention_settings_updated",
        user_id=actor.id,
        resource="settings:retention",
        details=f"docs={body.document_retention_days}d, leads={body.lead_retention_days}d",
        ip_address=_real_ip(request),
    )
    return {
        "document_retention_days": settings.care_case_doc_retention_days,
        "lead_retention_days": settings.service_lead_retention_days,
    }


@router.get("/admin/care-cases/{case_id}/documents/{doc_id}")
def admin_view_care_case_document(
    case_id: int,
    doc_id: int,
    request: Request,
    t: str = Query(""),
    download: int = Query(0),
    db: Session = Depends(get_db),
):
    """Serve a private CareCase document via short-lived signed token (admin, care_coordinator, doctor)."""
    if not t:
        raise HTTPException(status_code=401, detail="Valid document link required")
    user_id = verify_care_case_doc_token(t, case_id, doc_id)
    if not user_id:
        raise HTTPException(status_code=403, detail="Invalid or expired document link")

    actor = db.query(User).join(Role, User.role_id == Role.id).filter(User.id == user_id, User.is_active.is_(True)).first()
    if not actor or actor.role.name not in ("admin", "care_coordinator", "doctor"):
        raise HTTPException(status_code=403, detail="Access denied")

    doc = (
        db.query(CareCaseDocument)
        .filter(CareCaseDocument.id == doc_id, CareCaseDocument.care_case_id == case_id)
        .first()
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    abs_path = (_docs_base_dir() / doc.storage_path).resolve()
    base_resolved = _docs_base_dir().resolve()
    if not str(abs_path).startswith(str(base_resolved)) or not abs_path.is_file():
        raise HTTPException(status_code=404, detail="Document file missing")

    log_audit(
        db,
        action="care_case_doc_downloaded" if download else "care_case_doc_viewed",
        user_id=actor.id,
        resource=f"care_case_doc:{doc.id}",
        details=f"case_id={case_id}",
        ip_address=_real_ip(request),
    )

    disp = "attachment" if download else "inline"
    safe_fn = re.sub(r'[^A-Za-z0-9._ -]', "_", doc.original_filename or "document")
    return Response(
        content=abs_path.read_bytes(),
        media_type=doc.mime_type,
        headers={
            "Content-Disposition": f'{disp}; filename="{safe_fn}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )

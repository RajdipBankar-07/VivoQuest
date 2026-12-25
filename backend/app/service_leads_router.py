"""Public & admin/care_coordinator service leads endpoints."""

from __future__ import annotations

import csv
from datetime import date, datetime, timedelta, timezone
import hashlib
import io
import ipaddress
import logging
import os
import re
import secrets
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.alerts_service import CLINIC_TZ
from app.auth import log_audit, require_roles
from app.config import settings
from app.database import get_db
from app.models import (
    Notification,
    RateLimitEvent,
    Role,
    ServiceLead,
    ServiceLeadCallLog,
    ServiceLeadSettings,
    User,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["service-leads"])

ALLOWED_CITIES = ("Mumbai", "Thane", "Navi Mumbai")

ALLOWED_SERVICES: dict[str, str] = {
    "elder-care": "Elder care",
    "nursing-care": "Nursing care",
    "physiotherapy": "Physiotherapy",
    "diabetes-care": "Diabetes care",
    "trained-attendants": "Trained attendants",
    "medical-equipment": "Medical equipment",
    "counselling": "Counselling",
}

ALLOWED_TIME_WINDOWS = ("Morning", "Afternoon", "Evening")
ALLOWED_CONTACT_MODES = ("Phone call", "WhatsApp", "Video call")
VALID_LEAD_STATUSES = (
    "new",
    "called",
    "interested",
    "connected_to_provider",
    "app_invited",
    "converted",
    "not_interested",
)
VALID_CALL_OUTCOMES = ("spoke", "no_answer", "call_back_later", "not_interested", "wrong_number")
OPEN_SLA_STATUSES = ("new", "interested")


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


def _csv_safe(val: object) -> str:
    s = str(val if val is not None else "")
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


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


def get_or_create_lead_settings(db: Session) -> ServiceLeadSettings:
    row = db.query(ServiceLeadSettings).filter(ServiceLeadSettings.id == 1).first()
    if not row:
        row = ServiceLeadSettings(
            id=1,
            callback_hours=2,
            work_start_hour=8,
            work_end_hour=20,
            retention_days=180,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def compute_service_lead_due_at(
    now_utc: datetime,
    callback_hours: int = 2,
    work_start_hour: int = 8,
    work_end_hour: int = 20,
) -> tuple[datetime, bool]:
    """Compute SLA due timestamp in UTC from IST working hours.

    Returns (due_at_utc, outside_working_hours).
    """
    if now_utc.tzinfo is None:
        now_utc = now_utc.replace(tzinfo=timezone.utc)
    now_ist = now_utc.astimezone(CLINIC_TZ)
    today_start = now_ist.replace(hour=work_start_hour, minute=0, second=0, microsecond=0)
    today_end = now_ist.replace(hour=work_end_hour, minute=0, second=0, microsecond=0)

    if now_ist < today_start:
        due_ist = today_start + timedelta(hours=callback_hours)
        return due_ist.astimezone(timezone.utc), True

    if now_ist >= today_end:
        tomorrow_start = today_start + timedelta(days=1)
        due_ist = tomorrow_start + timedelta(hours=callback_hours)
        return due_ist.astimezone(timezone.utc), True

    candidate = now_ist + timedelta(hours=callback_hours)
    if candidate <= today_end:
        return candidate.astimezone(timezone.utc), False

    overflow = candidate - today_end
    tomorrow_start = today_start + timedelta(days=1)
    due_ist = tomorrow_start + overflow
    return due_ist.astimezone(timezone.utc), False


def _countdown_state(lead: ServiceLead, now_utc: datetime) -> tuple[str, int]:
    """Return (state, minutes_remaining). Only open uncalled leads can be due_soon/overdue."""
    due = lead.due_at
    if due.tzinfo is None:
        due = due.replace(tzinfo=timezone.utc)
    mins_left = int((due - now_utc).total_seconds() // 60)
    if lead.first_called_at is not None or lead.status not in OPEN_SLA_STATUSES:
        return "done", mins_left
    if mins_left < 0:
        return "overdue", mins_left
    if mins_left <= 30:
        return "due_soon", mins_left
    return "normal", mins_left


def _notify_roles(db: Session, role_names: tuple[str, ...], text_msg: str) -> None:
    users = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(Role.name.in_(list(role_names)), User.is_active.is_(True))
        .all()
    )
    for u in users:
        db.add(Notification(user_id=u.id, text=text_msg))


def _send_admin_lead_email_if_configured(request_number: str, service_name: str, city: str) -> None:
    smtp_host = (getattr(settings, "smtp_host", "") or os.environ.get("SMTP_HOST", "")).strip()
    admin_email = (getattr(settings, "smtp_from_email", "") or os.environ.get("ADMIN_ALERT_EMAIL", "")).strip()
    if not smtp_host or not admin_email:
        return
    try:
        import smtplib
        from email.message import EmailMessage

        msg = EmailMessage()
        msg["Subject"] = f"New VivoQuest Service Lead: {request_number}"
        msg["From"] = admin_email
        msg["To"] = admin_email
        msg.set_content(
            f"New service callback request {request_number} for {service_name} in {city}. "
            "Open the VivoQuest Service Leads console to view details."
        )
        port = int(getattr(settings, "smtp_port", 587) or 587)
        with smtplib.SMTP(smtp_host, port, timeout=5) as server:
            if getattr(settings, "smtp_use_tls", True):
                server.starttls()
            user = getattr(settings, "smtp_user", "")
            pw = getattr(settings, "smtp_password", "")
            if user and pw:
                server.login(user, pw)
            server.send_message(msg)
    except Exception:
        logger.warning("Service lead email notification failed for %s", request_number)


class ServiceLeadCreateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    service_slug: str = Field(..., min_length=2, max_length=64)
    sub_option: str = Field(default="", max_length=32)
    name: str = Field(..., min_length=2, max_length=120)
    phone: str = Field(..., min_length=10, max_length=20)
    city: str = Field(..., min_length=2, max_length=80)
    preferred_date: str = Field(..., min_length=10, max_length=10)
    time_window: Literal["Morning", "Afternoon", "Evening"]
    contact_mode: Literal["Phone call", "WhatsApp", "Video call"]
    consent_agreed: bool
    consent_text_version: str = Field(default="v1-2026-12", max_length=32)
    source_page: str = Field(default="/", max_length=120)
    website: str = Field(default="", max_length=120)  # honeypot


class ServiceLeadUpdateBody(BaseModel):
    status: str | None = None
    assigned_admin_id: int | None = None
    notes: str | None = Field(default=None, max_length=2000)
    provider_team: str | None = Field(default=None, max_length=160)
    provider_slot: str | None = Field(default=None, max_length=120)


class ServiceLeadCallLogBody(BaseModel):
    outcome: Literal["spoke", "no_answer", "call_back_later", "not_interested", "wrong_number"]
    note: str = Field(default="", max_length=1000)
    callback_at: datetime | None = None


class ServiceLeadSettingsBody(BaseModel):
    callback_hours: int = Field(..., ge=1, le=24)
    work_start_hour: int = Field(..., ge=0, le=23)
    work_end_hour: int = Field(..., ge=1, le=24)
    retention_days: int = Field(..., ge=7, le=3650)


@router.post("/public/service-leads", status_code=status.HTTP_201_CREATED)
def create_public_service_lead(
    body: ServiceLeadCreateBody,
    request: Request,
    db: Session = Depends(get_db),
):
    """Public endpoint to create a homecare service callback lead (no health data)."""
    if (body.website or "").strip():
        return {
            "ok": True,
            "request_number": "VQ-SL-00000000-0000",
            "outside_working_hours": False,
            "promise_text": "We will call you within 2 hours (8 am to 8 pm).",
        }

    if not body.consent_agreed:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Consent is required before submitting your request.",
        )

    slug = body.service_slug.strip().lower()
    if slug not in ALLOWED_SERVICES:
        raise HTTPException(status_code=422, detail="Unsupported service selected.")
    service_name = ALLOWED_SERVICES[slug]

    sub_opt = (body.sub_option or "").strip()
    if slug == "nursing-care" and sub_opt and sub_opt not in ("Nursing", "Non-nursing"):
        raise HTTPException(status_code=422, detail="Invalid nursing care option.")

    city_clean = body.city.strip()
    if city_clean not in ALLOWED_CITIES:
        raise HTTPException(
            status_code=422,
            detail=f"Service is currently available in: {', '.join(ALLOWED_CITIES)}.",
        )

    name_clean = body.name.strip()
    if len(name_clean) < 2:
        raise HTTPException(status_code=422, detail="Please enter your name.")

    phone_clean = _normalize_indian_phone(body.phone)

    now_utc = datetime.now(timezone.utc)
    now_ist = now_utc.astimezone(CLINIC_TZ)
    try:
        pref_date = date.fromisoformat(body.preferred_date.strip())
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid preferred date.")
    if pref_date < now_ist.date():
        raise HTTPException(status_code=422, detail="Preferred date must be today or later.")

    ip_addr = _real_ip(request)
    if not _check_rate_limit(db, f"service_lead:ip:{ip_addr}", 5, timedelta(hours=1), now_utc):
        raise HTTPException(status_code=429, detail="Too many requests from this network. Please try again later.")

    phone_hash = hashlib.sha256(phone_clean.encode("utf-8")).hexdigest()[:24]
    if not _check_rate_limit(db, f"service_lead:phone:{phone_hash}", 5, timedelta(hours=1), now_utc):
        raise HTTPException(status_code=429, detail="Too many requests for this mobile number. Please try again later.")

    # Block duplicate active requests for the same mobile number + same service
    # (Users can still request a different service, or re-book once completed/cancelled)
    existing_active = (
        db.query(ServiceLead)
        .filter(
            ServiceLead.service_slug == slug,
            ServiceLead.phone == phone_clean,
            ServiceLead.status.notin_(("converted", "not_interested")),
        )
        .first()
    )
    if existing_active:
        raise HTTPException(
            status_code=409,
            detail=f"You already have an active {service_name} request ({existing_active.request_number}). Our care team will contact you shortly, or you can choose a different service.",
        )

    cfg = get_or_create_lead_settings(db)
    due_at_utc, outside_hours = compute_service_lead_due_at(
        now_utc,
        callback_hours=cfg.callback_hours,
        work_start_hour=cfg.work_start_hour,
        work_end_hour=cfg.work_end_hour,
    )

    req_number = f"VQ-SL-{now_ist.strftime('%Y%m%d')}-{secrets.token_hex(2).upper()}"
    lead = ServiceLead(
        request_number=req_number,
        service_slug=slug,
        service_name=service_name,
        sub_option=sub_opt,
        name=name_clean[:120],
        phone=phone_clean,
        city=city_clean,
        preferred_date=pref_date.isoformat(),
        time_window=body.time_window,
        contact_mode=body.contact_mode,
        consent_agreed=True,
        consent_text_version=(body.consent_text_version or "v1-2026-12")[:32],
        consent_at=now_utc,
        source_page=(body.source_page or "/")[:120],
        status="new",
        due_at=due_at_utc,
        ip_address=ip_addr[:64],
    )
    db.add(lead)
    db.flush()

    _notify_roles(
        db,
        ("admin", "care_coordinator"),
        f"New service lead {req_number}: {service_name} in {city_clean}.",
    )
    db.commit()
    db.refresh(lead)

    _send_admin_lead_email_if_configured(req_number, service_name, city_clean)

    promise_text = (
        "We will call you tomorrow morning."
        if outside_hours
        else f"We will call you within {cfg.callback_hours} hours ({cfg.work_start_hour} am to {cfg.work_end_hour - 12 if cfg.work_end_hour > 12 else cfg.work_end_hour} pm)."
    )
    return {
        "ok": True,
        "id": lead.id,
        "request_number": lead.request_number,
        "due_at": due_at_utc.isoformat(),
        "outside_working_hours": outside_hours,
        "promise_text": promise_text,
    }


def _sync_lead_sla_notifications(db: Session, now_utc: datetime) -> None:
    """Create bell notifications when open leads reach 30-min warning or overdue."""
    open_leads = (
        db.query(ServiceLead)
        .filter(
            ServiceLead.first_called_at.is_(None),
            ServiceLead.status.in_(list(OPEN_SLA_STATUSES)),
        )
        .all()
    )
    changed = False
    for lead in open_leads:
        due = lead.due_at if lead.due_at.tzinfo else lead.due_at.replace(tzinfo=timezone.utc)
        mins_left = (due - now_utc).total_seconds() / 60.0
        if mins_left < 0 and not lead.overdue_notified:
            lead.overdue_notified = True
            _notify_roles(
                db,
                ("admin", "care_coordinator"),
                f"Overdue service lead {lead.request_number} ({lead.service_name}, {lead.city}).",
            )
            changed = True
        elif 0 <= mins_left <= 30 and not lead.due_soon_notified:
            lead.due_soon_notified = True
            _notify_roles(
                db,
                ("care_coordinator",),
                f"Service lead {lead.request_number} is due within 30 minutes.",
            )
            changed = True
    if changed:
        db.commit()


def _serialize_lead(lead: ServiceLead, now_utc: datetime, user_names: dict[int, str], call_counts: dict[int, int]) -> dict:
    state, mins_left = _countdown_state(lead, now_utc)
    return {
        "id": lead.id,
        "request_number": lead.request_number,
        "service_slug": lead.service_slug,
        "service_name": lead.service_name,
        "sub_option": lead.sub_option,
        "name": lead.name,
        "phone": lead.phone,
        "city": lead.city,
        "preferred_date": lead.preferred_date,
        "time_window": lead.time_window,
        "contact_mode": lead.contact_mode,
        "consent_text_version": lead.consent_text_version,
        "consent_at": lead.consent_at.isoformat() if lead.consent_at else None,
        "source_page": lead.source_page,
        "status": lead.status,
        "assigned_admin_id": lead.assigned_admin_id,
        "assigned_admin_name": user_names.get(lead.assigned_admin_id) if lead.assigned_admin_id else None,
        "notes": lead.notes,
        "due_at": lead.due_at.isoformat() if lead.due_at else None,
        "countdown_state": state,
        "minutes_remaining": mins_left,
        "first_called_at": lead.first_called_at.isoformat() if lead.first_called_at else None,
        "provider_team": lead.provider_team,
        "provider_slot": lead.provider_slot,
        "connected_at": lead.connected_at.isoformat() if lead.connected_at else None,
        "callback_reminder_at": lead.callback_reminder_at.isoformat() if lead.callback_reminder_at else None,
        "call_logs_count": call_counts.get(lead.id, 0),
        "created_at": lead.created_at.isoformat() if lead.created_at else None,
    }


@router.get("/admin/service-leads/settings")
def get_service_lead_settings(
    _actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    cfg = get_or_create_lead_settings(db)
    return {
        "callback_hours": cfg.callback_hours,
        "work_start_hour": cfg.work_start_hour,
        "work_end_hour": cfg.work_end_hour,
        "retention_days": cfg.retention_days,
        "allowed_cities": list(ALLOWED_CITIES),
    }


@router.put("/admin/service-leads/settings")
def update_service_lead_settings(
    body: ServiceLeadSettingsBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if body.work_end_hour <= body.work_start_hour:
        raise HTTPException(status_code=422, detail="Working hours end must be after start.")
    cfg = get_or_create_lead_settings(db)
    cfg.callback_hours = body.callback_hours
    cfg.work_start_hour = body.work_start_hour
    cfg.work_end_hour = body.work_end_hour
    cfg.retention_days = body.retention_days
    db.commit()
    log_audit(
        db,
        action="service_lead_settings_updated",
        user_id=admin.id,
        resource="service_lead_settings:1",
        details=f"callback={body.callback_hours}h work={body.work_start_hour}-{body.work_end_hour} retention={body.retention_days}d",
        ip_address=_real_ip(request),
    )
    return {
        "ok": True,
        "callback_hours": cfg.callback_hours,
        "work_start_hour": cfg.work_start_hour,
        "work_end_hour": cfg.work_end_hour,
        "retention_days": cfg.retention_days,
    }


@router.get("/admin/service-leads")
def list_service_leads(
    service: str | None = Query(default=None),
    city: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    preferred_date: str | None = Query(default=None, alias="date"),
    assigned_to: int | None = Query(default=None),
    due_filter: Literal["all", "due_soon", "overdue"] = Query(default="all"),
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    now_utc = datetime.now(timezone.utc)
    _sync_lead_sla_notifications(db, now_utc)

    query = db.query(ServiceLead)
    if service and service != "all":
        query = query.filter(ServiceLead.service_slug == service)
    if city and city != "all":
        query = query.filter(ServiceLead.city == city)
    if status_filter and status_filter != "all":
        query = query.filter(ServiceLead.status == status_filter)
    if preferred_date:
        query = query.filter(ServiceLead.preferred_date == preferred_date)
    if assigned_to is not None:
        query = query.filter(ServiceLead.assigned_admin_id == assigned_to)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(
            or_(
                ServiceLead.name.ilike(like),
                ServiceLead.request_number.ilike(like),
                ServiceLead.service_name.ilike(like),
                ServiceLead.city.ilike(like),
            )
        )

    if due_filter == "overdue":
        query = query.filter(
            ServiceLead.first_called_at.is_(None),
            ServiceLead.status.in_(list(OPEN_SLA_STATUSES)),
            ServiceLead.due_at < now_utc,
        )
    elif due_filter == "due_soon":
        soon_cutoff = now_utc + timedelta(minutes=30)
        query = query.filter(
            ServiceLead.first_called_at.is_(None),
            ServiceLead.status.in_(list(OPEN_SLA_STATUSES)),
            ServiceLead.due_at >= now_utc,
            ServiceLead.due_at <= soon_cutoff,
        )

    total = query.count()
    rows = query.order_by(ServiceLead.due_at.asc(), ServiceLead.id.desc()).offset(offset).limit(limit).all()

    uids = {r.assigned_admin_id for r in rows if r.assigned_admin_id}
    user_names = (
        {u.id: u.full_name for u in db.query(User).filter(User.id.in_(list(uids))).all()}
        if uids
        else {}
    )
    lead_ids = [r.id for r in rows]
    call_counts = (
        dict(
            db.query(ServiceLeadCallLog.lead_id, func.count(ServiceLeadCallLog.id))
            .filter(ServiceLeadCallLog.lead_id.in_(lead_ids))
            .group_by(ServiceLeadCallLog.lead_id)
            .all()
        )
        if lead_ids
        else {}
    )

    overdue_count = (
        db.query(ServiceLead)
        .filter(
            ServiceLead.first_called_at.is_(None),
            ServiceLead.status.in_(list(OPEN_SLA_STATUSES)),
            ServiceLead.due_at < now_utc,
        )
        .count()
    )
    due_soon_count = (
        db.query(ServiceLead)
        .filter(
            ServiceLead.first_called_at.is_(None),
            ServiceLead.status.in_(list(OPEN_SLA_STATUSES)),
            ServiceLead.due_at >= now_utc,
            ServiceLead.due_at <= now_utc + timedelta(minutes=30),
        )
        .count()
    )
    new_count = db.query(ServiceLead).filter(ServiceLead.status == "new").count()

    # Coordinator/admin list for assignment dropdown
    staff_users = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(Role.name.in_(["admin", "care_coordinator"]), User.is_active.is_(True))
        .order_by(User.full_name.asc())
        .all()
    )

    return {
        "total": total,
        "summary": {
            "overdue": overdue_count,
            "due_soon": due_soon_count,
            "new": new_count,
        },
        "assignees": [{"id": u.id, "full_name": u.full_name, "role": u.role.name} for u in staff_users],
        "items": [_serialize_lead(r, now_utc, user_names, call_counts) for r in rows],
    }


@router.get("/admin/service-leads/export-csv")
def export_service_leads_csv(
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    rows = db.query(ServiceLead).order_by(ServiceLead.created_at.desc(), ServiceLead.id.desc()).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Request Number",
            "Service",
            "Option",
            "Name",
            "Phone",
            "City",
            "Preferred Date",
            "Time Window",
            "Contact Mode",
            "Status",
            "Due At (IST)",
            "Created At (IST)",
        ]
    )
    for r in rows:
        writer.writerow(
            [
                _csv_safe(r.request_number),
                _csv_safe(r.service_name),
                _csv_safe(r.sub_option),
                _csv_safe(r.name),
                _csv_safe(r.phone),
                _csv_safe(r.city),
                _csv_safe(r.preferred_date),
                _csv_safe(r.time_window),
                _csv_safe(r.contact_mode),
                _csv_safe(r.status),
                r.due_at.astimezone(CLINIC_TZ).isoformat() if r.due_at else "",
                r.created_at.astimezone(CLINIC_TZ).isoformat() if r.created_at else "",
            ]
        )
    log_audit(
        db,
        action="service_leads_exported",
        user_id=actor.id,
        resource="service_leads",
        details=f"exported {len(rows)} rows",
        ip_address=_real_ip(request),
    )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=service_leads.csv"},
    )


@router.get("/admin/service-leads/{lead_id}")
def get_service_lead_detail(
    lead_id: int,
    _actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    lead = db.query(ServiceLead).filter(ServiceLead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Service lead not found")
    logs = (
        db.query(ServiceLeadCallLog)
        .filter(ServiceLeadCallLog.lead_id == lead_id)
        .order_by(ServiceLeadCallLog.created_at.desc(), ServiceLeadCallLog.id.desc())
        .all()
    )
    uids = {l.called_by_id for l in logs}
    if lead.assigned_admin_id:
        uids.add(lead.assigned_admin_id)
    user_names = (
        {u.id: u.full_name for u in db.query(User).filter(User.id.in_(list(uids))).all()}
        if uids
        else {}
    )
    now_utc = datetime.now(timezone.utc)
    return {
        "lead": _serialize_lead(lead, now_utc, user_names, {lead.id: len(logs)}),
        "call_logs": [
            {
                "id": l.id,
                "called_by_id": l.called_by_id,
                "called_by_name": user_names.get(l.called_by_id, "Coordinator"),
                "outcome": l.outcome,
                "note": l.note,
                "callback_at": l.callback_at.isoformat() if l.callback_at else None,
                "created_at": l.created_at.isoformat() if l.created_at else None,
            }
            for l in logs
        ],
    }


@router.post("/admin/service-leads/{lead_id}/tap-phone")
def log_service_lead_phone_tap(
    lead_id: int,
    request: Request,
    channel: Literal["view", "call", "whatsapp"] = Query(default="call"),
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    """Audit every view or tap on a lead's phone number (never logs the number itself)."""
    lead = db.query(ServiceLead).filter(ServiceLead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Service lead not found")
    log_audit(
        db,
        action="service_lead_phone_viewed",
        user_id=actor.id,
        resource=f"service_lead:{lead.request_number}",
        details=f"channel={channel}",
        ip_address=_real_ip(request),
    )
    return {"ok": True}


@router.post("/admin/service-leads/{lead_id}/call-log")
def add_service_lead_call_log(
    lead_id: int,
    body: ServiceLeadCallLogBody,
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    lead = db.query(ServiceLead).filter(ServiceLead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Service lead not found")

    now_utc = datetime.now(timezone.utc)
    entry = ServiceLeadCallLog(
        lead_id=lead.id,
        called_by_id=actor.id,
        outcome=body.outcome,
        note=(body.note or "").strip()[:1000],
        callback_at=body.callback_at,
    )
    db.add(entry)
    if lead.first_called_at is None:
        lead.first_called_at = now_utc
    if lead.status == "new":
        lead.status = "not_interested" if body.outcome == "not_interested" else "called"
    elif body.outcome == "not_interested":
        lead.status = "not_interested"

    if body.outcome == "call_back_later" and body.callback_at is not None:
        lead.callback_reminder_at = body.callback_at
        cb_ist = body.callback_at.astimezone(CLINIC_TZ).strftime("%d %b, %I:%M %p IST")
        db.add(
            Notification(
                user_id=actor.id,
                text=f"Callback reminder for {lead.request_number} ({lead.service_name}) at {cb_ist}.",
            )
        )

    db.commit()
    log_audit(
        db,
        action="service_lead_call_logged",
        user_id=actor.id,
        resource=f"service_lead:{lead.request_number}",
        details=f"outcome={body.outcome}",
        ip_address=_real_ip(request),
    )
    return {"ok": True, "id": entry.id, "lead_status": lead.status}


@router.patch("/admin/service-leads/{lead_id}")
def update_service_lead(
    lead_id: int,
    body: ServiceLeadUpdateBody,
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    lead = db.query(ServiceLead).filter(ServiceLead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Service lead not found")

    changes: list[str] = []
    if body.status is not None:
        if body.status not in VALID_LEAD_STATUSES:
            raise HTTPException(status_code=422, detail="Invalid lead status")
        if lead.status != body.status:
            changes.append(f"status:{lead.status}->{body.status}")
            lead.status = body.status

    if body.assigned_admin_id is not None:
        lead.assigned_admin_id = body.assigned_admin_id
        changes.append(f"assigned_to:{body.assigned_admin_id}")

    if body.notes is not None:
        lead.notes = body.notes.strip()[:2000]
        changes.append("notes_updated")

    if body.provider_team is not None and body.provider_team.strip():
        lead.provider_team = body.provider_team.strip()[:160]
        lead.provider_slot = (body.provider_slot or "").strip()[:120]
        lead.connected_at = datetime.now(timezone.utc)
        lead.connected_by_id = actor.id
        lead.status = "connected_to_provider"
        changes.append(f"connected_to:{lead.provider_team}")

    db.commit()
    log_audit(
        db,
        action="service_lead_updated",
        user_id=actor.id,
        resource=f"service_lead:{lead.request_number}",
        details=", ".join(changes) or "updated",
        ip_address=_real_ip(request),
    )
    return {"ok": True, "status": lead.status}


@router.post("/admin/service-leads/{lead_id}/app-invite")
def send_service_lead_app_invite(
    lead_id: int,
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    lead = db.query(ServiceLead).filter(ServiceLead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Service lead not found")
    lead.status = "app_invited"
    db.commit()
    log_audit(
        db,
        action="service_lead_app_invited",
        user_id=actor.id,
        resource=f"service_lead:{lead.request_number}",
        details="marked app_invited",
        ip_address=_real_ip(request),
    )
    return {
        "ok": True,
        "status": lead.status,
        "invite_path": "/get-app",
        "invite_message": (
            f"Hi {lead.name}, thank you for choosing VivoQuest {lead.service_name}. "
            "You can download the VivoQuest app to track visits and reports."
        ),
    }


@router.delete("/admin/service-leads/{lead_id}")
def delete_service_lead(
    lead_id: int,
    request: Request,
    actor: User = Depends(require_roles("admin", "care_coordinator")),
    db: Session = Depends(get_db),
):
    lead = db.query(ServiceLead).filter(ServiceLead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Service lead not found")
    req_num = lead.request_number
    db.delete(lead)
    db.commit()
    log_audit(
        db,
        action="service_lead_deleted",
        user_id=actor.id,
        resource=f"service_lead:{req_num}",
        details=f"deleted lead {req_num}",
        ip_address=_real_ip(request),
    )
    return {"ok": True, "id": lead_id}

"""Phase C: Broadcast auto-matching, first-accept-wins, reminders, and deadline auto-refund."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Callable

import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.alerts_service import CLINIC_TZ
from app.config import settings
from app.models import (
    AuditLog,
    CareRequest,
    ExtraCareMatchingConfig,
    ExtraCarePayment,
    FamilyConsent,
    Notification,
    NurseProfile,
    Patient,
    PatientLocation,
    PlatformFeeConfig,
    Role,
    StaffOffer,
    User,
    Visit,
    VisitAssignmentHistory,
)
from app.push_service import send_push_to_user
from app.replacement_engine import COVER_TRAVEL_BUFFER_MINUTES, _haversine_km, get_patient_meta, notify_admins
from app.schedule_util import (
    TERMINAL_VISIT_STATUSES,
    compute_visit_window_utc,
    find_nurse_conflict,
    find_nurse_unavailability_conflict,
)


def get_matching_config(db: Session) -> ExtraCareMatchingConfig:
    cfg = db.query(ExtraCareMatchingConfig).order_by(ExtraCareMatchingConfig.id.desc()).first()
    if cfg:
        return cfg
    cfg = ExtraCareMatchingConfig(
        matching_deadline_hours=20,
        reminder_after_minutes=120,
        max_reminders=2,
        service_areas_json='["Mumbai"]',
        staff_response_timeout_minutes=30,
        max_hours_per_request=24,
        max_days_per_request=30,
    )
    db.add(cfg)
    db.flush()
    return cfg


UNIFIED_STAGES = (
    "requested",
    "quote_sent",
    "awaiting_payment",
    "paid",
    "assigned",
    "accepted",
    "in_progress",
    "completed",
    "cancelled",
    "refunded",
    "unmatched",
)

ALLOWED_STAGE_TRANSITIONS: dict[str, set[str]] = {
    "requested": {"quote_sent", "awaiting_payment", "cancelled"},
    "quote_sent": {"awaiting_payment", "cancelled"},
    "awaiting_payment": {"paid", "cancelled"},
    "paid": {"assigned", "accepted", "unmatched", "cancelled", "refunded"},
    "unmatched": {"paid", "assigned", "cancelled", "refunded"},
    "assigned": {"accepted", "paid", "assigned", "cancelled", "refunded"},
    "accepted": {"in_progress", "paid", "assigned", "cancelled", "refunded"},
    "in_progress": {"completed", "cancelled"},
    "completed": set(),
    "cancelled": {"refunded"},
    "refunded": set(),
}


def map_care_request_stage(db: Session, cr: CareRequest) -> str:
    """Map existing CareRequest.status / payment_status / Visit.status to the unified stage."""
    st = (cr.status or "").strip().lower()
    pay_st = (getattr(cr, "payment_status", "none") or "none").strip().lower()
    if st in ("sent", "in_review"):
        return "requested"
    if st == "price_offered":
        return "quote_sent"
    if st in ("agreed", "patient_agreed", "awaiting_payment"):
        if pay_st == "paid":
            return "paid"
        return "awaiting_payment"
    if st == "refunded" or pay_st == "refunded":
        return "refunded"
    if st in ("cancelled", "declined"):
        return "cancelled"
    if st == "unmatched":
        return "unmatched"
    if st in ("paid", "matching"):
        return "paid"
    if st == "assigned":
        return "assigned"
    if st == "completed":
        return "completed"
    if st == "in_progress":
        return "in_progress"
    if st in ("accepted", "confirmed", "assigned_confirmed"):
        # Check linked visits to see if in_progress or completed
        try:
            visit_ids = json.loads(cr.confirmed_visit_ids_json or "[]")
        except Exception:
            visit_ids = []
        if visit_ids:
            v_statuses = [
                (r[0] or "").upper()
                for r in db.query(Visit.status).filter(Visit.id.in_(visit_ids)).all()
            ]
            if v_statuses and all(vs == "COMPLETED" for vs in v_statuses):
                return "completed"
            if any(vs in ("IN_PROGRESS", "ARRIVED", "ON_THE_WAY") for vs in v_statuses):
                return "in_progress"
        return "accepted"
    return "requested"


def validate_care_request_transition(current_stage: str, target_stage: str) -> None:
    allowed = ALLOWED_STAGE_TRANSITIONS.get(current_stage, set())
    if target_stage not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot change status from {current_stage} to {target_stage}",
        )


def _short_staff_name(full_name: str | None) -> str:
    parts = [p for p in (full_name or "").strip().split() if p]
    if not parts:
        return "Staff"
    if len(parts) == 1:
        return parts[0]
    return f"{parts[0]} {parts[1][0].upper()}."


def notify_patient_and_family_safe(
    db: Session,
    patient_id: int,
    in_app_text: str,
    push_title: str,
    push_body: str,
    care_request_id: int,
) -> None:
    """Create deduplicated in-app Notifications and send lock-screen-safe push to patient + linked family."""
    target_user_ids: list[int] = []
    pat = db.query(Patient).filter(Patient.id == patient_id).first()
    if pat and pat.patient_user_id:
        target_user_ids.append(pat.patient_user_id)
    fam_rows = (
        db.query(FamilyConsent.family_user_id)
        .filter(
            FamilyConsent.patient_id == patient_id,
            FamilyConsent.is_active.is_(True),
        )
        .all()
    )
    for (fid,) in fam_rows:
        if fid and fid not in target_user_ids:
            target_user_ids.append(fid)

    for uid in target_user_ids:
        db.add(Notification(user_id=uid, text=in_app_text))
    db.flush()
    for uid in target_user_ids:
        send_push_to_user(
            db,
            uid,
            push_title,
            push_body,
            data={"type": "extra_care_job", "care_request_id": care_request_id},
        )


def get_configured_service_areas(cfg: ExtraCareMatchingConfig) -> list[str]:
    try:
        raw = json.loads(cfg.service_areas_json or "[]")
        if isinstance(raw, list):
            return [str(x).strip() for x in raw if str(x).strip()]
    except Exception:
        pass
    return ["Mumbai"]


def compute_staff_amount_paise(db: Session, staff_type: str, patient_price_paise: int) -> tuple[int | None, int]:
    """Return (platform_fee_percent, staff_amount_paise) using integer paise math."""
    now = datetime.now(timezone.utc)
    fee_cfg = (
        db.query(PlatformFeeConfig)
        .filter(
            PlatformFeeConfig.staff_type == (staff_type or "nursing"),
            PlatformFeeConfig.effective_from <= now,
        )
        .order_by(PlatformFeeConfig.effective_from.desc(), PlatformFeeConfig.id.desc())
        .first()
    )
    if not fee_cfg:
        return None, patient_price_paise
    fee_pct = int(fee_cfg.fee_percent)
    fee_paise = (patient_price_paise * fee_pct) // 100
    return fee_pct, max(0, patient_price_paise - fee_paise)


def _request_window_utc(cr: CareRequest) -> tuple[datetime, datetime, int]:
    """Compute (start_utc, end_utc, duration_minutes) for a CareRequest."""
    dur_val = int(getattr(cr, "duration_value", 2) or 2)
    dur_unit = (getattr(cr, "duration_unit", "hours") or "hours").lower()
    if dur_unit == "24h":
        dur_mins = 24 * 60
    elif dur_unit == "days":
        hpd = int(getattr(cr, "hours_per_day", 8) or 8)
        dur_mins = max(60, hpd * 60)
    else:
        dur_mins = max(60, dur_val * 60)
    start_time_str = getattr(cr, "start_time", None) or ("09:00 AM" if dur_unit == "days" else "10:00 AM")
    start_utc, end_utc, _ = compute_visit_window_utc(cr.start_date, start_time_str, dur_mins)
    return start_utc, end_utc, dur_mins


def _staff_serves_patient_location(
    profile: NurseProfile,
    pat_loc: PatientLocation | None,
    pat_address: str,
    service_areas: list[str],
) -> bool:
    """Match using PatientLocation (home_lat/home_lng/label), care address, NurseProfile (city/service_zones/home_lat/home_lng), and Admin service_areas."""
    dist_km = 9999.0
    if pat_loc and profile.home_lat is not None and profile.home_lng is not None:
        dist_km = _haversine_km(pat_loc.home_lat, pat_loc.home_lng, profile.home_lat, profile.home_lng)

    pat_label = pat_loc.label if (pat_loc and isinstance(pat_loc.label, str)) else ""
    pat_addr_str = pat_address if isinstance(pat_address, str) else ""
    pat_text = " ".join(
        t for t in [pat_label, pat_addr_str] if t
    ).lower()

    # Check Admin-configured service areas if patient has text location
    if service_areas and pat_text:
        if not any(sa.lower() in pat_text for sa in service_areas):
            # Allow only if coordinates are within 35km of staff
            if dist_km > 35.0:
                return False

    area_tokens = [
        (z or "").strip().lower()
        for z in ([profile.city] + list(profile.service_zones or []))
        if (z or "").strip()
    ]
    if area_tokens and pat_text:
        if any(tok in pat_text for tok in area_tokens):
            return True
        return dist_km <= 35.0
    if pat_loc and profile.home_lat is not None and profile.home_lng is not None:
        return dist_km <= 35.0
    # Unknown or empty patient location/address must not make nurses from other cities eligible
    return False


def select_eligible_candidates(
    db: Session,
    cr: CareRequest,
    *,
    require_verified: bool = True,
    staff_type_override: str | None = None,
    include_busy: bool = False,
) -> list[tuple[User, NurseProfile]]:
    """Return active staff eligible for this CareRequest (optionally including busy/unverified for Admin view)."""
    nurse_role = db.query(Role).filter(Role.name == "nurse").first()
    if not nurse_role:
        return []

    cfg = get_matching_config(db)
    service_areas = get_configured_service_areas(cfg)

    ov = (staff_type_override or "").strip().lower()
    req_staff_type = (getattr(cr, "staff_type", None) or "nursing").strip().lower() if ov in ("", "match") else ov
    req_gender = (getattr(cr, "gender_preference", None) or "").strip().lower()
    if (cr.care_type or "").upper() == "CHECKUP_VISIT" or req_gender in ("", "any", "no_preference"):
        req_gender = ""

    start_utc, end_utc, _ = _request_window_utc(cr)
    end_buf_utc = end_utc + timedelta(minutes=COVER_TRAVEL_BUFFER_MINUTES)

    pat = db.query(Patient).filter(Patient.id == cr.patient_id).first()
    pat_loc = db.query(PatientLocation).filter(PatientLocation.patient_id == cr.patient_id).first()
    _, pat_meta_addr = get_patient_meta(pat) if pat else ("", "")
    pat_address = " ".join(
        t.strip()
        for t in [
            pat_meta_addr if isinstance(pat_meta_addr, str) else "",
            getattr(pat, "city", "") or "" if pat else "",
            getattr(pat, "service_zone", "") or "" if pat else "",
            getattr(cr, "service_area", "") or "",
        ]
        if isinstance(t, str) and t.strip()
    )

    q = (
        db.query(User, NurseProfile)
        .join(NurseProfile, NurseProfile.nurse_id == User.id)
        .filter(
            User.role_id == nurse_role.id,
            User.is_active.is_(True),
            NurseProfile.is_active.is_(True),
        )
    )
    if req_staff_type != "all":
        q = q.filter(NurseProfile.staff_type == req_staff_type)
    if require_verified:
        q = q.filter(NurseProfile.id_verification_status == "VERIFIED")
    rows = q.all()

    eligible: list[tuple[User, NurseProfile]] = []
    for u, prof in rows:
        if req_gender and (prof.gender or "").strip().lower() != req_gender:
            continue
        if not include_busy:
            if find_nurse_unavailability_conflict(db, u.id, start_utc, end_buf_utc):
                continue
            v_conf, _ = find_nurse_conflict(db, u.id, start_utc, end_buf_utc, exclude_care_request_id=cr.id)
            if v_conf:
                continue
        if not _staff_serves_patient_location(prof, pat_loc, pat_address, service_areas):
            continue
        eligible.append((u, prof))
    return eligible


def get_matching_staff_for_care_request(
    db: Session,
    cr: CareRequest,
    *,
    sort_by: str = "nearest",
    free_only: bool = False,
    q: str = "",
    staff_type: str = "",
    availability: str = "all",
) -> list[dict]:
    """Return safe, nearest-sorted staff matching area, with role & availability filters (never hiding busy staff by default)."""
    candidates = select_eligible_candidates(
        db,
        cr,
        require_verified=False,
        staff_type_override=staff_type or None,
        include_busy=True,
    )
    pat_loc = db.query(PatientLocation).filter(PatientLocation.patient_id == cr.patient_id).first()
    start_utc, end_utc, _ = _request_window_utc(cr)
    end_buf_utc = end_utc + timedelta(minutes=COVER_TRAVEL_BUFFER_MINUTES)
    start_ist = start_utc.astimezone(CLINIC_TZ)
    end_ist = end_utc.astimezone(CLINIC_TZ)
    window_label = f"Free {start_ist.strftime('%I:%M %p').lstrip('0')}–{end_ist.strftime('%I:%M %p').lstrip('0')}"
    q_low = (q or "").strip().lower()
    target_date = (cr.start_date or "").strip()

    results: list[dict] = []
    for u, prof in candidates:
        if q_low and q_low not in (u.full_name or "").lower():
            continue
        dist_km: float | None = None
        if pat_loc and prof.home_lat is not None and prof.home_lng is not None:
            dist_km = round(_haversine_km(pat_loc.home_lat, pat_loc.home_lng, prof.home_lat, prof.home_lng), 1)
        # Check if staff is currently in an active visit right now
        active_now = (
            db.query(Visit)
            .filter(
                Visit.nurse_id == u.id,
                Visit.status.in_(("ON_THE_WAY", "ARRIVED", "IN_PROGRESS")),
            )
            .first()
        )
        is_free_now = active_now is None

        unavail = find_nurse_unavailability_conflict(db, u.id, start_utc, end_buf_utc)
        v_conf, cr_conf = find_nurse_conflict(db, u.id, start_utc, end_buf_utc, exclude_care_request_id=cr.id)
        is_free_for_request = unavail is None and v_conf is None and cr_conf is None

        busy_reason = ""
        if unavail is not None:
            busy_reason = "On leave / unavailable"
        elif v_conf is not None:
            busy_reason = f"Visit at {v_conf.visit_time or 'this time'}"
        elif cr_conf is not None:
            busy_reason = f"Care job at {cr_conf.start_time or 'this time'}"
        elif not is_free_now:
            busy_reason = f"In visit now ({active_now.status.replace('_', ' ').title()})"

        date_visit_count = 0
        if target_date:
            date_visit_count = (
                db.query(Visit.id)
                .filter(
                    Visit.nurse_id == u.id,
                    Visit.visit_date == target_date,
                    Visit.status != "CANCELLED",
                )
                .count()
            )

        avail_mode = (availability or "all").strip().lower()
        if avail_mode == "free_at_time" and not is_free_for_request:
            continue
        if avail_mode == "free_now" and not is_free_now:
            continue
        if avail_mode == "busy" and (is_free_for_request and is_free_now):
            continue
        if free_only and not is_free_now:
            continue

        free_label = "Free now" if (is_free_now and is_free_for_request) else (busy_reason or window_label)
        results.append(
            {
                "id": u.id,
                "display_name": _short_staff_name(u.full_name),
                "full_name": u.full_name or _short_staff_name(u.full_name),
                "staff_type": prof.staff_type or "nursing",
                "gender": (prof.gender or "any").lower() or "any",
                "city": prof.city or "",
                "service_zones": list(prof.service_zones or []),
                "distance_km": dist_km,
                "free_window": free_label,
                "is_free_now": is_free_now,
                "is_free_for_request": is_free_for_request,
                "busy_reason": busy_reason,
                "date_visit_count": date_visit_count,
                "current_visit_status": active_now.status if active_now else None,
                "id_verification_status": prof.id_verification_status or "UNVERIFIED",
            }
        )

    if sort_by == "name":
        results.sort(key=lambda r: r["display_name"].lower())
    else:
        results.sort(
            key=lambda r: (
                not r["is_free_for_request"],
                r["distance_km"] is None,
                r["distance_km"] if r["distance_km"] is not None else 9999.0,
                r["display_name"].lower(),
            )
        )
    return results


def admin_assign_staff_for_care_request(
    db: Session,
    request_id: int,
    staff_id: int,
    admin_user: User,
    *,
    admin_message: str = "",
    is_reassign: bool = False,
) -> CareRequest:
    """Transactionally assign or reassign a staff member to a CareRequest (awaiting staff acceptance)."""
    now = datetime.now(timezone.utc)
    cr = (
        db.query(CareRequest)
        .filter(CareRequest.id == request_id)
        .with_for_update()
        .first()
    )
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")

    stage = map_care_request_stage(db, cr)
    if is_reassign:
        if stage not in ("assigned", "accepted", "paid", "unmatched"):
            raise HTTPException(status_code=400, detail=f"Cannot reassign from stage {stage}")
    else:
        if stage not in ("paid", "unmatched"):
            raise HTTPException(status_code=400, detail=f"Cannot assign from stage {stage}")

    staff = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(User.id == staff_id, Role.name == "nurse", User.is_active.is_(True))
        .with_for_update()
        .first()
    )
    if not staff:
        raise HTTPException(status_code=404, detail="Staff member not found or inactive")

    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == staff.id, NurseProfile.is_active.is_(True)).first()
    if not prof:
        raise HTTPException(status_code=400, detail="Staff profile is inactive")
    if (prof.staff_type or "nursing").lower() != (cr.staff_type or "nursing").lower():
        raise HTTPException(status_code=400, detail="Staff type does not match this request")

    req_gender = (cr.gender_preference or "").strip().lower()
    if req_gender in ("male", "female") and (prof.gender or "").strip().lower() not in ("", req_gender):
        raise HTTPException(status_code=400, detail="Staff gender does not match request preference")

    start_utc, end_utc, _ = _request_window_utc(cr)
    end_buf_utc = end_utc + timedelta(minutes=COVER_TRAVEL_BUFFER_MINUTES)
    if find_nurse_unavailability_conflict(db, staff.id, start_utc, end_buf_utc):
        raise HTTPException(status_code=409, detail="Staff member is on leave or unavailable for this window")
    v_conf, cr_conf = find_nurse_conflict(db, staff.id, start_utc, end_buf_utc, exclude_care_request_id=cr.id)
    if v_conf or cr_conf:
        raise HTTPException(status_code=409, detail="Staff member already has an overlapping visit or care job")

    # Also check any other CareRequest in 'assigned' stage for this staff that overlaps
    other_assigned = (
        db.query(CareRequest)
        .filter(
            CareRequest.id != cr.id,
            CareRequest.assigned_nurse_id == staff.id,
            CareRequest.status.in_(("assigned", "accepted", "confirmed", "in_progress")),
        )
        .all()
    )
    for o_cr in other_assigned:
        o_s, o_e, _ = _request_window_utc(o_cr)
        if start_utc < o_e + timedelta(minutes=COVER_TRAVEL_BUFFER_MINUTES) and o_s < end_buf_utc:
            raise HTTPException(status_code=409, detail="Staff member already has an overlapping extra-care job")

    prev_staff_id = cr.assigned_nurse_id
    if is_reassign and prev_staff_id and prev_staff_id != staff.id:
        # Cancel any non-terminal visits from previous assignment
        old_visits = (
            db.query(Visit)
            .filter(Visit.care_request_id == cr.id, Visit.status.notin_(TERMINAL_VISIT_STATUSES))
            .all()
        )
        for v in old_visits:
            v.status = "CANCELLED"
            v.change_reason = "Reassigned by admin"
            v.updated_at = now
        cr.confirmed_visit_ids_json = "[]"

    cfg = get_matching_config(db)
    timeout_mins = max(60, min(240, int(getattr(cfg, "staff_response_timeout_minutes", 60) or 60)))

    # Cancel other open offers
    (
        db.query(StaffOffer)
        .filter(StaffOffer.care_request_id == cr.id, StaffOffer.staff_id != staff.id, StaffOffer.status == "open")
        .update({"status": "cancelled", "responded_at": now}, synchronize_session=False)
    )

    patient_price_paise = getattr(cr, "price_total_paise", None) or ((cr.price_total or 0) * 100)
    _, staff_amount_paise = compute_staff_amount_paise(db, cr.staff_type, patient_price_paise)

    offer = (
        db.query(StaffOffer)
        .filter(StaffOffer.care_request_id == cr.id, StaffOffer.staff_id == staff.id)
        .first()
    )
    if offer:
        offer.status = "open"
        offer.staff_amount_paise = staff_amount_paise
        offer.notified_at = now
        offer.responded_at = None
        offer.decline_reason = ""
    else:
        db.add(
            StaffOffer(
                care_request_id=cr.id,
                staff_id=staff.id,
                status="open",
                staff_amount_paise=staff_amount_paise,
                notified_at=now,
            )
        )

    cr.status = "assigned"
    cr.assigned_nurse_id = staff.id
    cr.assigned_nurse_at = now
    cr.assignment_expires_at = now + timedelta(minutes=timeout_mins)
    cr.accepted_at = None
    if admin_message.strip():
        cr.admin_message = admin_message.strip()
    cr.updated_at = now

    db.add(
        Notification(
            user_id=staff.id,
            text=f"New Extra Care Visit #{cr.id} assigned for {cr.start_date} at {cr.start_time} ({cr.service_area or 'Mumbai'}). Please accept within 1 hour ({timeout_mins} mins).",
        )
    )
    notify_patient_and_family_safe(
        db,
        cr.patient_id,
        f"{staff.full_name} has been assigned to your Extra Care request #{cr.id} ({cr.start_date} {cr.start_time}). Waiting for nurse confirmation.",
        "VivoQuest",
        "A nurse has been assigned to your Extra Care request. Open VivoQuest for updates.",
        cr.id,
    )
    if prev_staff_id and prev_staff_id != staff.id:
        db.add(
            Notification(
                user_id=prev_staff_id,
                text=f"Care job #{cr.id} has been reassigned by admin.",
            )
        )
    db.add(
        AuditLog(
            user_id=admin_user.id,
            action="extra_care_reassigned" if is_reassign else "extra_care_assigned",
            resource=f"care_request:{cr.id}",
            details=f"staff_id={staff.id}, expires_in={timeout_mins}m",
        )
    )
    db.commit()
    db.refresh(cr)

    # Lock-screen-safe push notification (no health details)
    send_push_to_user(
        db,
        staff.id,
        "VivoQuest",
        "New care job for you. Open VivoQuest.",
        data={"type": "extra_care_job", "care_request_id": cr.id},
    )
    if prev_staff_id and prev_staff_id != staff.id:
        send_push_to_user(
            db,
            prev_staff_id,
            "VivoQuest",
            "A care job assignment was updated. Open VivoQuest.",
            data={"type": "extra_care_job", "care_request_id": cr.id},
        )
    return cr


def broadcast_offers_for_care_request(
    db: Session,
    cr: CareRequest,
    actor_user_id: int | None = None,
    *,
    commit: bool = True,
) -> list[StaffOffer]:
    """Idempotently broadcast open offers to all eligible staff not yet notified for this CareRequest."""
    if cr.status in ("confirmed", "refunded", "ASSIGNED"):
        return []
    if cr.status not in ("paid", "matching", "unmatched"):
        return []

    now = datetime.now(timezone.utc)
    cfg = get_matching_config(db)

    if cr.status == "paid":
        cr.status = "matching"
        cr.matching_started_at = now
        cr.matching_deadline_at = now + timedelta(hours=min(23, max(1, cfg.matching_deadline_hours)))
        cr.reminder_count = 0
        cr.updated_at = now

    existing_staff_ids = {
        row[0]
        for row in db.query(StaffOffer.staff_id)
        .filter(StaffOffer.care_request_id == cr.id)
        .all()
    }

    eligible = select_eligible_candidates(db, cr)
    patient_price_paise = getattr(cr, "price_total_paise", None) or ((cr.price_total or 0) * 100)
    _, staff_amount_paise = compute_staff_amount_paise(db, cr.staff_type, patient_price_paise)

    created_offers: list[StaffOffer] = []
    for u, _prof in eligible:
        if u.id in existing_staff_ids:
            continue
        offer = StaffOffer(
            care_request_id=cr.id,
            staff_id=u.id,
            status="open",
            staff_amount_paise=staff_amount_paise,
            notified_at=now,
        )
        db.add(offer)
        created_offers.append(offer)
        db.add(
            Notification(
                user_id=u.id,
                text=f"New Extra Care request #{cr.id} on {cr.start_date} · {cr.start_time}. Open to accept.",
            )
        )

    db.flush()
    open_count = (
        db.query(StaffOffer)
        .filter(StaffOffer.care_request_id == cr.id, StaffOffer.status == "open")
        .count()
    )
    if open_count == 0 and cr.status == "matching":
        cr.status = "unmatched"
        cr.updated_at = now
        notify_admins(db, f"Unmatched Extra Care request #{cr.id}: no eligible staff available. Manual assignment needed.")
    elif open_count > 0 and cr.status == "unmatched":
        cr.status = "matching"
        cr.updated_at = now

    if created_offers:
        db.add(
            AuditLog(
                user_id=actor_user_id,
                action="extra_care_broadcast_sent",
                resource=f"care_request:{cr.id}",
                details=f"new_offers={len(created_offers)}, status={cr.status}",
            )
        )
    if commit:
        db.commit()
    for o in created_offers:
        send_push_to_user(
            db,
            o.staff_id,
            "New Extra Care request",
            f"{cr.start_date} · {cr.start_time} · You will earn ₹{staff_amount_paise // 100}",
            data={"type": "extra_care_offer", "care_request_id": cr.id},
        )
    return created_offers


def refresh_open_requests_for_staff(db: Session, staff_id: int) -> int:
    """When a staff member becomes verified or updates availability, include them in open requests."""
    now = datetime.now(timezone.utc)
    open_reqs = (
        db.query(CareRequest)
        .filter(
            CareRequest.status.in_(("matching", "unmatched")),
            (CareRequest.matching_deadline_at.is_(None)) | (CareRequest.matching_deadline_at > now),
        )
        .all()
    )
    added = 0
    for cr in open_reqs:
        created = broadcast_offers_for_care_request(db, cr, actor_user_id=staff_id, commit=False)
        added += sum(1 for o in created if o.staff_id == staff_id)
    if added:
        db.commit()
    return added


def accept_care_request_by_staff(
    db: Session,
    care_request_id: int,
    staff_user: User,
    create_visits_fn: Callable[[Session, CareRequest, User], list[int]],
    get_conv_fn: Callable[[Session, int, int], object],
) -> dict:
    """Atomic first-accept-wins with row lock on CareRequest + StaffOffer and overlap re-check."""
    now = datetime.now(timezone.utc)
    cr = (
        db.query(CareRequest)
        .filter(CareRequest.id == care_request_id)
        .with_for_update()
        .first()
    )
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")

    if cr.status in ("confirmed", "ASSIGNED", "accepted", "in_progress", "completed"):
        raise HTTPException(status_code=409, detail="This request has already been taken")
    if cr.status == "assigned":
        if cr.assigned_nurse_id != staff_user.id:
            raise HTTPException(status_code=403, detail="This job is assigned to another staff member")
        if getattr(cr, "assignment_expires_at", None) and cr.assignment_expires_at <= now:
            raise HTTPException(status_code=400, detail="Response window has expired")
    elif cr.status not in ("matching", "paid"):
        raise HTTPException(status_code=409, detail=f"Care request is {cr.status}")
    else:
        if cr.matching_deadline_at and cr.matching_deadline_at <= now:
            raise HTTPException(status_code=400, detail="Matching deadline has passed")

    offer = (
        db.query(StaffOffer)
        .filter(StaffOffer.care_request_id == cr.id, StaffOffer.staff_id == staff_user.id)
        .with_for_update()
        .first()
    )
    if not offer:
        raise HTTPException(status_code=403, detail="You were not offered this request")
    if offer.status == "taken":
        raise HTTPException(status_code=409, detail="This request has already been taken")
    if offer.status != "open":
        raise HTTPException(status_code=409, detail=f"Offer is {offer.status}")

    start_utc, end_utc, dur_mins = _request_window_utc(cr)
    end_buf_utc = end_utc + timedelta(minutes=COVER_TRAVEL_BUFFER_MINUTES)
    if find_nurse_unavailability_conflict(db, staff_user.id, start_utc, end_buf_utc):
        raise HTTPException(status_code=409, detail="You have approved leave/unavailability during this period")
    v_conf, _ = find_nurse_conflict(db, staff_user.id, start_utc, end_buf_utc, exclude_care_request_id=cr.id)
    if v_conf:
        raise HTTPException(status_code=409, detail="You have an overlapping visit during this period")

    offer.status = "accepted"
    offer.responded_at = now
    if not offer.seen_at:
        offer.seen_at = now

    other_open_staff_ids = [
        row[0]
        for row in db.query(StaffOffer.staff_id)
        .filter(
            StaffOffer.care_request_id == cr.id,
            StaffOffer.id != offer.id,
            StaffOffer.status == "open",
        )
        .all()
    ]
    (
        db.query(StaffOffer)
        .filter(
            StaffOffer.care_request_id == cr.id,
            StaffOffer.id != offer.id,
            StaffOffer.status == "open",
        )
        .update({"status": "taken", "responded_at": now}, synchronize_session=False)
    )

    visit_ids = create_visits_fn(db, cr, staff_user)
    patient_price_paise = getattr(cr, "price_total_paise", None) or ((cr.price_total or 0) * 100)
    fee_pct, staff_amount_paise = compute_staff_amount_paise(db, cr.staff_type, patient_price_paise)

    for vid in visit_ids:
        v = db.query(Visit).filter(Visit.id == vid).first()
        if v:
            v.price_total_paise = patient_price_paise
            v.rate_snapshot_json = cr.rate_snapshot_json or "{}"
            v.platform_fee_percent = fee_pct
            v.staff_amount_paise = staff_amount_paise
            v.assigned_at = now
            v.duration_minutes = dur_mins
            v.scheduled_start_utc = start_utc
            v.scheduled_end_utc = end_utc
            v.visit_time = cr.start_time or v.visit_time
        db.add(
            VisitAssignmentHistory(
                visit_id=vid,
                from_nurse=None,
                to_nurse=staff_user.id,
                reason=f"Broadcast Extra Care offer #{offer.id} accepted",
                mode="AUTO",
            )
        )

    get_conv_fn(db, cr.patient_id, staff_user.id)

    cr.status = "accepted"
    cr.assigned_nurse_id = staff_user.id
    cr.confirmed_visit_ids_json = json.dumps(visit_ids)
    cr.accepted_at = now
    cr.assignment_expires_at = None
    cr.responded_at = now
    cr.updated_at = now

    pay = (
        db.query(ExtraCarePayment)
        .filter(ExtraCarePayment.care_request_id == cr.id, ExtraCarePayment.status == "paid")
        .order_by(ExtraCarePayment.id.desc())
        .first()
    )
    receipt_ref = f" Receipt {pay.receipt_number}." if (pay and pay.receipt_number) else ""
    short_staff = _short_staff_name(staff_user.full_name)
    notify_patient_and_family_safe(
        db,
        cr.patient_id,
        f"{short_staff} accepted your Extra Care visit on {cr.start_date} at {cr.start_time}.{receipt_ref}",
        "VivoQuest",
        f"{short_staff} accepted your care visit. Open VivoQuest.",
        cr.id,
    )
    db.add(
        Notification(
            user_id=staff_user.id,
            text=f"Accepted: Extra Care job #{cr.id} on {cr.start_date} at {cr.start_time} is now on your schedule.",
        )
    )
    notify_admins(db, f"{short_staff} accepted Extra Care request #{cr.id}.")
    db.add(
        AuditLog(
            user_id=staff_user.id,
            action="extra_care_offer_accepted",
            resource=f"care_request:{cr.id}",
            details=f"offer_id={offer.id}, visit_ids={visit_ids}, staff_amount_paise={staff_amount_paise}",
        )
    )
    db.commit()
    for other_sid in other_open_staff_ids:
        send_push_to_user(
            db,
            other_sid,
            "Request taken",
            "This Extra Care request has been taken by another staff member.",
            data={"type": "extra_care_taken", "care_request_id": cr.id},
        )
    return {
        "ok": True,
        "offer_id": offer.id,
        "care_request_id": cr.id,
        "status": cr.status,
        "visit_ids": visit_ids,
    }


def decline_care_request_by_staff(
    db: Session,
    care_request_id: int,
    staff_user: User,
    reason: str = "",
) -> dict:
    """Decline a broadcast offer or direct assignment; direct declines return the job to admin 'paid' queue."""
    now = datetime.now(timezone.utc)
    cr = (
        db.query(CareRequest)
        .filter(CareRequest.id == care_request_id)
        .with_for_update()
        .first()
    )
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")

    clean_reason = (reason or "").strip()
    if cr.status == "assigned":
        if cr.assigned_nurse_id != staff_user.id:
            raise HTTPException(status_code=403, detail="This job is not assigned to you")
        if not clean_reason:
            raise HTTPException(status_code=422, detail="Please provide a reason for declining")

    offer = (
        db.query(StaffOffer)
        .filter(StaffOffer.care_request_id == care_request_id, StaffOffer.staff_id == staff_user.id)
        .with_for_update()
        .first()
    )
    if not offer:
        raise HTTPException(status_code=404, detail="Offer not found")
    if offer.status != "open":
        raise HTTPException(status_code=409, detail=f"Offer is already {offer.status}")

    offer.status = "declined"
    offer.responded_at = now
    offer.decline_reason = clean_reason
    if not offer.seen_at:
        offer.seen_at = now

    if cr.status == "assigned":
        cr.status = "paid"
        cr.assigned_nurse_id = None
        cr.assignment_expires_at = None
        cr.updated_at = now
        notify_admins(
            db,
            f"{_short_staff_name(staff_user.full_name)} declined Extra Care request #{cr.id} ({clean_reason}).",
        )

    db.add(
        AuditLog(
            user_id=staff_user.id,
            action="extra_care_offer_declined",
            resource=f"care_request:{care_request_id}",
            details=f"offer_id={offer.id}, reason={clean_reason}",
        )
    )
    db.commit()
    return {"ok": True, "care_request_id": care_request_id, "status": "declined"}


def handle_staff_cancel_after_accept(
    db: Session,
    cr: CareRequest,
    staff_user: User,
    reason: str = "",
) -> list[StaffOffer]:
    """Reopen broadcast matching when an accepted staff cancels, notify patient neutrally, alert admin if none left."""
    now = datetime.now(timezone.utc)
    visits = (
        db.query(Visit)
        .filter(Visit.care_request_id == cr.id, Visit.status.notin_(TERMINAL_VISIT_STATUSES))
        .all()
    )
    for v in visits:
        v.status = "CANCELLED"
        v.change_reason = reason or "Assigned staff cancelled"
        v.updated_at = now
        db.add(
            VisitAssignmentHistory(
                visit_id=v.id,
                from_nurse=staff_user.id,
                to_nurse=None,
                reason=reason or "Staff cancelled after accepting",
                mode="DECLINE_RETRY",
            )
        )

    own_offer = (
        db.query(StaffOffer)
        .filter(StaffOffer.care_request_id == cr.id, StaffOffer.staff_id == staff_user.id)
        .first()
    )
    if own_offer:
        own_offer.status = "cancelled"
        own_offer.responded_at = now

    # Re-open 'taken' offers for other eligible staff
    (
        db.query(StaffOffer)
        .filter(
            StaffOffer.care_request_id == cr.id,
            StaffOffer.staff_id != staff_user.id,
            StaffOffer.status == "taken",
        )
        .update({"status": "open", "responded_at": None}, synchronize_session=False)
    )

    cr.status = "matching"
    cr.assigned_nurse_id = None
    cr.confirmed_visit_ids_json = "[]"
    cr.updated_at = now

    pat = db.query(Patient).filter(Patient.id == cr.patient_id).first()
    if pat and pat.patient_user_id:
        db.add(
            Notification(
                user_id=pat.patient_user_id,
                text=f"We are reassigning your Extra Care visit on {cr.start_date} to another care staff member.",
            )
        )

    db.flush()
    new_offers = broadcast_offers_for_care_request(db, cr, actor_user_id=staff_user.id, commit=False)
    db.add(
        AuditLog(
            user_id=staff_user.id,
            action="extra_care_staff_cancelled_after_accept",
            resource=f"care_request:{cr.id}",
            details=f"new_offers={len(new_offers)}, status={cr.status}",
        )
    )
    db.commit()
    return new_offers


def refund_extra_care_payment(db: Session, cr: CareRequest, reason: str = "Matching deadline passed") -> bool:
    """Idempotent full refund for a CareRequest whose matching deadline passed."""
    pay = (
        db.query(ExtraCarePayment)
        .filter(ExtraCarePayment.care_request_id == cr.id, ExtraCarePayment.status.in_(("paid", "refunded")))
        .order_by(ExtraCarePayment.id.desc())
        .with_for_update()
        .first()
    )
    if not pay:
        return False
    if pay.status == "refunded" or pay.gateway_refund_id:
        cr.status = "refunded"
        cr.payment_status = "refunded"
        db.commit()
        return False

    now = datetime.now(timezone.utc)
    if pay.provider == "razorpay" and pay.gateway_payment_id:
        if not settings.razorpay_key_id or not settings.razorpay_key_secret:
            raise HTTPException(status_code=503, detail="Razorpay credentials not configured for refund")
        with httpx.Client(timeout=10.0) as hc:
            res = hc.post(
                f"https://api.razorpay.com/v1/payments/{pay.gateway_payment_id}/refund",
                auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
                json={"amount": pay.amount_paise, "notes": {"care_request_id": str(cr.id), "reason": reason}},
            )
            if res.status_code not in (200, 201):
                raise HTTPException(status_code=502, detail="Razorpay refund failed")
            refund_id = str(res.json().get("id") or f"rfnd_rzp_{pay.id}")
    else:
        refund_id = f"rfnd_mock_{pay.id}_{cr.id}"

    pay.status = "refunded"
    pay.refunded_at = now
    pay.gateway_refund_id = refund_id
    pay.refund_amount_paise = pay.amount_paise
    pay.refund_reason = reason

    cr.status = "refunded"
    cr.payment_status = "refunded"
    cr.updated_at = now

    pat = db.query(Patient).filter(Patient.id == cr.patient_id).first()
    if pat and pat.patient_user_id:
        db.add(
            Notification(
                user_id=pat.patient_user_id,
                text=f"Full refund initiated for Extra Care request #{cr.id} ({refund_id}) as no staff could be matched before the deadline.",
            )
        )
    notify_admins(db, f"Auto-refunded Extra Care request #{cr.id} ({refund_id}) after matching deadline.")
    db.add(
        AuditLog(
            user_id=None,
            action="extra_care_auto_refund",
            resource=f"care_request:{cr.id}",
            details=f"payment_id={pay.id}, refund_id={refund_id}, amount_paise={pay.amount_paise}",
        )
    )
    db.commit()
    return True


def run_extra_care_matching_sweep(db: Session) -> dict:
    """Periodic sweep: include late-joining staff, send <=2 reminders, and refund requests past deadline."""
    now = datetime.now(timezone.utc)
    cfg = get_matching_config(db)
    reminders_sent = 0
    refunded_count = 0
    late_added = 0

    open_reqs = (
        db.query(CareRequest)
        .filter(
            CareRequest.status.in_(("matching", "unmatched")),
            (CareRequest.matching_deadline_at.is_(None)) | (CareRequest.matching_deadline_at > now),
        )
        .all()
    )
    for cr in open_reqs:
        created = broadcast_offers_for_care_request(db, cr, commit=False)
        late_added += len(created)

        if cr.status == "matching":
            ref_time = cr.last_reminder_at or cr.matching_started_at
            max_rem = min(2, max(0, int(cfg.max_reminders or 2)))
            rem_mins = max(1, int(cfg.reminder_after_minutes or 120))
            if (
                ref_time
                and (cr.reminder_count or 0) < max_rem
                and (now - ref_time) >= timedelta(minutes=rem_mins)
            ):
                open_offers = (
                    db.query(StaffOffer)
                    .filter(StaffOffer.care_request_id == cr.id, StaffOffer.status == "open")
                    .all()
                )
                for o in open_offers:
                    db.add(
                        Notification(
                            user_id=o.staff_id,
                            text=f"Reminder: Extra Care request #{cr.id} ({cr.start_date} · {cr.start_time}) is still open.",
                        )
                    )
                notify_admins(
                    db,
                    f"Unaccepted Extra Care request #{cr.id}: no staff accepted yet (reminder {(cr.reminder_count or 0) + 1}/{max_rem}).",
                )
                cr.reminder_count = (cr.reminder_count or 0) + 1
                cr.last_reminder_at = now
                reminders_sent += 1
        db.commit()
        if cr.status == "matching" and reminders_sent:
            for o in (
                db.query(StaffOffer)
                .filter(StaffOffer.care_request_id == cr.id, StaffOffer.status == "open")
                .all()
            ):
                send_push_to_user(
                    db,
                    o.staff_id,
                    "Extra Care reminder",
                    f"Request #{cr.id} ({cr.start_date} · {cr.start_time}) is still open.",
                    data={"type": "extra_care_reminder", "care_request_id": cr.id},
                )

    deadline_reqs = (
        db.query(CareRequest)
        .filter(
            CareRequest.status.in_(("matching", "unmatched")),
            CareRequest.matching_deadline_at.isnot(None),
            CareRequest.matching_deadline_at <= now,
        )
        .all()
    )
    for cr in deadline_reqs:
        (
            db.query(StaffOffer)
            .filter(StaffOffer.care_request_id == cr.id, StaffOffer.status == "open")
            .update({"status": "expired", "responded_at": now}, synchronize_session=False)
        )
        db.commit()
        if refund_extra_care_payment(db, cr):
            refunded_count += 1

    # Expire direct admin assignments whose staff response window has elapsed
    expired_assigned = (
        db.query(CareRequest)
        .filter(
            CareRequest.status == "assigned",
            CareRequest.assignment_expires_at.isnot(None),
            CareRequest.assignment_expires_at <= now,
        )
        .all()
    )
    expired_assigned_count = 0
    for cr in expired_assigned:
        prev_sid = cr.assigned_nurse_id
        if prev_sid:
            (
                db.query(StaffOffer)
                .filter(
                    StaffOffer.care_request_id == cr.id,
                    StaffOffer.staff_id == prev_sid,
                    StaffOffer.status == "open",
                )
                .update({"status": "expired", "responded_at": now}, synchronize_session=False)
            )
        cr.status = "paid"
        cr.assigned_nurse_id = None
        cr.assignment_expires_at = None
        cr.updated_at = now
        notify_admins(db, f"Extra Care request #{cr.id} timed out awaiting staff response and returned to Paid queue.")
        db.add(
            AuditLog(
                user_id=None,
                action="extra_care_assignment_timeout",
                resource=f"care_request:{cr.id}",
                details=f"expired_staff_id={prev_sid}",
            )
        )
        db.commit()
        expired_assigned_count += 1

    return {
        "late_added_offers": late_added,
        "reminders_sent": reminders_sent,
        "refunded_requests": refunded_count,
        "expired_assignments": expired_assigned_count,
    }

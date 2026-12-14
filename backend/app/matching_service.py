"""Phase C: Broadcast auto-matching, first-accept-wins, reminders, and deadline auto-refund."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Callable

import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.config import settings
from app.models import (
    AuditLog,
    CareRequest,
    ExtraCareMatchingConfig,
    ExtraCarePayment,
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
    )
    db.add(cfg)
    db.flush()
    return cfg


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

    pat_text = " ".join(
        t for t in [(pat_loc.label if pat_loc else ""), pat_address or ""] if t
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
    return True


def select_eligible_candidates(db: Session, cr: CareRequest) -> list[tuple[User, NurseProfile]]:
    """Return all active, verified, available staff eligible for this CareRequest."""
    nurse_role = db.query(Role).filter(Role.name == "nurse").first()
    if not nurse_role:
        return []

    cfg = get_matching_config(db)
    service_areas = get_configured_service_areas(cfg)

    req_staff_type = (getattr(cr, "staff_type", None) or "nursing").strip().lower()
    req_gender = (getattr(cr, "gender_preference", None) or "").strip().lower()
    if (cr.care_type or "").upper() == "CHECKUP_VISIT" or req_gender in ("", "any", "no_preference"):
        req_gender = ""

    start_utc, end_utc, _ = _request_window_utc(cr)
    end_buf_utc = end_utc + timedelta(minutes=COVER_TRAVEL_BUFFER_MINUTES)

    pat = db.query(Patient).filter(Patient.id == cr.patient_id).first()
    pat_loc = db.query(PatientLocation).filter(PatientLocation.patient_id == cr.patient_id).first()
    _, pat_address = get_patient_meta(pat) if pat else ("", "")

    rows = (
        db.query(User, NurseProfile)
        .join(NurseProfile, NurseProfile.nurse_id == User.id)
        .filter(
            User.role_id == nurse_role.id,
            User.is_active.is_(True),
            NurseProfile.is_active.is_(True),
            NurseProfile.staff_type == req_staff_type,
            NurseProfile.id_verification_status == "VERIFIED",
        )
        .all()
    )

    eligible: list[tuple[User, NurseProfile]] = []
    for u, prof in rows:
        if req_gender and (prof.gender or "").strip().lower() != req_gender:
            continue
        if find_nurse_unavailability_conflict(db, u.id, start_utc, end_buf_utc):
            continue
        v_conf, _ = find_nurse_conflict(db, u.id, start_utc, end_buf_utc, exclude_care_request_id=cr.id)
        if v_conf:
            continue
        if not _staff_serves_patient_location(prof, pat_loc, pat_address, service_areas):
            continue
        eligible.append((u, prof))
    return eligible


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

    if cr.status in ("confirmed", "ASSIGNED"):
        raise HTTPException(status_code=409, detail="This request has already been taken")
    if cr.status != "matching":
        raise HTTPException(status_code=409, detail=f"Care request is {cr.status}")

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

    cr.status = "confirmed"
    cr.assigned_nurse_id = staff_user.id
    cr.confirmed_visit_ids_json = json.dumps(visit_ids)
    cr.responded_at = now
    cr.updated_at = now

    pat = db.query(Patient).filter(Patient.id == cr.patient_id).first()
    pay = (
        db.query(ExtraCarePayment)
        .filter(ExtraCarePayment.care_request_id == cr.id, ExtraCarePayment.status == "paid")
        .order_by(ExtraCarePayment.id.desc())
        .first()
    )
    receipt_ref = f" Receipt {pay.receipt_number}." if (pay and pay.receipt_number) else ""
    if pat and pat.patient_user_id:
        db.add(
            Notification(
                user_id=pat.patient_user_id,
                text=f"{staff_user.full_name} is confirmed for your Extra Care visit on {cr.start_date} at {cr.start_time}.{receipt_ref}",
            )
        )
    db.add(
        Notification(
            user_id=staff_user.id,
            text=f"Confirmed: Extra Care visit on {cr.start_date} at {cr.start_time} is now on your schedule.",
        )
    )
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
    """Hide an open broadcast request only for this staff member."""
    now = datetime.now(timezone.utc)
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
    offer.decline_reason = (reason or "").strip()
    if not offer.seen_at:
        offer.seen_at = now

    db.add(
        AuditLog(
            user_id=staff_user.id,
            action="extra_care_offer_declined",
            resource=f"care_request:{care_request_id}",
            details=f"offer_id={offer.id}",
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

    return {
        "late_added_offers": late_added,
        "reminders_sent": reminders_sent,
        "refunded_requests": refunded_count,
    }

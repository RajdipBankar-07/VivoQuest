"""Nurse-driven single-visit cover candidate ranking, expiry, support reminders, and location cleanup."""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session, joinedload

from app.care_client import care_client
from app.config import settings
from app.models import (
    CoverRequest,
    FamilyConsent,
    Notification,
    NurseProfile,
    Patient,
    PatientLocation,
    Role,
    SupportRequest,
    User,
    Visit,
    VisitLocationShare,
)
from app.schedule_util import (
    IST,
    TERMINAL_VISIT_STATUSES,
    compute_visit_window_utc,
    find_nurse_conflict,
    find_nurse_unavailability_conflict,
)
from app.templates_seed import get_combined_fields_for_patient


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def get_patient_meta(patient: Patient) -> tuple[str, str]:
    name = f"Patient #{patient.id}"
    address = ""
    try:
        care_data = care_client.get_patient(patient.care_patient_id)
        name = care_data.get("name") or name
        address = care_data.get("address") or ""
    except Exception:
        pass
    return name, address


def get_required_skills(db: Session, patient: Patient) -> set[str]:
    templates, _ = get_combined_fields_for_patient(db, patient)
    skills: set[str] = set()
    for t in templates:
        tag = (getattr(t, "skill_tag", None) or "general").strip().lower()
        if tag:
            skills.add(tag)
    return skills or {"general"}


def notify_admins(db: Session, text: str) -> None:
    admin_role = db.query(Role).filter(Role.name == "admin").first()
    if not admin_role:
        return
    for a in db.query(User).filter(User.role_id == admin_role.id, User.is_active.is_(True)).all():
        db.add(Notification(user_id=a.id, text=text))


def notify_permitted_family(db: Session, patient_id: int, text: str) -> None:
    consents = (
        db.query(FamilyConsent)
        .filter(
            FamilyConsent.patient_id == patient_id,
            FamilyConsent.is_active.is_(True),
            FamilyConsent.can_view_visits.is_(True),
        )
        .all()
    )
    for c in consents:
        db.add(Notification(user_id=c.family_user_id, text=text))


def first_visit_done_for_patient(db: Session, patient_id: int) -> bool:
    return (
        db.query(Visit.id)
        .filter(Visit.patient_id == patient_id, Visit.status == "COMPLETED")
        .first()
        is not None
    )


def get_reschedule_eligibility(
    db: Session, visit: Visit, new_visit_date: str | None = None
) -> tuple[bool, str | None]:
    """Check whether the original nurse can reschedule this visit (NORMAL + first_visit_done + within RESCHEDULE_MAX_DAYS)."""
    if (getattr(visit, "priority", "NORMAL") or "NORMAL").upper() == "CRITICAL":
        return False, "CRITICAL_VISIT"
    if not first_visit_done_for_patient(db, visit.patient_id):
        return False, "FIRST_VISIT"
    if new_visit_date:
        try:
            orig_d = datetime.strptime(visit.visit_date[:10], "%Y-%m-%d").date()
            new_d = datetime.strptime(new_visit_date[:10], "%Y-%m-%d").date()
            today_d = datetime.now(IST).date()
            ref_d = max(orig_d, today_d)
            if abs((new_d - orig_d).days) > settings.reschedule_max_days and abs((new_d - ref_d).days) > settings.reschedule_max_days:
                return False, "TOO_FAR"
        except ValueError:
            return False, "INVALID_DATE"
    return True, None


def get_cover_candidates(
    db: Session,
    visit: Visit,
    requesting_nurse_id: int,
) -> list[dict]:
    """Return ranked eligible cover candidates for ONE visit. Never exposes other patients' data."""
    if visit.status in TERMINAL_VISIT_STATUSES or getattr(visit, "in_progress", False):
        return []
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if not patient:
        return []

    required_skills = get_required_skills(db, patient)
    pat_loc = db.query(PatientLocation).filter(PatientLocation.patient_id == patient.id).first()
    pat_user = (
        db.query(User).filter(User.id == patient.patient_user_id).first()
        if patient.patient_user_id
        else None
    )
    pat_lang = (pat_user.preferred_language if pat_user else "en") or "en"
    pat_gender = (getattr(patient, "preferred_nurse_gender", None) or "").strip().lower()
    pat_zone = (getattr(patient, "service_zone", "") or "").strip().lower()
    pat_city = (getattr(patient, "city", "Mumbai") or "Mumbai").strip().lower()

    nurse_role = db.query(Role).filter(Role.name == "nurse").first()
    if not nurse_role:
        return []
    all_nurses = (
        db.query(User)
        .options(joinedload(User.role))
        .filter(User.role_id == nurse_role.id, User.is_active.is_(True))
        .all()
    )
    profiles_by_nid = {
        p.nurse_id: p
        for p in db.query(NurseProfile).filter(NurseProfile.nurse_id.in_([n.id for n in all_nurses])).all()
    } if all_nurses else {}
    req_prof = profiles_by_nid.get(requesting_nurse_id)
    req_org = ((req_prof.organization_id if req_prof else "default") or "default").strip().lower()

    s_utc, _, e_buf_utc = compute_visit_window_utc(
        visit.visit_date, visit.visit_time, getattr(visit, "duration_minutes", 60)
    )

    eligible: list[tuple[tuple, dict]] = []
    for cand in all_nurses:
        if cand.id == requesting_nurse_id or cand.id == visit.nurse_id:
            continue
        prof = profiles_by_nid.get(cand.id)
        if prof and not prof.is_active:
            continue
        if not prof or not (prof.work_phone or "").strip():
            continue
        cand_org = ((prof.organization_id if prof else "default") or "default").strip().lower()
        if cand_org != req_org:
            continue

        cand_city = ((prof.city if prof else "Mumbai") or "Mumbai").strip().lower()
        if pat_city and cand_city != pat_city:
            continue

        if pat_zone and prof and prof.service_zones:
            zones_lower = {z.strip().lower() for z in prof.service_zones if z.strip()}
            if zones_lower and pat_zone not in zones_lower:
                continue

        # Nurse without skills data is general-only and never listed for specialised templates
        if not prof or not prof.skills:
            cand_skills = {"general"}
        else:
            cand_skills = {s.strip().lower() for s in prof.skills if s.strip()} or {"general"}
        if required_skills - cand_skills:
            continue

        if pat_gender and prof and prof.gender and prof.gender.strip().lower() != pat_gender:
            continue

        max_per_day = prof.max_visits_per_day if prof else 6
        visits_that_day = (
            db.query(Visit)
            .filter(
                Visit.nurse_id == cand.id,
                Visit.visit_date == visit.visit_date,
                Visit.status.notin_(TERMINAL_VISIT_STATUSES),
            )
            .count()
        )
        if visits_that_day >= max_per_day:
            continue

        cv, cr = find_nurse_conflict(db, cand.id, s_utc, e_buf_utc, exclude_visit_id=visit.id)
        if cv or cr:
            continue
        cu = find_nurse_unavailability_conflict(db, cand.id, s_utc, e_buf_utc)
        if cu:
            continue

        already_visited = (
            db.query(Visit.id)
            .filter(
                Visit.patient_id == patient.id,
                Visit.nurse_id == cand.id,
                Visit.status == "COMPLETED",
            )
            .first()
            is not None
        )
        dist_km: float | None = None
        if pat_loc and prof and prof.home_lat is not None and prof.home_lng is not None:
            dist_km = round(_haversine_km(pat_loc.home_lat, pat_loc.home_lng, prof.home_lat, prof.home_lng), 2)

        lang_bonus = 0
        if pat_lang != "en" and prof and prof.languages:
            langs_lower = {l.strip().lower() for l in prof.languages}
            lang_bonus = 0 if pat_lang.lower() in langs_lower else 1

        area = (prof.service_zones[0] if prof and prof.service_zones else (prof.city if prof else "Mumbai"))
        display_name = (cand.full_name or "").strip() or "Nurse"
        first_name = display_name.split()[0]
        shared_phone = prof.work_phone if (prof and prof.work_phone) else None

        rank_key = (
            0 if already_visited else 1,
            lang_bonus,
            dist_km if dist_km is not None else 999999.0,
            visits_that_day,
            cand.id,
        )
        eligible.append(
            (
                rank_key,
                {
                    "nurse_id": cand.id,
                    "first_name": first_name,
                    "display_name": display_name,
                    "phone": shared_phone,
                    "can_message": True,
                    "area": area,
                    "distance_km": dist_km,
                    "skills": sorted(cand_skills),
                    "todays_load": visits_that_day,
                },
            )
        )

    eligible.sort(key=lambda x: x[0])
    return [item for _, item in eligible]


def expire_stale_cover_requests(db: Session) -> int:
    """Expire PENDING cover requests past expires_at and notify the original nurse."""
    now = datetime.now(timezone.utc)
    stale = (
        db.query(CoverRequest)
        .filter(CoverRequest.status == "PENDING", CoverRequest.expires_at <= now)
        .all()
    )
    count = 0
    for req in stale:
        req.status = "EXPIRED"
        req.decided_at = now
        v = db.query(Visit).filter(Visit.id == req.visit_id).first()
        v_label = f"on {v.visit_date} at {v.visit_time}" if v else f"#{req.visit_id}"
        db.add(
            Notification(
                user_id=req.from_nurse,
                text=f"Your cover request for visit #{req.visit_id} ({v_label}) expired. Please choose another nurse or contact support.",
            )
        )
        count += 1
    if count:
        db.commit()
    return count


def cleanup_expired_location_shares(db: Session) -> int:
    """Delete VisitLocationShare coordinates 24 hours after the visit is completed."""
    cutoff = datetime.now(timezone.utc) - timedelta(hours=settings.location_retention_hours)
    completed_ids = [
        row[0]
        for row in db.query(Visit.id)
        .filter(
            Visit.status == "COMPLETED",
            Visit.completed_at.is_not(None),
            Visit.completed_at <= cutoff,
        )
        .all()
    ]
    if not completed_ids:
        return 0
    deleted = (
        db.query(VisitLocationShare)
        .filter(VisitLocationShare.visit_id.in_(completed_ids))
        .delete(synchronize_session=False)
    )
    if deleted:
        db.commit()
    return deleted


def check_and_repeat_support_reminders(db: Session) -> int:
    """Repeat urgent admin reminders every 30 min for OPEN support requests; escalate within 3 hours."""
    now = datetime.now(timezone.utc)
    open_reqs = (
        db.query(SupportRequest)
        .filter(SupportRequest.status.in_(("OPEN", "IN_PROGRESS")))
        .all()
    )
    sent = 0
    for sr in open_reqs:
        last_at = sr.last_reminded_at or sr.created_at
        if last_at.tzinfo is None:
            last_at = last_at.replace(tzinfo=timezone.utc)
        if (now - last_at) < timedelta(minutes=30):
            continue
        within_3h = False
        for vid in sr.visit_ids or []:
            v = db.query(Visit).filter(Visit.id == vid).first()
            if not v or v.status in TERMINAL_VISIT_STATUSES:
                continue
            s_utc, _, _ = compute_visit_window_utc(
                v.visit_date, v.visit_time, getattr(v, "duration_minutes", 60)
            )
            if (s_utc - now) <= timedelta(hours=settings.cover_urgent_hours):
                within_3h = True
                break
        prefix = "URGENT ESCALATION (<3h)" if within_3h else "URGENT REMINDER"
        notify_admins(
            db,
            f"{prefix}: Support request #{sr.id} for visit(s) {sr.visit_ids} ({sr.reason}) is still {sr.status}.",
        )
        sr.last_reminded_at = now
        sent += 1
    if sent:
        db.commit()
    return sent

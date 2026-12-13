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
    NurseMessage,
    NurseProfile,
    NurseThread,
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


COVER_TRAVEL_BUFFER_MINUTES = 60

NEARBY_METRO_CLUSTERS: list[set[str]] = [
    {
        "mumbai", "bhayandar", "bhayander", "mira road", "mira-bhayandar", "mira bhayandar",
        "thane", "navi mumbai", "vasai", "virar", "kalyan", "dombivli", "bhiwandi",
        "panvel", "ulhasnagar", "badlapur", "ambernath", "palghar", "boisar",
    },
    {"pune", "pimpri", "chinchwad", "pimpri-chinchwad", "hinjewadi", "wakad", "hadapsar", "kothrud"},
    {"bengaluru", "bangalore", "whitefield", "electronic city", "yelahanka"},
    {"delhi", "new delhi", "noida", "gurgaon", "gurugram", "faridabad", "ghaziabad"},
]


def _cities_are_nearby(city_a: str, city_b: str) -> bool:
    a = (city_a or "").strip().lower()
    b = (city_b or "").strip().lower()
    if not a or not b:
        return True
    if a == b:
        return True
    if a in b or b in a:
        return True
    for cluster in NEARBY_METRO_CLUSTERS:
        if a in cluster and b in cluster:
            return True
    return False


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

    try:
        s_utc, _, e_buf_utc = compute_visit_window_utc(
            visit.visit_date,
            visit.visit_time,
            getattr(visit, "duration_minutes", 60),
            buffer_minutes=COVER_TRAVEL_BUFFER_MINUTES,
        )
    except ValueError:
        return []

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

        cand_city_raw = ((prof.city if prof else "Mumbai") or "Mumbai").strip()
        cand_city = cand_city_raw.lower()
        dist_km: float | None = None
        if pat_loc and prof and prof.home_lat is not None and prof.home_lng is not None:
            dist_km = round(_haversine_km(pat_loc.home_lat, pat_loc.home_lng, prof.home_lat, prof.home_lng), 2)

        if pat_city and not _cities_are_nearby(pat_city, cand_city):
            if dist_km is None or dist_km > 50.0:
                continue

        city_match_rank = 0 if (not pat_city or cand_city == pat_city) else 1
        zone_match_rank = 0
        if pat_zone and prof and prof.service_zones:
            zones_lower = {z.strip().lower() for z in prof.service_zones if z.strip()}
            if zones_lower and pat_zone not in zones_lower:
                zone_match_rank = 1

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

        cv, cr = find_nurse_conflict(
            db,
            cand.id,
            s_utc,
            e_buf_utc,
            exclude_visit_id=visit.id,
            buffer_minutes=COVER_TRAVEL_BUFFER_MINUTES,
        )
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

        lang_bonus = 0
        if pat_lang != "en" and prof and prof.languages:
            langs_lower = {l.strip().lower() for l in prof.languages}
            lang_bonus = 0 if pat_lang.lower() in langs_lower else 1

        area = (prof.service_zones[0] if prof and prof.service_zones else cand_city_raw)
        display_name = (cand.full_name or "").strip() or "Nurse"
        first_name = display_name.split()[0]
        shared_phone = prof.work_phone if (prof and prof.work_phone) else None
        cand_langs = [str(l).strip() for l in (prof.languages or []) if str(l).strip()] if prof else []

        # Compute free window around the visit on that day
        day_visits = (
            db.query(Visit)
            .filter(
                Visit.nurse_id == cand.id,
                Visit.visit_date == visit.visit_date,
                Visit.status.notin_(TERMINAL_VISIT_STATUSES),
                Visit.id != visit.id,
            )
            .all()
        )
        free_start_min = 8 * 60
        free_end_min = 20 * 60
        target_start_min = s_utc.astimezone(IST).hour * 60 + s_utc.astimezone(IST).minute
        target_end_min = target_start_min + getattr(visit, "duration_minutes", 60)

        # Check nurse's weekly free times if configured
        raw_avail = getattr(prof, "weekly_availability_json", None) if prof else None
        if raw_avail and raw_avail.strip() not in ("", "{}"):
            try:
                import json as _json
                avail_map = _json.loads(raw_avail)
                if isinstance(avail_map, dict) and avail_map:
                    wd_keys = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
                    wd_key = wd_keys[s_utc.astimezone(IST).weekday()]
                    day_cfg = avail_map.get(wd_key)
                    if isinstance(day_cfg, dict):
                        if not day_cfg.get("enabled", True):
                            continue
                        def _parse_hhmm(t_s: str | None) -> int | None:
                            if not t_s:
                                return None
                            import re as _re
                            m = _re.match(r"^\s*(\d{1,2}):(\d{2})\s*(AM|PM)?\s*$", str(t_s).upper())
                            if not m:
                                return None
                            h, mn, ap = int(m.group(1)), int(m.group(2)), m.group(3)
                            if ap == "PM" and h < 12:
                                h += 12
                            elif ap == "AM" and h == 12:
                                h = 0
                            return h * 60 + mn
                        a_start = _parse_hhmm(day_cfg.get("start"))
                        a_end = _parse_hhmm(day_cfg.get("end"))
                        if a_start is not None:
                            free_start_min = max(free_start_min, a_start)
                        if a_end is not None:
                            free_end_min = min(free_end_min, a_end)
                        if target_start_min < free_start_min or target_end_min > free_end_min:
                            continue
            except Exception:
                pass
        for dv in day_visits:
            try:
                ds, de, _ = compute_visit_window_utc(dv.visit_date, dv.visit_time, getattr(dv, "duration_minutes", 60))
            except ValueError:
                continue
            ds_loc = ds.astimezone(IST)
            de_loc = de.astimezone(IST)
            ds_m = ds_loc.hour * 60 + ds_loc.minute
            de_m = de_loc.hour * 60 + de_loc.minute
            if de_m <= target_start_min and de_m > free_start_min:
                free_start_min = de_m
            if ds_m >= target_end_min and ds_m < free_end_min:
                free_end_min = ds_m
        def _fmt_min(m: int) -> str:
            h24 = (m // 60) % 24
            mn = m % 60
            ap = "PM" if h24 >= 12 else "AM"
            h12 = h24 % 12 or 12
            return f"{h12}:{mn:02d} {ap}"
        free_window = f"Free {_fmt_min(free_start_min)} – {_fmt_min(free_end_min)}"
        free_minutes = max(0, free_end_min - free_start_min)

        rank_key = (
            city_match_rank,
            zone_match_rank,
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
                    "city": cand_city_raw,
                    "area": area,
                    "distance_km": dist_km,
                    "skills": sorted(cand_skills),
                    "languages": cand_langs,
                    "free_window": free_window,
                    "free_minutes": free_minutes,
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
        notify_admins(
            db,
            f"FYI: Cover request #{req.id} for Visit #{req.visit_id} ({v_label}) expired after 1 hour.",
        )
        th = db.query(NurseThread).filter(NurseThread.cover_request_id == req.id).first()
        if th:
            db.add(
                NurseMessage(
                    thread_id=th.id,
                    sender_id=req.from_nurse,
                    text="Cover request expired.",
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

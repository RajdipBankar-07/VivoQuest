"""Discharge summary plans, controlled location catalog, and batch visit scheduling."""

from __future__ import annotations

import base64
from datetime import date, datetime, timedelta, timezone
import hashlib
import hmac
import json
from pathlib import Path
import time

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.alerts_service import CLINIC_TZ
from app.config import settings
from app.models import (
    AuditLog,
    CarePlan,
    FamilyConsent,
    Notification,
    NurseProfile,
    Patient,
    PatientFile,
    Role,
    User,
    Visit,
    VisitAssignmentHistory,
    VisitEvent,
    VisitReport,
)
from app.push_service import send_push_to_user
from app.replacement_engine import COVER_TRAVEL_BUFFER_MINUTES, _haversine_km, notify_admins
from app.schedule_util import (
    compute_visit_window_utc,
    find_nurse_conflict,
    find_nurse_unavailability_conflict,
)

DISCHARGE_DOCS_DIR = Path("data/discharge_docs")

LOCATION_CATALOG: dict[str, dict[str, list[str]]] = {
    "Maharashtra": {
        "Mumbai": [
            "Andheri West",
            "Andheri East",
            "Bandra East",
            "Bandra West",
            "Borivali",
            "Chembur",
            "Dadar",
            "Juhu",
            "Powai",
            "Worli",
        ],
        "Thane": ["Thane West", "Thane East", "Ghodbunder Road", "Vartak Nagar"],
        "Navi Mumbai": ["Vashi", "Nerul", "Kharghar", "Airoli", "Belapur"],
        "Pune": ["Baner", "Koregaon Park", "Kothrud", "Viman Nagar", "Wakad"],
    },
}


def validate_controlled_location(state: str, city: str, area: str) -> tuple[str, str, str]:
    """Normalize and validate state, city, and area against LOCATION_CATALOG."""
    s_clean = (state or "Maharashtra").strip()
    c_clean = (city or "").strip()
    a_clean = (area or "").strip()

    matched_state = next((k for k in LOCATION_CATALOG if k.lower() == s_clean.lower()), None)
    if not matched_state:
        raise HTTPException(status_code=422, detail="Selected state is not supported")

    cities = LOCATION_CATALOG[matched_state]
    matched_city = next((k for k in cities if k.lower() == c_clean.lower()), None)
    if not matched_city:
        raise HTTPException(status_code=422, detail="Selected city is not in the controlled list")

    areas = cities[matched_city]
    matched_area = next((a for a in areas if a.lower() == a_clean.lower()), None)
    if not matched_area:
        raise HTTPException(status_code=422, detail="Selected area is not in the controlled list")

    return matched_state, matched_city, matched_area


def create_signed_doc_token(plan_id: int, user_id: int, ttl_seconds: int = 300) -> str:
    exp = int(time.time()) + ttl_seconds
    payload = f"{plan_id}:{user_id}:{exp}"
    sig = hmac.new(settings.jwt_secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    raw = f"{payload}:{sig}".encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii")


def verify_signed_doc_token(token: str, plan_id: int) -> int | None:
    try:
        decoded = base64.urlsafe_b64decode(token.encode("ascii")).decode("utf-8")
        p_id_s, u_id_s, exp_s, sig = decoded.split(":", 3)
        if int(p_id_s) != plan_id or int(exp_s) < int(time.time()):
            return None
        payload = f"{p_id_s}:{u_id_s}:{exp_s}"
        expected = hmac.new(settings.jwt_secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        return int(u_id_s)
    except Exception:
        return None


def map_discharge_visit_status(
    v: Visit,
    *,
    has_report: bool = False,
    event: VisitEvent | None = None,
) -> str:
    """Map Visit + VisitEvent + VisitReport to the clean display status."""
    st = (v.status or "").upper()
    if st == "CANCELLED":
        return "Cancelled"
    if st in ("MISSED", "NOT_COMPLETED"):
        return "Not completed"
    if st == "COMPLETED":
        if event and event.finished_at and not has_report:
            return "Visit done / report pending"
        return "Completed"
    if event and event.finished_at and not has_report:
        return "Visit done / report pending"
    if st in ("IN_PROGRESS", "ARRIVED") or (event and event.arrived_at and not event.finished_at):
        return "Ongoing"
    if not v.nurse_id or st == "UNASSIGNED":
        return "Needs nurse"
    if not getattr(v, "patient_accepted", True):
        return "Pending patient acceptance"
    return "Confirmed"


def _short_name(full_name: str | None) -> str:
    parts = [p for p in (full_name or "").strip().split() if p]
    if not parts:
        return "User"
    if len(parts) == 1:
        return parts[0]
    return f"{parts[0]} {parts[1][0].upper()}."


def notify_patient_and_family_discharge(
    db: Session,
    patient_id: int,
    in_app_text: str,
    push_body: str,
    plan_id: int,
) -> None:
    target_ids: list[int] = []
    pat = db.query(Patient).filter(Patient.id == patient_id).first()
    if pat and pat.patient_user_id:
        target_ids.append(pat.patient_user_id)
    for (fid,) in db.query(FamilyConsent.family_user_id).filter(FamilyConsent.patient_id == patient_id).all():
        if fid and fid not in target_ids:
            target_ids.append(fid)
    for uid in target_ids:
        db.add(Notification(user_id=uid, text=in_app_text))
    db.flush()
    for uid in target_ids:
        send_push_to_user(
            db,
            uid,
            "VivoQuest",
            push_body,
            data={"type": "discharge_plan", "plan_id": plan_id},
        )


def list_nurses_for_discharge_plan(
    db: Session,
    city: str,
    area: str,
    visit_dates: list[str],
    visit_time: str = "10:00 AM",
) -> list[dict]:
    """Return active nurses in the same city with availability across the proposed dates."""
    nurse_role = db.query(Role).filter(Role.name == "nurse").first()
    if not nurse_role:
        return []
    rows = (
        db.query(User, NurseProfile)
        .join(NurseProfile, NurseProfile.nurse_id == User.id)
        .filter(
            User.role_id == nurse_role.id,
            User.is_active.is_(True),
            NurseProfile.is_active.is_(True),
            NurseProfile.staff_type == "nursing",
        )
        .all()
    )
    out = []
    city_low = (city or "").strip().lower()
    area_low = (area or "").strip().lower()
    for u, prof in rows:
        prof_city = (prof.city or "").strip().lower()
        zones = [z.strip().lower() for z in (prof.service_zones or []) if z]
        if city_low and prof_city and prof_city != city_low and city_low not in zones:
            continue
        has_clash = False
        for d_str in visit_dates:
            try:
                s_utc, e_utc, _ = compute_visit_window_utc(d_str, visit_time, 60)
            except Exception:
                continue
            e_buf = e_utc + timedelta(minutes=COVER_TRAVEL_BUFFER_MINUTES)
            if find_nurse_unavailability_conflict(db, u.id, s_utc, e_buf):
                has_clash = True
                break
            vc, _ = find_nurse_conflict(db, u.id, s_utc, e_buf)
            if vc:
                has_clash = True
                break
        if has_clash:
            continue
        area_match = area_low in zones if area_low else True
        out.append(
            {
                "id": u.id,
                "display_name": _short_name(u.full_name),
                "city": prof.city,
                "area_match": area_match,
                "free_for_all": True,
                "distance_km": 1.2 if area_match else 3.5,
            }
        )
    out.sort(key=lambda r: (not r["area_match"], r["distance_km"], r["display_name"].lower()))
    return out


def schedule_discharge_plan_visits(
    db: Session,
    plan_id: int,
    schedule_items: list[dict],
    admin_user: User,
    *,
    admin_notes: str = "",
    acquire_lock_fn=None,
) -> list[Visit]:
    """Transactionally create all visits for a discharge plan, checking city/area, past dates, and nurse clashes."""
    now = datetime.now(timezone.utc)
    today_ist = datetime.now(CLINIC_TZ).date()

    plan = db.query(CarePlan).filter(CarePlan.id == plan_id).with_for_update().first()
    if not plan:
        raise HTTPException(status_code=404, detail="Discharge plan not found")
    if (plan.status or "").lower() in ("scheduled", "cancelled", "rejected"):
        raise HTTPException(status_code=409, detail=f"Discharge plan is already {plan.status}")
    if not schedule_items:
        raise HTTPException(status_code=422, detail="At least one visit date is required")

    existing_visits = db.query(Visit).filter(Visit.plan_id == plan.id).count()
    if existing_visits > 0:
        raise HTTPException(status_code=409, detail="Visits for this plan have already been created")

    state, city, area = validate_controlled_location(
        getattr(plan, "service_state", "Maharashtra"),
        getattr(plan, "service_city", "Mumbai"),
        getattr(plan, "service_area", "Andheri West"),
    )

    seen_dates: set[str] = set()
    nurse_ids_to_lock = sorted({int(it["nurse_id"]) for it in schedule_items if it.get("nurse_id")})
    if acquire_lock_fn:
        for nid in nurse_ids_to_lock:
            acquire_lock_fn(db, nid)

    created: list[Visit] = []
    total = len(schedule_items)
    notified_nurses: set[int] = set()

    for idx, item in enumerate(schedule_items, start=1):
        v_date_s = str(item["visit_date"]).strip()
        v_time_s = str(item.get("visit_time") or "10:00 AM").strip()
        try:
            v_date = date.fromisoformat(v_date_s)
        except ValueError:
            raise HTTPException(status_code=422, detail=f"Invalid date: {v_date_s}")
        if v_date < today_ist:
            raise HTTPException(status_code=422, detail=f"Past date not allowed: {v_date_s}")
        if v_date_s in seen_dates:
            raise HTTPException(status_code=422, detail=f"Duplicate visit date: {v_date_s}")
        seen_dates.add(v_date_s)

        nid = item.get("nurse_id")
        if nid is not None:
            nid = int(nid)
            nurse = db.query(User).filter(User.id == nid, User.is_active.is_(True)).first()
            prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nid, NurseProfile.is_active.is_(True)).first()
            if not nurse or not prof:
                raise HTTPException(status_code=404, detail=f"Nurse #{nid} not found or inactive")
            if (prof.city or "").strip().lower() != city.lower():
                raise HTTPException(
                    status_code=400,
                    detail=f"Nurse {_short_name(nurse.full_name)} is in {prof.city}, not {city}",
                )
            s_utc, e_utc, _ = compute_visit_window_utc(v_date_s, v_time_s, 60)
            e_buf = e_utc + timedelta(minutes=COVER_TRAVEL_BUFFER_MINUTES)
            if find_nurse_unavailability_conflict(db, nid, s_utc, e_buf):
                raise HTTPException(status_code=409, detail=f"Nurse {_short_name(nurse.full_name)} is unavailable on {v_date_s}")
            vc, cr_c = find_nurse_conflict(db, nid, s_utc, e_buf)
            if vc or cr_c:
                raise HTTPException(status_code=409, detail=f"Nurse {_short_name(nurse.full_name)} has a clash on {v_date_s}")
            notified_nurses.add(nid)
            v_status = "CONFIRMED"
        else:
            s_utc, e_utc, _ = compute_visit_window_utc(v_date_s, v_time_s, 60)
            v_status = "UNASSIGNED"

        v = Visit(
            patient_id=plan.patient_id,
            plan_id=plan.id,
            main_nurse_id=nid,
            nurse_id=nid,
            visit_date=v_date_s,
            original_visit_date=v_date_s,
            visit_time=v_time_s,
            visit_number=idx,
            visit_total=total,
            service_state=state,
            service_city=city,
            service_area=area,
            status=v_status,
            nurse_accepted=False,
            patient_accepted=False,
            scheduled_start_utc=s_utc,
            scheduled_end_utc=e_utc,
            needs_nurse=(nid is None),
            assigned_at=now if nid else None,
        )
        db.add(v)
        db.flush()
        if nid:
            db.add(
                VisitAssignmentHistory(
                    visit_id=v.id,
                    from_nurse=None,
                    to_nurse=nid,
                    reason=f"Scheduled from discharge plan #{plan.id}",
                    mode="ADMIN",
                )
            )
        created.append(v)

    plan.status = "scheduled"
    plan.scheduled_at = now
    plan.visit_count = total
    plan.reviewed_by = admin_user.id
    plan.reviewed_at = now
    if admin_notes.strip():
        plan.admin_notes = admin_notes.strip()
    plan.updated_at = now

    for nid in notified_nurses:
        db.add(
            Notification(
                user_id=nid,
                text=f"{total} new discharge-plan visits assigned in {city}, {area}.",
            )
        )
    notify_patient_and_family_discharge(
        db,
        plan.patient_id,
        f"Your {total} home visits are scheduled. Please open VivoQuest to accept them.",
        "Your visits are scheduled. Open VivoQuest.",
        plan.id,
    )
    db.add(
        AuditLog(
            user_id=admin_user.id,
            action="discharge_plan_scheduled",
            resource=f"care_plan:{plan.id}",
            details=f"visits={total}, city={city}, area={area}",
        )
    )
    db.commit()
    for nid in notified_nurses:
        send_push_to_user(
            db,
            nid,
            "VivoQuest",
            "New visits assigned. Open VivoQuest.",
            data={"type": "visits_assigned", "plan_id": plan.id},
        )
    return created


def send_next_day_visit_reminders(db: Session) -> int:
    """Send 1-day-before reminders (IST) to patient and linked family without health details."""
    now = datetime.now(timezone.utc)
    tomorrow_s = (datetime.now(CLINIC_TZ).date() + timedelta(days=1)).isoformat()
    visits = (
        db.query(Visit)
        .filter(
            Visit.visit_date == tomorrow_s,
            Visit.status.notin_(("CANCELLED", "COMPLETED")),
            Visit.last_patient_reminder_at.is_(None),
        )
        .all()
    )
    sent = 0
    for v in visits:
        notify_patient_and_family_discharge(
            db,
            v.patient_id,
            f"Reminder: home visit scheduled tomorrow ({v.visit_date} at {v.visit_time}).",
            "Reminder: you have a home visit tomorrow. Open VivoQuest.",
            v.plan_id or 0,
        )
        v.last_patient_reminder_at = now
        sent += 1
    if sent:
        db.commit()
    return sent

"""Schedule conflict detection, advisory locking, and slot suggestions."""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.care_client import care_client
from app.config import settings
from app.models import CareRequest, NurseUnavailability, Patient, Visit

IST = ZoneInfo("Asia/Kolkata")
TERMINAL_VISIT_STATUSES = ("COMPLETED", "CANCELLED")


def parse_visit_start_ist(visit_date: str, visit_time: str) -> datetime:
    """Parse YYYY-MM-DD and time string (e.g. '10:00 AM' or '14:30') into Asia/Kolkata datetime."""
    d_str = (visit_date or "").strip()[:10]
    t_str = (visit_time or "10:00 AM").strip().upper()
    year, month, day = map(int, d_str.split("-"))

    m12 = re.match(r"^(\d{1,2}):(\d{2})\s*(AM|PM)$", t_str)
    if m12:
        hr = int(m12.group(1))
        mn = int(m12.group(2))
        ampm = m12.group(3)
        if hr == 12:
            hr = 0 if ampm == "AM" else 12
        elif ampm == "PM":
            hr += 12
        return datetime(year, month, day, hr, mn, tzinfo=IST)

    m24 = re.match(r"^(\d{1,2}):(\d{2})(?::\d{2})?$", t_str)
    if m24:
        return datetime(year, month, day, int(m24.group(1)), int(m24.group(2)), tzinfo=IST)

    raise ValueError(f"Invalid visit_time format: {visit_time}")


def compute_visit_window_utc(
    visit_date: str,
    visit_time: str,
    duration_minutes: int | None = None,
    buffer_minutes: int | None = None,
) -> tuple[datetime, datetime, datetime]:
    """Return (start_utc, end_utc, end_with_buffer_utc)."""
    dur = duration_minutes or settings.default_visit_duration_minutes
    buf = settings.travel_buffer_minutes if buffer_minutes is None else buffer_minutes
    start_ist = parse_visit_start_ist(visit_date, visit_time)
    start_utc = start_ist.astimezone(timezone.utc)
    end_utc = start_utc + timedelta(minutes=dur)
    end_buf_utc = end_utc + timedelta(minutes=buf)
    return start_utc, end_utc, end_buf_utc


def compute_care_request_window_utc(req: CareRequest) -> tuple[datetime, datetime]:
    """Return (start_utc, end_with_buffer_utc) for an ASSIGNED CareRequest."""
    d_str = (req.start_date or "").strip()[:10]
    year, month, day = map(int, d_str.split("-"))
    ctype = (req.care_type or "").upper().strip()
    if ctype == "FEW_HOURS":
        start_ist = datetime(year, month, day, 9, 0, tzinfo=IST)
        dur_mins = 240
    elif ctype == "FULL_DAY":
        start_ist = datetime(year, month, day, 9, 0, tzinfo=IST)
        dur_mins = 480
    else:
        # BED_CARE: blocks full 24h * days (default 1 day if unspecified)
        start_ist = datetime(year, month, day, 0, 0, tzinfo=IST)
        m = re.search(r"(\d+)\s*day", (req.duration_text or "").lower())
        days = int(m.group(1)) if m else 1
        dur_mins = max(1, days) * 1440
    start_utc = start_ist.astimezone(timezone.utc)
    end_buf_utc = start_utc + timedelta(minutes=dur_mins + settings.travel_buffer_minutes)
    return start_utc, end_buf_utc


def acquire_nurse_lock(db: Session, nurse_id: int | None) -> None:
    if not nurse_id:
        return
    if db.bind and db.bind.dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": 1_000_000_000 + int(nurse_id)})


def acquire_patient_lock(db: Session, patient_id: int | None) -> None:
    if not patient_id:
        return
    if db.bind and db.bind.dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": 2_000_000_000 + int(patient_id)})


def _windows_overlap(a_start: datetime, a_end: datetime, b_start: datetime, b_end: datetime) -> bool:
    return a_start < b_end and b_start < a_end


def find_nurse_conflict(
    db: Session,
    nurse_id: int,
    start_utc: datetime,
    end_buf_utc: datetime,
    exclude_visit_id: int | None = None,
    exclude_care_request_id: int | None = None,
    buffer_minutes: int | None = None,
) -> tuple[Visit | None, CareRequest | None]:
    """Return (conflicting_visit, conflicting_care_request) if nurse has an overlap."""
    q = db.query(Visit).filter(
        Visit.nurse_id == nurse_id,
        Visit.status.notin_(TERMINAL_VISIT_STATUSES),
    )
    if exclude_visit_id is not None:
        q = q.filter(Visit.id != exclude_visit_id)
    for v in q.all():
        try:
            v_start, _, v_end_buf = compute_visit_window_utc(
                v.visit_date, v.visit_time, v.duration_minutes, buffer_minutes=buffer_minutes
            )
        except ValueError:
            continue
        if _windows_overlap(start_utc, end_buf_utc, v_start, v_end_buf):
            return v, None

    cq = db.query(CareRequest).filter(
        CareRequest.assigned_nurse_id == nurse_id,
        CareRequest.status.in_(["ASSIGNED", "confirmed"]),
    )
    if exclude_care_request_id is not None:
        cq = cq.filter(CareRequest.id != exclude_care_request_id)
    for req in cq.all():
        try:
            r_start, r_end_buf = compute_care_request_window_utc(req)
        except ValueError:
            continue
        if _windows_overlap(start_utc, end_buf_utc, r_start, r_end_buf):
            return None, req

    return None, None


def find_nurse_unavailability_conflict(
    db: Session,
    nurse_id: int,
    start_utc: datetime,
    end_buf_utc: datetime,
) -> NurseUnavailability | None:
    """Return an APPROVED unavailability window overlapping [start_utc, end_buf_utc)."""
    rows = (
        db.query(NurseUnavailability)
        .filter(
            NurseUnavailability.nurse_id == nurse_id,
            NurseUnavailability.status == "APPROVED",
        )
        .all()
    )
    for u in rows:
        u_start = u.start_at if u.start_at.tzinfo else u.start_at.replace(tzinfo=timezone.utc)
        u_end = u.end_at if u.end_at.tzinfo else u.end_at.replace(tzinfo=timezone.utc)
        if _windows_overlap(start_utc, end_buf_utc, u_start, u_end):
            return u
    return None


def raise_if_nurse_unavailable(
    db: Session,
    nurse_id: int,
    start_utc: datetime,
    end_buf_utc: datetime,
    caller_role: str,
    visit_date: str,
    duration_minutes: int | None = None,
) -> None:
    u = find_nurse_unavailability_conflict(db, nurse_id, start_utc, end_buf_utc)
    if not u:
        return
    suggested = compute_suggested_slots(db, nurse_id, visit_date, duration_minutes)
    if caller_role == "patient":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "NURSE_TIME_CONFLICT",
                "message": "This nurse isn't available at that time. Please choose another time.",
                "suggested_slots": suggested,
            },
        )
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail={
            "code": "NURSE_TIME_CONFLICT",
            "message": f"Nurse is unavailable ({u.type}) from {u.start_at.isoformat()} to {u.end_at.isoformat()}.",
            "unavailability_id": u.id,
            "unavailability_type": u.type,
            "suggested_slots": suggested,
        },
    )


def find_patient_conflict(
    db: Session,
    patient_id: int,
    start_utc: datetime,
    end_buf_utc: datetime,
    exclude_visit_id: int | None = None,
) -> Visit | None:
    """Return conflicting Visit if patient has two overlapping non-terminal visits."""
    q = db.query(Visit).filter(
        Visit.patient_id == patient_id,
        Visit.status.notin_(TERMINAL_VISIT_STATUSES),
    )
    if exclude_visit_id is not None:
        q = q.filter(Visit.id != exclude_visit_id)
    for v in q.all():
        v_start, _, v_end_buf = compute_visit_window_utc(v.visit_date, v.visit_time, v.duration_minutes)
        if _windows_overlap(start_utc, end_buf_utc, v_start, v_end_buf):
            return v
    return None


def compute_suggested_slots(
    db: Session,
    nurse_id: int,
    visit_date: str,
    duration_minutes: int | None = None,
    limit: int = 3,
    exclude_visit_id: int | None = None,
) -> list[str]:
    """Return up to `limit` free 30-min-stepped slots between 08:00 AM and 06:30 PM."""
    dur = duration_minutes or settings.default_visit_duration_minutes
    suggestions: list[str] = []
    for hour in range(8, 19):
        for minute in (0, 30):
            if hour == 18 and minute > 30:
                continue
            h12 = hour % 12 or 12
            ampm = "AM" if hour < 12 else "PM"
            slot_label = f"{h12:02d}:{minute:02d} {ampm}"
            s_utc, _, e_buf_utc = compute_visit_window_utc(visit_date, slot_label, dur)
            cv, cr = find_nurse_conflict(
                db, nurse_id, s_utc, e_buf_utc, exclude_visit_id=exclude_visit_id
            )
            cu = find_nurse_unavailability_conflict(db, nurse_id, s_utc, e_buf_utc)
            if cv is None and cr is None and cu is None:
                suggestions.append(slot_label)
                if len(suggestions) >= limit:
                    return suggestions
    return suggestions


def _lookup_patient_name(db: Session, patient_id: int) -> str:
    pat = db.query(Patient).filter(Patient.id == patient_id).first()
    if not pat:
        return f"Patient #{patient_id}"
    try:
        data = care_client.get_patient(pat.care_patient_id)
        return data.get("name") or f"Patient #{patient_id}"
    except Exception:
        return f"Patient #{patient_id}"


def raise_nurse_conflict_409(
    db: Session,
    caller_role: str,
    nurse_id: int,
    visit_date: str,
    duration_minutes: int | None = None,
    conflict_visit: Visit | None = None,
    conflict_care_req: CareRequest | None = None,
    exclude_visit_id: int | None = None,
) -> None:
    suggested = compute_suggested_slots(
        db, nurse_id, visit_date, duration_minutes, exclude_visit_id=exclude_visit_id
    )
    if caller_role == "patient":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "NURSE_TIME_CONFLICT",
                "message": "This nurse isn't available at that time. Please choose another time.",
                "suggested_slots": suggested,
            },
        )

    if conflict_visit is not None:
        pat_name = _lookup_patient_name(db, conflict_visit.patient_id)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "NURSE_TIME_CONFLICT",
                "message": f"Nurse already has visit #{conflict_visit.id} with {pat_name} on {conflict_visit.visit_date} at {conflict_visit.visit_time}.",
                "conflicting_visit_id": conflict_visit.id,
                "patient_name": pat_name,
                "conflicting_date": conflict_visit.visit_date,
                "conflicting_time": conflict_visit.visit_time,
                "suggested_slots": suggested,
            },
        )

    if conflict_care_req is not None:
        pat_name = _lookup_patient_name(db, conflict_care_req.patient_id)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "NURSE_TIME_CONFLICT",
                "message": f"Nurse is assigned to extra care request #{conflict_care_req.id} ({conflict_care_req.care_type}) for {pat_name} starting {conflict_care_req.start_date}.",
                "conflicting_care_request_id": conflict_care_req.id,
                "patient_name": pat_name,
                "conflicting_date": conflict_care_req.start_date,
                "conflicting_time": conflict_care_req.care_type,
                "suggested_slots": suggested,
            },
        )


def raise_patient_conflict_409(
    db: Session,
    caller_role: str,
    conflict_visit: Visit,
) -> None:
    if caller_role == "patient":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "PATIENT_TIME_CONFLICT",
                "message": "You already have another visit scheduled at that time. Please choose another time.",
                "conflicting_visit_id": conflict_visit.id,
                "conflicting_date": conflict_visit.visit_date,
                "conflicting_time": conflict_visit.visit_time,
            },
        )
    pat_name = _lookup_patient_name(db, conflict_visit.patient_id)
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail={
            "code": "PATIENT_TIME_CONFLICT",
            "message": f"{pat_name} already has overlapping visit #{conflict_visit.id} on {conflict_visit.visit_date} at {conflict_visit.visit_time}.",
            "conflicting_visit_id": conflict_visit.id,
            "patient_name": pat_name,
            "conflicting_date": conflict_visit.visit_date,
            "conflicting_time": conflict_visit.visit_time,
        },
    )

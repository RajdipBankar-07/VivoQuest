"""Helpers to expand approved plan medicines/nutrition into daily reminders."""

from datetime import datetime, timedelta, timezone
import json
import re

from sqlalchemy.orm import Session

from app.models import CarePlan, Reminder


def parse_times_of_day(timing: str) -> list[str]:
    """Split medicine timing text into time-of-day slots, or return original text."""
    t = (timing or "").strip().lower()
    if not t:
        return ["Daily"]
    if "when needed" in t or "sos" in t or "prn" in t or "as needed" in t:
        return ["When needed"]

    explicit = [slot for slot in ("morning", "afternoon", "evening", "night") if slot in t]
    if explicit:
        return [s.title() for s in explicit]

    if "thrice" in t or "3 times" in t or "tid" in t:
        return ["Morning", "Afternoon", "Night"]
    if "twice" in t or "2 times" in t or "bd" in t:
        return ["Morning", "Night"]
    if "once" in t or "1 time" in t or "od" in t:
        return ["Morning"]

    return [timing.strip()]


def compute_end_date(duration: str, start_dt: datetime) -> str | None:
    """Compute inclusive YYYY-MM-DD end date for durations like '5 days' or '2 weeks'."""
    d = (duration or "").strip().lower()
    m = re.search(r"(\d+)\s*(day|days|week|weeks)", d)
    if not m:
        return None
    count = int(m.group(1))
    days = count * 7 if "week" in m.group(2) else count
    end_dt = start_dt.date() + timedelta(days=max(0, days - 1))
    return end_dt.isoformat()


def create_reminders_for_plan(db: Session, plan: CarePlan) -> int:
    """Deactivate old active reminders for this patient and create new ones from plan."""
    db.query(Reminder).filter(
        Reminder.patient_id == plan.patient_id, Reminder.is_active.is_(True)
    ).update({"is_active": False})

    plan_data = json.loads(plan.plan_json)
    start_dt = plan.reviewed_at or plan.created_at or datetime.now(timezone.utc)
    created = 0

    for med in plan_data.get("medicines", []):
        timing_raw = str(med.get("timing", "")).strip()
        duration_raw = str(med.get("duration", "")).strip()
        end_date = compute_end_date(duration_raw, start_dt)
        for slot in parse_times_of_day(timing_raw):
            db.add(
                Reminder(
                    patient_id=plan.patient_id,
                    plan_id=plan.id,
                    reminder_type="medicine",
                    title=str(med.get("name", "")).strip(),
                    dose=str(med.get("dose", "")).strip(),
                    timing=timing_raw,
                    time_of_day=slot,
                    duration=duration_raw,
                    end_date=end_date,
                    is_active=True,
                )
            )
            created += 1

    for advice in plan_data.get("nutrition_advice", []):
        if str(advice).strip():
            db.add(
                Reminder(
                    patient_id=plan.patient_id,
                    plan_id=plan.id,
                    reminder_type="nutrition",
                    title="Nutrition Advice",
                    advice_text=str(advice).strip(),
                    is_active=True,
                )
            )
            created += 1

    return created


def backfill_approved_plan_reminders(db: Session) -> int:
    """Idempotently create reminders for any APPROVED plan that currently has none."""
    approved_plans = (
        db.query(CarePlan)
        .filter(CarePlan.status == "APPROVED")
        .order_by(CarePlan.id.asc())
        .all()
    )
    total_created = 0
    for plan in approved_plans:
        exists = db.query(Reminder.id).filter(Reminder.plan_id == plan.id).first()
        if not exists:
            total_created += create_reminders_for_plan(db, plan)
    if total_created:
        db.commit()
    return total_created

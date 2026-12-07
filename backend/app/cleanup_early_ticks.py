"""
One-off script to inspect (dry-run by default) or un-tick (--apply) today's
ReminderTick rows recorded before their scheduled slot time.

Usage:
  python -m app.cleanup_early_ticks          # dry-run
  python -m app.cleanup_early_ticks --apply  # deletes early ticks
"""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone

from app.alerts_service import CLINIC_TZ, MEDICINE_SLOT_SCHEDULE
from app.config import settings
from app.database import SessionLocal
from app.models import Reminder, ReminderTick


def find_early_ticks_for_today(db) -> list[tuple[ReminderTick, Reminder, str]]:
    now_local = datetime.now(CLINIC_TZ)
    today_str = now_local.date().isoformat()
    rows = (
        db.query(ReminderTick, Reminder)
        .join(Reminder, ReminderTick.reminder_id == Reminder.id)
        .filter(ReminderTick.tick_date == today_str)
        .all()
    )
    early: list[tuple[ReminderTick, Reminder, str]] = []
    for tick, rem in rows:
        if (rem.reminder_type or "medicine").lower() != "medicine":
            continue
        slot_l = (rem.time_of_day or "").strip().lower()
        if slot_l not in MEDICINE_SLOT_SCHEDULE:
            continue
        hr, mn, label = MEDICINE_SLOT_SCHEDULE[slot_l]
        slot_dt = datetime(now_local.year, now_local.month, now_local.day, hr, mn, tzinfo=CLINIC_TZ)
        earliest_dt = slot_dt - timedelta(minutes=settings.early_tick_minutes)
        taken_utc = tick.taken_at if tick.taken_at.tzinfo else tick.taken_at.replace(tzinfo=timezone.utc)
        taken_local = taken_utc.astimezone(CLINIC_TZ)
        if taken_local < earliest_dt:
            early.append((tick, rem, label))
    return early


def main() -> None:
    parser = argparse.ArgumentParser(description="Clean up today's early reminder ticks.")
    parser.add_argument("--apply", action="store_true", help="Delete early ticks (default is dry-run).")
    args = parser.parse_args()

    db = SessionLocal()
    try:
        early = find_early_ticks_for_today(db)
        if not early:
            print("No early ticks found for today.")
            return
        print(f"Found {len(early)} early tick(s) for today:")
        for tick, rem, label in early:
            print(
                f"  tick_id={tick.id} reminder_id={rem.id} ({rem.title} - {rem.time_of_day}) "
                f"taken_at={tick.taken_at.isoformat()} slot={label}"
            )
        if not args.apply:
            print("Dry-run only. Re-run with --apply to remove these ticks.")
            return

        today_str = datetime.now(CLINIC_TZ).date().isoformat()
        for tick, rem, _label in early:
            db.delete(tick)
            if rem.last_done_date == today_str:
                rem.last_done_date = None
        db.commit()
        print(f"Removed {len(early)} early tick(s).")
    finally:
        db.close()


if __name__ == "__main__":
    main()

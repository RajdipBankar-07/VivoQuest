"""Clinical threshold configuration, visit-to-visit comparison, and intelligent Health Alerts."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.models import CarePlan, ClinicalThresholdConfig, HealthAlert, Reminder, Visit
from app.vitals_config import VITALS_SAFE_RANGES

DEFAULT_CLINICAL_THRESHOLDS: list[dict] = [
    {
        "vital_key": "bp_systolic",
        "label": "Blood Pressure (Systolic)",
        "unit": "mmHg",
        "min_value": VITALS_SAFE_RANGES["bp_systolic"]["min"],
        "max_value": VITALS_SAFE_RANGES["bp_systolic"]["max"],
        "urgent_min": 80.0,
        "urgent_max": 180.0,
        "delta_alert_threshold": 20.0,
    },
    {
        "vital_key": "bp_diastolic",
        "label": "Blood Pressure (Diastolic)",
        "unit": "mmHg",
        "min_value": VITALS_SAFE_RANGES["bp_diastolic"]["min"],
        "max_value": VITALS_SAFE_RANGES["bp_diastolic"]["max"],
        "urgent_min": 50.0,
        "urgent_max": 115.0,
        "delta_alert_threshold": 15.0,
    },
    {
        "vital_key": "pulse",
        "label": "Pulse",
        "unit": "bpm",
        "min_value": VITALS_SAFE_RANGES["pulse"]["min"],
        "max_value": VITALS_SAFE_RANGES["pulse"]["max"],
        "urgent_min": 40.0,
        "urgent_max": 130.0,
        "delta_alert_threshold": 20.0,
    },
    {
        "vital_key": "spo2",
        "label": "Oxygen Level (SpO2)",
        "unit": "%",
        "min_value": VITALS_SAFE_RANGES["spo2"]["min"],
        "max_value": VITALS_SAFE_RANGES["spo2"]["max"],
        "urgent_min": 88.0,
        "urgent_max": 100.0,
        "delta_alert_threshold": 3.0,
    },
    {
        "vital_key": "temperature_f",
        "label": "Body Temperature",
        "unit": "°F",
        "min_value": VITALS_SAFE_RANGES["temperature_f"]["min"],
        "max_value": VITALS_SAFE_RANGES["temperature_f"]["max"],
        "urgent_min": 94.0,
        "urgent_max": 102.5,
        "delta_alert_threshold": 1.5,
    },
    {
        "vital_key": "temperature_c",
        "label": "Body Temperature",
        "unit": "°C",
        "min_value": VITALS_SAFE_RANGES["temperature_c"]["min"],
        "max_value": VITALS_SAFE_RANGES["temperature_c"]["max"],
        "urgent_min": 34.4,
        "urgent_max": 39.2,
        "delta_alert_threshold": 0.8,
    },
]

# Prescribed slot schedule (hour, minute, label) + 90-minute grace period
MEDICINE_SLOT_SCHEDULE: dict[str, tuple[int, int, str]] = {
    "morning": (8, 0, "8:00 AM"),
    "afternoon": (13, 0, "1:00 PM"),
    "evening": (18, 0, "6:00 PM"),
    "night": (21, 0, "9:00 PM"),
}
MISSED_DOSE_GRACE_MINUTES = 90
CLINIC_TZ = ZoneInfo("Asia/Kolkata")


def ensure_default_thresholds(db: Session) -> dict[str, ClinicalThresholdConfig]:
    """Seed clinician-configurable thresholds if missing and return keyed map."""
    existing = {row.vital_key: row for row in db.query(ClinicalThresholdConfig).all()}
    created = False
    for item in DEFAULT_CLINICAL_THRESHOLDS:
        if item["vital_key"] not in existing:
            row = ClinicalThresholdConfig(**item)
            db.add(row)
            existing[item["vital_key"]] = row
            created = True
    if created:
        db.commit()
    return existing


def _parse_num(val: object) -> float | None:
    try:
        return float(str(val or "").strip().split()[0])
    except (ValueError, IndexError):
        return None


def _extract_numeric_vitals(vitals: list[dict]) -> dict[str, dict]:
    """Normalize a report's vitals list into comparable numeric entries."""
    out: dict[str, dict] = {}
    for v in vitals or []:
        name = str(v.get("name") or "").strip()
        val_str = str(v.get("value") or "").strip()
        unit = str(v.get("unit") or "").strip()
        if name == "Blood pressure" and "/" in val_str:
            parts = val_str.split()[0].split("/", 1)
            sys_v = _parse_num(parts[0])
            dia_v = _parse_num(parts[1])
            if sys_v is not None:
                out["bp_systolic"] = {"label": "Blood Pressure (Systolic)", "value": sys_v, "display": f"{int(sys_v) if sys_v.is_integer() else sys_v}", "unit": "mmHg"}
            if dia_v is not None:
                out["bp_diastolic"] = {"label": "Blood Pressure (Diastolic)", "value": dia_v, "display": f"{int(dia_v) if dia_v.is_integer() else dia_v}", "unit": "mmHg"}
        elif name == "Pulse":
            num = _parse_num(val_str)
            if num is not None:
                out["pulse"] = {"label": "Pulse", "value": num, "display": val_str, "unit": unit or "bpm"}
        elif name == "Oxygen level (SpO2)":
            num = _parse_num(val_str)
            if num is not None:
                out["spo2"] = {"label": "Oxygen Level (SpO2)", "value": num, "display": val_str, "unit": unit or "%"}
        elif name == "Blood sugar":
            num = _parse_num(val_str)
            if num is not None:
                out["blood_sugar"] = {"label": "Blood Sugar", "value": num, "display": val_str, "unit": unit or "mg/dL"}
        elif name == "Body temperature":
            num = _parse_num(val_str)
            if num is not None:
                u_low = unit.lower()
                tkey = "temperature_c" if ("c" in u_low and "f" not in u_low) else "temperature_f"
                out[tkey] = {"label": "Body Temperature", "value": num, "display": val_str, "unit": unit or ("°C" if tkey == "temperature_c" else "°F")}
        elif name == "Weight":
            num = _parse_num(val_str)
            if num is not None:
                out["weight"] = {"label": "Weight", "value": num, "display": val_str, "unit": unit or "kg"}
    return out


def build_vital_comparisons(
    db: Session,
    current_report: dict,
    previous_report: dict | None,
    patient=None,
) -> list[dict]:
    """Compare current vitals/tests against previous visit and unified care-plan/default ranges."""
    from app.metrics_service import build_visit_metrics
    from app.models import Patient

    thresholds = ensure_default_thresholds(db)
    prev_date = previous_report.get("visit_date") if previous_report else None

    if patient is None and current_report and current_report.get("patient_id"):
        patient = db.query(Patient).filter(Patient.id == current_report["patient_id"]).first()

    if patient is not None:
        metrics = build_visit_metrics(db, patient, current_report, previous_report)
        rows: list[dict] = []
        for m in metrics:
            items = m["sub_metrics"] if m.get("type") == "pair" and m.get("sub_metrics") else [m]
            for item in items:
                if not item.get("measured_this_visit"):
                    continue
                vkey = item["key"]
                cfg = thresholds.get(vkey)
                if vkey == "temperature":
                    u_low = str(item.get("unit") or "").lower()
                    cfg = thresholds.get("temperature_c" if ("c" in u_low and "f" not in u_low) else "temperature_f")
                curr_num = item.get("current_num")
                delta = item.get("delta")

                # Unified out-of-range status (from care plan range or default table)
                if item.get("out_of_range"):
                    if cfg and curr_num is not None and (
                        (cfg.urgent_min is not None and curr_num < cfg.urgent_min)
                        or (cfg.urgent_max is not None and curr_num > cfg.urgent_max)
                    ):
                        status = "urgent"
                    else:
                        status = "review"
                elif delta is not None and cfg and cfg.delta_alert_threshold is not None and abs(delta) >= cfg.delta_alert_threshold:
                    status = "attention"
                else:
                    status = "normal"

                # Friendly label for BP sub-metrics
                lbl = item["label"]
                if vkey == "bp_systolic":
                    lbl = "Blood Pressure (Systolic)"
                elif vkey == "bp_diastolic":
                    lbl = "Blood Pressure (Diastolic)"

                rows.append(
                    {
                        "vital_key": vkey,
                        "label": lbl,
                        "current_value": item["current_value"],
                        "unit": item["unit"],
                        "previous_value": item["previous_value"],
                        "previous_date": prev_date,
                        "delta": delta,
                        "direction": item["direction"],
                        "change_text": item["change_text"],
                        "status": status,
                        "range_status": item["status"],
                        "status_label": item["status_label"],
                        "normalMin": item["normalMin"],
                        "normalMax": item["normalMax"],
                        "has_range": item["has_range"],
                    }
                )
        return rows

    curr_map = _extract_numeric_vitals(current_report.get("vitals", []))
    prev_map = _extract_numeric_vitals(previous_report.get("vitals", [])) if previous_report else {}

    rows = []
    for vkey, cdata in curr_map.items():
        pdata = prev_map.get(vkey)
        cfg = thresholds.get(vkey)
        prev_val = pdata["value"] if pdata else None
        delta = round(cdata["value"] - prev_val, 2) if prev_val is not None else None
        if delta is None:
            direction = "no_previous"
            change_text = "First reading"
        elif delta > 0:
            direction = "increasing"
            change_text = f"+{delta:g} {cdata['unit']} (increased)"
        elif delta < 0:
            direction = "decreasing"
            change_text = f"{delta:g} {cdata['unit']} (decreased)"
        else:
            direction = "unchanged"
            change_text = "No change"

        status = "normal"
        if cfg:
            if (cfg.urgent_min is not None and cdata["value"] < cfg.urgent_min) or (
                cfg.urgent_max is not None and cdata["value"] > cfg.urgent_max
            ):
                status = "urgent"
            elif cdata["value"] < cfg.min_value or cdata["value"] > cfg.max_value:
                status = "review"
            elif delta is not None and cfg.delta_alert_threshold is not None and abs(delta) >= cfg.delta_alert_threshold:
                status = "attention"

        rows.append(
            {
                "vital_key": vkey,
                "label": cdata["label"],
                "current_value": cdata["display"],
                "unit": cdata["unit"],
                "previous_value": pdata["display"] if pdata else None,
                "previous_date": prev_date,
                "delta": delta,
                "direction": direction,
                "change_text": change_text,
                "status": status,
            }
        )
    return rows


def _upsert_alert(
    db: Session,
    *,
    patient_id: int,
    alert_type: str,
    category: str,
    priority: str,
    title: str,
    message: str,
    details: dict,
    source_ref: str,
    is_critical: bool = False,
) -> HealthAlert:
    existing = (
        db.query(HealthAlert)
        .filter(HealthAlert.patient_id == patient_id, HealthAlert.source_ref == source_ref)
        .first()
    )
    if existing:
        return existing
    alert = HealthAlert(
        patient_id=patient_id,
        alert_type=alert_type,
        category=category,
        priority=priority,
        title=title,
        message=message,
        details_json=json.dumps(details),
        source_ref=source_ref,
        is_critical=is_critical,
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)
    return alert


def evaluate_visit_report_alerts(
    db: Session,
    *,
    visit: Visit,
    current_report: dict,
    previous_report: dict | None,
) -> list[HealthAlert]:
    """Generate clinical threshold & comparison alerts when a visit report is submitted."""
    comparisons = build_vital_comparisons(db, current_report, previous_report)
    created: list[HealthAlert] = []
    thresholds = ensure_default_thresholds(db)

    for cmp_row in comparisons:
        vkey = cmp_row["vital_key"]
        cfg = thresholds.get(vkey)
        status = cmp_row["status"]
        if status == "urgent":
            created.append(
                _upsert_alert(
                    db,
                    patient_id=visit.patient_id,
                    alert_type="vital_threshold",
                    category="health",
                    priority="urgent",
                    title=f"Urgent Review: {cmp_row['label']}",
                    message=(
                        f"Your {cmp_row['label'].lower()} reading ({cmp_row['current_value']} {cmp_row['unit']}) "
                        "is outside the configured clinical review range. Please contact your doctor or hospital for advice."
                    ),
                    details={
                        **cmp_row,
                        "visit_id": visit.id,
                        "visit_date": visit.visit_date,
                        "configured_range": (
                            f"{cmp_row['normalMin']:g}–{cmp_row['normalMax']:g} {cmp_row.get('unit', '')}".strip()
                            if cmp_row.get("normalMin") is not None and cmp_row.get("normalMax") is not None
                            else (f"{cfg.min_value:g}–{cfg.max_value:g} {cfg.unit}" if cfg else "")
                        ),
                        "recommendation": "Please contact your doctor or hospital immediately for advice.",
                    },
                    source_ref=f"visit:{visit.id}:vital:{vkey}",
                    is_critical=True,
                )
            )
        elif status == "review":
            created.append(
                _upsert_alert(
                    db,
                    patient_id=visit.patient_id,
                    alert_type="vital_threshold",
                    category="health",
                    priority="review",
                    title=f"Doctor Review Needed: {cmp_row['label']}",
                    message=(
                        f"Your {cmp_row['label'].lower()} ({cmp_row['current_value']} {cmp_row['unit']}) "
                        "is outside the configured range. Please contact your doctor or hospital for advice."
                    ),
                    details={
                        **cmp_row,
                        "visit_id": visit.id,
                        "visit_date": visit.visit_date,
                        "configured_range": (
                            f"{cmp_row['normalMin']:g}–{cmp_row['normalMax']:g} {cmp_row.get('unit', '')}".strip()
                            if cmp_row.get("normalMin") is not None and cmp_row.get("normalMax") is not None
                            else (f"{cfg.min_value:g}–{cfg.max_value:g} {cfg.unit}" if cfg else "")
                        ),
                        "recommendation": "Please contact your doctor or hospital for advice.",
                    },
                    source_ref=f"visit:{visit.id}:vital:{vkey}",
                    is_critical=False,
                )
            )
        elif status == "attention" and cmp_row["previous_value"] is not None:
            direction_word = "increased" if (cmp_row["delta"] or 0) > 0 else "decreased"
            created.append(
                _upsert_alert(
                    db,
                    patient_id=visit.patient_id,
                    alert_type="report_comparison",
                    category="health",
                    priority="review",
                    title=f"{cmp_row['label']} {direction_word.title()} Since Last Visit",
                    message=(
                        f"Your {cmp_row['label'].lower()} {direction_word} from "
                        f"{cmp_row['previous_value']} {cmp_row['unit']} ({cmp_row['previous_date']}) "
                        f"to {cmp_row['current_value']} {cmp_row['unit']} ({visit.visit_date}). "
                        "Please contact your doctor or hospital for advice."
                    ),
                    details={
                        **cmp_row,
                        "visit_id": visit.id,
                        "visit_date": visit.visit_date,
                        "recommendation": "Please contact your doctor or hospital for advice.",
                    },
                    source_ref=f"visit:{visit.id}:cmp:{vkey}",
                    is_critical=False,
                )
            )

    flagged_answers = [a for a in (current_report.get("answers") or []) if a.get("highlight")]
    if flagged_answers:
        labels = ", ".join(str(a.get("label") or a.get("key") or "Observation") for a in flagged_answers[:3])
        created.append(
            _upsert_alert(
                db,
                patient_id=visit.patient_id,
                alert_type="nurse_observation",
                category="health",
                priority="review",
                title="Nurse Observation Needs Doctor Review",
                message=f"Your nurse recorded observations requiring review ({labels}) during Visit #{visit.id}.",
                details={
                    "visit_id": visit.id,
                    "visit_date": visit.visit_date,
                    "observations": flagged_answers,
                    "recommendation": "Please contact your doctor or hospital for advice.",
                },
                source_ref=f"visit:{visit.id}:nurse_obs",
                is_critical=False,
            )
        )

    return created


def sync_missed_medicine_alerts(
    db: Session,
    patient_id: int,
    now_local: datetime | None = None,
) -> None:
    """Create missed-dose or missed-care alerts only after a prescribed slot + grace period has elapsed."""
    now = now_local or datetime.now(CLINIC_TZ)
    today_str = now.date().isoformat()
    reminders = (
        db.query(Reminder)
        .filter(
            Reminder.patient_id == patient_id,
            Reminder.is_active.is_(True),
        )
        .all()
    )
    for r in reminders:
        if r.end_date and r.end_date < today_str:
            continue
        if r.last_done_date == today_str:
            continue
        slot = (r.time_of_day or "").strip().lower()
        if slot not in MEDICINE_SLOT_SCHEDULE:
            continue
        hour, minute, time_label = MEDICINE_SLOT_SCHEDULE[slot]
        scheduled_dt = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
        grace_dt = scheduled_dt + timedelta(minutes=MISSED_DOSE_GRACE_MINUTES)
        if now >= grace_dt:
            rtype = (r.reminder_type or "medicine").lower()
            if rtype == "medicine":
                title = f"Missed Medicine: {r.title}"
                msg = f"You missed your scheduled medicine ({r.title}, {time_label})."
                rec = "Open My Plan to review and mark your dose if you took it."
            elif rtype == "nutrition":
                title = f"Pending Nutrition: {r.title}"
                msg = f"You have not completed your nutrition reminder ({r.title})."
                rec = "Open My Plan to review your nutrition instructions."
            else:
                title = f"Pending Care Activity: {r.title}"
                msg = f"Please complete your pending care activity ({r.title})."
                rec = "Open My Plan to mark this activity complete."

            _upsert_alert(
                db,
                patient_id=patient_id,
                alert_type="missed_medication",
                category="medication" if rtype == "medicine" else "health",
                priority="attention",
                title=title,
                message=msg,
                details={
                    "reminder_id": r.id,
                    "reminder_type": rtype,
                    "medicine_name": r.title,
                    "dose": r.dose,
                    "slot": slot,
                    "scheduled_time": time_label,
                    "date": today_str,
                    "recommendation": rec,
                },
                source_ref=f"missed:{rtype}:{r.id}:{today_str}",
                is_critical=False,
            )


def build_health_analysis_summary(comparisons: list[dict], active_alerts: list[HealthAlert]) -> tuple[str, str]:
    """Generate a validated, non-diagnostic summary from actual report comparisons and alerts."""
    if not comparisons:
        return (
            "insufficient_data",
            "Not enough completed visit reports yet to compare trends.",
        )
    has_urgent_or_review = any(
        c.get("status") in ("urgent", "review") for c in comparisons
    ) or any(
        a.alert_type in ("vital_threshold", "report_comparison", "nurse_observation")
        and (a.is_critical or a.priority in ("urgent", "review"))
        for a in active_alerts
    )
    if has_urgent_or_review:
        return (
            "needs_attention",
            "Some readings need attention. Please contact your doctor or hospital for advice.",
        )
    has_prev = any(c.get("previous_value") is not None for c in comparisons)
    if not has_prev:
        return (
            "stable",
            "Your latest visit readings are within configured review limits. No previous reading available for comparison.",
        )
    has_attention = any(c.get("status") == "attention" for c in comparisons)
    if has_attention:
        return (
            "attention",
            "A change was noted compared with your previous visit. Please discuss this at your next check-in or contact your doctor.",
        )
    return (
        "stable",
        "Your health readings are mostly stable compared with your previous visit.",
    )


def sync_followup_alert(db: Session, patient_id: int, now_local: datetime | None = None) -> None:
    """Create a doctor follow-up alert if an approved plan has a follow-up within 3 days."""
    now = now_local or datetime.now(CLINIC_TZ)
    today = now.date()
    plan = (
        db.query(CarePlan)
        .filter(CarePlan.patient_id == patient_id, CarePlan.status == "APPROVED")
        .order_by(CarePlan.id.desc())
        .first()
    )
    if not plan:
        return
    try:
        pdata = json.loads(plan.plan_json or "{}")
    except json.JSONDecodeError:
        return
    fu = pdata.get("follow_up") or {}
    fu_date_str = str(fu.get("date") or "").strip()
    if not fu_date_str:
        return
    try:
        fu_date = datetime.strptime(fu_date_str[:10], "%Y-%m-%d").date()
    except ValueError:
        return
    days_left = (fu_date - today).days
    if 0 <= days_left <= 3:
        doc = str(fu.get("doctor") or "").strip()
        _upsert_alert(
            db,
            patient_id=patient_id,
            alert_type="follow_up",
            category="health",
            priority="info",
            title="Upcoming Doctor Follow-Up",
            message=(
                f"Your hospital follow-up is scheduled for {fu_date_str}"
                + (f" with {doc}." if doc else ".")
            ),
            details={
                "plan_id": plan.id,
                "follow_up_date": fu_date_str,
                "doctor": doc,
                "recommendation": "Bring your latest visit reports to your appointment.",
            },
            source_ref=f"followup:{plan.id}:{fu_date_str}",
            is_critical=False,
        )

"""Unified care-plan test & normal-range evaluation engine.

Single source of truth shared by:
- Last Visit screen (/patient/visit-summary/latest)
- My Plan > Health (/patients/{id}/trends)
- Home alerts (evaluate_visit_report_alerts)
- PDF report (/visits/{id}/report/pdf and /visits/{id}/report)
"""

from __future__ import annotations

import json
import re
from typing import Any

from sqlalchemy.orm import Session

from app.alerts_service import ensure_default_thresholds
from app.models import CarePlan, Patient
from app.templates_seed import get_combined_fields_for_patient


_KEY_ALIASES: dict[str, str] = {
    "blood_pressure": "bp",
    "blood_pressure_panel": "bp",
    "bp": "bp",
    "heart_rate": "pulse",
    "pulse": "pulse",
    "oxygen_level_spo2": "spo2",
    "oxygen_saturation_in_arterial_blood_by_pulse_oximetry": "spo2",
    "spo2": "spo2",
    "body_temperature": "temperature",
    "temperature": "temperature",
    "temp": "temperature",
    "temperature_f": "temperature",
    "temperature_c": "temperature",
    "glucose_mass_volume_in_blood": "blood_sugar",
    "blood_sugar": "blood_sugar",
    "sugar": "blood_sugar",
    "body_weight": "weight",
    "weight": "weight",
}

_DEFAULT_THRESHOLD_KEYS = {
    "bp_systolic",
    "bp_diastolic",
    "pulse",
    "spo2",
    "temperature_f",
    "temperature_c",
}


def canonical_metric_key(raw_key_or_name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", str(raw_key_or_name or "").strip().lower()).strip("_")
    return _KEY_ALIASES.get(slug, slug)


def _to_float(val: object) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val)
    text = str(val).strip()
    if not text:
        return None
    m = re.match(r"^-?\d+(?:\.\d+)?", text)
    if not m:
        return None
    try:
        return float(m.group(0))
    except ValueError:
        return None


def _fmt_num(val: float) -> str:
    return str(int(val)) if val.is_integer() else f"{val:g}"


def get_patient_plan_tests(db: Session, patient_id: int) -> list[dict]:
    """Return ordered list of tests from the patient's latest APPROVED care plan."""
    plan = (
        db.query(CarePlan)
        .filter(CarePlan.patient_id == patient_id, CarePlan.status == "APPROVED")
        .order_by(CarePlan.id.desc())
        .first()
    )
    if not plan:
        return []
    try:
        pdata = json.loads(plan.plan_json or "{}")
    except json.JSONDecodeError:
        return []
    raw_tests = pdata.get("tests") or []
    if not isinstance(raw_tests, list):
        return []
    out: list[dict] = []
    for idx, t in enumerate(raw_tests):
        if not isinstance(t, dict):
            continue
        key = canonical_metric_key(str(t.get("key") or t.get("label") or f"test_{idx}"))
        if not key:
            continue
        label = str(t.get("label") or key).strip()
        unit = str(t.get("unit") or "").strip()
        ttype = str(t.get("type") or "single").strip().lower()
        if ttype not in ("single", "pair", "scale", "yesno"):
            ttype = "single"
        out.append({
            "key": key,
            "label": label,
            "unit": unit,
            "type": ttype,
            "normalMin": _to_float(t.get("normalMin")),
            "normalMax": _to_float(t.get("normalMax")),
            "secondaryNormalMin": _to_float(t.get("secondaryNormalMin")),
            "secondaryNormalMax": _to_float(t.get("secondaryNormalMax")),
            "pairLabels": t.get("pairLabels"),
            "scaleMax": _to_float(t.get("scaleMax")),
            "order": int(t.get("order")) if t.get("order") is not None else idx,
        })
    out.sort(key=lambda item: (item["order"], item["key"]))
    return out


def extract_report_readings(report: dict | None, template_fields: list[dict] | None = None) -> dict[str, dict]:
    """Extract normalized readings keyed by canonical_metric_key from a visit report."""
    if not report:
        return {}
    fields_by_key = {canonical_metric_key(f.get("key", "")): f for f in (template_fields or [])}
    readings: dict[str, dict] = {}

    for v in report.get("vitals") or []:
        name = str(v.get("name") or v.get("label") or "").strip()
        raw_key = str(v.get("key") or name)
        key = canonical_metric_key(raw_key)
        val_str = str(v.get("value") or "").strip()
        unit = str(v.get("unit") or "").strip()
        if not val_str:
            continue
        if key == "bp" and "/" in val_str:
            parts = val_str.split()[0].split("/", 1)
            sys_num = _to_float(parts[0])
            dia_num = _to_float(parts[1])
            readings["bp"] = {
                "key": "bp",
                "label": name or "Blood pressure",
                "unit": unit or "mmHg",
                "type": "pair",
                "display": val_str,
                "num": sys_num,
                "secondary_display": _fmt_num(dia_num) if dia_num is not None else None,
                "secondary_num": dia_num,
                "primary_display": _fmt_num(sys_num) if sys_num is not None else None,
            }
        else:
            num = _to_float(val_str)
            readings[key] = {
                "key": key,
                "label": name or key,
                "unit": unit,
                "type": "single",
                "display": val_str,
                "num": num,
            }

    for ans in report.get("answers") or []:
        raw_key = str(ans.get("key") or ans.get("label") or "")
        key = canonical_metric_key(raw_key)
        if not key or key in readings:
            continue
        val_raw = ans.get("value")
        val_str = str(val_raw or "").strip()
        if not val_str:
            continue
        fmeta = fields_by_key.get(key) or {}
        ftype = str(fmeta.get("type") or "").lower()
        # Infer type
        if ftype == "yes_no" or val_str.lower() in ("yes", "no"):
            mtype = "yesno"
        elif ftype == "scale":
            mtype = "scale"
        elif "/" in val_str and all(_to_float(p) is not None for p in val_str.split("/", 1)):
            mtype = "pair"
        else:
            mtype = "single"

        num = _to_float(val_str)
        # Skip non-metric free-text/multi-select answers unless they are numeric or yes/no
        if num is None and mtype != "yesno" and ftype in ("long_text", "short_text", "multi_select", "single_select", "checklist", "photo", ""):
            # Keep if it's explicitly in plan tests (handled by caller), otherwise skip
            readings[key] = {
                "key": key,
                "label": str(ans.get("label") or key).strip(),
                "unit": str(fmeta.get("unit") or "").strip(),
                "type": mtype,
                "display": val_str,
                "num": None,
                "ad_hoc_skip": True,
            }
            continue

        readings[key] = {
            "key": key,
            "label": str(ans.get("label") or fmeta.get("label") or key).strip(),
            "unit": str(fmeta.get("unit") or "").strip(),
            "type": mtype,
            "display": val_str,
            "num": num,
            "scaleMax": fmeta.get("max"),
        }

    return readings


def _resolve_default_range(key: str, unit: str, thresholds: dict) -> tuple[float | None, float | None, float | None, float | None]:
    """Return (min, max, sec_min, sec_max) from default threshold config (only BP, pulse, SpO2, temp)."""
    if key == "bp":
        s_cfg = thresholds.get("bp_systolic")
        d_cfg = thresholds.get("bp_diastolic")
        return (
            s_cfg.min_value if s_cfg else None,
            s_cfg.max_value if s_cfg else None,
            d_cfg.min_value if d_cfg else None,
            d_cfg.max_value if d_cfg else None,
        )
    if key == "temperature":
        u = (unit or "").strip().lower()
        tkey = "temperature_c" if ("c" in u and "f" not in u) else "temperature_f"
        cfg = thresholds.get(tkey)
        return (cfg.min_value, cfg.max_value, None, None) if cfg else (None, None, None, None)
    if key in ("pulse", "spo2"):
        cfg = thresholds.get(key)
        return (cfg.min_value, cfg.max_value, None, None) if cfg else (None, None, None, None)
    return (None, None, None, None)


def _eval_single(
    *,
    key: str,
    label: str,
    unit: str,
    curr_num: float | None,
    curr_display: str | None,
    prev_num: float | None,
    prev_display: str | None,
    normal_min: float | None,
    normal_max: float | None,
) -> dict[str, Any]:
    has_range = normal_min is not None or normal_max is not None
    measured = curr_display is not None and str(curr_display).strip() != ""
    if not measured:
        return {
            "key": key,
            "label": label,
            "unit": unit,
            "normalMin": normal_min,
            "normalMax": normal_max,
            "has_range": has_range,
            "measured_this_visit": False,
            "current_value": None,
            "current_num": None,
            "previous_value": prev_display,
            "previous_num": prev_num,
            "is_first_reading": prev_display is None,
            "delta": None,
            "direction": "not_measured",
            "change_text": "Not measured this visit",
            "status": "not_measured",
            "status_label": "Not measured this visit",
            "out_of_range": False,
        }

    is_first = prev_display is None
    delta = round(curr_num - prev_num, 2) if (curr_num is not None and prev_num is not None) else None
    if is_first:
        direction = "no_previous"
        change_text = "First reading"
    elif delta is None:
        direction = "changed" if curr_display != prev_display else "unchanged"
        change_text = "Changed" if curr_display != prev_display else "No change"
    elif delta > 0:
        direction = "increasing"
        change_text = f"+{_fmt_num(delta)}" + (f" {unit}" if unit else "")
    elif delta < 0:
        direction = "decreasing"
        change_text = f"{_fmt_num(delta)}" + (f" {unit}" if unit else "")
    else:
        direction = "unchanged"
        change_text = "No change"

    if not has_range or curr_num is None:
        status = "no_range"
        status_label = "Normal range: set by your care team"
        out_of_range = False
    elif normal_min is not None and curr_num < normal_min:
        status = "lower"
        status_label = "Lower than normal"
        out_of_range = True
    elif normal_max is not None and curr_num > normal_max:
        status = "higher"
        status_label = "Higher than normal"
        out_of_range = True
    else:
        status = "normal"
        status_label = "In normal range"
        out_of_range = False

    return {
        "key": key,
        "label": label,
        "unit": unit,
        "normalMin": normal_min,
        "normalMax": normal_max,
        "has_range": has_range,
        "measured_this_visit": True,
        "current_value": curr_display,
        "current_num": curr_num,
        "previous_value": prev_display,
        "previous_num": prev_num,
        "is_first_reading": is_first,
        "delta": delta,
        "direction": direction,
        "change_text": change_text,
        "status": status,
        "status_label": status_label,
        "out_of_range": out_of_range,
    }


def build_visit_metrics(
    db: Session,
    patient: Patient,
    current_report: dict,
    previous_report: dict | None = None,
) -> list[dict]:
    """Evaluate all care-plan tests + visit readings using the single unified range & status logic."""
    thresholds = ensure_default_thresholds(db)
    _, template_fields = get_combined_fields_for_patient(db, patient)
    plan_tests = get_patient_plan_tests(db, patient.id)

    curr_readings = extract_report_readings(current_report, template_fields)
    prev_readings = extract_report_readings(previous_report, template_fields) if previous_report else {}

    # Build ordered metric specs: care plan tests first, then any extra readings recorded in this visit
    specs: list[dict] = []
    seen_keys: set[str] = set()
    for t in plan_tests:
        k = t["key"]
        if k in seen_keys:
            continue
        seen_keys.add(k)
        specs.append(t)

    order_counter = len(specs)
    for k, r in curr_readings.items():
        if k in seen_keys or r.get("ad_hoc_skip"):
            continue
        seen_keys.add(k)
        specs.append({
            "key": k,
            "label": r["label"],
            "unit": r["unit"],
            "type": r.get("type", "single"),
            "normalMin": None,
            "normalMax": None,
            "secondaryNormalMin": None,
            "secondaryNormalMax": None,
            "pairLabels": ["Systolic (upper number)", "Diastolic (lower number)"] if k == "bp" else None,
            "scaleMax": r.get("scaleMax"),
            "order": order_counter,
        })
        order_counter += 1

    out: list[dict] = []
    for spec in specs:
        key = spec["key"]
        curr = curr_readings.get(key)
        prev = prev_readings.get(key)
        unit = spec["unit"] or (curr["unit"] if curr else "") or (prev["unit"] if prev else "")
        mtype = spec["type"]

        # Resolve normal ranges: doctor's care plan range first, else default table (only BP, pulse, SpO2, temp)
        n_min = spec.get("normalMin")
        n_max = spec.get("normalMax")
        s_min = spec.get("secondaryNormalMin")
        s_max = spec.get("secondaryNormalMax")
        def_min, def_max, def_smin, def_smax = _resolve_default_range(key, unit, thresholds)
        if n_min is None and n_max is None:
            n_min, n_max = def_min, def_max
        if s_min is None and s_max is None:
            s_min, s_max = def_smin, def_smax

        if mtype == "pair":
            pair_labels = spec.get("pairLabels") or (
                ["Systolic (upper number)", "Diastolic (lower number)"] if key == "bp" else ["Primary", "Secondary"]
            )
            sub_sys = _eval_single(
                key=f"{key}_systolic" if key == "bp" else f"{key}_1",
                label=pair_labels[0],
                unit=unit,
                curr_num=curr.get("num") if curr else None,
                curr_display=curr.get("primary_display") if curr else None,
                prev_num=prev.get("num") if prev else None,
                prev_display=prev.get("primary_display") if prev else None,
                normal_min=n_min,
                normal_max=n_max,
            )
            sub_dia = _eval_single(
                key=f"{key}_diastolic" if key == "bp" else f"{key}_2",
                label=pair_labels[1],
                unit=unit,
                curr_num=curr.get("secondary_num") if curr else None,
                curr_display=curr.get("secondary_display") if curr else None,
                prev_num=prev.get("secondary_num") if prev else None,
                prev_display=prev.get("secondary_display") if prev else None,
                normal_min=s_min,
                normal_max=s_max,
            )
            measured = sub_sys["measured_this_visit"] or sub_dia["measured_this_visit"]
            has_range = sub_sys["has_range"] or sub_dia["has_range"]
            out_of_range = sub_sys["out_of_range"] or sub_dia["out_of_range"]
            if not measured:
                status = "not_measured"
                status_label = "Not measured this visit"
            elif not has_range:
                status = "no_range"
                status_label = "Normal range: set by your care team"
            elif sub_sys["status"] == "higher" or sub_dia["status"] == "higher":
                status = "higher"
                status_label = "Higher than normal"
            elif sub_sys["status"] == "lower" or sub_dia["status"] == "lower":
                status = "lower"
                status_label = "Lower than normal"
            else:
                status = "normal"
                status_label = "In normal range"

            is_first = sub_sys["is_first_reading"] and sub_dia["is_first_reading"]
            if not measured:
                change_text = "Not measured this visit"
                direction = "not_measured"
            elif is_first:
                change_text = "First reading"
                direction = "no_previous"
            else:
                d1 = sub_sys["delta"]
                d2 = sub_dia["delta"]
                if d1 is not None and d2 is not None:
                    change_text = f"{'+' if d1 > 0 else ''}{_fmt_num(d1)} / {'+' if d2 > 0 else ''}{_fmt_num(d2)}" + (f" {unit}" if unit else "")
                    direction = "increasing" if (d1 > 0 or d2 > 0) else ("decreasing" if (d1 < 0 or d2 < 0) else "unchanged")
                else:
                    change_text = sub_sys["change_text"]
                    direction = sub_sys["direction"]

            out.append({
                "key": key,
                "label": spec["label"],
                "unit": unit,
                "type": "pair",
                "order": spec["order"],
                "normalMin": n_min,
                "normalMax": n_max,
                "secondaryNormalMin": s_min,
                "secondaryNormalMax": s_max,
                "pairLabels": pair_labels,
                "has_range": has_range,
                "measured_this_visit": measured,
                "current_value": curr["display"] if curr else None,
                "current_num": sub_sys["current_num"],
                "previous_value": prev["display"] if prev else None,
                "previous_num": sub_sys["previous_num"],
                "is_first_reading": is_first,
                "delta": sub_sys["delta"],
                "direction": direction,
                "change_text": change_text,
                "status": status,
                "status_label": status_label,
                "out_of_range": out_of_range,
                "sub_metrics": [sub_sys, sub_dia],
            })
        else:
            ev = _eval_single(
                key=key,
                label=spec["label"],
                unit=unit,
                curr_num=curr.get("num") if curr else None,
                curr_display=curr.get("display") if curr else None,
                prev_num=prev.get("num") if prev else None,
                prev_display=prev.get("display") if prev else None,
                normal_min=n_min,
                normal_max=n_max,
            )
            ev["type"] = mtype
            ev["order"] = spec["order"]
            if spec.get("scaleMax") is not None:
                ev["scaleMax"] = spec["scaleMax"]
            out.append(ev)

    return out


def build_trends_metrics(
    db: Session,
    patient: Patient,
    completed_reports: list[dict],
) -> list[dict]:
    """Build HealthMetricItem[] for /patients/{id}/trends including all metrics from any visit."""
    if not completed_reports:
        return []
    curr_rep = completed_reports[-1]
    prev_rep = completed_reports[-2] if len(completed_reports) >= 2 else None
    latest_eval = build_visit_metrics(db, patient, curr_rep, prev_rep)

    _, template_fields = get_combined_fields_for_patient(db, patient)
    readings_by_report = [extract_report_readings(rep, template_fields) for rep in completed_reports]

    eval_by_key = {item["key"]: item for item in latest_eval}
    ordered_keys = [item["key"] for item in latest_eval]
    seen_keys = set(ordered_keys)

    # Also include any reading keys present only in earlier reports (generic fallback if no definition)
    fallback_meta: dict[str, dict] = {}
    for rmap in readings_by_report:
        for k, r in rmap.items():
            if k in seen_keys or r.get("ad_hoc_skip"):
                continue
            seen_keys.add(k)
            ordered_keys.append(k)
            fallback_meta[k] = r

    thresholds = ensure_default_thresholds(db)
    metrics: list[dict] = []
    for key in ordered_keys:
        item = eval_by_key.get(key)
        if item is None:
            fb = fallback_meta[key]
            mtype = fb.get("type", "single")
            unit = fb.get("unit", "")
            n_min, n_max, s_min, s_max = _resolve_default_range(key, unit, thresholds)
            item = {
                "key": key,
                "label": fb.get("label") or key.replace("_", " ").title(),
                "unit": unit,
                "type": mtype,
                "normalMin": n_min,
                "normalMax": n_max,
                "secondaryNormalMin": s_min,
                "secondaryNormalMax": s_max,
                "scaleMax": fb.get("scaleMax"),
                "pairLabels": ["Systolic (upper number)", "Diastolic (lower number)"] if key == "bp" else None,
                "out_of_range": False,
                "status": "no_range" if (n_min is None and n_max is None) else "normal",
                "status_label": "Normal range: set by your care team" if (n_min is None and n_max is None) else "In normal range",
                "measured_this_visit": False,
            }

        series: list[dict] = []
        for rep, rmap in zip(completed_reports, readings_by_report):
            r = rmap.get(key)
            if not r:
                continue
            rec_at = rep.get("recorded_at")
            if item["type"] == "pair":
                series.append({
                    "value": r.get("num"),
                    "secondaryValue": r.get("secondary_num"),
                    "date": rep["visit_date"],
                    **({"recorded_at": rec_at} if rec_at else {}),
                })
            else:
                series.append({
                    "value": r.get("num") if r.get("num") is not None else r.get("display"),
                    "date": rep["visit_date"],
                    **({"recorded_at": rec_at} if rec_at else {}),
                })

        if not series and not item.get("measured_this_visit"):
            continue

        metrics.append({
            "key": key,
            "label": item["label"],
            "unit": item["unit"],
            "type": item["type"],
            "normalMin": item["normalMin"],
            "normalMax": item["normalMax"],
            "secondaryNormalMin": item.get("secondaryNormalMin"),
            "secondaryNormalMax": item.get("secondaryNormalMax"),
            "scaleMax": item.get("scaleMax"),
            "pairLabels": item.get("pairLabels"),
            "needsReview": item["out_of_range"],
            "status": item["status"],
            "statusLabel": item["status_label"],
            "measuredThisVisit": item["measured_this_visit"],
            "readings": series,
        })
    return metrics

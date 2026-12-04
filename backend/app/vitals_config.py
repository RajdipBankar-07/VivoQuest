"""Single source of truth for vital-sign safe ranges (visual doctor alerts only; never diagnoses)."""

VITALS_SAFE_RANGES: dict[str, dict] = {
    "bp_systolic": {"label": "BP Systolic", "min": 90, "max": 160, "unit": "mmHg"},
    "bp_diastolic": {"label": "BP Diastolic", "min": 60, "max": 100, "unit": "mmHg"},
    "pulse": {"label": "Pulse", "min": 50, "max": 110, "unit": "bpm"},
    "spo2": {"label": "Oxygen level (SpO2)", "min": 92, "max": 100, "unit": "%"},
    "blood_sugar": {"label": "Blood sugar", "min": 70, "max": 250, "unit": "mg/dL"},
    "temperature_f": {"label": "Body temperature", "min": 95.0, "max": 100.4, "unit": "°F"},
    "temperature_c": {"label": "Body temperature", "min": 35.0, "max": 38.0, "unit": "°C"},
}


def _to_float(val: object) -> float | None:
    try:
        return float(str(val).strip())
    except (TypeError, ValueError):
        return None


def is_vital_outside_safe_range(key: str, value: object, unit: str = "") -> bool:
    """Return True if a vital sign is outside the configured safe range."""
    if key == "bp":
        text = str(value or "").split()[0]
        if "/" in text:
            parts = text.split("/", 1)
            sys_v = _to_float(parts[0])
            dia_v = _to_float(parts[1])
            return (
                (sys_v is not None and (sys_v < VITALS_SAFE_RANGES["bp_systolic"]["min"] or sys_v > VITALS_SAFE_RANGES["bp_systolic"]["max"]))
                or (dia_v is not None and (dia_v < VITALS_SAFE_RANGES["bp_diastolic"]["min"] or dia_v > VITALS_SAFE_RANGES["bp_diastolic"]["max"]))
            )
        return False

    num = _to_float(value)
    if num is None:
        return False

    lookup_key = key
    if key == "temperature":
        u = (unit or "").strip().lower()
        lookup_key = "temperature_c" if ("c" in u and "f" not in u) else "temperature_f"

    cfg = VITALS_SAFE_RANGES.get(lookup_key)
    if not cfg:
        return False
    return num < cfg["min"] or num > cfg["max"]

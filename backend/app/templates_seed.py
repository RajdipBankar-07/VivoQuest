"""Seeded condition-based care templates (draft, to be reviewed by the clinical team)."""

import json

from sqlalchemy.orm import Session

from app.models import CareTemplate, Patient

DRAFT_NOTE = "Draft, to be reviewed by the clinical team."

_BP_SYS = {"key": "bp_systolic", "label": "BP Systolic", "type": "number", "unit": "mmHg", "min": 30, "max": 300, "required": True, "highlight_rule": {"op": "gte", "value": 160}}
_BP_DIA = {"key": "bp_diastolic", "label": "BP Diastolic", "type": "number", "unit": "mmHg", "min": 20, "max": 200, "required": True, "highlight_rule": {"op": "gte", "value": 100}}
_PULSE = {"key": "pulse", "label": "Pulse", "type": "number", "unit": "bpm", "min": 20, "max": 250, "required": True, "highlight_rule": {"op": "gte", "value": 110}}
_TEMP = {"key": "temperature", "label": "Body temperature", "type": "number", "unit": "°F", "min": 30, "max": 112, "required": True, "highlight_rule": {"op": "gte", "value": 100.4}}
_SPO2 = {"key": "spo2", "label": "Oxygen level (SpO2)", "type": "number", "unit": "%", "min": 40, "max": 100, "required": True, "highlight_rule": {"op": "lte", "value": 92}}
_WEIGHT = {"key": "weight", "label": "Weight", "type": "number", "unit": "kg", "min": 1, "max": 350, "required": True}
_SUGAR = {"key": "blood_sugar", "label": "Blood sugar", "type": "number", "unit": "mg/dL", "min": 10, "max": 1000, "required": True, "highlight_rule": {"op": "gte", "value": 250}}

TEMPLATES = [
    {
        "slug": "general",
        "name": "General",
        "description": f"{DRAFT_NOTE} Standard post-discharge vitals check.",
        "fields": [_BP_SYS, _BP_DIA, _PULSE, _TEMP, _SPO2, _WEIGHT],
    },
    {
        "slug": "diabetes_heart",
        "name": "Diabetes and heart",
        "description": f"{DRAFT_NOTE} Vitals plus blood sugar, foot check, leg swelling, and insulin.",
        "fields": [
            _BP_SYS, _BP_DIA, _PULSE, _TEMP, _SPO2, _WEIGHT, _SUGAR,
            {"key": "blood_sugar_type", "label": "Blood sugar type", "type": "choice", "choices": ["fasting", "random"], "required": True},
            {"key": "foot_check", "label": "Foot check done", "type": "yes_no", "required": True},
            {"key": "leg_swelling", "label": "Swelling in legs", "type": "yes_no", "required": True, "highlight_rule": {"op": "eq", "value": "yes"}},
            {"key": "insulin_given", "label": "Insulin given", "type": "yes_no", "required": True},
        ],
    },
    {
        "slug": "cancer_care",
        "name": "Cancer care",
        "description": f"{DRAFT_NOTE} Temperature, pain, nausea, appetite, fluids, mouth sores, weight, fatigue, port site.",
        "fields": [
            _TEMP,
            {"key": "pain_score", "label": "Pain score", "type": "scale", "min": 0, "max": 10, "required": True, "highlight_rule": {"op": "gte", "value": 7}},
            {"key": "nausea_vomiting", "label": "Nausea or vomiting", "type": "choice", "choices": ["none", "mild", "severe"], "required": True, "highlight_rule": {"op": "eq", "value": "severe"}},
            {"key": "appetite", "label": "Appetite", "type": "choice", "choices": ["good", "low", "none"], "required": True, "highlight_rule": {"op": "eq", "value": "none"}},
            {"key": "fluid_intake", "label": "Fluid intake", "type": "choice", "choices": ["adequate", "low"], "required": True, "highlight_rule": {"op": "eq", "value": "low"}},
            {"key": "mouth_sores", "label": "Mouth sores", "type": "yes_no", "required": True, "highlight_rule": {"op": "eq", "value": "yes"}},
            _WEIGHT,
            {"key": "fatigue", "label": "Fatigue", "type": "scale", "min": 0, "max": 10, "required": True, "highlight_rule": {"op": "gte", "value": 7}},
            {"key": "port_site_normal", "label": "Port or injection site looks normal", "type": "yes_no", "required": True, "highlight_rule": {"op": "eq", "value": "no"}},
        ],
    },
    {
        "slug": "fracture_bone",
        "name": "Fracture and bone",
        "description": f"{DRAFT_NOTE} Pain, swelling, extremity warmth/colour/movement, cast, calf check, mobility.",
        "fields": [
            {"key": "pain_score", "label": "Pain score", "type": "scale", "min": 0, "max": 10, "required": True, "highlight_rule": {"op": "gte", "value": 7}},
            {"key": "swelling", "label": "Swelling", "type": "choice", "choices": ["none", "mild", "severe"], "required": True, "highlight_rule": {"op": "eq", "value": "severe"}},
            {"key": "extremity_warmth_colour", "label": "Warmth and colour of fingers or toes", "type": "choice", "choices": ["normal", "not normal"], "required": True, "highlight_rule": {"op": "eq", "value": "not normal"}},
            {"key": "extremity_movement", "label": "Movement of fingers or toes", "type": "yes_no", "required": True, "highlight_rule": {"op": "eq", "value": "no"}},
            {"key": "cast_splint_intact", "label": "Cast or splint intact", "type": "yes_no", "required": True, "highlight_rule": {"op": "eq", "value": "no"}},
            {"key": "calf_pain_swelling", "label": "Calf pain or swelling", "type": "yes_no", "required": True, "highlight_rule": {"op": "eq", "value": "yes"}},
            {"key": "mobility", "label": "Mobility", "type": "choice", "choices": ["bed", "wheelchair", "walker", "walking"], "required": True},
        ],
    },
    {
        "slug": "wound_care",
        "name": "Wound care after surgery",
        "description": f"{DRAFT_NOTE} Temperature, pain, wound appearance, discharge, dressing change, photo.",
        "fields": [
            _TEMP,
            {"key": "pain_score", "label": "Pain score", "type": "scale", "min": 0, "max": 10, "required": True, "highlight_rule": {"op": "gte", "value": 7}},
            {"key": "wound_looks", "label": "Wound looks", "type": "choice", "choices": ["clean", "redness", "pus"], "required": True, "highlight_rule": {"op": "eq", "value": "pus"}},
            {"key": "wound_discharge", "label": "Discharge", "type": "choice", "choices": ["none", "some", "heavy"], "required": True, "highlight_rule": {"op": "eq", "value": "heavy"}},
            {"key": "dressing_changed", "label": "Dressing changed", "type": "yes_no", "required": True},
        ],
    },
    {
        "slug": "bedridden_elderly",
        "name": "Bedridden elderly",
        "description": f"{DRAFT_NOTE} Vitals, position change, pressure sore check, food/fluid intake, urine/bowel.",
        "fields": [
            _BP_SYS, _BP_DIA, _PULSE, _SPO2,
            {"key": "position_changed", "label": "Position changed", "type": "yes_no", "required": True},
            {"key": "pressure_sore", "label": "Pressure sore check", "type": "choice", "choices": ["none", "redness", "open"], "required": True, "highlight_rule": {"op": "eq", "value": "open"}},
            {"key": "food_fluid_intake", "label": "Food and fluid intake", "type": "choice", "choices": ["adequate", "low", "none"], "required": True, "highlight_rule": {"op": "eq", "value": "none"}},
            {"key": "urine_bowel_ok", "label": "Urine and bowel normal", "type": "yes_no", "required": True, "highlight_rule": {"op": "eq", "value": "no"}},
        ],
    },
]


def seed_care_templates(db: Session) -> None:
    """Ensure the 6 starting care templates exist."""
    for tpl in TEMPLATES:
        if not db.query(CareTemplate).filter(CareTemplate.slug == tpl["slug"]).first():
            db.add(
                CareTemplate(
                    slug=tpl["slug"],
                    name=tpl["name"],
                    description=tpl["description"],
                    fields_json=json.dumps(tpl["fields"]),
                    is_active=True,
                )
            )
    db.commit()


def get_combined_fields_for_patient(db: Session, patient: Patient) -> tuple[list[CareTemplate], list[dict]]:
    """Return (templates, deduplicated_fields) for a patient; defaults to General."""
    ids = json.loads(patient.template_ids_json or "[]")
    templates: list[CareTemplate] = []
    if ids:
        by_id = {
            t.id: t
            for t in db.query(CareTemplate).filter(CareTemplate.id.in_(ids), CareTemplate.is_active.is_(True)).all()
        }
        templates = [by_id[i] for i in ids if i in by_id]

    if not templates:
        general = db.query(CareTemplate).filter(CareTemplate.slug == "general").first()
        if general:
            templates = [general]

    seen_keys: set[str] = set()
    combined: list[dict] = []
    for t in templates:
        for field in json.loads(t.fields_json):
            if field["key"] not in seen_keys:
                seen_keys.add(field["key"])
                combined.append(field)
    return templates, combined


def evaluate_highlight(field: dict, raw_value) -> bool:
    """Return True if a value triggers the visual highlight rule (never diagnoses)."""
    rule = field.get("highlight_rule")
    if not rule or raw_value is None or raw_value == "":
        return False
    op = rule.get("op")
    target = rule.get("value")
    if op == "eq":
        return str(raw_value).strip().lower() == str(target).strip().lower()
    try:
        num = float(raw_value)
        t_num = float(target)
    except (TypeError, ValueError):
        return False
    if op == "gte":
        return num >= t_num
    if op == "lte":
        return num <= t_num
    return False

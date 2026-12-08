"""Seeded condition-based care templates (draft, to be reviewed by the clinical team)."""

import json

from sqlalchemy.orm import Session

from app.models import CarePlan, CareTemplate, Patient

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


SKILL_TAG_BY_SLUG = {
    "general": "general",
    "diabetes_heart": "diabetes_bp",
    "cancer_care": "cancer_supportive",
    "fracture_bone": "mobility_bed_care",
    "wound_care": "wound_post_op",
    "bedridden_elderly": "mobility_bed_care",
    "general_home_check_draft": "general",
    "diabetes_bp_draft": "diabetes_bp",
    "cancer_supportive_draft": "cancer_supportive",
    "mobility_disability_draft": "mobility_bed_care",
    "wound_postop_draft": "wound_post_op",
}


def seed_care_templates(db: Session) -> None:
    """Ensure the 6 starting active templates and 5 condition-based DRAFT templates exist."""
    for tpl in TEMPLATES:
        existing = db.query(CareTemplate).filter(CareTemplate.slug == tpl["slug"]).first()
        if not existing:
            db.add(
                CareTemplate(
                    slug=tpl["slug"],
                    name=tpl["name"],
                    description=tpl["description"],
                    fields_json=json.dumps(tpl["fields"]),
                    supplies_json=json.dumps(tpl.get("supplies", [])),
                    skill_tag=SKILL_TAG_BY_SLUG.get(tpl["slug"], "general"),
                    status="ACTIVE",
                    clinical_review_note="",
                    is_active=True,
                )
            )
    for dtpl in DRAFT_TEMPLATES:
        existing = db.query(CareTemplate).filter(CareTemplate.slug == dtpl["slug"]).first()
        if not existing:
            db.add(
                CareTemplate(
                    slug=dtpl["slug"],
                    name=dtpl["name"],
                    description=dtpl["description"],
                    fields_json=json.dumps(dtpl["fields"]),
                    supplies_json=json.dumps(dtpl.get("supplies", [])),
                    skill_tag=SKILL_TAG_BY_SLUG.get(dtpl["slug"], "general"),
                    status="DRAFT",
                    clinical_review_note="needs clinical review",
                    is_active=False,
                )
            )
    db.commit()


DRAFT_TEMPLATES = [
    {
        "slug": "general_home_check_draft",
        "name": "General home check",
        "description": "Needs clinical review. Standard home observation check (observations only).",
        "supplies": ["BP cuff", "Pulse oximeter", "Digital thermometer", "Weighing scale"],
        "fields": [
            {**_BP_SYS, "section": "Vitals", "visibility": "shared"},
            {**_BP_DIA, "section": "Vitals", "visibility": "shared"},
            {**_PULSE, "section": "Vitals", "visibility": "shared"},
            {**_TEMP, "section": "Vitals", "visibility": "shared"},
            {**_SPO2, "section": "Vitals", "visibility": "shared"},
            {**_WEIGHT, "section": "Vitals", "visibility": "shared"},
            {"key": "general_comfort", "label": "Overall comfort (0-10)", "type": "scale", "min": 0, "max": 10, "required": False, "section": "Observations", "visibility": "shared"},
            {"key": "visit_summary_note", "label": "Visit observation note", "type": "long_text", "required": False, "section": "Notes", "visibility": "shared"},
            {"key": "nurse_internal_note", "label": "Nurse internal handover note", "type": "long_text", "required": False, "section": "Internal", "visibility": "internal"},
        ],
    },
    {
        "slug": "diabetes_bp_draft",
        "name": "Diabetes and blood pressure",
        "description": "Needs clinical review. BP, pulse, SpO2, glucose, foot check, medicine adherence.",
        "supplies": ["BP cuff", "Glucometer & strips", "Alcohol swabs", "Pulse oximeter"],
        "fields": [
            {**_BP_SYS, "section": "Vitals", "visibility": "shared"},
            {**_BP_DIA, "section": "Vitals", "visibility": "shared"},
            {**_PULSE, "section": "Vitals", "visibility": "shared"},
            {**_SPO2, "section": "Vitals", "visibility": "shared"},
            {**_SUGAR, "section": "Glucose", "visibility": "shared"},
            {"key": "glucose_timing", "label": "Glucose reading timing", "type": "single_select", "choices": ["fasting", "post_meal", "random"], "required": True, "section": "Glucose", "visibility": "shared"},
            {"key": "foot_skin_check", "label": "Foot skin and sensation check", "type": "checklist", "required": True, "section": "Checks", "visibility": "shared"},
            {"key": "medicine_adherence", "label": "Medicines taken as scheduled", "type": "yes_no", "required": True, "section": "Adherence", "visibility": "shared"},
            {"key": "adherence_barrier", "label": "Missed-dose reason observed", "type": "short_text", "required": False, "section": "Adherence", "visibility": "shared", "show_if": {"key": "medicine_adherence", "op": "eq", "value": "no"}},
        ],
    },
    {
        "slug": "cancer_supportive_draft",
        "name": "Cancer supportive care",
        "description": "Needs clinical review. Pain 0-10, nausea, appetite, fatigue, hydration, mouth/skin/port check, adherence, concerns to escalate.",
        "supplies": ["Thermometer", "Sterile gloves", "Oral care swabs", "Dressing pack"],
        "fields": [
            {"key": "pain_score", "label": "Pain level (0-10)", "type": "scale", "min": 0, "max": 10, "required": True, "section": "Symptom observations", "visibility": "shared", "highlight_rule": {"op": "gte", "value": 7}},
            {"key": "nausea_level", "label": "Nausea or vomiting", "type": "single_select", "choices": ["none", "mild", "moderate", "severe"], "required": True, "section": "Symptom observations", "visibility": "shared"},
            {"key": "appetite_level", "label": "Appetite", "type": "single_select", "choices": ["normal", "reduced", "minimal"], "required": True, "section": "Symptom observations", "visibility": "shared"},
            {"key": "fatigue_score", "label": "Fatigue (0-10)", "type": "scale", "min": 0, "max": 10, "required": True, "section": "Symptom observations", "visibility": "shared"},
            {"key": "hydration_status", "label": "Hydration intake observed", "type": "single_select", "choices": ["adequate", "low", "very_low"], "required": True, "section": "Symptom observations", "visibility": "shared"},
            {"key": "mouth_skin_check", "label": "Mouth and skin check", "type": "multi_select", "choices": ["clear", "dryness", "mouth_sores", "skin_rash"], "required": True, "section": "Physical checks", "visibility": "shared"},
            {"key": "port_wound_site", "label": "Port or wound site appearance", "type": "single_select", "choices": ["clean_dry", "redness", "swelling", "discharge", "not_applicable"], "required": True, "section": "Physical checks", "visibility": "shared"},
            {"key": "medicine_adherence", "label": "Supportive medicines taken as scheduled", "type": "yes_no", "required": True, "section": "Adherence", "visibility": "shared"},
            {"key": "concerns_to_escalate", "label": "Concerns to escalate to doctor", "type": "long_text", "required": False, "section": "Escalation", "visibility": "shared"},
        ],
    },
    {
        "slug": "mobility_disability_draft",
        "name": "Mobility, bed and disability care",
        "description": "Needs clinical review. Position change, pressure-area skin check, hygiene/catheter care, exercises, fall risk, equipment check.",
        "supplies": ["Barrier cream", "Clean linen/pads", "Gloves", "Catheter care kit"],
        "fields": [
            {"key": "position_change_done", "label": "Position change completed", "type": "checklist", "required": True, "section": "Bed & Skin Care", "visibility": "shared"},
            {"key": "pressure_area_skin", "label": "Pressure-area skin observation", "type": "single_select", "choices": ["intact", "redness", "broken_skin"], "required": True, "section": "Bed & Skin Care", "visibility": "shared", "highlight_rule": {"op": "eq", "value": "broken_skin"}},
            {"key": "hygiene_catheter_care", "label": "Hygiene and catheter care completed", "type": "checklist", "required": True, "section": "Hygiene", "visibility": "shared"},
            {"key": "exercises_done", "label": "Assisted mobility/exercises done", "type": "yes_no", "required": True, "section": "Mobility", "visibility": "shared"},
            {"key": "fall_risk_observed", "label": "Fall risk hazards observed", "type": "yes_no", "required": True, "section": "Safety", "visibility": "shared"},
            {"key": "equipment_check", "label": "Assistive equipment check", "type": "multi_select", "choices": ["bed_rails_ok", "wheelchair_ok", "walker_ok", "mattress_pump_ok", "needs_repair"], "required": True, "section": "Safety", "visibility": "shared"},
        ],
    },
    {
        "slug": "wound_postop_draft",
        "name": "Wound and post-op care",
        "description": "Needs clinical review. Dressing, wound appearance, photos (max 3), body temperature.",
        "supplies": ["Sterile gauze", "Normal saline", "Medical tape", "Sterile gloves"],
        "fields": [
            {**_TEMP, "section": "Vitals", "visibility": "shared"},
            {"key": "dressing_status", "label": "Dressing changed", "type": "yes_no", "required": True, "section": "Wound Care", "visibility": "shared"},
            {"key": "wound_appearance", "label": "Wound appearance", "type": "single_select", "choices": ["clean_dry", "mild_redness", "swelling", "drainage"], "required": True, "section": "Wound Care", "visibility": "shared"},
            {"key": "wound_photos", "label": "Wound photos", "type": "photo", "max_photos": 3, "required": False, "section": "Wound Care", "visibility": "shared"},
        ],
    },
]


def get_combined_form_for_patient(
    db: Session, patient: Patient
) -> tuple[list[CareTemplate], list[dict], list[str]]:
    """Return (templates, deduplicated_fields_in_section_order, deduplicated_supplies)."""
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
    supplies: list[str] = []
    seen_supplies: set[str] = set()

    for t in templates:
        for s in json.loads(getattr(t, "supplies_json", "[]") or "[]"):
            if s not in seen_supplies:
                seen_supplies.add(s)
                supplies.append(s)
        for field in json.loads(t.fields_json):
            if field["key"] not in seen_keys:
                seen_keys.add(field["key"])
                combined.append(field)

    # Also include any tests added by the doctor in the patient's latest APPROVED care plan
    plan = (
        db.query(CarePlan)
        .filter(CarePlan.patient_id == patient.id, CarePlan.status == "APPROVED")
        .order_by(CarePlan.id.desc())
        .first()
    )
    if plan and plan.plan_json:
        try:
            pdata = json.loads(plan.plan_json)
        except json.JSONDecodeError:
            pdata = {}
        plan_tests = pdata.get("tests") or []
        if isinstance(plan_tests, list):
            for idx, pt in enumerate(sorted(
                [x for x in plan_tests if isinstance(x, dict)],
                key=lambda x: (x.get("order", 999), str(x.get("key", ""))),
            )):
                tkey = str(pt.get("key") or "").strip()
                if not tkey:
                    continue
                if tkey == "bp":
                    for sub_field in (_BP_SYS, _BP_DIA):
                        if sub_field["key"] not in seen_keys:
                            seen_keys.add(sub_field["key"])
                            combined.append({**sub_field, "section": "Care Plan Tests", "visibility": "shared"})
                    continue
                if tkey in seen_keys:
                    continue
                seen_keys.add(tkey)
                ttype = str(pt.get("type") or "single").strip().lower()
                ftype = "yes_no" if ttype == "yesno" else ("scale" if ttype == "scale" else "number")
                field_obj: dict = {
                    "key": tkey,
                    "label": str(pt.get("label") or tkey).strip(),
                    "type": ftype,
                    "unit": str(pt.get("unit") or "").strip(),
                    "required": False,
                    "section": "Care Plan Tests",
                    "visibility": "shared",
                }
                if ftype == "scale":
                    field_obj["min"] = 0
                    field_obj["max"] = int(pt.get("scaleMax") or 10)
                combined.append(field_obj)

    return templates, combined, supplies


def get_combined_fields_for_patient(db: Session, patient: Patient) -> tuple[list[CareTemplate], list[dict]]:
    """Return (templates, deduplicated_fields) for a patient; defaults to General."""
    templates, combined, _ = get_combined_form_for_patient(db, patient)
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

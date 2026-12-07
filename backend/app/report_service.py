"""Report versioning, CARE sync with retry, visibility filtering, and distribution."""

from __future__ import annotations

import json
import time
from datetime import datetime, timezone

import httpx
from sqlalchemy.orm import Session

from app.care_client import care_client
from app.models import (
    CarePlan,
    FamilyConsent,
    Notification,
    Patient,
    Role,
    User,
    Visit,
    VisitReport,
    VisitReportVersion,
)
from app.pdf_util import build_visit_report_pdf
from app.templates_seed import evaluate_highlight, get_combined_fields_for_patient


def build_care_observation_specs(
    encounter_id: str,
    values: dict,
    temp_unit: str,
    now_iso: str,
) -> list[dict]:
    ucum_temp = (
        {"code": "[degF]", "display": "°F"}
        if temp_unit == "F"
        else {"code": "Cel", "display": "°C"}
    )
    vital_cat = {
        "system": "http://terminology.hl7.org/CodeSystem/observation-category",
        "code": "vital-signs",
        "display": "Vital Signs",
    }
    specs: list[dict] = []
    if "bp_systolic" in values and "bp_diastolic" in values:
        specs.append(
            {
                "encounter": encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "85354-9", "display": "Blood pressure panel"},
                "effective_datetime": now_iso,
                "value_type": "string",
                "value": {"value": f"{values['bp_systolic']}/{values['bp_diastolic']} mmHg"},
                "component": [
                    {
                        "code": {"system": "http://loinc.org", "code": "8480-6", "display": "Systolic blood pressure"},
                        "value": {"value": str(values["bp_systolic"]), "unit": {"system": "http://unitsofmeasure.org", "code": "mm[Hg]", "display": "mmHg"}},
                    },
                    {
                        "code": {"system": "http://loinc.org", "code": "8462-4", "display": "Diastolic blood pressure"},
                        "value": {"value": str(values["bp_diastolic"]), "unit": {"system": "http://unitsofmeasure.org", "code": "mm[Hg]", "display": "mmHg"}},
                    },
                ],
            }
        )
    if "pulse" in values:
        specs.append(
            {
                "encounter": encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "8867-4", "display": "Heart rate"},
                "effective_datetime": now_iso,
                "value_type": "quantity",
                "value": {"value": str(values["pulse"]), "unit": {"system": "http://unitsofmeasure.org", "code": "/min", "display": "bpm"}},
            }
        )
    if "weight" in values:
        specs.append(
            {
                "encounter": encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "29463-7", "display": "Body Weight"},
                "effective_datetime": now_iso,
                "value_type": "quantity",
                "value": {"value": str(values["weight"]), "unit": {"system": "http://unitsofmeasure.org", "code": "kg", "display": "kg"}},
            }
        )
    if "blood_sugar" in values:
        specs.append(
            {
                "encounter": encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "2339-0", "display": "Glucose [Mass/volume] in Blood"},
                "effective_datetime": now_iso,
                "value_type": "quantity",
                "value": {"value": str(values["blood_sugar"]), "unit": {"system": "http://unitsofmeasure.org", "code": "mg/dL", "display": "mg/dL"}},
            }
        )
    if "spo2" in values:
        specs.append(
            {
                "encounter": encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "59408-5", "display": "Oxygen saturation in Arterial blood by Pulse oximetry"},
                "effective_datetime": now_iso,
                "value_type": "quantity",
                "value": {"value": str(values["spo2"]), "unit": {"system": "http://unitsofmeasure.org", "code": "%", "display": "%"}},
            }
        )
    if "temperature" in values:
        specs.append(
            {
                "encounter": encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "8310-5", "display": "Body temperature"},
                "effective_datetime": now_iso,
                "value_type": "quantity",
                "value": {"value": str(values["temperature"]), "unit": {"system": "http://unitsofmeasure.org", **ucum_temp}},
            }
        )
    return specs


def build_snapshot_payload(
    db: Session,
    visit: Visit,
    patient: Patient,
    cleaned: dict,
    temp_unit: str,
    notes: str,
    internal_notes: str = "",
) -> dict:
    """Build local VivoQuest structured snapshot so CRM/doctor/patient work even when CARE sync is PENDING."""
    _, fields = get_combined_fields_for_patient(db, patient)
    fields_by_key = {f["key"]: f for f in fields}

    vitals: list[dict] = []
    if "bp_systolic" in cleaned and "bp_diastolic" in cleaned:
        vitals.append(
            {
                "key": "bp",
                "name": "Blood pressure",
                "value": f"{cleaned['bp_systolic']}/{cleaned['bp_diastolic']}",
                "unit": "mmHg",
                "highlight": evaluate_highlight(fields_by_key.get("bp_systolic", {}), cleaned["bp_systolic"])
                or evaluate_highlight(fields_by_key.get("bp_diastolic", {}), cleaned["bp_diastolic"]),
                "visibility": "shared",
            }
        )
    for k, label, unit in [
        ("pulse", "Pulse", "bpm"),
        ("spo2", "Oxygen level (SpO2)", "%"),
        ("blood_sugar", "Blood sugar", "mg/dL"),
        ("weight", "Weight", "kg"),
        ("temperature", "Body temperature", f"°{temp_unit}"),
    ]:
        if k in cleaned:
            vitals.append(
                {
                    "key": k,
                    "name": label,
                    "value": str(cleaned[k]),
                    "unit": unit,
                    "highlight": evaluate_highlight(fields_by_key.get(k, {}), cleaned[k]),
                    "visibility": "shared",
                }
            )

    standard_keys = {"bp_systolic", "bp_diastolic", "pulse", "temperature", "spo2", "weight", "blood_sugar"}
    answers: list[dict] = []
    for f in fields:
        k = f["key"]
        if k in standard_keys or k not in cleaned:
            continue
        vis = f.get("visibility", "shared")
        answers.append(
            {
                "key": k,
                "label": f["label"],
                "value": cleaned[k] if isinstance(cleaned[k], str) else json.dumps(cleaned[k]),
                "highlight": evaluate_highlight(f, cleaned[k]),
                "visibility": vis,
            }
        )

    return {
        "visit_id": visit.id,
        "patient_id": patient.id,
        "visit_date": visit.visit_date,
        "visit_time": visit.visit_time,
        "temperature_unit": temp_unit,
        "cleaned": cleaned,
        "vitals": vitals,
        "answers": answers,
        "notes": notes.strip(),
        "internal_notes": internal_notes.strip(),
    }


def filter_report_for_role(payload: dict, role_name: str) -> dict:
    """Ensure patient/family never see internal-only fields, internal_notes, or CARE URLs."""
    out = dict(payload)
    # Never expose CARE URLs or raw storage links
    for forbidden in ("care_url", "read_signed_url", "care_storage_url"):
        out.pop(forbidden, None)

    if role_name in ("patient", "family"):
        out.pop("internal_notes", None)
        out["answers"] = [
            a for a in (out.get("answers") or []) if a.get("visibility", "shared") != "internal"
        ]
        out["vitals"] = [
            v for v in (out.get("vitals") or []) if v.get("visibility", "shared") != "internal"
        ]
    return out


def push_report_to_care_with_retry(
    patient: Patient,
    visit: Visit,
    cleaned: dict,
    temp_unit: str,
    photo_payloads: list[tuple[str, bytes]],
    note_lines: list[str],
    pdf_bytes: bytes | None = None,
    version: int = 1,
    create_observations: bool = True,
    max_attempts: int = 2,
) -> tuple[str, list[str], list[str], str | None, str | None]:
    """Push report artifacts to CARE with short backoff; never re-runs completed steps on retry."""
    obs_ids: list[str] = []
    photo_ids: list[str] = []
    note_id: str | None = None
    pdf_id: str | None = None
    obs_done = not create_observations
    photos_done = len(photo_payloads) == 0
    note_done = len(note_lines) == 0

    last_exc: Exception | None = None
    for attempt in range(max_attempts):
        try:
            if not visit.care_encounter_id:
                enc = care_client.create_encounter(patient.care_patient_id)
                visit.care_encounter_id = str(enc["id"])

            if not obs_done:
                now_iso = datetime.now(timezone.utc).isoformat()
                obs_specs = build_care_observation_specs(visit.care_encounter_id, cleaned, temp_unit, now_iso)
                obs_ids = [
                    str(care_client.create_observation(patient.care_patient_id, spec)["id"])
                    for spec in obs_specs
                ]
                obs_done = True

            if not photos_done:
                photo_ids = [
                    str(care_client.upload_visit_photo(patient.care_patient_id, fname, raw)["id"])
                    for fname, raw in photo_payloads
                ]
                photos_done = True

            if not note_done:
                note_id = str(
                    care_client.upload_visit_note(
                        patient.care_patient_id, visit.id, "\n".join(note_lines)
                    )["id"]
                )
                note_done = True

            if pdf_bytes and pdf_id is None:
                try:
                    pdf_id = str(
                        care_client.upload_visit_report_pdf(
                            patient.care_patient_id, visit.id, version, pdf_bytes
                        )["id"]
                    )
                except httpx.HTTPError:
                    # PDF upload is best-effort if CARE observations/notes already succeeded
                    pdf_id = None

            return visit.care_encounter_id, obs_ids, photo_ids, note_id, pdf_id
        except httpx.HTTPError as exc:
            last_exc = exc
            if attempt + 1 < max_attempts:
                time.sleep(0.15 * (attempt + 1))
    assert last_exc is not None
    raise last_exc


def notify_report_distribution(db: Session, patient: Patient, visit: Visit, is_edit: bool) -> None:
    """Notify patient, permitted family (can_view_reports), doctor, and admin."""
    verb = "Report updated" if is_edit else "Report added"
    msg = f"{verb} for visit on {visit.visit_date} at {visit.visit_time}."
    recipient_ids: set[int] = set()

    if patient.patient_user_id:
        recipient_ids.add(patient.patient_user_id)

    consents = (
        db.query(FamilyConsent)
        .filter(
            FamilyConsent.patient_id == patient.id,
            FamilyConsent.is_active.is_(True),
            FamilyConsent.can_view_reports.is_(True),
        )
        .all()
    )
    for c in consents:
        recipient_ids.add(c.family_user_id)

    plan = db.query(CarePlan).filter(CarePlan.id == visit.plan_id).first()
    if plan and plan.reviewed_by:
        recipient_ids.add(plan.reviewed_by)
    else:
        doc_role = db.query(Role).filter(Role.name == "doctor").first()
        if doc_role:
            for d in db.query(User).filter(User.role_id == doc_role.id, User.is_active.is_(True)).all():
                recipient_ids.add(d.id)

    admin_role = db.query(Role).filter(Role.name == "admin").first()
    if admin_role:
        for a in db.query(User).filter(User.role_id == admin_role.id, User.is_active.is_(True)).all():
            recipient_ids.add(a.id)

    for uid in recipient_ids:
        db.add(Notification(user_id=uid, text=msg))


def generate_snapshot_pdf_bytes(
    visit: Visit,
    patient: Patient,
    nurse_name: str,
    snapshot: dict,
    photo_blobs: list[tuple[str, bytes]] | None = None,
    visit_number: int | None = None,
    visit_total: int | None = None,
) -> bytes:
    return build_visit_report_pdf(
        visit_id=visit.id,
        patient_id=patient.id,
        patient_name=f"Patient #{patient.id}",
        patient_age=None,
        patient_sex="",
        visit_date=visit.visit_date,
        visit_time=visit.visit_time,
        nurse_name=nurse_name,
        treating_doctor="",
        doctor_review_status="",
        follow_up_date="",
        completed_at=visit.completed_at.isoformat() if visit.completed_at else None,
        vitals=snapshot.get("vitals", []),
        comparisons=[],
        answers=[a for a in snapshot.get("answers", []) if a.get("visibility", "shared") != "internal"],
        notes=snapshot.get("notes", ""),
        photo_blobs=photo_blobs or [],
        visit_number=visit_number,
        visit_total=visit_total,
    )

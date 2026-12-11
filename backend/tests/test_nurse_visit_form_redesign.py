import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import CareTemplate, FamilyConsent, Notification, Patient, Visit
from app.pdf_util import build_visit_report_pdf


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": full_name,
            "password": "User123!",
            "role": role,
            **({"work_phone": "+919800000018"} if role == "nurse" else {}),
        },
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_data_driven_visit_form_optional_skip_translation_and_extra_cost_notif():
    fake_p_a = {
        "id": str(uuid.uuid4()),
        "name": "Form Redesign Patient A",
        "gender": "female",
        "year_of_birth": 1966,
        "phone_number": "+919800000088",
        "address": "Pune",
    }
    fake_p_b = {
        "id": str(uuid.uuid4()),
        "name": "Form Redesign Patient B",
        "gender": "male",
        "year_of_birth": 1971,
        "phone_number": "+919800000089",
        "address": "Pune",
    }

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        nurse_id, nurse_h = _ensure_user(
            client, admin_h, "nurse_vform@vivoquest.com", "nurse", "Nurse VForm"
        )
        pat_uid, pat_h = _ensure_user(
            client, admin_h, "pat_vform@vivoquest.com", "patient", "Pat VForm"
        )
        fam_uid, fam_h = _ensure_user(
            client, admin_h, "fam_vform@vivoquest.com", "family", "Fam VForm"
        )

        with patch("app.main.care_client.create_patient", side_effect=[fake_p_a, fake_p_b]):
            p_a = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Patient A", "age": 60, "sex": "female", "phone": "+919800000088", "address": "Pune"},
            ).json()["id"]
            p_b = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Patient B", "age": 55, "sex": "male", "phone": "+919800000089", "address": "Pune"},
            ).json()["id"]

        client.post(f"/admin/patients/{p_a}/link-user", headers=admin_h, json={"user_id": pat_uid})

        db = SessionLocal()
        try:
            tpl_gen = db.query(CareTemplate).filter(CareTemplate.slug == "general").first()
            tpl_frac = db.query(CareTemplate).filter(CareTemplate.slug == "fracture_bone").first()
            tpl_diab = db.query(CareTemplate).filter(CareTemplate.slug == "diabetes_heart").first()

            pa_row = db.query(Patient).filter(Patient.id == p_a).first()
            pa_row.assigned_nurse_id = nurse_id
            pa_row.template_ids_json = f"[{tpl_gen.id}, {tpl_frac.id}]"

            pb_row = db.query(Patient).filter(Patient.id == p_b).first()
            pb_row.assigned_nurse_id = nurse_id
            pb_row.template_ids_json = f"[{tpl_diab.id}]"

            db.query(FamilyConsent).filter(FamilyConsent.patient_id == p_a).delete()
            db.add(
                FamilyConsent(
                    patient_id=p_a,
                    family_user_id=fam_uid,
                    granted_by_user_id=pat_uid,
                    can_view_plan=True,
                )
            )

            v = Visit(
                patient_id=p_a,
                nurse_id=nurse_id,
                visit_date="2026-12-09",
                visit_time="10:00 AM",
                status="CONFIRMED",
            )
            db.add(v)
            db.commit()
            db.refresh(v)
            visit_id = v.id
        finally:
            db.close()

        # 1. Patient A (General + Fracture) vs Patient B (Diabetes) receive different template fields
        form_a = client.get(f"/patients/{p_a}/visit-form", headers=nurse_h).json()
        form_b = client.get(f"/patients/{p_b}/visit-form", headers=nurse_h).json()
        keys_a = {f["key"] for f in form_a["fields"]}
        keys_b = {f["key"] for f in form_b["fields"]}
        assert "cast_splint_intact" in keys_a and "cast_splint_intact" not in keys_b
        assert "blood_sugar" in keys_b and "blood_sugar" not in keys_a

        # Verify sections + normalMin/normalMax enrichment
        cast_field = next(f for f in form_a["fields"] if f["key"] == "cast_splint_intact")
        assert cast_field["section"] == "CAST AND MOVEMENT"
        pulse_field = next(f for f in form_a["fields"] if f["key"] == "pulse")
        assert pulse_field["normalMin"] == 60 and pulse_field["normalMax"] == 100

        # 2. Translate preview endpoint works
        tr_res = client.post(
            "/nurse/translate-preview",
            headers=nurse_h,
            json={"text": "रुग्ण ठीक आहे", "target_lang": "en", "source_lang": "mr"},
        )
        assert tr_res.status_code == 200
        assert "translated_text" in tr_res.json()

        # 3. Add an extra test with a price
        et_res = client.post(
            f"/nurse/visits/{visit_id}/extra-tests",
            headers=nurse_h,
            json={
                "test_name": "Random Blood Sugar",
                "result_status": "READY",
                "result_value": "135",
                "unit": "mg/dL",
                "price": 250,
                "reason": "Doctor advised (by phone)",
            },
        )
        assert et_res.status_code == 201

        # 4. Submit report with BP skipped & checkup question left empty/unknown (everything optional!)
        with patch("app.main.push_report_to_care_with_retry", return_value=("enc-1", [], [], None, None)):
            sub_res = client.post(
                f"/visits/{visit_id}/report-json",
                headers=nurse_h,
                json={
                    "answers": {"pulse": 78, "cast_splint_intact": "unknown"},
                    "temperature_unit": "F",
                    "notes": "रुग्ण ठीक आहे",
                    "notes_lang": "mr",
                    "notes_translated_text": "Patient is fine",
                    "notes_translated_lang": "en",
                    "skipped_reasons": {"bp_systolic": "Patient refused"},
                    "photos": [],
                },
            )
        assert sub_res.status_code == 201

        # 5. Patient and family received notification about extra visit charges
        db = SessionLocal()
        try:
            pat_notifs = db.query(Notification).filter(Notification.user_id == pat_uid).all()
            fam_notifs = db.query(Notification).filter(Notification.user_id == fam_uid).all()
            assert any("250" in n.text for n in pat_notifs)
            assert any("250" in n.text for n in fam_notifs)
        finally:
            db.close()

        # 6. PDF shows "Not done" for unmeasured metrics
        pdf_bytes = build_visit_report_pdf(
            visit_id=visit_id,
            patient_id=p_a,
            patient_name="Patient A",
            patient_age=60,
            patient_sex="female",
            visit_date="2026-12-09",
            visit_time="10:00 AM",
            nurse_name="Nurse VForm",
            treating_doctor="Dr. Mehta",
            doctor_review_status="PENDING",
            follow_up_date="",
            completed_at=None,
            vitals=[],
            comparisons=[],
            answers=[],
            notes="",
            metrics=[
                {"key": "bp_systolic", "label": "BP Systolic", "unit": "mmHg", "type": "single", "measured_this_visit": False, "has_range": True, "normalMin": 90, "normalMax": 120},
                {"key": "pulse", "label": "Pulse", "unit": "bpm", "type": "single", "measured_this_visit": True, "current_value": "78", "has_range": True, "normalMin": 60, "normalMax": 100, "status": "in_range"},
            ],
        )
        assert pdf_bytes.startswith(b"%PDF-")

import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={"email": email, "full_name": role, "password": "User123!", "role": role, **({"work_phone": "+919800000001"} if role == "nurse" else {})},
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_care_templates_default_combine_validation_and_report_highlights():
    fake_patient = {
        "id": str(uuid.uuid4()),
        "name": "Template Patient",
        "gender": "female",
        "year_of_birth": 1968,
        "phone_number": "+919876543288",
        "address": "Pune",
    }
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    fake_enc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    saved_observations: list[dict] = []
    saved_notes: list[str] = []

    def _fake_create_obs(care_pat_id: str, spec: dict):
        obs_id = f"obs-{len(saved_observations) + 1}"
        saved_observations.append({"id": obs_id, **spec})
        return {"id": obs_id}

    def _fake_upload_note(care_pat_id: str, visit_id: int, text: str):
        saved_notes.append(text)
        return {"id": "note-1"}

    def _fake_get_obs(care_pat_id: str, enc_id: str):
        return saved_observations

    def _fake_get_note_text(file_id: str):
        return saved_notes[-1] if saved_notes else ""

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_tpl@vivoquest.com", "nurse")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_tpl@vivoquest.com", "patient")

        # 1. Seeded templates exist and include draft clinical review note
        tpl_res = client.get("/care-templates", headers=admin_h)
        assert tpl_res.status_code == 200
        templates = tpl_res.json()
        slugs = {t["slug"]: t for t in templates}
        assert {
            "general",
            "diabetes_heart",
            "cancer_care",
            "fracture_bone",
            "wound_care",
            "bedridden_elderly",
        }.issubset(set(slugs.keys()))
        assert all("draft, to be reviewed by the clinical team" in t["description"].lower() for t in templates)

        # Create patient with no templates
        with patch("app.main.care_client.create_patient", return_value=fake_patient):
            p_res = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Template Patient", "age": 58, "sex": "female", "phone": "+919876543288", "address": "Pune"},
            )
            assert p_res.status_code == 201
            patient_id = p_res.json()["id"]

        client.post(f"/admin/patients/{patient_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        # 2. Patient without a template gets General
        form_default = client.get(f"/patients/{patient_id}/visit-form", headers=nurse_h)
        assert form_default.status_code == 200
        default_data = form_default.json()
        assert [t["slug"] for t in default_data["templates"]] == ["general"]
        assert [f["key"] for f in default_data["fields"]] == [
            "bp_systolic",
            "bp_diastolic",
            "pulse",
            "temperature",
            "spo2",
            "weight",
        ]

        # 3. Combining two templates combines fields without duplicates
        diabetes_id = slugs["diabetes_heart"]["id"]
        wound_id = slugs["wound_care"]["id"]
        set_res = client.put(
            f"/patients/{patient_id}/templates",
            headers=doctor_h,
            json={"template_ids": [diabetes_id, wound_id]},
        )
        assert set_res.status_code == 200

        combined_form = client.get(f"/patients/{patient_id}/visit-form", headers=nurse_h).json()
        combined_keys = [f["key"] for f in combined_form["fields"]]
        assert len(combined_keys) == len(set(combined_keys))  # no duplicates
        assert "blood_sugar" in combined_keys
        assert "wound_looks" in combined_keys
        assert combined_keys.count("temperature") == 1

        # Set up approved plan + CONFIRMED visit
        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            file_id = client.post(
                f"/patients/{patient_id}/files",
                headers=admin_h,
                files={"file": ("d.pdf", sample_pdf, "application/pdf")},
            ).json()["id"]

        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan_id = client.post(f"/patients/{patient_id}/files/{file_id}/draft-plan", headers=admin_h).json()["id"]

        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h)

        visit_id = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()[0]["id"]
        client.post(f"/admin/patients/{patient_id}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id})
        client.post(f"/visits/{visit_id}/accept", headers=nurse_h)
        client.post(f"/visits/{visit_id}/accept", headers=pat_h)

        valid_answers = {
            "bp_systolic": 130,
            "bp_diastolic": 84,
            "pulse": 78,
            "temperature": 98.6,
            "spo2": 97,
            "weight": 64,
            "blood_sugar": 145,
            "blood_sugar_type": "fasting",
            "foot_check": "yes",
            "leg_swelling": "no",
            "insulin_given": "yes",
            "pain_score": 8,
            "wound_looks": "pus",
            "wound_discharge": "some",
            "dressing_changed": "yes",
        }

        # 4. Reject invalid template field values
        bad_pain = {**valid_answers, "pain_score": 15}
        r_bad_pain = client.post(
            f"/visits/{visit_id}/report-json",
            headers=nurse_h,
            json={"answers": bad_pain, "temperature_unit": "F", "notes": "", "photos": []},
        )
        assert r_bad_pain.status_code == 400

        bad_choice = {**valid_answers, "wound_looks": "unknown_value"}
        r_bad_choice = client.post(
            f"/visits/{visit_id}/report-json",
            headers=nurse_h,
            json={"answers": bad_choice, "temperature_unit": "F", "notes": "", "photos": []},
        )
        assert r_bad_choice.status_code == 400

        missing_req = dict(valid_answers)
        del missing_req["dressing_changed"]
        r_missing = client.post(
            f"/visits/{visit_id}/report-json",
            headers=nurse_h,
            json={"answers": missing_req, "temperature_unit": "F", "notes": "", "photos": []},
        )
        assert r_missing.status_code == 400

        # 5. Save valid dynamic report -> CARE observations + structured note
        with (
            patch("app.main.care_client.create_encounter", return_value=fake_enc),
            patch("app.main.care_client.create_observation", side_effect=_fake_create_obs),
            patch("app.main.care_client.upload_visit_note", side_effect=_fake_upload_note),
        ):
            ok_res = client.post(
                f"/visits/{visit_id}/report-json",
                headers=nurse_h,
                json={
                    "answers": valid_answers,
                    "temperature_unit": "F",
                    "notes": "Cleaned wound carefully.",
                    "photos": [],
                },
            )
        assert ok_res.status_code == 201
        assert ok_res.json()["status"] == "COMPLETED"
        assert len(saved_observations) == 6  # BP panel, pulse, weight, blood_sugar, spo2, temperature
        assert len(saved_notes) == 1
        assert "ANS|pain_score|Pain score: 8" in saved_notes[0]
        assert "ANS|wound_looks|Wound looks: pus" in saved_notes[0]
        assert "NOTE: Cleaned wound carefully." in saved_notes[0]

        # 6. GET /visits/{id}/report returns friendly labels and highlight flags
        with (
            patch("app.main.care_client.get_observations", side_effect=_fake_get_obs),
            patch("app.main.care_client.get_visit_note_text", side_effect=_fake_get_note_text),
        ):
            rep_res = client.get(f"/visits/{visit_id}/report", headers=pat_h)
        assert rep_res.status_code == 200
        rep = rep_res.json()
        assert rep["notes"] == "Cleaned wound carefully."
        ans_by_key = {a["key"]: a for a in rep["answers"]}
        assert ans_by_key["pain_score"]["label"] == "Pain score"
        assert ans_by_key["pain_score"]["value"] == "8"
        assert ans_by_key["pain_score"]["highlight"] is True
        assert ans_by_key["wound_looks"]["label"] == "Wound looks"
        assert ans_by_key["wound_looks"]["value"] == "pus"
        assert ans_by_key["wound_looks"]["highlight"] is True
        assert ans_by_key["dressing_changed"]["highlight"] is False

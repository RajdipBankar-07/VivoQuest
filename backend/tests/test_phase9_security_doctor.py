import json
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


def _assert_no_care_or_storage_urls(payload: object):
    serialized = json.dumps(payload).lower()
    assert "http://" not in serialized
    assert "https://" not in serialized
    assert "localhost:9000" not in serialized
    assert "minio" not in serialized
    assert "presigned" not in serialized


def test_doctor_patient_view_notes_rbac_highlights_and_no_care_urls():
    fake_patient = {
        "id": str(uuid.uuid4()),
        "name": "Phase9 Patient",
        "gender": "male",
        "year_of_birth": 1960,
        "phone_number": "+919876543299",
        "address": "Mumbai",
    }
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    fake_enc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    saved_observations: list[dict] = []
    saved_visit_notes: list[str] = []
    saved_doctor_notes: dict[str, str] = {}

    def _fake_create_obs(care_pat_id: str, spec: dict):
        obs_id = f"obs-{len(saved_observations) + 1}"
        saved_observations.append({"id": obs_id, **spec})
        return {"id": obs_id}

    def _fake_upload_visit_note(care_pat_id: str, visit_id: int, text: str):
        saved_visit_notes.append(text)
        return {"id": "vnote-1"}

    def _fake_upload_doctor_note(care_pat_id: str, doctor_id: int, doctor_name: str, created_iso: str, note: str):
        nid = f"dnote-{len(saved_doctor_notes) + 1}"
        saved_doctor_notes[nid] = note
        return {"id": nid}

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_p9@vivoquest.com", "nurse")
        _, other_nurse_h = _ensure_user(client, admin_h, "nurse2_p9@vivoquest.com", "nurse")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_p9@vivoquest.com", "patient")

        with patch("app.main.care_client.create_patient", return_value=fake_patient):
            p_res = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Phase9 Patient", "age": 66, "sex": "male", "phone": "+919876543299", "address": "Mumbai"},
            )
            assert p_res.status_code == 201
            patient_id = p_res.json()["id"]

        client.post(f"/admin/patients/{patient_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        # Invite a family member
        fam_res = client.post(
            f"/patients/{patient_id}/family",
            headers=pat_h,
            json={"full_name": "P9 Family", "email": "fam_p9@vivoquest.com"},
        )
        assert fam_res.status_code == 201
        fam_h = _login_headers(client, "fam_p9@vivoquest.com", fam_res.json()["temporary_password"])

        # Upload file, create & approve plan, create visit, assign nurse, confirm & submit high-BP report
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

        with (
            patch("app.main.care_client.create_encounter", return_value=fake_enc),
            patch("app.main.care_client.create_observation", side_effect=_fake_create_obs),
            patch("app.main.care_client.upload_visit_note", side_effect=_fake_upload_visit_note),
        ):
            rep_sub = client.post(
                f"/visits/{visit_id}/report-json",
                headers=nurse_h,
                json={
                    "answers": {
                        "bp_systolic": 172,
                        "bp_diastolic": 94,
                        "pulse": 82,
                        "temperature": 98.4,
                        "spo2": 89,
                        "weight": 70,
                    },
                    "temperature_unit": "F",
                    "notes": "Patient felt slightly dizzy.",
                    "photos": [],
                },
            )
            assert rep_sub.status_code == 201

        # 1. RBAC: Only doctor can access /doctor/patients, /doctor/patients/{id}, and /doctor/patients/{id}/notes
        for bad_headers in (admin_h, nurse_h, pat_h, fam_h):
            assert client.get("/doctor/patients", headers=bad_headers).status_code == 403
            assert client.get(f"/doctor/patients/{patient_id}", headers=bad_headers).status_code == 403
            assert client.get(f"/doctor/patients/{patient_id}/notes", headers=bad_headers).status_code == 403
            assert (
                client.post(f"/doctor/patients/{patient_id}/notes", headers=bad_headers, json={"note": "Nope"}).status_code
                == 403
            )

        # Unassigned nurse cannot access files; family cannot access visit-form or files
        assert client.get(f"/patients/{patient_id}/visit-form", headers=fam_h).status_code == 403
        assert client.get(f"/patients/{patient_id}/files", headers=other_nurse_h).status_code == 403
        assert client.get(f"/patients/{patient_id}/files", headers=fam_h).status_code == 403

        # 2. Doctor adds a clinical note -> saved in CARE
        with patch("app.main.care_client.upload_doctor_note", side_effect=_fake_upload_doctor_note):
            note_res = client.post(
                f"/doctor/patients/{patient_id}/notes",
                headers=doctor_h,
                json={"note": "Adjust morning dose if systolic stays > 160."},
            )
        assert note_res.status_code == 201
        assert note_res.json()["note"] == "Adjust morning dose if systolic stays > 160."

        # 3. Doctor opens patient list and detail -> sees plan, files, trend, red highlights, and doctor notes
        with patch("app.main.care_client.get_patient", return_value=fake_patient):
            plist = client.get("/doctor/patients", headers=doctor_h)
        assert plist.status_code == 200
        _assert_no_care_or_storage_urls(plist.json())

        with (
            patch("app.main.care_client.get_patient", return_value=fake_patient),
            patch("app.main.care_client.get_observations", return_value=saved_observations),
            patch("app.main.care_client.get_visit_note_text", return_value=saved_visit_notes[-1]),
            patch("app.main.care_client.get_doctor_note_text", side_effect=lambda nid: saved_doctor_notes[nid]),
        ):
            detail_res = client.get(f"/doctor/patients/{patient_id}", headers=doctor_h)
        assert detail_res.status_code == 200
        detail = detail_res.json()
        _assert_no_care_or_storage_urls(detail)

        assert detail["approved_plan"]["status"] == "APPROVED"
        assert len(detail["files"]) == 1
        assert len(detail["vitals_trend"]) == 1
        assert "Blood pressure" in detail["vitals_trend"][0]["alerts"]
        assert "Oxygen level (SpO2)" in detail["vitals_trend"][0]["alerts"]
        assert len(detail["doctor_notes"]) == 1
        assert detail["doctor_notes"][0]["note"] == "Adjust morning dose if systolic stays > 160."

        # 4. Patient & family report view never includes doctor notes or CARE URLs
        with (
            patch("app.main.care_client.get_observations", return_value=saved_observations),
            patch("app.main.care_client.get_visit_note_text", return_value=saved_visit_notes[-1]),
        ):
            pat_rep = client.get(f"/visits/{visit_id}/report", headers=pat_h)
            fam_rep = client.get(f"/visits/{visit_id}/report", headers=fam_h)
        assert pat_rep.status_code == 200
        assert fam_rep.status_code == 200
        assert "Adjust morning dose" not in json.dumps(pat_rep.json())
        assert "Adjust morning dose" not in json.dumps(fam_rep.json())
        _assert_no_care_or_storage_urls(pat_rep.json())
        _assert_no_care_or_storage_urls(fam_rep.json())

        # 5. Audit log recorded doctor_patient_viewed and doctor_note_added
        logs = client.get("/admin/audit-logs", headers=admin_h).json()
        actions = {e["action"] for e in logs}
        assert "doctor_patient_viewed" in actions
        assert "doctor_note_added" in actions


def test_login_rate_limit_blocks_after_5_failed_attempts():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        _ensure_user(client, admin_h, "ratelimit_p9@vivoquest.com", "nurse")

        for _ in range(5):
            r = client.post("/auth/login", json={"email": "ratelimit_p9@vivoquest.com", "password": "WrongPassword!"})
            assert r.status_code == 401

        blocked = client.post("/auth/login", json={"email": "ratelimit_p9@vivoquest.com", "password": "User123!"})
        assert blocked.status_code == 429

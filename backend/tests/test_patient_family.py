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


def test_patient_family_consent_reminders_and_reports():
    fake_p1 = {"id": str(uuid.uuid4()), "name": "P1", "gender": "female", "year_of_birth": 1970, "phone_number": "+919876543255", "address": "BLR"}
    fake_p2 = {"id": str(uuid.uuid4()), "name": "P2", "gender": "male", "year_of_birth": 1965, "phone_number": "+919876543256", "address": "BLR"}
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    fake_enc = {"id": str(uuid.uuid4())}
    fake_photo_id = str(uuid.uuid4())
    fake_note_id = str(uuid.uuid4())
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"
    sample_jpg = b"\xff\xd8\xff\xe0\x00\x10JFIF"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_pf@vivoquest.com", "nurse")
        pat1_uid, pat1_h = _ensure_user(client, admin_h, "pat1_pf@vivoquest.com", "patient")
        pat2_uid, pat2_h = _ensure_user(client, admin_h, "pat2_pf@vivoquest.com", "patient")

        with patch("app.main.care_client.create_patient", side_effect=[fake_p1, fake_p2]):
            p1_id = client.post("/admin/patients", headers=admin_h, json={"name": "P1", "age": 56, "sex": "female", "phone": "+919876543255", "address": "BLR"}).json()["id"]
            p2_id = client.post("/admin/patients", headers=admin_h, json={"name": "P2", "age": 60, "sex": "male", "phone": "+919876543256", "address": "BLR"}).json()["id"]

        client.post(f"/admin/patients/{p1_id}/link-user", headers=admin_h, json={"user_id": pat1_uid})
        client.post(f"/admin/patients/{p2_id}/link-user", headers=admin_h, json={"user_id": pat2_uid})

        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            f1_id = client.post(f"/patients/{p1_id}/files", headers=admin_h, files={"file": ("d.pdf", sample_pdf, "application/pdf")}).json()["id"]

        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan_id = client.post(f"/patients/{p1_id}/files/{f1_id}/draft-plan", headers=admin_h).json()["id"]

        # 1. No reminders while plan is DRAFT
        assert client.get("/reminders", headers=pat1_h).json() == []

        # Approve plan -> reminders created
        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200

        rems = client.get("/reminders", headers=pat1_h).json()
        assert len(rems) == 8
        assert client.post(f"/reminders/{rems[0]['id']}/done", headers=pat1_h).json()["done_today"] is True

        # Create visit, assign nurse, both accept, nurse submits report
        visit_id = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()[0]["id"]
        client.post(f"/admin/patients/{p1_id}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id})
        client.post(f"/visits/{visit_id}/accept", headers=nurse_h)
        client.post(f"/visits/{visit_id}/accept", headers=pat1_h)

        with (
            patch("app.main.care_client.create_encounter", return_value=fake_enc),
            patch("app.main.care_client.create_observation", side_effect=[{"id": str(uuid.uuid4())} for _ in range(6)]),
            patch("app.main.care_client.upload_visit_photo", return_value={"id": fake_photo_id}),
            patch("app.main.care_client.upload_visit_note", return_value={"id": fake_note_id}),
        ):
            rep = client.post(
                f"/visits/{visit_id}/report",
                headers=nurse_h,
                data={"bp_systolic": "120", "bp_diastolic": "80", "pulse": "75", "weight": "62", "blood_sugar": "110", "spo2": "98", "temperature": "98.6", "notes": "Doing well"},
                files=[("photos", ("p.jpg", sample_jpg, "image/jpeg"))],
            )
            assert rep.status_code == 201

        # 2. Patient invites family member; double click returns 409
        inv1 = client.post(f"/patients/{p1_id}/family", headers=pat1_h, json={"full_name": "Rohan", "email": "rohan_fam@vivoquest.com"})
        assert inv1.status_code == 201
        temp_pw = inv1.json()["temporary_password"]
        consent_id = inv1.json()["id"]

        inv_dup = client.post(f"/patients/{p1_id}/family", headers=pat1_h, json={"full_name": "Rohan", "email": "rohan_fam@vivoquest.com"})
        assert inv_dup.status_code == 409

        fam1_h = _login_headers(client, "rohan_fam@vivoquest.com", temp_pw)

        # 3. Family CANNOT see plan, files, reminders; completed visit cannot be accepted/proposed (409)
        assert client.get(f"/patients/{p1_id}/plans", headers=fam1_h).status_code == 403
        assert client.get(f"/patients/{p1_id}/files", headers=fam1_h).status_code == 403
        assert client.get("/reminders", headers=fam1_h).status_code == 403
        assert client.post(f"/visits/{visit_id}/accept", headers=fam1_h).status_code == 409
        assert client.post(f"/visits/{visit_id}/propose-time", headers=fam1_h, json={"visit_date": "2026-12-10", "visit_time": "11:00 AM", "reason": "x"}).status_code == 409

        # 4. Family CAN see visits and completed report
        assert len(client.get("/visits", headers=fam1_h).json()) == 6
        fake_obs = [{"main_code": {"display": "Blood pressure panel"}, "value": {"value": "120/80 mmHg", "unit": {"display": ""}}}]
        with (
            patch("app.main.care_client.get_observations", return_value=fake_obs),
            patch("app.main.care_client.get_visit_note_text", return_value="Doing well"),
        ):
            r_get = client.get(f"/visits/{visit_id}/report", headers=fam1_h)
            assert r_get.status_code == 200
            assert r_get.json()["notes"] == "Doing well"
            assert len(r_get.json()["photo_urls"]) == 1

        # 5. Patient 2 and Patient 2's family CANNOT read Patient 1's data
        assert client.get(f"/patients/{p1_id}/plans", headers=pat2_h).status_code == 403
        assert client.get(f"/patients/{p1_id}/files", headers=pat2_h).status_code == 403
        assert client.get(f"/visits/{visit_id}/report", headers=pat2_h).status_code == 403

        inv_p2 = client.post(f"/patients/{p2_id}/family", headers=pat2_h, json={"full_name": "Fam2", "email": "fam2_pf@vivoquest.com"})
        fam2_h = _login_headers(client, "fam2_pf@vivoquest.com", inv_p2.json()["temporary_password"])
        assert client.get(f"/visits/{visit_id}/report", headers=fam2_h).status_code == 403

        # 6. Removed family gets 403 immediately
        del_res = client.delete(f"/patients/{p1_id}/family/{consent_id}", headers=pat1_h)
        assert del_res.status_code == 200
        assert client.get("/family/me", headers=fam1_h).status_code == 403
        assert client.get("/visits", headers=fam1_h).status_code == 403
        assert client.get(f"/visits/{visit_id}/report", headers=fam1_h).status_code == 403

        # 7. Audit log recorded invite, removal, reminder, and report view
        actions = [e["action"] for e in client.get("/admin/audit-logs", headers=admin_h).json()]
        for expected in ("family_invited", "family_removed", "reminder_done", "visit_report_viewed"):
            assert expected in actions

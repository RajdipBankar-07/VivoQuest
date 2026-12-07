import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import AuditLog, Visit, VisitReport


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str | None = None):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={"email": email, "full_name": full_name or role, "password": "User123!", "role": role, **({"work_phone": "+919800000001"} if role == "nurse" else {})},
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_profile_family_permissions_preview_and_privacy():
    fake_p = {
        "id": str(uuid.uuid4()),
        "name": "Prof Patient",
        "gender": "female",
        "date_of_birth": "1968-05-10",
        "phone_number": "+919811112222",
        "address": "12 MG Road\nPune, MH",
        "pincode": 411001,
        "emergency_phone_number": "",
    }
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doc_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, _ = _ensure_user(client, admin_h, "nurse_p14@vivoquest.com", "nurse", "Nurse P14")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_p14@vivoquest.com", "patient", "Pat P14")

        with patch("app.main.care_client.create_patient", return_value=fake_p):
            p_id = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Prof Patient", "age": 58, "sex": "female", "phone": "+919811112222", "address": "12 MG Road"},
            ).json()["id"]
        client.post(f"/admin/patients/{p_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        # Approve plan & create a completed visit + report
        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            f_id = client.post(f"/patients/{p_id}/files", headers=admin_h, files={"file": ("d.pdf", sample_pdf, "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan_id = client.post(f"/patients/{p_id}/files/{f_id}/draft-plan", headers=admin_h).json()["id"]
        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doc_h).status_code == 200
        v_id = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()[0]["id"]

        db = SessionLocal()
        try:
            v = db.query(Visit).filter(Visit.id == v_id).first()
            v.status = "COMPLETED"
            v.nurse_id = nurse_id
            db.add(
                VisitReport(
                    visit_id=v_id,
                    care_encounter_id="enc-14",
                    care_observation_ids="[]",
                    care_photo_ids="[]",
                    submitted_by=nurse_id,
                )
            )
            db.commit()
        finally:
            db.close()

        # ------------------------------------------------------------------
        # 1. Patient profile: CARE EMR read/update, role read-only, email verification
        # ------------------------------------------------------------------
        with patch("app.main.care_client.get_patient", return_value=fake_p):
            prof = client.get("/patient/profile", headers=pat_h)
            assert prof.status_code == 200
            assert prof.json()["role"] == "patient"
            assert prof.json()["address"]["city"] == "Pune"

        # Role is read-only
        assert client.patch("/patient/profile", headers=pat_h, json={"role": "admin"}).status_code == 422
        # Empty full_name rejected
        assert client.patch("/patient/profile", headers=pat_h, json={"full_name": "   "}).status_code == 422

        with (
            patch("app.main.care_client.update_patient", return_value=fake_p) as mock_care_upd,
            patch("app.main.care_client.get_patient", return_value={**fake_p, "name": "Asha Updated"}),
        ):
            upd = client.patch(
                "/patient/profile",
                headers=pat_h,
                json={
                    "full_name": "Asha Updated",
                    "preferred_language": "mr",
                    "emergency_contact_name": "Ramesh",
                    "emergency_contact_phone": "+919822223333",
                    "email": "pat_p14_new@vivoquest.com",
                },
            )
            assert upd.status_code == 200
            assert mock_care_upd.called
            otp = upd.json()["verification"]["email"]["dev_otp"]

        # preferred_language returned in /patient/me
        assert client.get("/patient/me", headers=pat_h).json()["preferred_language"] == "mr"

        # Old email still required until verified
        assert client.post("/auth/login", json={"email": "pat_p14_new@vivoquest.com", "password": "User123!"}).status_code == 401
        assert client.post("/auth/login", json={"email": "pat_p14@vivoquest.com", "password": "User123!"}).status_code == 200

        with patch("app.main.care_client.get_patient", return_value=fake_p):
            ver = client.post("/patient/profile/verify-contact", headers=pat_h, json={"change_type": "email", "otp_code": otp})
            assert ver.status_code == 200
            assert ver.json()["email"] == "pat_p14_new@vivoquest.com"
        assert client.post("/auth/login", json={"email": "pat_p14_new@vivoquest.com", "password": "User123!"}).status_code == 200

        # Audit log recorded field names only (never values)
        db = SessionLocal()
        try:
            prof_audits = db.query(AuditLog).filter(AuditLog.action == "patient_profile_updated").all()
            assert len(prof_audits) >= 1
            assert "Asha Updated" not in prof_audits[-1].details
            assert "Ramesh" not in prof_audits[-1].details
        finally:
            db.close()

        # ------------------------------------------------------------------
        # 2. Family v2 invite, permissions enforced server-side, clinical notes refused, preview, revocation
        # ------------------------------------------------------------------
        inv = client.post(
            "/patient/family/invite",
            headers=pat_h,
            json={"full_name": "Meera Fam", "email": "meera_p14@vivoquest.com"},
        )
        assert inv.status_code == 201
        inv_data = inv.json()
        consent_id = inv_data["id"]
        assert inv_data["can_view_visits"] is False
        assert inv_data["can_view_care_plan"] is False
        assert inv_data["can_view_medication_records"] is False
        assert inv_data["can_view_reports"] is False
        assert inv_data["can_view_checkins"] is False

        # Family member sets their own password
        acc = client.post(
            "/family/accept-invite",
            json={"invite_token": inv_data["invite_token"], "new_password": "FamilySecret123!"},
        )
        assert acc.status_code == 200
        fam_h = {"Authorization": f"Bearer {acc.json()['access_token']}"}

        # With all permissions False, every family endpoint is 403
        assert client.get("/visits", headers=fam_h).status_code == 403
        assert client.get(f"/patients/{p_id}/plans", headers=fam_h).status_code == 403
        assert client.get("/patient/medicine-history", headers=fam_h).status_code == 403
        assert client.get(f"/visits/{v_id}/report", headers=fam_h).status_code == 403
        assert client.get(f"/family/patients/{p_id}/checkins", headers=fam_h).status_code == 403

        # Doctor clinical notes are NEVER reachable by family
        assert client.get(f"/doctor/patients/{p_id}/notes", headers=fam_h).status_code == 403
        assert client.post(f"/doctor/patients/{p_id}/notes", headers=fam_h, json={"note": "x"}).status_code == 403
        assert client.get(f"/doctor/patients/{p_id}", headers=fam_h).status_code == 403

        # Preview matches permissions (all null when false)
        prev0 = client.get(f"/patient/family/{consent_id}/preview", headers=pat_h).json()
        assert prev0["visits"] is None
        assert prev0["care_plan"] is None
        assert prev0["medication_records"] is None
        assert prev0["reports"] is None
        assert prev0["checkins"] is None

        # Enable all permissions and verify endpoints + preview match
        assert (
            client.patch(
                f"/patients/{p_id}/family/{consent_id}",
                headers=pat_h,
                json={
                    "can_view_visits": True,
                    "can_view_care_plan": True,
                    "can_view_medication_records": True,
                    "can_view_reports": True,
                    "can_view_checkins": True,
                    "can_tick_reminders": False,
                },
            ).status_code
            == 200
        )
        assert client.get("/visits", headers=fam_h).status_code == 200
        assert client.get(f"/patients/{p_id}/plans", headers=fam_h).status_code == 200
        assert client.get("/patient/medicine-history", headers=fam_h).status_code == 200
        assert client.get(f"/family/patients/{p_id}/checkins", headers=fam_h).status_code == 200
        prev1 = client.get(f"/patient/family/{consent_id}/preview", headers=pat_h).json()
        assert prev1["visits"] is not None
        assert prev1["care_plan"] is not None
        assert prev1["medication_records"] is not None
        assert prev1["reports"] is not None
        assert prev1["checkins"] is not None

        # Removal revokes tokens immediately
        assert client.delete(f"/patients/{p_id}/family/{consent_id}", headers=pat_h).status_code == 200
        assert client.get("/family/me", headers=fam_h).status_code == 403
        assert client.get("/visits", headers=fam_h).status_code == 403

        # ------------------------------------------------------------------
        # 3. Privacy delete request & Notification preferences
        # ------------------------------------------------------------------
        pdr = client.post("/patient/privacy/delete-request", headers=pat_h, json={"reason": "Moving abroad"})
        assert pdr.status_code == 201
        assert pdr.json()["status"] == "PENDING"
        assert len(client.get("/patient/privacy/delete-request", headers=pat_h).json()) == 1
        assert len(client.get("/admin/privacy/delete-requests", headers=admin_h).json()) >= 1

        np0 = client.get("/patient/notification-preferences", headers=pat_h).json()
        assert np0["urgent_health_alerts"] is True
        assert np0["urgent_health_alerts_locked"] is True
        assert client.patch("/patient/notification-preferences", headers=pat_h, json={"urgent_health_alerts": False}).status_code == 422
        np1 = client.patch("/patient/notification-preferences", headers=pat_h, json={"medicine_reminders": False}).json()
        assert np1["medicine_reminders"] is False
        assert np1["urgent_health_alerts"] is True

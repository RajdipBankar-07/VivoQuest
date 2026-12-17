import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import DeviceToken, FamilyConsent, FamilyInviteToken


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str | None = None):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": full_name or role.title(),
            "password": "User123!",
            "role": role,
            **({"work_phone": "+919800000099"} if role == "nurse" else {}),
        },
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_stage1_invite_expiry_resend_cancel_removal_and_isolation():
    fake_p1 = {"id": str(uuid.uuid4()), "name": "Patient One", "gender": "female", "year_of_birth": 1968, "phone_number": "+919876500001", "address": "BLR"}
    fake_p2 = {"id": str(uuid.uuid4()), "name": "Patient Two", "gender": "male", "year_of_birth": 1962, "phone_number": "+919876500002", "address": "BLR"}
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        _, pat1_h = _ensure_user(client, admin_h, "pat1_cc1@vivoquest.com", "patient", "Pat One")
        pat1_uid = client.get("/auth/me", headers=pat1_h).json()["id"]
        _, pat2_h = _ensure_user(client, admin_h, "pat2_cc1@vivoquest.com", "patient", "Pat Two")
        pat2_uid = client.get("/auth/me", headers=pat2_h).json()["id"]

        with patch("app.main.care_client.create_patient", side_effect=[fake_p1, fake_p2]):
            p1_id = client.post("/admin/patients", headers=admin_h, json={"name": "Patient One", "age": 58, "sex": "female", "phone": "+919876500001", "address": "BLR"}).json()["id"]
            p2_id = client.post("/admin/patients", headers=admin_h, json={"name": "Patient Two", "age": 64, "sex": "male", "phone": "+919876500002", "address": "BLR"}).json()["id"]

        client.post(f"/admin/patients/{p1_id}/link-user", headers=admin_h, json={"user_id": pat1_uid})
        client.post(f"/admin/patients/{p2_id}/link-user", headers=admin_h, json={"user_id": pat2_uid})

        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            f2_id = client.post(f"/patients/{p2_id}/files", headers=admin_h, files={"file": ("d.pdf", sample_pdf, "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            p2_plan_id = client.post(f"/patients/{p2_id}/files/{f2_id}/draft-plan", headers=admin_h).json()["id"]
        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            assert client.post(f"/doctor/plans/{p2_plan_id}/approve", headers=doctor_h).status_code == 200
        p2_visit_id = client.post(f"/admin/plans/{p2_plan_id}/create-visits", headers=admin_h).json()[0]["id"]

        # 1. Invalid relation & emergency contact without consent must fail (422)
        bad_rel = client.post(
            "/patient/family/invite",
            headers=pat1_h,
            json={"full_name": "Test", "email": "badrel@vivoquest.com", "relation": "Cousin"},
        )
        assert bad_rel.status_code == 422

        bad_emg = client.post(
            "/patient/family/invite",
            headers=pat1_h,
            json={
                "full_name": "Test",
                "email": "bademg@vivoquest.com",
                "relation": "Son",
                "is_emergency_contact": True,
                "emergency_contact_consent": False,
            },
        )
        assert bad_emg.status_code == 422

        # 2. Valid email invite with relation + emergency consent -> 48h expiry
        inv = client.post(
            "/patient/family/invite",
            headers=pat1_h,
            json={
                "full_name": "Asha Son",
                "email": f"asha_{uuid.uuid4().hex[:6]}@vivoquest.com",
                "relation": "Son",
                "is_emergency_contact": True,
                "emergency_contact_consent": True,
                "can_view_visits": True,
            },
        )
        assert inv.status_code == 201, inv.text
        inv_data = inv.json()
        assert inv_data["relation"] == "Son"
        assert inv_data["is_emergency_contact"] is True
        assert inv_data["invite_status"] == "PENDING"
        assert inv_data["invite_link"].startswith("vivoquest://accept-invite?token=")

        # 3. Resend invalidates old token and issues a new one
        old_token = inv_data["invite_token"]
        resend = client.post(f"/patient/family/{inv_data['id']}/resend", headers=pat1_h)
        assert resend.status_code == 200
        new_token = resend.json()["invite_token"]
        assert new_token != old_token

        old_accept = client.post(
            "/family/accept-invite",
            json={"invite_token": old_token, "new_password": "Password123!"},
        )
        assert old_accept.status_code == 400

        # 4. Expired token (>48h) is rejected
        with SessionLocal() as db:
            tok_row = db.query(FamilyInviteToken).filter(FamilyInviteToken.invite_token == new_token).first()
            assert tok_row is not None
            tok_row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
            db.commit()

        expired_accept = client.post(
            "/family/accept-invite",
            json={"invite_token": new_token, "new_password": "Password123!"},
        )
        assert expired_accept.status_code == 400

        # Resend again and accept
        resend2 = client.post(f"/patient/family/{inv_data['id']}/resend", headers=pat1_h)
        assert resend2.status_code == 200
        tok2 = resend2.json()["invite_token"]

        acc = client.post(
            "/family/accept-invite",
            json={"invite_token": tok2, "new_password": "Password123!"},
        )
        assert acc.status_code == 200, acc.text
        fam_h = {"Authorization": f"Bearer {acc.json()['access_token']}"}
        fam_uid = acc.json()["user"]["id"]

        # Single-use: reusing tok2 fails
        acc_reuse = client.post(
            "/family/accept-invite",
            json={"invite_token": tok2, "new_password": "Password123!"},
        )
        assert acc_reuse.status_code == 400

        # Register device token for family user to verify cleanup on removal
        with SessionLocal() as db:
            db.add(DeviceToken(user_id=fam_uid, token=f"ExponentPushToken[{uuid.uuid4().hex}]", platform="android"))
            db.commit()

        # 5. Cross-patient isolation: Patient 1's family CANNOT read Patient 2's data by guessing IDs
        assert client.get(f"/patients/{p2_id}/plans", headers=fam_h).status_code == 403
        assert client.get(f"/patients/{p2_id}/files", headers=fam_h).status_code == 403
        assert client.get(f"/visits/{p2_visit_id}/report", headers=fam_h).status_code == 403
        assert client.get(f"/family/patients/{p2_id}/checkins", headers=fam_h).status_code == 403
        assert client.get(f"/patients/{p2_id}/family", headers=fam_h).status_code == 403

        # 6. Legacy phone invite + OTP still works & cancel works
        phone_inv = client.post(
            "/patient/family/invite",
            headers=pat1_h,
            json={"full_name": "Phone Fam", "phone": f"+9199{uuid.uuid4().int % 10**8:08d}", "relation": "Sibling"},
        )
        assert phone_inv.status_code == 201
        phone_cancel = client.post(f"/patient/family/{phone_inv.json()['id']}/cancel", headers=pat1_h)
        assert phone_cancel.status_code == 200
        assert (
            client.post(
                "/family/accept-invite",
                json={"invite_token": phone_inv.json()["invite_token"], "new_password": "Password123!"},
            ).status_code
            == 400
        )

        # 7. Removal: stops login, invalidates existing JWT, clears device tokens, allows request-access
        rem = client.delete(f"/patients/{p1_id}/family/{inv_data['id']}", headers=pat1_h)
        assert rem.status_code == 200

        me_after = client.get("/family/me", headers=fam_h)
        assert me_after.status_code == 403
        assert "ended by the patient" in me_after.json()["detail"].lower()

        login_after = client.post(
            "/auth/login",
            json={"email": inv_data["email"], "password": "Password123!"},
        )
        assert login_after.status_code == 403
        assert "ended by the patient" in login_after.json()["detail"].lower()

        with SessionLocal() as db:
            assert db.query(DeviceToken).filter(DeviceToken.user_id == fam_uid).count() == 0

        # Request access / contact support works and logs audit
        req_acc = client.post(
            "/family/request-access",
            json={"email": inv_data["email"], "note": "Please restore my access"},
        )
        assert req_acc.status_code == 200
        assert req_acc.json()["requested"] is True

        # Verify audit trail
        actions = [e["action"] for e in client.get("/admin/audit-logs", headers=admin_h).json()]
        for expected in (
            "family_invited",
            "family_invite_resent",
            "family_invite_cancelled",
            "family_invite_accepted",
            "family_removed",
            "family_access_requested",
        ):
            assert expected in actions


def test_stage1_legal_guardian_and_separate_emergency_contact():
    fake_p = {"id": str(uuid.uuid4()), "name": "Guardian Patient", "gender": "female", "year_of_birth": 1955, "phone_number": "+919876599999", "address": "BLR"}
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        _, pat_h = _ensure_user(client, admin_h, "pat_guard@vivoquest.com", "patient", "Guard Pat")
        pat_uid = client.get("/auth/me", headers=pat_h).json()["id"]

        # 1. Separate emergency contact at sign-up requires patient consent
        with patch("app.main.care_client.create_patient", return_value=fake_p):
            no_consent = client.post(
                "/admin/patients",
                headers=admin_h,
                json={
                    "name": "Guardian Patient",
                    "age": 71,
                    "sex": "female",
                    "phone": "+919876599999",
                    "emergency_contact_name": "Ramesh",
                    "emergency_contact_phone": "+919800011122",
                    "emergency_contact_consent": False,
                },
            )
            assert no_consent.status_code == 422

            with_consent = client.post(
                "/admin/patients",
                headers=admin_h,
                json={
                    "name": "Guardian Patient",
                    "age": 71,
                    "sex": "female",
                    "phone": "+919876599999",
                    "emergency_contact_name": "Ramesh",
                    "emergency_contact_phone": "+919800011122",
                    "emergency_contact_relation": "Spouse",
                    "emergency_contact_consent": True,
                },
            )
            assert with_consent.status_code == 201
            pid = with_consent.json()["id"]
            assert with_consent.json()["emergency_contact_name"] == "Ramesh"
            assert with_consent.json()["emergency_contact_consent"] is True

        client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid})

        # 2. Only admin can add legal guardian, and documents must be checked
        g_email = f"guard_{uuid.uuid4().hex[:6]}@vivoquest.com"
        pat_try = client.post(
            f"/admin/patients/{pid}/legal-guardian",
            headers=pat_h,
            json={"full_name": "Meera", "email": g_email, "relation": "Daughter", "document_ref": "POA-1", "documents_checked": True},
        )
        assert pat_try.status_code == 403

        no_doc = client.post(
            f"/admin/patients/{pid}/legal-guardian",
            headers=admin_h,
            json={"full_name": "Meera", "email": g_email, "relation": "Daughter", "document_ref": "", "documents_checked": False},
        )
        assert no_doc.status_code == 422

        g_res = client.post(
            f"/admin/patients/{pid}/legal-guardian",
            headers=admin_h,
            json={"full_name": "Meera", "email": g_email, "relation": "Daughter", "document_ref": "POA-2026-01", "documents_checked": True},
        )
        assert g_res.status_code == 201, g_res.text
        g_cid = g_res.json()["id"]
        assert g_res.json()["is_legal_guardian"] is True

        # 3. Patient CANNOT remove legal guardian (403)
        pat_del = client.delete(f"/patients/{pid}/family/{g_cid}", headers=pat_h)
        assert pat_del.status_code == 403
        pat_cancel = client.post(f"/patient/family/{g_cid}/cancel", headers=pat_h)
        assert pat_cancel.status_code == 403

        # 4. Admin can update and remove legal guardian
        g_upd = client.patch(
            f"/admin/patients/{pid}/legal-guardian/{g_cid}",
            headers=admin_h,
            json={"document_ref": "POA-2026-02", "relation": "Other"},
        )
        assert g_upd.status_code == 200
        assert g_upd.json()["guardian_document_ref"] == "POA-2026-02"

        g_del = client.delete(f"/admin/patients/{pid}/legal-guardian/{g_cid}", headers=admin_h)
        assert g_del.status_code == 200

        # 5. Separate emergency contact remains intact after family/guardian removal
        emg = client.get(f"/admin/patients/{pid}/emergency-contact", headers=admin_h)
        assert emg.status_code == 200
        assert emg.json()["emergency_contact_name"] == "Ramesh"
        assert emg.json()["emergency_contact_consent"] is True

        actions = [e["action"] for e in client.get("/admin/audit-logs", headers=admin_h).json()]
        for expected in ("admin_guardian_added", "admin_guardian_updated", "admin_guardian_removed"):
            assert expected in actions

import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import AuditLog, Notification, NurseProfile, Patient, User, Visit


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_mandatory_nurse_phone_validation_consent_and_privacy():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        tag = uuid.uuid4().hex[:6]

        # 1. Phone required on admin Add Nurse (POST /admin/users)
        no_phone_res = client.post(
            "/admin/users",
            headers=admin_h,
            json={
                "email": f"n_nophone_{tag}@vivoquest.com",
                "full_name": "Nurse NoPhone",
                "password": "User123!",
                "role": "nurse",
            },
        )
        assert no_phone_res.status_code == 422

        empty_phone_res = client.post(
            "/admin/users",
            headers=admin_h,
            json={
                "email": f"n_empty_{tag}@vivoquest.com",
                "full_name": "Nurse Empty",
                "password": "User123!",
                "role": "nurse",
                "work_phone": "   ",
            },
        )
        assert empty_phone_res.status_code == 422

        bad_india_res = client.post(
            "/admin/users",
            headers=admin_h,
            json={
                "email": f"n_bad_{tag}@vivoquest.com",
                "full_name": "Nurse Bad",
                "password": "User123!",
                "role": "nurse",
                "work_phone": "5123456789",
            },
        )
        assert bad_india_res.status_code == 422

        # Create nurse with 10-digit Indian mobile -> normalized to +91XXXXXXXXXX
        n1_res = client.post(
            "/admin/users",
            headers=admin_h,
            json={
                "email": f"n1_m_{tag}@vivoquest.com",
                "full_name": f"Nurse One {tag}",
                "password": "User123!",
                "role": "nurse",
                "work_phone": "98200 12345",
            },
        )
        assert n1_res.status_code == 201, n1_res.text
        n1_id = n1_res.json()["id"]
        assert n1_res.json()["work_phone"] == "+919820012345"
        n1_h = _login(client, f"n1_m_{tag}@vivoquest.com", "User123!")

        # 2. Required on admin edit (PUT /admin/nurses/{id}/profile)
        bad_edit = client.put(
            f"/admin/nurses/{n1_id}/profile",
            headers=admin_h,
            json={"service_zones": ["400053"], "city": "Mumbai", "skills": ["general"], "work_phone": ""},
        )
        assert bad_edit.status_code == 422

        ok_edit = client.put(
            f"/admin/nurses/{n1_id}/profile",
            headers=admin_h,
            json={"service_zones": ["400053"], "city": "Mumbai", "skills": ["general"], "work_phone": "+91 98200 12345"},
        )
        assert ok_edit.status_code == 200
        assert ok_edit.json()["work_phone"] == "+919820012345"
        assert ok_edit.json()["share_phone_with_colleagues"] is True

        # 3. GET /nurse/me & POST /nurse/profile/consent
        me_res = client.get("/nurse/me", headers=n1_h)
        assert me_res.status_code == 200
        assert me_res.json()["profile_complete"] is True
        assert me_res.json()["work_phone"] == "+919820012345"
        assert me_res.json()["phone_shared_consent_at"] is None

        c1 = client.post("/nurse/profile/consent", headers=n1_h)
        assert c1.status_code == 200
        first_ts = c1.json()["phone_shared_consent_at"]
        assert first_ts is not None
        assert c1.json()["already_consented"] is False

        c2 = client.post("/nurse/profile/consent", headers=n1_h)
        assert c2.status_code == 200
        assert c2.json()["phone_shared_consent_at"] == first_ts
        assert c2.json()["already_consented"] is True

        # 4. PATCH /nurse/profile: cannot clear, normalizes, audit + admin notification on change
        assert client.patch("/nurse/profile", headers=n1_h, json={"work_phone": ""}).status_code == 422
        assert client.patch("/nurse/profile", headers=n1_h, json={"work_phone": None}).status_code == 422

        chg = client.patch(
            "/nurse/profile",
            headers=n1_h,
            json={"work_phone": "09876543210", "share_phone_with_colleagues": False},
        )
        assert chg.status_code == 200, chg.text
        assert chg.json()["work_phone"] == "+919876543210"
        assert chg.json()["share_phone_with_colleagues"] is True

        with SessionLocal() as db:
            audit = (
                db.query(AuditLog)
                .filter(AuditLog.action == "nurse_phone_changed", AuditLog.resource == f"nurse:{n1_id}")
                .order_by(AuditLog.id.desc())
                .first()
            )
            assert audit is not None
            assert "+91******2345" in audit.details
            assert "+91******3210" in audit.details
            assert "9820012345" not in audit.details
            assert "9876543210" not in audit.details

            admin_role_id = db.query(User).filter(User.email == "admin@vivoquest.com").first().id
            notifs = db.query(Notification).filter(Notification.user_id == admin_role_id).order_by(Notification.id.desc()).all()
            assert any("+91******2345" in n.text and "+91******3210" in n.text for n in notifs)

        # 5. Nurse without phone is flagged profile_complete=False and excluded from cover candidates
        n2_res = client.post(
            "/admin/users",
            headers=admin_h,
            json={
                "email": f"n2_m_{tag}@vivoquest.com",
                "full_name": f"Nurse LegacyNoPhone {tag}",
                "password": "User123!",
                "role": "nurse",
                "work_phone": "+919811111111",
            },
        )
        assert n2_res.status_code == 201
        n2_id = n2_res.json()["id"]
        n2_h = _login(client, f"n2_m_{tag}@vivoquest.com", "User123!")
        # Simulate legacy nurse without a phone directly in DB
        with SessionLocal() as db:
            prof2 = db.query(NurseProfile).filter(NurseProfile.nurse_id == n2_id).first()
            prof2.work_phone = None
            prof2.service_zones = ["400053"]
            prof2.city = "Mumbai"
            prof2.skills = ["general"]
            db.commit()

        assert client.get("/nurse/me", headers=n2_h).json()["profile_complete"] is False

        # Setup patient, family, and visit for n1
        pat_res = client.post(
            "/admin/users",
            headers=admin_h,
            json={"email": f"pat_m_{tag}@vivoquest.com", "full_name": "Pat M", "password": "User123!", "role": "patient"},
        )
        assert pat_res.status_code == 201
        pat_uid = pat_res.json()["id"]
        pat_h = _login(client, f"pat_m_{tag}@vivoquest.com", "User123!")

        fam_res = client.post(
            "/admin/users",
            headers=admin_h,
            json={"email": f"fam_m_{tag}@vivoquest.com", "full_name": "Fam M", "password": "User123!", "role": "family"},
        )
        assert fam_res.status_code == 201
        fam_uid = fam_res.json()["id"]
        fam_h = _login(client, f"fam_m_{tag}@vivoquest.com", "User123!")

        with patch("app.main.care_client.create_patient", return_value={"id": str(uuid.uuid4()), "name": "Pat M"}):
            p = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Pat M", "age": 60, "sex": "female", "phone": "+919700000000", "address": "Mumbai"},
            )
            assert p.status_code == 201
            pid = p.json()["id"]
        assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n1_id}).status_code == 200

        visit_date = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%d")
        with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
            fid = client.post(f"/patients/{pid}/files", headers=admin_h, files={"file": ("ds.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(b"%PDF-1.4\n%%EOF\n", "application/pdf")):
            plan_id = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h).json()["id"]
        assert client.put(
            f"/doctor/plans/{plan_id}",
            headers=doctor_h,
            json={"visits": {"pattern": "single", "dates": [visit_date]}, "medicines": [], "nutrition_advice": [], "follow_up": {"date": visit_date, "doctor": "Dr"}},
        ).status_code == 200
        with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
        vid = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()[0]["id"]

        with SessionLocal() as db:
            pat = db.query(Patient).filter(Patient.id == pid).first()
            pat.service_zone = "400053"
            pat.city = "Mumbai"
            v = db.query(Visit).filter(Visit.id == vid).first()
            v.nurse_id = n1_id
            db.commit()

        # n2 has no phone -> NOT in cover candidates
        cands = client.get(f"/nurse/visits/{vid}/cover-candidates", headers=n1_h).json()
        assert n2_id not in {c["nurse_id"] for c in cands}

        # Give n2 a phone -> now appears with phone
        assert client.put(
            f"/admin/nurses/{n2_id}/profile",
            headers=admin_h,
            json={"service_zones": ["400053"], "city": "Mumbai", "skills": ["general"], "work_phone": "9811122233"},
        ).status_code == 200
        cands_with_phone = client.get(f"/nurse/visits/{vid}/cover-candidates", headers=n1_h).json()
        n2_cand = next(c for c in cands_with_phone if c["nurse_id"] == n2_id)
        assert n2_cand["phone"] == "+919811122233"

        # 6. Link family user and verify patient, family, and doctor endpoints NEVER leak nurse phone
        inv = client.post("/patient/family/invite", headers=pat_h, json={"email": f"fam_m_{tag}@vivoquest.com", "relationship": "daughter"})
        if inv.status_code == 201 and inv.json().get("token"):
            client.post("/family/accept-invite", headers=fam_h, json={"token": inv.json()["token"]})

        sensitive_numbers = ["9876543210", "9820012345", "9811122233"]
        endpoints_to_check = [
            (pat_h, "/patient/me"),
            (pat_h, "/patient/visits"),
            (pat_h, f"/patient/visits/{vid}"),
            (pat_h, "/patient/reports"),
            (pat_h, "/messages"),
            (fam_h, "/family/visits"),
            (doctor_h, "/doctor/patients"),
            (doctor_h, f"/doctor/patients/{pid}/visits"),
            (doctor_h, "/doctor/reports"),
        ]
        for hdrs, path in endpoints_to_check:
            r = client.get(path, headers=hdrs)
            body_str = r.text
            for num in sensitive_numbers:
                assert num not in body_str, f"Leaked nurse phone {num} in {path}"

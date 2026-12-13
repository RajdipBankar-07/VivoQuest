"""Phase 3 end-to-end regression tests for Phase 1 + Phase 2."""

from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app, run_access_cleanup_engine
from app.models import AuditLog, CareEpisode, CoverRequest, FamilyConsent, Patient, Visit, VisitReport
from app.schedule_util import IST


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str) -> tuple[int, dict[str, str]]:
    r = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "password": "Password123!",
            "full_name": name,
            "role": role,
            **({"work_phone": "+919800000001"} if role == "nurse" else {}),
        },
    )
    h = _login(client, email, "Password123!")
    uid = r.json()["id"] if r.status_code == 201 else client.get("/auth/me", headers=h).json()["id"]
    return uid, h


def test_phase1_and_phase2_end_to_end():
    tag = uuid.uuid4().hex[:6]
    fake_pat = {
        "id": str(uuid.uuid4()),
        "name": f"E2E Patient {tag}",
        "gender": "female",
        "year_of_birth": 1959,
        "phone_number": "+919811119999",
        "address": "Bandra, Mumbai",
    }
    today = datetime.now(IST).date()
    dates_6 = [(today + timedelta(days=i)).isoformat() for i in (1, 2, 4, 6, 8, 10)]

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")

        priya_id, priya_h = _ensure_user(client, admin_h, f"priya_{tag}@vivoquest.com", "nurse", "Nurse Priya")
        asha_id, asha_h = _ensure_user(client, admin_h, f"asha_{tag}@vivoquest.com", "nurse", "Nurse Asha")
        other_nid, other_nh = _ensure_user(client, admin_h, f"other_{tag}@vivoquest.com", "nurse", "Nurse Other")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_{tag}@vivoquest.com", "patient", fake_pat["name"])
        fam_uid, fam_h = _ensure_user(client, admin_h, f"fam_{tag}@vivoquest.com", "family", f"Family {tag}")

        for nid in (priya_id, asha_id, other_nid):
            assert client.put(
                f"/admin/nurses/{nid}/profile",
                headers=admin_h,
                json={"city": "Mumbai", "skills": ["general"], "is_active": True, "work_phone": "+919800012345"},
            ).status_code == 200

        with patch("app.main.care_client.create_patient", return_value=fake_pat):
            p = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": fake_pat["name"], "age": 66, "sex": "female", "phone": "+919811119999", "address": "Bandra, Mumbai"},
            )
            assert p.status_code == 201
            pid = p.json()["id"]
        assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200
        with SessionLocal() as db:
            db.add(
                FamilyConsent(
                    patient_id=pid,
                    family_user_id=fam_uid,
                    granted_by_user_id=pat_uid,
                    can_view_visits=True,
                    can_view_reports=True,
                    is_active=True,
                )
            )
            db.commit()

        with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
            fid = client.post(f"/patients/{pid}/files", headers=admin_h, files={"file": ("ds.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(b"%PDF-1.4\n%%EOF\n", "application/pdf")):
            plan_id = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h).json()["id"]
        assert client.put(
            f"/doctor/plans/{plan_id}",
            headers=doctor_h,
            json={"visits": {"pattern": "custom", "dates": dates_6}, "medicines": [], "nutrition_advice": [], "follow_up": {"date": dates_6[-1], "doctor": "Dr. Test"}},
        ).status_code == 200
        with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
        visits = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()
        assert len(visits) == 6
        assert [v["visit_number"] for v in visits] == [1, 2, 3, 4, 5, 6]
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": priya_id}).status_code == 200

        # TEST 1: Transfer Visit 1 from Priya to Asha -> Patient sees & messages Asha
        v1 = visits[0]
        cr = client.post(f"/nurse/visits/{v1['id']}/cover-requests", headers=priya_h, json={"candidate_nurse_id": asha_id, "note": ""})
        assert cr.status_code == 201
        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            assert client.post(f"/nurse/cover-requests/{cr.json()['id']}/accept", headers=asha_h).status_code == 200

        pat_me = client.get("/patient/me", headers=pat_h).json()
        assert pat_me["assigned_nurse_id"] == asha_id
        assert pat_me["assigned_nurse_name"] == "Nurse Asha"

        pat_msg = client.post("/messages", headers=pat_h, json={"body": "Hello Nurse Asha"})
        assert pat_msg.status_code == 201
        assert pat_msg.json()["recipient_user_id"] == asha_id

        # TEST 8: Unrelated nurse cannot access patient messages or visits
        assert client.get(f"/messages?patient_id={pid}", headers=other_nh).status_code == 403

        # TEST 2: Reschedule Visit 2 (dates_6[1]) by +1 day without shifting Visit 3 (dates_6[2])
        v2, v3 = visits[1], visits[2]
        orig_d2 = v2["visit_date"]
        new_d2 = (datetime.strptime(orig_d2, "%Y-%m-%d").date() + timedelta(days=1)).isoformat()
        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            prop = client.post(
                f"/visits/{v2['id']}/propose-time",
                headers=priya_h,
                json={"visit_date": new_d2, "visit_time": "11:30 AM", "reason": "Patient unavailable"},
            )
            assert prop.status_code == 200, prop.text
            assert prop.json()["original_visit_date"] == orig_d2
            assert prop.json()["visit_date"] == new_d2

            fam_visits = client.get("/visits", headers=fam_h).json()
            assert next(x for x in fam_visits if x["id"] == v3["id"])["visit_date"] == dates_6[2]

        # TEST 5: Asha completes Visit 1 & submits report -> Priya sees it immediately
        assert client.post(f"/visits/{v1['id']}/accept", headers=asha_h).status_code == 200
        assert client.post(f"/visits/{v1['id']}/accept", headers=pat_h).status_code == 200
        with patch("app.main.care_client.create_encounter", return_value={"id": str(uuid.uuid4())}), \
             patch("app.main.care_client.create_observation", return_value={"id": str(uuid.uuid4())}), \
             patch("app.main.care_client.upload_visit_photo", return_value={"id": str(uuid.uuid4())}):
            sub = client.post(
                f"/visits/{v1['id']}/report",
                headers=asha_h,
                data={
                    "bp_systolic": 118,
                    "bp_diastolic": 78,
                    "pulse": 72,
                    "weight": 60.0,
                    "blood_sugar": 100.0,
                    "spo2": 98,
                    "temperature": 98.6,
                    "notes": "Cover done",
                },
            )
            assert sub.status_code == 201, sub.text
        with patch("app.main.care_client.get_observations", return_value=[]):
            assert client.get(f"/visits/{v1['id']}/report", headers=priya_h).status_code == 200

        # Expire Asha's 24h cover handover -> Asha loses access while Priya keeps access
        with SessionLocal() as db:
            vr1 = db.query(VisitReport).filter(VisitReport.visit_id == v1["id"]).first()
            vr1.created_at = datetime.now(timezone.utc) - timedelta(hours=26)
            db.commit()
            res_clean = run_access_cleanup_engine(db)
            assert res_clean["revoked_nurse_access"] >= 1
        assert client.get(f"/messages?patient_id={pid}", headers=asha_h).status_code == 403
        assert client.get(f"/messages?patient_id={pid}", headers=priya_h).status_code == 200

        # TEST 4 & 6: Mark remaining visits completed, seed synthetic test report for missing ones, then cleanup after 24h
        with SessionLocal() as db:
            old_ts = datetime.now(timezone.utc) - timedelta(hours=26)
            for v in visits[1:]:
                vr_row = db.query(Visit).filter(Visit.id == v["id"]).first()
                vr_row.status = "COMPLETED"
                vr_row.completed_at = old_ts
                vr_row.updated_at = old_ts
            for ep in db.query(CareEpisode).filter(CareEpisode.patient_id == pid).all():
                ep.closed_at = old_ts
            db.commit()

        seed_res = client.post("/admin/dev/seed-missing-test-reports", headers=admin_h)
        assert seed_res.status_code == 200
        assert seed_res.json()["count"] >= 1
        clean_res = client.delete("/admin/dev/cleanup-test-reports", headers=admin_h)
        assert clean_res.status_code == 200
        assert clean_res.json()["removed_count"] >= 1

        # Now all 6 visits are COMPLETED > 24h ago -> Priya's access is revoked
        with SessionLocal() as db:
            run_access_cleanup_engine(db)
        assert pid in client.get("/nurse/wipe-local", headers=priya_h).json()["wipe_local"]
        assert client.get(f"/messages?patient_id={pid}", headers=priya_h).status_code == 403

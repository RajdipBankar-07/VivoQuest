"""End-to-end test for /admin/covers (/admin/replacements):
1. Extra Care visit + Regular Home Care visit both appear with full patient details,
   location (PatientLocation.label), visit type, visit benefit, and payment details.
2. Nurse-to-nurse cover request appears in cover_requests with enriched visit metadata.
3. Admin reassigns (/admin/visits/{id}/assign-nurse) -> visit leaves needs_nurse,
   history records ADMIN reassignment, and new nurse sees the visit.
"""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import (
    CarePlan,
    ExtraCareRateCard,
    NurseProfile,
    Patient,
    PatientFile,
    PatientLocation,
    User,
    Visit,
)

IST = ZoneInfo("Asia/Kolkata")


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ensure_user(
    client: TestClient,
    admin_h: dict[str, str],
    email: str,
    role: str,
    full_name: str,
    phone: str = "+919820001199",
) -> tuple[int, dict[str, str]]:
    r = client.post(
        "/admin/users",
        json={"email": email, "password": "Password123!", "full_name": full_name, "role": role, "phone": phone},
        headers=admin_h,
    )
    if r.status_code in (200, 201):
        uid = r.json()["id"]
    else:
        with SessionLocal() as db:
            u = db.query(User).filter(User.email == email).first()
            assert u is not None, f"Could not create/find {email}: {r.text}"
            u.phone = phone
            u.full_name = full_name
            u.is_active = True
            db.commit()
            uid = u.id
    return uid, _login(client, email, "Password123!")


def test_covers_e2e_visit_details_location_and_reassign():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        pat_uid, pat_h = _ensure_user(
            client, admin_h, "covers_e2e_pat@vivoquest.com", "patient", "Meera Cover Patient", "+919820114455"
        )
        n1_id, n1_h = _ensure_user(
            client, admin_h, "covers_e2e_n1@vivoquest.com", "nurse", "Nurse Kavita", "+919820114466"
        )
        n2_id, n2_h = _ensure_user(
            client, admin_h, "covers_e2e_n2@vivoquest.com", "nurse", "Nurse Sunita", "+919820114477"
        )

        tomorrow_ist = (datetime.now(IST).date() + timedelta(days=2)).isoformat()
        full_addr = "Flat 704, Palm Grove, Bandra West, Mumbai 400050"

        # Ensure Patient record is initialized via /patient/care-requests
        assert client.get("/patient/care-requests", headers=pat_h).status_code == 200

        with SessionLocal() as db:
            for nid in (n1_id, n2_id):
                prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nid).first()
                if not prof:
                    prof = NurseProfile(nurse_id=nid)
                    db.add(prof)
                prof.staff_type = "nursing"
                prof.city = "Mumbai"
                prof.service_zones_json = '["Mumbai", "Bandra"]'
                prof.is_available_for_extra_care = True
                prof.id_verification_status = "VERIFIED"

            rc = db.query(ExtraCareRateCard).filter(ExtraCareRateCard.staff_type == "nursing", ExtraCareRateCard.is_active.is_(True)).first()
            if not rc:
                rc = ExtraCareRateCard(
                    staff_type="nursing",
                    day_hourly_rate_paise=20000,
                    night_hourly_rate_paise=285000,
                    full_day_rate_paise=205000,
                    night_shift_rate_paise=285000,
                    flat_24h_rate_paise=505000,
                    is_active=True,
                )
                db.add(rc)

            pat = db.query(Patient).filter(Patient.patient_user_id == pat_uid).first()
            assert pat is not None
            pat.service_zone = "Mumbai"
            pat.city = "Mumbai"
            db.query(PatientLocation).filter(PatientLocation.patient_id == pat.id).delete()
            db.add(PatientLocation(patient_id=pat.id, label=full_addr, home_lat=19.060, home_lng=72.830))
            db.commit()
            pat_id = pat.id

        # 1. Create & pay Extra Care Request -> assign Nurse 1 -> Nurse 1 accepts -> Nurse 1 requests cover via contact-admin
        cr_res = client.post(
            "/patient/care-requests",
            json={
                "care_type": "FULL_DAY",
                "staff_type": "nursing",
                "gender_preference": "any",
                "start_date": tomorrow_ist,
                "start_time": "10:00 AM",
                "duration_value": 1,
                "duration_unit": "days",
                "hours_per_day": 8,
                "note": "Post-op wound dressing and vitals monitoring.",
                "terms_accepted": True,
            },
            headers=pat_h,
        )
        assert cr_res.status_code == 201, cr_res.text
        cr_id = cr_res.json()["id"]

        assert client.post(f"/patient/care-requests/{cr_id}/pay", headers=pat_h).status_code == 200
        assert (
            client.post(f"/patient/care-requests/{cr_id}/mock-pay", json={"outcome": "paid"}, headers=pat_h).status_code
            == 200
        )
        assert (
            client.post(
                f"/admin/extra-care-requests/{cr_id}/assign",
                json={"staff_id": n1_id},
                headers=admin_h,
            ).status_code
            == 200
        )
        assert client.post(f"/staff/care-requests/{cr_id}/accept", headers=n1_h).status_code == 200
        assert (
            client.post(
                f"/staff/care-requests/{cr_id}/contact-admin",
                json={"reason": "Family emergency, need cover"},
                headers=n1_h,
            ).status_code
            == 200
        )

        # 2. Also create a Regular Home Care Visit needing a nurse
        with SessionLocal() as db:
            pf = PatientFile(
                patient_id=pat_id,
                care_file_id=f"cf_{pat_id}_{cr_id}",
                file_name="discharge.pdf",
                mime_type="application/pdf",
                size_bytes=100,
                uploaded_by=pat_uid,
            )
            db.add(pf)
            db.flush()
            cp = CarePlan(
                patient_id=pat_id,
                file_id=pf.id,
                status="APPROVED",
                plan_json='{"summary": "Cardiac recovery & daily BP check"}',
                created_by=pat_uid,
                visit_count=5,
                visit_pattern="Once a day",
            )
            db.add(cp)
            db.flush()
            day3_ist = (datetime.now(IST).date() + timedelta(days=3)).isoformat()
            reg_visit = Visit(
                patient_id=pat_id,
                plan_id=cp.id,
                nurse_id=None,
                visit_date=day3_ist,
                visit_time="04:00 PM",
                status="SCHEDULED",
                needs_nurse=True,
                cover_needed=False,
            )
            db.add(reg_visit)
            db.commit()
            reg_visit_id = reg_visit.id

            ec_visit = db.query(Visit).filter(Visit.care_request_id == cr_id).first()
            assert ec_visit is not None
            ec_visit_id = ec_visit.id

        # 3. Verify /admin/replacements returns enriched details for both Extra Care and Regular visits
        rep_res = client.get("/admin/replacements", headers=admin_h)
        assert rep_res.status_code == 200, rep_res.text
        needs = rep_res.json()["needs_nurse"]

        ec_item = next((x for x in needs if x["id"] == ec_visit_id), None)
        reg_item = next((x for x in needs if x["id"] == reg_visit_id), None)
        assert ec_item is not None, f"Extra Care visit #{ec_visit_id} missing from needs_nurse"
        assert reg_item is not None, f"Regular visit #{reg_visit_id} missing from needs_nurse"

        # Extra Care assertions
        assert ec_item["visit_kind"] == "extra_care"
        assert ec_item["visit_kind_label"] == "Extra Care Visit"
        assert ec_item["patient_address"] == full_addr
        assert ec_item["patient_phone"] == "+919820114455"
        assert ec_item["patient_email"] == "covers_e2e_pat@vivoquest.com"
        assert ec_item["payment_status"] == "paid"
        assert ec_item["amount_inr"] == 2050
        assert "Post-op wound dressing" in ec_item["visit_benefit"]

        # Regular Home Care assertions
        assert reg_item["visit_kind"] == "regular"
        assert reg_item["visit_kind_label"] == "Regular Home Care"
        assert reg_item["patient_address"] == full_addr
        assert reg_item["payment_status"] == "plan_covered"
        assert "Cardiac recovery" in reg_item["visit_benefit"]

        # 4. Admin reassigns Extra Care visit to Nurse 2 -> verify removed from needs_nurse & recorded in history
        assign_res = client.post(
            f"/admin/visits/{ec_visit_id}/assign-nurse",
            json={"nurse_id": n2_id, "reason": "Assigned Nurse Sunita for cover"},
            headers=admin_h,
        )
        assert assign_res.status_code == 200, assign_res.text

        rep_after = client.get("/admin/replacements", headers=admin_h)
        assert rep_after.status_code == 200
        needs_after = rep_after.json()["needs_nurse"]
        assert all(x["id"] != ec_visit_id for x in needs_after), "Covered visit should leave needs_nurse"
        assert any(
            h["visit_id"] == ec_visit_id and h["to_nurse"] == n2_id
            for h in rep_after.json()["manually_reassigned"]
        )

        # 5. Nurse 2 creates a nurse-to-nurse cover request -> verify cover_requests in /admin/replacements has enriched metadata
        cov_req_res = client.post(
            f"/nurse/visits/{ec_visit_id}/cover-requests",
            json={"candidate_nurse_id": n1_id, "note": "Personal emergency, please handle this shift."},
            headers=n2_h,
        )
        assert cov_req_res.status_code == 201, cov_req_res.text

        rep_cov = client.get("/admin/replacements", headers=admin_h).json()["cover_requests"]
        cov_row = next((c for c in rep_cov if c["visit_id"] == ec_visit_id), None)
        assert cov_row is not None
        assert cov_row["visit_kind"] == "extra_care"
        assert cov_row["patient_address"] == full_addr
        assert cov_row["payment_status"] == "paid"
        assert cov_row["amount_inr"] == 2050

        # 6. Regression guard: if Patient.assigned_nurse_id is set and a regular visit was left UNASSIGNED
        # with an old assigned_at, /admin/replacements auto-syncs it to CONFIRMED and never shows it as UNASSIGNED.
        with SessionLocal() as db:
            pat_row = db.query(Patient).filter(Patient.id == pat_id).first()
            pat_row.assigned_nurse_id = n2_id
            rv = db.query(Visit).filter(Visit.id == reg_visit_id).first()
            rv.nurse_id = None
            rv.status = "UNASSIGNED"
            rv.needs_nurse = True
            rv.cover_needed = False
            rv.assigned_at = datetime.now(IST) - timedelta(days=3)
            db.commit()

        rep_sync = client.get("/admin/replacements", headers=admin_h)
        assert rep_sync.status_code == 200
        assert all(x["id"] != reg_visit_id for x in rep_sync.json()["needs_nurse"])
        with SessionLocal() as db:
            rv_after = db.query(Visit).filter(Visit.id == reg_visit_id).first()
            assert rv_after.nurse_id == n2_id
            assert rv_after.status == "CONFIRMED"
            assert rv_after.needs_nurse is False

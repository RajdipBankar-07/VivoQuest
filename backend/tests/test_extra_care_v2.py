from datetime import datetime, timedelta, timezone
import uuid

from fastapi.testclient import TestClient

from app.alerts_service import CLINIC_TZ
from app.auth import hash_password
from app.database import SessionLocal
from app.main import app
from app.matching_service import run_extra_care_matching_sweep
from app.models import (
    AuditLog,
    CareRequest,
    ExtraCarePayment,
    ExtraCareRateCard,
    FamilyConsent,
    Notification,
    NurseProfile,
    Patient,
    PatientLocation,
    Role,
    User,
    Visit,
)


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict[str, str], email: str, role_name: str, full_name: str = "Test User", *, login: bool = True) -> tuple[int, dict[str, str]]:
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == email).first()
        if not u:
            role = db.query(Role).filter(Role.name == role_name).first()
            assert role is not None
            u = User(
                email=email,
                full_name=full_name,
                password_hash=hash_password("Pass1234!"),
                role_id=role.id,
                is_active=True,
            )
            db.add(u)
            db.commit()
            db.refresh(u)
        uid = u.id
    return uid, (_login_headers(client, email, "Pass1234!") if login else {})


def test_extra_care_v2_rbac_pricing_matching_privacy_and_transitions():
    with TestClient(app) as client:
        assert client.get("/admin/extra-care-requests").status_code == 401
        assert client.get("/admin/extra-care-requests/1/matching-staff").status_code == 401

        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doc_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        sfx = uuid.uuid4().hex[:6]

        staff1_id, staff1_h = _ensure_user(client, admin_h, f"ec_s1_{sfx}@vivoquest.com", "nurse", "Anil Mehta")
        staff2_id, staff2_h = _ensure_user(client, admin_h, f"ec_s2_{sfx}@vivoquest.com", "nurse", "Suresh Kulkarni")
        pat_u_id, pat_h = _ensure_user(client, admin_h, f"ec_p_{sfx}@vivoquest.com", "patient", "Asha Tiwari")
        other_pat_u_id, other_pat_h = _ensure_user(client, admin_h, f"ec_p2_{sfx}@vivoquest.com", "patient", "Ravi Patil")
        fam_u_id, _ = _ensure_user(client, admin_h, f"ec_f_{sfx}@vivoquest.com", "family", "Meera Tiwari", login=False)

        for h in (doc_h, staff1_h, pat_h):
            assert client.get("/admin/extra-care-requests", headers=h).status_code == 403
            assert client.get("/admin/extra-care-requests/1/matching-staff", headers=h).status_code == 403
            assert client.post("/admin/extra-care-requests/1/assign", json={"staff_id": staff1_id}, headers=h).status_code == 403

        tomorrow_ist = (datetime.now(CLINIC_TZ).date() + timedelta(days=2)).isoformat()
        with SessionLocal() as db:
            # Ensure active non_nursing rate card (₹100/hr day, ₹150/hr night)
            db.add(
                ExtraCareRateCard(
                    staff_type="non_nursing",
                    day_hourly_rate_paise=10000,
                    night_hourly_rate_paise=15000,
                    night_start_hour=22,
                    night_end_hour=6,
                    minimum_hours=2,
                    is_active=True,
                )
            )
            pat_u = db.query(User).filter(User.id == pat_u_id).first()
            if pat_u:
                pat_u.phone = "9876543210"
            pat = Patient(care_patient_id=f"care_ec_1_{sfx}", created_by=pat_u_id, patient_user_id=pat_u_id, city="Mumbai", service_zone="Bandra West")
            other_pat = Patient(care_patient_id=f"care_ec_2_{sfx}", created_by=other_pat_u_id, patient_user_id=other_pat_u_id, city="Mumbai", service_zone="Dadar")
            db.add_all([pat, other_pat])
            db.flush()
            db.add(FamilyConsent(family_user_id=fam_u_id, patient_id=pat.id, granted_by_user_id=pat_u_id, relation="Daughter"))
            db.add(PatientLocation(patient_id=pat.id, label="Bandra West, Mumbai", home_lat=19.060, home_lng=72.830))
            # Staff 1: closer (19.065, 72.835), male, non_nursing
            db.add(NurseProfile(nurse_id=staff1_id, staff_type="non_nursing", gender="male", city="Mumbai", service_zones=["Mumbai"], home_lat=19.065, home_lng=72.835, id_verification_status="VERIFIED", is_active=True))
            # Staff 2: farther (19.120, 72.880), male, non_nursing
            db.add(NurseProfile(nurse_id=staff2_id, staff_type="non_nursing", gender="male", city="Mumbai", service_zones=["Mumbai"], home_lat=19.120, home_lng=72.880, id_verification_status="VERIFIED", is_active=True))
            db.commit()
            pat_id = pat.id

        fam_h = _login_headers(client, f"ec_f_{sfx}@vivoquest.com", "Pass1234!")
        assert client.get("/admin/extra-care-requests", headers=fam_h).status_code == 403

        # 1. Price tampering & duration limits
        bad_dur = client.post(
            "/extra-care/quote",
            json={
                "staff_type": "non_nursing",
                "care_type": "FEW_HOURS",
                "start_date": tomorrow_ist,
                "start_time": "10:00 AM",
                "duration_value": 50,
                "duration_unit": "hours",
            },
            headers=pat_h,
        )
        assert bad_dur.status_code == 422

        # Missing compulsory contact/location fields -> 422
        missing_contact_res = client.post(
            "/patient/care-requests",
            json={
                "care_type": "FEW_HOURS",
                "staff_type": "non_nursing",
                "gender_preference": "male",
                "start_date": tomorrow_ist,
                "start_time": "10:00 AM",
                "duration_value": 2,
                "duration_unit": "hours",
                "note": "Need help with mobility and meals at home.",
                "terms_accepted": True,
            },
            headers=other_pat_h,
        )
        assert missing_contact_res.status_code == 422, missing_contact_res.text

        # Client sends bogus price_total=1 -> server ignores and calculates from rate card (4 hrs * ₹100 = ₹400 = 40000 paise)
        create_res = client.post(
            "/patient/care-requests",
            json={
                "care_type": "FEW_HOURS",
                "staff_type": "non_nursing",
                "gender_preference": "male",
                "start_date": tomorrow_ist,
                "start_time": "10:00 AM",
                "duration_value": 4,
                "duration_unit": "hours",
                "note": "Need help with mobility and meals at home.",
                "terms_accepted": True,
                "price_total": 1,
            },
            headers=pat_h,
        )
        assert create_res.status_code == 201, create_res.text
        cr_data = create_res.json()
        cr_id = cr_data["id"]
        assert cr_data["price_total_paise"] == 40000
        assert cr_data["stage"] == "awaiting_payment"
        assert cr_data["patient_phone"] == "9876543210"
        assert "@" in cr_data["patient_email"]
        assert "Bandra West, Mumbai" in cr_data["patient_address"]

        # Patient isolation: other patient cannot see Asha's request
        other_list = client.get("/patient/care-requests", headers=other_pat_h)
        assert other_list.status_code == 200
        assert all(x["id"] != cr_id for x in other_list.json())

        # Pay via /pay + /mock-pay -> moves to paid
        init_res = client.post(f"/patient/care-requests/{cr_id}/pay", headers=pat_h)
        assert init_res.status_code == 200, init_res.text
        pay_res = client.post(f"/patient/care-requests/{cr_id}/mock-pay", json={"outcome": "paid"}, headers=pat_h)
        assert pay_res.status_code == 200, pay_res.text
        with SessionLocal() as db:
            cr_row = db.query(CareRequest).filter(CareRequest.id == cr_id).first()
            cr_row.status = "paid"
            db.commit()

        # 2. Matching staff endpoint: nearest first + safe fields only
        m_res = client.get(f"/admin/extra-care-requests/{cr_id}/matching-staff", headers=admin_h)
        assert m_res.status_code == 200, m_res.text
        matches = m_res.json()
        assert len(matches) >= 2
        assert matches[0]["id"] == staff1_id
        assert matches[0]["display_name"] == "Anil M."
        assert "phone" not in matches[0] and "email" not in matches[0]

        # 3. Transactional assign -> status becomes assigned; double-assign blocked
        a_res = client.post(f"/admin/extra-care-requests/{cr_id}/assign", json={"staff_id": staff1_id}, headers=admin_h)
        assert a_res.status_code == 200, a_res.text
        assert a_res.json()["stage"] == "assigned"

        dup_res = client.post(f"/admin/extra-care-requests/{cr_id}/assign", json={"staff_id": staff2_id}, headers=admin_h)
        assert dup_res.status_code == 400

        # 4. Privacy before acceptance: staff1 sees area & pay, NOT patient_name/address/phone
        jobs_pending = client.get("/staff/care-requests?tab=pending", headers=staff1_h)
        assert jobs_pending.status_code == 200
        j = next(x for x in jobs_pending.json() if x["care_request_id"] == cr_id)
        assert j["patient_name"] is None
        assert j["patient_address"] is None
        assert j["patient_phone"] is None

        # Other staff cannot accept/decline staff1's assigned job
        assert client.post(f"/staff/care-requests/{cr_id}/accept", headers=staff2_h).status_code == 403

        # Decline requires reason
        assert client.post(f"/staff/care-requests/{cr_id}/decline", json={"reason": ""}, headers=staff1_h).status_code == 422
        dec_res = client.post(f"/staff/care-requests/{cr_id}/decline", json={"reason": "Traffic delay"}, headers=staff1_h)
        assert dec_res.status_code == 200
        with SessionLocal() as db:
            cr_after_dec = db.query(CareRequest).filter(CareRequest.id == cr_id).first()
            assert cr_after_dec.status == "paid"
            assert cr_after_dec.assigned_nurse_id is None

        # Re-assign to staff1, test 30-min timeout sweep
        assert client.post(f"/admin/extra-care-requests/{cr_id}/assign", json={"staff_id": staff1_id}, headers=admin_h).status_code == 200
        with SessionLocal() as db:
            cr_exp = db.query(CareRequest).filter(CareRequest.id == cr_id).first()
            cr_exp.assignment_expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
            db.commit()
            sweep = run_extra_care_matching_sweep(db)
            assert sweep["expired_assignments"] >= 1
            db.refresh(cr_exp)
            assert cr_exp.status == "paid"

        # Assign again and staff1 accepts -> privacy revealed, patient & family notified
        assert client.post(f"/admin/extra-care-requests/{cr_id}/assign", json={"staff_id": staff1_id}, headers=admin_h).status_code == 200
        acc_res = client.post(f"/staff/care-requests/{cr_id}/accept", headers=staff1_h)
        assert acc_res.status_code == 200, acc_res.text

        jobs_acc = client.get("/staff/care-requests?tab=accepted", headers=staff1_h)
        j_acc = next(x for x in jobs_acc.json() if x["care_request_id"] == cr_id)
        assert j_acc["patient_name"] == "Asha Tiwari"
        assert j_acc["patient_phone"] == "9876543210"

        # Start & complete transitions
        assert client.post(f"/staff/care-requests/{cr_id}/start", headers=staff1_h).status_code == 200
        assert client.post(f"/staff/care-requests/{cr_id}/complete", headers=staff1_h).status_code == 200
        # Invalid transition from completed
        assert client.post(f"/admin/extra-care-requests/{cr_id}/cancel", json={"reason": "test"}, headers=admin_h).status_code == 400

        with SessionLocal() as db:
            # Verify family & patient notifications + audit log
            fam_notifs = db.query(Notification).filter(Notification.user_id == fam_u_id).count()
            assert fam_notifs >= 3
            audits = db.query(AuditLog).filter(AuditLog.resource == f"care_request:{cr_id}").count()
            assert audits >= 2

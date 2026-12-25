from fastapi.testclient import TestClient

from app.auth import create_access_token, hash_password
from app.database import SessionLocal
from app.main import app
from app.models import (
    CareCase,
    CareCaseDraftVisit,
    CareCasePayment,
    Patient,
    Role,
    User,
    Visit,
)


def _ensure_role(db, name: str) -> Role:
    r = db.query(Role).filter(Role.name == name).first()
    if not r:
        r = Role(name=name, description=name)
        db.add(r)
        db.commit()
        db.refresh(r)
    return r


def _ensure_user(db, email: str, role_name: str, full_name: str) -> User:
    u = db.query(User).filter(User.email == email).first()
    if u:
        return u
    role = _ensure_role(db, role_name)
    u = User(
        email=email,
        full_name=full_name,
        password_hash=hash_password("TestPass123!"),
        role_id=role.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


def test_stage4_paywall_lock_release_isolation_and_otp_activation():
    db = SessionLocal()
    try:
        admin = _ensure_user(db, "s4_admin@test.com", "admin", "S4 Admin")
        nurse = _ensure_user(db, "s4_nurse@test.com", "nurse", "Priya S")
        other_pat_u = _ensure_user(db, "s4_other@test.com", "patient", "Other Pat")
        if not db.query(Patient).filter(Patient.patient_user_id == other_pat_u.id).first():
            db.add(
                Patient(
                    care_patient_id="s4-other-pat",
                    created_by=admin.id,
                    patient_user_id=other_pat_u.id,
                    account_status="active",
                )
            )

        case = CareCase(
            case_number="VQ-CC-9940",
            public_token="tok_s4_9940",
            full_name="Asha Tendulkar",
            phone="9876500040",
            email="asha9940@example.com",
            address="45 Sea View, Bandra West",
            city="Mumbai",
            service_area="Bandra West",
            for_whom="self",
            status="inquiry",
            doctor_hospital="Dr. Mehta · Lilavati",
            first_36_hours="Check BP twice daily",
            daily_routine="Morning walk & wound check",
            nutrition="Low-salt soft diet",
            rate_per_visit_paise=80000,
            calculated_total_paise=160000,
            final_total_paise=160000,
        )
        db.add(case)
        db.flush()
        for i, d_str in enumerate(["2027-04-10", "2027-04-11"], start=1):
            db.add(
                CareCaseDraftVisit(
                    care_case_id=case.id,
                    visit_number=i,
                    visit_total=2,
                    visit_date=d_str,
                    visit_time="10:00 AM",
                    nurse_id=nurse.id,
                    service_city="Mumbai",
                    service_area="Bandra West",
                    status="DRAFT",
                )
            )
        db.commit()
        db.refresh(case)
        case_id = case.id
    finally:
        db.close()

    client = TestClient(app)
    admin_hdr = {"Authorization": f"Bearer {create_access_token(admin.id, 'admin')}"}
    other_hdr = {"Authorization": f"Bearer {create_access_token(other_pat_u.id, 'patient')}"}

    # 1. Save as plan_ready -> creates patient account in pending_payment
    pr = client.post(f"/admin/care-cases/{case_id}/save-plan-ready", headers=admin_hdr)
    assert pr.status_code == 200
    pat_id = pr.json()["patient_id"]
    assert pat_id is not None

    # 2. Release without payment is impossible (409)
    rel_unpaid = client.post(f"/admin/care-cases/{case_id}/release", headers=admin_hdr)
    assert rel_unpaid.status_code == 409

    # 3. Pending-payment patient gets 403 on visits, documents, and plans; /patient/care-case is locked
    db = SessionLocal()
    try:
        pat_row = db.query(Patient).filter(Patient.id == pat_id).first()
        assert pat_row.account_status == "pending_payment"
        pat_user_id = pat_row.patient_user_id
    finally:
        db.close()

    pat_hdr = {"Authorization": f"Bearer {create_access_token(pat_user_id, 'patient')}"}
    assert client.get("/visits", headers=pat_hdr).status_code == 403
    assert client.get("/patient/visits", headers=pat_hdr).status_code == 403
    assert client.get(f"/patients/{pat_id}/files", headers=pat_hdr).status_code == 403
    assert client.get(f"/patients/{pat_id}/plans", headers=pat_hdr).status_code == 403
    assert client.get("/patient/discharge-plans", headers=pat_hdr).status_code == 403

    locked_res = client.get("/patient/care-case", headers=pat_hdr)
    assert locked_res.status_code == 200
    assert locked_res.json()["locked"] is True
    assert "Dr. Mehta" not in locked_res.text

    # 4. Mark case paid via payment link + mark-paid, then release
    link_res = client.post(f"/admin/care-cases/{case_id}/payment-link", headers=admin_hdr)
    assert link_res.status_code == 200
    mp_res = client.post(
        f"/admin/care-cases/{case_id}/mark-paid",
        json={"reason": "Verified payment for stage 4 test"},
        headers=admin_hdr,
    )
    assert mp_res.status_code == 200

    rel_res = client.post(f"/admin/care-cases/{case_id}/release", headers=admin_hdr)
    assert rel_res.status_code == 200, rel_res.text
    rel_data = rel_res.json()
    assert rel_data["status"] == "released"
    assert rel_data["checklist"]["paid"] is True
    assert rel_data["checklist"]["account_ready"] is True
    assert rel_data["checklist"]["app_link_sent"] is True

    # 5. After release: patient endpoints work and /patient/care-case is unlocked
    assert client.get("/visits", headers=pat_hdr).status_code == 200
    assert client.get(f"/patients/{pat_id}/plans", headers=pat_hdr).status_code == 200
    unlocked = client.get("/patient/care-case", headers=pat_hdr)
    assert unlocked.status_code == 200
    u_json = unlocked.json()
    assert u_json["locked"] is False
    assert u_json["doctor_hospital"] == "Dr. Mehta · Lilavati"
    assert len(u_json["visits"]) == 2

    # 6. A different patient cannot read this patient's plans or files
    assert client.get(f"/patients/{pat_id}/plans", headers=other_hdr).status_code == 403
    assert client.get(f"/patients/{pat_id}/files", headers=other_hdr).status_code == 403

    # 7. Request OTP endpoint works without exposing password
    otp_req = client.post("/auth/patient-activation/request-otp", json={"identifier": "9876500040"})
    assert otp_req.status_code == 200
    assert otp_req.json()["ok"] is True

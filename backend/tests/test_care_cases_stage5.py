from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.alerts_service import CLINIC_TZ
from app.auth import create_access_token, hash_password
from app.care_cases_router import expire_unanswered_nurse_visits
from app.database import SessionLocal
from app.main import app
from app.models import (
    CareCase,
    CareCaseDraftVisit,
    CareCasePayment,
    CarePlan,
    NurseProfile,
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


def test_stage5_nurse_timeout_reschedule_visits_summary_and_overview():
    db = SessionLocal()
    try:
        admin = _ensure_user(db, "s5_admin@test.com", "admin", "S5 Admin")
        nurse = _ensure_user(db, "s5_nurse@test.com", "nurse", "Priya S")
        if not db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse.id).first():
            db.add(NurseProfile(nurse_id=nurse.id, city="Mumbai", service_zones=["Andheri West"], is_active=True))

        today_ist = datetime.now(CLINIC_TZ).date()
        tom_ist = today_ist + timedelta(days=1)
        later_ist = today_ist + timedelta(days=10)

        # Case 1: Released case with today + tomorrow + later visits
        c1 = CareCase(
            case_number="VQ-CC-9950",
            public_token="tok_s5_9950",
            full_name="Asha T",
            phone="9876500050",
            email="asha9950@example.com",
            address="10 Road",
            city="Mumbai",
            service_area="Andheri West",
            for_whom="self",
            status="paid",
            rate_per_visit_paise=80000,
            calculated_total_paise=240000,
            final_total_paise=240000,
        )
        db.add(c1)
        db.flush()
        for i, d_obj in enumerate([today_ist, tom_ist, later_ist], start=1):
            db.add(
                CareCaseDraftVisit(
                    care_case_id=c1.id,
                    visit_number=i,
                    visit_total=3,
                    visit_date=d_obj.isoformat(),
                    visit_time="10:00 AM",
                    nurse_id=nurse.id,
                    service_city="Mumbai",
                    service_area="Andheri West",
                    status="DRAFT",
                )
            )

        # Case 2: Paid case waiting for confirmation (overview counter)
        c2 = CareCase(
            case_number="VQ-CC-9951",
            public_token="tok_s5_9951",
            full_name="Ravi K",
            phone="9876500051",
            email="ravi9951@example.com",
            address="11 Road",
            city="Thane",
            for_whom="self",
            status="paid",
        )
        db.add(c2)

        # Case 3: Link expiring soon (within 24h)
        c3 = CareCase(
            case_number="VQ-CC-9952",
            public_token="tok_s5_9952",
            full_name="Meera R",
            phone="9876500052",
            email="meera9952@example.com",
            address="12 Road",
            city="Mumbai",
            for_whom="self",
            status="link_sent",
        )
        db.add(c3)
        db.flush()
        db.add(
            CareCasePayment(
                care_case_id=c3.id,
                link_token="exp_soon_9952",
                amount_paise=80000,
                status="active",
                expires_at=datetime.now(timezone.utc) + timedelta(hours=6),
            )
        )
        db.commit()
        c1_id = c1.id
    finally:
        db.close()

    client = TestClient(app)
    admin_hdr = {"Authorization": f"Bearer {create_access_token(admin.id, 'admin')}"}
    nurse_hdr = {"Authorization": f"Bearer {create_access_token(nurse.id, 'nurse')}"}

    # 1. Overview counts: cases_waiting_confirmation >= 2, payment_links_expiring_soon >= 1
    ov = client.get("/admin/overview", headers=admin_hdr)
    assert ov.status_code == 200
    na = ov.json()["needs_action"]
    assert na["cases_waiting_confirmation"] >= 2
    assert na["payment_links_expiring_soon"] >= 1

    # 2. Release Case 1
    rel = client.post(f"/admin/care-cases/{c1_id}/release", headers=admin_hdr)
    assert rel.status_code == 200
    plan_id = rel.json()["care_plan_id"]
    pat_id = rel.json()["patient_id"]

    # 3. Visits summary shows today, tomorrow, later in IST with care_case_id & care_case_number
    vs = client.get("/admin/visits/summary?day_tab=today", headers=admin_hdr)
    assert vs.status_code == 200
    vs_json = vs.json()
    assert vs_json["tab_counts"]["today"] >= 1
    assert vs_json["tab_counts"]["tomorrow"] >= 1
    assert vs_json["tab_counts"]["later"] >= 1
    today_items = [x for x in vs_json["items"] if x.get("care_case_id") == c1_id]
    assert len(today_items) == 1
    assert today_items[0]["care_case_number"] == "VQ-CC-9950"
    assert today_items[0]["visit_number"] == 1
    assert today_items[0]["visit_total"] == 3

    # 4. Nurse accepts first visit, patient accepts all visits, then patient reschedules visit 2
    v1_id = today_items[0]["id"]
    acc_n = client.post(f"/visits/{v1_id}/accept", headers=nurse_hdr)
    assert acc_n.status_code == 200

    db = SessionLocal()
    try:
        pat_row = db.query(Patient).filter(Patient.id == pat_id).first()
        pat_hdr = {"Authorization": f"Bearer {create_access_token(pat_row.patient_user_id, 'patient')}"}
        v2 = db.query(Visit).filter(Visit.plan_id == plan_id, Visit.visit_number == 2).first()
        v3 = db.query(Visit).filter(Visit.plan_id == plan_id, Visit.visit_number == 3).first()
        v2_id = v2.id
        v3_id = v3.id
    finally:
        db.close()

    acc_all = client.post(f"/patient/care-plans/{plan_id}/accept-all-visits", headers=pat_hdr)
    assert acc_all.status_code == 200

    # Patient proposes reschedule on visit 2
    resc = client.post(
        f"/visits/{v2_id}/propose-time",
        json={"visit_date": (tom_ist + timedelta(days=1)).isoformat(), "visit_time": "11:30 AM", "change_reason": "Doctor appointment"},
        headers=pat_hdr,
    )
    assert resc.status_code == 200

    # 5. Nurse timeout returns unanswered visit 3 to UNASSIGNED (needs_nurse=True)
    db = SessionLocal()
    try:
        v3_row = db.query(Visit).filter(Visit.id == v3_id).first()
        v3_row.nurse_accepted = False
        v3_row.status = "PROPOSED"
        v3_row.assigned_at = datetime.now(timezone.utc) - timedelta(hours=2)
        db.commit()
        expired_n = expire_unanswered_nurse_visits(db)
        assert expired_n >= 1
        db.refresh(v3_row)
        assert v3_row.status == "UNASSIGNED"
        assert v3_row.nurse_id is None
        assert v3_row.needs_nurse is True
    finally:
        db.close()

from datetime import datetime, timezone
from fastapi.testclient import TestClient

from app.auth import create_access_token, hash_password
from app.database import SessionLocal
from app.main import app
from app.models import (
    AuditLog,
    CareCase,
    CareCaseDraftVisit,
    CareCasePlanVersion,
    ExtraCareRateCard,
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


def test_stage2_plan_builder_pattern_clashes_pricing_and_rbac():
    db = SessionLocal()
    try:
        admin = _ensure_user(db, "s2_admin@test.com", "admin", "S2 Admin")
        coord = _ensure_user(db, "s2_coord@test.com", "care_coordinator", "S2 Coord")
        doc = _ensure_user(db, "s2_doc@test.com", "doctor", "S2 Doc")
        nurse_mum = _ensure_user(db, "s2_nurse_mum@test.com", "nurse", "Priya S")
        nurse_thn = _ensure_user(db, "s2_nurse_thn@test.com", "nurse", "Meera R")
        patient_u = _ensure_user(db, "s2_pat@test.com", "patient", "Asha T")
        family_u = _ensure_user(db, "s2_fam@test.com", "family", "Ravi T")

        if not db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_mum.id).first():
            db.add(
                NurseProfile(
                    nurse_id=nurse_mum.id,
                    city="Mumbai",
                    service_zones=["Andheri West", "Bandra West"],
                    is_active=True,
                )
            )
        if not db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_thn.id).first():
            db.add(
                NurseProfile(
                    nurse_id=nurse_thn.id,
                    city="Thane",
                    service_zones=["Thane West"],
                    is_active=True,
                )
            )

        # Ensure an active nursing rate card (₹900/day)
        db.query(ExtraCareRateCard).filter(ExtraCareRateCard.staff_type == "nursing").update({"is_active": False})
        db.add(
            ExtraCareRateCard(
                staff_type="nursing",
                day_hourly_rate_paise=90000,
                night_hourly_rate_paise=120000,
                is_active=True,
                effective_from=datetime(2025, 1, 1, tzinfo=timezone.utc),
            )
        )

        # Create a CareCase in Mumbai
        case = CareCase(
            case_number="VQ-CC-9901",
            public_token="tok_s2_9901",
            full_name="Asha T",
            phone="9876500001",
            email="asha9901@example.com",
            address="12 Link Road, Andheri West",
            city="Mumbai",
            for_whom="self",
            status="inquiry",
        )
        db.add(case)

        # Existing firm Visit clash for nurse_mum on 2027-01-30 at 10:00 AM
        pat = db.query(Patient).first()
        if not pat:
            pat = Patient(full_name="Existing Pat", care_patient_id="care-pat-s2")
            db.add(pat)
            db.flush()
        db.add(
            Visit(
                patient_id=pat.id,
                nurse_id=nurse_mum.id,
                visit_date="2027-01-30",
                visit_time="10:00 AM",
                status="PROPOSED",
                service_city="Mumbai",
            )
        )
        db.commit()
        db.refresh(case)
        case_id = case.id
    finally:
        db.close()

    client = TestClient(app)
    admin_hdr = {"Authorization": f"Bearer {create_access_token(admin.id, 'admin')}"}

    # 1. RBAC: only admin allowed on Stage 2 endpoints
    for u, rname in [
        (coord, "care_coordinator"),
        (doc, "doctor"),
        (nurse_mum, "nurse"),
        (patient_u, "patient"),
        (family_u, "family"),
    ]:
        hdr = {"Authorization": f"Bearer {create_access_token(u.id, rname)}"}
        assert client.post(f"/admin/care-cases/{case_id}/plan", json={"doctor_hospital": "Dr X"}, headers=hdr).status_code == 403
        assert (
            client.post(
                f"/admin/care-cases/{case_id}/visits/pattern",
                json={"mode": "daily", "start_date": "2027-01-28", "visit_count": 7, "visit_time": "10:00 AM"},
                headers=hdr,
            ).status_code
            == 403
        )
        assert client.patch(f"/admin/care-cases/{case_id}/price", json={"final_total_paise": 50000, "reason": "test"}, headers=hdr).status_code == 403
        assert client.post(f"/admin/care-cases/{case_id}/save-plan-ready", headers=hdr).status_code == 403

    # 2. Save manual care plan twice -> version history keeps v1 and v2
    r1 = client.post(
        f"/admin/care-cases/{case_id}/plan",
        json={
            "doctor_hospital": "Dr. Rao · Kokilaben",
            "first_36_hours": "Monitor vitals q4h",
            "daily_routine": "Morning dressing",
            "nutrition": "Soft high-protein diet",
            "service_area": "Andheri West",
        },
        headers=admin_hdr,
    )
    assert r1.status_code == 200
    assert r1.json()["plan_version"] == 1

    r2 = client.post(
        f"/admin/care-cases/{case_id}/plan",
        json={
            "doctor_hospital": "Dr. Rao · Kokilaben Hospital",
            "first_36_hours": "Monitor vitals q4h",
            "daily_routine": "Morning dressing + physio",
            "nutrition": "Soft high-protein diet",
            "service_area": "Andheri West",
        },
        headers=admin_hdr,
    )
    assert r2.status_code == 200
    assert r2.json()["plan_version"] == 2
    assert len(r2.json()["plan_versions"]) == 2

    # 3. Past date blocked
    past_res = client.post(
        f"/admin/care-cases/{case_id}/visits/pattern",
        json={
            "mode": "daily",
            "start_date": "2020-01-01",
            "visit_count": 3,
            "visit_time": "10:00 AM",
            "nurse_id": nurse_mum.id,
        },
        headers=admin_hdr,
    )
    assert past_res.status_code == 422

    # 4. City mismatch blocked (Thane nurse for Mumbai case)
    city_res = client.post(
        f"/admin/care-cases/{case_id}/visits/pattern",
        json={
            "mode": "daily",
            "start_date": "2027-01-28",
            "visit_count": 2,
            "visit_time": "10:00 AM",
            "nurse_id": nurse_thn.id,
        },
        headers=admin_hdr,
    )
    assert city_res.status_code == 422

    # 5. Clash detection: 7 days across month-end (2027-01-28..2027-02-03) hits nurse_mum's 2027-01-30 visit
    clash_res = client.post(
        f"/admin/care-cases/{case_id}/visits/pattern",
        json={
            "mode": "daily",
            "start_date": "2027-01-28",
            "visit_count": 7,
            "visit_time": "10:00 AM",
            "nurse_id": nurse_mum.id,
            "service_area": "Andheri West",
        },
        headers=admin_hdr,
    )
    assert clash_res.status_code == 409

    # 6. Pattern creation at 02:00 PM (no clash) across month end: 2027-01-28 -> 2027-02-03
    ok_pat = client.post(
        f"/admin/care-cases/{case_id}/visits/pattern",
        json={
            "mode": "daily",
            "start_date": "2027-01-28",
            "visit_count": 7,
            "visit_time": "02:00 PM",
            "nurse_id": nurse_mum.id,
            "service_area": "Andheri West",
        },
        headers=admin_hdr,
    )
    assert ok_pat.status_code == 200, ok_pat.text
    det = ok_pat.json()
    dates = [v["visit_date"] for v in det["draft_visits"]]
    assert dates == [
        "2027-01-28",
        "2027-01-29",
        "2027-01-30",
        "2027-01-31",
        "2027-02-01",
        "2027-02-02",
        "2027-02-03",
    ]
    assert det["draft_visits"][1]["visit_number"] == 2
    assert det["draft_visits"][1]["visit_total"] == 7
    assert det["draft_visits"][1]["status"] == "DRAFT"

    # Price calculated in paise from ExtraCareRateCard: 7 * 90000 = 630000
    assert det["rate_per_visit_paise"] == 90000
    assert det["calculated_total_paise"] == 630000
    assert det["final_total_paise"] == 630000

    # Verify draft visits are NOT in firm visits table
    db = SessionLocal()
    try:
        assert db.query(Visit).filter(Visit.visit_date == "2027-02-01").count() == 0
    finally:
        db.close()

    # 7. Price override with reason & audit log
    ov_res = client.patch(
        f"/admin/care-cases/{case_id}/price",
        json={"final_total_paise": 600000, "reason": "7-day package discount"},
        headers=admin_hdr,
    )
    assert ov_res.status_code == 200
    assert ov_res.json()["final_total_paise"] == 600000

    # 8. Save as plan_ready
    pr_res = client.post(f"/admin/care-cases/{case_id}/save-plan-ready", headers=admin_hdr)
    assert pr_res.status_code == 200
    assert pr_res.json()["status"] == "plan_ready"

    # 9. Simulate link_sent -> edits blocked until cancel-link
    db = SessionLocal()
    try:
        c_row = db.query(CareCase).filter(CareCase.id == case_id).first()
        c_row.status = "link_sent"
        db.commit()
    finally:
        db.close()

    locked_res = client.post(
        f"/admin/care-cases/{case_id}/plan",
        json={"doctor_hospital": "Changed"},
        headers=admin_hdr,
    )
    assert locked_res.status_code == 409

    unlock_res = client.post(f"/admin/care-cases/{case_id}/cancel-link", headers=admin_hdr)
    assert unlock_res.status_code == 200
    assert unlock_res.json()["status"] == "plan_ready"

    # Now editable again
    after_unlock = client.post(
        f"/admin/care-cases/{case_id}/plan",
        json={"doctor_hospital": "Dr. Rao · Updated"},
        headers=admin_hdr,
    )
    assert after_unlock.status_code == 200
    assert after_unlock.json()["plan_version"] == 3

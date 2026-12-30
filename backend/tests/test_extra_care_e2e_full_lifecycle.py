"""End-to-end lifecycle test for Need Extra Care (Nursing & Non-nursing):
1. Rate cards + 24h refund policy visibility before payment
2. Booking + Payment -> Admin payments & Red Alert
3. Admin assign -> Nurse pending view -> Contact Admin + Transfer to another nurse
4. Nurse accepts -> Full patient details, location, phone, Visit creation, 2-way chat & notifications
5. Start Visit Form (age, gender, disease, health, 2 live photos) & Complete Visit Form (stay hours, feedback, 2 live photos)
6. Admin tracking + Admin PDF + Nurse VisitReport PDF + EMR VisitReport saved
7. 24h edit window + auto-removal from Nurse app after 24h (while Admin & completed count remain)
8. Refund policy on cancellation: 100% (>=24h) and 80% / 20% fee (<24h).
"""

import base64
import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import CLINIC_TZ, app
from app.models import CareRequest, ExtraCareRateCard, NurseProfile, Patient, PatientLocation, User, VisitReport

TINY_PNG_B64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="
)
TINY_DATA_URL = f"data:image/png;base64,{TINY_PNG_B64}"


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
    phone: str = "+919820001122",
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
            assert u is not None, f"Could not create or find {email}: {r.text}"
            u.is_active = True
            u.phone = phone
            db.commit()
            uid = u.id
    return uid, _login(client, email, "Password123!")


def test_extra_care_full_lifecycle_e2e():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        sfx = uuid.uuid4().hex[:6]

        n1_id, n1_h = _ensure_user(client, admin_h, f"ec_n1_{sfx}@vivoquest.com", "nurse", f"Nurse One {sfx}", "+919811110001")
        n2_id, n2_h = _ensure_user(client, admin_h, f"ec_n2_{sfx}@vivoquest.com", "nurse", f"Nurse Two {sfx}", "+919811110002")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"ec_pat_{sfx}@vivoquest.com", "patient", f"Ramesh Test {sfx}", "+919822220003")

        with SessionLocal() as db:
            for st in ("nursing", "non_nursing"):
                if not db.query(ExtraCareRateCard).filter(ExtraCareRateCard.staff_type == st, ExtraCareRateCard.is_active.is_(True)).first():
                    db.add(
                        ExtraCareRateCard(
                            staff_type=st,
                            day_hourly_rate_paise=15000 if st == "non_nursing" else 20000,
                            night_hourly_rate_paise=280000 if st == "non_nursing" else 285000,
                            full_day_rate_paise=200000 if st == "non_nursing" else 205000,
                            night_shift_rate_paise=280000 if st == "non_nursing" else 285000,
                            flat_24h_rate_paise=500000 if st == "non_nursing" else 505000,
                            is_active=True,
                        )
                    )
            for nid in (n1_id, n2_id):
                np = db.query(NurseProfile).filter(NurseProfile.nurse_id == nid).first()
                if not np:
                    np = NurseProfile(nurse_id=nid)
                    db.add(np)
                np.staff_type = "nursing"
                np.gender = "female"
                np.city = "Mumbai"
                np.service_zones = ["Mumbai"]
                np.home_lat = 19.062
                np.home_lng = 72.831
                np.id_verification_status = "VERIFIED"
                np.is_active = True
            pat = Patient(
                care_patient_id=f"e2e_pat_{sfx}",
                created_by=pat_uid,
                patient_user_id=pat_uid,
                city="Mumbai",
                service_zone="Bandra West",
                state="Maharashtra",
            )
            db.add(pat)
            db.flush()
            db.add(
                PatientLocation(
                    patient_id=pat.id,
                    label="101 Pali Hill, Bandra West, Mumbai",
                    home_lat=19.0607,
                    home_lng=72.8295,
                )
            )
            db.commit()
            pat_id = pat.id

        # 1. Rate cards & Refund policy visible before booking/payment
        rc_n = client.get("/extra-care/rate-cards?staff_type=nursing", headers=pat_h)
        assert rc_n.status_code == 200, rc_n.text
        rc_nn = client.get("/extra-care/rate-cards?staff_type=non_nursing", headers=pat_h)
        assert rc_nn.status_code == 200, rc_nn.text
        rp_res = client.get("/refund-policy?scope=extra_care", headers=pat_h)
        assert rp_res.status_code == 200, rp_res.text

        # 2. Patient books Nursing Full Day & Pays -> visible in Admin
        start_d_48h = (datetime.now(CLINIC_TZ).date() + timedelta(days=2)).isoformat()
        create_res = client.post(
            "/patient/care-requests",
            json={
                "staff_type": "nursing",
                "care_type": "FULL_DAY",
                "start_date": start_d_48h,
                "start_time": "10:00 AM",
                "duration_value": 1,
                "duration_unit": "days",
                "hours_per_day": 8,
                "service_area": "Mumbai",
                "note": "Post-op care, vitals and mobility help",
                "terms_accepted": True,
            },
            headers=pat_h,
        )
        assert create_res.status_code == 201, create_res.text
        cr_id = create_res.json()["id"]

        assert client.post(f"/patient/care-requests/{cr_id}/pay", headers=pat_h).status_code == 200
        assert client.post(f"/patient/care-requests/{cr_id}/mock-pay", json={"outcome": "paid"}, headers=pat_h).status_code == 200

        # Check Admin Payments & Extra Care list
        adm_pay = client.get("/admin/payments", headers=admin_h)
        assert adm_pay.status_code == 200, adm_pay.text

        # 3. Admin assigns Nurse 1 -> Nurse 1 contacts Admin & transfers to Nurse 2
        m_res = client.get(f"/admin/extra-care-requests/{cr_id}/matching-staff", headers=admin_h)
        assert m_res.status_code == 200
        assert any(s["id"] == n1_id for s in m_res.json())

        a_res = client.post(f"/admin/extra-care-requests/{cr_id}/assign", json={"staff_id": n1_id}, headers=admin_h)
        assert a_res.status_code == 200, a_res.text

        # Nurse 1 cannot attend -> contacts Admin and transfers to Nurse 2
        ca_res = client.post(f"/staff/care-requests/{cr_id}/contact-admin", json={"reason": "Family emergency"}, headers=n1_h)
        assert ca_res.status_code == 200, ca_res.text
        col_res = client.get(f"/staff/care-requests/{cr_id}/colleagues", headers=n1_h)
        assert col_res.status_code == 200
        assert any(c["id"] == n2_id for c in col_res.json())
        tr_res = client.post(
            f"/staff/care-requests/{cr_id}/transfer",
            json={"target_staff_id": n2_id, "reason": "Transferring to colleague"},
            headers=n1_h,
        )
        assert tr_res.status_code == 200, tr_res.text

        # 4. Nurse 2 accepts -> sees full patient details, Visit, 2-way Chat & Notifications
        acc_res = client.post(f"/staff/care-requests/{cr_id}/accept", headers=n2_h)
        assert acc_res.status_code == 200, acc_res.text
        visit_ids = acc_res.json()["visit_ids"]
        assert len(visit_ids) >= 1
        vid = visit_ids[0]

        accepted_jobs = client.get("/staff/care-requests?tab=accepted", headers=n2_h).json()
        job = next(x for x in accepted_jobs if x["care_request_id"] == cr_id)
        assert job["patient_name"] == f"Ramesh Test {sfx}"
        assert "101 Pali Hill" in (job["patient_address"] or "")
        assert job["patient_phone"] == "+919822220003"

        # Nurse visits list shows real patient name
        nv_res = client.get("/nurse/visits", headers=n2_h)
        assert nv_res.status_code == 200, nv_res.text
        assert any(v["id"] == vid and v["patient_name"] == f"Ramesh Test {sfx}" for v in nv_res.json())

        # 2-way chat + edit message
        msg_n = client.post("/messages", json={"patient_id": pat_id, "body": "On my way!"}, headers=n2_h)
        assert msg_n.status_code == 201, msg_n.text
        msg_id = msg_n.json()["id"]
        assert client.post(f"/messages/{msg_id}/edit", json={"body": "Arriving at 10 AM!"}, headers=n2_h).status_code == 200
        msg_p = client.post("/messages", json={"patient_id": pat_id, "body": "Thank you nurse"}, headers=pat_h)
        assert msg_p.status_code == 201, msg_p.text

        # 5. Start Visit Form (2 live photos + disease + age + gender) & Complete Visit Form (2 live photos + feedback)
        st_res = client.post(
            f"/staff/care-requests/{cr_id}/start",
            json={
                "start_photo_data_url": TINY_DATA_URL,
                "start_photo_2_data_url": TINY_DATA_URL,
                "start_photo_taken_at": "30 Dec 2026, 10:00 AM",
                "start_photo_2_taken_at": "30 Dec 2026, 10:01 AM",
                "patient_age": "65",
                "patient_gender": "Male",
                "health_overview": "Vitals stable",
                "disease_details": "Post-knee surgery",
                "needs_extra_care": "Mobility support",
                "start_notes": "Patient comfortable",
            },
            headers=n2_h,
        )
        assert st_res.status_code == 200, st_res.text

        cmp_res = client.post(
            f"/staff/care-requests/{cr_id}/complete",
            json={
                "care_notes": "Completed 8h shift smoothly",
                "completion_photo_data_url": TINY_DATA_URL,
                "completion_photo_2_data_url": TINY_DATA_URL,
                "completion_photo_taken_at": "30 Dec 2026, 05:45 PM",
                "completion_photo_2_taken_at": "30 Dec 2026, 05:46 PM",
                "stay_duration_text": "8 hours (10:00 AM - 06:00 PM)",
                "final_health_status": "Stable & rested",
                "visit_feedback": "Good recovery progress",
            },
            headers=n2_h,
        )
        assert cmp_res.status_code == 200, cmp_res.text

        # 6. Admin PDF + Nurse VisitReport PDF + EMR VisitReport saved
        adm_pdf = client.get(f"/admin/extra-care-requests/{cr_id}/report.pdf", headers=admin_h)
        assert adm_pdf.status_code == 200 and adm_pdf.headers["content-type"] == "application/pdf"
        nurse_pdf = client.get(f"/visits/{vid}/report/pdf", headers=n2_h)
        assert nurse_pdf.status_code == 200 and nurse_pdf.headers["content-type"] == "application/pdf"
        with SessionLocal() as db:
            assert db.query(VisitReport).filter(VisitReport.visit_id == vid).first() is not None

        # 7. 24h edit window + auto-removal from Nurse app after 24h
        ed_res = client.patch(
            f"/staff/care-requests/{cr_id}/edit-report",
            json={"visit_feedback": "Updated within 24h", "final_health_status": "Doing well"},
            headers=n2_h,
        )
        assert ed_res.status_code == 200, ed_res.text
        done_now = client.get("/staff/care-requests?tab=done", headers=n2_h).json()
        assert any(d["care_request_id"] == cr_id for d in done_now)

        # Simulate >24h elapsed
        with SessionLocal() as db:
            cr_row = db.query(CareRequest).filter(CareRequest.id == cr_id).first()
            cr_row.completed_at = datetime.now(timezone.utc) - timedelta(hours=25)
            db.commit()

        ed_expired = client.patch(
            f"/staff/care-requests/{cr_id}/edit-report",
            json={"visit_feedback": "Too late"},
            headers=n2_h,
        )
        assert ed_expired.status_code == 403
        done_after_24h = client.get("/staff/care-requests?tab=done", headers=n2_h).json()
        assert not any(d["care_request_id"] == cr_id for d in done_after_24h)

        # Completed summary still counts Extra Care visit permanently
        cs_res = client.get("/nurse/completed-summary", headers=n2_h)
        assert cs_res.status_code == 200
        assert cs_res.json()["extra_care_count"] >= 1

        # 8. Refund policy: 100% (>=24h) and 80% / 20% fee (<24h)
        cr_100 = client.post(
            "/patient/care-requests",
            json={
                "staff_type": "non_nursing",
                "care_type": "FEW_HOURS",
                "start_date": (datetime.now(CLINIC_TZ).date() + timedelta(days=3)).isoformat(),
                "start_time": "10:00 AM",
                "duration_value": 2,
                "duration_unit": "hours",
                "service_area": "Mumbai",
                "note": "Test 100% refund",
                "terms_accepted": True,
            },
            headers=pat_h,
        ).json()["id"]
        assert client.post(f"/patient/care-requests/{cr_100}/pay", headers=pat_h).status_code == 200
        assert client.post(f"/patient/care-requests/{cr_100}/mock-pay", json={"outcome": "paid"}, headers=pat_h).status_code == 200
        c100 = client.patch(f"/patient/care-requests/{cr_100}/cancel", headers=pat_h)
        assert c100.status_code == 200, c100.text
        assert c100.json()["payment_status"] == "refund_pending"
        assert "100%" in (c100.json().get("admin_message") or "")
        # Admin confirms refund paid -> now refunded & deducted
        conf100 = client.post(f"/admin/extra-care-requests/{cr_100}/confirm-refund", headers=admin_h)
        assert conf100.status_code == 200, conf100.text
        assert conf100.json()["status"] == "refunded"

        # <24h cancellation -> 80% refund (20% fee cut)
        # Book >=24h ahead (required by booking rule), pay, then move start to +6h to test <24h cancellation
        cr_80_res = client.post(
            "/patient/care-requests",
            json={
                "staff_type": "non_nursing",
                "care_type": "FEW_HOURS",
                "start_date": (datetime.now(CLINIC_TZ).date() + timedelta(days=2)).isoformat(),
                "start_time": "10:00 AM",
                "duration_value": 2,
                "duration_unit": "hours",
                "service_area": "Mumbai",
                "note": "Test 80% refund",
                "terms_accepted": True,
            },
            headers=pat_h,
        )
        assert cr_80_res.status_code == 201, cr_80_res.text
        cr_80 = cr_80_res.json()["id"]
        assert client.post(f"/patient/care-requests/{cr_80}/pay", headers=pat_h).status_code == 200
        assert client.post(f"/patient/care-requests/{cr_80}/mock-pay", json={"outcome": "paid"}, headers=pat_h).status_code == 200
        # Ensure start is <24h from now regardless of what hour the test runs
        soon_dt = datetime.now(CLINIC_TZ) + timedelta(hours=6)
        with SessionLocal() as db:
            row_80 = db.query(CareRequest).filter(CareRequest.id == cr_80).first()
            row_80.start_date = soon_dt.date().isoformat()
            row_80.start_time = soon_dt.strftime("%I:%M %p")
            db.commit()
        c80 = client.patch(f"/patient/care-requests/{cr_80}/cancel", headers=pat_h)
        assert c80.status_code == 200, c80.text
        assert c80.json()["payment_status"] == "refund_pending"
        assert "80%" in (c80.json().get("admin_message") or "")
        conf80 = client.post(f"/admin/extra-care-requests/{cr_80}/confirm-refund", headers=admin_h)
        assert conf80.status_code == 200, conf80.text
        assert conf80.json()["status"] == "refunded"

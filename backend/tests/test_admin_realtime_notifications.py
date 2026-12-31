"""End-to-end test for Admin real-time Bell Notifications & Action Queues:
- Verifies /admin/sidebar-badges?fresh=1 reflects real-time counts across:
  support_queue, extra_care_requests, care_cases, cover_requests, patient_support,
  concerns, and unread_notifications.
- Verifies /notifications receives payment Red Alerts & Care Case uploads, and
  marking read / read-all immediately updates unread_notifications in sidebar-badges.
"""

import io
import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import CLINIC_TZ, app
from app.models import (
    CareCase,
    ConcernReport,
    CoverRequest,
    ExtraCareRateCard,
    NurseProfile,
    Patient,
    PatientLocation,
    SupportRequest,
    SupportThread,
    User,
    Visit,
)


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict[str, str], email: str, role: str, name: str, phone: str) -> tuple[int, dict[str, str]]:
    r = client.post(
        "/admin/users",
        json={"email": email, "password": "Password123!", "full_name": name, "role": role, "phone": phone},
        headers=admin_h,
    )
    if r.status_code in (200, 201):
        uid = r.json()["id"]
    else:
        with SessionLocal() as db:
            u = db.query(User).filter(User.email == email).first()
            assert u is not None
            uid = u.id
    return uid, _login(client, email, "Password123!")


def test_admin_realtime_action_queues_and_notifications():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        sfx = uuid.uuid4().hex[:6]

        pat_uid, pat_h = _ensure_user(client, admin_h, f"notif_pat_{sfx}@vivoquest.com", "patient", f"Pat Notif {sfx}", "+919822211101")
        n1_id, _ = _ensure_user(client, admin_h, f"notif_n1_{sfx}@vivoquest.com", "nurse", f"Nurse One {sfx}", "+919822211102")
        n2_id, _ = _ensure_user(client, admin_h, f"notif_n2_{sfx}@vivoquest.com", "nurse", f"Nurse Two {sfx}", "+919822211103")

        # Mark existing admin notifications read so baseline unread_notifications == 0
        assert client.post("/notifications/read-all", headers=admin_h).status_code == 200

        base = client.get("/admin/sidebar-badges?fresh=1", headers=admin_h)
        assert base.status_code == 200, base.text
        b0 = base.json()
        assert b0["unread_notifications"] == 0

        # 1. Seed SupportRequest, CoverRequest, SupportThread, ConcernReport & Patient
        with SessionLocal() as db:
            if not db.query(ExtraCareRateCard).filter(ExtraCareRateCard.staff_type == "nursing", ExtraCareRateCard.is_active.is_(True)).first():
                db.add(
                    ExtraCareRateCard(
                        staff_type="nursing",
                        day_hourly_rate_paise=20000,
                        night_hourly_rate_paise=285000,
                        full_day_rate_paise=205000,
                        night_shift_rate_paise=285000,
                        flat_24h_rate_paise=505000,
                        is_active=True,
                    )
                )
            for nid in (n1_id, n2_id):
                np = db.query(NurseProfile).filter(NurseProfile.nurse_id == nid).first()
                if not np:
                    np = NurseProfile(nurse_id=nid)
                    db.add(np)
                np.staff_type = "nursing"
                np.city = "Mumbai"
                np.service_zones = ["Mumbai"]
                np.is_active = True
                np.id_verification_status = "VERIFIED"

            pat = Patient(
                care_patient_id=f"notif_pat_{sfx}",
                created_by=pat_uid,
                patient_user_id=pat_uid,
                city="Mumbai",
                service_zone="Bandra West",
                state="Maharashtra",
            )
            db.add(pat)
            db.flush()
            db.add(PatientLocation(patient_id=pat.id, label="101 Pali Hill, Bandra West, Mumbai", home_lat=19.06, home_lng=72.83))

            v = Visit(
                patient_id=pat.id,
                nurse_id=n1_id,
                visit_date=(datetime.now(CLINIC_TZ).date() + timedelta(days=2)).isoformat(),
                visit_time="10:00 AM",
                status="SCHEDULED",
            )
            db.add(v)
            db.flush()

            db.add(SupportRequest(nurse_id=n1_id, visit_ids=[v.id], reason="NO_COVER", note="No cover", status="OPEN"))
            db.add(
                CoverRequest(
                    visit_id=v.id,
                    from_nurse=n1_id,
                    to_nurse=n2_id,
                    status="PENDING",
                    expires_at=datetime.now(timezone.utc) + timedelta(hours=2),
                )
            )
            db.add(SupportThread(patient_id=pat.id, topic="GENERAL", status="OPEN"))
            db.add(
                ConcernReport(
                    reference_number=f"CON-{sfx}",
                    reporter_name=f"Pat Notif {sfx}",
                    contact="9822211101",
                    city="Mumbai",
                    category="Safety",
                    description="Late arrival concern",
                    status="open",
                )
            )
            db.commit()

        # 2. Trigger CareCase upload (increments care_cases + creates Admin notification)
        from PIL import Image
        img = Image.new("RGB", (40, 40), color=(240, 240, 240))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        up = client.post(
            "/public/care-cases",
            data={
                "full_name": f"Notif Upload {sfx}",
                "phone": "9820011223",
                "email": f"notif_cc_{sfx}@vivoquest.com",
                "address": "10 Hill Road",
                "city": "Mumbai",
                "pincode": "400050",
                "for_whom": "self",
                "consent_agreed": "true",
            },
            files=[("files", ("rx.png", buf.getvalue(), "image/png"))],
        )
        assert up.status_code == 201, up.text

        # 3. Trigger Extra Care payment (increments extra_care_requests + Admin Red Alert notification)
        cr = client.post(
            "/patient/care-requests",
            json={
                "staff_type": "nursing",
                "care_type": "FULL_DAY",
                "start_date": (datetime.now(CLINIC_TZ).date() + timedelta(days=2)).isoformat(),
                "start_time": "10:00 AM",
                "duration_value": 1,
                "duration_unit": "days",
                "hours_per_day": 8,
                "service_area": "Mumbai",
                "note": "Check real-time payment alert",
                "terms_accepted": True,
            },
            headers=pat_h,
        )
        assert cr.status_code == 201, cr.text
        cr_id = cr.json()["id"]
        assert client.post(f"/patient/care-requests/{cr_id}/pay", headers=pat_h).status_code == 200
        assert client.post(f"/patient/care-requests/{cr_id}/mock-pay", json={"outcome": "paid"}, headers=pat_h).status_code == 200

        # 4. Verify real-time badges reflect ALL queues + unread notifications immediately
        b1_res = client.get("/admin/sidebar-badges?fresh=1", headers=admin_h)
        assert b1_res.status_code == 200, b1_res.text
        b1 = b1_res.json()
        assert b1["support_queue"] >= b0["support_queue"] + 1
        assert b1["extra_care_requests"] >= b0["extra_care_requests"] + 1
        assert b1["care_cases"] >= b0["care_cases"] + 1
        assert b1["cover_requests"] >= b0["cover_requests"] + 1
        assert b1["patient_support"] >= b0["patient_support"] + 1
        assert b1["concerns"] >= b0["concerns"] + 1
        assert b1["unread_notifications"] >= 1

        # 5. Verify notifications contain the Red Alert and marking read-all clears unread_notifications
        notifs = client.get("/notifications", headers=admin_h).json()
        assert any(f"#{cr_id}" in n["text"] and "RED ALERT" in n["text"] for n in notifs)

        assert client.post("/notifications/read-all", headers=admin_h).status_code == 200
        b2 = client.get("/admin/sidebar-badges?fresh=1", headers=admin_h).json()
        assert b2["unread_notifications"] == 0

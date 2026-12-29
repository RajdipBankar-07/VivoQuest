import hashlib
import hmac
import uuid
from datetime import datetime, timedelta
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.models import NurseProfile, PatientLocation, User
from app.payment_gateway import OrderResult
from app.schedule_util import IST


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str, staff_type: str = "non_nursing"):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": name,
            "password": "User123!",
            "role": role,
            **(
                {"work_phone": "+919800000077", "staff_type": staff_type, "city": "Mumbai"}
                if role == "nurse"
                else {}
            ),
        },
    )
    if res.status_code == 201:
        uid = res.json()["id"]
    else:
        uid = client.get("/auth/me", headers=_login(client, email, "User123!")).json()["id"]
    return uid, _login(client, email, "User123!")


def test_extra_care_4_rate_cards_razorpay_red_alert_and_staff_accept():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        tag = uuid.uuid4().hex[:6]

        # 1. Admin creates/updates 4-type rate cards for nursing & non_nursing
        for st, day_p, night_p, fd_p, h24_p, ns_p in (
            ("nursing", 30000, 40000, 220000, 380000, 200000),
            ("non_nursing", 20000, 25000, 150000, 260000, 140000),
        ):
            r_rc = client.post(
                "/admin/extra-care/rate-cards",
                headers=admin_h,
                json={
                    "staff_type": st,
                    "day_hourly_rate_paise": day_p,
                    "night_hourly_rate_paise": night_p,
                    "full_day_rate_paise": fd_p,
                    "flat_24h_rate_paise": h24_p,
                    "night_shift_rate_paise": ns_p,
                    "minimum_hours": 2,
                    "note": f"Test 4-rate card {tag}",
                },
            )
            assert r_rc.status_code == 201, r_rc.text

        # Setup patient in Mumbai + matching non_nursing staff in Mumbai
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_ec4_{tag}@vivoquest.com", "patient", f"Pat EC4 {tag}")
        staff_uid, staff_h = _ensure_user(
            client, admin_h, f"staff_ec4_{tag}@vivoquest.com", "nurse", f"Staff EC4 {tag}", staff_type="non_nursing"
        )

        fake_pat = {"id": str(uuid.uuid4()), "name": f"Pat EC4 {tag}", "age": 68, "sex": "male"}
        with patch("app.main.care_client.create_patient", return_value=fake_pat):
            rp = client.post(
                "/admin/patients",
                headers=admin_h,
                json={
                    "name": f"Pat EC4 {tag}",
                    "age": 68,
                    "sex": "male",
                    "phone": "+919833334444",
                    "address": "Bandra West, Mumbai",
                    "city": "Mumbai",
                },
            )
            assert rp.status_code == 201, rp.text
            pid = rp.json()["id"]
        assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200

        # Ensure PatientLocation & NurseProfile are set to Mumbai & verified
        db = SessionLocal()
        try:
            pl = db.query(PatientLocation).filter(PatientLocation.patient_id == pid).first()
            if not pl:
                db.add(PatientLocation(patient_id=pid, label="Bandra West, Mumbai", home_lat=19.06, home_lng=72.83))
            else:
                pl.label = "Bandra West, Mumbai"
            np = db.query(NurseProfile).filter(NurseProfile.nurse_id == staff_uid).first()
            if not np:
                np = NurseProfile(nurse_id=staff_uid)
                db.add(np)
            np.staff_type = "non_nursing"
            np.city = "Mumbai"
            np.service_zones = ["Mumbai"]
            np.id_verification_status = "VERIFIED"
            np.is_active = True
            np.home_lat = 19.06
            np.home_lng = 72.83
            db.commit()
        finally:
            db.close()

        # 2. Patient fetches 4-tier rate cards
        r_pub = client.get("/extra-care/rate-cards", headers=pat_h)
        assert r_pub.status_code == 200, r_pub.text
        pub_data = r_pub.json()
        assert pub_data["non_nursing"]["full_day_rate_paise"] == 150000
        assert pub_data["non_nursing"]["flat_24h_rate_paise"] == 260000
        assert pub_data["non_nursing"]["night_shift_rate_paise"] == 140000

        # 3. Quote checks for Hourly, Full Day, 24-Hour, Night Shift
        start_date = (datetime.now(IST).date() + timedelta(days=2)).isoformat()
        for du, ct, expected_paise in (
            ("hours", "FEW_HOURS", 60000),      # 3h * 200 = 600
            ("days", "FULL_DAY", 150000),      # 1 full day = 1500
            ("24h", "BED_CARE", 260000),       # 1 24h = 2600
            ("night", "NIGHT_SHIFT", 140000),  # 1 night = 1400
        ):
            r_q = client.post(
                "/extra-care/quote",
                headers=pat_h,
                json={
                    "staff_type": "non_nursing",
                    "care_type": ct,
                    "start_date": start_date,
                    "start_time": "10:00 AM",
                    "duration_value": 3 if du == "hours" else 1,
                    "duration_unit": du,
                },
            )
            assert r_q.status_code == 200, r_q.text
            assert r_q.json()["total_paise"] == expected_paise

        # 4. Patient books Night Shift (₹1400) with terms accepted -> awaiting_payment
        r_cr = client.post(
            "/patient/care-requests",
            headers=pat_h,
            json={
                "care_type": "NIGHT_SHIFT",
                "staff_type": "non_nursing",
                "gender_preference": "any",
                "start_date": start_date,
                "start_time": "10:00 PM",
                "duration_value": 1,
                "duration_unit": "night",
                "note": "Need overnight non-nursing attendant for mobility & water assistance.",
                "terms_accepted": True,
                "request_only": False,
            },
        )
        assert r_cr.status_code == 201, r_cr.text
        cr_id = r_cr.json()["id"]
        assert r_cr.json()["status"] == "awaiting_payment"

        # 5. Initiate Razorpay payment + verify payment signature
        order_id = f"order_ec4_{tag}"
        pay_id = f"pay_ec4_{tag}"
        with patch("app.main.get_payment_gateway") as m_gw:
            m_gw.return_value.provider_name = "razorpay"
            m_gw.return_value.create_order.return_value = OrderResult(
                order_id=order_id, amount_paise=140000, currency="INR", status="created"
            )
            r_init = client.post(f"/patient/care-requests/{cr_id}/pay", headers=pat_h)
        assert r_init.status_code == 200, r_init.text
        order_id = r_init.json()["gateway_order_id"]

        secret = (settings.razorpay_key_secret or "test_secret_for_unit").strip()
        sig = hmac.new(secret.encode("utf-8"), f"{order_id}|{pay_id}".encode("utf-8"), hashlib.sha256).hexdigest()
        with patch.object(settings, "razorpay_key_secret", secret), patch("app.main.send_admin_extra_care_payment_alert", create=True):
            r_ver = client.post(
                f"/patient/care-requests/{cr_id}/payment/verify",
                headers=pat_h,
                json={
                    "razorpay_order_id": order_id,
                    "razorpay_payment_id": pay_id,
                    "razorpay_signature": sig,
                },
            )
        assert r_ver.status_code == 200, r_ver.text
        assert r_ver.json()["status"] == "paid"

        # 6. Admin receives [RED ALERT] notification
        notifs = client.get("/notifications", headers=admin_h).json()
        assert any("[RED ALERT]" in n["text"] and f"#{cr_id}" in n["text"] for n in notifs)

        # 7. Matching staff in Mumbai sees job in pending (area visible), accepts, and then sees full patient details!
        pend = client.get("/staff/care-requests?tab=pending", headers=staff_h).json()
        job = next((j for j in pend if j["care_request_id"] == cr_id), None)
        assert job is not None, f"Staff did not receive offer in pending: {pend}"
        assert "Bandra West" in job["area"] or "Mumbai" in job["area"]

        r_acc = client.post(f"/staff/care-requests/{cr_id}/accept", headers=staff_h)
        assert r_acc.status_code == 200, r_acc.text

        acc_list = client.get("/staff/care-requests?tab=accepted", headers=staff_h).json()
        acc_job = next((j for j in acc_list if j["care_request_id"] == cr_id), None)
        assert acc_job is not None
        assert acc_job["patient_name"]
        assert acc_job["patient_address"]
        assert acc_job["start_date"] == start_date

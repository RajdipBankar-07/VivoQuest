"""Phase D tests: push notifications + failure isolation, GPS on arrive/finish, and non_nursing 403 RBAC."""

from datetime import datetime, timedelta
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.models import CareRequest, DeviceToken, Patient, PatientLocation, User, Visit, VisitEvent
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
    if r.status_code == 201:
        uid = r.json()["id"]
    else:
        uid = client.get("/auth/me", headers=h).json()["id"]
    return uid, h


def test_push_token_register_remove_and_broadcast_failure_isolation():
    tag = uuid.uuid4().hex[:6]
    fake_pat = {
        "id": str(uuid.uuid4()),
        "name": f"Push Pat {tag}",
        "gender": "female",
        "year_of_birth": 1962,
        "phone_number": "+919811118888",
        "address": "Bandra West, Mumbai",
    }
    d1 = (datetime.now(IST).date() + timedelta(days=2)).isoformat()

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        s1_id, s1_h = _ensure_user(client, admin_h, f"nn1_{tag}@vivoquest.com", "nurse", f"Staff One {tag}")
        s2_id, s2_h = _ensure_user(client, admin_h, f"nn2_{tag}@vivoquest.com", "nurse", f"Staff Two {tag}")

        for sid in (s1_id, s2_id):
            client.put(
                f"/admin/nurses/{sid}/profile",
                headers=admin_h,
                json={
                    "staff_type": "non_nursing",
                    "city": "Mumbai",
                    "service_zones": ["Bandra"],
                    "languages": ["English"],
                    "is_active": True,
                    "work_phone": "+919800000055",
                },
            )
            with SessionLocal() as db:
                from app.models import NurseProfile
                p = db.query(NurseProfile).filter(NurseProfile.nurse_id == sid).first()
                p.id_verification_status = "VERIFIED"
                db.commit()

        # Register push tokens for both staff
        r1 = client.post(
            "/staff/push-token",
            headers=s1_h,
            json={"token": f"ExponentPushToken[s1_{tag}]", "platform": "android"},
        )
        assert r1.status_code == 200, r1.text
        r2 = client.post(
            "/staff/push-token",
            headers=s2_h,
            json={"token": f"ExponentPushToken[s2_{tag}]", "platform": "ios"},
        )
        assert r2.status_code == 200, r2.text

        # Configure rate card for non_nursing
        rc = client.post(
            "/admin/extra-care/rate-cards",
            headers=admin_h,
            json={
                "staff_type": "non_nursing",
                "day_hourly_rate_paise": 30000,
                "night_hourly_rate_paise": 40000,
                "night_start_hour": 20,
                "night_end_hour": 6,
                "minimum_hours": 2,
                "is_active": True,
            },
        )
        assert rc.status_code == 201, rc.text

        # Create patient + location + paid CareRequest
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_push_{tag}@vivoquest.com", "patient", fake_pat["name"])
        with patch("app.main.care_client.create_patient", return_value=fake_pat):
            pr = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": fake_pat["name"], "age": 64, "sex": "female", "phone": fake_pat["phone_number"], "address": fake_pat["address"]},
            )
            assert pr.status_code == 201
            pat_id = pr.json()["id"]
        client.post(f"/admin/patients/{pat_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        with SessionLocal() as db:
            db.add(PatientLocation(patient_id=pat_id, label="Bandra West, Mumbai", home_lat=19.0600, home_lng=72.8300))
            db.commit()

        cr_res = client.post(
            "/patient/care-requests",
            headers=pat_h,
            json={
                "staff_type": "non_nursing",
                "care_type": "FEW_HOURS",
                "start_date": d1,
                "start_time": "10:00 AM",
                "duration_value": 2,
                "duration_unit": "hours",
                "note": "Need help with mobility and meals",
                "terms_accepted": True,
            },
        )
        assert cr_res.status_code == 201, cr_res.text
        cr_id = cr_res.json()["id"]

        # Enable expo push and simulate Expo HTTP failure -> broadcast MUST still succeed!
        pushed_tokens: list[str] = []

        def _failing_post(url, json=None, headers=None, timeout=None):
            for msg in (json or []):
                pushed_tokens.append(msg["to"])
            raise RuntimeError("Expo push gateway down")

        with patch.object(settings, "push_provider", "expo"), patch("app.push_service.httpx.post", side_effect=_failing_post):
            client.post(f"/patient/care-requests/{cr_id}/pay", headers=pat_h)
            pay_res = client.post(f"/patient/care-requests/{cr_id}/mock-pay", headers=pat_h, json={"outcome": "paid"})
            assert pay_res.status_code == 200, pay_res.text

        assert f"ExponentPushToken[s1_{tag}]" in pushed_tokens
        assert f"ExponentPushToken[s2_{tag}]" in pushed_tokens

        # Remove push token on logout
        del_res = client.delete("/staff/push-token", headers=s1_h)
        assert del_res.status_code == 200
        with SessionLocal() as db:
            assert db.query(DeviceToken).filter(DeviceToken.user_id == s1_id).count() == 0


def test_gps_arrive_finish_distance_flag_unavailable_and_patient_privacy():
    tag = uuid.uuid4().hex[:6]
    fake_pat = {
        "id": str(uuid.uuid4()),
        "name": f"GPS Pat {tag}",
        "gender": "male",
        "year_of_birth": 1958,
        "phone_number": "+919811117777",
        "address": "Dadar, Mumbai",
    }
    today_iso = datetime.now(IST).date().isoformat()

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        staff_id, staff_h = _ensure_user(client, admin_h, f"gps_staff_{tag}@vivoquest.com", "nurse", f"Staff GPS {tag}")
        staff2_id, staff2_h = _ensure_user(client, admin_h, f"gps_staff2_{tag}@vivoquest.com", "nurse", f"Staff GPS2 {tag}")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"gps_pat_{tag}@vivoquest.com", "patient", fake_pat["name"])

        with patch("app.main.care_client.create_patient", return_value=fake_pat):
            pr = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": fake_pat["name"], "age": 68, "sex": "male", "phone": fake_pat["phone_number"], "address": fake_pat["address"]},
            )
            pat_id = pr.json()["id"]
        client.post(f"/admin/patients/{pat_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        # Create 2 visits today within arrive window + patient location
        now_time = datetime.now(IST).strftime("%I:%M %p")
        with SessionLocal() as db:
            db.add(PatientLocation(patient_id=pat_id, label="Dadar, Mumbai", home_lat=19.0176, home_lng=72.8562))
            v1 = Visit(
                patient_id=pat_id,
                nurse_id=staff_id,
                main_nurse_id=staff_id,
                visit_date=today_iso,
                visit_time=now_time,
                duration_minutes=60,
                status="CONFIRMED",
                nurse_accepted=True,
                patient_accepted=True,
                staff_type="non_nursing",
            )
            v2 = Visit(
                patient_id=pat_id,
                nurse_id=staff2_id,
                main_nurse_id=staff2_id,
                visit_date=today_iso,
                visit_time=now_time,
                duration_minutes=60,
                status="CONFIRMED",
                nurse_accepted=True,
                patient_accepted=True,
                staff_type="non_nursing",
            )
            db.add_all([v1, v2])
            db.commit()
            db.refresh(v1)
            db.refresh(v2)
            v1_id, v2_id = v1.id, v2.id

        # 1. Far-away arrive (~1.5km away) -> succeeds AND flags
        a1 = client.post(
            f"/nurse/visits/{v1_id}/arrive",
            headers=staff_h,
            json={"lat": 19.0310, "lng": 72.8562, "accuracy_m": 12.5, "location_status": "ok"},
        )
        assert a1.status_code == 200, a1.text
        assert a1.json()["arrive_location_status"] == "ok"
        assert a1.json()["arrive_distance_m"] > 300
        assert a1.json()["arrive_distance_flagged"] is True

        f1 = client.post(
            f"/nurse/visits/{v1_id}/finish",
            headers=staff_h,
            json={"lat": 19.0177, "lng": 72.8563, "accuracy_m": 8.0, "location_status": "ok"},
        )
        assert f1.status_code == 200, f1.text
        assert f1.json()["finish_location_status"] == "ok"

        # 2. Permission denied / unavailable -> still allows Arrive & Finish and flags
        a2 = client.post(
            f"/nurse/visits/{v2_id}/arrive",
            headers=staff2_h,
            json={"location_status": "unavailable"},
        )
        assert a2.status_code == 200, a2.text
        assert a2.json()["arrive_location_status"] == "unavailable"
        assert a2.json()["arrive_distance_flagged"] is True

        # Admin sees GPS coordinates & flags; Patient NEVER sees staff GPS coordinates
        admin_visits = client.get(f"/visits?patient_id={pat_id}", headers=admin_h).json()
        av1 = next(x for x in admin_visits if x["id"] == v1_id)
        assert av1["arrive_lat"] == 19.0310
        assert av1["finish_lat"] == 19.0177
        assert av1["arrive_distance_flagged"] is True

        pat_visits = client.get("/visits", headers=pat_h).json()
        pv1 = next(x for x in pat_visits if x["id"] == v1_id)
        for hidden_key in ("arrive_lat", "arrive_lng", "arrive_accuracy_m", "arrive_distance_m", "finish_lat", "finish_lng"):
            assert hidden_key not in pv1


def test_non_nursing_403_on_all_clinical_endpoints():
    tag = uuid.uuid4().hex[:6]
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        nn_id, nn_h = _ensure_user(client, admin_h, f"nn_rbac_{tag}@vivoquest.com", "nurse", f"NonNursing {tag}")
        client.put(
            f"/admin/nurses/{nn_id}/profile",
            headers=admin_h,
            json={"staff_type": "non_nursing", "work_phone": "+919800000099"},
        )

        clinical_calls = [
            ("GET", "/patients/1/files", {}),
            ("GET", "/patients/1/files/1/download", {}),
            ("GET", "/patients/1/plans", {}),
            ("POST", "/visits/1/report-json", {"json": {"bp_systolic": 120, "bp_diastolic": 80, "pulse": 72, "weight": 65, "blood_sugar": 100, "spo2": 98, "temperature": 98.6}}),
            ("PUT", "/nurse/visits/1/report", {"json": {"edit_reason": "correction"}}),
            ("POST", "/visits/1/report", {"data": {"bp_systolic": "120", "bp_diastolic": "80", "pulse": "72", "weight": "65", "blood_sugar": "100", "spo2": "98", "temperature": "98.6"}}),
            ("GET", "/visits/1/report", {}),
            ("GET", "/visits/1/report/photos/abc", {}),
            ("GET", "/visits/1/report/pdf", {}),
            ("GET", "/patients/1/visit-form", {}),
            ("GET", "/nurse/reports", {}),
            ("GET", "/nurse/patients", {}),
            ("GET", "/nurse/patients/1/overview", {}),
            ("GET", "/nurse/patients/1/checkins", {}),
            ("POST", "/nurse/visits/1/extra-tests", {"json": {"test_name": "CBC"}}),
            ("POST", "/nurse/patients/1/extra-tests", {"json": {"test_name": "CBC"}}),
            ("PUT", "/nurse/visits/1/extra-tests/1", {"json": {"test_name": "CBC"}}),
            ("POST", "/nurse/visits/1/extra-items", {"json": {"patient_ack": True, "name": "Gloves"}}),
            ("PUT", "/nurse/visits/1/extra-items/1", {"json": {"patient_ack": True, "name": "Gloves"}}),
            ("GET", "/nurse/visits/1/extra-items", {}),
            ("POST", "/nurse/visits/1/wound-photos", {"json": {"care_file_id": "x", "wound_site": "arm"}}),
            ("GET", "/nurse/patients/1/wound-photos", {}),
        ]
        for method, path, kwargs in clinical_calls:
            resp = client.request(method, path, headers=nn_h, **kwargs)
            assert resp.status_code == 403, f"Expected 403 for {method} {path}, got {resp.status_code}: {resp.text}"

from datetime import datetime, timedelta, timezone
import time
import uuid

from fastapi.testclient import TestClient

from app.alerts_service import CLINIC_TZ
from app.auth import create_access_token, hash_password
from app.database import SessionLocal
from app.main import app
from app.models import (
    CareRequest,
    ExtraCarePayment,
    NurseProfile,
    Patient,
    Role,
    User,
    Visit,
)


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict[str, str], email: str, role: str) -> dict[str, str]:
    payload = {"email": email, "full_name": f"{role.title()} AnalyticsTest", "password": "User123!", "role": role}
    if role == "nurse":
        payload["work_phone"] = "9876543211"
    res = client.post("/admin/users", headers=admin_h, json=payload)
    assert res.status_code in (200, 201, 400, 409), res.text
    if role == "family":
        with SessionLocal() as db:
            u = db.query(User).filter(User.email == email).first()
            assert u is not None
            return {"Authorization": f"Bearer {create_access_token(u.id, 'family', u.token_version)}"}
    return _login_headers(client, email, "User123!")


def test_admin_analytics_overview_is_admin_only_and_returns_aggregates():
    with TestClient(app) as client:
        for ep in ("/admin/analytics/overview", "/admin/activity-log", "/admin/activity-log/export-csv", "/admin/team-workload"):
            assert client.get(ep).status_code == 401

        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doc_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_h = _ensure_user(client, admin_h, "nurse_analytics@vivoquest.com", "nurse")
        pat_h = _ensure_user(client, admin_h, "pat_analytics@vivoquest.com", "patient")
        fam_h = _ensure_user(client, admin_h, "fam_analytics@vivoquest.com", "family")

        for h in (doc_h, nurse_h, pat_h, fam_h):
            for ep in ("/admin/analytics/overview", "/admin/activity-log", "/admin/activity-log/export-csv", "/admin/team-workload"):
                assert client.get(ep, headers=h).status_code == 403

        res = client.get("/admin/analytics/overview", headers=admin_h)
        assert res.status_code == 200
        data = res.json()
        assert data["timezone"] == "Asia/Kolkata"
        assert len(data["daily_series"]) == 14
        assert "needs_action" in data
        assert "kpis" in data
        assert "team_workload" in data
        assert "system_status" in data


def test_admin_analytics_payment_paise_to_inr_conversion():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        before = client.get("/admin/analytics/overview", headers=admin_h).json()
        before_rev = before["kpis"]["revenue_this_month_inr"]
        before_today_rev = before["daily_series"][-1]["revenue_inr"]

        with SessionLocal() as db:
            admin_u = db.query(User).filter(User.email == "admin@vivoquest.com").first()
            assert admin_u is not None
            pat = db.query(Patient).first()
            if pat is None:
                pat = Patient(care_patient_id=f"test-pay-{uuid.uuid4().hex[:8]}", created_by=admin_u.id)
                db.add(pat)
                db.flush()
            cr = CareRequest(
                patient_id=pat.id,
                care_type="hourly",
                staff_type="nurse",
                start_date=datetime.now(CLINIC_TZ).date().isoformat(),
                start_time="10:00",
                duration_text="2 hours",
                status="paid",
                price_total=1250,
                price_total_paise=125000,
            )
            db.add(cr)
            db.flush()
            pay = ExtraCarePayment(
                care_request_id=cr.id,
                patient_id=pat.id,
                initiated_by=admin_u.id,
                amount_paise=125000,
                status="paid",
                expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
                created_at=datetime.now(timezone.utc),
            )
            db.add(pay)
            db.commit()

        after = client.get("/admin/analytics/overview", headers=admin_h).json()
        assert after["kpis"]["revenue_this_month_inr"] == before_rev + 1250
        assert after["daily_series"][-1]["revenue_inr"] == before_today_rev + 1250


def test_activity_log_filters_hide_signins_and_team_workload_190_staff_benchmark():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")

        # Activity log hides sign-ins when requested
        all_logs = client.get("/admin/activity-log?limit=50", headers=admin_h)
        assert all_logs.status_code == 200
        no_signin = client.get("/admin/activity-log?hide_sign_ins=true&limit=50", headers=admin_h)
        assert no_signin.status_code == 200
        assert all(it["action"] != "login_success" for it in no_signin.json()["items"])

        # Seed 150 nursing + 40 non-nursing staff + visits for today IST
        today_s = datetime.now(CLINIC_TZ).date().isoformat()
        with SessionLocal() as db:
            nurse_role = db.query(Role).filter(Role.name == "nurse").first()
            admin_u = db.query(User).filter(User.email == "admin@vivoquest.com").first()
            pat = db.query(Patient).first()
            if pat is None:
                pat = Patient(care_patient_id=f"bench_pat_{uuid.uuid4().hex[:6]}", created_by=admin_u.id, city="Mumbai")
                db.add(pat)
                db.flush()
            assert nurse_role is not None and admin_u is not None and pat is not None

            pw_hash = hash_password("StaffPass123!")
            new_users: list[tuple[User, str]] = []
            for idx in range(150):
                u = User(
                    email=f"bench_n_{idx}_{uuid.uuid4().hex[:6]}@vivoquest.com",
                    full_name=f"Nurse Bench {idx:03d}",
                    password_hash=pw_hash,
                    role_id=nurse_role.id,
                    is_active=True,
                )
                db.add(u)
                new_users.append((u, "nursing"))
            for idx in range(40):
                u = User(
                    email=f"bench_nn_{idx}_{uuid.uuid4().hex[:6]}@vivoquest.com",
                    full_name=f"Attendant Bench {idx:03d}",
                    password_hash=pw_hash,
                    role_id=nurse_role.id,
                    is_active=True,
                )
                db.add(u)
                new_users.append((u, "non_nursing"))
            db.flush()

            for idx, (u, st) in enumerate(new_users):
                db.add(NurseProfile(nurse_id=u.id, staff_type=st, city="Mumbai", service_zones=["Andheri"], max_visits_per_day=6, is_active=True))
                if idx < 25:
                    db.add(Visit(patient_id=pat.id, nurse_id=u.id, visit_date=today_s, visit_time="10:00", status="CONFIRMED"))
            db.commit()

        t0 = time.perf_counter()
        w1 = client.get("/admin/team-workload?staff_type=nursing&limit=25", headers=admin_h)
        cold_ms = (time.perf_counter() - t0) * 1000
        assert w1.status_code == 200
        assert w1.json()["summary"]["nursing_count"] >= 150
        assert w1.json()["summary"]["non_nursing_count"] >= 40
        assert len(w1.json()["items"]) == 25

        t1 = time.perf_counter()
        w2 = client.get("/admin/team-workload?staff_type=nursing&limit=25", headers=admin_h)
        cached_ms = (time.perf_counter() - t1) * 1000
        assert w2.status_code == 200
        print(f"BENCHMARK_190_STAFF: cold={cold_ms:.1f}ms cached={cached_ms:.1f}ms")

        # Verify overview ranges + new aggregate fields
        for rng in ("today", "7d", "30d"):
            ov = client.get(f"/admin/analytics/overview?range={rng}", headers=admin_h)
            assert ov.status_code == 200
            body = ov.json()
            assert "visits_by_city" in body and "extra_care_pipeline" in body
            assert "visit_completion" in body and "support_by_sender" in body
            assert "revenue_split" in body and "sparklines" in body

        # Verify activity log summary tiles & export-csv audit logging
        assert "summary" in all_logs.json()
        assert "actions_today" in all_logs.json()["summary"]
        exp = client.get("/admin/activity-log/export-csv", headers=admin_h)
        assert exp.status_code == 200
        after_exp = client.get("/admin/activity-log?action_type=export&limit=10", headers=admin_h)
        assert after_exp.status_code == 200
        assert any(it["action"] == "activity_log_exported" for it in after_exp.json()["items"])

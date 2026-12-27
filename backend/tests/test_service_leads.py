"""Tests for public service leads, care_coordinator RBAC, IST due-time SLA, and call logs."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import uuid

from fastapi.testclient import TestClient

from app.alerts_service import CLINIC_TZ
from app.auth import create_access_token, hash_password
from app.database import SessionLocal
from app.main import app
from app.models import AuditLog, Notification, Role, ServiceLead, User
from app.service_leads_router import compute_service_lead_due_at


def _create_user_with_role(role_name: str, email_prefix: str) -> tuple[int, str, str]:
    with SessionLocal() as db:
        role = db.query(Role).filter(Role.name == role_name).first()
        if not role:
            role = Role(name=role_name, description=f"{role_name} role")
            db.add(role)
            db.commit()
            db.refresh(role)
        email = f"{email_prefix}_{uuid.uuid4().hex[:8]}@vivoquest.com"
        pwd = "Password123!"
        user = User(
            email=email,
            full_name=f"Test {role_name}",
            password_hash=hash_password(pwd),
            role_id=role.id,
            is_active=True,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        return user.id, email, pwd


def _web_login_token(client: TestClient, email: str, password: str) -> str:
    res = client.post("/auth/web-login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def _app_login_token(client: TestClient, email: str, password: str) -> str:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_due_time_calculation_ist():
    # 1. Inside working hours (11:00 AM IST -> 1:00 PM IST same day)
    t_inside = datetime(2026, 12, 24, 11, 0, tzinfo=CLINIC_TZ).astimezone(timezone.utc)
    due_in, outside_in = compute_service_lead_due_at(t_inside, callback_hours=2, work_start_hour=8, work_end_hour=20)
    assert outside_in is False
    assert due_in.astimezone(CLINIC_TZ) == datetime(2026, 12, 24, 13, 0, tzinfo=CLINIC_TZ)

    # 2. Outside working hours - late night (9:30 PM IST -> 10:00 AM IST next day)
    t_night = datetime(2026, 12, 24, 21, 30, tzinfo=CLINIC_TZ).astimezone(timezone.utc)
    due_night, outside_night = compute_service_lead_due_at(t_night, callback_hours=2, work_start_hour=8, work_end_hour=20)
    assert outside_night is True
    assert due_night.astimezone(CLINIC_TZ) == datetime(2026, 12, 25, 10, 0, tzinfo=CLINIC_TZ)

    # 3. Outside working hours - early morning (6:15 AM IST -> 10:00 AM IST same day)
    t_early = datetime(2026, 12, 24, 6, 15, tzinfo=CLINIC_TZ).astimezone(timezone.utc)
    due_early, outside_early = compute_service_lead_due_at(t_early, callback_hours=2, work_start_hour=8, work_end_hour=20)
    assert outside_early is True
    assert due_early.astimezone(CLINIC_TZ) == datetime(2026, 12, 24, 10, 0, tzinfo=CLINIC_TZ)


def test_public_service_lead_validation_and_rate_limit():
    today_ist = datetime.now(CLINIC_TZ).date().isoformat()
    with TestClient(app) as client:
        # Missing consent -> 422
        r_no_consent = client.post(
            "/public/service-leads",
            json={
                "service_slug": "elder-care",
                "name": "Rajesh K",
                "phone": "9876543210",
                "city": "Mumbai",
                "preferred_date": today_ist,
                "time_window": "Morning",
                "contact_mode": "Phone call",
                "consent_agreed": False,
            },
        )
        assert r_no_consent.status_code == 422

        # Extra health field rejected -> 422 (no health fields stored)
        r_health = client.post(
            "/public/service-leads",
            json={
                "service_slug": "elder-care",
                "name": "Rajesh K",
                "phone": "9876543210",
                "city": "Mumbai",
                "preferred_date": today_ist,
                "time_window": "Morning",
                "contact_mode": "Phone call",
                "consent_agreed": True,
                "diagnosis": "diabetes",
            },
        )
        assert r_health.status_code == 422

        # Unsupported city -> 422
        r_city = client.post(
            "/public/service-leads",
            json={
                "service_slug": "elder-care",
                "name": "Rajesh K",
                "phone": "9876543210",
                "city": "Delhi",
                "preferred_date": today_ist,
                "time_window": "Morning",
                "contact_mode": "Phone call",
                "consent_agreed": True,
            },
        )
        assert r_city.status_code == 422

        # Valid submission
        unique_phone = "9876500111"
        r_ok = client.post(
            "/public/service-leads",
            headers={"X-Forwarded-For": "203.0.113.10"},
            json={
                "service_slug": "nursing-care",
                "sub_option": "Nursing",
                "name": "Rajdip B",
                "phone": unique_phone,
                "city": "Thane",
                "preferred_date": today_ist,
                "time_window": "Evening",
                "contact_mode": "WhatsApp",
                "consent_agreed": True,
            },
        )
        assert r_ok.status_code == 201, r_ok.text
        data = r_ok.json()
        assert data["request_number"].startswith("VQ-SL-")

        # Identical duplicate active request -> 409 Conflict
        r_dup = client.post(
            "/public/service-leads",
            headers={"X-Forwarded-For": "203.0.113.11"},
            json={
                "service_slug": "nursing-care",
                "sub_option": "Nursing",
                "name": "Rajdip B",
                "phone": unique_phone,
                "city": "Thane",
                "preferred_date": today_ist,
                "time_window": "Evening",
                "contact_mode": "WhatsApp",
                "consent_agreed": True,
            },
        )
        assert r_dup.status_code == 409

        # Rate limit after 5 requests from same IP
        for idx in range(5):
            client.post(
                "/public/service-leads",
                headers={"X-Forwarded-For": "203.0.113.99"},
                json={
                    "service_slug": "physiotherapy",
                    "name": f"User {idx}",
                    "phone": f"987650020{idx}",
                    "city": "Navi Mumbai",
                    "preferred_date": today_ist,
                    "time_window": "Afternoon",
                    "contact_mode": "Phone call",
                    "consent_agreed": True,
                },
            )
        r_rl = client.post(
            "/public/service-leads",
            headers={"X-Forwarded-For": "203.0.113.99"},
            json={
                "service_slug": "physiotherapy",
                "name": "User 6",
                "phone": "9876500209",
                "city": "Navi Mumbai",
                "preferred_date": today_ist,
                "time_window": "Afternoon",
                "contact_mode": "Phone call",
                "consent_agreed": True,
            },
        )
        assert r_rl.status_code == 429


def test_care_coordinator_rbac_and_call_log_workflow():
    with TestClient(app) as client:
        _, admin_email, admin_p = _create_user_with_role("admin", "sl_admin")
        coord_id, coord_email, coord_p = _create_user_with_role("care_coordinator", "sl_coord")
        _, doc_email, doc_p = _create_user_with_role("doctor", "sl_doc")
        _, nurse_email, nurse_p = _create_user_with_role("nurse", "sl_nurse")
        _, pat_email, pat_p = _create_user_with_role("patient", "sl_pat")
        _, fam_id_email, _ = _create_user_with_role("family", "sl_fam")
        fam_email = fam_id_email
        fam_p = "Password123!"
        with SessionLocal() as db:
            fam_u = db.query(User).filter(User.email == fam_email).first()
            fam_id = fam_u.id
            fam_tv = fam_u.token_version

        # Web login: admin, doctor, care_coordinator allowed; nurse, patient, family rejected
        admin_tok = _web_login_token(client, admin_email, admin_p)
        coord_tok = _web_login_token(client, coord_email, coord_p)
        doc_tok = _web_login_token(client, doc_email, doc_p)

        for em, pwd in [(nurse_email, nurse_p), (pat_email, pat_p), (fam_email, fam_p)]:
            r_blk = client.post("/auth/web-login", json={"email": em, "password": pwd})
            assert r_blk.status_code == 403

        nurse_tok = _app_login_token(client, nurse_email, nurse_p)
        patient_tok = _app_login_token(client, pat_email, pat_p)
        fam_tok = create_access_token(fam_id, "family", fam_tv)

        # Create an overdue lead
        with SessionLocal() as db:
            lead = ServiceLead(
                request_number=f"VQ-SL-20261224-{uuid.uuid4().hex[:4].upper()}",
                service_slug="diabetes-care",
                service_name="Diabetes care",
                name="=EvilFormula",
                phone="9876512345",
                city="Mumbai",
                preferred_date=datetime.now(CLINIC_TZ).date().isoformat(),
                time_window="Morning",
                contact_mode="Phone call",
                consent_agreed=True,
                due_at=datetime.now(timezone.utc) - timedelta(minutes=15),
                status="new",
            )
            db.add(lead)
            db.commit()
            db.refresh(lead)
            lead_id = lead.id
            lead_req_num = lead.request_number

        # Non-admin/non-coordinator roles & logged out rejected on /admin/service-leads
        assert client.get("/admin/service-leads").status_code == 401
        for tok in (doc_tok, nurse_tok, patient_tok, fam_tok):
            r = client.get("/admin/service-leads", headers={"Authorization": f"Bearer {tok}"})
            assert r.status_code == 403

        # care_coordinator is REJECTED on other admin routes
        for path in ("/admin/analytics/overview", "/admin/early-access", "/admin/patients"):
            r_other = client.get(path, headers={"Authorization": f"Bearer {coord_tok}"})
            assert r_other.status_code == 403

        # care_coordinator CAN access /admin/service-leads and see overdue count
        r_list = client.get("/admin/service-leads", headers={"Authorization": f"Bearer {coord_tok}"})
        assert r_list.status_code == 200
        assert r_list.json()["summary"]["overdue"] >= 1

        # Admin Overview reflects overdue_service_leads
        r_ov = client.get("/admin/analytics/overview?range=7d", headers={"Authorization": f"Bearer {admin_tok}"})
        assert r_ov.status_code == 200
        assert r_ov.json()["needs_action"]["overdue_service_leads"] >= 1
        assert r_ov.json()["service_leads_sla"]["overdue_count"] >= 1

        # Tap phone logs audit WITHOUT storing the phone number in audit details
        r_tap = client.post(
            f"/admin/service-leads/{lead_id}/tap-phone?channel=call",
            headers={"Authorization": f"Bearer {coord_tok}"},
        )
        assert r_tap.status_code == 200
        with SessionLocal() as db:
            audit_row = (
                db.query(AuditLog)
                .filter(AuditLog.action == "service_lead_phone_viewed", AuditLog.resource == f"service_lead:{lead_req_num}")
                .first()
            )
            assert audit_row is not None
            assert "9876512345" not in (audit_row.details or "")

        # Log call with call_back_later -> creates reminder notification and clears overdue SLA
        cb_time = (datetime.now(timezone.utc) + timedelta(hours=3)).isoformat()
        r_call = client.post(
            f"/admin/service-leads/{lead_id}/call-log",
            headers={"Authorization": f"Bearer {coord_tok}"},
            json={"outcome": "call_back_later", "note": "Requested callback at 5pm", "callback_at": cb_time},
        )
        assert r_call.status_code == 200
        assert r_call.json()["lead_status"] == "called"

        with SessionLocal() as db:
            reminder_notif = (
                db.query(Notification)
                .filter(Notification.user_id == coord_id, Notification.text.ilike(f"%{lead_req_num}%"))
                .first()
            )
            assert reminder_notif is not None

        # CSV export is formula-safe
        r_csv = client.get("/admin/service-leads/export-csv", headers={"Authorization": f"Bearer {coord_tok}"})
        assert r_csv.status_code == 200
        assert "'=EvilFormula" in r_csv.text

        # Connect to provider
        r_conn = client.patch(
            f"/admin/service-leads/{lead_id}",
            headers={"Authorization": f"Bearer {coord_tok}"},
            json={"provider_team": "Diabetes Care Team A", "provider_slot": "Tomorrow 10 AM"},
        )
        assert r_conn.status_code == 200
        assert r_conn.json()["status"] == "connected_to_provider"

        # Delete on request
        r_del = client.delete(f"/admin/service-leads/{lead_id}", headers={"Authorization": f"Bearer {admin_tok}"})
        assert r_del.status_code == 200

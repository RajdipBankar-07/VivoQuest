from datetime import datetime, timedelta
import uuid

from fastapi.testclient import TestClient

from app.alerts_service import CLINIC_TZ
from app.auth import hash_password
from app.database import SessionLocal
from app.main import app
from app.models import AuditLog, CarePlan, FamilyConsent, NurseProfile, Patient, Role, User, Visit


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(email: str, role_name: str, full_name: str) -> int:
    with SessionLocal() as db:
        u = db.query(User).filter(User.email == email).first()
        if not u:
            r = db.query(Role).filter(Role.name == role_name).first()
            assert r is not None
            u = User(
                email=email,
                full_name=full_name,
                password_hash=hash_password("Pass1234!"),
                role_id=r.id,
                is_active=True,
            )
            db.add(u)
            db.commit()
            db.refresh(u)
        return u.id


def test_discharge_plans_rbac_location_clashes_double_submit_and_two_cities():
    with TestClient(app) as client:
        assert client.get("/admin/discharge-plans").status_code == 401
        assert client.get("/admin/visits/summary").status_code == 401

        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doc_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        sfx = uuid.uuid4().hex[:6]

        n_mum_id = _ensure_user(f"dp_nm_{sfx}@vivoquest.com", "nurse", "Priya Sharma")
        n_thn_id = _ensure_user(f"dp_nt_{sfx}@vivoquest.com", "nurse", "Neha Patil")
        p1_u_id = _ensure_user(f"dp_p1_{sfx}@vivoquest.com", "patient", "Asha Tiwari")
        p2_u_id = _ensure_user(f"dp_p2_{sfx}@vivoquest.com", "patient", "Kiran Joshi")
        fam_u_id = _ensure_user(f"dp_f1_{sfx}@vivoquest.com", "family", "Meera Tiwari")

        n_mum_h = _login_headers(client, f"dp_nm_{sfx}@vivoquest.com", "Pass1234!")
        p1_h = _login_headers(client, f"dp_p1_{sfx}@vivoquest.com", "Pass1234!")
        p2_h = _login_headers(client, f"dp_p2_{sfx}@vivoquest.com", "Pass1234!")

        with SessionLocal() as db:
            p1 = Patient(care_patient_id=f"dp_1_{sfx}", created_by=p1_u_id, patient_user_id=p1_u_id, state="Maharashtra", city="Mumbai", service_zone="Andheri West")
            p2 = Patient(care_patient_id=f"dp_2_{sfx}", created_by=p2_u_id, patient_user_id=p2_u_id, state="Maharashtra", city="Thane", service_zone="Thane West")
            db.add_all([p1, p2])
            db.flush()
            db.add(FamilyConsent(family_user_id=fam_u_id, patient_id=p1.id, granted_by_user_id=p1_u_id, relation="Daughter"))
            db.add(NurseProfile(nurse_id=n_mum_id, staff_type="nursing", city="Mumbai", service_zones=["Mumbai", "Andheri West"], is_active=True))
            db.add(NurseProfile(nurse_id=n_thn_id, staff_type="nursing", city="Thane", service_zones=["Thane", "Thane West"], is_active=True))
            db.commit()
            p1_id, p2_id = p1.id, p2.id

        fam_h = _login_headers(client, f"dp_f1_{sfx}@vivoquest.com", "Pass1234!")
        for h in (doc_h, n_mum_h, p1_h, fam_h):
            assert client.get("/admin/discharge-plans", headers=h).status_code == 403
            assert client.get("/admin/visits/summary", headers=h).status_code == 403

        # Reject invalid city (free text)
        bad_loc = client.post(
            "/patient/discharge-plans",
            data={"state": "Maharashtra", "city": "mumbai ", "area": "Unknown", "visit_count": "2", "consent_accepted": "true"},
            files={"file": ("summary.pdf", b"%PDF-1.4 fake", "application/pdf")},
            headers=p1_h,
        )
        assert bad_loc.status_code == 422

        # Patient 1 uploads discharge plan in Mumbai
        up1 = client.post(
            "/patient/discharge-plans",
            data={"state": "Maharashtra", "city": "Mumbai", "area": "Andheri West", "visit_count": "2", "visit_pattern": "Once a day", "consent_accepted": "true"},
            files={"file": ("summary1.pdf", b"%PDF-1.4 content1", "application/pdf")},
            headers=p1_h,
        )
        assert up1.status_code == 201, up1.text
        plan1_id = up1.json()["id"]

        # Patient 2 uploads discharge plan in Thane
        up2 = client.post(
            "/patient/discharge-plans",
            data={"state": "Maharashtra", "city": "Thane", "area": "Thane West", "visit_count": "1", "visit_pattern": "Once a day", "consent_accepted": "true"},
            files={"file": ("summary2.pdf", b"%PDF-1.4 content2", "application/pdf")},
            headers=p2_h,
        )
        assert up2.status_code == 201, up2.text
        plan2_id = up2.json()["id"]

        # Patient isolation & family linked patient access
        p1_plans = client.get("/patient/discharge-plans", headers=p1_h).json()
        assert any(x["id"] == plan1_id for x in p1_plans)
        assert all(x["id"] != plan2_id for x in p1_plans)
        fam_plans = client.get("/patient/discharge-plans", headers=fam_h).json()
        assert any(x["id"] == plan1_id for x in fam_plans)
        assert client.get(f"/patient/discharge-plans?patient_id={p2_id}", headers=fam_h).status_code == 403

        # Private document link works with signed token & fails without auth
        plans_adm = client.get("/admin/discharge-plans", headers=admin_h).json()
        p1_adm = next(x for x in plans_adm if x["id"] == plan1_id)
        assert client.get(f"/admin/discharge-plans/{plan1_id}/document").status_code == 401
        doc_res = client.get(p1_adm["document_url"])
        assert doc_res.status_code == 200
        assert doc_res.content == b"%PDF-1.4 content1"

        today_ist = datetime.now(CLINIC_TZ).date()
        d_past = (today_ist - timedelta(days=1)).isoformat()
        d1 = today_ist.isoformat()
        d2 = (today_ist + timedelta(days=1)).isoformat()

        # Reject past date
        assert client.post(
            f"/admin/discharge-plans/{plan1_id}/schedule",
            json={"visits": [{"visit_date": d_past, "visit_time": "10:00 AM", "nurse_id": n_mum_id}]},
            headers=admin_h,
        ).status_code == 422

        # Reject nurse from wrong city (Thane nurse for Mumbai plan)
        assert client.post(
            f"/admin/discharge-plans/{plan1_id}/schedule",
            json={"visits": [{"visit_date": d1, "visit_time": "10:00 AM", "nurse_id": n_thn_id}]},
            headers=admin_h,
        ).status_code == 400

        # Schedule plan1 (2 visits in Mumbai)
        sch1 = client.post(
            f"/admin/discharge-plans/{plan1_id}/schedule",
            json={
                "visits": [
                    {"visit_date": d1, "visit_time": "10:00 AM", "nurse_id": n_mum_id},
                    {"visit_date": d2, "visit_time": "10:00 AM", "nurse_id": n_mum_id},
                ]
            },
            headers=admin_h,
        )
        assert sch1.status_code == 200, sch1.text
        assert sch1.json()["created_count"] == 2

        # Double submit blocked (409)
        dup_sch = client.post(
            f"/admin/discharge-plans/{plan1_id}/schedule",
            json={"visits": [{"visit_date": d1, "visit_time": "10:00 AM", "nurse_id": n_mum_id}]},
            headers=admin_h,
        )
        assert dup_sch.status_code == 409

        # Schedule plan2 in Thane (1 visit today IST)
        sch2 = client.post(
            f"/admin/discharge-plans/{plan2_id}/schedule",
            json={"visits": [{"visit_date": d1, "visit_time": "11:00 AM", "nurse_id": n_thn_id}]},
            headers=admin_h,
        )
        assert sch2.status_code == 200, sch2.text

        # Verify two-city grouping in /admin/visits/summary
        summary = client.get("/admin/visits/summary?day_tab=today", headers=admin_h).json()
        assert summary["city_counts"].get("Mumbai", 0) >= 1
        assert summary["city_counts"].get("Thane", 0) >= 1
        plan1_items = [it for it in summary["items"] if it.get("plan_id") == plan1_id]
        assert len(plan1_items) >= 1
        assert plan1_items[0]["display_status"] == "Pending patient acceptance"

        # Patient accepts all N visits
        acc_all = client.post(f"/patient/care-plans/{plan1_id}/accept-all-visits", headers=p1_h)
        assert acc_all.status_code == 200
        assert acc_all.json()["accepted_count"] == 2
        summary_after = client.get("/admin/visits/summary?day_tab=today&city=Mumbai", headers=admin_h).json()
        assert any(it["plan_id"] == plan1_id and it["display_status"] == "Confirmed" for it in summary_after["items"])

        # Stage 4: 1-day-before reminder is idempotent (sent once for d2 = tomorrow IST)
        rem1 = client.post("/admin/visits/send-tomorrow-reminders", headers=admin_h)
        assert rem1.status_code == 200
        assert rem1.json()["reminders_sent"] >= 1
        rem2 = client.post("/admin/visits/send-tomorrow-reminders", headers=admin_h)
        assert rem2.status_code == 200
        assert rem2.json()["reminders_sent"] == 0

import concurrent.futures
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import CareTemplate, Patient, Visit, VisitLocationShare
from app.schedule_util import IST


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str | None = None):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={"email": email, "full_name": name or email.split("@")[0], "password": "User123!", "role": role, **({"work_phone": "+919800000001"} if role == "nurse" else {})},
    )
    if res.status_code == 201:
        uid = res.json()["id"]
    else:
        uid = client.get("/auth/me", headers=_login(client, email, "User123!")).json()["id"]
    return uid, _login(client, email, "User123!")


def _setup_patient_visit(client: TestClient, admin_h: dict, doctor_h: dict, pat_uid: int, name: str, visit_date: str, fake_care_pat: dict):
    with patch("app.main.care_client.create_patient", return_value=fake_care_pat):
        p = client.post(
            "/admin/patients",
            headers=admin_h,
            json={"name": name, "age": 65, "sex": "female", "phone": "+919800001111", "address": "Bandra, Mumbai"},
        )
        assert p.status_code == 201, p.text
        pid = p.json()["id"]
    assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200
    with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
        f_res = client.post(f"/patients/{pid}/files", headers=admin_h, files={"file": ("ds.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")})
        assert f_res.status_code == 201
        fid = f_res.json()["id"]
    with patch("app.main.care_client.download_file_bytes", return_value=(b"%PDF-1.4\n%%EOF\n", "application/pdf")):
        plan_res = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h)
        assert plan_res.status_code == 201
        plan_id = plan_res.json()["id"]
    assert client.put(
        f"/doctor/plans/{plan_id}",
        headers=doctor_h,
        json={"visits": {"pattern": "single", "dates": [visit_date]}, "medicines": [], "nutrition_advice": [], "follow_up": {"date": visit_date, "doctor": "Dr. Rep"}},
    ).status_code == 200
    with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
        assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
    v_res = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h)
    assert v_res.status_code == 201
    return pid, v_res.json()[0]


def test_cover_single_visit_skills_decline_expiry_and_access_window():
    fake_pat = {"id": str(uuid.uuid4()), "name": "Asha Rao", "gender": "female", "year_of_birth": 1958, "phone_number": "+919800002222", "address": "Bandra"}
    d1 = (datetime.now(IST).date() + timedelta(days=1)).isoformat()
    d2 = (datetime.now(IST).date() + timedelta(days=2)).isoformat()

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")

        n1_id, n1_h = _ensure_user(client, admin_h, "n1_rep@vivoquest.com", "nurse", "Nurse One")
        n2_id, n2_h = _ensure_user(client, admin_h, "n2_rep@vivoquest.com", "nurse", "Nurse Two")
        n3_id, n3_h = _ensure_user(client, admin_h, "n3_rep@vivoquest.com", "nurse", "Nurse Three")
        n4_id, _ = _ensure_user(client, admin_h, "n4_noskill@vivoquest.com", "nurse", "Nurse NoSkill")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_rep16@vivoquest.com", "patient")

        for nid in (n1_id, n2_id, n3_id):
            assert client.put(
                f"/admin/nurses/{nid}/profile",
                headers=admin_h,
                json={"city": "Mumbai", "service_zones": ["Bandra"], "skills": ["general", "diabetes_bp"], "languages": ["en", "mr"], "max_visits_per_day": 6, "is_active": True, "work_phone": "+919800000001"},
            ).status_code == 200
        assert client.put(
            f"/admin/nurses/{n4_id}/profile",
            headers=admin_h,
            json={"city": "Mumbai", "service_zones": ["Bandra"], "skills": [], "max_visits_per_day": 6, "is_active": True, "work_phone": "+919800000001"},
        ).status_code == 200

        with patch("app.main.care_client.create_patient", return_value=fake_pat):
            p = client.post("/admin/patients", headers=admin_h, json={"name": "Asha Rao", "age": 65, "sex": "female", "phone": "+919800001111", "address": "Bandra, Mumbai"})
            assert p.status_code == 201
            pid = p.json()["id"]
        assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200
        with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
            fid = client.post(f"/patients/{pid}/files", headers=admin_h, files={"file": ("ds.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(b"%PDF-1.4\n%%EOF\n", "application/pdf")):
            plan_id = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h).json()["id"]
        assert client.put(
            f"/doctor/plans/{plan_id}",
            headers=doctor_h,
            json={"visits": {"pattern": "two", "dates": [d1, d2]}, "medicines": [], "nutrition_advice": [], "follow_up": {"date": d2, "doctor": "Dr. Rep"}},
        ).status_code == 200
        with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
        created_visits = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()
        v1, v2 = created_visits[0], created_visits[1]

        tpls = client.get("/care-templates", headers=admin_h).json()
        diab_id = next(t["id"] for t in tpls if t["slug"] == "diabetes_heart")
        assert client.put(f"/patients/{pid}/templates", headers=admin_h, json={"template_ids": [diab_id]}).status_code == 200
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n1_id}).status_code == 200

        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            # 1. Nurse One marks cannot-attend on v1 -> stays assigned, cover_needed=True
            ca = client.post(f"/nurse/visits/{v1['id']}/cannot-attend", headers=n1_h, json={"reason": "Fever", "note": "Unwell"})
            assert ca.status_code == 200, ca.text
            cand_ids = {c["nurse_id"] for c in ca.json()["cover_candidates"]}
            assert n2_id in cand_ids and n3_id in cand_ids
            assert n4_id not in cand_ids  # n4 has no skills -> general-only, excluded

            # 2. Request cover from n2
            cr1 = client.post(f"/nurse/visits/{v1['id']}/cover-requests", headers=n1_h, json={"candidate_nurse_id": n2_id, "note": "Please cover"})
            assert cr1.status_code == 201, cr1.text
            req1_id = cr1.json()["id"]

            # 3. Incoming cover request hides patient identity/address/health data
            inc = client.get("/nurse/cover-requests/incoming", headers=n2_h)
            assert inc.status_code == 200
            item = next(x for x in inc.json() if x["id"] == req1_id)
            assert "patient_name" not in item and "patient_address" not in item
            assert item["visit_date"] == d1 and "diabetes_bp" in item["care_type"]

            # 4. n2 declines -> n1 notified and retries with n3
            dec = client.post(f"/nurse/cover-requests/{req1_id}/decline", headers=n2_h, json={"reason": "Busy"})
            assert dec.status_code == 200
            assert any("declined" in n["text"].lower() for n in client.get("/notifications", headers=n1_h).json())

            cr2 = client.post(f"/nurse/visits/{v1['id']}/cover-requests", headers=n1_h, json={"candidate_nurse_id": n3_id})
            assert cr2.status_code == 201
            req2_id = cr2.json()["id"]

            # 5. n3 accepts -> ONLY v1 changes to n3; v2 and patient.assigned_nurse_id stay n1
            acc = client.post(f"/nurse/cover-requests/{req2_id}/accept", headers=n3_h)
            assert acc.status_code == 200, acc.text
            assert acc.json()["nurse_id"] == n3_id

            db = SessionLocal()
            try:
                pat_row = db.query(Patient).filter(Patient.id == pid).first()
                v1_row = db.query(Visit).filter(Visit.id == v1["id"]).first()
                v2_row = db.query(Visit).filter(Visit.id == v2["id"]).first()
                assert pat_row.assigned_nurse_id == n1_id
                assert v1_row.nurse_id == n3_id
                assert v2_row.nurse_id == n1_id
            finally:
                db.close()

            # Patient notification uses cover nurse first name
            assert any("Your nurse for" in n["text"] and "Nurse" in n["text"] for n in client.get("/notifications", headers=pat_h).json())

            # 6. Cover nurse sees cover_only=True in /nurse/patients; original nurse still sees patient
            n3_pats = client.get("/nurse/patients", headers=n3_h).json()
            assert next(x for x in n3_pats if x["id"] == pid)["cover_only"] is True
            n1_pats = client.get("/nurse/patients", headers=n1_h).json()
            assert next(x for x in n1_pats if x["id"] == pid)["cover_only"] is False

            # 7. Cover nurse submits report -> attributed to n3; after edit window expires, n3 loses access while n1 keeps seeing report ("covered by")
            assert client.post(f"/visits/{v1['id']}/accept", headers=n3_h).status_code == 200
            assert client.post(f"/visits/{v1['id']}/accept", headers=pat_h).status_code == 200
            with patch("app.main.care_client.create_encounter", return_value={"id": str(uuid.uuid4())}), \
                 patch("app.main.care_client.create_observation", return_value={"id": str(uuid.uuid4())}), \
                 patch("app.main.care_client.upload_visit_photo", return_value={"id": str(uuid.uuid4())}):
                sub = client.post(
                    f"/visits/{v1['id']}/report",
                    headers=n3_h,
                    data={
                        "bp_systolic": 120,
                        "bp_diastolic": 80,
                        "pulse": 72,
                        "weight": 60.0,
                        "blood_sugar": 100.0,
                        "spo2": 98,
                        "temperature": 98.6,
                        "notes": "Done",
                    },
                )
                assert sub.status_code == 201, sub.text

            # n1 (original nurse) sees the covered report marked covered_by
            with patch("app.main.care_client.get_observations", return_value=[]):
                rep_n1 = client.get(f"/visits/{v1['id']}/report", headers=n1_h)
                assert rep_n1.status_code == 200, rep_n1.text
                assert rep_n1.json().get("covered_by") == "Nurse Three"

            # Expire edit window (>24h ago) -> n3 loses access to that report & patient
            db = SessionLocal()
            try:
                from app.models import VisitReport
                vr = db.query(VisitReport).filter(VisitReport.visit_id == v1["id"]).first()
                vr.created_at = datetime.now(timezone.utc) - timedelta(hours=26)
                db.commit()
            finally:
                db.close()

            assert client.get(f"/visits/{v1['id']}/report", headers=n3_h).status_code == 403
            assert all(x["id"] != pid for x in client.get("/nurse/patients", headers=n3_h).json())
            assert any(x["id"] == pid for x in client.get("/nurse/patients", headers=n1_h).json())


def test_accept_conflict_409_parallel_accept_and_reschedule_support_rules():
    fake_pat = {"id": str(uuid.uuid4()), "name": "Resched Pat", "gender": "female", "year_of_birth": 1962, "phone_number": "+919800005555", "address": "Mumbai"}
    d1 = (datetime.now(IST).date() + timedelta(days=1)).isoformat()
    d_too_far = (datetime.now(IST).date() + timedelta(days=6)).isoformat()

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        n1_id, n1_h = _ensure_user(client, admin_h, "nr1@vivoquest.com", "nurse", "Nurse R1")
        n2_id, n2_h = _ensure_user(client, admin_h, "nr2@vivoquest.com", "nurse", "Nurse R2")
        p1_uid, _ = _ensure_user(client, admin_h, "pr1@vivoquest.com", "patient")
        p2_uid, _ = _ensure_user(client, admin_h, "pr2@vivoquest.com", "patient")

        for nid in (n1_id, n2_id):
            assert client.put(f"/admin/nurses/{nid}/profile", headers=admin_h, json={"city": "Mumbai", "skills": ["general"], "is_active": True, "work_phone": "+919800000001"}).status_code == 200

        pid1, v1 = _setup_patient_visit(client, admin_h, doctor_h, p1_uid, "Resched P1", d1, fake_pat)
        pid2, v2 = _setup_patient_visit(client, admin_h, doctor_h, p2_uid, "Resched P2", d1, {**fake_pat, "id": str(uuid.uuid4()), "name": "Resched P2"})
        assert client.post(f"/admin/patients/{pid1}/assign-nurse", headers=admin_h, json={"nurse_id": n1_id}).status_code == 200

        # 1. Reschedule blocked on FIRST_VISIT (no completed visit yet)
        r_first = client.post(f"/nurse/visits/{v1['id']}/reschedule-request", headers=n1_h, json={"visit_date": d1, "visit_time": "12:00 PM", "reason": "Shift"})
        assert r_first.status_code == 403
        assert r_first.json()["detail"]["code"] == "FIRST_VISIT"

        # Mark one completed visit for pid1, then set v1 CRITICAL -> CRITICAL_VISIT
        db = SessionLocal()
        try:
            comp = Visit(patient_id=pid1, plan_id=v1["plan_id"], nurse_id=n1_id, visit_date="2020-01-01", visit_time="09:00 AM", status="COMPLETED")
            db.add(comp)
            db.commit()
        finally:
            db.close()

        assert client.patch(f"/visits/{v1['id']}/priority", headers=doctor_h, json={"priority": "CRITICAL"}).status_code == 200
        r_crit = client.post(f"/nurse/visits/{v1['id']}/reschedule-request", headers=n1_h, json={"visit_date": d1, "visit_time": "12:00 PM", "reason": "Shift"})
        assert r_crit.status_code == 403
        assert r_crit.json()["detail"]["code"] == "CRITICAL_VISIT"

        # Reset to NORMAL -> TOO_FAR if > 2 days, succeeds within 2 days
        assert client.patch(f"/visits/{v1['id']}/priority", headers=admin_h, json={"priority": "NORMAL"}).status_code == 200
        r_far = client.post(f"/nurse/visits/{v1['id']}/reschedule-request", headers=n1_h, json={"visit_date": d_too_far, "visit_time": "12:00 PM", "reason": "Shift"})
        assert r_far.status_code == 403
        assert r_far.json()["detail"]["code"] == "TOO_FAR"

        r_ok = client.post(f"/nurse/visits/{v1['id']}/reschedule-request", headers=n1_h, json={"visit_date": d1, "visit_time": "02:00 PM", "reason": "Shift"})
        assert r_ok.status_code == 200
        assert r_ok.json()["visit_time"] == "02:00 PM"

        # 2. Cover accept conflict 409: create cover request to n2, then book n2 at the same time before n2 accepts
        cr = client.post(f"/nurse/visits/{v1['id']}/cover-requests", headers=n1_h, json={"candidate_nurse_id": n2_id})
        assert cr.status_code == 201
        req_id = cr.json()["id"]

        db = SessionLocal()
        try:
            v2_row = db.query(Visit).filter(Visit.id == v2["id"]).first()
            v2_row.visit_time = "02:00 PM"
            v2_row.nurse_id = n2_id
            db.commit()
        finally:
            db.close()

        acc_conflict = client.post(f"/nurse/cover-requests/{req_id}/accept", headers=n2_h)
        assert acc_conflict.status_code == 409
        assert acc_conflict.json()["detail"]["code"] == "NURSE_TIME_CONFLICT"

        # 3. Support request path
        sup = client.post(f"/nurse/visits/{v1['id']}/support-request", headers=n1_h, json={"type": "NO_COVER", "note": "Nobody free"})
        assert sup.status_code == 201
        sr_id = sup.json()["id"]
        assert any(s["id"] == sr_id for s in client.get("/admin/support-requests", headers=admin_h).json())
        assert client.patch(f"/admin/support-requests/{sr_id}", headers=admin_h, json={"status": "RESOLVED", "resolution": "Handled"}).status_code == 200


def test_location_window_expiry_and_location_messages():
    fake_pat = {"id": str(uuid.uuid4()), "name": "Loc Patient", "gender": "female", "year_of_birth": 1966, "phone_number": "+919800004444", "address": "Mumbai"}
    now_ist = datetime.now(IST)
    today_s = now_ist.date().isoformat()
    # Schedule time 30 mins from now so we are inside [-2h, +1h]
    in_window_time = (now_ist + timedelta(minutes=30)).strftime("%I:%M %p")
    far_date = (now_ist.date() + timedelta(days=3)).isoformat()

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        n_id, n_h = _ensure_user(client, admin_h, "n_loc@vivoquest.com", "nurse", "Nurse Loc")
        _, n_other_h = _ensure_user(client, admin_h, "n_other_loc@vivoquest.com", "nurse", "Nurse Other")
        p_uid, p_h = _ensure_user(client, admin_h, "p_loc@vivoquest.com", "patient")

        pid, visit = _setup_patient_visit(client, admin_h, doctor_h, p_uid, "Loc Patient", today_s, fake_pat)
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n_id}).status_code == 200

        # Move visit into current window
        db = SessionLocal()
        try:
            v = db.query(Visit).filter(Visit.id == visit["id"]).first()
            v.visit_time = in_window_time
            db.commit()
        finally:
            db.close()

        # Save home pin, then share visit PIN
        assert client.put("/patient/home-location", headers=p_h, json={"home_lat": 19.076, "home_lng": 72.8777, "label": "Home"}).status_code == 200
        assert client.post(f"/patient/visits/{visit['id']}/share-location", headers=p_h, json={"lat": 19.08, "lng": 72.88, "accuracy": 12.0}).status_code == 200

        # Assigned nurse sees location + navigate_url; non-assigned nurse gets 403
        loc_res = client.get(f"/nurse/visits/{visit['id']}/patient-location", headers=n_h)
        assert loc_res.status_code == 200, loc_res.text
        assert loc_res.json()["source"] == "PIN"
        assert "19.08,72.88" in loc_res.json()["navigate_url"]
        assert client.get(f"/nurse/visits/{visit['id']}/patient-location", headers=n_other_h).status_code == 403

        # LOCATION message in /messages
        m_res = client.post("/messages", headers=p_h, json={"body": "Shared my gate pin", "message_type": "LOCATION", "lat": 19.08, "lng": 72.88})
        assert m_res.status_code == 201
        thread = client.get(f"/messages?patient_id={pid}", headers=n_h).json()
        assert any(m["message_type"] == "LOCATION" and m["lat"] == 19.08 for m in thread["messages"])

        # Outside window (3 days out) -> 403
        db = SessionLocal()
        try:
            v = db.query(Visit).filter(Visit.id == visit["id"]).first()
            v.visit_date = far_date
            db.commit()
        finally:
            db.close()
        assert client.get(f"/nurse/visits/{visit['id']}/patient-location", headers=n_h).status_code == 403

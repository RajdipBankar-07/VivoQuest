import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app, check_overdue_reports
from app.models import ExtraTestCatalog, Patient, SupplyCatalog, Visit, VisitEvent, VisitReport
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


def _setup_patient_visit(client: TestClient, admin_h: dict, doctor_h: dict, pat_uid: int, name: str, visit_date: str, visit_time: str, fake_care_pat: dict):
    with patch("app.main.care_client.create_patient", return_value=fake_care_pat):
        p = client.post(
            "/admin/patients",
            headers=admin_h,
            json={"name": name, "age": 65, "sex": "female", "phone": "+919800001111", "address": "Mumbai"},
        )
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
        json={"visits": {"pattern": "single", "dates": [visit_date]}, "medicines": [], "nutrition_advice": [], "follow_up": {"date": visit_date, "doctor": "Dr. P18"}},
    ).status_code == 200
    with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
        assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
    v = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()[0]
    db = SessionLocal()
    try:
        vr = db.query(Visit).filter(Visit.id == v["id"]).first()
        vr.visit_time = visit_time
        db.commit()
    finally:
        db.close()
    return pid, v


def test_arrive_finish_overdue_handover_and_search():
    fake_pat = {"id": str(uuid.uuid4()), "name": "Meena Shah", "gender": "female", "year_of_birth": 1955, "phone_number": "+919800006666", "address": "Mumbai"}
    now_ist = datetime.now(IST)
    today_s = now_ist.date().isoformat()
    in_win_time = (now_ist + timedelta(minutes=20)).strftime("%I:%M %p")

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        n_id, n_h = _ensure_user(client, admin_h, "n_p18@vivoquest.com", "nurse", "Nurse P18")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_p18@vivoquest.com", "patient")

        pid, v = _setup_patient_visit(client, admin_h, doctor_h, pat_uid, "Meena Shah", today_s, in_win_time, fake_pat)
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n_id}).status_code == 200

        # Finish before arrive -> 409
        assert client.post(f"/nurse/visits/{v['id']}/finish", headers=n_h, json={}).status_code == 409

        # Arrive (offline client time) -> patient notified
        arr = client.post(
            f"/nurse/visits/{v['id']}/arrive",
            headers=n_h,
            json={"client_time": (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat(), "offline": True},
        )
        assert arr.status_code == 200, arr.text
        assert arr.json()["arrived_offline"] is True
        assert any("Your nurse has arrived" in n["text"] for n in client.get("/notifications", headers=pat_h).json())

        # Handover note visible to nurse, NEVER to patient
        hn = client.patch(f"/nurse/visits/{v['id']}/handover-note", headers=n_h, json={"handover_note": "Check left ankle dressing"})
        assert hn.status_code == 200
        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            nv = client.get("/nurse/visits", headers=n_h).json()
            assert next(x for x in nv if x["id"] == v["id"])["handover_note"] == "Check left ankle dressing"
            pv = client.get("/visits", headers=pat_h).json()
            assert "handover_note" not in next(x for x in pv if x["id"] == v["id"])

        # Finish -> computes duration
        fin = client.post(f"/nurse/visits/{v['id']}/finish", headers=n_h, json={})
        assert fin.status_code == 200, fin.text
        assert fin.json()["actual_duration_minutes"] >= 0

        # Overdue reminders: backdate finished_at by 7h -> 1 nurse reminder + 1 admin alert, never spammed
        db = SessionLocal()
        try:
            ev = db.query(VisitEvent).filter(VisitEvent.visit_id == v["id"]).first()
            ev.finished_at = datetime.now(timezone.utc) - timedelta(hours=7)
            db.commit()
            res1 = check_overdue_reports(db)
            assert res1["nurse_reminders"] >= 1 and res1["admin_alerts"] >= 1
            res2 = check_overdue_reports(db)
            assert res2["nurse_reminders"] == 0 and res2["admin_alerts"] == 0
        finally:
            db.close()

        # Submit report & test search ?q=Meena&from=&to=
        assert client.post(f"/visits/{v['id']}/accept", headers=n_h).status_code == 200
        assert client.post(f"/visits/{v['id']}/accept", headers=pat_h).status_code == 200
        with patch("app.main.care_client.create_encounter", return_value={"id": str(uuid.uuid4())}), \
             patch("app.main.care_client.create_observation", return_value={"id": str(uuid.uuid4())}):
            sub = client.post(
                f"/visits/{v['id']}/report",
                headers=n_h,
                data={"bp_systolic": 120, "bp_diastolic": 80, "pulse": 72, "weight": 60.0, "blood_sugar": 100.0, "spo2": 98, "temperature": 98.6, "notes": "All good"},
            )
            assert sub.status_code == 201, sub.text

        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            srch = client.get(f"/nurse/reports?status=submitted&q=meena&from={today_s}&to={today_s}", headers=n_h)
            assert srch.status_code == 200
            assert any(r["visit_id"] == v["id"] for r in srch.json())
            srch_miss = client.get("/nurse/reports?status=submitted&q=nobody", headers=n_h)
            assert len(srch_miss.json()) == 0


def test_extra_tests_extra_items_wound_photos_and_access_end():
    fake_pat = {"id": str(uuid.uuid4()), "name": "Ravi Kulkarni", "gender": "male", "year_of_birth": 1950, "phone_number": "+919800007777", "address": "Mumbai"}
    today_s = datetime.now(IST).date().isoformat()

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        n_id, n_h = _ensure_user(client, admin_h, "n_et18@vivoquest.com", "nurse", "Nurse ET")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_et18@vivoquest.com", "patient")

        pid, v = _setup_patient_visit(client, admin_h, doctor_h, pat_uid, "Ravi Kulkarni", today_s, "10:00 AM", fake_pat)
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n_id}).status_code == 200
        assert client.put(f"/admin/patients/{pid}/pricing", headers=admin_h, json={"price_per_visit": 1000}).status_code == 200

        # 1. Extra test catalog seeded inactive; admin activates Blood glucose random with range
        cat_list = client.get("/admin/extra-test-catalog", headers=admin_h).json()
        bgr = next(c for c in cat_list if c["name"] == "Blood glucose random")
        assert bgr["is_active"] is False and bgr["needs_clinical_review"] is True
        assert client.patch(
            f"/admin/extra-test-catalog/{bgr['id']}",
            headers=admin_h,
            json={"is_active": True, "normal_low": 70.0, "normal_high": 140.0, "needs_clinical_review": False},
        ).status_code == 200

        # 2. Catalog test out of range -> NEEDS_REVIEW + DOCTOR_ADVISED notifies doctor; Other test -> recorded, not interpreted
        with patch("app.main.care_client.get_patient", return_value=fake_pat), \
             patch("app.main.care_client.create_encounter", return_value={"id": str(uuid.uuid4())}), \
             patch("app.main.care_client.create_observation", return_value={"id": str(uuid.uuid4())}):
            et1 = client.post(
                f"/nurse/visits/{v['id']}/extra-tests",
                headers=n_h,
                json={"catalog_id": bgr["id"], "result_value": 210.0, "source": "DOCTOR_ADVISED", "note": "Post meal"},
            )
            assert et1.status_code == 201, et1.text
            assert et1.json()["flag"] == "NEEDS_REVIEW"
            assert et1.json()["doctor_confirmation"] == "PENDING"
            assert any("Extra test done on your advice" in n["text"] for n in client.get("/notifications", headers=doctor_h).json())

            # Doctor confirms
            assert any(x["id"] == et1.json()["id"] for x in client.get("/doctor/extra-tests?confirmation=pending", headers=doctor_h).json())
            assert client.patch(f"/doctor/extra-tests/{et1.json()['id']}", headers=doctor_h, json={"doctor_confirmation": "CONFIRMED", "doctor_note": "Noted"}).status_code == 200

            # Other test -> NOT_INTERPRETED ("recorded, not interpreted")
            et_other = client.post(
                f"/nurse/visits/{v['id']}/extra-tests",
                headers=n_h,
                json={"test_name": "Custom D-dimer", "result_value": 999.0, "unit": "ng/mL", "status": "AWAITING_RESULT", "source": "NURSE_JUDGEMENT"},
            )
            assert et_other.status_code == 201
            assert et_other.json()["interpretation"] == "recorded, not interpreted"
            assert any(x["id"] == et_other.json()["id"] for x in client.get("/nurse/extra-tests?status=awaiting", headers=n_h).json())

            # Fill result later -> version bumps to 2
            et_upd = client.put(
                f"/nurse/visits/{v['id']}/extra-tests/{et_other.json()['id']}",
                headers=n_h,
                json={"result_value": 450.0, "status": "RESULT_READY", "edit_reason": "Lab arrived"},
            )
            assert et_upd.status_code == 200
            assert et_upd.json()["version"] == 2 and et_upd.json()["interpretation"] == "recorded, not interpreted"

        # 3. Extra items: patient_ack required (422), catalog price locked, custom > limit needs receipt (422), admin approves
        sup_res = client.post("/admin/supply-catalog", headers=admin_h, json={"name": "Sterile Gauze Pack", "unit": "pack", "price": 150})
        assert sup_res.status_code == 201
        sup_id = sup_res.json()["id"]

        assert client.post(
            f"/nurse/visits/{v['id']}/extra-items",
            headers=n_h,
            json={"catalog_id": sup_id, "quantity": 2, "patient_ack": False},
        ).status_code == 422

        assert client.post(
            f"/nurse/visits/{v['id']}/extra-items",
            headers=n_h,
            json={"name": "Expensive Brace", "quantity": 1, "unit_price": 800, "patient_ack": True},
        ).status_code == 422  # > 500 without receipt_photo

        ei = client.post(
            f"/nurse/visits/{v['id']}/extra-items",
            headers=n_h,
            json={"catalog_id": sup_id, "quantity": 2, "unit_price": 9999, "patient_ack": True, "reason": "Dressing"},
        )
        assert ei.status_code == 201
        assert ei.json()["unit_price"] == 150 and ei.json()["total"] == 300  # catalog price locked

        # Admin approves with internal note -> patient sees approved item + visit_total = 1300, NEVER admin_note
        assert client.patch(
            f"/admin/extra-items/{ei.json()['id']}",
            headers=admin_h,
            json={"status": "APPROVED", "admin_note": "Internal audit ok"},
        ).status_code == 200

        assert client.post(f"/visits/{v['id']}/accept", headers=n_h).status_code == 200
        assert client.post(f"/visits/{v['id']}/accept", headers=pat_h).status_code == 200
        with patch("app.main.care_client.create_encounter", return_value={"id": str(uuid.uuid4())}), \
             patch("app.main.care_client.create_observation", return_value={"id": str(uuid.uuid4())}):
            assert client.post(
                f"/visits/{v['id']}/report",
                headers=n_h,
                data={"bp_systolic": 120, "bp_diastolic": 80, "pulse": 72, "weight": 60.0, "blood_sugar": 100.0, "spo2": 98, "temperature": 98.6, "notes": "Done"},
            ).status_code == 201

        with patch("app.main.care_client.get_observations", return_value=[]), \
             patch("app.main.care_client.get_patient", return_value=fake_pat):
            pat_rep = client.get(f"/visits/{v['id']}/report", headers=pat_h).json()
            assert "visit_total" not in pat_rep
            assert "approved_extra_items" not in pat_rep
            assert len(pat_rep["extra_tests"]) == 2
            pat_charges = client.get(f"/patient/visits/{v['id']}/charges", headers=pat_h).json()
            assert pat_charges["extras_subtotal"] == 300
            assert len(pat_charges["approved_extra_items"]) == 1
            assert "admin_note" not in pat_charges["approved_extra_items"][0]

        # 4. Wound photos + signed media URL
        wp1 = client.post(f"/nurse/visits/{v['id']}/wound-photos", headers=n_h, json={"care_file_id": "cf1", "wound_site": "left_heel"}).json()
        wp2 = client.post(f"/nurse/visits/{v['id']}/wound-photos", headers=n_h, json={"care_file_id": "cf2", "wound_site": "left_heel"}).json()
        comp = client.get(f"/nurse/patients/{pid}/wound-photos?limit=2", headers=n_h).json()
        assert comp["latest"]["id"] == wp2["id"] and comp["previous"]["id"] == wp1["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(b"imgbytes", "image/jpeg")):
            media_res = client.get(comp["latest"]["signed_url"], headers=pat_h)
            assert media_res.status_code == 200 and media_res.content == b"imgbytes"

        # 5. Access end + wipe_local after edit window expires (server data stays intact for patient/admin)
        db = SessionLocal()
        try:
            vr = db.query(VisitReport).filter(VisitReport.visit_id == v["id"]).first()
            vr.created_at = datetime.now(timezone.utc) - timedelta(hours=26)
            db.commit()
        finally:
            db.close()

        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            np_meta = client.get("/nurse/patients?include_meta=1", headers=n_h).json()
            assert pid in np_meta["wipe_local"]
            assert all(p["id"] != pid for p in np_meta["patients"])
            assert client.get(f"/nurse/patients/{pid}/wound-photos", headers=n_h).status_code == 403
            # Patient still has full report
            with patch("app.main.care_client.get_observations", return_value=[]):
                assert client.get(f"/visits/{v['id']}/report", headers=pat_h).status_code == 200

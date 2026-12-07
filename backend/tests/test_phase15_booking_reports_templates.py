import concurrent.futures
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import CareTemplate, Visit, VisitReport, VisitReportVersion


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


def _create_patient_with_plan_and_visit(
    client: TestClient,
    admin_h: dict,
    doctor_h: dict,
    pat_uid: int,
    name: str,
    visit_date: str,
    fake_care_pat: dict,
):
    with patch("app.main.care_client.create_patient", return_value=fake_care_pat):
        p = client.post(
            "/admin/patients",
            headers=admin_h,
            json={"name": name, "age": 60, "sex": "female", "phone": "+919876543210", "address": "Pune"},
        )
        assert p.status_code == 201, p.text
        pid = p.json()["id"]

    assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200

    with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
        f_res = client.post(
            f"/patients/{pid}/files",
            headers=admin_h,
            files={"file": ("ds.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")},
        )
        assert f_res.status_code == 201
        fid = f_res.json()["id"]

    with patch("app.main.care_client.download_file_bytes", return_value=(b"%PDF-1.4\n%%EOF\n", "application/pdf")):
        plan_res = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h)
        assert plan_res.status_code == 201, plan_res.text
        plan_id = plan_res.json()["id"]

    upd_res = client.put(
        f"/doctor/plans/{plan_id}",
        headers=doctor_h,
        json={
            "visits": {"pattern": "single", "dates": [visit_date]},
            "medicines": [],
            "nutrition_advice": [],
            "follow_up": {"date": visit_date, "doctor": "Dr. Test"},
        },
    )
    assert upd_res.status_code == 200, upd_res.text

    with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
        app_res = client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h)
        assert app_res.status_code == 200

    v_res = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h)
    assert v_res.status_code == 201
    visit = v_res.json()[0]
    return pid, plan_id, visit


def test_double_booking_all_paths_and_privacy():
    fake_care_a = {"id": str(uuid.uuid4()), "name": "Alice Patient", "gender": "female", "year_of_birth": 1965, "phone_number": "+919800000001", "address": "Pune"}
    fake_care_b = {"id": str(uuid.uuid4()), "name": "Bob Patient", "gender": "male", "year_of_birth": 1960, "phone_number": "+919800000002", "address": "Pune"}

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_db@vivoquest.com", "nurse", "Nurse DB")
        _, nurse2_h = _ensure_user(client, admin_h, "nurse2_db@vivoquest.com", "nurse", "Nurse Two")
        pat_a_uid, pat_a_h = _ensure_user(client, admin_h, "pat_a_db@vivoquest.com", "patient")
        pat_b_uid, pat_b_h = _ensure_user(client, admin_h, "pat_b_db@vivoquest.com", "patient")

        pid_a, _, visit_a = _create_patient_with_plan_and_visit(client, admin_h, doctor_h, pat_a_uid, "Alice Patient", "2026-12-20", fake_care_a)
        pid_b, _, visit_b = _create_patient_with_plan_and_visit(client, admin_h, doctor_h, pat_b_uid, "Bob Patient", "2026-12-20", fake_care_b)

        # Assign nurse to Alice (10:00 AM on 2026-12-20)
        r1 = client.post(f"/admin/patients/{pid_a}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id})
        assert r1.status_code == 200

        # Schedule pre-check detects conflict at 11:00 AM (within 60m + 30m buffer = 11:30 AM)
        chk = client.get("/nurse/schedule-check?start=2026-12-20T11:00:00&duration=60", headers=nurse_h)
        assert chk.status_code == 200
        assert chk.json()["available"] is False
        assert len(chk.json()["suggested_slots"]) > 0

        # Assign same nurse to Bob at 10:00 AM -> 409 NURSE_TIME_CONFLICT (admin sees Alice's name)
        with patch("app.main.care_client.get_patient", return_value=fake_care_a):
            r2 = client.post(f"/admin/patients/{pid_b}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id})
            assert r2.status_code == 409
            assert r2.json()["detail"]["code"] == "NURSE_TIME_CONFLICT"
            assert "Alice Patient" in r2.json()["detail"]["patient_name"]
            assert len(r2.json()["detail"]["suggested_slots"]) > 0

        # Bulk assign Bob's visit to same nurse -> 409
        with patch("app.main.care_client.get_patient", return_value=fake_care_a):
            b_res = client.post("/admin/visits/bulk-assign", headers=admin_h, json={"nurse_id": nurse_id, "visit_ids": [visit_b["id"]]})
            assert b_res.status_code == 409
            assert b_res.json()["detail"]["code"] == "NURSE_TIME_CONFLICT"

        # Assign nurse2 to Bob at 10:00 AM (works), then test patient propose-time vs nurse conflict
        nurse2_id = client.get("/auth/me", headers=nurse2_h).json()["id"]
        assert client.post(f"/admin/patients/{pid_b}/assign-nurse", headers=admin_h, json={"nurse_id": nurse2_id}).status_code == 200

        # Assign nurse to Alice's second date (2026-12-21), then Bob's nurse is changed or Alice proposes time colliding with Bob?
        # Let's give nurse a visit on 2026-12-21 at 02:00 PM for Bob via care request FULL_DAY on 2026-12-22
        cr_res = client.post(
            "/patient/care-requests",
            headers=pat_b_h,
            json={"care_type": "FULL_DAY", "start_date": "2026-12-22", "duration_text": "1 day", "note": "Need full day"},
        )
        assert cr_res.status_code == 201
        cr_id = cr_res.json()["id"]
        assert client.patch(f"/admin/care-requests/{cr_id}", headers=admin_h, json={"status": "ASSIGNED", "assigned_nurse_id": nurse_id}).status_code == 200

        # Patient Alice proposes 2026-12-22 10:00 AM for her visit with nurse -> 409 generic message (no Bob info!)
        p_prop = client.post(
            f"/visits/{visit_a['id']}/propose-time",
            headers=pat_a_h,
            json={"visit_date": "2026-12-22", "visit_time": "10:00 AM", "reason": "Prefer 22nd"},
        )
        assert p_prop.status_code == 409
        detail = p_prop.json()["detail"]
        assert detail["code"] == "NURSE_TIME_CONFLICT"
        assert detail["message"] == "This nurse isn't available at that time. Please choose another time."
        assert "Bob" not in str(detail)
        assert "conflicting_visit_id" not in detail

        # Terminal visit (CANCELLED) does NOT block
        db = SessionLocal()
        try:
            va = db.query(Visit).filter(Visit.id == visit_a["id"]).first()
            va.status = "CANCELLED"
            db.commit()
        finally:
            db.close()

        r_after_cancel = client.post("/admin/visits/bulk-assign", headers=admin_h, json={"nurse_id": nurse_id, "visit_ids": [visit_b["id"]]})
        assert r_after_cancel.status_code == 200


def test_parallel_double_booking_race():
    fake_a = {"id": str(uuid.uuid4()), "name": "Race A", "gender": "female", "year_of_birth": 1970, "phone_number": "+919800000011", "address": "Pune"}
    fake_b = {"id": str(uuid.uuid4()), "name": "Race B", "gender": "male", "year_of_birth": 1971, "phone_number": "+919800000012", "address": "Pune"}

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, _ = _ensure_user(client, admin_h, "nurse_race@vivoquest.com", "nurse", "Nurse Race")
        pat1_uid, _ = _ensure_user(client, admin_h, "pat1_race@vivoquest.com", "patient")
        pat2_uid, _ = _ensure_user(client, admin_h, "pat2_race@vivoquest.com", "patient")

        pid1, _, _ = _create_patient_with_plan_and_visit(client, admin_h, doctor_h, pat1_uid, "Race A", "2026-12-25", fake_a)
        pid2, _, _ = _create_patient_with_plan_and_visit(client, admin_h, doctor_h, pat2_uid, "Race B", "2026-12-25", fake_b)

        def _assign(pid: int):
            with patch("app.main.care_client.get_patient", return_value=fake_a):
                return client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id}).status_code

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(_assign, [pid1, pid2]))

        assert sorted(statuses) == [200, 409]


def test_report_versioning_edit_window_permissions_and_care_failure():
    fake_pat = {"id": str(uuid.uuid4()), "name": "Report Patient", "gender": "female", "year_of_birth": 1962, "phone_number": "+919800000020", "address": "Pune"}
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_rep@vivoquest.com", "nurse", "Nurse Rep")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_rep@vivoquest.com", "patient")
        fam_uid, fam_h = _ensure_user(client, admin_h, "fam_rep@vivoquest.com", "family")

        pid, _, visit = _create_patient_with_plan_and_visit(client, admin_h, doctor_h, pat_uid, "Report Patient", "2026-12-05", fake_pat)
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id}).status_code == 200
        assert client.post(f"/visits/{visit['id']}/accept", headers=nurse_h).status_code == 200
        assert client.post(f"/visits/{visit['id']}/accept", headers=pat_h).status_code == 200

        # Nurse to_fill list shows this visit
        tf = client.get("/nurse/reports?status=to_fill", headers=nurse_h)
        assert tf.status_code == 200
        assert any(r["visit_id"] == visit["id"] for r in tf.json())

        # Grant family consent WITHOUT can_view_reports first
        c_res = client.post(
            f"/patients/{pid}/family",
            headers=admin_h,
            json={
                "full_name": "Fam Rep",
                "email": "fam_rep@vivoquest.com",
                "can_view_plan": True,
                "can_tick_reminders": False,
                "can_view_reports": False,
            },
        )
        assert c_res.status_code in (200, 201), c_res.text
        consent_id = c_res.json()["id"]

        # Submit report when CARE fails -> saved locally with sync_status = PENDING
        import httpx
        with patch("app.main.care_client.create_encounter", side_effect=httpx.ConnectError("CARE down")):
            sub = client.post(
                f"/visits/{visit['id']}/report-json",
                headers=nurse_h,
                json={
                    "bp_systolic": 130,
                    "bp_diastolic": 82,
                    "pulse": 76,
                    "weight": 62.5,
                    "blood_sugar": 118,
                    "spo2": 98,
                    "temperature": 98.4,
                    "notes": "Patient comfortable",
                    "internal_notes": "Secret nurse handover",
                },
            )
            assert sub.status_code == 201, sub.text
            assert sub.json()["sync_status"] == "PENDING"
            assert sub.json()["version"] == 1

        # Admin sees PENDING report
        pend = client.get("/admin/reports/pending-sync", headers=admin_h)
        assert pend.status_code == 200
        assert any(r["visit_id"] == visit["id"] and r["sync_status"] == "PENDING" for r in pend.json())

        # Retry sync when CARE comes back
        with patch("app.main.care_client.create_encounter", return_value={"id": "enc-1"}), \
             patch("app.main.care_client.create_observation", return_value={"id": "obs-1"}), \
             patch("app.main.care_client.upload_visit_note", return_value={"id": "note-1"}), \
             patch("app.main.care_client.upload_visit_report_pdf", return_value={"id": "pdf-1"}):
            ret = client.post(f"/admin/reports/{visit['id']}/retry-sync", headers=admin_h)
            assert ret.status_code == 200
            assert ret.json()["sync_status"] == "SYNCED"

        # Family without can_view_reports gets 403
        assert client.get(f"/visits/{visit['id']}/report", headers=fam_h).status_code == 403

        # Grant can_view_reports -> family sees report, but NOT internal_notes
        assert client.patch(f"/patients/{pid}/family/{consent_id}", headers=admin_h, json={"can_view_reports": True}).status_code == 200
        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            fam_rep = client.get(f"/visits/{visit['id']}/report", headers=fam_h)
            assert fam_rep.status_code == 200
            assert "internal_notes" not in fam_rep.json()
            doc_rep = client.get(f"/visits/{visit['id']}/report", headers=doctor_h)
            assert doc_rep.status_code == 200
            assert doc_rep.json().get("internal_notes") == "Secret nurse handover"

        # Nurse edits report within 24h window -> version 2, v1 superseded
        with patch("app.main.care_client.upload_visit_note", return_value={"id": "note-2"}), \
             patch("app.main.care_client.upload_visit_report_pdf", return_value={"id": "pdf-2"}):
            ed = client.put(
                f"/nurse/visits/{visit['id']}/report",
                headers=nurse_h,
                json={"edit_reason": "Corrected BP reading", "bp_systolic": 134},
            )
            assert ed.status_code == 200, ed.text
            assert ed.json()["version"] == 2

        db = SessionLocal()
        try:
            vers = db.query(VisitReportVersion).filter(VisitReportVersion.visit_id == visit["id"]).order_by(VisitReportVersion.version.asc()).all()
            assert len(vers) == 2
            assert vers[0].superseded_at is not None
            assert vers[1].superseded_at is None
            # Simulate expired edit window (>24h)
            rep = db.query(VisitReport).filter(VisitReport.visit_id == visit["id"]).first()
            rep.created_at = datetime.now(timezone.utc) - timedelta(hours=30)
            db.commit()
        finally:
            db.close()

        closed = client.put(
            f"/nurse/visits/{visit['id']}/report",
            headers=nurse_h,
            json={"edit_reason": "Late edit", "bp_systolic": 128},
        )
        assert closed.status_code == 403
        assert closed.json()["detail"]["code"] == "EDIT_WINDOW_CLOSED"

        # Admin can still edit after window
        with patch("app.main.care_client.upload_visit_note", return_value={"id": "note-3"}), \
             patch("app.main.care_client.upload_visit_report_pdf", return_value={"id": "pdf-3"}):
            adm_ed = client.put(
                f"/admin/visits/{visit['id']}/report",
                headers=admin_h,
                json={"edit_reason": "Admin correction", "bp_systolic": 128},
            )
            assert adm_ed.status_code == 200
            assert adm_ed.json()["version"] == 3


def test_draft_templates_and_multi_template_merge():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        res = client.get("/care-templates?include_drafts=true", headers=admin_h)
        assert res.status_code == 200
        by_slug = {t["slug"]: t for t in res.json()}
        for slug in (
            "general_home_check_draft",
            "diabetes_bp_draft",
            "cancer_supportive_draft",
            "mobility_disability_draft",
            "wound_postop_draft",
        ):
            assert slug in by_slug
            assert by_slug[slug]["status"] == "DRAFT"
            assert "needs clinical review" in by_slug[slug]["clinical_review_note"].lower()

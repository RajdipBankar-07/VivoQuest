import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import AuditLog, CarePlan, Patient, Visit, VisitReport


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str | None = None):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={"email": email, "full_name": full_name or role, "password": "User123!", "role": role, **({"work_phone": "+919800000001"} if role == "nurse" else {})},
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_checkins_care_requests_and_visit_summary_rbac():
    fake_p1 = {"id": str(uuid.uuid4()), "name": "Checkin P1", "gender": "female", "year_of_birth": 1968, "phone_number": "+919800000001", "address": "Pune"}
    fake_p2 = {"id": str(uuid.uuid4()), "name": "Checkin P2", "gender": "male", "year_of_birth": 1972, "phone_number": "+919800000002", "address": "Pune"}
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doc1_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        _, doc2_h = _ensure_user(client, admin_h, "doc2_rbac@vivoquest.com", "doctor", "Doctor Two")
        nurse1_id, nurse1_h = _ensure_user(client, admin_h, "nurse1_rbac@vivoquest.com", "nurse", "Nurse One")
        nurse2_id, nurse2_h = _ensure_user(client, admin_h, "nurse2_rbac@vivoquest.com", "nurse", "Nurse Two")
        pat1_uid, pat1_h = _ensure_user(client, admin_h, "pat1_rbac@vivoquest.com", "patient", "Patient One")
        pat2_uid, pat2_h = _ensure_user(client, admin_h, "pat2_rbac@vivoquest.com", "patient", "Patient Two")

        with patch("app.main.care_client.create_patient", side_effect=[fake_p1, fake_p2]):
            p1_id = client.post("/admin/patients", headers=admin_h, json={"name": "Checkin P1", "age": 58, "sex": "female", "phone": "+919800000001", "address": "Pune"}).json()["id"]
            p2_id = client.post("/admin/patients", headers=admin_h, json={"name": "Checkin P2", "age": 54, "sex": "male", "phone": "+919800000002", "address": "Pune"}).json()["id"]

        client.post(f"/admin/patients/{p1_id}/link-user", headers=admin_h, json={"user_id": pat1_uid})
        client.post(f"/admin/patients/{p2_id}/link-user", headers=admin_h, json={"user_id": pat2_uid})

        # Assign nurse1 to p1 directly
        db = SessionLocal()
        try:
            p1_row = db.query(Patient).filter(Patient.id == p1_id).first()
            p1_row.assigned_nurse_id = nurse1_id
            db.commit()
        finally:
            db.close()

        # Grant family consent to fam1 for p1
        inv = client.post(
            f"/patients/{p1_id}/family",
            headers=pat1_h,
            json={"full_name": "Family One", "email": "fam1_rbac@vivoquest.com"},
        )
        assert inv.status_code == 201
        fam1_h = _login_headers(client, "fam1_rbac@vivoquest.com", inv.json()["temporary_password"])

        # Doctor1 approves a care plan for p1 so doc1 is assigned, doc2 is NOT assigned
        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            f1_id = client.post(f"/patients/{p1_id}/files", headers=admin_h, files={"file": ("d.pdf", sample_pdf, "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan_id = client.post(f"/patients/{p1_id}/files/{f1_id}/draft-plan", headers=admin_h).json()["id"]
        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            app_res = client.post(f"/doctor/plans/{plan_id}/approve", headers=doc1_h)
            assert app_res.status_code == 200

        # ------------------------------------------------------------------
        # 1. Daily check-ins + keyword detection + upsert + RBAC
        # ------------------------------------------------------------------
        c1 = client.post(
            "/patient/checkins",
            headers=pat1_h,
            json={
                "mood": "OKAY",
                "symptoms": [],
                "note": "Feeling fine today",
                "input_method": "TYPED",
            },
        )
        assert c1.status_code == 200
        assert c1.json()["alert_level"] == "NONE"

        # Same-day upsert with Marathi/English keywords triggers ADVISE_DOCTOR + nurse notification
        c2 = client.post(
            "/patient/checkins",
            headers=pat1_h,
            json={
                "mood": "NOT_WELL",
                "symptoms": ["ताप", "dizzy"],
                "note": "Mild छातीत दुखणे since morning",
                "input_method": "VOICE",
            },
        )
        assert c2.status_code == 200
        d2 = c2.json()
        assert d2["id"] == c1.json()["id"]  # upserted same day
        assert d2["alert_level"] == "ADVISE_DOCTOR"
        assert "ताप" in d2["alert_keywords"]
        assert "dizzy" in d2["alert_keywords"]
        assert "छातीत दुखणे" in d2["alert_keywords"]
        assert "does not diagnose" in d2["advice_message"].lower()

        # Assigned nurse notified
        n1_notifs = client.get("/notifications", headers=nurse1_h).json()
        assert any("Patient reported:" in n["text"] for n in n1_notifs)

        # Patient 1 sees own check-in (only 1 row due to same-day upsert)
        p1_list = client.get("/patient/checkins?days=14", headers=pat1_h)
        assert p1_list.status_code == 200
        assert len(p1_list.json()) == 1

        # RBAC: Patient 2 cannot see Patient 1's check-ins
        p2_list = client.get("/patient/checkins?days=14", headers=pat2_h)
        assert p2_list.status_code == 200
        assert p2_list.json() == []
        assert client.get(f"/nurse/patients/{p1_id}/checkins", headers=pat2_h).status_code == 403
        assert client.get(f"/doctor/patients/{p1_id}/checkins", headers=pat2_h).status_code == 403

        # RBAC: Family cannot read check-ins (not permitted)
        assert client.get("/patient/checkins", headers=fam1_h).status_code == 403
        assert client.get(f"/nurse/patients/{p1_id}/checkins", headers=fam1_h).status_code == 403
        assert client.get(f"/doctor/patients/{p1_id}/checkins", headers=fam1_h).status_code == 403

        # RBAC: Assigned nurse/doctor allowed; unassigned nurse/doctor get 403
        assert len(client.get(f"/nurse/patients/{p1_id}/checkins", headers=nurse1_h).json()) == 1
        assert client.get(f"/nurse/patients/{p1_id}/checkins", headers=nurse2_h).status_code == 403
        assert len(client.get(f"/doctor/patients/{p1_id}/checkins", headers=doc1_h).json()) == 1
        assert client.get(f"/doctor/patients/{p1_id}/checkins", headers=doc2_h).status_code == 403

        # ------------------------------------------------------------------
        # 2. Extra care requests + notifications + audit_log + RBAC
        # ------------------------------------------------------------------
        req1 = client.post(
            "/patient/care-requests",
            headers=pat1_h,
            json={
                "care_type": "FULL_DAY",
                "start_date": "2026-12-10",
                "duration_text": "2 days",
                "note": "Need post-op assistance",
            },
        )
        assert req1.status_code == 201
        req1_data = req1.json()
        assert req1_data["status"] == "REQUESTED"
        assert "price" not in req1_data

        # Admin notified
        adm_notifs = client.get("/notifications", headers=admin_h).json()
        assert any(f"#{req1_data['id']}" in n["text"] for n in adm_notifs)

        # Patient 2 cannot cancel Patient 1's request; non-admin cannot list/update admin care requests
        assert client.patch(f"/patient/care-requests/{req1_data['id']}/cancel", headers=pat2_h).status_code == 403
        assert client.get("/admin/care-requests", headers=pat1_h).status_code == 403
        assert client.patch(f"/admin/care-requests/{req1_data['id']}", headers=pat1_h, json={"status": "NOT_AVAILABLE", "admin_message": "x"}).status_code == 403

        # Patient cancels while REQUESTED
        can1 = client.patch(f"/patient/care-requests/{req1_data['id']}/cancel", headers=pat1_h)
        assert can1.status_code == 200
        assert can1.json()["status"] == "CANCELLED"

        # New request assigned by admin to nurse2 (different from visit/assigned nurse1)
        req2 = client.post(
            "/patient/care-requests",
            headers=pat1_h,
            json={
                "care_type": "FEW_HOURS",
                "start_date": "2026-12-12",
                "duration_text": "4 hours",
                "note": "Evening support",
            },
        )
        assert req2.status_code == 201
        req2_id = req2.json()["id"]

        asgn = client.patch(
            f"/admin/care-requests/{req2_id}",
            headers=admin_h,
            json={"status": "ASSIGNED", "assigned_nurse_id": nurse2_id, "admin_message": "Confirmed for 4 hours"},
        )
        assert asgn.status_code == 200
        assert asgn.json()["status"] == "ASSIGNED"
        assert asgn.json()["assigned_nurse_id"] == nurse2_id
        assert "price" not in asgn.json()

        # Cannot cancel once ASSIGNED
        assert client.patch(f"/patient/care-requests/{req2_id}/cancel", headers=pat1_h).status_code == 400

        # Patient notified on status change
        p1_notifs = client.get("/notifications", headers=pat1_h).json()
        assert any(f"#{req2_id}" in n["text"] and "assigned" in n["text"].lower() for n in p1_notifs)

        # Admin marks a 3rd request NOT_AVAILABLE
        req3_id = client.post(
            "/patient/care-requests",
            headers=pat1_h,
            json={"care_type": "BED_CARE", "start_date": "2026-12-15", "duration_text": "1 day", "note": ""},
        ).json()["id"]
        unavail = client.patch(
            f"/admin/care-requests/{req3_id}",
            headers=admin_h,
            json={"status": "NOT_AVAILABLE", "admin_message": "No bed-care nurse free on Dec 15"},
        )
        assert unavail.status_code == 200
        assert unavail.json()["status"] == "NOT_AVAILABLE"

        # Verify audit_log entries exist
        db = SessionLocal()
        try:
            actions = {a.action for a in db.query(AuditLog).all()}
            assert "patient_checkin_upsert" in actions
            assert "care_request_created" in actions
            assert "care_request_cancelled" in actions
            assert "care_request_updated" in actions
        finally:
            db.close()

        # ------------------------------------------------------------------
        # 3. Latest visit summary: vitals + doctor-configured out_of_range, no CARE URLs / nurse notes
        # ------------------------------------------------------------------
        db = SessionLocal()
        try:
            comp_visit = Visit(
                patient_id=p1_id,
                plan_id=plan_id,
                nurse_id=nurse1_id,
                visit_date="2026-12-04",
                visit_time="10:00 AM",
                status="COMPLETED",
                nurse_accepted=True,
                patient_accepted=True,
            )
            db.add(comp_visit)
            db.flush()
            db.add(
                VisitReport(
                    visit_id=comp_visit.id,
                    care_encounter_id="enc-secret-123",
                    care_observation_ids='["obs-1", "obs-2"]',
                    care_photo_ids='["photo-1"]',
                    care_note_id="note-secret-123",
                    submitted_by=nurse1_id,
                )
            )
            db.commit()
        finally:
            db.close()

        fake_obs = [
            {"main_code": {"display": "Body temperature"}, "value": {"value": "90.6", "unit": {"display": "°F", "code": "[degF]"}}},
            {"main_code": {"display": "Heart rate"}, "value": {"value": "76", "unit": {"display": "bpm", "code": "bpm"}}},
        ]
        fake_note = "NOTE: Internal nurse-only handover note\nANS|wound_clean|Wound clean: Yes"
        with (
            patch("app.main.care_client.get_observations", return_value=fake_obs),
            patch("app.main.care_client.get_visit_note_text", return_value=fake_note),
        ):
            sum_res = client.get("/patient/visit-summary/latest", headers=pat1_h)
            assert sum_res.status_code == 200
            sdata = sum_res.json()
            assert sdata["visit"]["visit_date"] == "2026-12-04"
            assert len(sdata["vitals"]) == 2
            temp_v = next(v for v in sdata["vitals"] if "temperature" in v["name"].lower())
            pulse_v = next(v for v in sdata["vitals"] if "pulse" in v["name"].lower())
            assert temp_v["out_of_range"] is True
            assert pulse_v["out_of_range"] is False
            # Never expose CARE URLs, CARE IDs, or nurse-internal notes
            raw_dump = str(sdata)
            assert "Internal nurse-only handover note" not in raw_dump
            assert "enc-secret-123" not in raw_dump
            assert "note-secret-123" not in raw_dump
            assert "notes" not in sdata

        # Family cannot access patient-only visit-summary endpoint
        assert client.get("/patient/visit-summary/latest", headers=fam1_h).status_code == 403

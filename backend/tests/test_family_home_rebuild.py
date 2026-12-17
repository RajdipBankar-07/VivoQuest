import json
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import FamilyConsent, Patient, PatientCheckin, Reminder, User, Visit, VisitReport


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str, do_login: bool = True):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": full_name,
            "password": "User123!",
            "role": role,
            **({"work_phone": "+919800000099"} if role == "nurse" else {}),
        },
    )
    if not do_login:
        return res.json()["id"], {}
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_family_home_latest_report_alerts_readings_prn_and_toggles():
    suffix = uuid.uuid4().hex[:6]
    fake_care_pat = {
        "id": str(uuid.uuid4()),
        "name": "Asha Test Patient",
        "gender": "female",
        "year_of_birth": 1968,
        "phone_number": "+919876543210",
        "address": "BLR",
    }

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_fh_{suffix}@vivoquest.com", "patient", "Asha Test Patient")
        fam_email = f"fam_fh_{suffix}@vivoquest.com"
        fam_uid, _ = _ensure_user(client, admin_h, fam_email, "family", "Rajdip Family", do_login=False)
        nurse_uid, _ = _ensure_user(client, admin_h, f"nurse_fh_{suffix}@vivoquest.com", "nurse", "Priya")

        with patch("app.main.care_client.create_patient", return_value=fake_care_pat):
            p_res = client.post(
                "/admin/patients",
                headers=admin_h,
                json={
                    "name": "Asha Test Patient",
                    "age": 58,
                    "sex": "female",
                    "phone": "+919876543210",
                    "address": "BLR",
                },
            )
            assert p_res.status_code == 201
            patient_id = p_res.json()["id"]

        client.post(f"/admin/patients/{patient_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

        db = SessionLocal()
        try:
            pat = db.query(Patient).filter(Patient.id == patient_id).first()
            pat.assigned_nurse_id = nurse_uid

            consent = FamilyConsent(
                patient_id=patient_id,
                family_user_id=fam_uid,
                granted_by_user_id=pat_uid,
                can_view_plan=True,
                can_tick_reminders=False,
                can_view_visits=True,
                can_view_care_plan=True,
                can_view_medication_records=True,
                can_view_reports=True,
                can_view_checkins=True,
                is_active=True,
            )
            db.add(consent)

            # Older completed report with abnormal temperature (90.6 F)
            v1 = Visit(
                patient_id=patient_id,
                nurse_id=nurse_uid,
                visit_date="2026-12-05",
                visit_time="10:00 AM",
                status="COMPLETED",
                nurse_accepted=True,
                patient_accepted=True,
            )
            db.add(v1)
            db.flush()
            r1_snap = {
                "visit_id": v1.id,
                "patient_id": patient_id,
                "visit_date": "2026-12-05",
                "visit_time": "10:00 AM",
                "temperature_unit": "F",
                "cleaned": {"bp_systolic": 160, "bp_diastolic": 100, "pulse": 120, "temperature": 90.6, "spo2": 97},
                "vitals": [
                    {"key": "bp", "name": "Blood pressure", "value": "160/100", "unit": "mmHg", "highlight": True},
                    {"key": "pulse", "name": "Pulse", "value": "120", "unit": "bpm", "highlight": True},
                    {"key": "spo2", "name": "Oxygen level (SpO2)", "value": "97", "unit": "%", "highlight": False},
                    {"key": "temperature", "name": "Body temperature", "value": "90.6", "unit": "°F", "highlight": True},
                ],
                "answers": [],
                "notes": "",
            }
            db.add(
                VisitReport(
                    visit_id=v1.id,
                    submitted_by=nurse_uid,
                    report_json=json.dumps(r1_snap),
                    created_at=datetime.now(timezone.utc) - timedelta(days=1),
                )
            )

            # Add PRN ("When needed") medicine + daily nutrition task
            db.add(
                Reminder(
                    patient_id=patient_id,
                    reminder_type="medicine",
                    title="Paracetamol",
                    dose="500 mg",
                    timing="When needed for fever",
                    time_of_day="When needed",
                    is_active=True,
                )
            )
            db.add(
                Reminder(
                    patient_id=patient_id,
                    reminder_type="nutrition",
                    title="Drink water regularly",
                    time_of_day="daily",
                    is_active=True,
                    last_done_date=datetime.now(timezone.utc).date().isoformat(),
                )
            )
            db.commit()
        finally:
            db.close()

        fam_h = _login_headers(client, fam_email, "User123!")

        with patch("app.main.care_client.get_patient", return_value=fake_care_pat):
            # 1. Check Family Home reads latest report alerts (naming patient) + readings (not "—") + PRN not missed
            res = client.get("/family/home", headers=fam_h)
            assert res.status_code == 200
            body = res.json()
            assert body["patient_gender"] == "Female"
            assert body["patient_age"] is not None
            assert body["care_circle"] == ["Asha", "Nurse Priya", "You"]
            assert len(body["urgent_alerts"]) >= 1
            assert any("Asha's" in a["title"] for a in body["urgent_alerts"])

            lr = body["latest_readings"]
            assert lr is not None
            assert lr["bp"] == "160/100"
            assert str(lr["pulse"]) == "120"
            assert str(lr["temperature"]) == "90.6"
            assert lr["is_abnormal"]["bp"] is True
            assert lr["is_abnormal"]["temperature"] is True

            # PRN medicine must never be MISSED or PENDING
            prn_meds = [m for m in body["medicines_today"] if m["title"] == "Paracetamol"]
            assert len(prn_meds) == 1
            assert prn_meds[0]["status"] == "AS_NEEDED"

            # Care plan today shows completed_by Asha
            assert body["care_plan_today"]["total"] >= 1
            nut = [it for it in body["care_plan_today"]["items"] if it["title"] == "Drink water regularly"]
            assert len(nut) == 1
            assert nut[0]["done_today"] is True
            assert nut[0]["completed_by"] == "Asha"

            # 2. Patient reports NOT_WELL -> appears in urgent_alerts; then WELL -> clears
            c_res = client.post("/patient/checkins", headers=pat_h, json={"mood": "NOT_WELL", "symptoms": ["Fever"]})
            assert c_res.status_code == 200
            body2 = client.get("/family/home", headers=fam_h).json()
            assert any("not feeling well" in a["title"].lower() for a in body2["urgent_alerts"])

            c_res2 = client.post("/patient/checkins", headers=pat_h, json={"mood": "GOOD", "symptoms": []})
            assert c_res2.status_code == 200
            body3 = client.get("/family/home", headers=fam_h).json()
            assert not any("not feeling well" in a["title"].lower() for a in body3["urgent_alerts"])

            # 3. Newer normal report supersedes old report alerts -> urgent_alerts becomes empty
            db = SessionLocal()
            try:
                v2 = Visit(
                    patient_id=patient_id,
                    nurse_id=nurse_uid,
                    visit_date="2026-12-06",
                    visit_time="10:00 AM",
                    status="COMPLETED",
                    nurse_accepted=True,
                    patient_accepted=True,
                )
                db.add(v2)
                db.flush()
                r2_snap = {
                    "visit_id": v2.id,
                    "patient_id": patient_id,
                    "visit_date": "2026-12-06",
                    "visit_time": "10:00 AM",
                    "temperature_unit": "F",
                    "cleaned": {"bp_systolic": 118, "bp_diastolic": 76, "pulse": 74, "temperature": 98.4, "spo2": 98},
                    "vitals": [
                        {"key": "bp", "name": "Blood pressure", "value": "118/76", "unit": "mmHg", "highlight": False},
                        {"key": "pulse", "name": "Pulse", "value": "74", "unit": "bpm", "highlight": False},
                        {"key": "spo2", "name": "Oxygen level (SpO2)", "value": "98", "unit": "%", "highlight": False},
                        {"key": "temperature", "name": "Body temperature", "value": "98.4", "unit": "°F", "highlight": False},
                    ],
                    "answers": [],
                    "notes": "",
                }
                db.add(VisitReport(visit_id=v2.id, submitted_by=nurse_uid, report_json=json.dumps(r2_snap)))
                db.commit()
            finally:
                db.close()

            body4 = client.get("/family/home", headers=fam_h).json()
            assert body4["urgent_alerts"] == []
            assert body4["latest_readings"]["bp"] == "118/76"

            # 4. Permission toggles enforced in backend
            db = SessionLocal()
            try:
                c_row = db.query(FamilyConsent).filter(FamilyConsent.family_user_id == fam_uid).first()
                c_row.can_view_visits = False
                c_row.can_view_care_plan = False
                c_row.can_view_plan = False
                c_row.can_view_medication_records = False
                c_row.can_view_reports = False
                c_row.can_view_checkins = False
                db.commit()
            finally:
                db.close()

            body5 = client.get("/family/home", headers=fam_h).json()
            assert body5["next_visit"] is None
            assert body5["medicines_today"] is None
            assert body5["care_plan_today"] is None
            assert body5["latest_readings"] is None

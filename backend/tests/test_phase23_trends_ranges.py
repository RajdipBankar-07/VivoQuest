import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import Visit, VisitReport


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str):
    payload: dict = {"email": email, "full_name": name, "password": "User123!", "role": role}
    if role == "nurse":
        payload["work_phone"] = "+919820000299"
    res = client.post("/admin/users", headers=admin_h, json=payload)
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login(client, email, "User123!")).json()["id"]
    )
    return uid, _login(client, email, "User123!")


def test_trends_normal_ranges_match_flagged_dots_and_visit_time_iso():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        tag = uuid.uuid4().hex[:6]

        n_id, _ = _ensure_user(client, admin_h, f"n_tr_{tag}@vivoquest.com", "nurse", f"Nurse Trends {tag}")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_tr_{tag}@vivoquest.com", "patient", "Pat Trends")
        _, fam_no_h = _ensure_user(client, admin_h, f"fam_no_tr_{tag}@vivoquest.com", "family", "Fam NoRep")
        _, fam_yes_h = _ensure_user(client, admin_h, f"fam_yes_tr_{tag}@vivoquest.com", "family", "Fam YesRep")

        with patch("app.main.care_client.create_patient", return_value={"id": str(uuid.uuid4()), "name": "Pat Trends"}):
            p_res = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Pat Trends", "age": 66, "sex": "female", "phone": "+919800003333", "address": "Mumbai"},
            )
            assert p_res.status_code == 201
            pid = p_res.json()["id"]

        assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200
        assert client.post(
            f"/patients/{pid}/family",
            headers=pat_h,
            json={"full_name": "Fam NoRep", "email": f"fam_no_tr_{tag}@vivoquest.com", "can_view_reports": False},
        ).status_code == 201
        assert client.post(
            f"/patients/{pid}/family",
            headers=pat_h,
            json={"full_name": "Fam YesRep", "email": f"fam_yes_tr_{tag}@vivoquest.com", "can_view_reports": True},
        ).status_code == 201

        today = datetime.now(timezone.utc).date().isoformat()
        future_date = (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat()
        with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
            fid = client.post(
                f"/patients/{pid}/files",
                headers=admin_h,
                files={"file": ("ds.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")},
            ).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(b"%PDF-1.4\n%%EOF\n", "application/pdf")):
            plan_id = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h).json()["id"]
        assert client.put(
            f"/doctor/plans/{plan_id}",
            headers=doctor_h,
            json={"visits": {"pattern": "custom", "dates": [today, future_date]}, "medicines": [], "nutrition_advice": [], "follow_up": {"date": future_date, "doctor": "Dr"}},
        ).status_code == 200
        with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
        vid = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()[0]["id"]

        measured_ts = datetime(2026, 12, 6, 9, 30, 0, tzinfo=timezone.utc)
        with SessionLocal() as db:
            v = db.query(Visit).filter(Visit.id == vid).first()
            v.nurse_id = n_id
            v.status = "COMPLETED"
            v.completed_at = measured_ts
            vr = VisitReport(
                visit_id=vid,
                care_encounter_id=f"enc-tr-{tag}",
                submitted_by=n_id,
                created_at=measured_ts,
            )
            db.add(vr)
            db.commit()

        # Doctor lowers bp_systolic max to 140 -> 150/80 must be flagged AND normal_ranges must show 90-140
        upd = client.put(
            "/clinical-thresholds/bp_systolic",
            headers=doctor_h,
            json={"min_value": 90.0, "max_value": 140.0, "urgent_min": 80.0, "urgent_max": 180.0, "delta_alert_threshold": 20.0},
        )
        assert upd.status_code == 200

        fake_obs = [
            {"main_code": {"display": "Blood pressure panel"}, "value": {"value": "150/80", "unit": {"display": "mmHg", "code": "mm[Hg]"}}},
            {"main_code": {"display": "Body temperature"}, "value": {"value": "98.6", "unit": {"display": "deg", "code": "[degF]"}}},
            {"main_code": {"display": "Body Weight"}, "value": {"value": "62", "unit": {"display": "kg", "code": "kg"}}},
        ]

        try:
            with patch("app.main.care_client.get_observations", return_value=fake_obs):
                assert client.get(f"/patients/{pid}/trends", headers=fam_no_h).status_code == 403
                fam_res = client.get(f"/patients/{pid}/trends", headers=fam_yes_h)
                assert fam_res.status_code == 200

                pat_res = client.get(f"/patients/{pid}/trends", headers=pat_h)
                assert pat_res.status_code == 200
                data = pat_res.json()

                assert "normal_ranges" in data
                nr = data["normal_ranges"]
                assert nr["bp_systolic"] == {"min": 90.0, "max": 140.0, "unit": "mmHg"}
                assert nr["temp_num"]["unit"] == "°F"
                assert "weight_num" not in nr

                pt = data["points"][0]
                assert pt["visit_time"] == measured_ts.isoformat()
                assert "Blood pressure" in pt["alerts"]
                assert "Body temperature" not in pt["alerts"]
        finally:
            # Restore default bp_systolic max (120) so other tests are unaffected
            client.put(
                "/clinical-thresholds/bp_systolic",
                headers=doctor_h,
                json={"min_value": 90.0, "max_value": 120.0, "urgent_min": 80.0, "urgent_max": 180.0, "delta_alert_threshold": 20.0},
            )

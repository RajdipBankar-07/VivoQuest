import uuid
from datetime import datetime, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": full_name,
            "password": "User123!",
            "role": role,
            **({"work_phone": "+919800000111"} if role == "nurse" else {}),
        },
    )
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_stage2_family_home_gating_two_accept_and_finish_status():
    fake_p = {"id": str(uuid.uuid4()), "name": "Stage2 Pat", "gender": "female", "year_of_birth": 1965, "phone_number": "+919876512345", "address": "BLR"}
    fake_file = {"id": str(uuid.uuid4())}
    fake_doc = {"id": str(uuid.uuid4())}
    fake_enc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"
    sample_jpg = b"\xff\xd8\xff\xe0\x00\x10JFIF"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_s2@vivoquest.com", "nurse", "Nurse S2")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_s2@vivoquest.com", "patient", "Pat S2")

        with patch("app.main.care_client.create_patient", return_value=fake_p):
            pid = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Stage2 Pat", "age": 61, "sex": "female", "phone": "+919876512345", "address": "BLR"},
            ).json()["id"]
        client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid})

        with patch("app.main.care_client.upload_discharge_summary", return_value=fake_file):
            fid = client.post(f"/patients/{pid}/files", headers=admin_h, files={"file": ("d.pdf", sample_pdf, "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")):
            plan_id = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h).json()["id"]
        with patch("app.main.care_client.upload_approved_plan", return_value=fake_doc):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200

        visits = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()
        client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id})
        v1_id = visits[0]["id"]
        v2_id = visits[1]["id"]

        # Invite family with all toggles OFF initially
        fam_email = f"fam_s2_{uuid.uuid4().hex[:6]}@vivoquest.com"
        inv = client.post(
            "/patient/family/invite",
            headers=pat_h,
            json={"full_name": "Riya Daughter", "email": fam_email, "relation": "Daughter"},
        )
        assert inv.status_code == 201
        cid = inv.json()["id"]
        acc_inv = client.post(
            "/family/accept-invite",
            json={"invite_token": inv.json()["invite_token"], "new_password": "Password123!"},
        )
        assert acc_inv.status_code == 200
        fam_h = {"Authorization": f"Bearer {acc_inv.json()['access_token']}"}

        # 1. With all toggles OFF: visits=403, accept/propose=403, reminders=403, plans=403
        assert client.get("/visits", headers=fam_h).status_code == 403
        assert client.post(f"/visits/{v1_id}/accept", headers=fam_h).status_code == 403
        assert client.post(
            f"/visits/{v1_id}/propose-time",
            headers=fam_h,
            json={"visit_date": "2026-12-22", "visit_time": "11:00 AM", "reason": "Busy"},
        ).status_code == 403
        assert client.get("/reminders", headers=fam_h).status_code == 403
        assert client.get(f"/patients/{pid}/plans", headers=fam_h).status_code == 403

        home0 = client.get("/family/home", headers=fam_h).json()
        assert home0["next_visit"] is None
        assert home0["medicines_today"] is None
        assert home0["latest_readings"] is None

        # 2. Enable Visits & Medicines; family still CANNOT mark reminder done (403)
        client.patch(
            f"/patients/{pid}/family/{cid}",
            headers=pat_h,
            json={"can_view_visits": True, "can_view_medication_records": True},
        )
        rems = client.get("/reminders", headers=fam_h).json()
        assert len(rems) > 0
        assert client.post(f"/reminders/{rems[0]['id']}/done", headers=fam_h).status_code == 403

        # 3. Two people accepting: Nurse proposes, Family accepts first, Patient gets 409 "Already accepted by Riya Daughter"
        client.post(f"/visits/{v1_id}/accept", headers=nurse_h)
        fam_acc = client.post(f"/visits/{v1_id}/accept", headers=fam_h, json={"proposal_version": 0})
        assert fam_acc.status_code == 200
        assert fam_acc.json()["accepted_by_name"] == "Riya Daughter"

        pat_acc = client.post(f"/visits/{v1_id}/accept", headers=pat_h, json={"proposal_version": 0})
        assert pat_acc.status_code == 409
        assert "Already accepted by Riya Daughter" in pat_acc.json()["detail"]

        # Reopening visits preserves accepted_by_name
        v_list = client.get("/visits", headers=pat_h).json()
        v1_reopened = next(x for x in v_list if x["id"] == v1_id)
        assert v1_reopened["accepted_by_name"] == "Riya Daughter"

        # 4. Nurse arrive + finish does NOT mark visit COMPLETED; status stays CONFIRMED until report submitted
        today_str = datetime.now(timezone.utc).date().isoformat()
        client.post(
            f"/visits/{v2_id}/propose-time",
            headers=nurse_h,
            json={"visit_date": today_str, "visit_time": "10:00 AM", "reason": "Today"},
        )
        client.post(f"/visits/{v2_id}/accept", headers=pat_h, json={"proposal_version": 1})
        frozen_dt = datetime.fromisoformat(f"{today_str}T04:45:00+00:00")
        with patch("app.main.datetime") as mock_dt:
            mock_dt.now.return_value = frozen_dt
            mock_dt.side_effect = lambda *a, **kw: datetime(*a, **kw)
            mock_dt.strptime = datetime.strptime
            mock_dt.fromisoformat = datetime.fromisoformat
            assert client.post(f"/nurse/visits/{v2_id}/arrive", headers=nurse_h, json={}).status_code == 200
            fin = client.post(f"/nurse/visits/{v2_id}/finish", headers=nurse_h, json={})
        assert fin.status_code == 200
        v2_after_fin = next(x for x in client.get("/visits", headers=fam_h).json() if x["id"] == v2_id)
        assert v2_after_fin["status"] == "CONFIRMED"
        assert v2_after_fin["finished_at"] is not None
        assert v2_after_fin["arrived_at"] is not None

        # 5. Report submitted -> status becomes COMPLETED; family with can_view_reports=False gets 403 on report & PDF
        with (
            patch("app.main.care_client.create_encounter", return_value=fake_enc),
            patch("app.main.care_client.create_observation", side_effect=[{"id": str(uuid.uuid4())} for _ in range(6)]),
            patch("app.main.care_client.upload_visit_photo", return_value={"id": str(uuid.uuid4())}),
            patch("app.main.care_client.upload_visit_note", return_value={"id": str(uuid.uuid4())}),
        ):
            rep = client.post(
                f"/visits/{v2_id}/report",
                headers=nurse_h,
                data={"bp_systolic": "120", "bp_diastolic": "80", "pulse": "74", "weight": "60", "blood_sugar": "105", "spo2": "99", "temperature": "98.4", "notes": "All good"},
                files=[("photos", ("p.jpg", sample_jpg, "image/jpeg"))],
            )
            assert rep.status_code == 201

        assert client.get(f"/visits/{v2_id}/report", headers=fam_h).status_code == 403
        assert client.get(f"/visits/{v2_id}/report/pdf", headers=fam_h).status_code == 403

        # Enable can_view_reports -> 200
        client.patch(f"/patients/{pid}/family/{cid}", headers=pat_h, json={"can_view_reports": True})
        with (
            patch("app.main.care_client.get_observations", return_value=[]),
            patch("app.main.care_client.get_visit_note_text", return_value="All good"),
        ):
            assert client.get(f"/visits/{v2_id}/report", headers=fam_h).status_code == 200
            assert client.get(f"/visits/{v2_id}/report/pdf", headers=fam_h).status_code == 200

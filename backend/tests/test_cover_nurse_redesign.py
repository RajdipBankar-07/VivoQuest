"""End-to-end tests for the redesigned Ask a cover nurse flow & permissions."""

from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import uuid

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import CoverRequest, Notification, Patient, Visit, VisitReport
from app.schedule_util import IST


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str) -> tuple[int, dict[str, str]]:
    r = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "password": "Password123!",
            "full_name": name,
            "role": role,
            **({"work_phone": "+919800000001"} if role == "nurse" else {}),
        },
    )
    h = _login(client, email, "Password123!")
    if r.status_code == 201:
        uid = r.json()["id"]
    else:
        uid = client.get("/auth/me", headers=h).json()["id"]
    return uid, h


def test_cover_nurse_full_flow_and_permissions():
    tag = uuid.uuid4().hex[:6]
    fake_pat = {
        "id": str(uuid.uuid4()),
        "name": f"Kiran Desai {tag}",
        "gender": "male",
        "year_of_birth": 1960,
        "phone_number": "+919811112222",
        "address": "Bandra West, Mumbai",
    }
    d1 = (datetime.now(IST).date() + timedelta(days=1)).isoformat()
    d2 = (datetime.now(IST).date() + timedelta(days=2)).isoformat()

    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")

        n_req_id, n_req_h = _ensure_user(client, admin_h, f"req_{tag}@vivoquest.com", "nurse", "Nurse Priya")
        n_asha_id, n_asha_h = _ensure_user(client, admin_h, f"asha_{tag}@vivoquest.com", "nurse", "Nurse Asha")
        n_bhay_id, _ = _ensure_user(client, admin_h, f"bhay_{tag}@vivoquest.com", "nurse", "Nurse Meera")
        n_busy_id, _ = _ensure_user(client, admin_h, f"busy_{tag}@vivoquest.com", "nurse", "Nurse Busy")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_{tag}@vivoquest.com", "patient", fake_pat["name"])

        for nid, city, phone in [
            (n_req_id, "Mumbai", "+919800011111"),
            (n_asha_id, "Mumbai", "8788392625"),
            (n_bhay_id, "Bhayandar", "+919800022222"),
            (n_busy_id, "Mumbai", "+919800033333"),
        ]:
            assert client.put(
                f"/admin/nurses/{nid}/profile",
                headers=admin_h,
                json={
                    "city": city,
                    "service_zones": ["Bandra"],
                    "skills": ["general"],
                    "languages": ["English", "Marathi"],
                    "max_visits_per_day": 6,
                    "is_active": True,
                    "work_phone": phone,
                },
            ).status_code == 200

        with patch("app.main.care_client.create_patient", return_value=fake_pat):
            p = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": fake_pat["name"], "age": 65, "sex": "male", "phone": "+919811112222", "address": "Bandra West, Mumbai"},
            )
            assert p.status_code == 201
            pid = p.json()["id"]
        assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200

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
            json={"visits": {"pattern": "two", "dates": [d1, d2]}, "medicines": [], "nutrition_advice": [], "follow_up": {"date": d2, "doctor": "Dr. Rep"}},
        ).status_code == 200
        with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
        created_visits = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()
        v1 = created_visits[0]
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n_req_id}).status_code == 200

        # Give n_busy an overlapping visit at 10:30 AM on d1 (within 1h travel margin)
        with SessionLocal() as db:
            db.add(
                Visit(
                    patient_id=pid,
                    nurse_id=n_busy_id,
                    visit_date=d1,
                    visit_time="10:30 AM",
                    duration_minutes=60,
                    status="CONFIRMED",
                    priority="NORMAL",
                )
            )
            # Also add a prior VisitReport to verify GET /patients/{pid}/visit-form does NOT 500
            db.add(
                VisitReport(
                    visit_id=created_visits[1]["id"],
                    submitted_by=n_req_id,
                    report_json='{"answers": {"bp_systolic": 120}, "temperature_unit": "F"}',
                )
            )
            db.commit()

        # 1. Cover candidates: Asha (Mumbai) & Meera (Bhayandar) listed; Busy excluded
        cands_res = client.get(f"/nurse/visits/{v1['id']}/cover-candidates", headers=n_req_h)
        assert cands_res.status_code == 200, cands_res.text
        cand_ids = {c["nurse_id"] for c in cands_res.json()}
        assert n_asha_id in cand_ids
        assert n_bhay_id in cand_ids
        assert n_busy_id not in cand_ids

        # 2. Before acceptance: Asha cannot access patient chat or visit-form
        assert client.get(f"/messages?patient_id={pid}", headers=n_asha_h).status_code == 403
        assert client.get(f"/patients/{pid}/visit-form", headers=n_asha_h).status_code == 403

        # 3. Tap Message: opens/reuses thread per (nurse, visit)
        th_res = client.post(
            "/nurse/threads",
            headers=n_req_h,
            json={"other_nurse_id": n_asha_id, "visit_id": v1["id"]},
        )
        assert th_res.status_code == 200, th_res.text
        thread_id = th_res.json()["id"]

        # Assign visit to Nurse Asha -> attaches to existing thread + friendly date
        cr_res = client.post(
            f"/nurse/visits/{v1['id']}/cover-requests",
            headers=n_req_h,
            json={"candidate_nurse_id": n_asha_id, "note": ""},
        )
        assert cr_res.status_code == 201, cr_res.text
        cr_id = cr_res.json()["id"]

        msgs_res = client.get(f"/nurse/threads/{thread_id}/messages", headers=n_asha_h)
        assert msgs_res.status_code == 200, msgs_res.text
        th_meta = msgs_res.json()["thread"]
        assert th_meta["cover_request_id"] == cr_id
        assert th_meta["cover_request_created_at"] is not None
        assert th_meta["cover_request_expires_at"] is not None
        assert th_meta["server_now"] is not None
        c_dt = datetime.fromisoformat(th_meta["cover_request_created_at"])
        e_dt = datetime.fromisoformat(th_meta["cover_request_expires_at"])
        assert abs((e_dt - c_dt).total_seconds() - 3600) < 2
        first_txt = msgs_res.json()["messages"][0]["text"]
        assert "Cover request sent:" in first_txt
        assert "No free" not in first_txt
        assert fake_pat["name"] not in str(msgs_res.json())

        # Multilingual WhatsApp-style messaging (Marathi, Hindi, English)
        for txt in ["नमस्कार, मी उद्या येऊ शकते का?", "नमस्ते, क्या आप कल उपलब्ध हैं?", "Yes, I am available."]:
            m_res = client.post(f"/nurse/threads/{thread_id}/messages", headers=n_req_h, json={"text": txt})
            assert m_res.status_code == 201, m_res.text
            assert m_res.json()["text"] == txt

        # 4. Nurse Asha accepts -> gets patient details, visit-form works (no 500), patient & admin notified
        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            acc = client.post(f"/nurse/cover-requests/{cr_id}/accept", headers=n_asha_h)
            assert acc.status_code == 200, acc.text

            vf = client.get(f"/patients/{pid}/visit-form", headers=n_asha_h)
            assert vf.status_code == 200, vf.text
            assert client.get(f"/messages?patient_id={pid}", headers=n_asha_h).status_code == 200

        pat_notifs = client.get("/notifications", headers=pat_h).json()
        assert any("Nurse will visit you on" in n["text"] or "Asha will visit you on" in n["text"] for n in pat_notifs)
        admin_notifs = client.get("/notifications", headers=admin_h).json()
        assert any("covered by Nurse Asha" in n["text"] for n in admin_notifs)

        # 5. Cancel request test on v2 (create + cancel)
        v2 = created_visits[1]
        cr2 = client.post(
            f"/nurse/visits/{v2['id']}/cover-requests",
            headers=n_req_h,
            json={"candidate_nurse_id": n_bhay_id, "note": ""},
        )
        assert cr2.status_code == 201, cr2.text
        cancel_res = client.post(f"/nurse/cover-requests/{cr2.json()['id']}/cancel", headers=n_req_h)
        assert cancel_res.status_code == 200, cancel_res.text
        assert cancel_res.json()["status"] == "CANCELLED"

        # 6. Admin chat & Move visit to another day
        adm_msg = client.post(
            "/nurse/admin-chat",
            headers=n_req_h,
            json={"text": f"No cover nurse free on {d2}"},
        )
        assert adm_msg.status_code == 201, adm_msg.text
        adm_get = client.get("/nurse/admin-chat", headers=n_req_h)
        assert adm_get.status_code == 200
        assert len(adm_get.json()["messages"]) >= 1

        d3 = (datetime.now(IST).date() + timedelta(days=3)).isoformat()
        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            prop = client.post(
                f"/visits/{v2['id']}/propose-time",
                headers=n_req_h,
                json={"visit_date": d3, "visit_time": "11:00 AM", "reason": "No cover nurse free"},
            )
            assert prop.status_code == 200, prop.text
        admin_notifs2 = client.get("/notifications", headers=admin_h).json()
        assert any("moved Visit" in n["text"] for n in admin_notifs2)

        # 7. Delete one & multiple nurse conversations (per-user soft delete)
        th_b1 = client.post("/nurse/threads", headers=n_req_h, json={"other_nurse_id": n_bhay_id, "visit_id": v2["id"]})
        assert th_b1.status_code == 200
        th_b1_id = th_b1.json()["id"]

        # Delete thread_id & th_b1_id for requester
        del_res = client.post("/nurse/threads/delete", headers=n_req_h, json={"thread_ids": [thread_id, th_b1_id]})
        assert del_res.status_code == 200, del_res.text
        assert set(del_res.json()["deleted_ids"]) == {thread_id, th_b1_id}

        # Requester no longer sees deleted threads
        req_threads = client.get("/nurse/threads", headers=n_req_h).json()
        req_tids = {t["id"] for t in req_threads}
        assert thread_id not in req_tids
        assert th_b1_id not in req_tids

        # Asha still sees her copy of thread_id
        asha_threads = client.get("/nurse/threads", headers=n_asha_h).json()
        assert any(t["id"] == thread_id for t in asha_threads)

        # 8. Expired cover request cannot be accepted
        with SessionLocal() as db:
            exp_cr = CoverRequest(
                visit_id=v2["id"],
                from_nurse=n_req_id,
                to_nurse=n_asha_id,
                status="PENDING",
                note="",
                created_at=datetime.now(timezone.utc) - timedelta(minutes=65),
                expires_at=datetime.now(timezone.utc) - timedelta(minutes=5),
            )
            db.add(exp_cr)
            db.commit()
            db.refresh(exp_cr)
            exp_id = exp_cr.id
        exp_acc = client.post(f"/nurse/cover-requests/{exp_id}/accept", headers=n_asha_h)
        assert exp_acc.status_code == 409

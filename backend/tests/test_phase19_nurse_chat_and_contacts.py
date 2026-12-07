import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import NURSE_CHAT_RATE_LIMIT_PER_MINUTE, app
from app.models import AuditLog, Notification, NurseProfile, Patient, Visit


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str, work_phone: str | None = None):
    payload: dict = {"email": email, "full_name": name, "password": "User123!", "role": role}
    if role == "nurse":
        payload["work_phone"] = work_phone or "+919820000001"
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json=payload,
    )
    if res.status_code == 201:
        uid = res.json()["id"]
    else:
        uid = client.get("/auth/me", headers=_login(client, email, "User123!")).json()["id"]
    return uid, _login(client, email, "User123!")


def _setup_visit_for_nurse(client: TestClient, admin_h: dict, doctor_h: dict, nurse_id: int, visit_date: str):
    fake_care_pat = {"id": str(uuid.uuid4()), "name": "Ramesh Kulkarni"}
    with patch("app.main.care_client.create_patient", return_value=fake_care_pat):
        p = client.post(
            "/admin/patients",
            headers=admin_h,
            json={
                "name": "Ramesh Kulkarni",
                "age": 70,
                "sex": "male",
                "phone": "+919822334455",
                "address": "Andheri West, Mumbai",
            },
        )
        assert p.status_code == 201, p.text
        pid = p.json()["id"]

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
    vid = v_res.json()[0]["id"]

    with SessionLocal() as db:
        pat = db.query(Patient).filter(Patient.id == pid).first()
        pat.service_zone = "400053"
        pat.city = "Mumbai"
        v = db.query(Visit).filter(Visit.id == vid).first()
        v.nurse_id = nurse_id
        v.visit_time = "10:00"
        v.duration_minutes = 60
        db.commit()
        return pid, v.id


def test_nurse_contact_fields_cover_candidates_incoming_and_chat():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        tag = uuid.uuid4().hex[:6]

        n1_id, n1_h = _ensure_user(client, admin_h, f"n1_{tag}@vivoquest.com", "nurse", f"Nurse Priya {tag}")
        n2_id, n2_h = _ensure_user(client, admin_h, f"n2_{tag}@vivoquest.com", "nurse", f"Nurse Asha {tag}")
        n3_id, n3_h = _ensure_user(client, admin_h, f"n3_{tag}@vivoquest.com", "nurse", f"Nurse OtherOrg {tag}")
        doc_id, doc_h = _ensure_user(client, admin_h, f"doc_{tag}@vivoquest.com", "doctor", f"Dr Mehta {tag}")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_{tag}@vivoquest.com", "patient", f"Pat {tag}")

        # 1. Nurse profile phone validation & admin profile update
        bad_phone = client.patch("/nurse/profile", headers=n1_h, json={"work_phone": "not-a-phone!!"})
        assert bad_phone.status_code == 422

        ok_n1 = client.patch(
            "/nurse/profile",
            headers=n1_h,
            json={"work_phone": "+91 98200 11111", "share_phone_with_colleagues": True},
        )
        assert ok_n1.status_code == 200, ok_n1.text
        assert ok_n1.json()["work_phone"] == "+919820011111"
        assert ok_n1.json()["share_phone_with_colleagues"] is True

        # Admin sets n2 profile with zone + phone + share=True, n3 in another org
        assert client.put(
            f"/admin/nurses/{n1_id}/profile",
            headers=admin_h,
            json={"service_zones": ["400053"], "city": "Mumbai", "skills": ["general"], "work_phone": "+91 98200 11111", "share_phone_with_colleagues": True},
        ).status_code == 200
        assert client.put(
            f"/admin/nurses/{n2_id}/profile",
            headers=admin_h,
            json={"service_zones": ["400053"], "city": "Mumbai", "skills": ["general"], "work_phone": "+91 98200 22222", "share_phone_with_colleagues": True},
        ).status_code == 200
        assert client.put(
            f"/admin/nurses/{n3_id}/profile",
            headers=admin_h,
            json={"service_zones": ["400053"], "city": "Mumbai", "skills": ["general"], "work_phone": "+91 98200 33333", "organization_id": f"org-{tag}"},
        ).status_code == 200

        admin_nurses = client.get("/admin/nurses", headers=admin_h)
        assert admin_nurses.status_code == 200
        n2_row = next(r for r in admin_nurses.json() if r["id"] == n2_id)
        assert n2_row["profile"]["work_phone"] == "+919820022222"
        assert n2_row["profile"]["share_phone_with_colleagues"] is True

        # 2. Cover candidates: display_name, phone (respects sharing), can_message, org isolation, no patient data
        visit_date = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%d")
        _pid, visit_id = _setup_visit_for_nurse(client, admin_h, doc_h, n1_id, visit_date)
        with SessionLocal() as db:
            from app.models import User as _User
            pat_obj = db.query(Patient).filter(Patient.id == _pid).first()
            pat_obj.patient_user_id = pat_uid
            pu = db.query(_User).filter(_User.id == pat_uid).first()
            pu.full_name = "Ramesh Kulkarni"
            pu.phone = "+919822334455"
            db.commit()

        # Non-nurses blocked
        assert client.get(f"/nurse/visits/{visit_id}/cover-candidates", headers=doc_h).status_code == 403
        assert client.get(f"/nurse/visits/{visit_id}/cover-candidates", headers=pat_h).status_code == 403

        cands_res = client.get(f"/nurse/visits/{visit_id}/cover-candidates", headers=n1_h)
        assert cands_res.status_code == 200, cands_res.text
        cands = cands_res.json()
        cand_ids = {c["nurse_id"] for c in cands}
        assert n2_id in cand_ids
        assert n3_id not in cand_ids  # different org excluded

        n2_cand = next(c for c in cands if c["nurse_id"] == n2_id)
        assert n2_cand["first_name"] == "Nurse"
        assert n2_cand["display_name"] == f"Nurse Asha {tag}"
        assert n2_cand["phone"] == "+919820022222"
        assert n2_cand["can_message"] is True
        assert "Ramesh" not in str(n2_cand)

        # share_phone_with_colleagues=False is ignored; phone is always shared with team nurses
        patch_res = client.patch("/nurse/profile", headers=n2_h, json={"share_phone_with_colleagues": False})
        assert patch_res.status_code == 200
        assert patch_res.json()["share_phone_with_colleagues"] is True
        cands2 = client.get(f"/nurse/visits/{visit_id}/cover-candidates", headers=n1_h).json()
        n2_cand2 = next(c for c in cands2 if c["nurse_id"] == n2_id)
        assert n2_cand2["phone"] == "+919820022222"

        # 3. Cover request note safety: reject patient name or phone
        bad_note_name = client.post(
            f"/nurse/visits/{visit_id}/cover-requests",
            headers=n1_h,
            json={"candidate_nurse_id": n2_id, "note": "Please visit Ramesh today"},
        )
        assert bad_note_name.status_code == 422

        bad_note_phone = client.post(
            f"/nurse/visits/{visit_id}/cover-requests",
            headers=n1_h,
            json={"candidate_nurse_id": n2_id, "note": "Call 9822334455 at gate"},
        )
        assert bad_note_phone.status_code == 422

        cr_res = client.post(
            f"/nurse/visits/{visit_id}/cover-requests",
            headers=n1_h,
            json={"candidate_nurse_id": n2_id, "note": "Need cover for morning slot"},
        )
        assert cr_res.status_code == 201, cr_res.text
        cr_id = cr_res.json()["id"]

        # 4. Incoming cover requests: requester_name, requester_phone, requester_can_message, no patient data
        inc_res = client.get("/nurse/cover-requests/incoming", headers=n2_h)
        assert inc_res.status_code == 200, inc_res.text
        inc_item = next(i for i in inc_res.json() if i["id"] == cr_id)
        assert inc_item["requester_name"] == f"Nurse Priya {tag}"
        assert inc_item["requester_phone"] == "+919820011111"
        assert inc_item["requester_can_message"] is True
        assert "Ramesh" not in str(inc_item)
        assert "Andheri" not in str(inc_item)

        # 5. Nurse-to-nurse chat: creation, reuse, role/org restrictions, messaging, notifications, read_at, rate limit, auto-close
        # Non-nurse & cross-org blocked
        assert client.post("/nurse/threads", headers=n1_h, json={"other_nurse_id": doc_id}).status_code == 403
        assert client.post("/nurse/threads", headers=n1_h, json={"other_nurse_id": n3_id}).status_code == 403
        assert client.post("/nurse/threads", headers=pat_h, json={"other_nurse_id": n2_id}).status_code == 403

        th1 = client.post(
            "/nurse/threads",
            headers=n1_h,
            json={"other_nurse_id": n2_id, "cover_request_id": cr_id},
        )
        assert th1.status_code == 200, th1.text
        thread_id = th1.json()["id"]
        assert th1.json()["reused"] is False

        # Reuses same open thread between same two nurses for that request
        th2 = client.post(
            "/nurse/threads",
            headers=n2_h,
            json={"other_nurse_id": n1_id, "cover_request_id": cr_id},
        )
        assert th2.status_code == 200
        assert th2.json()["id"] == thread_id
        assert th2.json()["reused"] is True

        # Admin can read threads/messages, but cannot post (403); doctor/patient blocked (403)
        assert client.get("/nurse/threads", headers=doc_h).status_code == 403
        assert client.get("/nurse/threads", headers=pat_h).status_code == 403
        assert client.get("/nurse/threads", headers=admin_h).status_code == 200
        assert client.post(f"/nurse/threads/{thread_id}/messages", headers=admin_h, json={"text": "hi"}).status_code == 403
        assert client.get(f"/nurse/threads/{thread_id}/messages", headers=n3_h).status_code == 403

        # Nurse 1 sends message -> Nurse 2 gets notification without patient data
        msg_res = client.post(
            f"/nurse/threads/{thread_id}/messages",
            headers=n1_h,
            json={"text": "Can you take the 10am slot?"},
        )
        assert msg_res.status_code == 201, msg_res.text

        with SessionLocal() as db:
            notifs = db.query(Notification).filter(Notification.user_id == n2_id).order_by(Notification.id.desc()).all()
            assert any("New message from Nurse Priya" in n.text and "Ramesh" not in n.text for n in notifs)
            # Audit: thread created logged, NO phone-view logs
            audits = db.query(AuditLog).filter(AuditLog.resource == f"nurse_thread:{thread_id}").all()
            assert any(a.action == "nurse_thread_created" for a in audits)
            assert db.query(AuditLog).filter(AuditLog.action.ilike("%phone_view%")).count() == 0

        # Nurse 2 reads messages -> marks read_at
        read_res = client.get(f"/nurse/threads/{thread_id}/messages", headers=n2_h)
        assert read_res.status_code == 200
        assert len(read_res.json()["messages"]) == 1
        assert read_res.json()["messages"][0]["read_at"] is not None

        # Rate limit check
        for i in range(NURSE_CHAT_RATE_LIMIT_PER_MINUTE - 1):
            r = client.post(f"/nurse/threads/{thread_id}/messages", headers=n1_h, json={"text": f"msg {i}"})
            assert r.status_code == 201, r.text
        rate_limited = client.post(f"/nurse/threads/{thread_id}/messages", headers=n1_h, json={"text": "over limit"})
        assert rate_limited.status_code == 429

        # Auto-close 7 days after visit end
        with SessionLocal() as db:
            v = db.query(Visit).filter(Visit.id == visit_id).first()
            old_dt = datetime.now(timezone.utc) - timedelta(days=8)
            v.visit_date = old_dt.strftime("%Y-%m-%d")
            v.visit_time = "08:00"
            db.commit()

        threads_after = client.get("/nurse/threads", headers=n1_h).json()
        closed_th = next(t for t in threads_after if t["id"] == thread_id)
        assert closed_th["closed_at"] is not None

        post_closed = client.post(
            f"/nurse/threads/{thread_id}/messages",
            headers=n2_h,
            json={"text": "after close"},
        )
        assert post_closed.status_code == 409

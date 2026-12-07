import json
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import AuditLog, CareEpisode, Notification, Patient, Visit


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str):
    payload: dict = {"email": email, "full_name": name, "password": "User123!", "role": role}
    if role == "nurse":
        payload["work_phone"] = "+919820000099"
    res = client.post("/admin/users", headers=admin_h, json=payload)
    uid = res.json()["id"] if res.status_code == 201 else client.get("/auth/me", headers=_login(client, email, "User123!")).json()["id"]
    return uid, _login(client, email, "User123!")


def test_charges_statement_no_prices_in_reports_family_perm_and_support_threads():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        tag = uuid.uuid4().hex[:6]

        n_id, n_h = _ensure_user(client, admin_h, f"n_chg_{tag}@vivoquest.com", "nurse", f"Nurse Kavita {tag}")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_chg_{tag}@vivoquest.com", "patient", "Pat Chg")
        fam_no_uid, fam_no_h = _ensure_user(client, admin_h, f"fam_no_{tag}@vivoquest.com", "family", "Fam NoCharges")
        fam_yes_uid, fam_yes_h = _ensure_user(client, admin_h, f"fam_yes_{tag}@vivoquest.com", "family", "Fam YesCharges")

        with patch("app.main.care_client.create_patient", return_value={"id": str(uuid.uuid4()), "name": "Pat Chg"}):
            p_res = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Pat Chg", "age": 64, "sex": "female", "phone": "+919800001234", "address": "Mumbai"},
            )
            assert p_res.status_code == 201
            pid = p_res.json()["id"]

        assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n_id}).status_code == 200

        # Family consents: one with reports=True & charges=False, one with reports=False & charges=True
        f1 = client.post(
            f"/patients/{pid}/family",
            headers=pat_h,
            json={
                "full_name": "Fam NoCharges",
                "email": f"fam_no_{tag}@vivoquest.com",
                "can_view_visits": True,
                "can_view_reports": True,
                "can_view_charges": False,
            },
        )
        assert f1.status_code == 201
        assert f1.json()["can_view_charges"] is False

        f2 = client.post(
            f"/patients/{pid}/family",
            headers=pat_h,
            json={
                "full_name": "Fam YesCharges",
                "email": f"fam_yes_{tag}@vivoquest.com",
                "can_view_visits": True,
                "can_view_reports": False,
                "can_view_charges": True,
            },
        )
        assert f2.status_code == 201
        assert f2.json()["can_view_charges"] is True

        # Create 2-visit plan & visit with fixed price 1500 (second visit keeps episode OPEN for scope=current)
        visit_date = (datetime.now(timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%d")
        future_date = (datetime.now(timezone.utc) + timedelta(days=3)).strftime("%Y-%m-%d")
        with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
            fid = client.post(f"/patients/{pid}/files", headers=admin_h, files={"file": ("ds.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")}).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(b"%PDF-1.4\n%%EOF\n", "application/pdf")):
            plan_id = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h).json()["id"]
        assert client.put(
            f"/doctor/plans/{plan_id}",
            headers=doctor_h,
            json={"visits": {"pattern": "custom", "dates": [visit_date, future_date]}, "medicines": [], "nutrition_advice": [], "follow_up": {"date": future_date, "doctor": "Dr"}},
        ).status_code == 200
        with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
        vid = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()[0]["id"]

        with SessionLocal() as db:
            v = db.query(Visit).filter(Visit.id == vid).first()
            v.nurse_id = n_id
            v.price = 1500
            v.status = "CONFIRMED"
            v.nurse_accepted = True
            v.patient_accepted = True
            db.commit()

        # Submit visit report
        with (
            patch("app.main.care_client.create_encounter", return_value={"id": str(uuid.uuid4())}),
            patch("app.main.care_client.create_observation", return_value={"id": str(uuid.uuid4())}),
            patch("app.main.care_client.upload_visit_photo", return_value={"id": str(uuid.uuid4())}),
            patch("app.main.care_client.upload_visit_note", return_value={"id": str(uuid.uuid4())}),
        ):
            rep_res = client.post(
                f"/visits/{vid}/report",
                headers=n_h,
                data={
                    "bp_systolic": "120",
                    "bp_diastolic": "80",
                    "pulse": "72",
                    "weight": "65",
                    "blood_sugar": "100",
                    "spo2": "98",
                    "temperature": "98.4",
                    "notes": "Stable",
                },
            )
            assert rep_res.status_code == 201, rep_res.text

        # Add extra test (stays in report) + two extra items (one approved, one pending)
        et_res = client.post(
            f"/nurse/visits/{vid}/extra-tests",
            headers=n_h,
            json={"test_name": "Hemoglobin", "result_value": "12.8", "unit": "g/dL", "status": "RESULT_READY", "source": "NURSE_JUDGEMENT"},
        )
        assert et_res.status_code == 201, et_res.text

        ei1 = client.post(
            f"/nurse/visits/{vid}/extra-items",
            headers=n_h,
            json={"name": "Sterile Gauze Pack", "quantity": 2, "unit_price": 175, "reason": "Wound care", "patient_ack": True},
        )
        assert ei1.status_code == 201, ei1.text
        item_approved_id = ei1.json()["id"]

        ei2 = client.post(
            f"/nurse/visits/{vid}/extra-items",
            headers=n_h,
            json={"name": "Pending Bandage", "quantity": 1, "unit_price": 99, "reason": "Pending", "patient_ack": True},
        )
        assert ei2.status_code == 201

        # Admin approves item 1
        dec1 = client.patch(
            f"/admin/extra-items/{item_approved_id}",
            headers=admin_h,
            json={"status": "APPROVED", "admin_note": "Verified receipt"},
        )
        assert dec1.status_code == 200

        # Verify notifications: patient & fam_yes notified WITHOUT item name; fam_no NOT notified
        with SessionLocal() as db:
            pat_notifs = db.query(Notification).filter(Notification.user_id == pat_uid).all()
            fam_yes_notifs = db.query(Notification).filter(Notification.user_id == fam_yes_uid).all()
            fam_no_notifs = db.query(Notification).filter(Notification.user_id == fam_no_uid).all()
            assert any(f"Extra charges for your visit on {visit_date} are confirmed: Rs 350" in n.text and "Sterile Gauze" not in n.text for n in pat_notifs)
            assert any(f"Extra charges for your visit on {visit_date} are confirmed: Rs 350" in n.text and "Sterile Gauze" not in n.text for n in fam_yes_notifs)
            assert not any("Extra charges" in n.text for n in fam_no_notifs)

        # 1. KEEP PRICES OUT OF MEDICAL RECORDS
        with patch("app.main.care_client.get_patient", return_value={"name": "Pat Chg", "gender": "female"}):
            rep_pat = client.get(f"/visits/{vid}/report", headers=pat_h)
            assert rep_pat.status_code == 200
            rep_txt = rep_pat.text
            assert "Hemoglobin" in rep_txt
            for forbidden in ("Sterile Gauze", "Pending Bandage", "350", "1500", "approved_extra_items", "visit_total"):
                assert forbidden not in rep_txt

            sample_pdf_payload = {
                "visit_id": vid,
                "patient_id": pid,
                "visit_date": visit_date,
                "visit_time": "10:00 AM",
                "nurse_name": f"Nurse Kavita {tag}",
                "status": "COMPLETED",
                "vitals": [{"name": "Blood Pressure", "key": "bp_systolic", "label": "BP Systolic", "value": "120", "unit": "mmHg", "flag": "normal"}],
                "answers": [],
                "notes": "Stable",
                "photo_urls": [],
            }
            with patch("app.main._build_report_from_care", return_value=sample_pdf_payload):
                pdf_res = client.get(f"/visits/{vid}/report/pdf", headers=pat_h)
                assert pdf_res.status_code == 200
                assert b"Hemoglobin" in pdf_res.content
                assert b"Sterile Gauze" not in pdf_res.content
                assert b"Approved Extra Supplies" not in pdf_res.content

                doc_pat = client.get(f"/doctor/patients/{pid}", headers=doctor_h)
                assert doc_pat.status_code == 200
                for forbidden in ("Sterile Gauze", "1500", "visit_total", "extra_charges_total"):
                    assert forbidden not in doc_pat.text

        # 2. CHARGES STATEMENT & FAMILY PERMISSION
        assert client.get("/patient/charges?scope=current", headers=fam_no_h).status_code == 403
        assert client.get(f"/patient/visits/{vid}/charges", headers=fam_no_h).status_code == 403

        chg_pat = client.get("/patient/charges?scope=current", headers=pat_h)
        assert chg_pat.status_code == 200, chg_pat.text
        body = chg_pat.json()
        assert body["show_fixed_fee"] is False
        assert len(body["episodes"]) == 1
        v_entry = body["episodes"][0]["visits"][0]
        assert v_entry["nurse_first_name"] == "Nurse"
        assert v_entry["status"] == "OPEN"
        assert v_entry["extras_subtotal"] == 350
        assert "fixed_visit_fee" not in v_entry
        assert [i["name"] for i in v_entry["approved_extra_items"]] == ["Sterile Gauze Pack"]  # pending excluded

        # Family with can_view_charges=True can view charges
        assert client.get("/patient/charges?scope=current", headers=fam_yes_h).status_code == 200
        assert client.get(f"/patient/visits/{vid}/charges", headers=fam_yes_h).status_code == 200

        # Check extra_charges_total on visit response
        p_visits = client.get("/patient/visits", headers=pat_h).json()
        pv = next(x for x in p_visits if x["id"] == vid)
        assert pv["extra_charges_total"] == 350

        # Admin adjusts item -> updated_by_vivoquest=True, audited
        adj = client.patch(
            f"/admin/extra-items/{item_approved_id}",
            headers=admin_h,
            json={"status": "APPROVED", "adjusted_total": 300, "admin_note": "Internal discount note"},
        )
        assert adj.status_code == 200
        assert adj.json()["updated_by_vivoquest"] is True

        v_chg = client.get(f"/patient/visits/{vid}/charges", headers=pat_h).json()
        assert v_chg["extras_subtotal"] == 300
        assert "Internal discount note" not in str(v_chg)
        assert v_chg["approved_extra_items"][0]["updated_by_vivoquest"] is True

        # Admin marks visit charges SETTLED
        settle = client.patch(
            f"/admin/visits/{vid}/charges/settle",
            headers=admin_h,
            json={"status": "SETTLED", "note": "Paid via clinic desk"},
        )
        assert settle.status_code == 200
        assert settle.json()["charges_status"] == "SETTLED"

        # Closed episode appears under scope=history
        with SessionLocal() as db:
            v_row = db.query(Visit).filter(Visit.id == vid).first()
            if v_row.care_episode_id:
                ep = db.query(CareEpisode).filter(CareEpisode.id == v_row.care_episode_id).first()
                ep.closed_at = datetime.now(timezone.utc)
                db.commit()
        hist = client.get("/patient/charges?scope=history", headers=pat_h).json()
        assert len(hist["episodes"]) == 1
        assert hist["episodes"][0]["visits"][0]["status"] == "SETTLED"

        # 3. CHARGE QUESTION & SUPPORT THREADS
        q_res = client.post(
            f"/patient/charges/{item_approved_id}/question",
            headers=pat_h,
            json={"text": "Why was Rs 300 charged?"},
        )
        assert q_res.status_code == 201, q_res.text
        th_id = q_res.json()["thread_id"]
        assert q_res.json()["topic"] == "CHARGE"

        # RBAC: family, doctor, nurse cannot read/write support threads
        for bad_h in (fam_yes_h, doctor_h, n_h):
            assert client.get("/patient/support/threads", headers=bad_h).status_code == 403
            assert client.get(f"/patient/support/threads/{th_id}", headers=bad_h).status_code == 403
            assert client.get("/admin/support/threads", headers=bad_h).status_code == 403

        # Admin sees charge-related thread with linked_item_context (and internal admin_note), replies, closes
        adm_list = client.get("/admin/support/threads?status=OPEN&topic=CHARGE", headers=admin_h)
        assert adm_list.status_code == 200
        adm_th = next(t for t in adm_list.json() if t["id"] == th_id)
        assert adm_th["linked_item_context"]["name"] == "Sterile Gauze Pack"
        assert adm_th["linked_item_context"]["admin_note"] == "Internal discount note"

        rep_adm = client.post(
            f"/admin/support/threads/{th_id}/reply",
            headers=admin_h,
            json={"text": "We reduced it from 350 to 300."},
        )
        assert rep_adm.status_code == 201

        # Patient reads thread -> marks read, sees reply, NEVER sees admin_note or phone numbers
        pat_th = client.get(f"/patient/support/threads/{th_id}", headers=pat_h)
        assert pat_th.status_code == 200
        assert "Internal discount note" not in pat_th.text
        assert "+919820000099" not in pat_th.text
        assert len(pat_th.json()["messages"]) == 2
        assert pat_th.json()["messages"][1]["read_at"] is not None

        assert client.patch(f"/admin/support/threads/{th_id}/close", headers=admin_h).status_code == 200
        assert client.post(
            f"/patient/support/messages",
            headers=pat_h,
            json={"thread_id": th_id, "text": "One more"},
        ).status_code == 409

        with SessionLocal() as db:
            assert db.query(AuditLog).filter(AuditLog.action == "visit_charges_settled", AuditLog.resource == f"visit:{vid}").count() >= 1
            assert db.query(AuditLog).filter(AuditLog.action == "charge_question_created", AuditLog.resource == f"support_thread:{th_id}").count() >= 1
            assert db.query(AuditLog).filter(AuditLog.action == "support_reply_sent", AuditLog.resource == f"support_thread:{th_id}").count() >= 1
            assert db.query(AuditLog).filter(AuditLog.action == "support_thread_closed", AuditLog.resource == f"support_thread:{th_id}").count() >= 1

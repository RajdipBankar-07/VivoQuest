import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import Notification, Visit, VisitReport


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str):
    payload: dict = {"email": email, "full_name": name, "password": "User123!", "role": role}
    if role == "nurse":
        payload["work_phone"] = "+919820000199"
    res = client.post("/admin/users", headers=admin_h, json=payload)
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login(client, email, "User123!")).json()["id"]
    )
    return uid, _login(client, email, "User123!")


def test_two_step_extra_items_visibility_notifications_and_nurse_boundaries():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        tag = uuid.uuid4().hex[:6]

        n1_id, n1_h = _ensure_user(client, admin_h, f"n1_p22_{tag}@vivoquest.com", "nurse", f"Nurse Asha {tag}")
        n2_id, n2_h = _ensure_user(client, admin_h, f"n2_p22_{tag}@vivoquest.com", "nurse", f"Nurse Meera {tag}")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_p22_{tag}@vivoquest.com", "patient", "Pat P22")
        fam_no_uid, fam_no_h = _ensure_user(client, admin_h, f"fam_no22_{tag}@vivoquest.com", "family", "Fam No")
        fam_yes_uid, fam_yes_h = _ensure_user(client, admin_h, f"fam_yes22_{tag}@vivoquest.com", "family", "Fam Yes")

        with patch("app.main.care_client.create_patient", return_value={"id": str(uuid.uuid4()), "name": "Pat P22"}):
            p_res = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Pat P22", "age": 70, "sex": "male", "phone": "+919800002222", "address": "Pune"},
            )
            assert p_res.status_code == 201
            pid = p_res.json()["id"]

        assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n1_id}).status_code == 200

        assert client.post(
            f"/patients/{pid}/family",
            headers=pat_h,
            json={"full_name": "Fam No", "email": f"fam_no22_{tag}@vivoquest.com", "can_view_charges": False},
        ).status_code == 201
        assert client.post(
            f"/patients/{pid}/family",
            headers=pat_h,
            json={"full_name": "Fam Yes", "email": f"fam_yes22_{tag}@vivoquest.com", "can_view_charges": True},
        ).status_code == 201

        assert client.put(f"/admin/patients/{pid}/pricing", headers=admin_h, json={"price_per_visit": 1200}).status_code == 200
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
        with SessionLocal() as db:
            v = db.query(Visit).filter(Visit.id == vid).first()
            v.nurse_id = n1_id
            v.price = 1200
            v.status = "CONFIRMED"
            v.nurse_accepted = True
            v.patient_accepted = True
            db.commit()

        # Nurse never sees visit fixed fee
        n_visits = client.get("/nurse/visits", headers=n1_h).json()
        nv = next(v for v in n_visits if v["id"] == vid)
        assert "price" not in nv
        assert "visit_total" not in nv

        # Nurse adds two extra items -> status PENDING_REVIEW, immediately visible to patient
        ex1 = client.post(
            f"/nurse/visits/{vid}/extra-items",
            headers=n1_h,
            json={"name": "IV Cannula SecretName", "quantity": 1, "unit_price": 250, "reason": "IV", "patient_ack": True},
        )
        assert ex1.status_code == 201, ex1.text
        assert ex1.json()["status"] == "PENDING_REVIEW"
        assert ex1.json()["original_total"] == 250
        ex1_id = ex1.json()["id"]

        ex2 = client.post(
            f"/nurse/visits/{vid}/extra-items",
            headers=n1_h,
            json={"name": "Sterile Gauze SecretName", "quantity": 2, "unit_price": 100, "reason": "Dressing", "patient_ack": True},
        )
        assert ex2.status_code == 201
        ex2_id = ex2.json()["id"]

        # Patient sees both PENDING_REVIEW items right away, clearly marked pending
        pat_vc = client.get(f"/patient/visits/{vid}/charges", headers=pat_h).json()
        assert len(pat_vc["items"]) == 2
        assert all(it["is_pending"] is True for it in pat_vc["items"])
        assert pat_vc["pending_subtotal"] == 450
        assert pat_vc["extras_subtotal"] == 0

        # Visit serialization has additive flags
        pat_visits = client.get("/patient/visits", headers=pat_h).json()
        pv = next(v for v in pat_visits if v["id"] == vid)
        assert pv["has_extra_charges"] is True
        assert pv["extra_charges_pending"] is True
        assert pv["extra_charges_total"] == 0

        # Batch notification sent once, without item names, and only to patient + can_view_charges family
        with SessionLocal() as db:
            pat_notifs = db.query(Notification).filter(Notification.user_id == pat_uid).all()
            noted_msgs = [n.text for n in pat_notifs if "Extra charges noted" in n.text]
            assert len(noted_msgs) == 1
            assert f"Extra charges noted for your visit on {today}. VivoQuest will confirm them." == noted_msgs[0]
            assert "SecretName" not in noted_msgs[0]

            fam_yes_notifs = db.query(Notification).filter(Notification.user_id == fam_yes_uid).all()
            assert any("Extra charges noted" in n.text for n in fam_yes_notifs)
            fam_no_notifs = db.query(Notification).filter(Notification.user_id == fam_no_uid).all()
            assert not any("Extra charges" in n.text for n in fam_no_notifs)

        # Admin list pending returns both PENDING_REVIEW items and supports grouped=true
        pending_list = client.get("/admin/extra-items?status=pending", headers=admin_h).json()
        assert {it["id"] for it in pending_list} >= {ex1_id, ex2_id}
        grouped_list = client.get("/admin/extra-items?status=pending&grouped=true", headers=admin_h).json()
        assert any(g["visit_id"] == vid and g["pending_total"] == 450 for g in grouped_list)

        # Adjust requires a note
        bad_adj = client.patch(
            f"/admin/extra-items/{ex1_id}",
            headers=admin_h,
            json={"status": "ADJUSTED", "adjusted_total": 200},
        )
        assert bad_adj.status_code == 422

        # Withdraw requires a note
        bad_wd = client.patch(
            f"/admin/extra-items/{ex2_id}",
            headers=admin_h,
            json={"status": "WITHDRAWN"},
        )
        assert bad_wd.status_code == 422

        # Admin adjusts ex1 (keeps original_total=250) and withdraws ex2
        adj_res = client.patch(
            f"/admin/extra-items/{ex1_id}",
            headers=admin_h,
            json={"status": "ADJUSTED", "adjusted_total": 200, "patient_update_note": "Standard rate applied"},
        )
        assert adj_res.status_code == 200
        assert adj_res.json()["original_total"] == 250
        assert adj_res.json()["total"] == 200
        assert adj_res.json()["updated_by_vivoquest"] is True

        wd_res = client.patch(
            f"/admin/extra-items/{ex2_id}",
            headers=admin_h,
            json={"status": "WITHDRAWN", "patient_update_note": "Included in kit"},
        )
        assert wd_res.status_code == 200

        # Patient sees adjusted item + withdrawn item with note, subtotal = 200
        pat_vc2 = client.get(f"/patient/visits/{vid}/charges", headers=pat_h).json()
        assert pat_vc2["extras_subtotal"] == 200
        assert pat_vc2["pending_subtotal"] == 0
        by_id = {it["id"]: it for it in pat_vc2["items"]}
        assert by_id[ex1_id]["original_total"] == 250
        assert by_id[ex1_id]["total"] == 200
        assert by_id[ex2_id]["is_withdrawn"] is True
        assert by_id[ex2_id]["patient_update_note"] == "Included in kit"

        # Notifications for confirm/adjust & withdraw (no item names)
        with SessionLocal() as db:
            msgs = [n.text for n in db.query(Notification).filter(Notification.user_id == pat_uid).all()]
            assert any(
                f"Extra charges for your visit on {today} are confirmed: Rs 200 (Updated by VivoQuest)" == m
                for m in msgs
            )
            assert any(f"An extra charge for your visit on {today} was withdrawn." == m for m in msgs)
            assert all("SecretName" not in m for m in msgs)

        # Nurse sees her own items while active, and [] once unassigned (and wipe_local includes patient)
        nurse_items_active = client.get(f"/nurse/visits/{vid}/extra-items", headers=n1_h).json()
        assert len(nurse_items_active) == 2
        assert client.get(f"/nurse/visits/{vid}/extra-items", headers=n2_h).json() == []

        # End nurse1's access (reassign patient + expire edit window) -> nurse1 gets [] and wipe_local lists patient, server items intact
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n2_id}).status_code == 200
        with SessionLocal() as db:
            v = db.query(Visit).filter(Visit.id == vid).first()
            v.status = "COMPLETED"
            vr = VisitReport(
                visit_id=vid,
                care_encounter_id=f"enc-{tag}",
                submitted_by=n1_id,
                created_at=datetime.now(timezone.utc) - timedelta(hours=26),
            )
            db.add(vr)
            db.commit()
        assert client.get(f"/nurse/visits/{vid}/extra-items", headers=n1_h).json() == []
        with patch("app.main.care_client.get_patient", return_value={"id": str(uuid.uuid4()), "name": "Pat P22"}):
            np_meta = client.get("/nurse/patients?include_meta=1", headers=n1_h).json()
        assert pid in np_meta["wipe_local"]
        assert len(client.get(f"/patient/visits/{vid}/charges", headers=pat_h).json()["items"]) == 2

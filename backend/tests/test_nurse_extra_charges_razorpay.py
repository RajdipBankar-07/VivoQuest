import json
import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app, get_payment_gateway
from app.models import Visit
from app.payment_gateway import PaymentLinkResult
from app.schedule_util import IST


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, name: str):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": name,
            "password": "User123!",
            "role": role,
            **({"work_phone": "+919800000099"} if role == "nurse" else {}),
        },
    )
    if res.status_code == 201:
        uid = res.json()["id"]
    else:
        uid = client.get("/auth/me", headers=_login(client, email, "User123!")).json()["id"]
    return uid, _login(client, email, "User123!")


def test_nurse_extra_test_razorpay_qr_payment_and_visit_complete():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login(client, "doctor@vivoquest.com", "Doctor123!")
        tag = uuid.uuid4().hex[:6]

        n_id, nurse_h = _ensure_user(client, admin_h, f"nurse_qr_{tag}@vivoquest.com", "nurse", f"Nurse QR {tag}")
        pat_uid, pat_h = _ensure_user(client, admin_h, f"pat_qr_{tag}@vivoquest.com", "patient", f"Patient QR {tag}")

        fake_pat = {"id": str(uuid.uuid4()), "name": f"Patient QR {tag}", "age": 60, "sex": "female"}
        with patch("app.main.care_client.create_patient", return_value=fake_pat):
            p = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": f"Patient QR {tag}", "age": 60, "sex": "female", "phone": "+919822222222", "address": "Mumbai"},
            )
            assert p.status_code == 201, p.text
            pid = p.json()["id"]
        assert client.post(f"/admin/patients/{pid}/link-user", headers=admin_h, json={"user_id": pat_uid}).status_code == 200
        assert client.post(f"/admin/patients/{pid}/assign-nurse", headers=admin_h, json={"nurse_id": n_id}).status_code == 200

        with patch("app.main.care_client.upload_discharge_summary", return_value={"id": str(uuid.uuid4())}):
            fid = client.post(
                f"/patients/{pid}/files",
                headers=admin_h,
                files={"file": ("ds.pdf", b"%PDF-1.4\n%%EOF\n", "application/pdf")},
            ).json()["id"]
        with patch("app.main.care_client.download_file_bytes", return_value=(b"%PDF-1.4\n%%EOF\n", "application/pdf")):
            plan_id = client.post(f"/patients/{pid}/files/{fid}/draft-plan", headers=admin_h).json()["id"]

        now_ist = datetime.now(IST)
        today_s = now_ist.date().isoformat()
        in_win_time = (now_ist + timedelta(minutes=20)).strftime("%I:%M %p")
        assert client.put(
            f"/doctor/plans/{plan_id}",
            headers=doctor_h,
            json={"visits": {"pattern": "single", "dates": [today_s]}, "medicines": [], "nutrition_advice": [], "follow_up": {"date": today_s, "doctor": "Dr. QR"}},
        ).status_code == 200
        with patch("app.main.care_client.upload_approved_plan", return_value={"id": str(uuid.uuid4())}):
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200
        v = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()[0]
        visit_id = v["id"]
        db = SessionLocal()
        try:
            vr = db.query(Visit).filter(Visit.id == visit_id).first()
            vr.nurse_id = n_id
            vr.visit_time = in_win_time
            vr.status = "CONFIRMED"
            db.commit()
        finally:
            db.close()

        # 1. Nurse arrives
        r_arr = client.post(f"/nurse/visits/{visit_id}/arrive", headers=nurse_h, json={})
        assert r_arr.status_code == 200, r_arr.text

        # 2. Nurse adds an Extra Test during visit
        r_et = client.post(
            f"/nurse/visits/{visit_id}/extra-tests",
            headers=nurse_h,
            json={
                "test_name": "Random Blood Sugar",
                "unit": "mg/dL",
                "result_value": 115,
                "status": "RESULT_READY",
                "source": "NURSE_JUDGEMENT",
                "note": "Checked during visit",
            },
        )
        assert r_et.status_code == 201, r_et.text

        # 3. Nurse generates Razorpay QR / Payment Link with explicit amount_rupees
        with patch.object(
            type(get_payment_gateway()),
            "create_payment_link",
            return_value=PaymentLinkResult(
                link_id=f"plink_qr_{tag}",
                short_url=f"https://rzp.io/i/{tag}",
                status="created",
            ),
        ):
            r_link = client.post(
                f"/nurse/visits/{visit_id}/extra-charges/payment-link",
                headers=nurse_h,
                json={"amount_rupees": 250},
            )
        assert r_link.status_code == 200, r_link.text
        link_data = r_link.json()
        assert link_data["amount_rupees"] == 250
        assert link_data["payment_url"] == f"https://rzp.io/i/{tag}"

        # 4. Before payment: status is not settled
        r_st1 = client.get(
            f"/nurse/visits/{visit_id}/extra-charges/payment-status",
            headers=nurse_h,
        )
        assert r_st1.status_code == 200
        assert r_st1.json()["settled"] is False

        # 5. Patient pays via QR / UPI / Card -> Razorpay payment_link.paid webhook fires
        wh_payload = json.dumps(
            {
                "event": "payment_link.paid",
                "payload": {
                    "payment_link": {
                        "entity": {
                            "id": f"plink_qr_{tag}",
                            "reference_id": f"visit-{visit_id}-extras-99999",
                        }
                    }
                },
            }
        ).encode("utf-8")
        with patch.object(type(get_payment_gateway()), "verify_webhook", return_value=True):
            r_wh = client.post(
                "/api/payments/webhook/razorpay",
                content=wh_payload,
                headers={"X-Razorpay-Signature": "valid_sig"},
            )
        assert r_wh.status_code == 200, r_wh.text
        assert r_wh.json()["charges_status"] == "SETTLED"

        # 6. Status now shows settled=True
        r_st2 = client.get(
            f"/nurse/visits/{visit_id}/extra-charges/payment-status",
            headers=nurse_h,
        )
        assert r_st2.status_code == 200
        assert r_st2.json()["settled"] is True

        # 7. Nurse submits visit report -> visit becomes COMPLETED and patient sees report
        r_sub = client.post(
            f"/visits/{visit_id}/report",
            headers=nurse_h,
            data={
                "bp_systolic": 120,
                "bp_diastolic": 80,
                "pulse": 74,
                "weight": 62,
                "blood_sugar": 115,
                "spo2": 98,
                "temperature": 98.4,
                "notes": "Vitals normal, extra test done and settled.",
            },
        )
        assert r_sub.status_code in (200, 201), r_sub.text

        db = SessionLocal()
        try:
            vr = db.query(Visit).filter(Visit.id == visit_id).first()
            assert vr.status == "COMPLETED"
            assert vr.charges_status == "SETTLED"
        finally:
            db.close()

        with patch("app.main.care_client.get_patient", return_value=fake_pat):
            r_rep = client.get(f"/visits/{visit_id}/report", headers=pat_h)
            assert r_rep.status_code == 200, r_rep.text

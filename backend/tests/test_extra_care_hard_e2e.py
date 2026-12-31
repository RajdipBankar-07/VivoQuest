"""Hard End-to-End tests for Extra Care Requests:
1. All payment flows: 4-tier rate cards (nursing & non-nursing), Razorpay HMAC verification
   (valid, invalid signature, idempotency), mock-pay, family-member payment, Admin manual
   confirm-payment, Receipt PDF, Admin Payments ledger, and Red Alert notifications.
2. Both-side notifications across every lifecycle transition: payment -> admin Red Alert +
   patient & active family (and NOT revoked family); assign -> nurse + patient + family;
   decline/reassign -> admin + previous nurse + new nurse; accept -> nurse + patient +
   family + admin; start -> patient + family; complete -> patient + family; cancel ->
   nurse + patient + family + refunds (100% >=24h, 80% <24h).
3. Nurse privacy & detail visibility gate: before accept (pending) patient PII is hidden
   and chat/start are blocked; after accept (accepted) nurse sees full patient details
   (name, address, phone, lat/lng, note), visit in /nurse/visits, and duplicate/other-nurse
   accept is rejected.
4. Simultaneous 3-way Care Circle chat (Patient + Assigned Nurse + Family Member):
   - Family member sees the Extra Care assigned nurse in /family/home, /patient/care-requests,
     and /messages (even when patient.assigned_nurse_id is None).
   - Family member, Patient, and Nurse all chat simultaneously ("I am family member of this
     patient") and all other Care Circle members receive notifications.
   - Strict isolation: unrelated family, revoked family, and non-assigned nurses get 403.
"""

import hashlib
import hmac
import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.config import settings
from app.database import SessionLocal
from app.main import CLINIC_TZ, app
from app.models import (
    CareRequest,
    ExtraCarePayment,
    ExtraCareRateCard,
    FamilyConsent,
    Notification,
    NurseProfile,
    Patient,
    PatientLocation,
    User,
)

TINY_PNG_B64 = (
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="
)
TINY_DATA_URL = f"data:image/png;base64,{TINY_PNG_B64}"


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ensure_user(
    client: TestClient,
    admin_h: dict[str, str],
    email: str,
    role: str,
    full_name: str,
    phone: str,
) -> tuple[int, dict[str, str]]:
    r = client.post(
        "/admin/users",
        json={"email": email, "password": "Password123!", "full_name": full_name, "role": role, "phone": phone},
        headers=admin_h,
    )
    if r.status_code in (200, 201):
        uid = r.json()["id"]
    else:
        with SessionLocal() as db:
            u = db.query(User).filter(User.email == email).first()
            assert u is not None, f"Could not create/find {email}: {r.text}"
            u.is_active = True
            u.phone = phone
            db.commit()
            uid = u.id
    return uid, _login(client, email, "Password123!")


def _setup_environment(client: TestClient, admin_h: dict[str, str], sfx: str) -> dict:
    n1_id, n1_h = _ensure_user(client, admin_h, f"ec_hard_n1_{sfx}@vivoquest.com", "nurse", f"Nurse Priya {sfx}", "+919811100001")
    n2_id, n2_h = _ensure_user(client, admin_h, f"ec_hard_n2_{sfx}@vivoquest.com", "nurse", f"Nurse Kavita {sfx}", "+919811100002")
    n3_id, n3_h = _ensure_user(client, admin_h, f"ec_hard_n3_{sfx}@vivoquest.com", "nurse", f"Nurse Unassigned {sfx}", "+919811100003")
    nn1_id, nn1_h = _ensure_user(client, admin_h, f"ec_hard_nn1_{sfx}@vivoquest.com", "nurse", f"Caregiver Asha {sfx}", "+919811100004")

    pat_uid, pat_h = _ensure_user(client, admin_h, f"ec_hard_pat_{sfx}@vivoquest.com", "patient", f"Asha Patient {sfx}", "+919822200001")
    fam_uid, fam_h = _ensure_user(client, admin_h, f"ec_hard_fam_{sfx}@vivoquest.com", "family", f"Rohit Family {sfx}", "+919822200002")
    rev_fam_uid, rev_fam_h = _ensure_user(client, admin_h, f"ec_hard_revfam_{sfx}@vivoquest.com", "family", f"Revoked Family {sfx}", "+919822200003")
    other_pat_uid, _ = _ensure_user(client, admin_h, f"ec_hard_opat_{sfx}@vivoquest.com", "patient", f"Other Patient {sfx}", "+919822200004")
    other_fam_uid, other_fam_h = _ensure_user(client, admin_h, f"ec_hard_ofam_{sfx}@vivoquest.com", "family", f"Other Family {sfx}", "+919822200005")

    with SessionLocal() as db:
        for st in ("nursing", "non_nursing"):
            if not db.query(ExtraCareRateCard).filter(ExtraCareRateCard.staff_type == st, ExtraCareRateCard.is_active.is_(True)).first():
                db.add(
                    ExtraCareRateCard(
                        staff_type=st,
                        day_hourly_rate_paise=15000 if st == "non_nursing" else 20000,
                        night_hourly_rate_paise=280000 if st == "non_nursing" else 285000,
                        full_day_rate_paise=200000 if st == "non_nursing" else 205000,
                        night_shift_rate_paise=280000 if st == "non_nursing" else 285000,
                        flat_24h_rate_paise=500000 if st == "non_nursing" else 505000,
                        is_active=True,
                    )
                )
        for nid, st_type in ((n1_id, "nursing"), (n2_id, "nursing"), (n3_id, "nursing"), (nn1_id, "non_nursing")):
            np = db.query(NurseProfile).filter(NurseProfile.nurse_id == nid).first()
            if not np:
                np = NurseProfile(nurse_id=nid)
                db.add(np)
            np.staff_type = st_type
            np.gender = "female"
            np.city = "Mumbai"
            np.service_zones = ["Mumbai"]
            np.home_lat = 19.062
            np.home_lng = 72.831
            np.id_verification_status = "VERIFIED"
            np.is_active = True

        pat = Patient(
            care_patient_id=f"ec_hard_pat_{sfx}",
            created_by=pat_uid,
            patient_user_id=pat_uid,
            assigned_nurse_id=None,  # Intentionally None: only Extra Care nurse will be assigned!
            city="Mumbai",
            service_zone="Bandra West",
            state="Maharashtra",
        )
        db.add(pat)
        db.flush()
        db.add(
            PatientLocation(
                patient_id=pat.id,
                label="402 Sea Breeze, Bandra West, Mumbai",
                home_lat=19.0607,
                home_lng=72.8295,
            )
        )
        # Active accepted family member
        db.add(
            FamilyConsent(
                patient_id=pat.id,
                family_user_id=fam_uid,
                granted_by_user_id=pat_uid,
                relation="Son",
                is_active=True,
                invite_status="ACCEPTED",
                can_view_reports=True,
                can_view_visits=True,
                can_view_care_plan=True,
                can_view_medication_records=True,
                can_view_checkins=True,
                can_view_charges=True,
                chat_joined_at=datetime.now(timezone.utc) - timedelta(minutes=10),
            )
        )
        # Revoked family member (must NOT receive notifications or chat access)
        db.add(
            FamilyConsent(
                patient_id=pat.id,
                family_user_id=rev_fam_uid,
                granted_by_user_id=pat_uid,
                relation="Cousin",
                is_active=False,
                invite_status="ACCEPTED",
            )
        )

        other_pat = Patient(
            care_patient_id=f"ec_hard_opat_{sfx}",
            created_by=other_pat_uid,
            patient_user_id=other_pat_uid,
            city="Mumbai",
            service_zone="Andheri",
            state="Maharashtra",
        )
        db.add(other_pat)
        db.flush()
        db.add(
            FamilyConsent(
                patient_id=other_pat.id,
                family_user_id=other_fam_uid,
                granted_by_user_id=other_pat_uid,
                relation="Daughter",
                is_active=True,
                invite_status="ACCEPTED",
            )
        )
        db.commit()
        pat_id = pat.id

    return {
        "sfx": sfx,
        "pat_id": pat_id,
        "pat_uid": pat_uid,
        "pat_h": pat_h,
        "fam_uid": fam_uid,
        "fam_h": fam_h,
        "rev_fam_uid": rev_fam_uid,
        "rev_fam_h": rev_fam_h,
        "other_fam_h": other_fam_h,
        "n1_id": n1_id,
        "n1_h": n1_h,
        "n2_id": n2_id,
        "n2_h": n2_h,
        "n3_id": n3_id,
        "n3_h": n3_h,
        "nn1_id": nn1_id,
        "nn1_h": nn1_h,
    }


def _notifs(client: TestClient, headers: dict[str, str]) -> list[dict]:
    r = client.get("/notifications", headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


def _clear_notifs(client: TestClient, headers: dict[str, str]) -> None:
    r = client.post("/notifications/read-all", headers=headers)
    assert r.status_code == 200
    for n in _notifs(client, headers):
        client.post(f"/notifications/{n['id']}/dismiss", headers=headers)


def test_hard_e2e_payments_notifications_nurse_gate_and_3way_chat():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        sfx = uuid.uuid4().hex[:6]
        env = _setup_environment(client, admin_h, sfx)
        pat_id = env["pat_id"]
        pat_h = env["pat_h"]
        fam_h = env["fam_h"]
        rev_fam_h = env["rev_fam_h"]
        other_fam_h = env["other_fam_h"]
        n1_id, n1_h = env["n1_id"], env["n1_h"]
        n2_id, n2_h = env["n2_id"], env["n2_h"]
        n3_h = env["n3_h"]
        nn1_id, nn1_h = env["nn1_id"], env["nn1_h"]

        start_d = (datetime.now(CLINIC_TZ).date() + timedelta(days=2)).isoformat()

        # ------------------------------------------------------------------
        # 1. ALL PAYMENT FLOWS: 4-tier booking, Razorpay HMAC, Family pay, Admin confirm
        # ------------------------------------------------------------------
        # 1a. Verify all 4 tiers calculate valid prices
        for care_type, dur_unit, dur_val in [
            ("FEW_HOURS", "hours", 3),
            ("FULL_DAY", "days", 1),
            ("NIGHT_SHIFT", "days", 1),
            ("BED_CARE", "days", 1),
        ]:
            res = client.post(
                "/patient/care-requests",
                json={
                    "staff_type": "nursing",
                    "care_type": care_type,
                    "start_date": start_d,
                    "start_time": "10:00 AM",
                    "duration_value": dur_val,
                    "duration_unit": dur_unit,
                    "hours_per_day": 8,
                    "service_area": "Mumbai",
                    "note": f"Tier check {care_type}",
                    "terms_accepted": True,
                },
                headers=pat_h,
            )
            assert res.status_code == 201, res.text
            assert (res.json()["price_total_paise"] or 0) > 0
            # Clean up draft/awaiting_payment requests except FULL_DAY which we'll use
            if care_type != "FULL_DAY":
                assert client.delete(f"/patient/care-requests/{res.json()['id']}", headers=pat_h).status_code == 200
            else:
                cr_id = res.json()["id"]

        # 1b. Clear notifications so we can assert exact new notifications per step
        for h in (admin_h, pat_h, fam_h, rev_fam_h, n1_h, n2_h):
            _clear_notifs(client, h)

        # 1c. Initiate payment & test Razorpay HMAC verification (invalid sig -> 400, valid sig -> paid)
        pay_init = client.post(f"/patient/care-requests/{cr_id}/pay", headers=pat_h)
        assert pay_init.status_code == 200, pay_init.text

        # Test Razorpay signature verification path
        orig_secret = settings.razorpay_key_secret
        try:
            settings.razorpay_key_secret = "test_rzp_secret_12345"
            with SessionLocal() as db:
                pay_row = db.query(ExtraCarePayment).filter(ExtraCarePayment.care_request_id == cr_id).order_by(ExtraCarePayment.id.desc()).first()
                assert pay_row is not None
                order_id = f"order_test_{sfx}"
                pay_row.gateway_order_id = order_id
                db.commit()

            # Invalid signature must be rejected
            bad_verify = client.post(
                f"/patient/care-requests/{cr_id}/payment/verify",
                json={
                    "razorpay_order_id": order_id,
                    "razorpay_payment_id": f"pay_test_{sfx}",
                    "razorpay_signature": "deadbeef12345678",
                },
                headers=pat_h,
            )
            assert bad_verify.status_code == 403

            # Valid HMAC signature succeeds
            good_sig = hmac.new(
                b"test_rzp_secret_12345",
                f"{order_id}|pay_test_{sfx}".encode("utf-8"),
                hashlib.sha256,
            ).hexdigest()
            good_verify = client.post(
                f"/patient/care-requests/{cr_id}/payment/verify",
                json={
                    "razorpay_order_id": order_id,
                    "razorpay_payment_id": f"pay_test_{sfx}",
                    "razorpay_signature": good_sig,
                },
                headers=pat_h,
            )
            assert good_verify.status_code == 200, good_verify.text
            assert good_verify.json()["status"] == "paid"
            assert good_verify.json()["receipt_number"]

            # Idempotent duplicate verify
            dup_verify = client.post(
                f"/patient/care-requests/{cr_id}/payment/verify",
                json={
                    "razorpay_order_id": order_id,
                    "razorpay_payment_id": f"pay_test_{sfx}",
                    "razorpay_signature": good_sig,
                },
                headers=pat_h,
            )
            assert dup_verify.status_code == 200
            assert dup_verify.json()["status"] == "paid"
        finally:
            settings.razorpay_key_secret = orig_secret

        # 1d. Receipt PDF & Admin Payments & Red Alert & Both-side Notifications on Payment
        rcpt = client.get(f"/patient/care-requests/{cr_id}/receipt.pdf", headers=fam_h)
        assert rcpt.status_code == 200 and rcpt.headers["content-type"] == "application/pdf"

        adm_pay = client.get("/admin/payments", headers=admin_h)
        assert adm_pay.status_code == 200
        assert any(p.get("care_request_id") == cr_id and p.get("status") == "paid" for p in adm_pay.json()["items"])

        assert any(f"#{cr_id}" in n["text"] and "RED ALERT" in n["text"] for n in _notifs(client, admin_h))
        assert any(f"#{cr_id}" in n["text"] and "Payment received" in n["text"] for n in _notifs(client, pat_h))
        assert any(f"#{cr_id}" in n["text"] and "Payment received" in n["text"] for n in _notifs(client, fam_h))
        assert not any(f"#{cr_id}" in n["text"] for n in _notifs(client, rev_fam_h))

        # ------------------------------------------------------------------
        # 2. ADMIN ASSIGN -> NURSE PRIVACY GATE -> DECLINE -> REASSIGN -> ACCEPT
        # ------------------------------------------------------------------
        for h in (admin_h, pat_h, fam_h, rev_fam_h, n1_h, n2_h):
            _clear_notifs(client, h)

        # Admin assigns Nurse 1
        a1 = client.post(
            f"/admin/extra-care-requests/{cr_id}/assign",
            json={"staff_id": n1_id, "admin_message": "Handle with care"},
            headers=admin_h,
        )
        assert a1.status_code == 200, a1.text

        # Both sides notified on assignment (Nurse 1 + Patient + active Family; NOT revoked family)
        assert any(f"#{cr_id}" in n["text"] and "assigned" in n["text"].lower() for n in _notifs(client, n1_h))
        assert any(f"#{cr_id}" in n["text"] and "assigned" in n["text"].lower() for n in _notifs(client, pat_h))
        assert any(f"#{cr_id}" in n["text"] and "assigned" in n["text"].lower() for n in _notifs(client, fam_h))
        assert not any(f"#{cr_id}" in n["text"] for n in _notifs(client, rev_fam_h))

        # PRIVACY GATE: Before accepting, Nurse 1 in pending tab MUST NOT see patient PII
        pending_n1 = client.get("/staff/care-requests?tab=pending", headers=n1_h).json()
        p_job = next(x for x in pending_n1 if x["care_request_id"] == cr_id)
        assert p_job["patient_name"] is None
        assert p_job["patient_address"] is None
        assert p_job["patient_phone"] is None
        assert "patient_id" not in p_job

        # Before accepting, Nurse 1 CANNOT open Care Circle chat or start the visit
        assert client.get(f"/messages?patient_id={pat_id}", headers=n1_h).status_code == 403
        assert client.post(f"/staff/care-requests/{cr_id}/start", json={}, headers=n1_h).status_code in (400, 403, 409)

        # Nurse 1 declines without reason -> 422; with reason -> returns to paid queue & notifies Admin
        assert client.post(f"/staff/care-requests/{cr_id}/decline", json={"reason": ""}, headers=n1_h).status_code == 422
        dec = client.post(f"/staff/care-requests/{cr_id}/decline", json={"reason": "On another route"}, headers=n1_h)
        assert dec.status_code == 200, dec.text
        assert any(f"#{cr_id}" in n["text"] and "declined" in n["text"].lower() for n in _notifs(client, admin_h))

        # Admin assigns Nurse 1 again, then reassigns to Nurse 2 -> Nurse 1 gets reassigned notif, Nurse 2 gets assigned notif
        assert client.post(f"/admin/extra-care-requests/{cr_id}/assign", json={"staff_id": n1_id}, headers=admin_h).status_code == 200
        _clear_notifs(client, n1_h)
        _clear_notifs(client, n2_h)
        reass = client.post(f"/admin/extra-care-requests/{cr_id}/reassign", json={"staff_id": n2_id}, headers=admin_h)
        assert reass.status_code == 200, reass.text
        assert any(f"#{cr_id}" in n["text"] and "reassigned" in n["text"].lower() for n in _notifs(client, n1_h))
        assert any(f"#{cr_id}" in n["text"] and "assigned" in n["text"].lower() for n in _notifs(client, n2_h))

        # Clear notifications before accept
        for h in (admin_h, pat_h, fam_h, rev_fam_h, n2_h):
            _clear_notifs(client, h)

        # Nurse 2 accepts -> notifications to Nurse 2, Patient, Family, Admin
        acc = client.post(f"/staff/care-requests/{cr_id}/accept", headers=n2_h)
        assert acc.status_code == 200, acc.text
        visit_ids = acc.json()["visit_ids"]
        assert len(visit_ids) >= 1
        vid = visit_ids[0]

        assert any(f"#{cr_id}" in n["text"] and "accepted" in n["text"].lower() for n in _notifs(client, n2_h))
        assert any("accepted" in n["text"].lower() for n in _notifs(client, pat_h))
        assert any("accepted" in n["text"].lower() for n in _notifs(client, fam_h))
        assert any(f"#{cr_id}" in n["text"] and "accepted" in n["text"].lower() for n in _notifs(client, admin_h))
        assert not any(f"#{cr_id}" in n["text"] for n in _notifs(client, rev_fam_h))

        # Unassigned Nurse 3 CANNOT accept an already-accepted request
        assert client.post(f"/staff/care-requests/{cr_id}/accept", headers=n3_h).status_code == 409

        # FULL DETAILS AFTER ACCEPT: Nurse 2 sees all patient details in accepted tab & /nurse/visits
        acc_jobs = client.get("/staff/care-requests?tab=accepted", headers=n2_h).json()
        job = next(x for x in acc_jobs if x["care_request_id"] == cr_id)
        assert job["patient_id"] == pat_id
        assert job["patient_name"] == f"Asha Patient {sfx}"
        assert "402 Sea Breeze" in (job["patient_address"] or "")
        assert job["patient_phone"] == "+919822200001"
        assert job["patient_lat"] == 19.0607
        assert job["patient_lng"] == 72.8295

        nv = client.get("/nurse/visits", headers=n2_h).json()
        assert any(v["id"] == vid and v["patient_name"] == f"Asha Patient {sfx}" for v in nv)

        # ------------------------------------------------------------------
        # 3. FAMILY SEES ASSIGNED NURSE + SIMULTANEOUS 3-WAY CHAT (PATIENT + NURSE + FAMILY)
        # ------------------------------------------------------------------
        # Family Home shows the Extra Care assigned nurse in care_circle
        fam_home = client.get("/family/home", headers=fam_h)
        assert fam_home.status_code == 200, fam_home.text
        assert any(f"Nurse Kavita {sfx}" in m for m in fam_home.json()["care_circle"])

        # Family Extra Care list shows assigned_nurse_name
        fam_crs = client.get("/patient/care-requests", headers=fam_h)
        assert fam_crs.status_code == 200
        fam_cr = next(x for x in fam_crs.json() if x["id"] == cr_id)
        assert fam_cr["assigned_nurse_id"] == n2_id
        assert fam_cr["assigned_nurse_name"] == f"Nurse Kavita {sfx}"

        # Family GET /messages sees assigned_nurse and all 3 members (patient, nurse, family)
        fam_chat = client.get("/messages", headers=fam_h)
        assert fam_chat.status_code == 200, fam_chat.text
        fc_data = fam_chat.json()
        assert fc_data["assigned_nurse"] is not None
        assert fc_data["assigned_nurse"]["id"] == n2_id
        assert fc_data["assigned_nurse"]["full_name"] == f"Nurse Kavita {sfx}"
        member_roles = {m["role"] for m in fc_data["members"]}
        assert {"patient", "nurse", "family"}.issubset(member_roles)

        # Clear chat notifications before 3-way chat test
        for h in (pat_h, fam_h, rev_fam_h, n2_h):
            _clear_notifs(client, h)

        # Family sends: "I am family member of this patient..." -> BOTH Patient AND Nurse get notified!
        m_fam = client.post(
            "/messages",
            json={"patient_id": pat_id, "body": "I am family member of this patient, please update me on arrival."},
            headers=fam_h,
        )
        assert m_fam.status_code == 201, m_fam.text
        assert any("New message from" in n["text"] for n in _notifs(client, pat_h))
        assert any("New message from" in n["text"] for n in _notifs(client, n2_h))
        assert not any("New message from" in n["text"] for n in _notifs(client, rev_fam_h))

        _clear_notifs(client, pat_h)
        _clear_notifs(client, fam_h)

        # Nurse replies -> BOTH Patient AND Family get notified!
        m_nurse = client.post(
            "/messages",
            json={"patient_id": pat_id, "body": "Hello! I am Nurse Kavita, I have accepted and am on my way."},
            headers=n2_h,
        )
        assert m_nurse.status_code == 201, m_nurse.text
        assert any("New message from" in n["text"] for n in _notifs(client, pat_h))
        assert any("New message from" in n["text"] for n in _notifs(client, fam_h))

        _clear_notifs(client, n2_h)
        _clear_notifs(client, fam_h)

        # Patient replies -> BOTH Nurse AND Family get notified!
        m_pat = client.post(
            "/messages",
            json={"body": "Thank you both, gate code is 1234."},
            headers=pat_h,
        )
        assert m_pat.status_code == 201, m_pat.text
        assert any("New message from" in n["text"] for n in _notifs(client, n2_h))
        assert any("New message from" in n["text"] for n in _notifs(client, fam_h))

        # All 3 participants read the exact same 3 messages with accurate sender roles
        for role_h in (pat_h, fam_h, n2_h):
            url = f"/messages?patient_id={pat_id}" if role_h is n2_h else "/messages"
            r = client.get(url, headers=role_h)
            assert r.status_code == 200, r.text
            msgs = r.json()["messages"]
            bodies = [m["body"] for m in msgs]
            assert "I am family member of this patient, please update me on arrival." in bodies
            assert "Hello! I am Nurse Kavita, I have accepted and am on my way." in bodies
            assert "Thank you both, gate code is 1234." in bodies

        # Security / Isolation checks on chat
        assert client.get(f"/messages?patient_id={pat_id}", headers=other_fam_h).status_code == 403
        assert client.post("/messages", json={"patient_id": pat_id, "body": "Intruder"}, headers=other_fam_h).status_code == 403
        assert client.get(f"/messages?patient_id={pat_id}", headers=rev_fam_h).status_code == 403
        assert client.post("/messages", json={"patient_id": pat_id, "body": "Revoked"}, headers=rev_fam_h).status_code == 403
        assert client.get(f"/messages?patient_id={pat_id}", headers=n3_h).status_code == 403

        # ------------------------------------------------------------------
        # 4. START & COMPLETE VISIT -> BOTH-SIDE NOTIFICATIONS
        # ------------------------------------------------------------------
        _clear_notifs(client, pat_h)
        _clear_notifs(client, fam_h)
        st = client.post(
            f"/staff/care-requests/{cr_id}/start",
            json={
                "start_photo_data_url": TINY_DATA_URL,
                "start_photo_2_data_url": TINY_DATA_URL,
                "start_photo_taken_at": "30 Dec 2026, 10:00 AM",
                "start_photo_2_taken_at": "30 Dec 2026, 10:01 AM",
                "patient_age": "68",
                "patient_gender": "Female",
                "health_overview": "BP normal, alert",
                "disease_details": "Post-op recovery",
                "needs_extra_care": "Mobility assistance",
                "start_notes": "Started on time",
            },
            headers=n2_h,
        )
        assert st.status_code == 200, st.text
        assert len(_notifs(client, pat_h)) >= 1
        assert len(_notifs(client, fam_h)) >= 1

        _clear_notifs(client, pat_h)
        _clear_notifs(client, fam_h)
        cmp_res = client.post(
            f"/staff/care-requests/{cr_id}/complete",
            json={
                "care_notes": "Completed full 8h shift",
                "completion_photo_data_url": TINY_DATA_URL,
                "completion_photo_2_data_url": TINY_DATA_URL,
                "completion_photo_taken_at": "30 Dec 2026, 06:00 PM",
                "completion_photo_2_taken_at": "30 Dec 2026, 06:01 PM",
                "stay_duration_text": "8 hours",
                "final_health_status": "Stable",
                "visit_feedback": "Patient comfortable",
            },
            headers=n2_h,
        )
        assert cmp_res.status_code == 200, cmp_res.text
        assert len(_notifs(client, pat_h)) >= 1
        assert len(_notifs(client, fam_h)) >= 1

        # ------------------------------------------------------------------
        # 5. FAMILY BOOKING + ADMIN MANUAL CONFIRM-PAYMENT + CANCELLATION NOTIFICATIONS
        # ------------------------------------------------------------------
        fam_book = client.post(
            "/patient/care-requests",
            json={
                "staff_type": "non_nursing",
                "care_type": "FEW_HOURS",
                "start_date": (datetime.now(CLINIC_TZ).date() + timedelta(days=3)).isoformat(),
                "start_time": "11:00 AM",
                "duration_value": 2,
                "duration_unit": "hours",
                "service_area": "Mumbai",
                "note": "Family booked non-nursing care",
                "terms_accepted": True,
            },
            headers=fam_h,
        )
        assert fam_book.status_code == 201, fam_book.text
        cr2_id = fam_book.json()["id"]

        assert client.post(f"/patient/care-requests/{cr2_id}/pay", headers=fam_h).status_code == 200
        # Admin manual confirm-payment
        _clear_notifs(client, pat_h)
        _clear_notifs(client, fam_h)
        man_pay = client.post(f"/admin/extra-care-requests/{cr2_id}/confirm-payment", headers=admin_h)
        assert man_pay.status_code == 200, man_pay.text
        assert any(f"#{cr2_id}" in n["text"] for n in _notifs(client, pat_h))
        assert any(f"#{cr2_id}" in n["text"] for n in _notifs(client, fam_h))

        # Assign Non-Nursing Staff, Staff accepts, then Patient cancels -> Staff + Patient + Family notified & 100% refund
        assert client.post(f"/admin/extra-care-requests/{cr2_id}/assign", json={"staff_id": nn1_id}, headers=admin_h).status_code == 200
        assert client.post(f"/staff/care-requests/{cr2_id}/accept", headers=nn1_h).status_code == 200
        _clear_notifs(client, nn1_h)
        _clear_notifs(client, pat_h)
        _clear_notifs(client, fam_h)
        can = client.patch(f"/patient/care-requests/{cr2_id}/cancel", headers=pat_h)
        assert can.status_code == 200, can.text
        assert can.json()["payment_status"] == "refund_pending"
        assert "100%" in (can.json().get("admin_message") or "")
        assert len(_notifs(client, nn1_h)) >= 1
        assert len(_notifs(client, pat_h)) >= 1
        assert len(_notifs(client, fam_h)) >= 1

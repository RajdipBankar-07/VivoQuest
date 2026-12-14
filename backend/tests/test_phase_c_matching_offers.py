"""Phase C tests: broadcast matching, first-accept-wins concurrency, late-joining staff, reminders, and auto-refund."""

import hashlib
import hmac
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.auth import hash_password
from app.config import settings
from app.database import SessionLocal
from app.main import app
from app.matching_service import run_extra_care_matching_sweep
from app.models import (
    CareRequest,
    ExtraCareMatchingConfig,
    ExtraCarePayment,
    ExtraCareRateCard,
    Notification,
    NurseProfile,
    NurseUnavailability,
    Patient,
    PatientLocation,
    PlatformFeeConfig,
    Role,
    StaffOffer,
    User,
    Visit,
    VisitAssignmentHistory,
)
from app.seed import seed_roles_and_admin


def _login(client: TestClient, email: str, password: str = "TestPass123!") -> str:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def _ensure_user(email: str, role_name: str, full_name: str, phone: str = "+919800000000") -> int:
    db = SessionLocal()
    try:
        seed_roles_and_admin(db, hash_password)
        u = db.query(User).filter(User.email == email).first()
        if not u:
            role = db.query(Role).filter(Role.name == role_name).first()
            u = User(
                email=email,
                full_name=full_name,
                phone=phone,
                password_hash=hash_password("TestPass123!"),
                role_id=role.id,
                is_active=True,
            )
            db.add(u)
            db.commit()
            db.refresh(u)
        return u.id
    finally:
        db.close()


def _ensure_patient(email: str = "pcb_pat@vivoquest.com", name: str = "PhaseC Broadcast Patient") -> tuple[int, int]:
    uid = _ensure_user(email, "patient", name, phone="+919811111111")
    db = SessionLocal()
    try:
        pat = db.query(Patient).filter(Patient.patient_user_id == uid).first()
        if not pat:
            pat = Patient(care_patient_id=f"care-pcb-{uid}", patient_user_id=uid, created_by=uid)
            db.add(pat)
            db.commit()
            db.refresh(pat)
        loc = db.query(PatientLocation).filter(PatientLocation.patient_id == pat.id).first()
        if not loc:
            loc = PatientLocation(
                patient_id=pat.id,
                home_lat=19.0760,
                home_lng=72.8777,
                label="Andheri West, Mumbai",
            )
            db.add(loc)
            db.commit()
        return uid, pat.id
    finally:
        db.close()


def _ensure_staff(
    email: str,
    full_name: str,
    *,
    staff_type: str = "non_nursing",
    gender: str = "female",
    verified: bool = True,
    city: str = "Mumbai",
    lat: float = 19.0800,
    lng: float = 72.8800,
) -> int:
    uid = _ensure_user(email, "nurse", full_name, phone="+919822222222")
    db = SessionLocal()
    try:
        prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == uid).first()
        if not prof:
            prof = NurseProfile(nurse_id=uid)
            db.add(prof)
        prof.staff_type = staff_type
        prof.gender = gender
        prof.id_verification_status = "VERIFIED" if verified else "UNVERIFIED"
        prof.is_active = True
        prof.city = city
        prof.service_zones = [city]
        prof.home_lat = lat
        prof.home_lng = lng
        db.commit()
        return uid
    finally:
        db.close()


def _seed_rate_and_fee(staff_type: str = "non_nursing", day_paise: int = 30000, fee_pct: int = 40) -> None:
    db = SessionLocal()
    try:
        db.query(ExtraCareRateCard).filter(ExtraCareRateCard.staff_type == staff_type).delete()
        db.add(
            ExtraCareRateCard(
                staff_type=staff_type,
                day_hourly_rate_paise=day_paise,
                night_hourly_rate_paise=day_paise,
                night_start_hour=22,
                night_end_hour=6,
                minimum_hours=2,
                flat_24h_rate_paise=None,
                currency="INR",
                is_active=True,
            )
        )
        db.query(PlatformFeeConfig).filter(PlatformFeeConfig.staff_type == staff_type).delete()
        db.add(PlatformFeeConfig(staff_type=staff_type, fee_percent=fee_pct))
        db.commit()
    finally:
        db.close()


def _reset_all_non_nursing_unverified() -> None:
    db = SessionLocal()
    try:
        db.query(NurseProfile).update({"id_verification_status": "UNVERIFIED"})
        db.commit()
    finally:
        db.close()


def _cleanup() -> None:
    db = SessionLocal()
    try:
        db.query(StaffOffer).delete()
        db.query(VisitAssignmentHistory).delete()
        db.query(Visit).filter(Visit.care_request_id.isnot(None)).delete()
        db.query(ExtraCarePayment).delete()
        db.query(CareRequest).delete()
        db.query(ExtraCareMatchingConfig).delete()
        db.query(NurseUnavailability).delete()
        db.query(Notification).delete()
        db.commit()
    finally:
        db.close()


def _create_paid_request(
    client: TestClient,
    pat_tok: str,
    *,
    staff_type: str = "non_nursing",
    care_type: str = "FEW_HOURS",
    gender_preference: str = "any",
    days_ahead: int = 3,
    start_time: str = "10:00 AM",
) -> dict:
    start_date = (datetime.now(timezone.utc) + timedelta(days=days_ahead)).date().isoformat()
    cr = client.post(
        "/patient/care-requests",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": staff_type,
            "care_type": care_type,
            "gender_preference": gender_preference,
            "start_date": start_date,
            "start_time": start_time,
            "duration_value": 2,
            "duration_unit": "hours",
            "note": "Need help with meals and mobility",
            "terms_accepted": True,
        },
    )
    assert cr.status_code == 201, cr.text
    req_id = cr.json()["id"]
    pay = client.post(f"/patient/care-requests/{req_id}/pay", headers={"Authorization": f"Bearer {pat_tok}"})
    assert pay.status_code == 200, pay.text
    mock = client.post(f"/patient/care-requests/{req_id}/mock-pay", headers={"Authorization": f"Bearer {pat_tok}"}, json={"outcome": "paid"})
    assert mock.status_code == 200, mock.text
    return client.get("/patient/care-requests", headers={"Authorization": f"Bearer {pat_tok}"}).json()[0]


def test_broadcast_to_all_eligible_and_excludes_ineligible():
    _cleanup()
    _reset_all_non_nursing_unverified()
    _, pat_id = _ensure_patient()
    _seed_rate_and_fee("non_nursing")

    elig1 = _ensure_staff("pcb_e1@vivoquest.com", "Eligible One", staff_type="non_nursing", gender="female", verified=True)
    elig2 = _ensure_staff("pcb_e2@vivoquest.com", "Eligible Two", staff_type="non_nursing", gender="female", verified=True)
    wrong_type = _ensure_staff("pcb_wt@vivoquest.com", "Wrong Type", staff_type="nursing", gender="female", verified=True)
    unver = _ensure_staff("pcb_uv@vivoquest.com", "Unverified", staff_type="non_nursing", gender="female", verified=False)
    wrong_gender = _ensure_staff("pcb_wg@vivoquest.com", "Wrong Gender", staff_type="non_nursing", gender="male", verified=True)
    unavail = _ensure_staff("pcb_ua@vivoquest.com", "Unavailable", staff_type="non_nursing", gender="female", verified=True)
    overlap = _ensure_staff("pcb_ov@vivoquest.com", "Overlapping", staff_type="non_nursing", gender="female", verified=True)
    outside = _ensure_staff("pcb_out@vivoquest.com", "Outside Area", staff_type="non_nursing", gender="female", verified=True, city="Pune", lat=18.5204, lng=73.8567)

    target_date = (datetime.now(timezone.utc) + timedelta(days=4)).date().isoformat()
    db = SessionLocal()
    try:
        db.add(
            NurseUnavailability(
                nurse_id=unavail,
                start_at=datetime.fromisoformat(f"{target_date}T00:00:00+00:00"),
                end_at=datetime.fromisoformat(f"{target_date}T23:59:59+00:00"),
                type="LEAVE",
                status="APPROVED",
            )
        )
        db.add(
            Visit(
                patient_id=pat_id,
                nurse_id=overlap,
                visit_date=target_date,
                visit_time="10:00 AM",
                status="CONFIRMED",
                duration_minutes=60,
            )
        )
        db.commit()
    finally:
        db.close()

    client = TestClient(app)
    pat_tok = _login(client, "pcb_pat@vivoquest.com")
    cr = _create_paid_request(client, pat_tok, staff_type="non_nursing", gender_preference="female", days_ahead=4)
    assert cr["status"] == "matching"

    db = SessionLocal()
    try:
        offers = db.query(StaffOffer).filter(StaffOffer.care_request_id == cr["id"]).all()
        staff_ids = {o.staff_id for o in offers}
        assert staff_ids == {elig1, elig2}, f"got={staff_ids}, outside={outside}, overlap={overlap}, unavail={unavail}, wg={wrong_gender}, uv={unver}, wt={wrong_type}"
        assert staff_ids.isdisjoint({wrong_type, unver, wrong_gender, unavail, overlap, outside})
    finally:
        db.close()


def test_simultaneous_accepts_only_one_wins_and_vanishes_for_others():
    _cleanup()
    _reset_all_non_nursing_unverified()
    _ensure_patient()
    _seed_rate_and_fee("non_nursing")

    _ensure_staff("pcb_r1@vivoquest.com", "Racer One", staff_type="non_nursing", verified=True)
    _ensure_staff("pcb_r2@vivoquest.com", "Racer Two", staff_type="non_nursing", verified=True)

    client = TestClient(app)
    pat_tok = _login(client, "pcb_pat@vivoquest.com")
    cr = _create_paid_request(client, pat_tok, staff_type="non_nursing", days_ahead=5)
    req_id = cr["id"]

    t1 = _login(client, "pcb_r1@vivoquest.com")
    t2 = _login(client, "pcb_r2@vivoquest.com")
    assert len(client.get("/staff/requests/open", headers={"Authorization": f"Bearer {t1}"}).json()) == 1
    assert len(client.get("/staff/requests/open", headers={"Authorization": f"Bearer {t2}"}).json()) == 1

    def _accept(tok: str):
        c = TestClient(app)
        return c.post(f"/staff/requests/{req_id}/accept", headers={"Authorization": f"Bearer {tok}"})

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(_accept, [t1, t2]))

    codes = sorted(r.status_code for r in responses)
    assert codes == [200, 409]
    loser = next(r for r in responses if r.status_code == 409)
    assert "already been taken" in loser.json()["detail"].lower()

    # After accept, other offer is 'taken' and vanishes from GET /staff/requests/open
    assert client.get("/staff/requests/open", headers={"Authorization": f"Bearer {t1}"}).json() == []
    assert client.get("/staff/requests/open", headers={"Authorization": f"Bearer {t2}"}).json() == []

    db = SessionLocal()
    try:
        statuses = sorted(o.status for o in db.query(StaffOffer).filter(StaffOffer.care_request_id == req_id).all())
        assert statuses == ["accepted", "taken"]
    finally:
        db.close()


def test_decline_hides_only_for_that_staff_and_pii_hidden():
    _cleanup()
    _reset_all_non_nursing_unverified()
    _ensure_patient()
    _seed_rate_and_fee("non_nursing", day_paise=30000, fee_pct=40)

    _ensure_staff("pcb_d1@vivoquest.com", "Decliner One", staff_type="non_nursing", verified=True)
    _ensure_staff("pcb_d2@vivoquest.com", "Keeper Two", staff_type="non_nursing", verified=True)

    client = TestClient(app)
    pat_tok = _login(client, "pcb_pat@vivoquest.com")
    cr = _create_paid_request(client, pat_tok, staff_type="non_nursing", days_ahead=6)
    req_id = cr["id"]

    t1 = _login(client, "pcb_d1@vivoquest.com")
    t2 = _login(client, "pcb_d2@vivoquest.com")

    open_list = client.get("/staff/requests/open", headers={"Authorization": f"Bearer {t1}"}).json()
    assert len(open_list) == 1
    row_json = json.dumps(open_list[0])
    assert "PhaseC Broadcast Patient" not in row_json
    assert "9811111111" not in row_json
    assert "60000" not in row_json
    assert "platform_fee" not in open_list[0]
    assert "patient_price" not in open_list[0]
    assert open_list[0]["area"] == "Andheri West, Mumbai"
    assert open_list[0]["staff_amount_paise"] == 36000

    # Staff 1 declines -> hidden only for Staff 1
    dec = client.post(f"/staff/requests/{req_id}/decline", headers={"Authorization": f"Bearer {t1}"}, json={"reason": "Too far"})
    assert dec.status_code == 200
    assert client.get("/staff/requests/open", headers={"Authorization": f"Bearer {t1}"}).json() == []
    assert len(client.get("/staff/requests/open", headers={"Authorization": f"Bearer {t2}"}).json()) == 1


def test_late_joining_eligible_staff_receives_open_request():
    _cleanup()
    _reset_all_non_nursing_unverified()
    _ensure_patient()
    _seed_rate_and_fee("non_nursing")
    admin_id = _ensure_user("pcb_admin@vivoquest.com", "admin", "PhaseC Admin")
    assert admin_id > 0

    _ensure_staff("pcb_init@vivoquest.com", "Initial Staff", staff_type="non_nursing", verified=True)
    late_id = _ensure_staff("pcb_late@vivoquest.com", "Late Staff", staff_type="non_nursing", verified=False)

    client = TestClient(app)
    pat_tok = _login(client, "pcb_pat@vivoquest.com")
    admin_tok = _login(client, "pcb_admin@vivoquest.com")
    late_tok = _login(client, "pcb_late@vivoquest.com")

    cr = _create_paid_request(client, pat_tok, staff_type="non_nursing", days_ahead=7)
    assert client.get("/staff/requests/open", headers={"Authorization": f"Bearer {late_tok}"}).json() == []

    # Admin verifies late staff -> late staff immediately receives the open request
    ver = client.patch(
        f"/admin/nurses/{late_id}/id-verification",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"status": "VERIFIED"},
    )
    assert ver.status_code == 200, ver.text
    late_open = client.get("/staff/requests/open", headers={"Authorization": f"Bearer {late_tok}"}).json()
    assert len(late_open) == 1
    assert late_open[0]["care_request_id"] == cr["id"]


def test_reminders_max_two_deadline_single_refund_and_double_webhook():
    _cleanup()
    _reset_all_non_nursing_unverified()
    _ensure_patient()
    _seed_rate_and_fee("non_nursing")
    _ensure_user("pcb_admin@vivoquest.com", "admin", "PhaseC Admin")
    staff_id = _ensure_staff("pcb_rem@vivoquest.com", "Reminder Staff", staff_type="non_nursing", verified=True)

    client = TestClient(app)
    pat_tok = _login(client, "pcb_pat@vivoquest.com")
    start_date = (datetime.now(timezone.utc) + timedelta(days=8)).date().isoformat()
    cr_res = client.post(
        "/patient/care-requests",
        headers={"Authorization": f"Bearer {pat_tok}"},
        json={
            "staff_type": "non_nursing",
            "care_type": "FEW_HOURS",
            "start_date": start_date,
            "start_time": "10:00 AM",
            "duration_value": 2,
            "duration_unit": "hours",
            "note": "Need help with bathing and meals",
            "terms_accepted": True,
        },
    ).json()
    req_id = cr_res["id"]
    order_id = client.post(f"/patient/care-requests/{req_id}/pay", headers={"Authorization": f"Bearer {pat_tok}"}).json()["gateway_order_id"]

    wh_secret = (settings.razorpay_webhook_secret or "dev-webhook-secret").encode("utf-8")
    body = json.dumps({"gateway_order_id": order_id, "gateway_payment_id": "pay_pcb_1", "amount_paise": 60000, "status": "paid"}).encode("utf-8")
    sig = hmac.new(wh_secret, body, hashlib.sha256).hexdigest()

    # Double webhook creates only 1 offer for staff_id
    assert client.post("/payments/webhook", content=body, headers={"X-Razorpay-Signature": sig}).status_code == 200
    assert client.post("/payments/webhook", content=body, headers={"X-Razorpay-Signature": sig}).status_code == 200

    db = SessionLocal()
    try:
        assert db.query(StaffOffer).filter(StaffOffer.care_request_id == req_id).count() == 1

        # Trigger 3 reminder intervals -> max 2 reminders sent
        for _ in range(3):
            cr_row = db.query(CareRequest).filter(CareRequest.id == req_id).first()
            cr_row.matching_started_at = datetime.now(timezone.utc) - timedelta(hours=5)
            cr_row.last_reminder_at = datetime.now(timezone.utc) - timedelta(hours=3)
            db.commit()
            run_extra_care_matching_sweep(db)

        cr_row = db.query(CareRequest).filter(CareRequest.id == req_id).first()
        assert cr_row.reminder_count == 2
        staff_rem_notifs = (
            db.query(Notification)
            .filter(Notification.user_id == staff_id, Notification.text.ilike("%Reminder:%"))
            .count()
        )
        assert staff_rem_notifs == 2

        # Deadline passes -> single idempotent refund
        cr_row.matching_deadline_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        db.commit()
        s1 = run_extra_care_matching_sweep(db)
        s2 = run_extra_care_matching_sweep(db)
        assert s1["refunded_requests"] == 1
        assert s2["refunded_requests"] == 0

        cr_after = db.query(CareRequest).filter(CareRequest.id == req_id).first()
        pay_after = db.query(ExtraCarePayment).filter(ExtraCarePayment.care_request_id == req_id).first()
        assert cr_after.status == "refunded"
        assert pay_after.status == "refunded"
    finally:
        db.close()


def test_price_snapshot_unchanged_after_rate_card_edit():
    _cleanup()
    _reset_all_non_nursing_unverified()
    _ensure_patient()
    _seed_rate_and_fee("non_nursing", day_paise=30000, fee_pct=40)
    _ensure_staff("pcb_snap@vivoquest.com", "Snap Staff", staff_type="non_nursing", verified=True)

    client = TestClient(app)
    pat_tok = _login(client, "pcb_pat@vivoquest.com")
    cr = _create_paid_request(client, pat_tok, staff_type="non_nursing", days_ahead=9)

    s_tok = _login(client, "pcb_snap@vivoquest.com")
    acc = client.post(f"/staff/requests/{cr['id']}/accept", headers={"Authorization": f"Bearer {s_tok}"})
    assert acc.status_code == 200, acc.text
    visit_id = acc.json()["visit_ids"][0]

    db = SessionLocal()
    try:
        for rc in db.query(ExtraCareRateCard).filter(ExtraCareRateCard.staff_type == "non_nursing").all():
            rc.day_hourly_rate_paise = 99900
        for fc in db.query(PlatformFeeConfig).filter(PlatformFeeConfig.staff_type == "non_nursing").all():
            fc.fee_percent = 10
        db.commit()

        v = db.query(Visit).filter(Visit.id == visit_id).first()
        assert v.price_total_paise == 60000
        assert v.platform_fee_percent == 40
        assert v.staff_amount_paise == 36000
    finally:
        db.close()

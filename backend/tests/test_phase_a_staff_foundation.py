import base64
from fastapi.testclient import TestClient

from app.main import app, _seed_phase_a_defaults
from app.database import SessionLocal
from app.models import AuditLog, NurseProfile, PlatformFeeConfig, Role, User
from app.auth import hash_password


def _ensure_user(db, email: str, role_name: str, full_name: str):
    role = db.query(Role).filter(Role.name == role_name).first()
    if not role:
        role = Role(name=role_name)
        db.add(role)
        db.flush()
    u = db.query(User).filter(User.email == email).first()
    if not u:
        u = User(
            email=email,
            password_hash=hash_password("Pass@1234"),
            full_name=full_name,
            role_id=role.id,
        )
        db.add(u)
        db.flush()
    if role_name == "nurse":
        prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == u.id).first()
        if not prof:
            db.add(
                NurseProfile(
                    nurse_id=u.id,
                    work_phone="+919876543210",
                    share_phone_with_colleagues=True,
                )
            )
    db.commit()
    return u.id


def _login(client: TestClient, email: str) -> str:
    res = client.post("/auth/login", json={"email": email, "password": "Pass@1234"})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_phase_a_platform_fees_id_docs_and_payouts():
    db = SessionLocal()
    try:
        _seed_phase_a_defaults(db)
        staff_id = _ensure_user(db, "phasea_staff@vivoquest.com", "nurse", "Attendant Kavita")
        _ensure_user(db, "phasea_admin@vivoquest.com", "admin", "Admin PhaseA")
        _ensure_user(db, "phasea_patient@vivoquest.com", "patient", "Patient PhaseA")
    finally:
        db.close()

    client = TestClient(app)
    staff_tok = _login(client, "phasea_staff@vivoquest.com")
    admin_tok = _login(client, "phasea_admin@vivoquest.com")
    pat_tok = _login(client, "phasea_patient@vivoquest.com")

    # 1. Platform fees: non_nursing seeded at 40, nursing unset
    fees_res = client.get("/admin/platform-fees", headers={"Authorization": f"Bearer {admin_tok}"})
    assert fees_res.status_code == 200, fees_res.text
    fees = fees_res.json()
    assert fees["current"]["non_nursing"]["fee_percent"] == 40
    assert fees["current"]["nursing"] is None
    assert fees["nursing_fee_unset"] is True

    # RBAC: staff/patient cannot access admin platform-fees
    assert client.get("/admin/platform-fees", headers={"Authorization": f"Bearer {staff_tok}"}).status_code == 403
    assert client.get("/admin/platform-fees", headers={"Authorization": f"Bearer {pat_tok}"}).status_code == 403

    # Admin sets nursing fee and checks history
    post_fee = client.post(
        "/admin/platform-fees",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"staff_type": "nursing", "fee_percent": 20, "note": "Launch nursing fee"},
    )
    assert post_fee.status_code == 201, post_fee.text
    fees_after = client.get("/admin/platform-fees", headers={"Authorization": f"Bearer {admin_tok}"}).json()
    assert fees_after["current"]["nursing"]["fee_percent"] == 20
    assert fees_after["nursing_fee_unset"] is False

    # 2. Staff type & gender update via Admin
    prof_res = client.put(
        f"/admin/nurses/{staff_id}/profile",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "staff_type": "non_nursing",
            "gender": "female",
            "work_phone": "+919876543210",
            "city": "Mumbai",
            "service_zones": ["Mumbai"],
        },
    )
    assert prof_res.status_code == 200, prof_res.text

    me_res = client.get("/nurse/me", headers={"Authorization": f"Bearer {staff_tok}"})
    assert me_res.status_code == 200
    assert me_res.json()["staff_type"] == "non_nursing"

    # 3. ID document types & private upload (reject >4 digits)
    dt_res = client.get("/staff/id-document-types", headers={"Authorization": f"Bearer {staff_tok}"})
    assert dt_res.status_code == 200
    codes = [d["code"] for d in dt_res.json()["items"]]
    assert "government_photo_id" in codes

    tiny_img = base64.b64encode(b"\xff\xd8\xff\xe0test-jpeg-bytes").decode("ascii")
    bad_upload = client.post(
        "/nurse/id-documents",
        headers={"Authorization": f"Bearer {staff_tok}"},
        json={"doc_type": "government_photo_id", "last4": "123456789012", "image_base64": tiny_img},
    )
    assert bad_upload.status_code == 400

    good_upload = client.post(
        "/nurse/id-documents",
        headers={"Authorization": f"Bearer {staff_tok}"},
        json={"doc_type": "government_photo_id", "last4": "4321", "image_base64": tiny_img},
    )
    assert good_upload.status_code == 201, good_upload.text
    view_url = good_upload.json()["view_url"]
    assert view_url.startswith("/files/signed-id-doc?token=")

    # Signed URL serves bytes; tampered token rejected
    signed_get = client.get(view_url)
    assert signed_get.status_code == 200
    assert signed_get.content.startswith(b"\xff\xd8")
    assert client.get("/files/signed-id-doc?token=tampered").status_code == 403

    # Admin verifies ID
    ver_res = client.patch(
        f"/admin/nurses/{staff_id}/id-verification",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"status": "VERIFIED"},
    )
    assert ver_res.status_code == 200
    assert ver_res.json()["id_verification_status"] == "VERIFIED"

    # 4. Payout details: encrypted storage, masked view, Admin reveal audited
    payout_patch = client.patch(
        "/nurse/payout-details",
        headers={"Authorization": f"Bearer {staff_tok}"},
        json={
            "upi_id": "kavita@okaxis",
            "bank_account_number": "123456789012",
            "ifsc": "HDFC0001234",
            "account_name": "Kavita Sharma",
        },
    )
    assert payout_patch.status_code == 200, payout_patch.text
    pdata = payout_patch.json()
    assert pdata["has_payout_details"] is True
    assert pdata["upi_masked"] == "ka***@okaxis"
    assert pdata["bank_last4"] == "9012"
    assert "123456789012" not in str(pdata)

    # Admin view with reveal=true + audit log check
    adm_pay = client.get(
        f"/admin/nurses/{staff_id}/payout-details?reveal=true",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert adm_pay.status_code == 200
    assert adm_pay.json()["upi_id"] == "kavita@okaxis"
    assert adm_pay.json()["bank_account_number"] == "123456789012"

    # Patient/staff cannot call admin payout endpoint
    assert (
        client.get(
            f"/admin/nurses/{staff_id}/payout-details",
            headers={"Authorization": f"Bearer {staff_tok}"},
        ).status_code
        == 403
    )

    db = SessionLocal()
    try:
        audit = (
            db.query(AuditLog)
            .filter(AuditLog.action == "admin_viewed_staff_payout", AuditLog.resource == f"nurse:{staff_id}")
            .first()
        )
        assert audit is not None
    finally:
        db.close()

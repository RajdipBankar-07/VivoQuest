from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient

from app.main import app
from app.database import SessionLocal
from app.models import User, Role, NurseProfile
from app.auth import hash_password


def _ensure_user(db, email: str, role_name: str, full_name: str, org_id: str = "default"):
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
            prof = NurseProfile(
                nurse_id=u.id,
                organization_id=org_id,
                work_phone="+919876543210",
                share_phone_with_colleagues=True,
                city="Mumbai",
                service_zones=["Mumbai"],
                languages=["English", "Marathi"],
            )
            db.add(prof)
        else:
            prof.organization_id = org_id
    db.commit()
    return u.id


def _login(client: TestClient, email: str) -> str:
    res = client.post("/auth/login", json={"email": email, "password": "Pass@1234"})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_nurse_profile_privacy_certificates_and_availability():
    db = SessionLocal()
    try:
        priya_id = _ensure_user(db, "more_priya@vivoquest.com", "nurse", "Nurse Priya More", "default")
        asha_id = _ensure_user(db, "more_asha@vivoquest.com", "nurse", "Nurse Asha More", "default")
        other_org_id = _ensure_user(db, "more_other@vivoquest.com", "nurse", "Nurse Other Org", "other_org")
        _ensure_user(db, "more_admin@vivoquest.com", "admin", "Admin More")
        _ensure_user(db, "more_patient@vivoquest.com", "patient", "Patient More")
    finally:
        db.close()

    client = TestClient(app)
    priya_tok = _login(client, "more_priya@vivoquest.com")
    asha_tok = _login(client, "more_asha@vivoquest.com")
    other_tok = _login(client, "more_other@vivoquest.com")
    admin_tok = _login(client, "more_admin@vivoquest.com")
    pat_tok = _login(client, "more_patient@vivoquest.com")

    # 1. Priya updates profile including home_address, education, certificates, weekly_availability
    patch_res = client.patch(
        "/nurse/profile",
        headers={"Authorization": f"Bearer {priya_tok}"},
        json={
            "full_name": "Nurse Priya More",
            "work_phone": "+919820011223",
            "home_address": "Flat 402, Secret Home, Mumbai",
            "languages": ["English", "मराठी"],
            "service_zones": ["Mumbai", "Bhayandar"],
            "education": [
                {
                    "id": "edu-1",
                    "title": "BSc Nursing",
                    "institute": "KEM College",
                    "year": "2019",
                }
            ],
            "certificates": [
                {
                    "id": "cert-1",
                    "title": "Basic Life Support",
                    "institute": "AHA",
                    "year": "2024",
                }
            ],
            "weekly_availability": {
                "mon": {"enabled": True, "start": "8:00 AM", "end": "5:00 PM"},
                "tue": {"enabled": False, "start": "8:00 AM", "end": "5:00 PM"},
                "wed": {"enabled": True, "start": "8:00 AM", "end": "5:00 PM"},
                "thu": {"enabled": True, "start": "8:00 AM", "end": "5:00 PM"},
                "fri": {"enabled": True, "start": "8:00 AM", "end": "5:00 PM"},
                "sat": {"enabled": False, "start": "8:00 AM", "end": "5:00 PM"},
                "sun": {"enabled": False, "start": "8:00 AM", "end": "5:00 PM"},
            },
        },
    )
    assert patch_res.status_code == 200, patch_res.text
    pdata = patch_res.json()
    assert pdata["home_address"] == "Flat 402, Secret Home, Mumbai"
    assert pdata["completeness_pct"] > 50
    assert pdata["certificates"][0]["status"] == "Waiting for admin"

    # 2. Same-org colleague (Asha) CANNOT see Priya's home_address or unverified certificates
    col_res = client.get(
        f"/nurse/colleagues/{priya_id}/profile",
        headers={"Authorization": f"Bearer {asha_tok}"},
    )
    assert col_res.status_code == 200, col_res.text
    cdata = col_res.json()
    assert "home_address" not in cdata
    assert cdata["work_phone"] == "+919820011223"
    assert cdata["verified_certificates"] == []

    # 3. Different-org nurse CANNOT view colleague profile
    other_res = client.get(
        f"/nurse/colleagues/{priya_id}/profile",
        headers={"Authorization": f"Bearer {other_tok}"},
    )
    assert other_res.status_code == 403

    # 4. Nurse or Patient CANNOT call admin profile endpoint
    assert (
        client.get(
            f"/admin/nurses/{priya_id}/profile",
            headers={"Authorization": f"Bearer {asha_tok}"},
        ).status_code
        == 403
    )
    assert (
        client.get(
            f"/admin/nurses/{priya_id}/profile",
            headers={"Authorization": f"Bearer {pat_tok}"},
        ).status_code
        == 403
    )
    assert (
        client.get(
            f"/nurse/colleagues/{priya_id}/profile",
            headers={"Authorization": f"Bearer {pat_tok}"},
        ).status_code
        == 403
    )

    # 5. Admin CAN read full profile including home_address and verify certificate
    adm_res = client.get(
        f"/admin/nurses/{priya_id}/profile",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert adm_res.status_code == 200, adm_res.text
    assert adm_res.json()["home_address"] == "Flat 402, Secret Home, Mumbai"

    ver_res = client.patch(
        f"/admin/nurses/{priya_id}/certificates/cert-1",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"kind": "certificate", "status": "Verified"},
    )
    assert ver_res.status_code == 200, ver_res.text
    assert ver_res.json()["status"] == "Verified"

    # Now Asha sees the verified certificate
    col_res2 = client.get(
        f"/nurse/colleagues/{priya_id}/profile",
        headers={"Authorization": f"Bearer {asha_tok}"},
    )
    assert col_res2.status_code == 200
    assert len(col_res2.json()["verified_certificates"]) == 1

    # 6. Leave & Unavailability GET/POST + Problem Report + Admin Session Revoke
    start = (datetime.now(timezone.utc) + timedelta(days=5)).strftime("%Y-%m-%dT00:00:00Z")
    end = (datetime.now(timezone.utc) + timedelta(days=6)).strftime("%Y-%m-%dT23:59:59Z")
    leave_post = client.post(
        "/nurse/unavailability",
        headers={"Authorization": f"Bearer {priya_tok}"},
        json={"start_at": start, "end_at": end, "type": "LEAVE", "reason": "Family event"},
    )
    assert leave_post.status_code in (200, 201), leave_post.text

    leave_list = client.get(
        "/nurse/unavailability",
        headers={"Authorization": f"Bearer {priya_tok}"},
    )
    assert leave_list.status_code == 200, leave_list.text
    assert len(leave_list.json()["items"]) >= 1

    rep_res = client.post(
        "/nurse/report-problem",
        headers={"Authorization": f"Bearer {priya_tok}"},
        json={"note": "Test bug report", "build_label": "Build test", "device_info": "iOS"},
    )
    assert rep_res.status_code == 200
    assert rep_res.json()["ok"] is True

    rev_res = client.post(
        f"/admin/users/{priya_id}/revoke-sessions",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert rev_res.status_code == 200
    assert rev_res.json()["ok"] is True

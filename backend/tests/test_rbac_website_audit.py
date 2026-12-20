import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import FamilyConsent


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, f"Login failed for {email}: {res.text}"
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, full_name: str, do_login: bool = True):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": full_name,
            "password": "User123!",
            "role": role,
            **({"work_phone": "+919800000066"} if role == "nurse" else {}),
        },
    )
    if not do_login:
        return res.json()["id"], {}
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_rbac_admin_endpoints_and_family_cross_patient_isolation():
    suffix = uuid.uuid4().hex[:6]
    fake_p1 = {"id": str(uuid.uuid4()), "name": "P1", "gender": "female", "year_of_birth": 1966, "phone_number": "+919876543210", "address": "BLR"}
    fake_p2 = {"id": str(uuid.uuid4()), "name": "P2", "gender": "male", "year_of_birth": 1960, "phone_number": "+919876543211", "address": "MUM"}

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        pat1_uid, pat1_h = _ensure_user(client, admin_h, f"pat1_rb_{suffix}@vivoquest.com", "patient", "Pat One")
        pat2_uid, _ = _ensure_user(client, admin_h, f"pat2_rb_{suffix}@vivoquest.com", "patient", "Pat Two")
        _, nurse_h = _ensure_user(client, admin_h, f"nur_rb_{suffix}@vivoquest.com", "nurse", "Nurse Rb")
        fam1_email = f"fam1_rb_{suffix}@vivoquest.com"
        fam1_uid, _ = _ensure_user(client, admin_h, fam1_email, "family", "Fam One", do_login=False)

        with patch("app.main.care_client.create_patient", side_effect=[fake_p1, fake_p2]):
            p1_id = client.post("/admin/patients", headers=admin_h, json={"name": "P1", "age": 60, "sex": "female", "phone": "+919876543210", "address": "BLR"}).json()["id"]
            p2_id = client.post("/admin/patients", headers=admin_h, json={"name": "P2", "age": 66, "sex": "male", "phone": "+919876543211", "address": "MUM"}).json()["id"]

        client.post(f"/admin/patients/{p1_id}/link-user", headers=admin_h, json={"user_id": pat1_uid})
        client.post(f"/admin/patients/{p2_id}/link-user", headers=admin_h, json={"user_id": pat2_uid})

        db = SessionLocal()
        try:
            db.add(
                FamilyConsent(
                    patient_id=p1_id,
                    family_user_id=fam1_uid,
                    granted_by_user_id=pat1_uid,
                    can_view_visits=True,
                    can_view_care_plan=True,
                    can_view_reports=True,
                    can_view_checkins=True,
                    is_active=True,
                    invite_status="ACCEPTED",
                )
            )
            db.commit()
        finally:
            db.close()

        fam1_h = _login_headers(client, fam1_email, "User123!")

        admin_get_endpoints = [
            "/admin/patients",
            "/admin/store/products",
            f"/admin/patients/{p1_id}/messages/audit",
            f"/admin/patients/{p1_id}/emergency-contact",
        ]
        for ep in admin_get_endpoints:
            for role_name, hdr in [("patient", pat1_h), ("nurse", nurse_h), ("family", fam1_h)]:
                r = client.get(ep, headers=hdr)
                assert r.status_code == 403, f"{role_name} got {r.status_code} on GET {ep}"

        # Family of P1 must NOT read P2's data
        for ep in [
            f"/patients/{p2_id}/plans",
            f"/patients/{p2_id}/trends",
            f"/family/patients/{p2_id}/checkins",
        ]:
            r = client.get(ep, headers=fam1_h)
            assert r.status_code == 403, f"fam1 got {r.status_code} on GET {ep}"

        # Family cannot list P1's family members (admin/patient only)
        assert client.get(f"/patients/{p1_id}/family", headers=fam1_h).status_code == 403

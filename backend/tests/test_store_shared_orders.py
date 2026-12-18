import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models import FamilyConsent, Notification, Product


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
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
            **({"work_phone": "+919800000088"} if role == "nurse" else {}),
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


def test_care_circle_store_orders_visibility_duplicates_join_and_removal():
    suffix = uuid.uuid4().hex[:6]
    fake_p1 = {
        "id": str(uuid.uuid4()),
        "name": "Asha Devi",
        "gender": "female",
        "year_of_birth": 1965,
        "phone_number": "+919876543210",
        "address": "12 MG Road, Bengaluru",
    }
    fake_p2 = {
        "id": str(uuid.uuid4()),
        "name": "Other Patient",
        "gender": "male",
        "year_of_birth": 1960,
        "phone_number": "+919876543211",
        "address": "99 Park Street",
    }

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        pat1_uid, pat1_h = _ensure_user(client, admin_h, f"pat1_st_{suffix}@vivoquest.com", "patient", "Asha Devi")
        pat2_uid, pat2_h = _ensure_user(client, admin_h, f"pat2_st_{suffix}@vivoquest.com", "patient", "Other Patient")
        _, nurse_h = _ensure_user(client, admin_h, f"nurse_st_{suffix}@vivoquest.com", "nurse", "Priya Nurse")
        fam1_email = f"fam1_st_{suffix}@vivoquest.com"
        fam2_email = f"fam2_st_{suffix}@vivoquest.com"
        fam3_email = f"fam3_st_{suffix}@vivoquest.com"
        fam1_uid, _ = _ensure_user(client, admin_h, fam1_email, "family", "Rajdip Sen", do_login=False)
        fam2_uid, _ = _ensure_user(client, admin_h, fam2_email, "family", "Meera Sen", do_login=False)
        fam3_uid, _ = _ensure_user(client, admin_h, fam3_email, "family", "Kiran Sen", do_login=False)

        with patch("app.main.care_client.create_patient", side_effect=[fake_p1, fake_p2]):
            p1_id = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Asha Devi", "age": 61, "sex": "female", "phone": "+919876543210", "address": "12 MG Road, Bengaluru"},
            ).json()["id"]
            p2_id = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Other Patient", "age": 66, "sex": "male", "phone": "+919876543211", "address": "99 Park Street"},
            ).json()["id"]

        client.post(f"/admin/patients/{p1_id}/link-user", headers=admin_h, json={"user_id": pat1_uid})
        client.post(f"/admin/patients/{p2_id}/link-user", headers=admin_h, json={"user_id": pat2_uid})

        db = SessionLocal()
        try:
            past_join = datetime.now(timezone.utc) - timedelta(hours=2)
            c1 = FamilyConsent(
                patient_id=p1_id,
                family_user_id=fam1_uid,
                granted_by_user_id=pat1_uid,
                is_active=True,
                chat_joined_at=past_join,
            )
            c2 = FamilyConsent(
                patient_id=p1_id,
                family_user_id=fam2_uid,
                granted_by_user_id=pat1_uid,
                is_active=True,
                chat_joined_at=past_join,
            )
            prod1 = Product(
                name=f"BP Monitor {suffix}",
                short_description="Digital BP cuff",
                price_inr=2500,
                category="Monitoring",
                buy_link="https://example.com/bp",
                seller_name="MedEquip",
                is_active=True,
            )
            prod2 = Product(
                name=f"Walker {suffix}",
                short_description="Folding walker",
                price_inr=1800,
                category="Mobility",
                buy_link="https://example.com/walker",
                seller_name="CareMobility",
                is_active=True,
            )
            prod3 = Product(
                name=f"Pulse Ox {suffix}",
                short_description="Fingertip oximeter",
                price_inr=1200,
                category="Monitoring",
                buy_link="https://example.com/ox",
                seller_name="MedEquip",
                is_active=True,
            )
            db.add_all([c1, c2, prod1, prod2, prod3])
            db.commit()
            db.refresh(prod1)
            db.refresh(prod2)
            db.refresh(prod3)
            prod1_id, prod2_id, prod3_id = prod1.id, prod2.id, prod3.id
        finally:
            db.close()

        fam1_h = _login_headers(client, fam1_email, "User123!")
        fam2_h = _login_headers(client, fam2_email, "User123!")

        with patch("app.main.care_client.get_patient", return_value=fake_p1):
            # 1. Nurse and another patient cannot access Care Circle orders
            assert client.get("/store/orders", headers=nurse_h).status_code == 403
            assert client.post("/store/orders/check-duplicates", headers=nurse_h, json={"product_ids": [prod1_id]}).status_code == 403
            assert client.get("/store/orders", headers=pat2_h).json() == []

            # 2. Family A (Rajdip) buys prod1 & pays
            cr1 = client.post("/store/orders", headers=fam1_h, json={"items": [{"product_id": prod1_id, "quantity": 1}]})
            assert cr1.status_code == 201
            o1_id = cr1.json()["order"]["id"]
            assert client.post(f"/store/orders/{o1_id}/mock-pay", headers=fam1_h).status_code == 200

            # Patient AND Family B both see Rajdip's order (without payment details)
            pat1_orders = client.get("/store/orders", headers=pat1_h).json()
            fam2_orders = client.get("/store/orders", headers=fam2_h).json()
            assert [o["id"] for o in pat1_orders] == [o1_id]
            assert [o["id"] for o in fam2_orders] == [o1_id]
            assert fam2_orders[0]["ordered_by_name"] == "Rajdip"
            assert fam2_orders[0]["is_mine"] is False
            assert "gateway_payment_id" not in fam2_orders[0]
            assert "receipt_number" not in fam2_orders[0]

            # 3. Patient buys prod2 & pays; Family A and Family B both see it
            cr2 = client.post("/store/orders", headers=pat1_h, json={"items": [{"product_id": prod2_id, "quantity": 1}]})
            o2_id = cr2.json()["order"]["id"]
            assert client.post(f"/store/orders/{o2_id}/mock-pay", headers=pat1_h).status_code == 200

            assert {o["id"] for o in client.get("/store/orders", headers=fam1_h).json()} == {o1_id, o2_id}
            assert {o["id"] for o in client.get("/store/orders", headers=fam2_h).json()} == {o1_id, o2_id}

            # 4. Duplicate check works between every pair:
            # Family A -> Patient & Family B (for prod1)
            assert "Rajdip already ordered this" in client.post(
                "/store/orders/check-duplicates", headers=pat1_h, json={"product_ids": [prod1_id]}
            ).json()["warnings"][0]["message"]
            assert "Rajdip already ordered this" in client.post(
                "/store/orders/check-duplicates", headers=fam2_h, json={"product_ids": [prod1_id]}
            ).json()["warnings"][0]["message"]
            # Patient -> Family A & Family B (for prod2)
            assert "Asha already ordered this" in client.post(
                "/store/orders/check-duplicates", headers=fam1_h, json={"product_ids": [prod2_id]}
            ).json()["warnings"][0]["message"]
            assert "Asha already ordered this" in client.post(
                "/store/orders/check-duplicates", headers=fam2_h, json={"product_ids": [prod2_id]}
            ).json()["warnings"][0]["message"]

            # 5. Family B buys prod3 -> duplicate check triggers for Family A & Patient
            cr3 = client.post("/store/orders", headers=fam2_h, json={"items": [{"product_id": prod3_id, "quantity": 1}]})
            o3_id = cr3.json()["order"]["id"]
            assert client.post(f"/store/orders/{o3_id}/mock-pay", headers=fam2_h).status_code == 200
            assert "Meera already ordered this" in client.post(
                "/store/orders/check-duplicates", headers=fam1_h, json={"product_ids": [prod3_id]}
            ).json()["warnings"][0]["message"]
            assert "Meera already ordered this" in client.post(
                "/store/orders/check-duplicates", headers=pat1_h, json={"product_ids": [prod3_id]}
            ).json()["warnings"][0]["message"]

            # 6. Notifications sent to all other members (not buyer)
            db = SessionLocal()
            try:
                assert any("Rajdip ordered" in n.text for n in db.query(Notification).filter(Notification.user_id == fam2_uid).all())
                assert any("Rajdip ordered" in n.text for n in db.query(Notification).filter(Notification.user_id == pat1_uid).all())
                assert any("Meera ordered" in n.text for n in db.query(Notification).filter(Notification.user_id == fam1_uid).all())

                # 7. New family member (fam3) joins NOW -> does NOT see older orders (o1, o2, o3)
                c3 = FamilyConsent(
                    patient_id=p1_id,
                    family_user_id=fam3_uid,
                    granted_by_user_id=pat1_uid,
                    is_active=True,
                    chat_joined_at=datetime.now(timezone.utc) + timedelta(seconds=1),
                )
                db.add(c3)
                db.commit()
            finally:
                db.close()

            fam3_h = _login_headers(client, fam3_email, "User123!")
            assert client.get("/store/orders", headers=fam3_h).json() == []

            # 8. Remove fam1 -> loses access to shared orders (o2, o3), keeps own past receipt (o1)
            db = SessionLocal()
            try:
                c1_row = db.query(FamilyConsent).filter(FamilyConsent.family_user_id == fam1_uid).first()
                c1_row.is_active = False
                db.commit()
            finally:
                db.close()

            fam1_after = client.get("/store/orders", headers=fam1_h).json()
            assert [o["id"] for o in fam1_after] == [o1_id]
            assert fam1_after[0]["receipt_number"].startswith("VQ-ST-")

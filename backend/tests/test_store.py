from fastapi.testclient import TestClient

from app.auth import create_access_token
from app.database import SessionLocal
from app.main import app
from app.models import User


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={"email": email, "full_name": role, "password": "User123!", "role": role, **({"work_phone": "+919800000001"} if role == "nurse" else {})},
    )
    if role == "family":
        with SessionLocal() as db:
            u = db.query(User).filter(User.email == email).first()
            assert u is not None
            return u.id, {"Authorization": f"Bearer {create_access_token(u.id, 'family', u.token_version)}"}
    uid = (
        res.json()["id"]
        if res.status_code == 201
        else client.get("/auth/me", headers=_login_headers(client, email, "User123!")).json()["id"]
    )
    return uid, _login_headers(client, email, "User123!")


def test_store_rbac_https_validation_hide_and_click_tracking():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        _, nurse_h = _ensure_user(client, admin_h, "nurse_store@vivoquest.com", "nurse")
        _, pat_h = _ensure_user(client, admin_h, "pat_store@vivoquest.com", "patient")
        _, fam_h = _ensure_user(client, admin_h, "fam_store@vivoquest.com", "family")

        # 1. Seeded sample products are visible to patient, family, admin; 403 for nurse/doctor
        for h in (pat_h, fam_h, admin_h):
            r = client.get("/store/products", headers=h)
            assert r.status_code == 200
            assert len(r.json()) >= 6

        for bad_h in (nurse_h, doctor_h):
            assert client.get("/store/products", headers=bad_h).status_code == 403

        # 2. Only admin can add or edit products
        new_payload = {
            "name": "Digital Thermometer",
            "short_description": "Fast clinical thermometer",
            "price_inr": 450,
            "category": "Monitoring",
            "image_url": "https://example.com/therm.jpg",
            "buy_link": "https://www.amazon.in/dp/B000000001",
            "seller_name": "Amazon",
            "is_active": True,
        }
        for bad_h in (doctor_h, nurse_h, pat_h, fam_h):
            assert client.post("/admin/store/products", headers=bad_h, json=new_payload).status_code == 403
            assert client.get("/admin/store/products", headers=bad_h).status_code == 403

        # 3. Non-https buy links are rejected on create
        for bad_link in ("http://amazon.in/item", "javascript:alert(1)", "ftp://files.example.com/a", "amazon.in/item"):
            bad = {**new_payload, "buy_link": bad_link}
            r_bad = client.post("/admin/store/products", headers=admin_h, json=bad)
            assert r_bad.status_code == 400

        # Admin creates valid product
        created = client.post("/admin/store/products", headers=admin_h, json=new_payload)
        assert created.status_code == 201
        prod_id = created.json()["id"]
        assert created.json()["click_count"] == 0

        # Non-https buy links are also rejected on edit
        assert (
            client.put(
                f"/admin/store/products/{prod_id}",
                headers=admin_h,
                json={"buy_link": "http://flipkart.com/x"},
            ).status_code
            == 400
        )

        # 4. Category filter works
        mon = client.get("/store/products?category=Monitoring", headers=pat_h).json()
        assert any(p["id"] == prod_id for p in mon)
        assert all(p["category"] == "Monitoring" for p in mon)

        # 5. Click tracking increments by 1 per click (patient + family)
        c1 = client.post(f"/store/products/{prod_id}/click", headers=pat_h)
        assert c1.status_code == 200
        assert c1.json()["buy_link"] == "https://www.amazon.in/dp/B000000001"
        c2 = client.post(f"/store/products/{prod_id}/click", headers=fam_h)
        assert c2.status_code == 200

        # Nurse and doctor cannot click
        assert client.post(f"/store/products/{prod_id}/click", headers=nurse_h).status_code == 403
        assert client.post(f"/store/products/{prod_id}/click", headers=doctor_h).status_code == 403

        admin_list = client.get("/admin/store/products", headers=admin_h).json()
        mine = next(p for p in admin_list if p["id"] == prod_id)
        assert mine["click_count"] == 2

        # 6. Hiding a product removes it from /store/products, keeps it in /admin/store/products
        hide = client.put(f"/admin/store/products/{prod_id}", headers=admin_h, json={"is_active": False})
        assert hide.status_code == 200
        assert hide.json()["is_active"] is False

        public_ids = {p["id"] for p in client.get("/store/products", headers=pat_h).json()}
        assert prod_id not in public_ids

        admin_ids = {p["id"] for p in client.get("/admin/store/products", headers=admin_h).json()}
        assert prod_id in admin_ids

        # 7. Audit log recorded product_created and product_updated
        logs = client.get("/admin/audit-logs", headers=admin_h).json()
        actions = {e["action"] for e in logs}
        assert "product_created" in actions
        assert "product_updated" in actions


def test_public_store_safe_fields_pagination_availability_and_photos():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")

        # Create a product with a private upload path (must be stripped) and a valid product photo
        bad_photo_prod = client.post(
            "/admin/store/products",
            headers=admin_h,
            json={
                "name": "Private Photo Test Item",
                "short_description": "Testing photo sanitization",
                "price_inr": 1500,
                "category": "Monitoring",
                "image_url": "/uploads/reports/patient_123_secret.pdf",
                "buy_link": "https://www.amazon.in/dp/B000000002",
                "seller_name": "Secret Supplier Name",
                "is_active": True,
            },
        ).json()
        good_photo_prod = client.post(
            "/admin/store/products",
            headers=admin_h,
            json={
                "name": "Public WebP Test Item",
                "short_description": "Testing public webp photo",
                "price_inr": 2500,
                "category": "Monitoring",
                "image_url": "/store/images/sample.webp",
                "buy_link": "https://www.amazon.in/dp/B000000003",
                "seller_name": "Another Supplier",
                "is_active": True,
            },
        ).json()

        # Public endpoint works without auth and returns only safe fields
        r = client.get("/public/store/products?limit=24")
        assert r.status_code == 200
        assert "max-age=60" in r.headers.get("cache-control", "")
        body = r.json()
        assert body["limit"] == 24
        assert isinstance(body["items"], list)

        allowed_keys = {"id", "name", "category", "photo", "price", "short_description", "in_stock"}
        for item in body["items"]:
            assert set(item.keys()) == allowed_keys
            assert "seller_name" not in item
            assert "buy_link" not in item
            assert "is_active" not in item
            assert "created_at" not in item

        bad_item = next(p for p in body["items"] if p["id"] == bad_photo_prod["id"])
        assert bad_item["photo"] == ""
        good_item = next(p for p in body["items"] if p["id"] == good_photo_prod["id"])
        assert good_item["photo"] == "/store/images/sample.webp"

        # List limits & long search text validation
        assert client.get("/public/store/products?limit=51").status_code == 422
        assert client.get(f"/public/store/products?q={'a' * 120}").status_code == 422
        paged = client.get("/public/store/products?limit=2&offset=0").json()
        assert len(paged["items"]) == 2
        assert paged["has_more"] is True

        # Availability: switching off hides product immediately from public endpoints
        hide = client.put(
            f"/admin/store/products/{good_photo_prod['id']}",
            headers=admin_h,
            json={"is_active": False},
        )
        assert hide.status_code == 200
        after_hide = client.get("/public/store/products?limit=50").json()["items"]
        assert all(p["id"] != good_photo_prod["id"] for p in after_hide)
        assert client.get(f"/public/store/products/{good_photo_prod['id']}").status_code == 404


def test_checkout_price_safety_and_role_restriction():
    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        pat_h = _login_headers(client, "patient@vivoquest.com", "Patient123!")
        _, nurse_h = _ensure_user(client, admin_h, "nurse_store@vivoquest.com", "nurse")

        prod = client.post(
            "/admin/store/products",
            headers=admin_h,
            json={
                "name": "Server Price Product",
                "short_description": "Authoritative price test",
                "price_inr": 4200,
                "category": "Monitoring",
                "image_url": "",
                "buy_link": "https://www.amazon.in/dp/B000000004",
                "seller_name": "MedStore",
                "is_active": True,
            },
        ).json()

        # Admin and nurse cannot validate cart or place store orders
        assert (
            client.post(
                "/store/cart/validate",
                headers=admin_h,
                json={"items": [{"product_id": prod["id"], "quantity": 1}]},
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/store/cart/validate",
                headers=nurse_h,
                json={"items": [{"product_id": prod["id"], "quantity": 1}]},
            ).status_code
            == 403
        )

        # Patient sends tampered price in cart payload; server must ignore it and use 4200
        val = client.post(
            "/store/cart/validate",
            headers=pat_h,
            json={
                "items": [
                    {
                        "product_id": prod["id"],
                        "quantity": 2,
                        "price": 1,
                        "unit_price_inr": 1,
                    }
                ]
            },
        )
        assert val.status_code == 200
        assert val.json()["total_inr"] == 8400
        assert val.json()["items"][0]["unit_price_inr"] == 4200

        # Admin and nurse cannot place store orders either
        assert (
            client.post(
                "/store/orders",
                headers=admin_h,
                json={"items": [{"product_id": prod["id"], "quantity": 2}], "delivery_address": "123 MG Road, Pune"},
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/store/orders",
                headers=nurse_h,
                json={"items": [{"product_id": prod["id"], "quantity": 2}], "delivery_address": "123 MG Road, Pune"},
            ).status_code
            == 403
        )


def test_public_store_rate_limit_uses_forwarded_ip():
    import uuid
    ip1 = f"203.0.113.{(uuid.uuid4().int % 200) + 10}"
    ip2 = f"203.0.114.{(uuid.uuid4().int % 200) + 10}"
    with TestClient(app) as client:
        for _ in range(60):
            r = client.get("/public/store/products", headers={"X-Forwarded-For": ip1})
            assert r.status_code == 200

        blocked = client.get("/public/store/products", headers={"X-Forwarded-For": ip1})
        assert blocked.status_code == 429

        other_ip = client.get("/public/store/products", headers={"X-Forwarded-For": ip2})
        assert other_ip.status_code == 200


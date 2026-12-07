from fastapi.testclient import TestClient

from app.main import app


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

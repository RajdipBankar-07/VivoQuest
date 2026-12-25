import os
import tempfile
import time

from fastapi.testclient import TestClient

from app.auth import create_access_token, hash_password
from app.care_cases_router import create_care_case_doc_token
from app.database import SessionLocal
from app.main import app
from app.models import CareCase, CareCaseDocument, RateLimitEvent, Role, User


def _ensure_role(db, name: str) -> Role:
    r = db.query(Role).filter(Role.name == name).first()
    if not r:
        r = Role(name=name, description=name)
        db.add(r)
        db.commit()
        db.refresh(r)
    return r


def _ensure_user(db, email: str, role_name: str, full_name: str) -> User:
    u = db.query(User).filter(User.email == email).first()
    if u:
        return u
    role = _ensure_role(db, role_name)
    u = User(
        email=email,
        full_name=full_name,
        password_hash=hash_password("TestPass123!"),
        role_id=role.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


def test_stage6_idor_malicious_uploads_50x_rate_limit_and_2000_case_load():
    with tempfile.TemporaryDirectory() as tmpdir:
        os.environ["CARE_CASE_DOCS_DIR"] = tmpdir
        db = SessionLocal()
        try:
            db.query(RateLimitEvent).delete()
            admin = _ensure_user(db, "s6_admin@test.com", "admin", "S6 Admin")
            case_a = CareCase(
                case_number="VQ-CC-9961",
                public_token="tok_s6_a",
                full_name="Case A",
                phone="9876500061",
                email="a61@example.com",
                address="Addr A",
                city="Mumbai",
            )
            case_b = CareCase(
                case_number="VQ-CC-9962",
                public_token="tok_s6_b",
                full_name="Case B",
                phone="9876500062",
                email="b62@example.com",
                address="Addr B",
                city="Thane",
            )
            db.add_all([case_a, case_b])
            db.flush()
            doc_a = CareCaseDocument(
                care_case_id=case_a.id,
                original_filename="a.pdf",
                storage_path="tok_s6_a/a.pdf",
                mime_type="application/pdf",
                size_bytes=10,
                sha256="0" * 64,
            )
            doc_b = CareCaseDocument(
                care_case_id=case_b.id,
                original_filename="b.pdf",
                storage_path="tok_s6_b/b.pdf",
                mime_type="application/pdf",
                size_bytes=10,
                sha256="1" * 64,
            )
            db.add_all([doc_a, doc_b])
            db.commit()
            ca_id, cb_id, da_id, db_id = case_a.id, case_b.id, doc_a.id, doc_b.id
        finally:
            db.close()

        client = TestClient(app)

        # 1. IDOR check: token signed for (case_a, doc_a) cannot read case_b or doc_b
        tok_a = create_care_case_doc_token(ca_id, da_id, admin.id, ttl_seconds=300)
        assert client.get(f"/admin/care-cases/{cb_id}/documents/{da_id}?t={tok_a}").status_code == 403
        assert client.get(f"/admin/care-cases/{ca_id}/documents/{db_id}?t={tok_a}").status_code == 403
        assert client.get(f"/admin/care-cases/{cb_id}/documents/{db_id}?t={tok_a}").status_code == 403

        # 2. Malicious / oversized file checks
        base_form = {
            "full_name": "Test User",
            "phone": "9876500069",
            "email": "test69@example.com",
            "address": "123 Valid Address",
            "city": "Mumbai",
            "for_whom": "self",
            "consent_agreed": "true",
        }
        # Fake PDF (PE binary)
        r_fake = client.post(
            "/public/care-cases",
            data=base_form,
            files=[("files", ("fake.pdf", b"MZ\x90\x00notapdf", "application/pdf"))],
        )
        assert r_fake.status_code == 422

        # Script renamed as .pdf
        r_script = client.post(
            "/public/care-cases",
            data=base_form,
            files=[("files", ("evil.pdf", b"#!/bin/sh\necho pwned\n", "application/pdf"))],
        )
        assert r_script.status_code == 422

        # Huge file (> 10 MB)
        r_huge = client.post(
            "/public/care-cases",
            data=base_form,
            files=[("files", ("huge.pdf", b"%PDF-1.4\n" + (b"0" * (10 * 1024 * 1024 + 1)), "application/pdf"))],
        )
        assert r_huge.status_code == 422

        # 3. Submit form 50 times -> rate limit (429) triggers
        statuses = []
        for idx in range(50):
            f_data = dict(base_form)
            f_data["phone"] = f"987651{idx:04d}"
            resp = client.post(
                "/public/care-cases",
                data=f_data,
                files=[("files", ("rx.pdf", b"%PDF-1.4\n%ok", "application/pdf"))],
            )
            statuses.append(resp.status_code)
        assert 429 in statuses
        assert statuses.count(201) <= 10

        # 4. 2,000-case load test + cleanup
        db = SessionLocal()
        created_ids: list[int] = []
        try:
            bulk = [
                CareCase(
                    case_number=f"VQ-CC-B{i:04d}",
                    public_token=f"tok_bulk_{i:04d}",
                    full_name=f"Bulk Patient {i}",
                    phone=f"98000{i:05d}",
                    email=f"bulk{i}@example.com",
                    address="Mumbai Address",
                    city="Mumbai",
                    status="inquiry" if i % 2 == 0 else "plan_ready",
                )
                for i in range(2000)
            ]
            db.bulk_save_objects(bulk, return_defaults=True)
            db.commit()
            created_ids = [b.id for b in bulk]

            admin_hdr = {"Authorization": f"Bearer {create_access_token(admin.id, 'admin')}"}
            t0 = time.perf_counter()
            res = client.get("/admin/care-cases?tab=all&limit=50", headers=admin_hdr)
            elapsed = time.perf_counter() - t0
            assert res.status_code == 200
            payload = res.json()
            assert payload["counts"]["all"] >= 2000
            assert len(payload["items"]) == 50
            assert elapsed < 1.0, f"Too slow with 2,000 cases: {elapsed:.2f}s"
        finally:
            if created_ids:
                db.query(CareCase).filter(CareCase.id.in_(created_ids)).delete(synchronize_session=False)
                db.commit()
            db.close()

import io
import os
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from app.auth import create_access_token, hash_password
from app.database import SessionLocal
from app.main import app
from app.models import AuditLog, CareCase, CareCaseDocument, Notification, RateLimitEvent, Role, User


def _ensure_role(db, name: str) -> Role:
    r = db.query(Role).filter(Role.name == name).first()
    if not r:
        r = Role(name=name, description=name)
        db.add(r)
        db.commit()
        db.refresh(r)
    return r


def _ensure_user(db, email: str, role_name: str, full_name: str = "Test User") -> int:
    u = db.query(User).filter(User.email == email).first()
    if u:
        return u.id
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
    return u.id


def _make_jpeg_with_gps() -> bytes:
    img = Image.new("RGB", (20, 20), color=(100, 50, 200))
    exif = Image.Exif()
    # 34853 is GPSInfo IFD tag; 271 is Make
    exif[271] = "TestPhoneGPS"
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


def test_stage1_upload_exif_strip_bell_rbac_and_signed_doc():
    with tempfile.TemporaryDirectory() as tmpdir:
        os.environ["CARE_CASE_DOCS_DIR"] = tmpdir
        db = SessionLocal()
        try:
            db.query(RateLimitEvent).delete()
            db.query(Notification).delete()
            db.commit()
            admin = _ensure_user(db, "cc_admin@test.com", "admin", "CC Admin")
            coord = _ensure_user(db, "cc_coord@test.com", "care_coordinator", "CC Coord")
            doc_user = _ensure_user(db, "cc_doc@test.com", "doctor", "CC Doctor")
            nurse = _ensure_user(db, "cc_nurse@test.com", "nurse", "CC Nurse")
            patient = _ensure_user(db, "cc_pat@test.com", "patient", "CC Patient")
            family = _ensure_user(db, "cc_fam@test.com", "family", "CC Family")
        finally:
            db.close()

        client = TestClient(app)

        # 1. Honeypot blocks bot submission
        hp_res = client.post(
            "/public/care-cases",
            data={
                "full_name": "Bot User",
                "phone": "9876543210",
                "email": "bot@example.com",
                "address": "123 Street, Andheri",
                "city": "Mumbai",
                "for_whom": "self",
                "consent_agreed": "true",
                "website_hp": "http://spam.example.com",
            },
            files=[("files", ("rx.pdf", b"%PDF-1.4\n%test", "application/pdf"))],
        )
        assert hp_res.status_code == 422

        # 2. Fake PDF (magic bytes mismatch) rejected
        bad_magic = client.post(
            "/public/care-cases",
            data={
                "full_name": "Asha T",
                "phone": "9876543210",
                "email": "asha@example.com",
                "address": "123 Street, Andheri West",
                "city": "Mumbai",
                "for_whom": "self",
                "consent_agreed": "true",
            },
            files=[("files", ("fake.pdf", b"MZ\x90\x00notapdf", "application/pdf"))],
        )
        assert bad_magic.status_code == 422

        # 3. Valid upload with PDF + JPEG (with EXIF)
        jpg_bytes = _make_jpeg_with_gps()
        ok_res = client.post(
            "/public/care-cases",
            data={
                "full_name": "Asha T",
                "phone": "9876543210",
                "email": "asha@example.com",
                "address": "123 Street, Andheri West",
                "city": "Mumbai",
                "pincode": "400053",
                "for_whom": "family",
                "consent_agreed": "true",
            },
            files=[
                ("files", ("summary.pdf", b"%PDF-1.4\n%valid", "application/pdf")),
                ("files", ("photo.jpg", jpg_bytes, "image/jpeg")),
            ],
        )
        assert ok_res.status_code == 201, ok_res.text
        body = ok_res.json()
        assert body["ok"] is True
        assert body["case_number"].startswith("VQ-CC-")
        assert len(body["case_token"]) >= 20

        # Verify EXIF stripped on stored JPEG + Admin bell notification created
        db = SessionLocal()
        try:
            case = db.query(CareCase).filter(CareCase.case_number == body["case_number"]).first()
            assert case is not None
            assert case.status == "inquiry"
            assert case.for_whom == "family"
            docs = db.query(CareCaseDocument).filter(CareCaseDocument.care_case_id == case.id).all()
            assert len(docs) == 2
            jpg_doc = next(d for d in docs if d.mime_type == "image/jpeg")
            stored_jpg = (Path(tmpdir) / jpg_doc.storage_path).read_bytes()
            with Image.open(io.BytesIO(stored_jpg)) as im:
                assert len(im.getexif()) == 0

            bell = db.query(Notification).filter(Notification.user_id == admin).order_by(Notification.id.desc()).first()
            assert bell is not None
            assert case.case_number in bell.text
            assert "9876543210" not in bell.text
            case_id = case.id
        finally:
            db.close()

        # 4. RBAC: unauthenticated & non-admin/coordinator roles rejected
        assert client.get("/admin/care-cases").status_code == 401
        for uid, rname in [(doc_user, "doctor"), (nurse, "nurse"), (patient, "patient"), (family, "family")]:
            tok = create_access_token(uid, rname)
            r = client.get("/admin/care-cases", headers={"Authorization": f"Bearer {tok}"})
            assert r.status_code == 403, f"Expected 403 for {rname}, got {r.status_code}"

        # 5. Admin and care_coordinator can list, view, update notes, and open/download via signed URL
        coord_tok = create_access_token(coord, "care_coordinator")
        list_res = client.get("/admin/care-cases?tab=new", headers={"Authorization": f"Bearer {coord_tok}"})
        assert list_res.status_code == 200
        assert list_res.json()["counts"]["new"] >= 1

        det_res = client.get(f"/admin/care-cases/{case_id}", headers={"Authorization": f"Bearer {coord_tok}"})
        assert det_res.status_code == 200
        det = det_res.json()
        assert len(det["documents"]) == 2

        note_res = client.patch(
            f"/admin/care-cases/{case_id}/notes",
            json={"notes": "Called family, confirmed address."},
            headers={"Authorization": f"Bearer {coord_tok}"})
        assert note_res.status_code == 200
        assert note_res.json()["notes"] == "Called family, confirmed address."

        open_url = det["documents"][0]["open_url"]
        doc_res = client.get(open_url)
        assert doc_res.status_code == 200
        assert doc_res.headers.get("X-Content-Type-Options") == "nosniff"

        # Tampered token rejected
        assert client.get(open_url + "tamper").status_code == 403

        # Audit log recorded document view
        db = SessionLocal()
        try:
            audit = (
                db.query(AuditLog)
                .filter(AuditLog.action == "care_case_doc_viewed", AuditLog.user_id == coord)
                .first()
            )
            assert audit is not None
        finally:
            db.close()

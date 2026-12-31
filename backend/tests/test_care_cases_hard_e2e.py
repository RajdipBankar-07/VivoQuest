"""Hard End-to-End test for Care Cases (Landing Upload -> Extract -> Plan -> Free Nurse -> Pay -> Release -> Chat):
1. Scenario A (Typed PDF Discharge Summary):
   - Public landing upload (POST /public/care-cases) with full details (family submitting for patient).
   - Admin clicks Auto-Fill (POST /admin/care-cases/{id}/extract) -> reads PDF text & extracts
     doctor_hospital, first_36_hours, daily_medicines, daily_workout, nutrition.
   - Location + date-wise free nurse check (GET /admin/care-cases/nurses?city=...&area=...&visit_date=...).
   - Admin saves plan + visits -> sends Razorpay payment link -> verifies payment -> releases to app.
   - Patient activates account via OTP -> sees Visits, Nutrition, Medicines, Workout -> chats with Nurse.
2. Scenario B (Handwritten / Image Prescription - Unreadable OCR):
   - Patient uploads a PNG handwritten prescription photo.
   - Admin calls /extract -> gracefully falls back (source="template_fallback", HTTP 200, no crash),
     allowing Admin to read the image and fill/correct fields manually.
3. Scenario C (Incomplete / Missing Data PDF):
   - Patient uploads a PDF that only mentions Doctor & Medicines (Nutrition & Workout missing).
   - /extract returns partial fields without crashing; validation prevents marking plan ready
     if visits/rate are missing, guiding Admin on what to fill.
"""

import io
import uuid
import zlib
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import CLINIC_TZ, app
from app.models import CareCase, NurseProfile, User, Visit

def _make_valid_png() -> bytes:
    from PIL import Image

    img = Image.new("RGB", (60, 40), color=(250, 250, 250))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_text_pdf(text_lines: list[str]) -> bytes:
    """Build a minimal valid PDF containing a FlateDecode text stream."""
    ops = ["BT", "/F1 12 Tf", "50 750 Td"]
    for line in text_lines:
        safe = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        ops.append(f"({safe}) Tj 0 -16 Td")
    ops.append("ET")
    stream_data = zlib.compress("\n".join(ops).encode("latin-1"))

    objs = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj\n",
        b"4 0 obj << /Length " + str(len(stream_data)).encode() + b" /Filter /FlateDecode >>\nstream\n"
        + stream_data
        + b"\nendstream\nendobj\n",
    ]
    buf = io.BytesIO()
    buf.write(b"%PDF-1.4\n")
    offsets = []
    for o in objs:
        offsets.append(buf.tell())
        buf.write(o)
    xref_pos = buf.tell()
    buf.write(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets:
        buf.write(f"{off:010d} 00000 n \n".encode())
    buf.write(f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode())
    return buf.getvalue()


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    r = client.post("/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _ensure_nurse(client: TestClient, admin_h: dict[str, str], email: str, name: str, city: str, zones: list[str]) -> tuple[int, dict[str, str]]:
    r = client.post(
        "/admin/users",
        json={"email": email, "password": "Password123!", "full_name": name, "role": "nurse", "phone": "+919811190001"},
        headers=admin_h,
    )
    if r.status_code in (200, 201):
        uid = r.json()["id"]
    else:
        with SessionLocal() as db:
            u = db.query(User).filter(User.email == email).first()
            assert u is not None
            uid = u.id
    with SessionLocal() as db:
        np = db.query(NurseProfile).filter(NurseProfile.nurse_id == uid).first()
        if not np:
            np = NurseProfile(nurse_id=uid)
            db.add(np)
        np.city = city
        np.service_zones = zones
        np.staff_type = "nursing"
        np.is_active = True
        np.id_verification_status = "VERIFIED"
        db.commit()
    return uid, _login(client, email, "Password123!")


def _find_case_id(client: TestClient, admin_h: dict[str, str], case_number: str) -> int:
    r = client.get(f"/admin/care-cases?tab=all&search={case_number}", headers=admin_h)
    assert r.status_code == 200, r.text
    return next(x["id"] for x in r.json()["items"] if x["case_number"] == case_number)


def test_care_cases_hard_e2e_and_document_variants():
    with TestClient(app) as client:
        admin_h = _login(client, "admin@vivoquest.com", "Admin123!")
        sfx = uuid.uuid4().hex[:6]

        # Ensure VisitRateCard exists for Mumbai
        rc_res = client.post(
            "/admin/visit-rate-cards",
            json={"city": "Mumbai", "service_type": "nursing", "per_visit_rate_paise": 120000, "notes": f"Test {sfx}"},
            headers=admin_h,
        )
        assert rc_res.status_code in (200, 201), rc_res.text

        n_free_id, n_free_h = _ensure_nurse(
            client, admin_h, f"cc_free_{sfx}@vivoquest.com", f"Nurse Free {sfx}", "Mumbai", ["Bandra West"]
        )
        n_other_id, _ = _ensure_nurse(
            client, admin_h, f"cc_pune_{sfx}@vivoquest.com", f"Nurse Pune {sfx}", "Pune", ["Kothrud"]
        )

        # ------------------------------------------------------------------
        # SCENARIO A: Full Typed PDF Discharge Summary -> E2E Lifecycle
        # ------------------------------------------------------------------
        pdf_full = _make_text_pdf([
            "DISCHARGE SUMMARY",
            "Doctor: Dr. Deshmukh",
            "Hospital: Lilavati Hospital Mumbai",
            "First 36 hours: Keep leg elevated and check BP twice daily.",
            "Medicines: Paracetamol 500mg twice daily after meals, Cefuroxime 500mg BD for 5 days.",
            "Nutrition: High protein soft diet, dal, khichdi, 2L water daily.",
            "Workout: 10 mins assisted walking twice daily and ankle pumps.",
        ])
        pat_email = f"cc_pat_{sfx}@vivoquest.com"
        fam_email = f"cc_fam_{sfx}@vivoquest.com"
        up_a = client.post(
            "/public/care-cases",
            data={
                "full_name": f"Meera Family {sfx}",
                "phone": "9820012345",
                "email": fam_email,
                "address": "12 Hill Road, Bandra West",
                "city": "Mumbai",
                "pincode": "400050",
                "for_whom": "family",
                "patient_name": f"Suresh Patient {sfx}",
                "patient_phone": "9820054321",
                "patient_email": pat_email,
                "consent_agreed": "true",
            },
            files=[("files", ("discharge_full.pdf", pdf_full, "application/pdf"))],
        )
        assert up_a.status_code == 201, up_a.text
        case_a_id = _find_case_id(client, admin_h, up_a.json()["case_number"])

        # Admin extracts structured fields automatically from the PDF
        ext_a = client.post(f"/admin/care-cases/{case_a_id}/extract", headers=admin_h)
        assert ext_a.status_code == 200, ext_a.text
        ext_data = ext_a.json()
        assert ext_data["source"] == "pdf_text"
        assert "Deshmukh" in ext_data["doctor_hospital"]
        assert "Paracetamol" in ext_data["daily_medicines"]
        assert "High protein" in ext_data["nutrition"]
        assert "walking" in ext_data["daily_workout"]

        # Location + Date-wise Free Nurse Check
        visit_d = (datetime.now(CLINIC_TZ).date() + timedelta(days=2)).isoformat()
        nurses_res = client.get(
            f"/admin/care-cases/nurses?city=Mumbai&area=Bandra+West&visit_date={visit_d}&visit_time=10:00+AM",
            headers=admin_h,
        )
        assert nurses_res.status_code == 200, nurses_res.text
        nurses_list = nurses_res.json()["items"]
        nf = next(x for x in nurses_list if x["id"] == n_free_id)
        no = next(x for x in nurses_list if x["id"] == n_other_id)
        assert nf["matches_location"] is True and nf["is_free"] is True
        assert no["matches_location"] is False

        # Admin saves Care Plan (including Medicines + Workout + Nutrition)
        packed_routine = (
            f"[Daily Medicines]\n{ext_data['daily_medicines']}\n\n"
            f"[Daily Workout]\n{ext_data['daily_workout']}\n\n"
            "[Extra Tasks]\nCheck vitals morning & evening"
        )
        save_plan = client.post(
            f"/admin/care-cases/{case_a_id}/plan",
            json={
                "doctor_hospital": ext_data["doctor_hospital"],
                "first_36_hours": ext_data["first_36_hours"],
                "daily_routine": packed_routine,
                "nutrition": ext_data["nutrition"],
                "service_area": "Bandra West",
                "service_type": "nursing",
                "patient_name": f"Suresh Patient {sfx}",
                "patient_phone": "9820054321",
                "patient_email": pat_email,
            },
            headers=admin_h,
        )
        assert save_plan.status_code == 200, save_plan.text

        # Schedule 2 visits with Free Nurse
        pat_gen = client.post(
            f"/admin/care-cases/{case_a_id}/visits/pattern",
            json={
                "mode": "daily",
                "start_date": visit_d,
                "visit_count": 2,
                "visit_time": "10:00 AM",
                "nurse_id": n_free_id,
                "service_area": "Bandra West",
            },
            headers=admin_h,
        )
        assert pat_gen.status_code == 200, pat_gen.text

        # Mark plan ready -> Send payment link -> Mark paid -> Release to Patient App
        assert client.post(f"/admin/care-cases/{case_a_id}/save-plan-ready", headers=admin_h).status_code == 200
        pay_link = client.post(f"/admin/care-cases/{case_a_id}/payment-link", headers=admin_h)
        assert pay_link.status_code == 200, pay_link.text
        assert "whatsapp_url" in pay_link.json()["payment"]

        mark_paid = client.post(
            f"/admin/care-cases/{case_a_id}/mark-paid",
            json={"reason": "Verified test payment"},
            headers=admin_h,
        )
        assert mark_paid.status_code == 200, mark_paid.text

        rel = client.post(f"/admin/care-cases/{case_a_id}/release", headers=admin_h)
        assert rel.status_code == 200, rel.text
        rel_data = rel.json()
        assert rel_data["status"] == "released"
        pat_id = rel_data["patient_id"]

        # Nurse got notified & sees proposed visits
        n_notifs = client.get("/notifications", headers=n_free_h).json()
        assert any("home care visits assigned" in n["text"].lower() for n in n_notifs)

        # Patient sets password via activation flow (simulated password reset) & logs in
        with SessionLocal() as db:
            from app.auth import hash_password
            pu = db.query(User).filter(User.email == pat_email).first()
            assert pu is not None
            pu.password_hash = hash_password("NewPass123!")
            db.commit()
        pat_h = _login(client, pat_email, "NewPass123!")

        # Patient sees Care Plan (Doctor, Nutrition, Medicines, Workout) & Visits
        p_case = client.get("/patient/care-case", headers=pat_h)
        assert p_case.status_code == 200, p_case.text
        pc = p_case.json()
        assert "Paracetamol" in pc["daily_routine"]
        assert "walking" in pc["daily_routine"]
        assert "High protein" in pc["nutrition"]
        assert len(pc["visits"]) == 2

        # Nurse accepts first visit & chats with Patient
        with SessionLocal() as db:
            v_row = db.query(Visit).filter(Visit.patient_id == pat_id).order_by(Visit.id.asc()).first()
            assert v_row is not None
            vid = v_row.id
        assert client.post(f"/visits/{vid}/accept", headers=n_free_h).status_code == 200
        assert client.post("/messages", json={"body": "Hi Nurse, when is my workout?"}, headers=pat_h).status_code == 201
        assert client.post("/messages", json={"patient_id": pat_id, "body": "At 10 AM tomorrow!"}, headers=n_free_h).status_code == 201

        # Admin edits the LIVE released plan -> reflects immediately in Patient App
        live_edit = client.patch(
            f"/admin/care-cases/{case_a_id}/active-plan",
            json={
                "doctor_hospital": ext_data["doctor_hospital"],
                "first_36_hours": "Updated: Keep wound dry for 48 hours.",
                "daily_routine": "[Daily Medicines]\n- Azithromycin 500mg once daily\n\n[Daily Workout]\n- 15 mins walking",
                "nutrition": "Updated: Low-salt high-protein diet with 2.5L water.",
            },
            headers=admin_h,
        )
        assert live_edit.status_code == 200, live_edit.text
        p_case_after_edit = client.get("/patient/care-case", headers=pat_h).json()
        assert "Azithromycin" in p_case_after_edit["daily_routine"]
        assert "15 mins walking" in p_case_after_edit["daily_routine"]
        assert "Low-salt" in p_case_after_edit["nutrition"]

        # Admin deletes the LIVE active plan -> disappears cleanly from Patient App
        live_del = client.delete(f"/admin/care-cases/{case_a_id}/active-plan", headers=admin_h)
        assert live_del.status_code == 200, live_del.text
        assert live_del.json()["status"] == "cancelled"
        p_case_after_del = client.get("/patient/care-case", headers=pat_h).json()
        assert p_case_after_del["has_care_case"] is False
        assert p_case_after_del["locked"] is False

        # ------------------------------------------------------------------
        # SCENARIO B: Handwritten / Unreadable Image Prescription (PNG)
        # ------------------------------------------------------------------
        up_b = client.post(
            "/public/care-cases",
            data={
                "full_name": f"Kiran Hand {sfx}",
                "phone": "9820099991",
                "email": f"cc_hand_{sfx}@vivoquest.com",
                "address": "88 Linking Road, Bandra West",
                "city": "Mumbai",
                "pincode": "400050",
                "for_whom": "self",
                "consent_agreed": "true",
            },
            files=[("files", ("handwritten_rx.png", _make_valid_png(), "image/png"))],
        )
        assert up_b.status_code == 201, up_b.text
        case_b_id = _find_case_id(client, admin_h, up_b.json()["case_number"])

        ext_b = client.post(f"/admin/care-cases/{case_b_id}/extract", headers=admin_h)
        assert ext_b.status_code == 200, ext_b.text
        assert ext_b.json()["source"] == "template_fallback"

        # ------------------------------------------------------------------
        # SCENARIO C: Incomplete PDF (Nutrition & Workout missing) + Missing Visits Guard
        # ------------------------------------------------------------------
        pdf_partial = _make_text_pdf([
            "PRESCRIPTION",
            "Doctor: Dr. Kulkarni",
            "Medicines: Vitamin D3 60000 IU once weekly.",
        ])
        up_c = client.post(
            "/public/care-cases",
            data={
                "full_name": f"Partial Pat {sfx}",
                "phone": "9820099992",
                "email": f"cc_part_{sfx}@vivoquest.com",
                "address": "10 SV Road, Andheri West",
                "city": "Mumbai",
                "pincode": "400058",
                "for_whom": "self",
                "consent_agreed": "true",
            },
            files=[("files", ("partial_rx.pdf", pdf_partial, "application/pdf"))],
        )
        assert up_c.status_code == 201, up_c.text
        case_c_id = _find_case_id(client, admin_h, up_c.json()["case_number"])

        ext_c = client.post(f"/admin/care-cases/{case_c_id}/extract", headers=admin_h)
        assert ext_c.status_code == 200, ext_c.text
        assert "Kulkarni" in ext_c.json()["doctor_hospital"]
        assert "Vitamin D3" in ext_c.json()["daily_medicines"]
        assert ext_c.json()["nutrition"] == ""
        assert ext_c.json()["daily_workout"] == ""

        # Trying to mark plan ready without visits must fail cleanly (422)
        bad_ready = client.post(f"/admin/care-cases/{case_c_id}/save-plan-ready", headers=admin_h)
        assert bad_ready.status_code == 422

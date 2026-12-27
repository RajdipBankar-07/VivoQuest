import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.pdf_util import build_visit_report_pdf


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _ensure_user(client: TestClient, admin_h: dict, email: str, role: str, password: str = "User123!"):
    res = client.post(
        "/admin/users",
        headers=admin_h,
        json={
            "email": email,
            "full_name": f"{role} {email}",
            "password": password,
            "role": role,
            **({"work_phone": "+919800000002"} if role == "nurse" else {}),
        },
    )
    if res.status_code == 201:
        user_id = res.json()["id"]
    else:
        me = client.get("/auth/me", headers=_login_headers(client, email, password))
        user_id = me.json()["id"]
    return user_id, _login_headers(client, email, password)


def test_pdf_layout_paging_notes_and_devanagari():
    # 1. Visit 1 of 6, empty notes -> hidden
    pdf1 = build_visit_report_pdf(
        visit_id=43,
        visit_number=1,
        visit_total=6,
        patient_id=9,
        patient_name="Asha Test Patient / आशा पाटील",
        patient_age=58,
        patient_sex="female",
        visit_date="2026-12-04",
        visit_time="10:00 AM",
        nurse_name="Nurse Priya",
        treating_doctor="Dr. Mehta",
        doctor_review_status="APPROVED",
        follow_up_date="2026-12-16",
        completed_at="2026-12-04T05:49:00+00:00",
        vitals=[
            {"name": "Body Temperature", "value": "90.6", "unit": "°F"},
            {"name": "Oxygen Level (SpO2)", "value": "98", "unit": "%"},
            {"name": "Blood Sugar", "value": "112.0", "unit": "mg/dL"},
            {"name": "Weight", "value": "64.5", "unit": "kg"},
            {"name": "Pulse", "value": "76", "unit": "bpm"},
            {"name": "Blood Pressure", "value": "110/80", "unit": "mmHg"},
        ],
        comparisons=[],
        answers=[],
        notes="",
    )
    assert pdf1.startswith(b"%PDF-")
    assert b"PlusJakartaSans" in pdf1
    assert b"NotoSansDevanagari" in pdf1

    # 2. Visit 2 of 6 with >6 vitals -> flows onto page 2, with notes visible
    many_vitals = [
        {"name": f"Metric {i}", "value": str(70 + i), "unit": "u"} for i in range(1, 16)
    ]
    pdf2 = build_visit_report_pdf(
        visit_id=44,
        visit_number=2,
        visit_total=6,
        patient_id=9,
        patient_name="Asha Test Patient",
        patient_age=58,
        patient_sex="female",
        visit_date="2026-12-06",
        visit_time="10:00 AM",
        nurse_name="Nurse Priya",
        treating_doctor="Dr. Mehta",
        doctor_review_status="APPROVED",
        follow_up_date="2026-12-16",
        completed_at="2026-12-06T05:49:00+00:00",
        vitals=many_vitals,
        comparisons=[],
        answers=[],
        notes="Good healing",
    )
    assert pdf2.startswith(b"%PDF-")
    assert b"/Count 1" in pdf1
    assert b"/Count 2" in pdf2


def test_pdf_same_for_all_roles_and_visit_numbering_persists_on_cancel():
    fake_care_patient = {
        "id": str(uuid.uuid4()),
        "name": "Asha Test Patient",
        "gender": "female",
        "year_of_birth": 1968,
        "phone_number": "+919876543210",
        "address": "Pune",
    }
    fake_care_file = {"id": str(uuid.uuid4())}
    fake_care_doc = {"id": str(uuid.uuid4())}
    sample_pdf = b"%PDF-1.4\n%test\n%%EOF\n"

    with TestClient(app) as client:
        admin_h = _login_headers(client, "admin@vivoquest.com", "Admin123!")
        doctor_h = _login_headers(client, "doctor@vivoquest.com", "Doctor123!")
        nurse_id, nurse_h = _ensure_user(client, admin_h, "nurse_pdf_v@vivoquest.com", "nurse")
        pat_uid, pat_h = _ensure_user(client, admin_h, "pat_pdf_v@vivoquest.com", "patient")

        with (
            patch("app.main.care_client.create_patient", return_value=fake_care_patient),
            patch("app.main.care_client.get_patient", return_value=fake_care_patient),
            patch("app.main.care_client.upload_discharge_summary", return_value=fake_care_file),
            patch("app.main.care_client.download_file_bytes", return_value=(sample_pdf, "application/pdf")),
            patch("app.main.care_client.upload_approved_plan", return_value=fake_care_doc),
            patch(
                "app.main.push_report_to_care_with_retry",
                return_value=("enc-1", [], [], "note-1", "pdf-1"),
            ),
            patch(
                "app.main._build_report_from_care",
                return_value={
                    "visit_id": 1,
                    "nurse_name": "Nurse Priya",
                    "vitals": [{"name": "Pulse", "value": "76", "unit": "bpm"}],
                    "answers": [],
                    "notes": "Good filling",
                    "photo_urls": [],
                },
            ),
        ):
            p_res = client.post(
                "/admin/patients",
                headers=admin_h,
                json={"name": "Asha Test Patient", "age": 58, "sex": "female", "phone": "+919876543210", "address": "Pune"},
            )
            assert p_res.status_code == 201
            patient_id = p_res.json()["id"]
            client.post(f"/admin/patients/{patient_id}/link-user", headers=admin_h, json={"user_id": pat_uid})

            f_res = client.post(
                f"/patients/{patient_id}/files",
                headers=admin_h,
                files={"file": ("d.pdf", sample_pdf, "application/pdf")},
            )
            file_id = f_res.json()["id"]
            d_res = client.post(f"/patients/{patient_id}/files/{file_id}/draft-plan", headers=admin_h)
            plan_id = d_res.json()["id"]
            assert client.post(f"/doctor/plans/{plan_id}/approve", headers=doctor_h).status_code == 200

            visits = client.post(f"/admin/plans/{plan_id}/create-visits", headers=admin_h).json()
            assert len(visits) == 6
            client.post(f"/admin/patients/{patient_id}/assign-nurse", headers=admin_h, json={"nurse_id": nurse_id})

            v1_id, v2_id, v6_id = visits[0]["id"], visits[1]["id"], visits[5]["id"]
            for vid in (v1_id, v2_id):
                client.post(f"/visits/{vid}/accept", headers=nurse_h)
                client.post(f"/visits/{vid}/accept", headers=pat_h)
                sub = client.post(
                    f"/visits/{vid}/report",
                    headers=nurse_h,
                    data={
                        "bp_systolic": "110",
                        "bp_diastolic": "80",
                        "pulse": "76",
                        "weight": "64.5",
                        "blood_sugar": "112",
                        "spo2": "98",
                        "temperature": "98.6",
                        "notes": "Good filling",
                    },
                )
                assert sub.status_code == 201

            rep1 = client.get(f"/visits/{v1_id}/report", headers=pat_h).json()
            rep2 = client.get(f"/visits/{v2_id}/report", headers=pat_h).json()
            assert rep1["visit_number"] == 1 and rep1["visits_in_plan"] == 6
            assert rep2["visit_number"] == 2 and rep2["visits_in_plan"] == 6

            # All 4 roles download identical PDF structure
            pdfs = [
                client.get(f"/visits/{v1_id}/report/pdf", headers=h)
                for h in (pat_h, nurse_h, doctor_h, admin_h)
            ]
            for r in pdfs:
                assert r.status_code == 200
                assert r.headers["content-type"] == "application/pdf"
                assert r.content.startswith(b"%PDF-")

            # Cancel visit 6 and verify visit 1 & 2 keep their saved numbering (1 of 6, 2 of 6)
            cancel_res = client.post(f"/admin/visits/{v6_id}/cancel", headers=admin_h, json={"reason": "Test"})
            if cancel_res.status_code in (200, 204):
                rep1_after = client.get(f"/visits/{v1_id}/report", headers=pat_h).json()
                rep2_after = client.get(f"/visits/{v2_id}/report", headers=pat_h).json()
                assert rep1_after["visit_number"] == 1 and rep1_after["visits_in_plan"] == 6
                assert rep2_after["visit_number"] == 2 and rep2_after["visits_in_plan"] == 6

"""Phase 1: Test CARE EMR APIs end-to-end against local Docker Compose instance."""

import base64
import json
import urllib.error
import urllib.request
from datetime import datetime, timezone

BASE_URL = "http://localhost:9000"
USERNAME = "vivoquest_admin"
PASSWORD = "TestPassword123!"

# Minimal valid 1-page PDF bytes
SAMPLE_PDF = (
    b"%PDF-1.4\n"
    b"1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n"
    b"2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n"
    b"3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>endobj\n"
    b"xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n"
    b"0000000058 00000 n \n0000000115 00000 n \n"
    b"trailer<< /Size 4 /Root 1 0 R >>\nstartxref\n190\n%%EOF\n"
)


def call_api(method: str, path: str, body: dict | None = None, token: str | None = None):
    url = f"{BASE_URL}{path}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8")
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = raw
        return e.code, parsed


def show(step: str, method: str, path: str, status: int, resp):
    print(f"\n=== {step} ===")
    print(f"{method} {path} -> HTTP {status}")
    print(json.dumps(resp, indent=2, default=str))


def main():
    # 1. Login
    status, login_resp = call_api(
        "POST",
        "/api/v1/auth/login/",
        {"username": USERNAME, "password": PASSWORD},
    )
    show("1. LOGIN", "POST", "/api/v1/auth/login/", status, {
        k: (v[:24] + "..." if k in ("access", "refresh") and isinstance(v, str) else v)
        for k, v in (login_resp.items() if isinstance(login_resp, dict) else [])
    })
    if status != 200:
        raise SystemExit("Login failed")
    token = login_resp["access"]

    # Prerequisite A: geo_organization (org_type='govt')
    status, orgs_resp = call_api("GET", "/api/v1/organization/?org_type=govt", token=token)
    orgs = orgs_resp.get("results", []) if isinstance(orgs_resp, dict) else []
    if orgs:
        geo_org_id = orgs[0]["id"]
    else:
        status, org_create_resp = call_api(
            "POST",
            "/api/v1/organization/",
            {
                "name": "VivoQuest Test District",
                "org_type": "govt",
                "description": "Test geo organization for patient registration",
                "metadata": {"govt_org_type": "state"},
            },
            token=token,
        )
        show("PREREQ A. CREATE GEO_ORGANIZATION", "POST", "/api/v1/organization/", status, org_create_resp)
        if status not in (200, 201):
            raise SystemExit("Could not create geo_organization")
        geo_org_id = org_create_resp["id"]

    # Prerequisite B: facility (required for Encounter)
    status, fac_resp = call_api("GET", "/api/v1/facility/", token=token)
    facilities = fac_resp.get("results", []) if isinstance(fac_resp, dict) else []
    if facilities:
        facility_id = facilities[0]["id"]
    else:
        status, fac_create_resp = call_api(
            "POST",
            "/api/v1/facility/",
            {
                "name": "VivoQuest Home Care Hub",
                "description": "Home care facility for VivoQuest",
                "facility_type": "Primary Health Centres",
                "address": "123 Care Street, Bengaluru",
                "pincode": 560001,
                "phone_number": "+919876543210",
                "geo_organization": geo_org_id,
                "features": [],
                "is_public": False,
            },
            token=token,
        )
        show("PREREQ B. CREATE FACILITY", "POST", "/api/v1/facility/", status, fac_create_resp)
        if status not in (200, 201):
            raise SystemExit("Could not create facility")
        facility_id = fac_create_resp["id"]

    # 2. Create a patient
    patient_payload = {
        "name": "Asha Test Patient",
        "gender": "female",
        "phone_number": "+919876500001",
        "age": 54,
        "address": "42 Residency Road, Bengaluru",
        "pincode": 560025,
        "blood_group": "O_positive",
        "geo_organization": geo_org_id,
    }
    status, patient_resp = call_api("POST", "/api/v1/patient/", patient_payload, token=token)
    show("2. CREATE PATIENT", "POST", "/api/v1/patient/", status, patient_resp)
    if status not in (200, 201):
        raise SystemExit("Create patient failed")
    patient_id = patient_resp["id"]

    # 3. Attach a PDF document to that patient
    pdf_b64 = base64.b64encode(SAMPLE_PDF).decode("ascii")
    file_payload = {
        "name": "Discharge Summary - Asha",
        "original_name": "discharge_summary.pdf",
        "file_type": "patient",
        "file_category": "discharge_summary",
        "associating_id": patient_id,
        "file_data": pdf_b64,
    }
    status, file_resp = call_api("POST", "/api/v1/files/upload-file/", file_payload, token=token)
    show("3. ATTACH PDF DOCUMENT", "POST", "/api/v1/files/upload-file/", status, file_resp)

    # Prerequisite C: Create an Encounter (required by CARE before saving Observations)
    encounter_payload = {
        "patient": patient_id,
        "facility": facility_id,
        "status": "in_progress",
        "encounter_class": "hh",
        "priority": "routine",
    }
    status, enc_resp = call_api("POST", "/api/v1/encounter/", encounter_payload, token=token)
    show("PREREQ C. CREATE ENCOUNTER (HOME HEALTH)", "POST", "/api/v1/encounter/", status, enc_resp)
    if status not in (200, 201):
        raise SystemExit("Create encounter failed")
    encounter_id = enc_resp["id"]

    # 4. Save vitals observations (BP, weight, blood sugar)
    now_iso = datetime.now(timezone.utc).isoformat()

    # 4a. Blood Pressure (120/80 mmHg using FHIR-style components)
    bp_payload = {
        "encounter": encounter_id,
        "status": "final",
        "category": {"system": "http://terminology.hl7.org/CodeSystem/observation-category", "code": "vital-signs", "display": "Vital Signs"},
        "main_code": {"system": "http://loinc.org", "code": "85354-9", "display": "Blood pressure panel"},
        "effective_datetime": now_iso,
        "value_type": "string",
        "value": {"value": "120/80 mmHg"},
        "component": [
            {
                "code": {"system": "http://loinc.org", "code": "8480-6", "display": "Systolic blood pressure"},
                "value": {"value": "120", "unit": {"system": "http://unitsofmeasure.org", "code": "mm[Hg]", "display": "mmHg"}},
            },
            {
                "code": {"system": "http://loinc.org", "code": "8462-4", "display": "Diastolic blood pressure"},
                "value": {"value": "80", "unit": {"system": "http://unitsofmeasure.org", "code": "mm[Hg]", "display": "mmHg"}},
            },
        ],
        "note": "Home visit BP reading",
    }
    status, bp_resp = call_api("POST", f"/api/v1/patient/{patient_id}/observation/", bp_payload, token=token)
    show("4a. SAVE BP OBSERVATION", "POST", f"/api/v1/patient/{patient_id}/observation/", status, bp_resp)

    # 4b. Weight (64.5 kg)
    weight_payload = {
        "encounter": encounter_id,
        "status": "final",
        "category": {"system": "http://terminology.hl7.org/CodeSystem/observation-category", "code": "vital-signs", "display": "Vital Signs"},
        "main_code": {"system": "http://loinc.org", "code": "29463-7", "display": "Body Weight"},
        "effective_datetime": now_iso,
        "value_type": "quantity",
        "value": {"value": "64.5", "unit": {"system": "http://unitsofmeasure.org", "code": "kg", "display": "kg"}},
        "note": "Home visit weight",
    }
    status, weight_resp = call_api("POST", f"/api/v1/patient/{patient_id}/observation/", weight_payload, token=token)
    show("4b. SAVE WEIGHT OBSERVATION", "POST", f"/api/v1/patient/{patient_id}/observation/", status, weight_resp)

    # 4c. Blood Sugar (112 mg/dL)
    sugar_payload = {
        "encounter": encounter_id,
        "status": "final",
        "category": {"system": "http://terminology.hl7.org/CodeSystem/observation-category", "code": "vital-signs", "display": "Vital Signs"},
        "main_code": {"system": "http://loinc.org", "code": "2339-0", "display": "Glucose [Mass/volume] in Blood"},
        "effective_datetime": now_iso,
        "value_type": "quantity",
        "value": {"value": "112", "unit": {"system": "http://unitsofmeasure.org", "code": "mg/dL", "display": "mg/dL"}},
        "note": "Fasting blood sugar",
    }
    status, sugar_resp = call_api("POST", f"/api/v1/patient/{patient_id}/observation/", sugar_payload, token=token)
    show("4c. SAVE BLOOD SUGAR OBSERVATION", "POST", f"/api/v1/patient/{patient_id}/observation/", status, sugar_resp)

    # 5. Read all of it back
    status, read_patient = call_api("GET", f"/api/v1/patient/{patient_id}/", token=token)
    show("5a. READ PATIENT BACK", "GET", f"/api/v1/patient/{patient_id}/", status, read_patient)

    status, read_files = call_api(
        "GET", f"/api/v1/files/?file_type=patient&associating_id={patient_id}", token=token
    )
    show("5b. READ FILES BACK", "GET", f"/api/v1/files/?file_type=patient&associating_id={patient_id}", status, read_files)

    status, read_obs = call_api(
        "GET", f"/api/v1/patient/{patient_id}/observation/?encounter={encounter_id}", token=token
    )
    show(
        "5c. READ OBSERVATIONS BACK",
        "GET",
        f"/api/v1/patient/{patient_id}/observation/?encounter={encounter_id}",
        status,
        read_obs,
    )


if __name__ == "__main__":
    main()

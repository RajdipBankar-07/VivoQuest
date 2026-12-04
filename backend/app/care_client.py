import base64
from urllib.parse import urlparse

import httpx

from app.config import settings


def _build_simple_pdf(lines: list[str]) -> bytes:
    """Build a minimal valid single-page PDF containing plain text lines."""
    escaped = [
        line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        for line in lines[:35]
    ]
    text_ops = ["BT", "/F1 10 Tf", "50 750 Td", "14 TL"]
    for idx, line in enumerate(escaped):
        text_ops.append(f"({line}) Tj" if idx == 0 else f"T* ({line}) Tj")
    text_ops.append("ET")
    stream = "\n".join(text_ops).encode("latin-1", errors="replace")

    objs = [
        b"1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n",
        b"2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n",
        b"3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>endobj\n",
        b"4 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n",
        f"5 0 obj<< /Length {len(stream)} >>stream\n".encode("ascii") + stream + b"\nendstream endobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(f"trailer<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    return bytes(out)


class CareClient:
    """Minimal HTTP client for CARE EMR."""

    def __init__(self, base_url: str | None = None):
        self.base_url = (base_url or settings.care_base_url).rstrip("/")
        self._access_token: str | None = None
        self._geo_org_id: str | None = None
        self._facility_id: str | None = None

    def _login(self, client: httpx.Client, force: bool = False) -> str:
        if self._access_token and not force:
            return self._access_token
        res = client.post(
            f"{self.base_url}/api/v1/auth/login/",
            json={"username": settings.care_username, "password": settings.care_password},
        )
        res.raise_for_status()
        self._access_token = res.json()["access"]
        return self._access_token

    def _request(self, client: httpx.Client, method: str, path: str, **kwargs) -> httpx.Response:
        token = self._login(client)
        headers = {**kwargs.pop("headers", {}), "Authorization": f"Bearer {token}"}
        res = client.request(method, f"{self.base_url}{path}", headers=headers, **kwargs)
        if res.status_code == 401:
            token = self._login(client, force=True)
            headers["Authorization"] = f"Bearer {token}"
            res = client.request(method, f"{self.base_url}{path}", headers=headers, **kwargs)
        res.raise_for_status()
        return res

    def _ensure_geo_org(self, client: httpx.Client) -> str:
        if self._geo_org_id:
            return self._geo_org_id
        res = self._request(client, "GET", "/api/v1/organization/?org_type=govt")
        results = res.json().get("results", [])
        if results:
            self._geo_org_id = results[0]["id"]
            return self._geo_org_id

        create_res = self._request(
            client,
            "POST",
            "/api/v1/organization/",
            json={
                "name": "VivoQuest District",
                "org_type": "govt",
                "description": "VivoQuest default geo organization",
                "metadata": {"govt_org_type": "state"},
            },
        )
        self._geo_org_id = create_res.json()["id"]
        return self._geo_org_id

    def _ensure_facility(self, client: httpx.Client, geo_org_id: str) -> str:
        if self._facility_id:
            return self._facility_id
        res = self._request(client, "GET", "/api/v1/facility/")
        results = res.json().get("results", [])
        if results:
            self._facility_id = results[0]["id"]
            return self._facility_id

        create_res = self._request(
            client,
            "POST",
            "/api/v1/facility/",
            json={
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
        )
        self._facility_id = create_res.json()["id"]
        return self._facility_id

    def create_patient(self, payload: dict) -> dict:
        """Ensure org & facility exist, then create a patient in CARE."""
        with httpx.Client(timeout=20.0) as client:
            geo_org_id = self._ensure_geo_org(client)
            self._ensure_facility(client, geo_org_id)

            care_payload = {**payload, "geo_organization": geo_org_id}
            res = self._request(client, "POST", "/api/v1/patient/", json=care_payload)
            return res.json()

    def get_patient(self, care_patient_id: str) -> dict:
        """Fetch a single patient record from CARE."""
        with httpx.Client(timeout=20.0) as client:
            res = self._request(client, "GET", f"/api/v1/patient/{care_patient_id}/")
            return res.json()

    def upload_discharge_summary(
        self, care_patient_id: str, file_name: str, file_bytes: bytes
    ) -> dict:
        """Upload a discharge summary file to CARE linked to a patient."""
        payload = {
            "name": file_name,
            "original_name": file_name,
            "file_type": "patient",
            "file_category": "discharge_summary",
            "associating_id": care_patient_id,
            "file_data": base64.b64encode(file_bytes).decode("ascii"),
        }
        with httpx.Client(timeout=30.0) as client:
            res = self._request(client, "POST", "/api/v1/files/upload-file/", json=payload)
            return res.json()

    def get_observations(self, care_patient_id: str, care_encounter_id: str) -> list[dict]:
        """Fetch observations for an encounter from CARE."""
        with httpx.Client(timeout=20.0) as client:
            res = self._request(
                client,
                "GET",
                f"/api/v1/patient/{care_patient_id}/observation/?encounter={care_encounter_id}",
            )
            return res.json().get("results", [])

    def get_visit_note_text(self, care_note_id: str) -> str:
        """Download the nurse note PDF from CARE and extract its text lines."""
        import re

        raw_bytes, _ = self.download_file_bytes(care_note_id)
        text = raw_bytes.decode("latin-1", errors="replace")
        matches = re.findall(r"\(([^()]*)\)\s*Tj", text)
        lines = [
            m.replace("\\(", "(").replace("\\)", ")").replace("\\\\", "\\")
            for m in matches
        ]
        # Skip the header line "VivoQuest Nurse Visit #... Notes"
        if lines and lines[0].startswith("VivoQuest Nurse Visit"):
            lines = lines[1:]
        return "\n".join(line for line in lines if line.strip())

    def upload_approved_plan(
        self, care_patient_id: str, plan_id: int, plan_data: dict
    ) -> dict:
        """Save an approved care plan as a PDF document linked to the patient in CARE."""
        lines = [f"VivoQuest Approved Care Plan #{plan_id}", ""]
        visits = plan_data.get("visits", {})
        if isinstance(visits, dict) and visits.get("pattern"):
            lines.append(f"Visits: {visits['pattern']}")
        for m in plan_data.get("medicines", []):
            lines.append(f"Med: {m.get('name', '')} | {m.get('dose', '')} | {m.get('timing', '')} | {m.get('duration', '')}")
        for n in plan_data.get("nutrition_advice", []):
            lines.append(f"Nutrition: {n}")
        fu = plan_data.get("follow_up", {})
        if fu:
            lines.append(f"Follow-up: {fu.get('date', '')} with {fu.get('doctor', '')}")

        pdf_bytes = _build_simple_pdf(lines)
        payload = {
            "name": f"Approved Care Plan #{plan_id}",
            "original_name": f"approved_plan_{plan_id}.pdf",
            "file_type": "patient",
            "file_category": "unspecified",
            "associating_id": care_patient_id,
            "file_data": base64.b64encode(pdf_bytes).decode("ascii"),
        }
        with httpx.Client(timeout=30.0) as client:
            res = self._request(client, "POST", "/api/v1/files/upload-file/", json=payload)
            return res.json()

    def get_observations(self, care_patient_id: str, care_encounter_id: str) -> list[dict]:
        """Fetch observations for an encounter from CARE."""
        with httpx.Client(timeout=20.0) as client:
            res = self._request(
                client,
                "GET",
                f"/api/v1/patient/{care_patient_id}/observation/?encounter={care_encounter_id}",
            )
            return res.json().get("results", [])

    def get_visit_note_text(self, care_note_id: str) -> str:
        """Download the nurse note PDF from CARE and extract its text lines."""
        import re

        raw_bytes, _ = self.download_file_bytes(care_note_id)
        text = raw_bytes.decode("latin-1", errors="replace")
        matches = re.findall(r"\(([^()]*)\)\s*Tj", text)
        lines = [
            m.replace("\\(", "(").replace("\\)", ")").replace("\\\\", "\\")
            for m in matches
        ]
        # Skip the header line "VivoQuest Nurse Visit #... Notes"
        if lines and lines[0].startswith("VivoQuest Nurse Visit"):
            lines = lines[1:]
        return "\n".join(line for line in lines if line.strip())

    def download_file_bytes(self, care_file_id: str) -> tuple[bytes, str]:
        """Fetch signed URL from CARE on the server side and download file bytes."""
        with httpx.Client(timeout=30.0) as client:
            meta_res = self._request(client, "GET", f"/api/v1/files/{care_file_id}/")
            meta = meta_res.json()
            signed_url = meta["read_signed_url"]

            # When backend runs inside Docker, CARE's MinIO URL may say localhost:9100.
            # Keep the original Host header so the S3 presigned signature remains valid.
            download_headers = {}
            care_host = urlparse(self.base_url).hostname
            if care_host and care_host not in ("localhost", "127.0.0.1") and "://localhost:9100" in signed_url:
                signed_url = signed_url.replace("http://localhost:9100", f"http://{care_host}:9100")
                download_headers["Host"] = "localhost:9100"

            file_res = client.get(signed_url, headers=download_headers)
            file_res.raise_for_status()
            return file_res.content, meta.get("mime_type") or "application/octet-stream"

    def create_encounter(self, care_patient_id: str) -> dict:
        """Create a Home Health (hh) encounter in CARE for a patient."""
        with httpx.Client(timeout=20.0) as client:
            geo_org_id = self._ensure_geo_org(client)
            facility_id = self._ensure_facility(client, geo_org_id)
            res = self._request(
                client,
                "POST",
                "/api/v1/encounter/",
                json={
                    "patient": care_patient_id,
                    "facility": facility_id,
                    "status": "in_progress",
                    "encounter_class": "hh",
                    "priority": "routine",
                },
            )
            return res.json()

    def create_observation(self, care_patient_id: str, payload: dict) -> dict:
        """Save a single vitals observation in CARE."""
        with httpx.Client(timeout=20.0) as client:
            res = self._request(
                client,
                "POST",
                f"/api/v1/patient/{care_patient_id}/observation/",
                json=payload,
            )
            return res.json()

    def upload_visit_photo(
        self, care_patient_id: str, file_name: str, file_bytes: bytes
    ) -> dict:
        """Upload a nurse visit photo to CARE linked to the patient."""
        payload = {
            "name": file_name,
            "original_name": file_name,
            "file_type": "patient",
            "file_category": "unspecified",
            "associating_id": care_patient_id,
            "file_data": base64.b64encode(file_bytes).decode("ascii"),
        }
        with httpx.Client(timeout=30.0) as client:
            res = self._request(client, "POST", "/api/v1/files/upload-file/", json=payload)
            return res.json()

    def get_observations(self, care_patient_id: str, care_encounter_id: str) -> list[dict]:
        """Fetch observations for an encounter from CARE."""
        with httpx.Client(timeout=20.0) as client:
            res = self._request(
                client,
                "GET",
                f"/api/v1/patient/{care_patient_id}/observation/?encounter={care_encounter_id}",
            )
            return res.json().get("results", [])

    def get_visit_note_text(self, care_note_id: str) -> str:
        """Download the nurse note PDF from CARE and extract its text lines."""
        import re

        raw_bytes, _ = self.download_file_bytes(care_note_id)
        text = raw_bytes.decode("latin-1", errors="replace")
        matches = re.findall(r"\(([^()]*)\)\s*Tj", text)
        lines = [
            m.replace("\\(", "(").replace("\\)", ")").replace("\\\\", "\\")
            for m in matches
        ]
        # Skip the header line "VivoQuest Nurse Visit #... Notes"
        if lines and lines[0].startswith("VivoQuest Nurse Visit"):
            lines = lines[1:]
        return "\n".join(line for line in lines if line.strip())

    def upload_visit_note(
        self, care_patient_id: str, visit_id: int, notes: str
    ) -> dict:
        """Save nurse visit notes as a PDF document linked to the patient in CARE."""
        lines = [f"VivoQuest Nurse Visit #{visit_id} Notes", ""] + notes.splitlines()
        pdf_bytes = _build_simple_pdf(lines)
        payload = {
            "name": f"Visit #{visit_id} Notes",
            "original_name": f"visit_{visit_id}_notes.pdf",
            "file_type": "patient",
            "file_category": "unspecified",
            "associating_id": care_patient_id,
            "file_data": base64.b64encode(pdf_bytes).decode("ascii"),
        }
        with httpx.Client(timeout=30.0) as client:
            res = self._request(client, "POST", "/api/v1/files/upload-file/", json=payload)
            return res.json()

    def get_observations(self, care_patient_id: str, care_encounter_id: str) -> list[dict]:
        """Fetch observations for an encounter from CARE."""
        with httpx.Client(timeout=20.0) as client:
            res = self._request(
                client,
                "GET",
                f"/api/v1/patient/{care_patient_id}/observation/?encounter={care_encounter_id}",
            )
            return res.json().get("results", [])

    def get_visit_note_text(self, care_note_id: str) -> str:
        """Download the nurse note PDF from CARE and extract its text lines."""
        import re

        raw_bytes, _ = self.download_file_bytes(care_note_id)
        text = raw_bytes.decode("latin-1", errors="replace")
        matches = re.findall(r"\(([^()]*)\)\s*Tj", text)
        lines = [
            m.replace("\\(", "(").replace("\\)", ")").replace("\\\\", "\\")
            for m in matches
        ]
        # Skip the header line "VivoQuest Nurse Visit #... Notes"
        if lines and lines[0].startswith("VivoQuest Nurse Visit"):
            lines = lines[1:]
        return "\n".join(line for line in lines if line.strip())

    def upload_doctor_note(
        self,
        care_patient_id: str,
        doctor_id: int,
        doctor_name: str,
        created_iso: str,
        note: str,
    ) -> dict:
        """Save a doctor clinical note as a PDF document linked to the patient in CARE."""
        lines = [
            f"VivoQuest Doctor Clinical Note",
            f"Doctor ID: {doctor_id} ({doctor_name})",
            f"Time: {created_iso}",
            "",
        ] + note.splitlines()
        pdf_bytes = _build_simple_pdf(lines)
        payload = {
            "name": f"Doctor Note ({created_iso[:10]})",
            "original_name": f"doctor_note_{doctor_id}_{created_iso[:10]}.pdf",
            "file_type": "patient",
            "file_category": "unspecified",
            "associating_id": care_patient_id,
            "file_data": base64.b64encode(pdf_bytes).decode("ascii"),
        }
        with httpx.Client(timeout=30.0) as client:
            res = self._request(client, "POST", "/api/v1/files/upload-file/", json=payload)
            return res.json()

    def get_doctor_note_text(self, care_note_id: str) -> str:
        """Download a doctor note PDF from CARE and extract the clinical note body."""
        import re

        raw_bytes, _ = self.download_file_bytes(care_note_id)
        text = raw_bytes.decode("latin-1", errors="replace")
        matches = re.findall(r"\(([^()]*)\)\s*Tj", text)
        lines = [
            m.replace("\\(", "(").replace("\\)", ")").replace("\\\\", "\\")
            for m in matches
        ]
        # Skip the 3 metadata header lines if present
        if lines and lines[0].startswith("VivoQuest Doctor Clinical Note"):
            lines = lines[1:]
            while lines and (lines[0].startswith("Doctor ID:") or lines[0].startswith("Time:")):
                lines = lines[1:]
        return "\n".join(line for line in lines if line.strip())


care_client = CareClient()

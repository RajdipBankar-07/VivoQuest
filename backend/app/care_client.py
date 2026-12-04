import base64
from urllib.parse import urlparse

import httpx

from app.config import settings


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


care_client = CareClient()

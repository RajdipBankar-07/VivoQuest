import httpx

from app.config import settings


class CareClient:
    """Minimal HTTP client for CARE EMR."""

    def __init__(self, base_url: str | None = None):
        self.base_url = (base_url or settings.care_base_url).rstrip("/")
        self._geo_org_id: str | None = None
        self._facility_id: str | None = None

    def _login(self, client: httpx.Client) -> str:
        res = client.post(
            f"{self.base_url}/api/v1/auth/login/",
            json={"username": settings.care_username, "password": settings.care_password},
        )
        res.raise_for_status()
        return res.json()["access"]

    def _ensure_geo_org(self, client: httpx.Client, headers: dict) -> str:
        if self._geo_org_id:
            return self._geo_org_id
        res = client.get(f"{self.base_url}/api/v1/organization/?org_type=govt", headers=headers)
        res.raise_for_status()
        results = res.json().get("results", [])
        if results:
            self._geo_org_id = results[0]["id"]
            return self._geo_org_id

        create_res = client.post(
            f"{self.base_url}/api/v1/organization/",
            headers=headers,
            json={
                "name": "VivoQuest District",
                "org_type": "govt",
                "description": "VivoQuest default geo organization",
                "metadata": {"govt_org_type": "state"},
            },
        )
        create_res.raise_for_status()
        self._geo_org_id = create_res.json()["id"]
        return self._geo_org_id

    def _ensure_facility(self, client: httpx.Client, headers: dict, geo_org_id: str) -> str:
        if self._facility_id:
            return self._facility_id
        res = client.get(f"{self.base_url}/api/v1/facility/", headers=headers)
        res.raise_for_status()
        results = res.json().get("results", [])
        if results:
            self._facility_id = results[0]["id"]
            return self._facility_id

        create_res = client.post(
            f"{self.base_url}/api/v1/facility/",
            headers=headers,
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
        create_res.raise_for_status()
        self._facility_id = create_res.json()["id"]
        return self._facility_id

    def create_patient(self, payload: dict) -> dict:
        """Ensure org & facility exist, then create a patient in CARE."""
        with httpx.Client(timeout=20.0) as client:
            token = self._login(client)
            headers = {"Authorization": f"Bearer {token}"}
            geo_org_id = self._ensure_geo_org(client, headers)
            self._ensure_facility(client, headers, geo_org_id)

            care_payload = {**payload, "geo_organization": geo_org_id}
            res = client.post(f"{self.base_url}/api/v1/patient/", headers=headers, json=care_payload)
            res.raise_for_status()
            return res.json()

    def get_patient(self, care_patient_id: str) -> dict:
        """Fetch a single patient record from CARE."""
        with httpx.Client(timeout=20.0) as client:
            token = self._login(client)
            headers = {"Authorization": f"Bearer {token}"}
            res = client.get(f"{self.base_url}/api/v1/patient/{care_patient_id}/", headers=headers)
            res.raise_for_status()
            return res.json()


care_client = CareClient()

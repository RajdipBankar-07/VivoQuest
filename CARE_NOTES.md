# CARE EMR Notes (Verified in Phase 1)

## How to Start CARE
```powershell
cd d:\Vivoquest\VivoQuest\care\care
docker compose -f docker-compose.yaml -f docker-compose.pre-built.yaml up -d
```
- Backend URL: `http://localhost:9000` (health check: `GET /ping/` → `{"status": "OK"}`)
- MinIO (file storage): `http://localhost:9100`
- CARE Postgres: port `5433` (internal to CARE only — do not mix with VivoQuest's DB)
- Test superuser: `vivoquest_admin` / `TestPassword123!`

## Exact Order of API Calls That Worked
1. **Login:** `POST /api/v1/auth/login/`
   - Body: `{"username": "...", "password": "..."}` → returns `access` (JWT) and `refresh`.
2. **Geo Organization (if none exists):** `POST /api/v1/organization/`
   - Must have `org_type: "govt"` and `metadata: {"govt_org_type": "state"}`.
   - Test ID created: `ee90406e-3479-407b-8a33-eb30928e8a98`
3. **Facility (if none exists):** `POST /api/v1/facility/`
   - Required fields: `name`, `description`, `facility_type` (e.g. `"Primary Health Centres"`), `address`, `pincode`, `phone_number`, `geo_organization`, `features: []`, `is_public`.
4. **Create Patient:** `POST /api/v1/patient/`
   - Required fields: `name`, `gender`, `phone_number`, `age` (or `date_of_birth`), `geo_organization`.
   - Test ID created: `2ee69737-f16e-4e60-bb13-076f9b06efb3`
5. **Attach PDF Document:** `POST /api/v1/files/upload-file/`
   - Single-step base64 upload.
   - Fields: `name`, `original_name`, `file_type: "patient"`, `file_category: "discharge_summary"`, `associating_id: <patient_id>`, `file_data: <base64>`.
   - Test ID created: `7ac8382b-9595-4fbd-a566-d24962ee439a`
6. **Create Encounter:** `POST /api/v1/encounter/`
   - Fields: `patient`, `facility`, `status: "in_progress"`, `encounter_class: "hh"` (home health), `priority: "routine"`.
   - Test ID created: `f7135afe-e5d1-4e0b-aab0-4741442de6cc`
7. **Save Vitals Observations:** `POST /api/v1/patient/{patient_id}/observation/`
   - Required fields: `encounter`, `status: "final"`, `main_code` (`system`, `code`, `display`), `effective_datetime` (UTC ISO8601), `value_type` (`"quantity"` or `"string"`), `value` (`{"value": "...", "unit": {...}}`).
   - BP uses `component` list for Systolic (`8480-6`) and Diastolic (`8462-4`).
8. **Read Back:**
   - Patient: `GET /api/v1/patient/{patient_id}/`
   - Files: `GET /api/v1/files/?file_type=patient&associating_id={patient_id}`
   - Observations: `GET /api/v1/patient/{patient_id}/observation/?encounter={encounter_id}`

## Things That Need Care
- **Observations require an Encounter (and a Facility):** You cannot post vitals directly to a patient without an `encounter` UUID.
- **`load_fixtures` fails on the prebuilt image:** `ghcr.io/ohcnetwork/care:latest` does not include `faker`. Create users via `manage.py shell` and orgs/facilities via the API.
- **MinIO URLs:** `read_signed_url` points to `http://localhost:9100/...` locally; our Backend should proxy or handle this cleanly when deployed to AWS.

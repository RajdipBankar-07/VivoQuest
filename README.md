# VivoQuest — Post-Discharge Home Care Platform

VivoQuest coordinates post-discharge home care across **5 user roles** (`admin`, `care_coordinator`, `doctor`, `nurse`, `patient` / `family`) on top of FastAPI + PostgreSQL (`backend/`), Next.js 15 (`web/`), and Expo React Native (`app/`).

---

## Care Cases End-to-End Flow (Stages 1–6)

1. **Public Prescription / Discharge Upload (`/upload-prescription`)**
   - Visitor fills contact details, address, city (`Mumbai`, `Thane`, or `Navi Mumbai`), `Myself` / `A family member`, uploads up to 5 PDF/JPG/PNG files (max 10 MB each), and gives consent.
   - Backend (`POST /public/care-cases`) enforces IP & phone rate limits, honeypot, magic-byte validation, EXIF/GPS metadata stripping, private disk storage (`data/care_case_docs/`), and notifies all active admins.
2. **Admin Care Cases Inbox & Plan Builder (`/admin/care-cases`)**
   - Admin / `care_coordinator` views the original document via short-lived (300s) HMAC-signed links (`AuditLog` recorded on every view/download).
   - Admin manually enters the care plan (`doctor_hospital`, `first_36_hours`, `daily_routine`, `nutrition` — no AI, versioned in `care_case_plan_versions`), generates `DRAFT` visits (`every day` or `chosen weekdays`, clash/past-date/city-area checked atomically), and calculates price in **paise** from `ExtraCareRateCard` (editable with audit-logged reason).
   - Saving as `plan_ready` creates/reuses the `Patient` account in `pending_payment` state (no default password).
3. **Payment Link & Verified Razorpay Webhook (`/pay/[token]`)**
   - Admin sends a 3-day tokenized payment link (WhatsApp ready message + email if SMTP configured).
   - `/pay/[token]` displays only first name + last initial, visit count, dates, nurse first name, and total in ₹ (**zero medical details**).
   - Case transitions to `paid` **only** from the signature-verified `POST /payments/webhook` (idempotent on replay, duplicate-payment safe, late-payment flagged, receipt emailed).
4. **Confirm & Release to Patient App**
   - Admin presses **Confirm and release to patient app** (`paid -> released`): unlocks `Patient.account_status = "active"`, creates an `APPROVED` `CarePlan`, promotes `DRAFT` visits to firm `Visit` rows, notifies assigned nurses via push (`"New visits assigned. Open VivoQuest."`), and sends app-link instructions.
   - Before release, all patient visit/document/plan APIs return `403` and the app shows only `"Your plan is waiting for payment"`.
5. **Patient OTP Sign-In & Two-Sided Visit Handshake**
   - Patient signs in with phone or email + OTP (`POST /auth/patient-activation/request-otp` & `/complete`) and sets their own password.
   - Nurse accepts or times out (`decline_window_minutes` returns unanswered `PROPOSED` visits to `UNASSIGNED`); patient/family accepts individual visits, `"Accept all N visits"`, or proposes a reschedule.
   - Visits appear on `/admin/visits` (`today`, `tomorrow`, `later`, `completed`, by city) with `Visit X of N` and a link back to `/admin/care-cases`.

---

## CareCase State Machine (Server-Enforced)

`inquiry` → `plan_ready` → `link_sent` ↔ `link_expired` → `paid` → `released` → `active` → `completed`  
Cancellation / Refund paths: `cancelled`, `refunded` (following `RefundPolicyTier`).  
All state transitions and document views are recorded in `audit_log`.

---

## How to Test

### Backend (`backend/`)
Start Docker Desktop (PostgreSQL on port `5434`) and run:
```bash
docker compose up -d --build api
docker exec vivoquest-api env PYTHONPATH=. pytest -v tests/test_care_cases_stage1.py tests/test_care_cases_stage2.py tests/test_care_cases_stage3.py tests/test_care_cases_stage4.py tests/test_care_cases_stage5.py tests/test_care_cases_stage6_hardening.py
```

### Web (`web/`)
```bash
cd web
npx tsc --noEmit
npm run build
```

### Mobile App (`app/`)
```bash
cd app
npx tsc --noEmit
```

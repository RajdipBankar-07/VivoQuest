# VivoQuest — Post-Discharge Home Care Platform

VivoQuest coordinates post-discharge home care across **5 user roles** (`admin`, `care_coordinator`, `doctor`, `nurse`, `patient` / `family`) on top of FastAPI + PostgreSQL (`backend/`), Next.js 15 (`web/`), and Expo React Native (`app/`).

---

## Care Cases End-to-End Flow

1. **Public Prescription / Discharge Upload (`/upload-prescription`)**
   - Visitor fills sender/payer details, address, city (`Mumbai`, `Thane`, or `Navi Mumbai`), `Myself` / `A family member` (plus optional `Patient's name`), uploads up to 5 PDF/JPG/PNG files (max 10 MB each), and accepts consent loaded from `docs/legal/consent-text-v1.md`.
   - Backend (`POST /public/care-cases`) enforces IP & phone rate limits, honeypot, magic-byte validation, EXIF/GPS metadata stripping, private disk storage (`data/care_case_docs/`), and admin bell notifications.
2. **Admin & Care Coordinator Care Cases Workspace (`/admin/care-cases`)**
   - `admin` and `care_coordinator` view documents via short-lived (300s) HMAC-signed links (`AuditLog` recorded on every view/download), enter the manual care plan (versioned, no AI), generate `DRAFT` visits (clash/past-date/city-area checked atomically), and price using `VisitRateCard` (per-visit rate by city & service type, frozen when the payment link is sent).
   - For `"A family member"` cases, the patient's name and own mobile/email are required; the `Patient` account is created for the patient in `pending_payment` state and the sender is linked as a `FamilyConsent` member.
3. **Single Payment Path (`/pay/[token]` → Razorpay Payment Links)**
   - `admin` or `care_coordinator` sends a 3-day Razorpay Payment Link (cancelling any previous active link).
   - `/pay/[token]` shows only first name + last initial, visit count, dates, nurse first name, total in ₹, and a button to open the Razorpay Payment Link (**zero medical details**).
   - Case transitions to `paid` **only** from signature-verified `POST /payments/webhook` (`payment_link.paid`, `payment.captured`, `order.paid` — idempotent, late payments flagged `late_paid_review`, receipt emailed to payer).
4. **Confirm & Release (`admin`-only)**
   - Only `admin` can press **Confirm and release to patient app**, **Mark as paid**, or **Refund**.
   - Releasing unlocks `Patient.account_status = "active"`, creates an `APPROVED` `CarePlan`, promotes `DRAFT` visits to firm `Visit` rows, notifies assigned nurses via push (`"New visits assigned. Open VivoQuest."`), and sends app-link instructions.
5. **Patient OTP Sign-In & Two-Sided Visit Handshake**
   - Accounts that have never set a password activate via phone/email OTP (`POST /auth/patient-activation/request-otp` & `/complete`).
   - Background scheduler (`_cleanup_loop` with PostgreSQL advisory lock) expires unanswered nurse visits (`decline_window_minutes`), reconciles missed payment-link webhooks, and deletes expired documents (`retention_days`).

---

## CareCase State Machine (Server-Enforced)

`inquiry` → `plan_ready` → `link_sent` ↔ `link_expired` → `paid` → `released` → `active` → `completed`  
Cancellation / Refund paths: `cancelled`, `refunded` (following `RefundPolicyTier`).

---

## Environment Setup (`backend/.env`)

Copy `backend/.env.example` to `backend/.env`:
- **Database:** `DATABASE_URL=postgresql+psycopg2://vivoquest:vivoquest_dev@localhost:5434/vivoquest`
- **Razorpay (India, INR):** `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (production refuses `PAYMENT_PROVIDER=mock` and `rzp_test_` keys).
- **Email (SMTP):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME`, `SMTP_USE_TLS=true`.
- **WhatsApp:** `WHATSAPP_MODE=manual`.

## Testing Webhooks Locally With a Tunnel

1. Start a tunnel to port `8000`: `ngrok http 8000` (or `cloudflared tunnel --url http://localhost:8000`).
2. In Razorpay Dashboard (Test Mode) → **Webhooks**:
   - URL: `https://<tunnel-domain>/payments/webhook`
   - Secret: match `RAZORPAY_WEBHOOK_SECRET` in `backend/.env`
   - Events: `payment_link.paid`, `payment_link.expired`, `payment_link.cancelled`, `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`.

---

## How to Run Tests

### Backend (`backend/`)
Start Docker Desktop (PostgreSQL on port `5434`) and run:
```bash
docker compose up -d --build api
docker exec vivoquest-api env PYTHONPATH=. pytest -v
```

### Web (`web/`) & Mobile (`app/`)
```bash
cd web && npx tsc --noEmit && npm run build
cd app && npx tsc --noEmit
```

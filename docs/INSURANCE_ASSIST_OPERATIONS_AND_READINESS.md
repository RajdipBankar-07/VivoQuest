# VivoQuest Insurance Assist — Architecture, Operations & Production Readiness Guide

## 1. System Architecture & Business Model
VivoQuest Insurance Assist implements a **100% Upfront Payment + Insurance Reimbursement** model:
- Patients pay 100% of applicable healthcare fees upfront via Razorpay / authorized payment links.
- Patients register insurance policies (explicit consent required), upload/reuse documents, and raise claims against paid services.
- Four independent claim tracks are maintained in PostgreSQL:
  1. **Document Verification** (`pending` -> `under_review` -> `additional_docs_required` -> `resubmitted` -> `verified` / `rejected`)
  2. **Insurance Claim** (`draft` -> `submitted` -> `ready_for_insurer_submission` -> `submitted_to_insurer` -> `under_review` -> `insurer_query_received` -> `additional_info_submitted` -> `approved` / `partially_approved` / `rejected` / `withdrawn` / `closed`)
  3. **Insurance Settlement** (`pending` -> `verification_pending` -> `verified_receipt` / `partially_settled` / `paid_directly_to_patient` / `reconciliation_required` / `disputed` / `reversed`)
  4. **Patient Refund** (`not_eligible` -> `eligible` -> `pending_approval` -> `approved_for_processing` -> `initiating` -> `processing` -> `completed` / `failed` / `reconciliation_required`)

## 2. Authoritative Refund Eligibility Formula
All monetary calculations use integer paise under PostgreSQL `SELECT ... FOR UPDATE` payment-row locks:
```text
MaximumEligibleRefund = max(
    0,
    min(
        RemainingPaymentCap,          # original_paid - cancel_refunded - ins_completed - ins_reserved
        AvailableInsuranceFunds,      # verified_vivoquest_settlements - claim_ins_completed - claim_ins_reserved
        RemainingApprovedClaimAmount, # approved_amount_paise - claim_ins_completed - claim_ins_reserved
        GatewayRefundableBalance      # gateway(amount - amount_refunded) - ins_reserved (or RemainingPaymentCap for mock)
    )
)
```
Direct-to-patient settlements permanently set `refund_status = "not_eligible"` and block VivoQuest refunds (`409`).

## 3. Document Security & ClamAV Quarantine Workflow
- Uploads validate file extension, MIME type, 10 MB limit, path traversal, magic bytes, JPEG/PNG markers, and PDF active-action rejections (`/Launch`, `/JavaScript`, `/JS`).
- Files enter private quarantine (`private_uploads/insurance_quarantine`), bound to `InsuranceDocumentScanJob` (`sha256_hash` + `version_number` TOCTOU guard), and are scanned via ClamAV `INSTREAM` (`clamav:3310` on internal Docker network).
- Only `clean` documents are promoted to `private_uploads/insurance` and allowed for preview, download (`Cache-Control: no-store, private`, `X-Content-Type-Options: nosniff`), reuse, or insurer package preparation.

## 4. Granular Insurance & Financial RBAC Matrix
| Preset / Role | Permissions |
|---|---|
| `insurance_reviewer` | `insurance.policy.read`, `insurance.policy.verify`, `insurance.document.read`, `insurance.document.verify` |
| `claims_officer` | `insurance.policy.read`, `insurance.document.read`, `insurance.claim.manage`, `insurance.claim.submit` |
| `finance_maker` | `insurance.settlement.record`, `insurance.refund.create`, `insurance.reports.read` |
| `finance_checker` | `insurance.settlement.verify`, `insurance.refund.approve`, `insurance.reports.read` |
| `finance_executor` | `insurance.refund.execute`, `insurance.refund.reconcile`, `insurance.reports.read` |
| `auditor` | `insurance.reports.read`, `insurance.audit.read`, `insurance.policy.read`, `insurance.document.read` |

Maker-checker separation blocks self-verification of settlements and self-approval of refund intents (`403`).

## 5. Notification & Outbox Architecture
- `emit_insurance_event()` persists `Notification` and `InsuranceNotificationOutbox` (`email` / `push`) inside the caller's DB transaction with `dedup_key = "{event_type}:{event_ref}:{user_id}:{channel}"`.
- `dispatch_pending_outbox()` runs after commit and in `_cleanup_loop()` with bounded retries (`max_attempts=3`) and exponential backoff.
- Lock-screen push payloads contain zero policy numbers, amounts, or clinical details.

## 6. Local Startup, Backup & Rollback Guide
- **Start Backend & DB:** `cd backend && docker compose up -d db api` (add `clamav` once signature update proxy/egress is configured).
- **Backup & Restore:**
  - Backup: `pg_dump -U vivoquest -d vivoquest -Fc -f backup.dump` + archive `private_uploads/insurance/`.
  - Isolated Restore: `pg_restore -U vivoquest -d <target_db> --no-owner --no-privileges backup.dump`.
- **Rollback Plan:**
  1. Keep `INSURANCE_FINANCIAL_EXECUTION_ENABLED=false` (immediately halts any settlement/refund execution with `403`).
  2. Roll back container image / git tag; database migrations are additive (`ADD COLUMN IF NOT EXISTS`) and backwards-compatible.

## 7. Verification Evidence & Release Readiness Summary
- **Live ClamAV Container (`vivoquest-clamav`, `clamav/clamav:1.4`):**
  - Connected to `vivoquest_internal` (for `api -> clamav:3310`) and `default` (for outbound `freshclam` updates) with **zero host ports published**.
  - `clamdcheck.sh`: `Clamd is up` | `freshclam --version`: `ClamAV 1.4.7/28228/Fri Jan  1 06:25:12 2027` (`daily.cld` updated from `28210` to `28228`).
  - Live `INSTREAM` scan from `vivoquest-api`: `PING: True`, clean PDF/JPEG/PNG -> `('clean', '')`, EICAR test string -> `('malware_detected', 'Eicar-Test-Signature')`.
- **PostgreSQL & Document Storage Recovery:**
  - `pg_dump -Fc` + isolated `pg_restore` verified (`5|5|5|4|950000` paise identical in `5,805 ms`).
  - Document storage archive + isolated extraction verified (`261` files SHA-256 identical).
- **Dependency Audits (No `--force` applied):**
  - `web` (`npm audit --omit=dev`): `1` moderate (`next`), `1` high (`postcss@8.4.31` nested in `next@15.5.29`; requires breaking `next@16.5.3` upgrade).
  - `app` (`npm audit --omit=dev`): `2` high, `6` moderate (`css-select`, `domutils`, `css-what`, `minimatch` transitive inside `react-native-svg` / `lucide-react-native` / `@expo/fingerprint`).
  - `pip-audit`, `bandit`, `gitleaks`, `trivy`, `playwright`, `adb`: not installed in this environment.
- **Live financial execution remains DISABLED** (`insurance_financial_execution_enabled = False`).
- **Mandatory Project-Owner Actions Before Production Launch:**
  1. Complete interactive Admin Web browser testing (all 12 Insurance/Payments/Notifications routes) and physical Android/iOS device testing.
  2. Configure production SMTP, Expo Push (`PUSH_PROVIDER=expo`), and Razorpay test/live webhook secrets, and execute a live Razorpay sandbox payment + refund + webhook drill.
  3. Implement MFA / step-up authentication for privileged financial admin accounts.
  4. Evaluate `next@16.5.3` upgrade on an isolated branch and run CI security scanners (`pip-audit`, `bandit`, `gitleaks`, `trivy`, OWASP ZAP).
  5. Obtain legal DPDP privacy review, approved data retention policy, and formal insurer settlement authorization before enabling `insurance_financial_execution_enabled`.


## 8. Final Technical Closure Evidence & Release Checklists

### 8.1 ClamAV Persistence & Signature Monitoring
- `backend/docker-compose.yml` permanently attaches `api` (`vivoquest-api`) and `clamav` (`vivoquest-clamav`, `clamav/clamav:1.4`) to `vivoquest_internal` with `CLAMAV_HOST=clamav`, `CLAMAV_PORT=3310`, `mem_limit: 2g`, `cpus: "1.0"`, and zero host-published ClamAV ports.
- `clamav` remains attached to `default` solely for outbound `freshclam` signature updates over HTTPS; in production, isolate `clamav` on `vivoquest_internal` plus an egress-only proxy network.
- `ClamAVClient.version_info()` (`zVERSION\0`) and `GET /admin/insurance/scanner/health` report live engine (`ClamAV 1.4.7`), signature DB version (`28210` / `28228`), and timestamp.
- Fail-closed behavior verified against unreachable scanner port (`('scan_failed', '[Errno 111] Connection refused')`) and live EICAR detection (`('malware_detected', 'Eicar-Test-Signature')`).

### 8.2 Dependency & Static Security Tooling Summary
- **Backend (`pip-audit -r /app/requirements.txt`)**: 120 known advisories reported across 5 pinned packages (`python-multipart 0.0.20`, `pyjwt 2.10.1`, `pytest 8.3.4`, `pillow 10.3.0`, `starlette 0.41.3`). Scheduled for coordinated maintenance window upgrade + regression.
- **Backend (`bandit -r /app/app -ll -ii -q`)**: 0 medium/high-confidence findings reported.
- **Secret Scan (`backend/app/`, `web/src/`, `app/src/`)**: 0 hardcoded `rzp_live_`, private key, or Google API key patterns found.
- **Web (`web/package.json`)**: Updated `next` to `15.5.31` (latest 15.5.x backport). Remaining `npm audit --omit=dev`: 1 moderate (`next`), 1 high (`postcss <=8.5.22`, build-time CSS processing only; remediation requires breaking major upgrade to `next@16.5.3`).
- **Mobile (`app/package.json`)**: `npx expo install --check` passed (`Dependencies are up to date`). Remaining `npm audit --omit=dev`: 2 high (`domutils`), 6 moderate (`css-what`, `minimatch`) — all transitive build-time/static-SVG dependencies (`react-native-svg`, `lucide-react-native`, `@expo/fingerprint`) with no non-breaking upstream patch.
- **Unavailable Host Binaries**: `gitleaks`, `trivy`, `semgrep`, `zap`, and `adb` are not installed on the local Windows host.

### 8.3 Financial Step-Up Authentication
- Added `insurance_financial_step_up_required` (default `False` in dev; enable in production) and `insurance_financial_step_up_max_age_minutes` (default `15`) in `backend/app/config.py`.
- `enforce_financial_step_up()` is enforced on settlement verification, refund approval, refund execution, and insurance RBAC permission updates, requiring either `X-Step-Up-Password` verification or a fresh JWT `iat` within the step-up window.
- `insurance_financial_execution_enabled` remains `False`.

### 8.4 Production Prerequisites Checklist (Owner / Ops Action Required)
- **Razorpay Test-Mode & Live Readiness**: Configure `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and a public HTTPS webhook tunnel for `POST /webhooks/razorpay` before executing sandbox refund tests.
- **Notifications (SMTP & Expo Push)**: Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `PUSH_PROVIDER=expo`, and `EXPO_ACCESS_TOKEN` for non-sandbox delivery.
- **Native Mobile Device Acceptance**: Run physical Android/iOS device verification for `expo-document-picker` (PDF/JPEG/PNG), camera/gallery, secure document download/preview, push deep links, and English/Hindi/Marathi layouts.
- **Backup & Retention Controls**: Encrypt off-site PostgreSQL dumps (`pg_dump`) and `private_uploads/insurance` archives at rest, restrict backup storage via least-privilege IAM, and enforce retention/key rotation schedules.


## 9. Targeted Security Remediation & Final Acceptance Summary

### 9.1 Python Dependency Remediation
- Isolated branch: `security/dependency-remediation`.
- Separated dev/test tools (`pytest==9.2.0`, `pip-audit`, `bandit`) into `backend/requirements-dev.txt`; production `backend/requirements.txt` contains runtime packages only (`fastapi==0.170.9`, `starlette==1.11.2`, `python-multipart==0.0.37`, `pyjwt==2.15.1`, `reportlab==5.2.0`, `Pillow==13.0.0`), plus `pip` (`26.3.1`) and `setuptools` (`84.2.1`) upgraded in `backend/Dockerfile`.
- `pip-audit` before: **120** records (**85** unique advisories across `pillow`, `pyjwt`, `pytest`, `python-multipart`, `starlette`).
- `pip-audit` after rebuild: **1** advisory (`pillow 13.0.0 CVE-2026-137940`, `ImageMath` integer-divide overflow, no upstream fix version released; `ImageMath` is not used in VivoQuest). `pip check`: **0** broken requirements.

### 9.2 Server-Verified Privileged Step-Up Authentication & MFA Policy
- Replaced JWT `iat` freshness checks with `FinancialStepUpGrant` (`financial_step_up_grants` table) and `POST /admin/insurance/auth/step-up` (rate-limited `5 / 10 min`, explicit password re-verification, short-lived `10 min` TTL, bound to `user_id` + `token_version`, single-use `jti` replay protection, audit-logged).
- `_assert_financial_execution_allowed()` blocks `insurance_financial_execution_enabled=True` in `production` whenever `insurance_financial_step_up_required` is `False`.
- **MFA Status**: Explicit password step-up re-authentication is enforced when `insurance_financial_step_up_required=True`; TOTP/IdP MFA enrollment requires project-owner policy approval before production financial enablement.

### 9.3 ClamAV Persistence & Signature Freshness
- **28210 vs 28228 Root Cause**: After container recreation, `clamd` booted on the image's pre-seeded `28210` (`Sun Dec 13 06:26:32 2026`) DB while `freshclam` updated `/var/lib/clamav` (`backend_vivoquest_clamav_db`) in the background; `clamd` `SelfCheck` reloaded `28228` (`Fri Jan  1 06:25:12 2027`, `3,628,201` signatures) 10 minutes later.
- **Freshness Gate**: `ClamAVClient.is_signature_fresh()` enforces `clamav_max_signature_age_days=7` inside `scan_bytes()` so stale signatures fail closed even if `PING` returns `PONG`.

### 9.4 Security Tooling Summary
- **Bandit** (`bandit -r /app/app -ll -ii -q`): 0 medium/high-confidence findings.
- **Gitleaks** (`zricethezav/gitleaks:latest` on `backend/`, `web/src/`, `app/src/`): 0 leaks in `backend/app/`, `web/src/`, `app/src/`; 4 local dev/test entries in untracked `backend/.env` (lines 18, 24, 27, 44) and 1 synthetic test fixture in `backend/tests/test_extra_care_hard_e2e.py:290`.
- **Trivy** (`aquasec/trivy:latest`): `backend-api:latest` image had 0 secrets, 0 CRITICAL Python CVEs, 1 HIGH `setuptools 70.3.0` (`ensurepip` base image artifact), 54 Debian 13.8 base OS CVEs; `trivy config` flagged 1 HIGH (`DS-0002`: non-root `USER` in `Dockerfile`, deferred until `/app/private_uploads` volume ownership migration).
- **Semgrep / OWASP ZAP**: Not executed (host/CI runtime not configured).

### 9.5 External Integration & Device Acceptance Prerequisites
- **Registered Razorpay Webhook Route**: `POST /api/payments/webhook/razorpay` (alias `POST /payments/webhook` in `backend/app/main.py`). Configure `PAYMENT_PROVIDER=razorpay`, `PAYMENT_TEST_MODE=true`, `RAZORPAY_KEY_ID` (`rzp_test_*`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and HTTPS webhook forwarding.
- **SMTP / Expo Push**: Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `PUSH_PROVIDER=expo`, `EXPO_ACCESS_TOKEN`.
- **Mobile Physical Device QA**: `adb` is unavailable on host; validate `expo-document-picker`, camera/gallery, secure PDF download, push deep links, and EN/HI/MR layouts on physical Android/iOS devices.

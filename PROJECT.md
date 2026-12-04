# VivoQuest — Care, Closer to Home

Complete architecture, brand theme, web & mobile application reference, and backend specification for the **VivoQuest** post-discharge home-care platform.

---

## 1. Platform Vision & Core Workflow

VivoQuest coordinates post-discharge home care across **5 user roles** on top of **CARE EMR** (`github.com/ohcnetwork/care`):

1. **Discharge & Draft Plan:** Hospital discharge summary (PDF/image) is uploaded → extracted into a structured `DRAFT` care plan (visit schedule, medicines with timings, nutrition advice, follow-up).
2. **Doctor Review:** Doctor reviews the draft plan side-by-side against the original discharge file on the website and **Approves** or **Rejects** it.
3. **Visit Scheduling & Two-Sided Handshake:** Admin creates visits from an `APPROVED` plan and assigns a nurse. A visit becomes `CONFIRMED` only when both **Nurse** and **Patient** accept; if either proposes a new time, it returns to `PROPOSED` and notifies the other party.
4. **Home Visit & Medical Report:** Nurse completes the visit using condition-based templates (vitals, care checks, notes, up to 3 photos) → stored in **CARE EMR** via backend proxy.
5. **Patient, Family & Doctor Access:** Doctor, Patient, and consented Family members view reports, download/share multi-section PDF reports, track health trends & clinical alerts, and coordinate via Patient–Nurse messaging.

---

## 2. System Architecture & Data Split

```
[ Next.js Web (web/) ]  ──┐
                          ├──► [ FastAPI Backend (backend/) ] ──► [ CARE EMR + MinIO ]
[ Expo Mobile (app/)  ]  ──┘            │
                                        ▼
                             [ PostgreSQL (vivoquest) ]
```

- **Strict Proxy Rule:** Neither `web/` nor `app/` ever calls CARE EMR or MinIO directly, and internal CARE URLs/credentials are never exposed to clients.
- **Data Split:**
  - **CARE EMR:** Patient demographics, discharge summary files, approved plan PDFs, encounters, vital-sign observations, nurse/doctor notes, visit photos.
  - **VivoQuest PostgreSQL (`models.py`):** Users & roles, `audit_log`, patient/file/plan/visit references, `visit_reports` references, `reminders`, `family_consents`, `notifications`, `health_alerts`, `clinical_threshold_configs`, `patient_messages`, `care_templates`, `products`, `product_clicks`, `login_attempts`.

---

## 3. Official Brand Identity, Colour Theme & Typography

Source of truth: `VivoQuest Colour and Typography.pdf` and the official **VivoQuest** logo (`#3F22B0` rounded square with white house outline & heart + `#1E1636` `VivoQuest` wordmark + `"Care, Closer to Home"` tagline).

### Brand Colours (Applied to Mobile Patient & Family App in `app/src/theme.ts` & `VivoQuest_Patient_App_Reference.html`)
| Token | HEX | Usage |
| :--- | :--- | :--- |
| Primary Purple | `#6D42E8` | App primary actions, buttons, links, active bottom tabs |
| Deep Purple | `#4520B8` | Pressed states, eyebrow labels, purple text on tinted backgrounds |
| Lavender Tint | `#EAE4FF` | Selected rows, chips, icon backgrounds, callouts |
| Soft Tint | `#F3F0FF` | Section bands, subtle surfaces |
| Page Background | `#F7F5FF` | Screen background |
| Ink (Primary Text) | `#1E1636` | Headings and body copy |
| Slate (Secondary Text) | `#4B5565` | Captions, helper text, inactive tab labels |
| Border / Divider | `#D8D2EC` | Card outlines, dividers, input borders |
| Card Surface | `#FFFFFF` | Cards, inputs, text on purple |

### Semantic Status Colours (Never Replaced with Purple)
| Meaning | Text / Solid | Background | Usage |
| :--- | :--- | :--- | :--- |
| **Success** | `#1B6E3C` | `#E6F4EC` | Completed visits, confirmed visits, taken medicines, approved plans |
| **Danger** | `#B42332` | `#FBE9EA` | Urgent clinical alerts, cancelled visits, missed doses, critical errors |
| **Attention** | `#8A5A00` | `#FFE7A8` | Pending visits, pending medicines, attention-required alerts |

### Typography
- **Font Stack:** `'Google Sans Flex', 'Google Sans', 'Roboto Flex', 'Segoe UI', Arial, sans-serif` (native system sans-serif fallback on Android/iOS when custom `.ttf` files are not bundled).
- **Allowed Weights:** `400` (Regular body), `500` (Medium labels/tabs), `600` (Semibold buttons/eyebrows), `700` (Bold headings).
- **Minimum Size:** `12px` across all labels and badges.
- **Note on `web/` & Nurse Mobile:** `web/src/styles/tokens.ts` and Nurse mobile (`app/src/styles.ts`) currently retain the Deep Teal (`#0F766E` / `#F4F7FA`) palette and were intentionally left unchanged during Patient & Family rebranding.

---

## 4. Mobile Application (`app/` — Expo React Native)

### Patient & Family Experience
- **Bottom Navigation (`BottomNavigation.tsx`):** `Home`, `Visits`, `Reports`, `My Plan`, `More`.
- **Branding Header (`PatientAppHeader.tsx`, `VivoQuestLogo.tsx`):** Official VivoQuest icon + wordmark + responsive `"Care, Closer to Home"` tagline, EN/MR (`English` / `मराठी`) language toggle (`i18n.ts`), notification bell with unread count, and initials profile button.
- **Screens:**
  - **Home (`PatientTodayScreen.tsx`):** Health Alert summary banner, Hero Next Visit card, Today's Care card with `CircularProgressRing` (ticks to `100% Completed` + interactive checklist), Quick Actions strip, Care Team card (assigned nurse + treating doctor), Latest Medical Report strip.
  - **Visits & Calendar (`PatientVisitsScreen.tsx`, `PatientVisitDetailScreen.tsx`):** Monthly calendar with status dots (Green = Confirmed/Done, Amber = Pending, Red = Cancelled/Rescheduled old date), Visit Details with preparation checklist, Accept / Propose New Time handshake.
  - **Medical Reports (`ReportsListScreen.tsx`, `ReportDetailScreen.tsx`, `pdfReport.ts`):** Document-style report cards, vitals grid with review flags, Previous Visit Comparison, photo lightbox, and authenticated **Download PDF** / **Share PDF** via `expo-file-system` + `expo-sharing`.
  - **My Plan / Care Plan & Health (`PatientPlanScreen.tsx`):** Doctor-approved plan banner, daily progress ring, time-grouped medicines & routine (`Morning`, `Afternoon`, `Evening`, `Night`, `When Needed`), scheduled local notifications (`notifications.ts` via `expo-notifications`), collapsible full prescribed list, Nutrition & Follow-Up, Medical Reports list, SVG Health Trends sparklines, Health Analysis Summary, and Health Alerts.
  - **Health Alerts (`PatientAlertsScreen.tsx`):** Filterable (`All`, `Unread`, `Health Alerts`, `Medication Alerts`), swipe-to-dismiss (`SwipeableRow`) with critical-alert protection, tap-to-open destination, `Mark Read`, `Dismiss`.
  - **Care Team Messages (`PatientMessagesScreen.tsx`):** 1-to-1 messaging thread with the patient's assigned nurse, timestamps, and read receipts.
  - **Notifications (`NotificationsScreen.tsx`):** Separate operational notification centre with `Mark All as Read`, swipe-to-dismiss, and tap-to-navigate.
  - **More, Schedule, Family, Store, Settings:** `PatientMoreScreen.tsx`, `PatientScheduleScreen.tsx`, `PatientFamilyScreen.tsx` (up to 6 family members with `can_view_plan` & `can_tick_reminders`), `PatientStoreScreen.tsx` (external seller links), `PatientSettingsScreen.tsx`.
  - **Family View (`FamilyVisitsScreen.tsx`):** Styled with the unified Purple Patient UI while strictly enforcing `can_view_plan` and `can_tick_reminders`.

### Nurse Mobile Experience (Unmodified)
- `TodayScreen.tsx`, `VisitDetailScreen.tsx`, `VisitFormScreen.tsx`, `NotificationsScreen.tsx`.

---

## 5. Web Application (`web/` — Next.js 15 App Router)

Shared layout in `web/src/components/AppShell.tsx` and UI primitives in `web/src/components/ui/`:
- **Auth & Dev:** `/login`, `/design`
- **Admin:** `/admin` (overview), `/admin/patients`, `/admin/patients/[id]` (6 tabs: Overview, Discharge files, Care plan, Visits, Family & login, Pricing), `/admin/visits` (list & week calendar + bulk nurse assignment), `/admin/nurses`, `/admin/store`, `/admin/reports` (Recharts analytics)
- **Doctor:** `/doctor` (overview), `/doctor/plans/[id]` (two-column discharge viewer + plan editor/approval), `/doctor/patients`, `/doctor/patients/[id]` (Summary, Plan, Reports + lightbox, Trends, Files, Doctor-only Notes)
- **Nurse:** `/nurse`, `/nurse/visits`, `/nurse/visits/[id]/report`, `/nurse/patients`, `/nurse/alerts`
- **Patient, Family & Store:** `/patient`, `/family`, `/store`

---

## 6. Backend (`backend/` — FastAPI + PostgreSQL)

- **Key Modules:**
  - `app/main.py` — Auth, RBAC, Admin/Doctor/Nurse/Patient/Family/Store endpoints, CARE proxy, `/alerts`, `/clinical-thresholds`, `/messages`, `/patients/{id}/trends`, `/visits/{id}/report`, `/visits/{id}/report/pdf`.
  - `app/care_client.py` — CARE EMR client with automatic `401`/`403` token refresh and MinIO `read_signed_url` retry.
  - `app/pdf_util.py` — Pure-Python multi-page hospital-style PDF generator (`build_visit_report_pdf`) with repeating header/footer, patient & visit grids, vital comparison table, assessment table, nurse notes, and embedded JPEG photo attachments.
  - `app/alerts_service.py` — Clinician-configured thresholds (`ClinicalThresholdConfig`), visit-to-visit vital comparison, missed medicine/care activity alerts (with 90-minute grace period), follow-up alerts, and rule-based `build_health_analysis_summary`.
  - `app/models.py` — SQLAlchemy models (`Base.metadata.create_all` + `_ensure_patient_columns()`).

---

## 7. Core Business Rules & Verification

1. **Clinical Safety:** AI plan extraction is always `DRAFT` until Doctor approval; VivoQuest never diagnoses or alters prescriptions; critical health alerts cannot be silently dismissed.
2. **RBAC & Privacy:** Doctor notes are doctor-only; Patient–Nurse messages are restricted to the linked patient and their `assigned_nurse_id`; completed/cancelled visits are locked.
3. **Verification Commands:**
   - **Backend (`backend/`):** `docker compose up -d --build api` then `docker exec vivoquest-api env PYTHONPATH=. pytest -v`
   - **Mobile (`app/`):** `npx tsc --noEmit` and `npx expo export --platform android --output-dir .expo-verify`
   - **Web (`web/`):** `npx tsc --noEmit` and `npm run build`

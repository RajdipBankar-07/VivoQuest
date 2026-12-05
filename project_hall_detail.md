# VivoQuest — Complete Project Overview (Split into Small Parts for ChatGPT)

---

## PART 1: Project Vision, Architecture & Tech Stack

**What is VivoQuest?**
VivoQuest is a post-discharge home-care coordination platform built on top of CARE EMR. When a patient is discharged from the hospital, VivoQuest helps coordinate their recovery at home across 5 user roles:
1. **Admin** — registers patients, uploads discharge summaries, generates AI/rule-extracted draft care plans, creates scheduled visits, assigns nurses, manages pricing, and manages the home-care Store.
2. **Doctor** — reviews draft care plans side-by-side against the original discharge PDF/image, edits & approves/rejects plans, monitors patient vitals trends with visual out-of-range alerts (never diagnoses), and writes doctor-only clinical notes.
3. **Nurse** — views today's schedule, accepts or proposes new visit times, fills out condition-based dynamic visit report forms (vitals, care checks, notes, up to 3 photos) on web or mobile.
4. **Patient** — views today's visit, ticks daily medicine reminders, reads approved care plan, accepts/reschedules visits, views completed visit reports, invites/manages up to 6 family members with granular permissions, and browses the Store.
5. **Family** — read-only view of visit schedule and completed reports (and optionally medicines/checklist if permitted by the patient).

**Tech Stack:**
- **Website (`web/`):** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, `lucide-react` icons, `recharts` charts, `Plus Jakarta Sans` font (`next/font/google`).
- **Backend (`backend/`):** FastAPI (Python 3.11), PostgreSQL (`vivoquest`), SQLAlchemy, JWT auth + bcrypt, RBAC, `audit_log`.
- **EMR Integration:** Open-source CARE EMR stores patient demographics, discharge files, approved plan PDFs, encounters, vitals observations, visit photos, and doctor clinical notes. VivoQuest DB stores only IDs/references and workflow state.
- **Mobile App (`app/`):** Expo (React Native) for Nurse, Patient, and Family roles.

---

## PART 2: Website Routes & Current Design System

**Design System (`web/src/styles/tokens.ts`, `web/src/app/globals.css`, `web/src/components/ui/`):**
- **Palette:** Deep Teal primary (`#0F766E`), soft grey-blue page background (`#F4F7FA`), white cards (`#FFFFFF`) with subtle borders (`#E2E8F0`), green/amber/red/blue status colors.
- **Shared Layout (`web/src/components/AppShell.tsx`):** Left sidebar with grouped role navigation (`ROLE_NAV_CONFIG`), responsive mobile drawer, sticky top bar with page title, notification bell with unread count, user avatar, role badge, and Logout.
- **UI Primitives (`web/src/components/ui/`):** `Button`, `Input`, `Select`, `Textarea`, `SearchBox`, `Card`, `StatCard`, `Badge`, `StatusChip`, `Table` (sticky header), `Pagination`, `Tabs`, `Modal`, `Drawer`, `ConfirmDialog`, `Toast`, `EmptyState`, `Skeleton`, `Avatar`.

**All Website Routes:**
- `/login` — Split-screen login page.
- `/design` — Development-only component preview page.
- `/admin` — Overview (7 stat cards, Needs Attention, Recent Activity).
- `/admin/patients` & `/admin/patients/[id]` — Patient list + Register drawer; 6-tab patient detail (Overview & Care Templates, Discharge Files drag-and-drop, Care Plan, Visits, Family & Login, Pricing).
- `/admin/visits` — Filters, Table & Week Calendar views, bulk nurse assignment, completed report modal.
- `/admin/nurses` — Nurse workload table + Add Nurse drawer.
- `/admin/store` — Product grid, image upload, Add/Edit drawer with live patient preview.
- `/admin/reports` — Recharts analytics (visits/week, store clicks, new patients/month).
- `/doctor` — Overview (4 stat cards, Plans Waiting, Patients Needing Attention, Recent Reports).
- `/doctor/plans/[id]` — Two-column plan review (left: PDF/image viewer; right: plan sections + sticky Approve/Reject bar when DRAFT; read-only when APPROVED/REJECTED).
- `/doctor/patients` & `/doctor/patients/[id]` — Patient list with last vitals; 6-tab detail (Summary, Plan, Reports with photo lightbox, Trends with shaded safe-range Recharts, Files, Doctor-only Notes).
- `/nurse` — Today's greeting, visit cards ordered by time, Accept / Propose New Time drawer, Start Visit Report.
- `/nurse/visits` & `/nurse/visits/[id]/report` — List/Calendar visits + dynamic care-template visit report form with 3-photo upload & review summary modal.
- `/nurse/patients` & `/nurse/alerts` — Assigned patients + notifications.
- `/patient` — 6-tab portal (Home with checklist + progress bar + Important box, My Plan, Visits, Reports, Family, Alerts).
- `/family` — Read-only visits & reports + conditional Plan/Checklist.
- `/store` — Patient/Family/Admin Store with category filters and external seller Buy buttons.

---

## PART 3: Core Business Rules & Constraints (Must Preserve)

1. **Strict RBAC & Privacy:**
   - Doctor clinical notes (`/doctor/patients/[id]/notes`) are visible to doctors only.
   - Completed (`COMPLETED`) and cancelled (`CANCELLED`) visits are locked (no Accept or Propose New Time buttons).
   - Approved (`APPROVED`) and rejected (`REJECTED`) plans are strictly read-only.
   - Store Buy links must open external seller websites (`https://`); VivoQuest never processes store payments.
   - Never expose CARE URLs or storage links in the browser.
2. **UI & UX Rules:**
   - Every action button must disable immediately on first click and show `"Please wait..."` or a loading spinner.
   - Every section must handle empty/missing data gracefully (EmptyState, optional chaining, error boundaries).
   - Visual vital-sign highlights (red) are for doctor review only — the app never diagnoses.
   - Accessible typography (`>= 14px` body, `>= 16px` key headings/content) and clear keyboard focus outlines.

---

## PART 4: Prompt to Give ChatGPT for UI Refinement

Copy and paste this prompt to ChatGPT after sharing Parts 1–3:

> "You now have the full context of VivoQuest. All backend APIs and business logic are complete and working. However, our Next.js 15 + Tailwind CSS v4 dashboards currently look too utilitarian and plain.
>
> Help me refine the visual design, layout hierarchy, spacing, typography, micro-interactions, and component polish across the website (`web/src/components/ui/`, `AppShell.tsx`, and the role dashboards) WITHOUT changing any API endpoints, data shapes, or business rules.
>
> Specifically:
> 1. Audit our current `tokens.ts`, `AppShell.tsx`, and UI primitives (`Button`, `Card`, `StatCard`, `Table`, `StatusChip`, `Tabs`) and suggest concrete Tailwind class upgrades for a calm, modern, trustworthy healthcare SaaS aesthetic (like Linear/Stripe/modern clinical portals).
> 2. Give me improved layouts for one dashboard at a time (starting with `AppShell` + `/admin`, then `/doctor`, `/nurse`, `/patient`, `/family`) with better visual hierarchy, cleaner card density, subtle elevation, better empty states, and mobile responsiveness.
> 3. Keep all buttons disabled while loading, preserve all `SectionErrorBoundary` wrappers, and output ready-to-paste TypeScript/TSX code for each file we refine."

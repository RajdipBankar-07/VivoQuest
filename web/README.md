# VivoQuest Web

> **Note:** The hero must match the design file (`VivoQuest-Website-main/VivoQuest Web App.html`). All locked hero values live in `src/components/landing/LockedHero.module.css` and `src/components/landing/LockedHero.tsx`. Do not edit casually.

## Admin Design System

- **Theme tokens:** Deep indigo sidebar (`#2B1587`), purple primary (`#4520B8`, `#6D42E8`), lilac page background (`#F7F5FF`), white cards (`rounded-[20px]`), `#17143A` text, `#667085` muted text, `#18845B` success, `#B42318` danger, `#8A4B00` warning, `Manrope` font.
- **Shared primitives (`src/components/ui/`):** `PageHeader`, `Card`, `KpiCard`, `ChartCard`, `DataTable` / `Table`, `StatusChip`, `Button`, `Input`, `Select`, `Modal`, `ConfirmDialog`, `Tabs`, `EmptyState`, `ErrorState`, `Skeleton`.
- **Shell (`src/components/AppShell.tsx`):** Responsive sidebar (collapsible on desktop, slide-over drawer on mobile), real-count action badges (`GET /admin/sidebar-badges`, 60s cache), page search, environment pill (`NEXT_PUBLIC_APP_ENV || "Local"`), Support, and Notifications.

## Running Tests

- **Frontend typecheck & build:**
  ```powershell
  cd web
  npx tsc --noEmit
  npm run build
  ```
- **Backend pytest suite (isolated `vivoquest_test` database):**
  ```powershell
  docker exec vivoquest-api python -m pytest tests/test_group_d.py tests/test_group_c.py tests/test_db_safety.py tests/test_overview_analytics.py tests/test_web_login.py tests/test_rbac_website_audit.py tests/test_store.py -v
  ```
- **Schema drift check (read-only):**
  ```powershell
  docker exec vivoquest-api python scripts/check_schema_drift.py
  ```

# Project Progress

## Extension pass: branding, themes, shifts, and mobile PWA

Added after the initial workspace:

- **Appearance settings** — admin sets the primary brand color (presets or custom hex) and default theme (light / dark / follow device); applied as CSS variables at the root layout so there is no brand flash. Each user gets a light/dark/system toggle in the admin topbar, employee portal, and sign-in page. Full dark palette with contrast-aware text on primary buttons.
- **Company profile** — name, tagline, contact email/phone, website, address, timezone, and logo upload (resized client-side to PNG/JPEG data URL under the sheet cell limit). Logo and company name appear in the admin sidebar, sign-in screen, employee portal, manifest, page titles, and theme-color.
- **Teams & shifts** — new `Shifts` table with per-shift working days, start/end, early check-in window, check-in close window, late threshold, grace, check-out cutoff, and half-day threshold. Presets include 09:00–18:00, 00:00–12:00, 12:00–00:00, and 20:00–08:00. Departments have a default team shift; employees have an optional own-shift override (priority: employee → team → office timing).
- **Shift-aware attendance day** — attendance date is the shift start date. Overnight shifts keep check-out after midnight on the previous attendance date, day reset happens after the check-out window closes (or when an open record is completed), and per-shift working days determine weekends. 24-hour coverage is modelled with two 12-hour shifts per team.
- **Overtime & reports** — overtime minutes recorded at check-out against the shift end; shown in admin attendance, reports, CSV/XLSX/PDF exports, employee portal, and monthly summaries.
- **Schema upgrade** — Sheets header migration appends new columns to existing tabs (`shiftId`, `overtimeMinutes`, new `Shifts` tab) automatically on first access; MySQL tables add missing columns; backup/restore includes shifts and branding; database backup UI lists the shifts category.
- **Mobile PWA** — dynamic manifest, service worker v2 with offline fallback page, and an Install app control on sign-in, admin topbar, and employee portal (native prompt when available; iOS Add to Home Screen instructions).
- **Setup access test** — the one-time setup page tests both spreadsheets before connecting (`POST /api/setup/access`, setup-token protected): it shows the exact service-account address with a copy button, reports control and operational spreadsheet access separately, distinguishes view-only from missing sharing (write probe using a no-op title update), and flags invalid URLs.
- **Tests** — 76 API integration checks against the mock Sheets server (branding validation, shift CRUD, team/employee resolution, closed/off-shift rejection, late/half-day/overtime checkout, overnight day reset, manual overnight add and correction, reports/exports, backup preview, deactivation fallback) plus browser checks for dark/light themes, brand color apply, shift form, and mobile employee portal.

## Completed stages

1. **Project initialization** — Next.js 16 App Router, TypeScript, Tailwind v4, shadcn-style button, Lucide icons, PWA manifest/service worker.
2. **Architecture & design system** — Daymark palette (background `#f4f6f8`, brand teal `#276b72`, neutrals, semantic status colors), Geist typography, shared CSS components, responsive layouts.
3. **Authentication** — scrypt password hashing, control-spreadsheet sessions, login rate limiting, setup token bootstrap, role-based route/API guards.
4. **Google Sheets integration** — control + operational spreadsheet architecture, centralized repositories, tab/column validation, active spreadsheet switching.
5. **Employee management** — add, edit, reset password, activate/deactivate, search/filter, profile + attendance history view.
6. **Department management** — CRUD with unique names and safe deactivation.
7. **Attendance** — server-timestamped check-in/out, windows, late/grace/half-day rules, working days, holidays, approved-leave awareness, per-employee lock, admin add/correct with audit trail.
8. **Office timing & calendar** — full timing settings, working-day toggles, holiday CRUD, daily server-side recalculation.
9. **IP restrictions** — control-sheet allowlist, server enforcement on employee portal and attendance API, admin recovery path, settings UI with current-connection test.
10. **Leave management** — Casual/Sick/Annual/Unpaid/Other, overlap prevention, approve/reject with reason, employee cancellation, filters, audit logs.
11. **Reports & analytics** — nine report types, filters, real summaries, CSV/XLSX/PDF exports, employee self-export.
12. **JSON import/export** — categorized export, templates (JSON + Google Sheets XLSX), validation preview, merge/replace with confirmation and audit.
13. **Admin settings** — organization, timing, attendance rules, notifications, network/IP, security/sessions, storage backend.
14. **PWA** — manifest with any + maskable icons, installable standalone mode, static-only service worker, offline banner, reconnection refresh.
15. **Audit logs** — read-only viewer with search/action filters/pagination.
16. **Security hardening** — same-origin checks, body limits, server validation, safe import, encrypted MySQL credentials, security headers.
17. **Documentation** — README, setup guides, deployment, security.

## QA pass (end-to-end against a mock Google Sheets API)

Verified: setup/bootstrap, admin/employee login, role redirects, dashboard, departments, employees (add/edit/password reset/deactivate/reactivate, session revocation on deactivation), check-in/check-out (present, late, half day, duplicate, check-out without check-in, outside window, holiday, non-working day, approved leave), leave submit/overlap/approve/reject/cancel, admin attendance add/correct with audit trail, working days & holidays, reports and CSV/XLSX/PDF exports (employee scoped), backup export/templates/validation/merge/replace, spreadsheet test/switch/copy, IP allowlist enforcement (exact, CIDR, disabled, admin recovery), audit logs, login rate limiting, PWA manifest/icons/service worker, responsive layouts at 390×844 and 1280×800.

Bugs found and fixed during the pass:

- Bootstrap email regex was double-escaped and rejected any email containing the letter `s`.
- Setup token validation required 32 bytes even though shorter configured tokens were accepted by the setup page; it now accepts configured tokens of 8+ bytes with constant-time comparison.
- Successful sign-ins counted toward the login rate limit and the 429 message hard-coded 15 minutes; only failed attempts count now and the message uses the configured window.
- Login-attempt pruning cleared the header row; it now rewrites headers.
- The sidebar could hide the sign-out control on shorter screens (≤ ~800px) with 10 nav items; it now compacts and scrolls.
- The mobile employee live clock was hidden by the timezone-chip font-size override.
- Employee creation could fail after a successful save because the form was reset from a stale event reference.

## Deliberate limitations / follow-ups

- **Google Sheets transactions**: sheet writes are non-transactional; attendance writes are serialized in-process. Use a single instance.
- **Web Push**: browser notification permission and in-app reminders are implemented; background push delivery would require an external scheduler/push service, which was intentionally avoided because the project is limited to free infrastructure.
- **React Bits**: animations are hand-built CSS transitions (including `prefers-reduced-motion` support) rather than copying React Bits components, to avoid adding a heavy animation dependency; motion is limited to subtle bar/chart transitions and no layout-shifting effects.
- **Optional MySQL backend**: kept from earlier work as an opt-in switch inside Settings; Google Sheets remains the default and control plane.
- **Legacy route names**: admin functionality is organized as tabs in a single workspace shell instead of `/admin/*` sub-routes (the specification allows improving the route structure). Employee portal uses in-page sections (`/employee#today`, `#history`, `#leaves`, `#profile`).

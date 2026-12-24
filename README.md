# Daymark Attendance

A production-ready Attendance Management PWA for small organizations, built with Next.js App Router, TypeScript, Tailwind CSS, and Google Sheets as the primary live database.

## Features

- **Two panels**: Admin workspace and a separate Employee portal.
- **Authentication**: server-side sessions stored in a fixed control spreadsheet, scrypt password hashing, HTTP-only cookies, role-based authorization, configurable login rate limiting.
- **Employees**: add, edit, deactivate/reactivate, reset passwords, assign an individual shift/timing, filter by status/department, view profile, resolved schedule, and attendance history.
- **Teams & shifts**: create unlimited shift timings (same-day, 12-hour halves such as 12am–12pm and 12pm–12am, overnight shifts like 20:00–08:00, 24-hour coverage across teams), per-shift working days, check-in/check-out windows, late threshold, grace period and half-day rule. Teams get a default shift; employees can override it. Attendance is recorded against the **shift start date**, so a check-out after midnight (or an overnight day reset) stays on the correct attendance day.
- **Departments**: create, edit, activate/deactivate, assign a default team shift, unique names, safe reassignment rules.
- **Attendance**: server-timestamped check-in/check-out using the employee's assigned shift (or team default / office timing), late threshold + grace period, half-day threshold, shift-based working days and holidays, approved-leave awareness, overtime tracking, concurrency lock per employee.
- **Admin attendance**: filter by date range, employee, department, status, search; add missing records (overnight check-outs are mapped to the next day automatically); correct records with reason; overtime column and summary; every manual change writes an audit entry with original and updated values.
- **Branding & appearance**: admin can set the company name, tagline, contact details, website, logo (uploaded and resized in the browser), primary brand color (presets or custom hex) and default theme (light, dark, or follow device). Brand color applies across the UI, manifest theme color, and login/portal headers.
- **Dark theme**: light, dark, and system themes with a header toggle; each person's choice is stored on their device, while the admin sets the default for new devices.
- **Overtime**: overtime minutes are recorded at check-out against the shift end and included in admin attendance, reports, exports, the employee portal, and monthly summaries.
- **Leaves**: Casual, Sick, Annual, Unpaid, Other; overlap prevention; approve/reject with reason; employees can cancel pending requests; approved leave is never counted as absence.
- **Calendar**: configurable working days and holiday management.
- **IP restrictions**: server-side allowlist in the control spreadsheet (IPv4, IPv6, IPv4 CIDR) applied to employee portal and attendance APIs; administrators stay recoverable.
- **Reports & exports**: daily, weekly, monthly, employee, department, late, absence, leave, and working-hours reports with CSV, Excel (XLSX), and PDF export. Employees can export only their own history.
- **Database management**: inspect active spreadsheet and required tabs/columns, test and switch spreadsheets safely, download Google Sheets and JSON templates.
- **JSON backup & restore**: export all or selected categories without credentials or password hashes; import with server-side validation, duplicate/reference detection, preview, merge, and confirmed replace.
- **Settings**: organization profile + logo, appearance (brand color, default theme), timezone, office timing, attendance windows, late/grace/half-day rules, notification preferences, session duration, login limits, IP allowlist, storage backend.
- **Audit logs**: read-only viewer for sensitive changes.
- **PWA (installable on mobile)**: dynamic manifest with company name and brand color, icons (any + maskable), service worker with static caching and an offline fallback page, in-app **Install app** button (native install prompt on Android/desktop Chrome, Add to Home Screen instructions on iPhone/iPad), offline indicator, responsive layout.
- **Automatic data upgrade**: existing Google Sheets workspaces get new tabs/columns appended safely on first use; MySQL tables get missing columns added automatically; backups include shifts and branding.

## Quick start

1. Install dependencies: `pnpm install`
2. Configure environment variables (see [ENVIRONMENT_SETUP.md](./ENVIRONMENT_SETUP.md) and [GOOGLE_SHEETS_SETUP.md](./GOOGLE_SHEETS_SETUP.md)).
3. Run the dev server: `pnpm dev` and open `http://localhost:3000`.
4. Complete the one-time `/setup` page: enter the setup token and the operational Google Sheets URL, click **Test spreadsheet access** (it shows the exact service-account address to share both sheets with), then enter the administrator details and connect. **Where every credential comes from is in [SETUP_GUIDE.md](./SETUP_GUIDE.md).**
5. Sign in at `/login`. Optional: switch the operational store to MySQL from **Settings → Storage** — see [SETUP_GUIDE.md](./SETUP_GUIDE.md#3-optional-mysql-database).

## Scripts

- `pnpm dev` — development server
- `pnpm build` — production build
- `pnpm start` — production server
- `pnpm preview:sheets` — local Google Sheets stand-in for offline development/preview (persists to `.preview-data/sheets.json`)
- `pnpm exec tsc --noEmit` — TypeScript check

### Offline preview data

To run the app without live Google credentials, run `pnpm dev:preview` instead of `pnpm dev`. It starts the local Sheets stand-in (`pnpm preview:sheets`, port 4010, data in `.preview-data/sheets.json`) and Next.js with the OAuth token and Sheets API endpoints redirected to it, then you complete `/setup` as usual with any spreadsheet URL. Production (`pnpm build` / `pnpm start`) never uses these overrides and always talks to real Google Sheets.

More documentation: [SETUP_GUIDE.md](./SETUP_GUIDE.md) (where to get every credential, first-run, optional MySQL, day-to-day usage), [PROJECT_PROGRESS.md](./PROJECT_PROGRESS.md), [GOOGLE_SHEETS_SETUP.md](./GOOGLE_SHEETS_SETUP.md), [ENVIRONMENT_SETUP.md](./ENVIRONMENT_SETUP.md), [DEPLOYMENT.md](./DEPLOYMENT.md), [SECURITY.md](./SECURITY.md).

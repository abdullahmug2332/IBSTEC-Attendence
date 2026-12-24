# Daymark Attendance

A production-ready Attendance Management PWA for small organizations, built with Next.js App Router, TypeScript, Tailwind CSS, and Google Sheets as the primary live database.

## Features

- **Two panels**: Admin workspace and a separate Employee portal.
- **Authentication**: server-side sessions stored in a fixed control spreadsheet, scrypt password hashing, HTTP-only cookies, role-based authorization, configurable login rate limiting.
- **Employees**: add, edit, deactivate/reactivate, reset passwords, filter by status/department, view profile and attendance history.
- **Departments**: create, edit, activate/deactivate, unique names, safe reassignment rules.
- **Attendance**: server-timestamped check-in/check-out with configurable windows, late threshold + grace period, half-day threshold, working days and holidays, approved-leave awareness, concurrency lock per employee.
- **Admin attendance**: filter by date range, employee, department, status, search; add missing records; correct records with reason; every manual change writes an audit entry with original and updated values.
- **Leaves**: Casual, Sick, Annual, Unpaid, Other; overlap prevention; approve/reject with reason; employees can cancel pending requests; approved leave is never counted as absence.
- **Calendar**: configurable working days and holiday management.
- **IP restrictions**: server-side allowlist in the control spreadsheet (IPv4, IPv6, IPv4 CIDR) applied to employee portal and attendance APIs; administrators stay recoverable.
- **Reports & exports**: daily, weekly, monthly, employee, department, late, absence, leave, and working-hours reports with CSV, Excel (XLSX), and PDF export. Employees can export only their own history.
- **Database management**: inspect active spreadsheet and required tabs/columns, test and switch spreadsheets safely, download Google Sheets and JSON templates.
- **JSON backup & restore**: export all or selected categories without credentials or password hashes; import with server-side validation, duplicate/reference detection, preview, merge, and confirmed replace.
- **Settings**: organization profile, timezone, office timing, attendance windows, late/grace/half-day rules, notification preferences, session duration, login limits, IP allowlist, storage backend.
- **Audit logs**: read-only viewer for sensitive changes.
- **PWA**: manifest, icons (any + maskable), service worker for static assets only, offline indicator, responsive layout.

## Quick start

1. Install dependencies: `pnpm install`
2. Configure environment variables (see [ENVIRONMENT_SETUP.md](./ENVIRONMENT_SETUP.md) and [GOOGLE_SHEETS_SETUP.md](./GOOGLE_SHEETS_SETUP.md)).
3. Run the dev server: `pnpm dev` and open `http://localhost:3000`.
4. Complete the one-time `/setup` page: enter the administrator details, the operational Google Sheets URL, and the setup token.
5. Sign in at `/login`.

## Scripts

- `pnpm dev` — development server
- `pnpm build` — production build
- `pnpm start` — production server
- `pnpm exec tsc --noEmit` — TypeScript check

More documentation: [PROJECT_PROGRESS.md](./PROJECT_PROGRESS.md), [GOOGLE_SHEETS_SETUP.md](./GOOGLE_SHEETS_SETUP.md), [ENVIRONMENT_SETUP.md](./ENVIRONMENT_SETUP.md), [DEPLOYMENT.md](./DEPLOYMENT.md), [SECURITY.md](./SECURITY.md).

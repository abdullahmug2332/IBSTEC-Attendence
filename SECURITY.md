# Security

## Authentication & sessions

- Passwords are hashed with scrypt (N=32768, r=8, p=1, 16-byte salt, 64-byte key) and compared in constant time. Minimum password length is 12 characters.
- Sessions use a random 256-bit token in an HTTP-only, `SameSite=Lax`, `Secure` (production) cookie. Only an HMAC-SHA256 digest of the token is stored in the control spreadsheet `Sessions` tab.
- Session lifetime is configurable (default 8 hours, 1–168). Every request re-validates the session row, expiry, employee active status, and role from the live data store. Deactivating an employee immediately invalidates their sessions.
- Login attempts are rate limited per email hash with configurable limits (default 8 attempts per 15 minutes). Old attempt rows are pruned.
- All state-changing API routes require a same-origin `Origin` header and enforce content-length limits. All mutations validate allowed fields and input types on the server.

## Authorization

- `requireRole` runs server-side for every API route and page; UI state is never trusted for access control.
- Employees can only read or modify their own attendance and leave records. `/api/reports` and `/api/reports/export` force the employee scope to the signed-in account.
- Only administrators can manage employees, departments, holidays, attendance corrections, settings, IP rules, audit logs, database switching, and backups.
- Employees cannot cancel, approve, or modify another employee's leave, and cannot create or edit attendance directly.

## IP restrictions

- The allowlist lives in the fixed control spreadsheet (`ipRestrictionsEnabled`, `ipAllowlist`).
- Enforcement is server-side in `/employee` and `/api/attendance` (portal access, check-in, checkout, leave via portal), returning HTTP 403 with a clear message. Direct API requests are rejected.
- Client addresses are read from `x-vercel-forwarded-for` on Vercel (`VERCEL=1`) or from forwarded headers when `TRUST_PROXY=1` on a self-hosted deployment behind a trusted proxy. Arbitrary forwarded headers are not trusted otherwise.
- Administrators are never blocked so they can always repair the allowlist. Recovery: set `ipRestrictionsEnabled` to `false` in the control spreadsheet Control tab.
- Limitation: IP restrictions identify the public network address, not physical location. VPNs, mobile hotspots, and ISP address changes can change the detected IP.

## Data protection

- Google service-account credentials are read only from server environment variables and are never sent to the browser.
- JSON backups omit password hashes, Google credentials, and storage credentials. Importing ignores any `passwordHash` fields; new imported accounts cannot sign in until an administrator sets a password.
- MySQL passwords are encrypted with AES-256-GCM using a key derived from `BETTER_AUTH_SECRET` and are never returned to the browser.
- Spreadsheet URLs are validated (`https://docs.google.com/spreadsheets/d/<id>`), and the service account must be able to open the spreadsheet before it is activated.
- Uploaded JSON is treated as untrusted: schema version, categories, types, lengths, duplicates, date validity, and cross-record references are validated server-side; replace mode requires an explicit typed confirmation.
- Service worker caches static assets only. Authenticated documents and API responses are never cached.
- Audit logs are append-only from the app; no endpoint allows editing or deleting them, and employees cannot access them.

## Known limits

- Google Sheets has no transactions. Attendance check-in/out is serialized in-process per employee; deploy a single instance for strict serialization.
- Browser notification permission and in-app reminders are supported; background Web Push delivery is not configured because it requires an external push service or scheduler.
- If the control spreadsheet becomes unreachable, authentication fails closed (users are treated as signed out).

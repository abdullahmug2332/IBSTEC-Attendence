# Deployment

The app targets the Vercel free tier with Google Sheets as the free database. No paid APIs or databases are required.

## Vercel

1. Push the repository to GitHub and import it in Vercel (or use **Publish** in v0).
2. Add environment variables in **Project → Settings → Environment Variables**:
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL`
   - `GOOGLE_PRIVATE_KEY`
   - `GOOGLE_CONTROL_SPREADSHEET_ID`
   - `BETTER_AUTH_SECRET` (32+ bytes)
   - `ATTENDANCE_SETUP_TOKEN`
3. Deploy. The build runs `next build`; TypeScript errors fail the build.
4. Open the deployed URL. On first run you are redirected to `/setup`. Paste the setup token and the operational spreadsheet URL, click **Test spreadsheet access** — it shows the exact service-account address to share both spreadsheets with and whether each one is Ready, Not shared, or View only — then complete setup. Credential locations are in [SETUP_GUIDE.md](./SETUP_GUIDE.md).
5. Sign in as the administrator and configure **Settings → Organization** (especially the timezone, which defaults to `Asia/Karachi`).
6. Optional: connect MySQL in **Settings → Storage** (see [SETUP_GUIDE.md](./SETUP_GUIDE.md#3-optional-mysql-database)).

## Response headers

`next.config.mjs` sets baseline security headers for all routes:

- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Strict-Transport-Security: max-age=63072000`
- `X-Frame-Options: SAMEORIGIN`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

## PWA

- `app/manifest.ts` serves `/manifest.webmanifest` with 192/512 icons, a maskable icon, and shortcuts.
- `public/sw.js` caches static assets only. API responses and authenticated documents are never cached, so shared devices do not leak another user's data.
- Offline state shows a banner; no offline attendance action is ever reported as saved. Data refreshes when connectivity returns.

## After deployment checklist

- [ ] In `/setup`, **Test spreadsheet access** shows both spreadsheets as Ready before you connect.
- [ ] Sign in as admin and open every admin tab.
- [ ] Create a department and an employee, then sign in as the employee in a private window.
- [ ] Confirm check-in/check-out windows and timezone in **Settings → Office timing**.
- [ ] Add a holiday in **Calendar** and confirm check-in is blocked on that date.
- [ ] Download a JSON backup from **Database**.
- [ ] Optionally enable IP restrictions after adding the office public IP.
- [ ] Install the PWA on Android/iOS/desktop and verify it opens standalone.

## Operational notes

- Single instance is recommended because attendance writes are serialized in-process per employee.
- Google Sheets API quotas apply; the app batches reads where practical and avoids caching attendance availability.
- Rotating `BETTER_AUTH_SECRET` signs out all sessions and makes a stored MySQL password unreadable until re-entered.

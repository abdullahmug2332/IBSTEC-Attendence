# Daymark Attendance

Attendance software with admin and employee accounts, check-in/out, leave, holidays, monthly reports and a choice of storage: **Google Sheets (default), MySQL or a JSON file**.

## Features

- **Attendance:** check-in, check-out, exact minutes late, overtime, early leave, half-day, missed check-out
- **Teams:** own hours, shifts, breaks, grace time, working days, leave allowance, holidays and announcements for each team; 24-hour cover with 12 or 8 hour shifts
- **Breaks:** any number per team or shift, set by the admin; they start and end by the clock and everyone at work gets an alert
- **People:** employees, CSV import, own days off for one person
- **Employee page:** `/employees/<id>` shows every total, chart and daily record of one person for any period up to a year; employees see their own under My record
- **Requests:** leave with yearly balance, attendance corrections, both with admin approval
- **Alerts:** live notifications (new data every 15 to 20 seconds), phone alerts, reminders
- **Phone app:** installs from the browser, opens full screen, keeps people signed in
- **Search:** people and pages, also with Ctrl+K
- **Rules:** office IP addresses and office location for check-in
- **Reports:** any period, attendance %, summary and daily CSV, print or PDF
- **Look:** light and dark theme, company color and logo
- **Data:** activity log, JSON backup and restore, database reset

## Set up teams

1. **Teams > Add team:** set the hours, working days, grace time and breaks.
2. For a team that works all day and night, click **Set up 24-hour cover**. It creates two 12-hour or three 8-hour shifts. Add breaks by editing each shift.
3. Click **Members**, tick the people and choose the shift of each one.
4. **Employees > Edit** lets you give one person different working days.

The rules used are: the shift, then the team, then the office hours in Settings. A change applies to new records; saved records keep their result. Times are shown with AM and PM. In the storage itself they are kept as 24-hour text (for example 21:05), so do not edit them by hand.

## Reset after testing

**Settings > Backup and reset > Reset database** deletes all records. The storage connection, your own admin account and the settings stay. Download a backup first if you may need the data. Backup files hold employee data and password hashes, so keep them private.

## Run it on your computer

You need Node.js 22 or newer.

```bash
npm install -g pnpm
pnpm install
pnpm dev
```

Restart `pnpm dev` after you pull new code. To open the app from a phone on the same network, use `pnpm build` and `pnpm start` instead of `pnpm dev` (a `SETUP_KEY` is needed for the first setup).

Open http://localhost:3000. The setup page asks for the storage and creates the first admin.

## Connect Google Sheets

1. Open https://console.cloud.google.com and create a project.
2. Search for **Google Sheets API** and click **Enable**.
3. Open **IAM & Admin > Service Accounts**, create a service account (no role is needed).
4. Open it, then **Keys > Add key > Create new key > JSON**. A file is downloaded. Keep it private: never commit or send it.
5. Create a new, empty Google spreadsheet. Click **Share** and add the service account email (`...iam.gserviceaccount.com`) as **Editor**.
6. On the setup page, or later in **Settings > Data storage**, paste the spreadsheet link and choose the JSON file.

The tabs are created automatically. Do not edit the `id`, `userId` or `passwordHash` columns. Share the sheet only with people you trust, because it holds employee data.

## Use MySQL

Create an empty database and a user with full rights on it, then enter the details on the same page. The tables (`att_...`) are created automatically.

## Put it on Vercel

1. In Vercel choose **Add New > Project** and import the GitHub repository.
2. Vercel deploys the production branch, normally `main`. Merge `full-app` into `main` first, or change it under **Settings > Git > Production Branch**.
3. Add these under **Settings > Environment Variables**, for Production:

| Name | Value |
|---|---|
| `AUTH_SECRET` | 32 or more random characters. Never change it later: everyone would be signed out and phone alerts would stop |
| `SETUP_KEY` | A private word that you type once on the setup page |
| `STORAGE_PROVIDER` | `sheets` |
| `GOOGLE_CONTROL_SPREADSHEET_ID` | The link of the spreadsheet |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | The complete content of the Google key file |

For MySQL set `STORAGE_PROVIDER` to `mysql` and add the `MYSQL_...` values from `.env.example`. The database must accept connections from the internet.

4. Deploy, open the site, enter the setup key and create the admin. If the spreadsheet already has your data from your computer, the sign-in page opens instead.

After you change a variable, deploy again. Vercel has no permanent disk: JSON storage does not work there, and storage is changed with these variables, not on the Settings page. To move data, switch the storage on your own computer first.

## Install it on a phone

The site must use HTTPS (Vercel always does).

- **Android (Chrome):** tap **More > Install app**.
- **iPhone (Safari):** tap **Share > Add to Home Screen**. Open the app from its icon and sign in there once.
- **Alerts:** tap the bell, then **Turn on alerts**. On an iPhone this works only in the installed app.

Leave decisions, corrections, announcements and check-ins reach the phone while the app is closed. Break alerts follow the clock, so they appear only while the app is open. People stay signed in until they sign out; deactivating an employee or setting a new password signs them out everywhere.

## On your own server

Set `SETUP_KEY` and `AUTH_SECRET`, then run `pnpm build` and `pnpm start`. Use HTTPS (browsers share a location only over HTTPS). For the office IP rule, put a reverse proxy in front that overwrites `X-Forwarded-For`; otherwise visitors can fake their address. Back up the `data` folder: it holds the encrypted connection settings, and the records when you use JSON.

## Code map

| File | Purpose |
|---|---|
| `lib/calc.ts` | Late, half-day, absent and night-shift rules |
| `lib/store.ts` | Google Sheets, MySQL and JSON storage |
| `lib/config.ts`, `lib/auth.ts` | Encrypted settings, passwords, sessions |
| `lib/push.ts`, `public/sw.js` | Phone alerts and the installed app |
| `app/api/[...path]/route.ts` | All server actions and permissions |
| `components/attendance/` | Screens (`employee.tsx` is the page of one person, `chart.tsx` the charts) |

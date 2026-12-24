# Daymark Attendance

Attendance software with admin and employee accounts, check-in/out, leave, holidays, monthly reports and a choice of storage: **Google Sheets (default), MySQL or a JSON file**.

## Features

- **Attendance:** check-in, check-out, breaks, overtime, early leave, late, half-day, night shifts, missed check-out
- **People:** employees, departments, shifts, CSV import
- **Requests:** leave with yearly balance, attendance corrections, both with admin approval
- **Alerts:** live notifications (new data every 15 seconds), browser pop-ups while the site is open, reminders
- **Rules:** office IP addresses and office location for check-in
- **Reports:** any period, attendance %, summary and daily CSV, print or PDF
- **Look:** light and dark theme, company color and logo
- **Data:** activity log, JSON backup and restore, database reset

## Reset after testing

**Settings > Backup and reset > Reset database** deletes all records. The storage connection, your own admin account and the settings stay. Download a backup first if you may need the data. Backup files hold employee data and password hashes, so keep them private.

## Run it on your computer

You need Node.js 22 or newer.

```bash
npm install -g pnpm
pnpm install
pnpm dev
```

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

1. Import the GitHub repository in Vercel.
2. Add these environment variables (see `.env.example`):
   - `AUTH_SECRET`: 32+ random characters
   - `SETUP_KEY`: a private word for the first setup
   - `STORAGE_PROVIDER`: `sheets`
   - `GOOGLE_CONTROL_SPREADSHEET_ID`: the part of the sheet link between `/d/` and `/edit`
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL`: `client_email` from the JSON file
   - `GOOGLE_PRIVATE_KEY`: `private_key` from the JSON file
3. Deploy, open the site, enter the setup key and create the admin.

Vercel has no permanent disk. JSON storage does not work there, and storage is changed with these variables, not on the Settings page. Copy your data first by switching storage on your own computer.

## On your own server

Set `SETUP_KEY` and `AUTH_SECRET`, then run `pnpm build` and `pnpm start`. Use HTTPS (browsers share a location only over HTTPS). For the office IP rule, put a reverse proxy in front that overwrites `X-Forwarded-For`; otherwise visitors can fake their address. Back up the `data` folder: it holds the encrypted connection settings, and the records when you use JSON.

## Code map

| File | Purpose |
|---|---|
| `lib/calc.ts` | Late, half-day, absent and night-shift rules |
| `lib/store.ts` | Google Sheets, MySQL and JSON storage |
| `lib/config.ts`, `lib/auth.ts` | Encrypted settings, passwords, sessions |
| `app/api/[...path]/route.ts` | All server actions and permissions |
| `components/attendance/` | Screens |

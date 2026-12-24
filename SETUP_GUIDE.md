# Setup & Usage Guide

Everything you need to run Daymark Attendance: where each credential comes from, where to paste it, and how to use the app afterwards.

There are two places credentials go:

| Where | What goes there |
| --- | --- |
| **Vercel → Project → Settings → Environment Variables** (in v0: top-right settings → **Vars**) | 5 server variables: `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_CONTROL_SPREADSHEET_ID`, `BETTER_AUTH_SECRET`, `ATTENDANCE_SETUP_TOKEN` |
| **Inside the app** (`/setup` page and **Settings → Storage**) | Operational spreadsheet URL, and optionally MySQL host / port / database / username / password / TLS |

Google Sheets is the free default database; MySQL is optional and configured from the admin panel, not from environment variables.

---

## 1. Google Sheets credentials — where to find each one

### 1.1 Create the service account (one time)

1. Open [console.cloud.google.com](https://console.cloud.google.com/) and create (or pick) a project.
2. **APIs & Services → Library** → search **Google Sheets API** → **Enable**.
3. **APIs & Services → Credentials → Create credentials → Service account**. Give it any name and finish.
4. Open the new service account → **Keys → Add key → Create new key → JSON**. A `.json` file downloads.

Open that JSON file in a text editor. It looks like this — the three values you need are inside it:

```json
{
  "type": "service_account",
  "client_email": "your-name@your-project.iam.gserviceaccount.com",
  "private_key": "-----BEGIN PRIVATE KEY-----\nMIIEv...\n-----END PRIVATE KEY-----\n"
}
```

| Variable | Where to find it | Looks like |
| --- | --- | --- |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | The `client_email` field in the JSON key file, or Google Cloud → **IAM & Admin → Service Accounts** → copy the account email | `daymark-sheets@your-project.iam.gserviceaccount.com` |
| `GOOGLE_PRIVATE_KEY` | The whole `private_key` value from the JSON key file, including `-----BEGIN PRIVATE KEY-----` and `-----END PRIVATE KEY-----` | one line; keep the `\n` escapes as they appear in the file |
| `GOOGLE_CONTROL_SPREADSHEET_ID` | The ID inside the control spreadsheet's URL | see below |

**Getting a spreadsheet ID from its URL** — open the spreadsheet and look at the address bar:

```
https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0
                                       └──────── this part is the spreadsheet ID ────────┘
```

### 1.2 Create the two spreadsheets

1. **Control spreadsheet** — a new, empty Google Sheet. Share → add the service-account email above with **Editor** access. Put its ID in `GOOGLE_CONTROL_SPREADSHEET_ID`. The app creates the `Control`, `Sessions`, and `LoginAttempts` tabs itself.
2. **Operational spreadsheet** — a second new Google Sheet, also shared with the service-account email as **Editor**. Leave it empty. You do not put this one in environment variables: you paste its full URL into the `/setup` page (or later into **Database**). The app creates `Employees`, `Departments`, `Shifts`, `Attendance`, `Leaves`, `Holidays`, `Settings`, and `AuditLogs`.

### 1.3 The other two server variables

| Variable | Where to get it |
| --- | --- |
| `BETTER_AUTH_SECRET` | Generate it yourself: run `openssl rand -base64 32` in any terminal (Git Bash, macOS Terminal, WSL, or [a random generator](https://generate-secret.vercel.app/32)). Must be 32+ bytes. |
| `ATTENDANCE_SETUP_TOKEN` | Generate your own one-time password with `openssl rand -hex 24` (or any long random text, 8+ characters). You type this into `/setup` and can delete the variable afterwards. |

### 1.4 Add them in Vercel

Vercel → your project → **Settings → Environment Variables** (or the top-right settings button in v0 → **Vars**) → add each variable for **Production** (and Preview if you want previews to work). Then redeploy if the project was already live.

> Common mistake: `GOOGLE_SERVICE_ACCOUNT_EMAIL` must be the **exact** address from the JSON file. A typo (even a few letters) means Google returns "not shared" even after you shared the sheet. The `/setup` page's **Test spreadsheet access** result shows the address the server is actually using — share the sheets with that address.

---

## 2. First run — the `/setup` page

Open your deployed URL. Until setup is complete, every page redirects to `/setup`.

1. **Operational Google Sheets URL** — paste the full URL of the operational spreadsheet.
2. **One-time setup token** — paste `ATTENDANCE_SETUP_TOKEN`.
3. Click **Test spreadsheet access**. The result shows:
   - the exact service-account address to share with, with a **Copy** button;
   - a status for the control spreadsheet and for the operational spreadsheet.

| Result | Meaning / fix |
| --- | --- |
| Ready — *title* (n tabs) | The service account can read **and** edit that spreadsheet. Good to go. |
| Not shared with the service account | Share the sheet (Share → add the shown address → **Editor**), then test again. If you already did, check `GOOGLE_SERVICE_ACCOUNT_EMAIL` for typos. |
| View only — Editor access is required | The sheet is shared as Viewer. Change the service account's access to **Editor**. |
| Spreadsheet not found — check the URL | Wrong spreadsheet URL or ID. |
| Enter a valid Google Sheets URL to test it | The operational URL box is empty or not a `docs.google.com/spreadsheets/d/...` link. |

4. Once both rows show Ready, fill **Administrator name**, **Work email**, and **Password** (12+ characters) and click **Connect and create admin**. The app creates the tabs, creates your administrator account, and permanently closes the setup page.
5. Sign in at `/login` with the administrator email and password.

---

## 3. Optional MySQL database

You do **not** need MySQL — Google Sheets works out of the box. Switch only if you want a real SQL database.

### 3.1 Where to get the connection details

MySQL details do not come from this app; they come from wherever you create the database:

- **cPanel / shared hosting** (Hostinger, Namecheap, Bluehost, etc.): **cPanel → MySQL Databases** → create a database and a user with **ALL PRIVILEGES** on it → note the database name (often prefixed, e.g. `user_daymark`) and the username. Then **Remote MySQL** → add `%` (or your host) so the app can connect from outside.
- **Managed MySQL** (Aiven, Clever Cloud, Railway, DigitalOcean Managed Databases, AWS RDS, Azure Database for MySQL): create a MySQL service/database, then copy the values from the service's **Connection information** / **Overview** page.

| App field | Where to get it | Notes |
| --- | --- | --- |
| **Host** | Hosting panel / provider "Connection info" — e.g. `srv1234.hstgr.io`, `mysql-abc.aivencloud.com`, `your-db.db.ondigitalocean.com` | Must be reachable from the internet; `localhost` only works if the app runs on the same server. |
| **Port** | Usually `3306`; providers sometimes give `3307` or a custom port for public connections | Use the number the provider shows. |
| **Database name** | The database you created in step above | The app creates its own tables inside it (prefix `daymark_`). An empty database is fine. |
| **Username** | The MySQL user you created / the provider's default user | Grant it full rights on that database. |
| **Password** | The password you set for that user, or the provider's connection password | Stored encrypted (AES via `BETTER_AUTH_SECRET`) in the control spreadsheet — never shown again after saving. |
| **Require TLS/SSL** | Enable for nearly all hosted providers (Aiven, DigitalOcean, RDS, Railway with public TLS, Hostinger remote) | Leave off for a local MySQL on your own LAN. |

If a provider asks for IP allowlisting, remember that Vercel functions do not have a fixed outbound IP, so enable public/any-IP access on the database (protected by the username/password and TLS).

### 3.2 Switch inside the app

1. Sign in as administrator → **Settings → Storage** (the **Operational data source** panel).
2. Select **MySQL** and fill Host, Port, Database name, Username, Password, TLS.
3. Click **Test connection**. Fix anything it reports (for example "MySQL refused the connection" = host/port wrong or remote access not enabled).
4. Click **Switch to MySQL**. The app creates the `daymark_` tables, copies all workspace records (employees, attendance, leaves, shifts, settings, …) to MySQL, and makes MySQL the live store.
5. To go back: **Settings → Storage → Google Sheets → Switch to Google Sheets**. Current MySQL records are copied into the connected spreadsheet first.

Notes: sign-in sessions, login limits, and the storage setting itself always stay in the control spreadsheet, so keep Google Sheets connected even when MySQL is active. Rotating `BETTER_AUTH_SECRET` makes the saved MySQL password unreadable — re-enter it in Storage.

---

## 4. Using the software

**Administrator panel** (sign in with the admin account → lands on `/`):

- **Overview** — today's headcount, who is in / late / absent, pending leave requests.
- **Employees** — add employees (the app generates an employee ID), set department, designation, individual shift, activate/deactivate, reset passwords, view profile and attendance history.
- **Departments** — create departments with an optional default team shift.
- **Teams & shifts** — define shift timings (same-day, half-day like 12am–12pm, overnight like 20:00–08:00), working days, check-in/check-out windows, late threshold, grace period, half-day rule.
- **Attendance** — day-by-day records; add a missing record or correct one with a reason (every change is audited); filter by date, employee, department, status.
- **Leave requests** — approve or reject with a reason.
- **Calendar** — working days and holidays (check-in is blocked on non-working days and holidays).
- **Reports** — daily, weekly, monthly, employee, department, late, absence, leave, working-hours; export CSV, Excel, or PDF.
- **Database** — see the connected spreadsheet and required tabs, test/switch the operational spreadsheet, download Google Sheets or JSON templates, and export/restore JSON backups.
- **Audit logs** — read-only history of sensitive changes.
- **Settings** — organization profile and logo, brand color and default theme, timezone (set this first), office timing, attendance windows, leave and notification options, session duration, login limits, IP allowlist, and **Storage** (MySQL).
- Header buttons: theme toggle, notifications, install-as-app (PWA), search sections, sign out.

**Employee portal** (`/employee`): employees sign in with the email and password you give them → one-tap **Check in** / **Check out** (server-timestamped, late/half-day/overtime calculated from their shift), their own attendance history, leave requests (submit and cancel pending), and export of their own records.

**Day-to-day order that works well:** set the timezone and office timing in Settings → add departments and shifts → add employees → share credentials with employees → they check in from the installed PWA → you approve leaves and export monthly reports.

**Recommended first checks after setup:** create a department and an employee, sign in as that employee in a private browser window, check in and out, approve a leave, add a holiday, and download a JSON backup from **Database**.

---

## 5. Troubleshooting quick table

| Symptom | Fix |
| --- | --- |
| `/setup` says configuration is missing | One of the 5 Vercel env vars is missing. Set it in Vercel → Settings → Environment Variables and redeploy. |
| Setup form says "Not shared…" on the control spreadsheet | Share the control spreadsheet with the address shown in the test result as **Editor**; double-check `GOOGLE_SERVICE_ACCOUNT_EMAIL`. |
| "View only — Editor access is required" | Change the service account's share permission from Viewer to Editor. |
| "Request origin could not be verified." | Open the app from its real deployed URL (or from `http://localhost:3000` in development) — your browser sent a different site address than the server expects. |
| "MySQL refused the connection" | Wrong host/port, or the database does not allow remote connections. Enable remote access and try again. The MySQL server did not respond in time" usually means a firewall is dropping the connection. |
| "MySQL rejected the username or password" | Re-enter the credentials; some shared hosts prefix the user name with your account name (e.g. `user_daymark`). |
| "The selected MySQL database does not exist" / "This MySQL user does not have permission to create or update tables" | Use the exact database name from the hosting panel (it is often prefixed) and make sure the user was granted **ALL PRIVILEGES** on that database. |
| "The MySQL server requires a different TLS setting" | Toggle **Require TLS/SSL** and test again (hosted databases usually need it on). |
| Forgot admin password | Another active administrator can reset it from **Employees → profile → Reset password**. |
| Locked out by IP allowlist | Administrators are never blocked by the allowlist, so an admin can sign in and edit it in **Settings**. |

Related docs: [GOOGLE_SHEETS_SETUP.md](./GOOGLE_SHEETS_SETUP.md) · [ENVIRONMENT_SETUP.md](./ENVIRONMENT_SETUP.md) · [DEPLOYMENT.md](./DEPLOYMENT.md) · [SECURITY.md](./SECURITY.md) · [PROJECT_PROGRESS.md](./PROJECT_PROGRESS.md)

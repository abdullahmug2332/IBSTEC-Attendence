# Google Sheets Setup

Google Sheets is the primary live database. All Google credentials stay on the server.

## 1. Create a Google Cloud project

1. Open [console.cloud.google.com](https://console.cloud.google.com/) and create a free project.
2. Go to **APIs & Services → Library**, search for **Google Sheets API**, and enable it.
3. Go to **APIs & Services → Credentials → Create credentials → Service account**.
4. Open the new service account, go to **Keys → Add key → Create new key → JSON**.
5. Copy the service account email (`...@....iam.gserviceaccount.com`) and the private key.

## 2. Create the fixed control spreadsheet

1. Create a new Google Spreadsheet. This is the **control spreadsheet**; its ID never changes.
2. Share it with the service account email with the **Editor** role.
3. Copy the spreadsheet ID from its URL (`https://docs.google.com/spreadsheets/d/<ID>/edit`) into `GOOGLE_CONTROL_SPREADSHEET_ID`.
4. The app automatically creates the required tabs and headers on first use:
   - `Control` — `key`, `value`, `updatedAt` (active spreadsheet ID, IP allowlist, security settings, storage config)
   - `Sessions` — hashed sessions
   - `LoginAttempts` — rate limiting

## 3. Create the operational spreadsheet

1. Create a second Google Spreadsheet for daily operations and share it with the service account email as **Editor**.
2. You can leave it empty. During `/setup` (or later from **Database**), the app creates and validates these tabs:
   - `Employees`
   - `Departments`
   - `Attendance`
   - `Leaves`
   - `Holidays`
   - `Settings`
   - `AuditLogs`

If a tab already exists with different column headers, the app refuses to modify it and reports a structure mismatch. Never rename or reorder existing columns after data has been written.

## 4. Environment variables

Set `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, and `GOOGLE_CONTROL_SPREADSHEET_ID`. When pasting the private key into an environment variable, keep the `\n` escapes on one line (the app converts them to real newlines).

## 5. Initial administrator setup

1. Set `ATTENDANCE_SETUP_TOKEN` to a long random value (32+ bytes recommended, minimum 8).
2. Open `/setup`. The form is only usable when all server credentials and the setup token are present.
3. Enter the setup token and the **operational spreadsheet URL**, then click **Test spreadsheet access**. The result shows the exact service-account address the server is using (with a Copy button) and a separate status for the control and operational spreadsheets: Ready, Not shared, View only (change access to Editor), Not found, or Invalid URL.
4. Enter the administrator name, email, and password (12+ characters). **Connect and create admin** validates spreadsheet access, initializes tabs, creates the administrator account, and marks bootstrap complete. The setup form is permanently disabled afterwards.

If the test reports **Not shared** for the control spreadsheet after you shared it, compare `GOOGLE_SERVICE_ACCOUNT_EMAIL` with the address shown in the test result — a typo there makes Google deny access even though the sheet is shared with the account you created.

Never commit credentials or paste them into the browser. Rotating `BETTER_AUTH_SECRET` invalidates sessions and makes the stored MySQL password unreadable (re-enter it in Settings).

## 6. Changing the operational spreadsheet

Administrators can switch spreadsheets from **Database**:

1. Download a JSON backup first.
2. Enter the new Google Sheets URL and run **Test connection**.
3. Optionally enable **Copy current workspace records into the target spreadsheet** (recommended for a new sheet).
4. Confirm the switch. The target must contain your active administrator account after the optional copy; otherwise the switch is refused so you cannot lock yourself out.
5. The previous spreadsheet is left untouched.

## Limits

- Google Sheets has no database transactions. Attendance check-in/out is serialized in-process per employee, which is sufficient for a single small-organization instance. Avoid running multiple independent server instances for concurrent attendance writes.
- Each request reads from Sheets, so latency is bounded by Google API latency. This is expected for the supported organization size.

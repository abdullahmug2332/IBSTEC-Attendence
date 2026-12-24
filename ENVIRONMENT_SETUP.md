# Environment Setup

## Required variables

| Variable | Purpose |
| --- | --- |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Service account email used to call the Google Sheets API |
| `GOOGLE_PRIVATE_KEY` | Service account private key (PEM). Keep `\n` escapes on a single line |
| `GOOGLE_CONTROL_SPREADSHEET_ID` | ID of the fixed control spreadsheet |
| `BETTER_AUTH_SECRET` | Random secret of at least 32 bytes. Signs session tokens, hashes login-rate-limit keys, and encrypts the MySQL password at rest |
| `ATTENDANCE_SETUP_TOKEN` | One-time token required to bootstrap the first administrator. Minimum 8 bytes; 32+ bytes recommended |

Generate a suitable secret and setup token:

```bash
openssl rand -base64 32
```

## Optional variables

| Variable | Purpose |
| --- | --- |
| `TRUST_PROXY=1` | Trust `x-forwarded-for` / `x-real-ip` headers for IP restrictions on self-hosted deployments behind a trusted reverse proxy. On Vercel this is detected automatically via `VERCEL=1`. |
| `GOOGLE_SHEETS_API_BASE` | Development only (`NODE_ENV !== 'production'`). Overrides the Sheets API base URL for local integration testing. |
| `GOOGLE_OAUTH_TOKEN_URL` | Development only. Overrides the OAuth token endpoint for local integration testing. |

## Behavior when variables are missing

- `/` and `/login` redirect to `/setup` until the Google credentials, a 32-byte `BETTER_AUTH_SECRET`, an active administrator, and an operational spreadsheet are configured.
- `/setup` disables its form unless Google credentials, `BETTER_AUTH_SECRET`, and `ATTENDANCE_SETUP_TOKEN` are present.
- On Vercel, variables set in the project **Vars** section are available immediately to the next request; no restart is needed in preview.

## Local development

```bash
cp .env.example .env.local   # then fill in the values
pnpm install
pnpm dev
```

The project also loads `.env.development.local` written by the v0 workspace.

## Storage backends

Google Sheets is the default operational backend. Administrators may switch the operational data source to MySQL from **Settings → Storage** (the **Storage** section inside **Settings**). MySQL credentials are saved encrypted in the control spreadsheet and are not environment variables; MongoDB, Redis, or other NoSQL alternatives are not used. Where to get host, port, database name, username, and password, and how to switch safely, is documented in [SETUP_GUIDE.md](./SETUP_GUIDE.md#3-optional-mysql-database).

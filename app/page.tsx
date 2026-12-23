import AttendanceShell from '@/components/attendance/attendance-shell'

function getSetupStatus() {
  return {
    sheetsReady: Boolean(
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
        process.env.GOOGLE_PRIVATE_KEY &&
        process.env.GOOGLE_CONTROL_SPREADSHEET_ID,
    ),
    sessionReady: Boolean(process.env.BETTER_AUTH_SECRET),
  }
}

export default function Page() {
  return <AttendanceShell setup={getSetupStatus()} />
}

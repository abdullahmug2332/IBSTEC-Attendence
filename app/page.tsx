import { redirect } from 'next/navigation'
import AttendanceShell from '@/components/attendance/attendance-shell'
import { isBootstrapComplete } from '@/lib/auth/bootstrap'
import { getServerSession } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

function getSetupStatus() {
  return {
    sheetsReady: Boolean(
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
        process.env.GOOGLE_PRIVATE_KEY &&
        process.env.GOOGLE_CONTROL_SPREADSHEET_ID,
    ),
    sessionReady: Boolean(process.env.BETTER_AUTH_SECRET && Buffer.byteLength(process.env.BETTER_AUTH_SECRET, 'utf8') >= 32),
  }
}

export default async function Page() {
  const setup = getSetupStatus()
  if (!setup.sheetsReady || !setup.sessionReady) redirect('/setup')
  const user = await getServerSession()
  if (!user) redirect(await isBootstrapComplete() ? '/login' : '/setup')
  if (user.role === 'employee') redirect('/employee')
  return <AttendanceShell setup={setup} user={user} />
}

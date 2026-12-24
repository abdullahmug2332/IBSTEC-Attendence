import { redirect } from 'next/navigation'
import AttendanceShell from '@/components/attendance/attendance-shell'
import { isBootstrapComplete } from '@/lib/auth/bootstrap'
import { readPublicBranding } from '@/lib/branding-server'
import { getServerSession } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

function setupReady() {
  return Boolean(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
      process.env.GOOGLE_PRIVATE_KEY &&
      process.env.GOOGLE_CONTROL_SPREADSHEET_ID &&
      process.env.BETTER_AUTH_SECRET &&
      Buffer.byteLength(process.env.BETTER_AUTH_SECRET, 'utf8') >= 32,
  )
}

export default async function Page() {
  if (!setupReady()) redirect('/setup')
  const user = await getServerSession()
  if (!user) redirect(await isBootstrapComplete() ? '/login' : '/setup')
  if (user.role === 'employee') redirect('/employee')
  const branding = await readPublicBranding()
  return <AttendanceShell user={user} branding={branding} />
}

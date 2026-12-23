import BootstrapForm from '@/components/auth/bootstrap-form'
import { getServerSession } from '@/lib/auth/session'
import { isBootstrapComplete } from '@/lib/auth/bootstrap'
import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Set up workspace — Daymark Attendance' }

export default async function SetupPage() {
  const session = await getServerSession()
  if (session) redirect(session.role === 'employee' ? '/employee' : '/')
  if (await isBootstrapComplete()) redirect('/login')
  const enabled = Boolean(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
      process.env.GOOGLE_PRIVATE_KEY &&
      process.env.GOOGLE_CONTROL_SPREADSHEET_ID &&
      process.env.BETTER_AUTH_SECRET &&
      Buffer.byteLength(process.env.BETTER_AUTH_SECRET, 'utf8') >= 32 &&
      process.env.ATTENDANCE_SETUP_TOKEN,
  )
  return <BootstrapForm enabled={enabled} />
}

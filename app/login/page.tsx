import { redirect } from 'next/navigation'
import LoginForm from '@/components/auth/login-form'
import { getServerSession } from '@/lib/auth/session'
import { readPublicBranding } from '@/lib/branding-server'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Sign in' }

export default async function LoginPage() {
  const user = await getServerSession()
  if (user) redirect(user.role === 'employee' ? '/employee' : '/')
  const enabled = Boolean(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
      process.env.GOOGLE_PRIVATE_KEY &&
      process.env.GOOGLE_CONTROL_SPREADSHEET_ID &&
      process.env.BETTER_AUTH_SECRET &&
      Buffer.byteLength(process.env.BETTER_AUTH_SECRET, 'utf8') >= 32,
  )
  const branding = await readPublicBranding()
  return <LoginForm enabled={enabled} branding={branding} />
}

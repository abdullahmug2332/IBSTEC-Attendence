import { NextRequest, NextResponse } from 'next/server'
import { hashPassword, verifyPassword } from '@/lib/auth/password'
import { checkLoginAllowed, recordFailedLogin } from '@/lib/auth/login-limits'
import { getServerSession, issueSession, revokeCurrentSession } from '@/lib/auth/session'
import { findEmployeeByEmail } from '@/lib/auth/users'
import { readSecuritySettings } from '@/lib/security-settings'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store, max-age=0' } })
}

export async function GET() {
  try {
    const user = await getServerSession()
    return json({ user })
  } catch {
    return json({ error: 'Session service is unavailable.' }, 503)
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > 8192) return json({ error: 'Request is too large.' }, 413)
  let body: unknown
  try { body = await request.json() } catch { return json({ error: 'Enter a valid email and password.' }, 400) }
  if (!body || typeof body !== 'object') return json({ error: 'Enter a valid email and password.' }, 400)
  const input = body as Record<string, unknown>
  if (Object.keys(input).some((key) => !['email', 'password'].includes(key))) return json({ error: 'The request contains unsupported fields.' }, 400)
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  const password = typeof input.password === 'string' ? input.password : ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 1 || Buffer.byteLength(password, 'utf8') > 1024) {
    return json({ error: 'Enter a valid email and password.' }, 400)
  }

  try {
    if (!await checkLoginAllowed(email)) {
      const { loginWindowMinutes } = await readSecuritySettings()
      return json({ error: `Too many failed sign-in attempts. Try again in ${loginWindowMinutes} minutes.` }, 429)
    }
    const employee = await findEmployeeByEmail(email)
    const passwordMatches = employee
      ? await verifyPassword(password, employee.passwordHash)
      : (await hashPassword(password.padEnd(12, 'x')), false)
    if (!employee || !passwordMatches || employee.status.toLowerCase() !== 'active' || !['admin', 'employee'].includes(employee.role)) {
      await recordFailedLogin(email)
      return json({ error: 'Email or password is incorrect.' }, 401)
    }
    const user = await issueSession(employee)
    return json({ user })
  } catch {
    return json({ error: 'Sign-in is temporarily unavailable. Check the workspace configuration.' }, 503)
  }
}

export async function DELETE(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  await revokeCurrentSession()
  return json({ user: null })
}

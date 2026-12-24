import 'server-only'

import { createHmac, randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { initializeControlTables, type SheetRecord } from '@/lib/sheets/repositories'
import { readValues, appendValues, updateValues } from '@/lib/sheets/google'
import { getOperationalStore } from '@/lib/storage/repositories'
import { readSecuritySettings } from '@/lib/security-settings'

export const SESSION_COOKIE = 'daymark_session'
export type UserRole = 'admin' | 'employee'
export type AuthenticatedUser = { id: string; employeeId: string; fullName: string; email: string; role: UserRole; departmentId: string }
type EmployeeRow = SheetRecord & { id: string; employeeId: string; fullName: string; email: string; role: string; status: string; departmentId: string }

function signingSecret() {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) throw new Error('BETTER_AUTH_SECRET must contain at least 32 bytes.')
  return secret
}

function digest(token: string) {
  return createHmac('sha256', signingSecret()).update(token).digest('hex')
}

function activeEmployeeRole(value: string): value is UserRole {
  return value === 'admin' || value === 'employee'
}

function isActive(status: string) {
  return status.toLowerCase() === 'active'
}

export async function issueSession(employee: EmployeeRow) {
  const id = await getControlSpreadsheetId()
  await initializeControlTables()
  const token = randomBytes(32).toString('base64url')
  const now = new Date()
  const { sessionHours } = await readSecuritySettings()
  const expires = new Date(now.getTime() + sessionHours * 60 * 60 * 1000)
  await appendValues(id, 'Sessions!A:F', [[digest(token), employee.id, employee.role, expires.toISOString(), now.toISOString(), '']])
  const jar = await cookies()
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires,
  })
  return publicUser(employee)
}

function publicUser(employee: EmployeeRow): AuthenticatedUser {
  if (!activeEmployeeRole(employee.role)) throw new Error('The account has an unsupported role.')
  return { id: employee.id, employeeId: employee.employeeId, fullName: employee.fullName, email: employee.email, role: employee.role, departmentId: employee.departmentId }
}

async function getControlSpreadsheetId() {
  const id = process.env.GOOGLE_CONTROL_SPREADSHEET_ID?.trim()
  if (!id) throw new Error('The fixed control spreadsheet is not configured.')
  return id
}

export async function getServerSession(): Promise<AuthenticatedUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  if (!token || token.length < 40 || !process.env.BETTER_AUTH_SECRET) return null
  try {
    const controlId = await getControlSpreadsheetId()
    const rows = await readValues(controlId, 'Sessions!A:F')
    const sessionHash = digest(token)
    const session = rows.slice(1).find((row) => row[0] === sessionHash && !row[5])
    if (!session || !session[3] || new Date(String(session[3])).getTime() <= Date.now()) return null
    const store = await getOperationalStore()
    const employees = await store.list<EmployeeRow>('Employees')
    const employee = employees.find((row) => row.id === String(session[1]))
    if (!employee || !isActive(employee.status) || !activeEmployeeRole(employee.role) || employee.role !== session[2]) return null
    return publicUser(employee)
  } catch {
    return null
  }
}

export async function revokeCurrentSession() {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (token && process.env.BETTER_AUTH_SECRET) {
    try {
      const id = await getControlSpreadsheetId()
      const rows = await readValues(id, 'Sessions!A:F')
      const hash = digest(token)
      const index = rows.findIndex((row, rowIndex) => rowIndex > 0 && row[0] === hash && !row[5])
      if (index > 0) {
        const row = rows[index].map((value) => value ?? '')
        row[5] = new Date().toISOString()
        await updateValues(id, `Sessions!A${index + 1}:F${index + 1}`, [row])
      }
    } catch {
      // Expiring the browser cookie still prevents this device from reusing the session.
    }
  }
  jar.set(SESSION_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', expires: new Date(0) })
}

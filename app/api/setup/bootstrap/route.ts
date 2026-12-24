import { randomUUID, timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { hashPassword } from '@/lib/auth/password'
import { getSpreadsheetInfo, SheetsRequestError, spreadsheetIdFromUrl } from '@/lib/sheets/google'
import { appendRecord, getActiveSpreadsheetId, getControlValue, initializeControlTables, initializeOperationalTables, listRecords, setControlValue, type SheetRecord } from '@/lib/sheets/repositories'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function response(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store, max-age=0' } })
}

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

function validSetupToken(request: NextRequest) {
  const expected = process.env.ATTENDANCE_SETUP_TOKEN?.trim()
  const provided = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!expected || Buffer.byteLength(expected) < 8 || !provided || Buffer.byteLength(expected) !== Buffer.byteLength(provided)) return false
  return timingSafeEqual(Buffer.from(expected), Buffer.from(provided))
}

function sharingError(error: unknown, spreadsheet: 'control' | 'operational') {
  if (!(error instanceof SheetsRequestError) || (error.status !== 403 && error.status !== 404)) return null
  const account = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim()
  const address = account ? ` ${account}` : ''
  return response({ error: `The ${spreadsheet} spreadsheet is not shared with the service account${address}. Share it with that address as an Editor, then try again.` }, 503)
}

type EmployeeRow = SheetRecord & { id: string; role: string; status: string; email: string }

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return response({ error: 'Request origin could not be verified.' }, 403)
  if (!validSetupToken(request)) return response({ error: 'Setup authorization failed.' }, 403)
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > 16_384) return response({ error: 'Request is too large.' }, 413)

  let body: unknown
  try { body = await request.json() } catch { return response({ error: 'Enter valid setup details.' }, 400) }
  if (!body || typeof body !== 'object') return response({ error: 'Enter valid setup details.' }, 400)
  const input = body as Record<string, unknown>
  if (Object.keys(input).some((key) => !['fullName', 'email', 'password', 'spreadsheetUrl'].includes(key))) return response({ error: 'The request contains unsupported fields.' }, 400)
  const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : ''
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  const password = typeof input.password === 'string' ? input.password : ''
  const sheetUrl = typeof input.spreadsheetUrl === 'string' ? input.spreadsheetUrl.trim() : ''
  if (!fullName || fullName.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 12 || Buffer.byteLength(password, 'utf8') > 1024 || !sheetUrl) {
    return response({ error: 'Check the name, email, password, and spreadsheet URL.' }, 400)
  }
  if (process.env.BETTER_AUTH_SECRET?.length && Buffer.byteLength(process.env.BETTER_AUTH_SECRET, 'utf8') < 32) return response({ error: 'Session secret must be at least 32 bytes.' }, 503)
  if (!process.env.BETTER_AUTH_SECRET || !process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !process.env.GOOGLE_PRIVATE_KEY || !process.env.GOOGLE_CONTROL_SPREADSHEET_ID) {
    return response({ error: 'Server credentials are incomplete.' }, 503)
  }

  try {
    try {
      await initializeControlTables()
    } catch (error) {
      const sharing = sharingError(error, 'control')
      if (sharing) return sharing
      throw error
    }
    if (await getControlValue('bootstrapComplete') === 'true') return response({ error: 'Initial setup has already been completed.' }, 409)
    let configuredSheet = ''
    try { configuredSheet = await getActiveSpreadsheetId() } catch { /* First-run setup has no active operational sheet yet. */ }
    const spreadsheetId = spreadsheetIdFromUrl(sheetUrl)
    if (configuredSheet && configuredSheet !== spreadsheetId) return response({ error: 'An operational spreadsheet is already configured. Use administrator settings to change it.' }, 409)
    try {
      await getSpreadsheetInfo(spreadsheetId)
    } catch (error) {
      const sharing = sharingError(error, 'operational')
      if (sharing) return sharing
      throw error
    }
    await initializeOperationalTables(spreadsheetId)
    const employees = await listRecords<EmployeeRow>(spreadsheetId, 'Employees')
    if (employees.some((employee) => employee.role === 'admin' && employee.status.toLowerCase() === 'active')) {
      await setControlValue('activeOperationalSpreadsheetId', spreadsheetId)
      await setControlValue('bootstrapComplete', 'true')
      return response({ error: 'An active administrator already exists in this spreadsheet.' }, 409)
    }
    if (employees.some((employee) => employee.email.trim().toLowerCase() === email)) return response({ error: 'That email is already present in the Employees tab.' }, 409)

    const now = new Date().toISOString()
    const id = randomUUID()
    const admin = {
      id,
      employeeId: `EMP-${randomUUID().slice(0, 8).toUpperCase()}`,
      fullName,
      email,
      passwordHash: await hashPassword(password),
      phone: '',
      departmentId: '',
      designation: 'Administrator',
      joiningDate: now.slice(0, 10),
      role: 'admin',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    }
    await setControlValue('activeOperationalSpreadsheetId', spreadsheetId)
    await appendRecord(spreadsheetId, 'Employees', admin)
    let auditRecorded = true
    try {
      await appendRecord(spreadsheetId, 'AuditLogs', {
        id: randomUUID(), userId: id, userRole: 'admin', action: 'admin.bootstrap', recordId: id, timestamp: now, summary: 'Initial administrator provisioned.',
      })
    } catch { auditRecorded = false }
    let completionMarkerRecorded = true
    try { await setControlValue('bootstrapComplete', 'true') } catch { completionMarkerRecorded = false }
    return response({ configured: true, auditRecorded, completionMarkerRecorded }, 201)
  } catch {
    return response({ error: 'Setup could not be completed. Confirm spreadsheet sharing and tab headers, then try again.' }, 503)
  }
}

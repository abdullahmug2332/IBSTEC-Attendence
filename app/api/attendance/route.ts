import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { AuthorizationError, requireRole } from '@/lib/auth/authorization'
import { appendRecord, getActiveSpreadsheetId, listRecords, updateRecordById, type SheetRecord } from '@/lib/sheets/repositories'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Attendance = SheetRecord & { id: string; employeeId: string; date: string; checkInAt: string; checkOutAt: string; status: string; totalWorkingMinutes: string; lateMinutes: string }
type Employee = SheetRecord & { employeeId: string; status: string }
type Setting = SheetRecord & { key: string; value: string }
type Holiday = SheetRecord & { date: string }

const employeeQueues = new Map<string, Promise<void>>()

async function withEmployeeLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = employeeQueues.get(key) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => { release = resolve })
  employeeQueues.set(key, current)
  await previous
  try {
    return await operation()
  } finally {
    release()
    if (employeeQueues.get(key) === current) employeeQueues.delete(key)
  }
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store, max-age=0' } })
}

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

function dateAndTimeInZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date)
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? ''
  return { date: `${part('year')}-${part('month')}-${part('day')}`, minutes: Number(part('hour')) * 60 + Number(part('minute')) }
}

function setting(settings: Setting[], key: string, fallback: string) {
  return settings.find((item) => item.key === key)?.value || fallback
}

function clockMinutes(value: string, fallback: string) {
  const match = (value || fallback).match(/^(\d{2}):(\d{2})$/)
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null
  return Number(match[1]) * 60 + Number(match[2])
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  if (Number(request.headers.get('content-length') ?? 0) > 2_048) return json({ error: 'Request is too large.' }, 413)
  try {
    const user = await requireRole('employee')
    let body: unknown
    try { body = await request.json() } catch { return json({ error: 'Choose check-in or check-out.' }, 400) }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Choose check-in or check-out.' }, 400)
    const input = body as Record<string, unknown>
    if (Object.keys(input).length !== 1 || !['check-in', 'check-out'].includes(String(input.action))) return json({ error: 'Choose check-in or check-out.' }, 400)
    const action = input.action as 'check-in' | 'check-out'
    const spreadsheetId = await getActiveSpreadsheetId()

    const result = await withEmployeeLock(`${spreadsheetId}:${user.employeeId}`, async () => {
      const [employees, attendance, settings, holidays] = await Promise.all([
        listRecords<Employee>(spreadsheetId, 'Employees'),
        listRecords<Attendance>(spreadsheetId, 'Attendance'),
        listRecords<Setting>(spreadsheetId, 'Settings'),
        listRecords<Holiday>(spreadsheetId, 'Holidays'),
      ])
      const employee = employees.find((record) => record.employeeId === user.employeeId)
      if (!employee || employee.status.toLowerCase() !== 'active') return { error: 'This employee account is not active.', status: 403 }

      const timeZone = setting(settings, 'timezone', 'Asia/Karachi')
      let now: { date: string; minutes: number }
      try { now = dateAndTimeInZone(new Date(), timeZone) } catch { return { error: 'The organization timezone is invalid.', status: 503 } }
      const day = new Date(`${now.date}T12:00:00Z`).getUTCDay()
      const workingDays = setting(settings, 'workingDays', '1,2,3,4,5').split(',').map((value) => Number(value.trim()))
      if (!workingDays.includes(day)) return { error: 'Attendance is unavailable on non-working days.', status: 409 }
      if (holidays.some((holiday) => holiday.date === now.date)) return { error: 'Attendance is unavailable on an organization holiday.', status: 409 }

      const todayRows = attendance.filter((record) => record.employeeId === user.employeeId && record.date === now.date)
      if (todayRows.length > 1) return { error: 'Multiple attendance records need administrator review before you can continue.', status: 409 }
      const today = todayRows[0]
      if (action === 'check-in') {
        if (today?.checkInAt) return { error: 'You have already checked in today.', status: 409 }
        const opens = clockMinutes(setting(settings, 'checkInStart', '08:30'), '08:30')
        const closes = clockMinutes(setting(settings, 'checkInEnd', '10:00'), '10:00')
        if (opens === null || closes === null || now.minutes < opens || now.minutes > closes) return { error: 'Check-in is outside the configured attendance window.', status: 409 }
        const at = new Date().toISOString()
        const lateThreshold = clockMinutes(setting(settings, 'lateAfter', '09:15'), '09:15') ?? 555
        const grace = Math.max(0, Math.min(180, Number(setting(settings, 'graceMinutes', '0')) || 0))
        const lateMinutes = Math.max(0, now.minutes - lateThreshold - grace)
        const record: Attendance = {
          id: randomUUID(), employeeId: user.employeeId, date: now.date, checkInAt: at, checkOutAt: '',
          status: lateMinutes > 0 ? 'Late' : 'Present', totalWorkingMinutes: '', lateMinutes: String(lateMinutes), createdAt: at, updatedAt: at,
        }
        await appendRecord(spreadsheetId, 'Attendance', record)
        return { attendance: record, action }
      }

      if (!today?.checkInAt) return { error: 'Check in before checking out.', status: 409 }
      if (today.checkOutAt) return { error: 'You have already checked out today.', status: 409 }
      const opens = clockMinutes(setting(settings, 'checkOutStart', '17:00'), '17:00')
      const closes = clockMinutes(setting(settings, 'checkOutEnd', '20:00'), '20:00')
      if (opens === null || closes === null || now.minutes < opens || now.minutes > closes) return { error: 'Check-out is outside the configured attendance window.', status: 409 }
      const atDate = new Date()
      const checkInDate = new Date(today.checkInAt)
      if (Number.isNaN(checkInDate.getTime()) || atDate <= checkInDate) return { error: 'Check-out time must be later than check-in.', status: 409 }
      const totalWorkingMinutes = Math.floor((atDate.getTime() - checkInDate.getTime()) / 60_000)
      const updated = { ...today, checkOutAt: atDate.toISOString(), totalWorkingMinutes: String(totalWorkingMinutes), updatedAt: atDate.toISOString() }
      const saved = await updateRecordById(spreadsheetId, 'Attendance', today.id, { checkOutAt: updated.checkOutAt, totalWorkingMinutes, updatedAt: updated.updatedAt })
      if (!saved) return { error: 'The attendance record changed. Refresh and try again.', status: 409 }
      return { attendance: updated, action }
    })

    if ('error' in result) return json({ error: result.error }, result.status)
    return json(result, 200)
  } catch (error) {
    if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
    return json({ error: 'Attendance could not be recorded. Refresh and try again.' }, 503)
  }
}

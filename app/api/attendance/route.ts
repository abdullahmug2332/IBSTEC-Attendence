import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { AuthorizationError, requireRole } from '@/lib/auth/authorization'
import { checkEmployeeNetwork } from '@/lib/ip'
import { readOperationalSettings } from '@/lib/settings'
import { clockToMinutes, dateTimeInZone, dayOfWeek } from '@/lib/attendance'
import type { SheetRecord } from '@/lib/sheets/repositories'
import { getOperationalStore } from '@/lib/storage/repositories'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Attendance = SheetRecord & { id: string; employeeId: string; date: string; checkInAt: string; checkOutAt: string; status: string; totalWorkingMinutes: string; lateMinutes: string }
type Employee = SheetRecord & { employeeId: string; status: string }
type Leave = SheetRecord & { employeeId: string; status: string; startDate: string; endDate: string }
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

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  if (Number(request.headers.get('content-length') ?? 0) > 2_048) return json({ error: 'Request is too large.' }, 413)
  try {
    const user = await requireRole('employee')
    const network = await checkEmployeeNetwork(request.headers)
    if (!network.allowed) return json({ error: network.message, code: 'NETWORK_RESTRICTED' }, 403)
    let body: unknown
    try { body = await request.json() } catch { return json({ error: 'Choose check-in or check-out.' }, 400) }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Choose check-in or check-out.' }, 400)
    const input = body as Record<string, unknown>
    if (Object.keys(input).length !== 1 || !['check-in', 'check-out'].includes(String(input.action))) return json({ error: 'Choose check-in or check-out.' }, 400)
    const action = input.action as 'check-in' | 'check-out'
    const store = await getOperationalStore()

    const result = await withEmployeeLock(`${store.sourceKey}:${user.employeeId}`, async () => {
      const [employees, attendance, leaves] = await Promise.all([
        store.list<Employee>('Employees'),
        store.list<Attendance>('Attendance'),
        store.list<Leave>('Leaves'),
      ])
      const employee = employees.find((record) => record.employeeId === user.employeeId)
      if (!employee || employee.status.toLowerCase() !== 'active') return { error: 'This employee account is not active.', status: 403 }

      const settings = await readOperationalSettings(store)
      const holidays = await store.list<Holiday>('Holidays')
      let now: { date: string; minutes: number }
      try { now = dateTimeInZone(new Date(), settings.timezone) } catch { return { error: 'The organization timezone is invalid.', status: 503 } }
      if (!settings.workingDays.includes(dayOfWeek(now.date))) return { error: 'Attendance is unavailable on non-working days.', status: 409 }
      if (holidays.some((holiday) => holiday.date === now.date)) return { error: 'Attendance is unavailable on an organization holiday.', status: 409 }

      const todayRows = attendance.filter((record) => record.employeeId === user.employeeId && record.date === now.date)
      if (todayRows.length > 1) return { error: 'Multiple attendance records need administrator review before you can continue.', status: 409 }
      const today = todayRows[0]

      if (action === 'check-in') {
        if (today?.checkInAt) return { error: 'You have already checked in today.', status: 409 }
        const onLeave = leaves.some((leave) => leave.employeeId === user.employeeId && leave.status.toLowerCase() === 'approved' && leave.startDate <= now.date && now.date <= leave.endDate)
        if (onLeave) return { error: 'You are on approved leave today, so check-in is not required.', status: 409 }
        const opens = clockToMinutes(settings.checkInStart)
        const closes = clockToMinutes(settings.checkInEnd)
        if (opens === null || closes === null || now.minutes < opens || now.minutes > closes) return { error: 'Check-in is outside the configured attendance window.', status: 409 }
        const lateThreshold = clockToMinutes(settings.lateAfter) ?? 555
        const isLate = now.minutes > lateThreshold + settings.graceMinutes
        const lateMinutes = isLate ? now.minutes - lateThreshold : 0
        const at = new Date().toISOString()
        const record: Attendance = {
          id: randomUUID(), employeeId: user.employeeId, date: now.date, checkInAt: at, checkOutAt: '',
          status: isLate ? 'Late' : 'Present', totalWorkingMinutes: '', lateMinutes: String(lateMinutes), createdAt: at, updatedAt: at,
        }
        await store.append('Attendance', record)
        return { attendance: record, action }
      }

      if (!today?.checkInAt) return { error: 'Check in before checking out.', status: 409 }
      if (today.checkOutAt) return { error: 'You have already checked out today.', status: 409 }
      const opens = clockToMinutes(settings.checkOutStart)
      const closes = clockToMinutes(settings.checkOutEnd)
      if (opens === null || closes === null || now.minutes < opens || now.minutes > closes) return { error: 'Check-out is outside the configured attendance window.', status: 409 }
      const atDate = new Date()
      const checkInDate = new Date(today.checkInAt)
      if (Number.isNaN(checkInDate.getTime()) || atDate <= checkInDate) return { error: 'Check-out time must be later than check-in.', status: 409 }
      const totalWorkingMinutes = Math.floor((atDate.getTime() - checkInDate.getTime()) / 60_000)
      const halfDay = settings.halfDayThresholdMinutes > 0 && totalWorkingMinutes < settings.halfDayThresholdMinutes
      const status = halfDay ? 'Half Day' : Number(today.lateMinutes) > 0 ? 'Late' : 'Present'
      const updated = { ...today, checkOutAt: atDate.toISOString(), totalWorkingMinutes: String(totalWorkingMinutes), status, updatedAt: atDate.toISOString() }
      const saved = await store.update('Attendance', today.id, { checkOutAt: updated.checkOutAt, totalWorkingMinutes, status, updatedAt: updated.updatedAt })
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

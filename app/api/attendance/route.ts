import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { AuthorizationError, requireRole } from '@/lib/auth/authorization'
import { checkEmployeeNetwork } from '@/lib/ip'
import { readOperationalSettings } from '@/lib/settings'
import { dayOfWeek, localTimeInZone } from '@/lib/attendance'
import {
  checkInTargetOccurrence, effectiveTemplate, occurrenceFor, templateFromShift, type ShiftRow, type ShiftTemplate,
} from '@/lib/shifts'
import { getOperationalStore } from '@/lib/storage/repositories'
import type { AttendanceRow, DepartmentRow, EmployeeRow, HolidayRow, LeaveRow } from '@/lib/workforce'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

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
      const [employees, attendance, leaves, holidays, shifts, departments] = await Promise.all([
        store.list<EmployeeRow>('Employees'),
        store.list<AttendanceRow>('Attendance'),
        store.list<LeaveRow>('Leaves'),
        store.list<HolidayRow>('Holidays'),
        store.list<ShiftRow>('Shifts'),
        store.list<DepartmentRow>('Departments'),
      ])
      const employee = employees.find((record) => record.employeeId === user.employeeId)
      if (!employee || employee.status.toLowerCase() !== 'active') return { error: 'This employee account is not active.', status: 403 }

      const settings = await readOperationalSettings(store)
      const timeZone = settings.timezone
      const now = new Date()
      const department = departments.find((item) => item.id === employee.departmentId)
      const template = effectiveTemplate(employee, department, shifts, settings)
      const myRecords = attendance.filter((record) => record.employeeId === user.employeeId)
      const openRecords = myRecords.filter((record) => record.checkInAt && !record.checkOutAt).sort((a, b) => b.date.localeCompare(a.date))
      const timeAt = (date: Date) => localTimeInZone(date.toISOString(), timeZone)

      if (action === 'check-in') {
        if (openRecords.length) {
          return { error: `You have an open attendance record for ${openRecords[0].date}. Check out before checking in again.`, status: 409 }
        }
        const { attendanceDate, occurrence } = checkInTargetOccurrence(template, now, timeZone)
        if (!template.workingDays.includes(dayOfWeek(attendanceDate))) {
          return { error: `${template.shiftName} is not scheduled on this working day.`, status: 409 }
        }
        if (holidays.some((holiday) => holiday.date === attendanceDate)) return { error: 'Attendance is unavailable on an organization holiday.', status: 409 }
        const existing = myRecords.find((record) => record.date === attendanceDate)
        if (existing?.checkInAt) return { error: `You have already checked in for attendance day ${attendanceDate}.`, status: 409 }
        if (existing) return { error: `An attendance record already exists for ${attendanceDate}. Ask an administrator to review it.`, status: 409 }
        const onLeave = leaves.some((leave) => leave.employeeId === user.employeeId && leave.status.toLowerCase() === 'approved' && leave.startDate <= attendanceDate && attendanceDate <= leave.endDate)
        if (onLeave) return { error: 'You are on approved leave for this attendance day, so check-in is not required.', status: 409 }
        if (now < occurrence.checkInOpensAt) return { error: `Check-in for ${template.shiftName} opens at ${timeAt(occurrence.checkInOpensAt)}.`, status: 409 }
        if (now > occurrence.checkInClosesAt) return { error: `Check-in for ${template.shiftName} closed at ${timeAt(occurrence.checkInClosesAt)}.`, status: 409 }
        const lateDeltaMinutes = Math.floor((now.getTime() - occurrence.lateAfterAt.getTime()) / 60_000)
        const isLate = now.getTime() > occurrence.lateAfterAt.getTime() + template.graceMinutes * 60_000
        const lateMinutes = isLate ? Math.max(1, lateDeltaMinutes) : 0
        const at = now.toISOString()
        const record: AttendanceRow = {
          id: randomUUID(), employeeId: user.employeeId, date: attendanceDate, checkInAt: at, checkOutAt: '',
          status: isLate ? 'Late' : 'Present', totalWorkingMinutes: '', lateMinutes: String(lateMinutes),
          createdAt: at, updatedAt: at, shiftId: template.shiftId, overtimeMinutes: '',
        }
        await store.append('Attendance', record)
        return { attendance: record, action, attendanceDate, shiftName: template.shiftName }
      }

      if (!openRecords.length) return { error: 'Check in before checking out.', status: 409 }
      const candidates = openRecords.map((record) => {
        const recordShift = record.shiftId ? shifts.find((shift) => shift.id === record.shiftId) : undefined
        const recordTemplate: ShiftTemplate = recordShift ? templateFromShift(recordShift, 'employee') : template
        return { record, recordTemplate, occurrence: occurrenceFor(recordTemplate, record.date, timeZone) }
      })
      const target = candidates.find((candidate) => now >= candidate.occurrence.checkOutOpensAt && now <= candidate.occurrence.checkOutClosesAt) ?? candidates[0]
      const { record, recordTemplate, occurrence } = target
      if (now < occurrence.checkOutOpensAt) return { error: `Check-out opens at ${timeAt(occurrence.checkOutOpensAt)}.`, status: 409 }
      if (now > occurrence.checkOutClosesAt) return { error: `Check-out closed at ${timeAt(occurrence.checkOutClosesAt)}. Ask an administrator to correct your record.`, status: 409 }
      const checkInDate = new Date(record.checkInAt)
      if (Number.isNaN(checkInDate.getTime()) || now <= checkInDate) return { error: 'Check-out time must be later than check-in.', status: 409 }
      const totalWorkingMinutes = Math.floor((now.getTime() - checkInDate.getTime()) / 60_000)
      const overtimeMinutes = Math.max(0, Math.floor((now.getTime() - occurrence.shiftEndsAt.getTime()) / 60_000))
      const halfDay = recordTemplate.halfDayThresholdMinutes > 0 && totalWorkingMinutes < recordTemplate.halfDayThresholdMinutes
      const status = halfDay ? 'Half Day' : Number(record.lateMinutes) > 0 ? 'Late' : 'Present'
      const checkedOutAt = now.toISOString()
      const updated = { ...record, checkOutAt: checkedOutAt, totalWorkingMinutes: String(totalWorkingMinutes), status, overtimeMinutes: String(overtimeMinutes), updatedAt: checkedOutAt }
      const saved = await store.update('Attendance', record.id, { checkOutAt: checkedOutAt, totalWorkingMinutes, status, overtimeMinutes, updatedAt: checkedOutAt })
      if (!saved) return { error: 'The attendance record changed. Refresh and try again.', status: 409 }
      return { attendance: updated, action, attendanceDate: record.date, shiftName: recordTemplate.shiftName }
    })

    if ('error' in result) return json({ error: result.error }, result.status)
    return json(result, 200)
  } catch (error) {
    if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
    return json({ error: 'Attendance could not be recorded. Refresh and try again.' }, 503)
  }
}

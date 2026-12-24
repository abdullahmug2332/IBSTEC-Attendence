import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, hasUnsupportedKeys, json, readJsonBody, sameOrigin, stringField } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { clockToMinutes, localTimeMinutesInZone, minutesToClock } from '@/lib/attendance'
import { readOperationalSettings } from '@/lib/settings'
import { effectiveTemplate, occurrenceFor, resolveZonedAbsMinutes, templateFromShift, wallMinutesToAbs, type ShiftRow } from '@/lib/shifts'
import { getOperationalStore } from '@/lib/storage/repositories'
import type { AttendanceRow, DepartmentRow, EmployeeRow } from '@/lib/workforce'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORRECTABLE_STATUSES = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave'] as const

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { id } = await params
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Attendance record not found.' }, 404)
    const { body, response } = await readJsonBody(request, 'Request is too large.', 'Enter valid correction details.')
    if (response) return response
    const input = body!
    if (hasUnsupportedKeys(input, ['status', 'checkInTime', 'checkOutTime', 'reason']) || Object.keys(input).length === 0) return json({ error: 'The update includes unsupported fields.' }, 400)
    const reason = stringField(input, 'reason', 500)
    if (reason.length < 3 || reason.length > 500) return json({ error: 'Enter a reason between 3 and 500 characters.' }, 400)

    const store = await getOperationalStore()
    const [attendance, employees, departments, shifts, settings] = await Promise.all([
      store.list<AttendanceRow>('Attendance'),
      store.list<EmployeeRow>('Employees'),
      store.list<DepartmentRow>('Departments'),
      store.list<ShiftRow>('Shifts'),
      readOperationalSettings(store),
    ])
    const current = attendance.find((record) => record.id === id)
    if (!current) return json({ error: 'Attendance record not found.' }, 404)
    const date = current.date
    const employee = employees.find((record) => record.employeeId === current.employeeId)
    const department = departments.find((item) => item.id === employee?.departmentId)
    const recordShift = current.shiftId ? shifts.find((shift) => shift.id === current.shiftId) : undefined
    const template = recordShift ? templateFromShift(recordShift, 'employee') : effectiveTemplate(employee, department, shifts, settings)
    const occurrence = occurrenceFor(template, date, settings.timezone)

    const status = 'status' in input ? String(input.status) : (current.status || 'Present')
    if (!(CORRECTABLE_STATUSES as readonly string[]).includes(status)) return json({ error: 'Choose a supported attendance status.' }, 400)

    const originalCheckIn = localTimeMinutesInZone(current.checkInAt, settings.timezone)
    const originalCheckOut = localTimeMinutesInZone(current.checkOutAt, settings.timezone)
    const checkInTime = 'checkInTime' in input ? stringField(input, 'checkInTime', 5) : (originalCheckIn === null ? '' : minutesToClock(originalCheckIn))
    const checkOutTime = 'checkOutTime' in input ? stringField(input, 'checkOutTime', 5) : (originalCheckOut === null ? '' : minutesToClock(originalCheckOut))

    let checkInAt = ''
    let checkOutAt = ''
    let totalWorkingMinutes = ''
    let lateMinutes = '0'
    let overtimeMinutes = '0'
    if (status !== 'Absent' && status !== 'On Leave') {
      if (!checkInTime) return json({ error: 'Enter a check-in time for this status.' }, 400)
      const checkInMinutes = clockToMinutes(checkInTime)
      if (checkInMinutes === null) return json({ error: 'Enter check-in in HH:MM format.' }, 400)
      const checkInAbs = wallMinutesToAbs(checkInMinutes, template.startMin)
      const convertedIn = resolveZonedAbsMinutes(date, checkInAbs, settings.timezone)
      if (!convertedIn) return json({ error: `The check-in time does not exist on ${date} in the organization timezone.` }, 400)
      checkInAt = convertedIn.toISOString()
      if (status === 'Late') {
        lateMinutes = String(Math.max(1, checkInAbs - template.lateAfterMin))
      }
      if (checkOutTime) {
        const checkOutMinutes = clockToMinutes(checkOutTime)
        if (checkOutMinutes === null) return json({ error: 'Enter check-out in HH:MM format.' }, 400)
        const checkOutAbs = wallMinutesToAbs(checkOutMinutes, template.endMin)
        const convertedOut = resolveZonedAbsMinutes(date, checkOutAbs, settings.timezone)
        if (!convertedOut) return json({ error: `The check-out time does not exist on ${date} in the organization timezone.` }, 400)
        if (convertedOut <= convertedIn) return json({ error: 'Check-out time must be later than check-in time.' }, 400)
        checkOutAt = convertedOut.toISOString()
        totalWorkingMinutes = String(Math.round((convertedOut.getTime() - convertedIn.getTime()) / 60_000))
        overtimeMinutes = String(Math.max(0, Math.floor((convertedOut.getTime() - occurrence.shiftEndsAt.getTime()) / 60_000)))
      }
    }

    const original = {
      status: current.status || '',
      checkInAt: current.checkInAt || '',
      checkOutAt: current.checkOutAt || '',
      totalWorkingMinutes: current.totalWorkingMinutes || '',
      lateMinutes: current.lateMinutes || '0',
      overtimeMinutes: current.overtimeMinutes || '0',
    }
    const updated = { status, checkInAt, checkOutAt, totalWorkingMinutes, lateMinutes, overtimeMinutes }
    if (JSON.stringify(original) === JSON.stringify(updated)) return json({ error: 'No changes were detected in this attendance record.' }, 400)

    const updatedAt = new Date().toISOString()
    const saved = await store.update('Attendance', id, { ...updated, updatedAt })
    if (!saved) return json({ error: 'The attendance record changed. Refresh and try again.' }, 409)
    const auditRecorded = await recordAudit(
      store, actor, 'attendance.correct', id,
      `Corrected attendance for ${current.employeeId} on ${date}. Reason: ${reason}. Original: ${JSON.stringify(original)}. Updated: ${JSON.stringify(updated)}.`,
    )
    return json({ updated: true, record: { ...current, ...updated, updatedAt }, auditRecorded })
  } catch (error) {
    return errorResponse(error, 'The attendance record could not be corrected. Check the data source and try again.')
  }
}

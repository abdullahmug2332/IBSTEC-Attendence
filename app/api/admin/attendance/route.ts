import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, hasUnsupportedKeys, json, readJsonBody, sameOrigin, stringField } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { addDays, clockToMinutes, dateKeyInZone, isValidDateKey } from '@/lib/attendance'
import {
  effectiveTemplate, occurrenceFor, resolveZonedAbsMinutes, wallMinutesToAbs,
} from '@/lib/shifts'
import { getOperationalStore } from '@/lib/storage/repositories'
import { buildDailyRows, buildDayContext, loadWorkforce, type AttendanceRow, type AuditRow } from '@/lib/workforce'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const MANUAL_STATUSES = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave'] as const
const ALL_STATUSES = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave', 'Holiday', 'Weekend'] as const

export async function GET(request: NextRequest) {
  try {
    await requireRole('admin')
    const store = await getOperationalStore()
    const workforce = await loadWorkforce(store)
    const { settings } = workforce
    const params = request.nextUrl.searchParams
    const today = dateKeyInZone(new Date(), settings.timezone)
    const to = isValidDateKey(params.get('to') ?? '') ? params.get('to')! : today
    let from = isValidDateKey(params.get('from') ?? '') ? params.get('from')! : addDays(to, -29)
    if (from > to) return json({ error: 'The start date must be on or before the end date.' }, 400)
    if (addDays(from, 366) < to) from = addDays(to, -365)
    const employeeId = (params.get('employeeId') ?? '').trim()
    const departmentId = (params.get('departmentId') ?? '').trim()
    const statusFilter = (params.get('status') ?? '').split(',').map((value) => value.trim()).filter((value) => value && (ALL_STATUSES as readonly string[]).includes(value))
    const query = (params.get('q') ?? '').trim().toLowerCase()
    const includeAudit = params.get('includeAudit') === '1'

    const context = buildDayContext(workforce)
    const rawRows = buildDailyRows(workforce, context, from, to, { includeDerived: true })
    const filtered = rawRows.filter((row) => {
      if (employeeId && row.employeeId !== employeeId) return false
      if (departmentId && (departmentId === 'unassigned' ? row.departmentId !== '' : row.departmentId !== departmentId)) return false
      if (statusFilter.length && !statusFilter.includes(row.status)) return false
      if (query && ![row.employeeName, row.employeeId, row.departmentName, row.date].some((value) => value.toLowerCase().includes(query))) return false
      return true
    }).sort((a, b) => b.date.localeCompare(a.date) || a.employeeName.localeCompare(b.employeeName))

    let summary = { totalRecords: filtered.length, present: 0, late: 0, halfDay: 0, absent: 0, onLeave: 0, holiday: 0, totalWorkingMinutes: 0, totalOvertimeMinutes: 0 }
    for (const row of filtered) {
      if (row.status === 'Present') summary.present += 1
      else if (row.status === 'Late') summary.late += 1
      else if (row.status === 'Half Day') summary.halfDay += 1
      else if (row.status === 'Absent') summary.absent += 1
      else if (row.status === 'On Leave') summary.onLeave += 1
      else if (row.status === 'Holiday') summary.holiday += 1
      summary.totalWorkingMinutes += row.totalWorkingMinutes
      summary.totalOvertimeMinutes += row.overtimeMinutes || 0
    }

    let corrections: Array<{ id: string; action: string; timestamp: string; summary: string; userId: string }> = []
    if (includeAudit) {
      const logs = await store.list<AuditRow>('AuditLogs')
      corrections = logs
        .filter((log) => log.action.startsWith('attendance.'))
        .sort((a, b) => (b.timestamp ?? '').localeCompare(a.timestamp ?? ''))
        .slice(0, 30)
        .map((log) => ({ id: log.id, action: log.action, timestamp: log.timestamp, summary: log.summary, userId: log.userId }))
    }

    return json({
      rows: filtered.slice(0, 3000),
      totalRows: filtered.length,
      from,
      to,
      summary,
      corrections,
      meta: {
        timezone: settings.timezone,
        lateAfter: settings.lateAfter,
        graceMinutes: settings.graceMinutes,
        halfDayThresholdMinutes: settings.halfDayThresholdMinutes,
        employees: workforce.employees.filter((employee) => employee.role === 'employee').map((employee) => ({
          employeeId: employee.employeeId,
          fullName: employee.fullName,
          departmentId: employee.departmentId,
          designation: employee.designation,
          status: employee.status,
          shiftId: employee.shiftId ?? '',
        })).sort((a, b) => a.fullName.localeCompare(b.fullName)),
        departments: workforce.departments.map((department) => ({ id: department.id, name: department.name, status: department.status, shiftId: department.shiftId ?? '' })).sort((a, b) => a.name.localeCompare(b.name)),
        shifts: workforce.shifts.map((shift) => ({ id: shift.id, name: shift.name, startTime: shift.startTime, endTime: shift.endTime, status: shift.status })),
        statuses: ALL_STATUSES,
      },
    })
  } catch (error) {
    return errorResponse(error, 'Attendance records could not be loaded.')
  }
}

type TimeResult = { value?: string; minutes?: number | null; error?: string }

function resolveTime(date: string, value: string, timeZone: string, label: string, anchorAbs: number): TimeResult {
  if (!value) return { value: '', minutes: null }
  const minutes = clockToMinutes(value)
  if (minutes === null) return { error: `Enter ${label} in HH:MM format.` }
  const absolute = wallMinutesToAbs(minutes, anchorAbs)
  const converted = resolveZonedAbsMinutes(date, absolute, timeZone)
  if (!converted) return { error: `${label} does not exist on ${date} in the organization timezone.` }
  return { value: converted.toISOString(), minutes: absolute }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { body, response } = await readJsonBody(request, 'Request is too large.', 'Enter valid attendance details.')
    if (response) return response
    const input = body!
    if (hasUnsupportedKeys(input, ['employeeId', 'date', 'status', 'checkInTime', 'checkOutTime', 'reason'])) return json({ error: 'The request contains unsupported fields.' }, 400)
    const employeeId = stringField(input, 'employeeId', 64)
    const date = stringField(input, 'date', 10)
    const status = stringField(input, 'status', 32)
    const checkInTime = stringField(input, 'checkInTime', 5)
    const checkOutTime = stringField(input, 'checkOutTime', 5)
    const reason = stringField(input, 'reason', 500)
    if (!employeeId || !isValidDateKey(date)) return json({ error: 'Choose an employee and a valid date.' }, 400)
    if (!(MANUAL_STATUSES as readonly string[]).includes(status)) return json({ error: 'Choose a supported attendance status.' }, 400)
    if (reason.length < 3 || reason.length > 500) return json({ error: 'Enter a reason between 3 and 500 characters.' }, 400)

    const store = await getOperationalStore()
    const workforce = await loadWorkforce(store)
    const { settings } = workforce
    const today = dateKeyInZone(new Date(), settings.timezone)
    if (date > today) return json({ error: 'Attendance cannot be added for a future date.' }, 400)
    const employee = workforce.employees.find((item) => item.employeeId === employeeId && item.role === 'employee')
    if (!employee) return json({ error: 'Employee not found.' }, 404)
    if (employee.status.toLowerCase() !== 'active') return json({ error: 'Attendance cannot be added for an inactive employee.' }, 409)

    const existing = workforce.attendance.find((record) => record.employeeId === employeeId && record.date === date)
    if (existing?.checkInAt) return json({ error: 'An attendance record already exists for this date. Correct the existing record instead.' }, 409)

    const department = workforce.departments.find((item) => item.id === employee.departmentId)
    const template = effectiveTemplate(employee, department, workforce.shifts, settings)
    const occurrence = occurrenceFor(template, date, settings.timezone)

    let checkInAt = ''
    let checkOutAt = ''
    let totalWorkingMinutes = ''
    let lateMinutes = '0'
    let overtimeMinutes = '0'
    if (status === 'Absent' || status === 'On Leave') {
      if (checkInTime || checkOutTime) return json({ error: 'Remove the times for Absent or On Leave records.' }, 400)
    } else {
      if (!checkInTime) return json({ error: 'Enter a check-in time for this status.' }, 400)
      const checkIn = resolveTime(date, checkInTime, settings.timezone, 'check-in time', template.startMin)
      if (checkIn.error) return json({ error: checkIn.error }, 400)
      checkInAt = checkIn.value ?? ''
      if (status === 'Late') {
        lateMinutes = String(Math.max(1, (checkIn.minutes ?? 0) - template.lateAfterMin))
      }
      if (checkOutTime) {
        const checkOut = resolveTime(date, checkOutTime, settings.timezone, 'check-out time', template.endMin)
        if (checkOut.error) return json({ error: checkOut.error }, 400)
        const checkInDate = new Date(checkInAt)
        const checkOutDate = new Date(checkOut.value ?? '')
        if (checkOutDate <= checkInDate) return json({ error: 'Check-out time must be later than check-in time.' }, 400)
        checkOutAt = checkOut.value ?? ''
        totalWorkingMinutes = String(Math.round((checkOutDate.getTime() - checkInDate.getTime()) / 60_000))
        overtimeMinutes = String(Math.max(0, Math.floor((checkOutDate.getTime() - occurrence.shiftEndsAt.getTime()) / 60_000)))
      }
    }

    const now = new Date().toISOString()
    const record: AttendanceRow = {
      id: randomUUID(), employeeId, date, checkInAt, checkOutAt, status, totalWorkingMinutes, lateMinutes,
      createdAt: now, updatedAt: now, shiftId: template.shiftId, overtimeMinutes,
    }
    await store.append('Attendance', record)
    const original = { status: '', checkInAt: '', checkOutAt: '', totalWorkingMinutes: '', lateMinutes: '', overtimeMinutes: '0' }
    const updated = { status, checkInAt, checkOutAt, totalWorkingMinutes, lateMinutes, overtimeMinutes, shift: template.shiftName }
    const auditRecorded = await recordAudit(store, actor, 'attendance.create', record.id, `Added manual attendance for ${employeeId} on ${date}. Reason: ${reason}. Original: ${JSON.stringify(original)}. Updated: ${JSON.stringify(updated)}.`)
    return json({ record, auditRecorded }, 201)
  } catch (error) {
    return errorResponse(error, 'The attendance record could not be added. Check the data source and try again.')
  }
}

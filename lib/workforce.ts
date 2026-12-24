import 'server-only'

import type { SheetRecord } from '@/lib/sheets/repositories'
import type { OperationalStore } from '@/lib/storage/repositories'
import { readOperationalSettings, type OperationalSettings } from '@/lib/settings'
import { dayOfWeek, enumerateDates, type AttendanceStatus } from '@/lib/attendance'
import { effectiveTemplate, type ShiftRow, type ShiftTemplate } from '@/lib/shifts'

export type EmployeeRow = SheetRecord & {
  id: string; employeeId: string; fullName: string; email: string; passwordHash: string; phone: string
  departmentId: string; designation: string; joiningDate: string; role: string; status: string; createdAt: string; updatedAt: string
  shiftId: string
}
export type DepartmentRow = SheetRecord & { id: string; name: string; description: string; status: string; createdAt: string; updatedAt: string; shiftId: string }
export type AttendanceRow = SheetRecord & {
  id: string; employeeId: string; date: string; checkInAt: string; checkOutAt: string; status: string
  totalWorkingMinutes: string; lateMinutes: string; createdAt: string; updatedAt: string
  shiftId: string; overtimeMinutes: string
}
export type LeaveRow = SheetRecord & {
  id: string; employeeId: string; type: string; startDate: string; endDate: string; reason: string; status: string
  reviewedBy: string; reviewedAt: string; rejectionReason: string; createdAt: string; updatedAt: string
}
export type HolidayRow = SheetRecord & { id: string; name: string; date: string; createdAt: string; updatedAt: string }
export type AuditRow = SheetRecord & { id: string; userId: string; userRole: string; action: string; recordId: string; timestamp: string; summary: string }

export type PublicEmployee = Omit<EmployeeRow, 'passwordHash'>

export function publicEmployee(employee: EmployeeRow): PublicEmployee {
  const { passwordHash: _passwordHash, ...safe } = employee
  return safe
}

export type Workforce = {
  employees: EmployeeRow[]
  departments: DepartmentRow[]
  shifts: ShiftRow[]
  attendance: AttendanceRow[]
  leaves: LeaveRow[]
  holidays: HolidayRow[]
  settings: OperationalSettings
}

export async function loadWorkforce(store: OperationalStore): Promise<Workforce> {
  const [employees, departments, shifts, attendance, leaves, holidays, settings] = await Promise.all([
    store.list<EmployeeRow>('Employees'),
    store.list<DepartmentRow>('Departments'),
    store.list<ShiftRow>('Shifts'),
    store.list<AttendanceRow>('Attendance'),
    store.list<LeaveRow>('Leaves'),
    store.list<HolidayRow>('Holidays'),
    readOperationalSettings(store),
  ])
  return { employees, departments, shifts, attendance, leaves, holidays, settings }
}

export type DayContext = {
  settings: OperationalSettings
  holidayDates: Set<string>
  records: Map<string, AttendanceRow>
  approvedLeaves: Map<string, LeaveRow[]>
  schedules: Map<string, ShiftTemplate>
}

export function isWorkingDayFor(context: DayContext, employeeId: string, date: string) {
  const workingDays = context.schedules.get(employeeId)?.workingDays ?? context.settings.workingDays
  return workingDays.includes(dayOfWeek(date))
}

export function dayKey(employeeId: string, date: string) {
  return `${employeeId}|${date}`
}

export function buildDayContext(workforce: Workforce): DayContext {
  const holidayDates = new Set(workforce.holidays.map((holiday) => holiday.date))
  const records = new Map<string, AttendanceRow>()
  for (const record of workforce.attendance) {
    const key = dayKey(record.employeeId, record.date)
    if (!records.has(key)) records.set(key, record)
  }
  const approvedLeaves = new Map<string, LeaveRow[]>()
  for (const leave of workforce.leaves) {
    if (leave.status.toLowerCase() !== 'approved') continue
    const list = approvedLeaves.get(leave.employeeId) ?? []
    list.push(leave)
    approvedLeaves.set(leave.employeeId, list)
  }
  const departments = new Map(workforce.departments.map((department) => [department.id, department]))
  const schedules = new Map<string, ShiftTemplate>()
  for (const employee of workforce.employees) {
    if (employee.role !== 'employee') continue
    const department = departments.get(employee.departmentId)
    schedules.set(employee.employeeId, effectiveTemplate(employee, department, workforce.shifts, workforce.settings))
  }
  return { settings: workforce.settings, holidayDates, records, approvedLeaves, schedules }
}

export function leaveForDate(context: DayContext, employeeId: string, date: string) {
  return (context.approvedLeaves.get(employeeId) ?? []).find((leave) => leave.startDate <= date && date <= leave.endDate)
}

export function resolveDayStatus(context: DayContext, employeeId: string, date: string): { status: AttendanceStatus; record?: AttendanceRow; leave?: LeaveRow } {
  const record = context.records.get(dayKey(employeeId, date))
  const leave = leaveForDate(context, employeeId, date)
  if (record?.checkInAt) {
    const status = record.status || (Number(record.lateMinutes) > 0 ? 'Late' : 'Present')
    return { status: status as AttendanceStatus, record, leave }
  }
  if (context.holidayDates.has(date)) return { status: 'Holiday', record, leave }
  if (!isWorkingDayFor(context, employeeId, date)) return { status: 'Weekend', record, leave }
  if (leave) return { status: 'On Leave', record, leave }
  return { status: 'Absent', record, leave }
}

export function resolveTodayStatus(context: DayContext, employeeId: string, date: string): AttendanceStatus {
  return resolveDayStatus(context, employeeId, date).status
}

export type DailyRow = {
  id: string
  date: string
  employeeId: string
  employeeName: string
  departmentId: string
  departmentName: string
  checkInAt: string
  checkOutAt: string
  status: AttendanceStatus
  totalWorkingMinutes: number
  lateMinutes: number
  overtimeMinutes: number
  shiftName: string
  recordId: string
  source: 'record' | 'derived'
  note: string
}

export function buildDailyRows(workforce: Workforce, context: DayContext, from: string, to: string, options: { employeeIds?: Set<string>; includeDerived?: boolean } = {}): DailyRow[] {
  const dates = enumerateDates(from, to)
  if (!dates.length) return []
  const employees = workforce.employees.filter((employee) => employee.role === 'employee' && (!options.employeeIds || options.employeeIds.has(employee.employeeId)))
  const departmentNames = new Map(workforce.departments.map((department) => [department.id, department.name]))
  const activeInRange = new Set<string>()
  for (const record of workforce.attendance) {
    if (record.date >= from && record.date <= to) activeInRange.add(record.employeeId)
  }
  for (const leave of workforce.leaves) {
    if (leave.status.toLowerCase() === 'approved' && leave.startDate <= to && leave.endDate >= from) activeInRange.add(leave.employeeId)
  }
  const rows: DailyRow[] = []
  for (const employee of employees) {
    const isActive = employee.status.toLowerCase() === 'active'
    if (!isActive && !activeInRange.has(employee.employeeId)) continue
    for (const date of dates) {
      if (employee.joiningDate && date < employee.joiningDate) continue
      const resolved = resolveDayStatus(context, employee.employeeId, date)
      if (resolved.status === 'Weekend' && !resolved.record?.checkInAt) continue
      if (!options.includeDerived && !resolved.record?.checkInAt && resolved.status !== 'On Leave' && resolved.status !== 'Holiday' && resolved.status !== 'Absent') continue
      const record = resolved.record
      const totalWorkingMinutes = record && record.totalWorkingMinutes !== '' ? Number(record.totalWorkingMinutes) || 0 : (() => {
        if (!record?.checkInAt || !record?.checkOutAt) return 0
        const start = new Date(record.checkInAt).getTime()
        const end = new Date(record.checkOutAt).getTime()
        return Number.isFinite(start) && Number.isFinite(end) && end > start ? Math.round((end - start) / 60000) : 0
      })()
      rows.push({
        id: record?.id ?? `${employee.employeeId}-${date}`,
        date,
        employeeId: employee.employeeId,
        employeeName: employee.fullName,
        departmentId: employee.departmentId,
        departmentName: departmentNames.get(employee.departmentId) ?? (employee.departmentId || 'Unassigned'),
        checkInAt: record?.checkInAt ?? '',
        checkOutAt: record?.checkOutAt ?? '',
        status: resolved.status,
        totalWorkingMinutes,
        lateMinutes: record ? Number(record.lateMinutes) || 0 : 0,
        overtimeMinutes: record ? Number(record.overtimeMinutes) || 0 : 0,
        shiftName: context.schedules.get(employee.employeeId)?.shiftName ?? 'Organization default',
        recordId: record?.id ?? '',
        source: record?.checkInAt ? 'record' : 'derived',
        note: resolved.leave ? `${resolved.leave.type} leave` : '',
      })
    }
  }
  return rows
}

export type ReportSummary = {
  totalWorkingDays: number
  presentDays: number
  absentDays: number
  lateDays: number
  halfDays: number
  leaveDays: number
  holidayDays: number
  totalWorkingMinutes: number
  totalLateMinutes: number
  totalOvertimeMinutes: number
}

export function summarizeRows(rows: DailyRow[], settings: OperationalSettings, from: string, to: string, holidayDates: Set<string>, context?: DayContext): ReportSummary {
  const dates = enumerateDates(from, to)
  let workingDays = 0
  if (context) {
    const employeeIds = new Set(rows.map((row) => row.employeeId))
    for (const employeeId of employeeIds) {
      const scheduleDays = context.schedules.get(employeeId)?.workingDays ?? settings.workingDays
      workingDays += dates.filter((date) => scheduleDays.includes(dayOfWeek(date)) && !holidayDates.has(date)).length
    }
  } else {
    workingDays = dates.filter((date) => settings.workingDays.includes(dayOfWeek(date)) && !holidayDates.has(date)).length
  }
  let presentDays = 0, absentDays = 0, lateDays = 0, halfDays = 0, leaveDays = 0, holidayDays = 0, totalWorkingMinutes = 0, totalLateMinutes = 0, totalOvertimeMinutes = 0
  for (const row of rows) {
    if (row.status === 'Present') presentDays += 1
    else if (row.status === 'Late') { presentDays += 1; lateDays += 1 }
    else if (row.status === 'Half Day') { presentDays += 1; halfDays += 1 }
    else if (row.status === 'Absent') absentDays += 1
    else if (row.status === 'On Leave') leaveDays += 1
    else if (row.status === 'Holiday') holidayDays += 1
    totalWorkingMinutes += row.totalWorkingMinutes || 0
    totalLateMinutes += row.lateMinutes || 0
    totalOvertimeMinutes += row.overtimeMinutes || 0
  }
  return { totalWorkingDays: workingDays, presentDays, absentDays, lateDays, halfDays, leaveDays, holidayDays, totalWorkingMinutes, totalLateMinutes, totalOvertimeMinutes }
}

export function employeesByIds(employees: EmployeeRow[], ids: Set<string>) {
  return employees.filter((employee) => ids.has(employee.employeeId))
}

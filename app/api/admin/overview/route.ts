import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, json } from '@/lib/api'
import { getOperationalStore } from '@/lib/storage/repositories'
import { buildDayContext, loadWorkforce, resolveDayStatus, type LeaveRow } from '@/lib/workforce'
import { addDays, dateKeyInZone, dayOfWeek, enumerateDates, formatDateLabel, isValidDateKey } from '@/lib/attendance'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    await requireRole('admin')
    const store = await getOperationalStore()
    const workforce = await loadWorkforce(store)
    const { settings } = workforce
    const today = dateKeyInZone(new Date(), settings.timezone)
    const requestedDate = request.nextUrl.searchParams.get('date') ?? ''
    const date = isValidDateKey(requestedDate) ? requestedDate : today
    const context = buildDayContext(workforce)
    const departmentNames = new Map(workforce.departments.map((department) => [department.id, department.name]))
    const employees = workforce.employees.filter((employee) => employee.role === 'employee')
    const activeEmployees = employees.filter((employee) => employee.status.toLowerCase() === 'active')

    const todayRows = activeEmployees.filter((employee) => !employee.joiningDate || employee.joiningDate <= date).map((employee) => {
      const resolved = resolveDayStatus(context, employee.employeeId, date)
      const record = resolved.record
      return {
        employeeId: employee.employeeId,
        fullName: employee.fullName,
        designation: employee.designation,
        departmentId: employee.departmentId,
        departmentName: departmentNames.get(employee.departmentId) ?? 'Unassigned',
        status: resolved.status,
        checkInAt: record?.checkInAt ?? '',
        checkOutAt: record?.checkOutAt ?? '',
        totalWorkingMinutes: Number(record?.totalWorkingMinutes) || 0,
        lateMinutes: Number(record?.lateMinutes) || 0,
        shiftName: context.schedules.get(employee.employeeId)?.shiftName ?? 'Organization default',
      }
    })
    const countStatus = (status: string) => todayRows.filter((row) => row.status === status).length
    const presentToday = todayRows.filter((row) => ['Present', 'Late', 'Half Day'].includes(row.status)).length

    const weeklyStats = enumerateDates(addDays(date, -6), date).map((day) => {
      let present = 0, late = 0, absent = 0, onLeave = 0
      for (const employee of activeEmployees) {
        if (employee.joiningDate && day < employee.joiningDate) continue
        const status = resolveDayStatus(context, employee.employeeId, day).status
        if (status === 'Present' || status === 'Half Day') present += 1
        else if (status === 'Late') { present += 1; late += 1 }
        else if (status === 'Absent') absent += 1
        else if (status === 'On Leave') onLeave += 1
      }
      return { date: day, label: formatDateLabel(day, { weekday: 'short' }), present, late, absent, onLeave }
    })

    const departmentGroups = new Map<string, { departmentId: string; name: string; total: number; present: number; late: number; onLeave: number; absent: number }>()
    for (const department of workforce.departments.filter((item) => item.status.toLowerCase() === 'active')) {
      departmentGroups.set(department.id, { departmentId: department.id, name: department.name, total: 0, present: 0, late: 0, onLeave: 0, absent: 0 })
    }
    departmentGroups.set('unassigned', { departmentId: '', name: 'Unassigned', total: 0, present: 0, late: 0, onLeave: 0, absent: 0 })
    for (const row of todayRows) {
      const group = departmentGroups.get(row.departmentId) ?? departmentGroups.get('unassigned')!
      group.total += 1
      if (row.status === 'Present' || row.status === 'Half Day') group.present += 1
      else if (row.status === 'Late') { group.present += 1; group.late += 1 }
      else if (row.status === 'On Leave') group.onLeave += 1
      else if (row.status === 'Absent') group.absent += 1
    }

    const employeeNames = new Map(workforce.employees.map((employee) => [employee.employeeId, employee.fullName]))
    const recentActivity = [...workforce.attendance]
      .sort((a, b) => (b.updatedAt || b.checkOutAt || b.checkInAt || b.createdAt).localeCompare(a.updatedAt || a.checkOutAt || a.checkInAt || a.createdAt))
      .slice(0, 8)
      .map((record) => ({
        id: record.id,
        employeeId: record.employeeId,
        employeeName: employeeNames.get(record.employeeId) ?? 'Former employee',
        date: record.date,
        action: record.checkOutAt ? 'Checked out' : 'Checked in',
        at: record.checkOutAt || record.checkInAt,
        status: record.status || 'Present',
      }))

    const recentLeaves = [...workforce.leaves]
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
      .slice(0, 5)
      .map((leave: LeaveRow) => ({
        id: leave.id,
        employeeId: leave.employeeId,
        employeeName: employeeNames.get(leave.employeeId) ?? 'Former employee',
        type: leave.type,
        startDate: leave.startDate,
        endDate: leave.endDate,
        status: leave.status,
        reason: leave.reason,
        createdAt: leave.createdAt,
      }))

    const upcomingHolidays = [...workforce.holidays]
      .filter((holiday) => holiday.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 4)
      .map((holiday) => ({ id: holiday.id, name: holiday.name, date: holiday.date }))

    const todayHoliday = workforce.holidays.find((holiday) => holiday.date === date)

    return json({
      date,
      isToday: date === today,
      organizationName: settings.organizationName,
      counts: {
        totalEmployees: activeEmployees.length,
        inactiveEmployees: employees.length - activeEmployees.length,
        presentToday,
        absentToday: countStatus('Absent'),
        lateToday: countStatus('Late'),
        onLeaveToday: countStatus('On Leave'),
        halfDayToday: countStatus('Half Day'),
        holidaysToday: countStatus('Holiday'),
        totalDepartments: workforce.departments.filter((department) => department.status.toLowerCase() === 'active').length,
        pendingLeaves: workforce.leaves.filter((leave) => leave.status.toLowerCase() === 'pending').length,
      },
      todayRows,
      weeklyStats,
      departmentAttendance: Array.from(departmentGroups.values()).filter((group) => group.total > 0 || group.departmentId),
      recentActivity,
      recentLeaves,
      upcomingHolidays,
      schedule: {
        timezone: settings.timezone,
        officeStart: settings.officeStart,
        officeEnd: settings.officeEnd,
        checkInStart: settings.checkInStart,
        checkInEnd: settings.checkInEnd,
        checkOutStart: settings.checkOutStart,
        checkOutEnd: settings.checkOutEnd,
        lateAfter: settings.lateAfter,
        graceMinutes: settings.graceMinutes,
        halfDayThresholdMinutes: settings.halfDayThresholdMinutes,
        workingDays: settings.workingDays,
        isWorkingDay: settings.workingDays.includes(dayOfWeek(date)),
        isHoliday: Boolean(todayHoliday),
        holidayName: todayHoliday?.name ?? '',
        shiftCount: workforce.shifts.filter((shift) => shift.status.toLowerCase() === 'active').length,
      },
    })
  } catch (error) {
    return errorResponse(error, 'Dashboard data could not be loaded.')
  }
}

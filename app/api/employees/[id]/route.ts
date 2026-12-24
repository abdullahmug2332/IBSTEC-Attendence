import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { hashPassword } from '@/lib/auth/password'
import { AuthorizationError, requireRole } from '@/lib/auth/authorization'
import type { SheetRecord } from '@/lib/sheets/repositories'
import { getOperationalStore } from '@/lib/storage/repositories'
import { publicEmployee, type AttendanceRow, type EmployeeRow, type LeaveRow } from '@/lib/workforce'
import { readOperationalSettings } from '@/lib/settings'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Employee = SheetRecord & { id: string; employeeId: string; fullName: string; email: string; phone: string; departmentId: string; designation: string; joiningDate: string; role: string; status: string }
type Department = SheetRecord & { id: string; name: string; status: string; shiftId?: string }
type Shift = SheetRecord & { id: string; name: string; startTime: string; endTime: string; status: string }

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store, max-age=0' } })
}

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireRole('admin')
    const { id } = await params
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Employee not found.' }, 404)
    const store = await getOperationalStore()
    const [employees, departments, shifts, attendance, leaves, settings] = await Promise.all([
      store.list<EmployeeRow>('Employees'),
      store.list<Department>('Departments'),
      store.list<Shift>('Shifts'),
      store.list<AttendanceRow>('Attendance'),
      store.list<LeaveRow>('Leaves'),
      readOperationalSettings(store),
    ])
    const employee = employees.find((record) => record.id === id && record.role === 'employee')
    if (!employee) return json({ error: 'Employee not found.' }, 404)
    const department = departments.find((item) => item.id === employee.departmentId)
    const ownShift = shifts.find((shift) => shift.id === employee.shiftId && shift.status.toLowerCase() !== 'inactive')
    const teamShift = shifts.find((shift) => shift.id === department?.shiftId && shift.status.toLowerCase() !== 'inactive')
    return json({
      employee: {
        ...publicEmployee(employee),
        shiftId: employee.shiftId ?? '',
        departmentName: department?.name ?? '',
      },
      shifts: shifts.map((shift) => ({ id: shift.id, name: shift.name, startTime: shift.startTime, endTime: shift.endTime, status: shift.status })),
      schedule: {
        source: ownShift ? 'employee' : teamShift ? 'team' : 'default',
        name: ownShift?.name ?? teamShift?.name ?? 'Organization default',
        startTime: ownShift?.startTime ?? teamShift?.startTime ?? settings.officeStart,
        endTime: ownShift?.endTime ?? teamShift?.endTime ?? settings.officeEnd,
      },
      attendance: attendance.filter((record) => record.employeeId === employee.employeeId).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 120),
      leaves: leaves.filter((leave) => leave.employeeId === employee.employeeId).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')).slice(0, 50),
      timezone: settings.timezone,
    })
  } catch (error) {
    if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
    return json({ error: 'Employee details could not be loaded.' }, 503)
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  if (Number(request.headers.get('content-length') ?? 0) > 12_288) return json({ error: 'Request is too large.' }, 413)
  try {
    const actor = await requireRole('admin')
    const { id } = await params
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Employee not found.' }, 404)
    let body: unknown
    try { body = await request.json() } catch { return json({ error: 'Enter valid employee details.' }, 400) }
    if (!body || typeof body !== 'object') return json({ error: 'Enter valid employee details.' }, 400)
    const input = body as Record<string, unknown>
    const allowed = new Set(['fullName', 'email', 'phone', 'departmentId', 'designation', 'joiningDate', 'status', 'password', 'shiftId'])
    if (Object.keys(input).some((key) => !allowed.has(key)) || Object.keys(input).length === 0) return json({ error: 'The update includes unsupported fields.' }, 400)

    const store = await getOperationalStore()
    const employees = await store.list<Employee>('Employees')
    const current = employees.find((employee) => employee.id === id)
    if (!current || current.role !== 'employee') return json({ error: 'Employee not found.' }, 404)

    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() }
    const changedFields: string[] = []
    if ('fullName' in input) {
      if (typeof input.fullName !== 'string' || !input.fullName.trim() || input.fullName.trim().length > 100) return json({ error: 'Enter a name up to 100 characters.' }, 400)
      patch.fullName = input.fullName.trim(); changedFields.push('name')
    }
    if ('email' in input) {
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({ error: 'Enter a valid work email.' }, 400)
      if (employees.some((employee) => employee.id !== id && employee.email.trim().toLowerCase() === email)) return json({ error: 'An employee with this email already exists.' }, 409)
      patch.email = email; changedFields.push('email')
    }
    if ('phone' in input) {
      if (typeof input.phone !== 'string' || input.phone.trim().length > 32) return json({ error: 'Enter a phone number up to 32 characters.' }, 400)
      patch.phone = input.phone.trim(); changedFields.push('phone')
    }
    if ('designation' in input) {
      if (typeof input.designation !== 'string' || input.designation.trim().length > 100) return json({ error: 'Designation must be 100 characters or fewer.' }, 400)
      patch.designation = input.designation.trim(); changedFields.push('designation')
    }
    if ('departmentId' in input) {
      if (typeof input.departmentId !== 'string' || input.departmentId.length > 100) return json({ error: 'Select a valid department.' }, 400)
      const departmentId = input.departmentId.trim()
      if (departmentId) {
        const departments = await store.list<Department>('Departments')
        if (!departments.some((department) => department.id === departmentId && department.status.toLowerCase() === 'active')) return json({ error: 'Select an active department.' }, 400)
      }
      patch.departmentId = departmentId; changedFields.push('department')
    }
    if ('shiftId' in input) {
      if (typeof input.shiftId !== 'string' || input.shiftId.length > 64) return json({ error: 'Select a valid shift.' }, 400)
      const shiftId = input.shiftId.trim()
      if (shiftId) {
        const shifts = await store.list<Shift>('Shifts')
        if (!shifts.some((shift) => shift.id === shiftId && shift.status.toLowerCase() === 'active')) return json({ error: 'Select an active shift.' }, 400)
      }
      patch.shiftId = shiftId; changedFields.push('shift')
    }
    if ('joiningDate' in input) {
      const joiningDate = typeof input.joiningDate === 'string' ? input.joiningDate : ''
      const date = new Date(`${joiningDate}T00:00:00.000Z`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(joiningDate) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== joiningDate) return json({ error: 'Enter a valid joining date.' }, 400)
      patch.joiningDate = joiningDate; changedFields.push('joining date')
    }
    if ('status' in input) {
      if (input.status !== 'active' && input.status !== 'inactive') return json({ error: 'Status must be active or inactive.' }, 400)
      patch.status = input.status; changedFields.push('status')
    }
    if ('password' in input) {
      if (typeof input.password !== 'string' || input.password.length < 12 || Buffer.byteLength(input.password, 'utf8') > 1024) return json({ error: 'Password must be at least 12 characters.' }, 400)
      patch.passwordHash = await hashPassword(input.password); changedFields.push('password')
    }
    if (!await store.update('Employees', id, patch)) return json({ error: 'Employee could not be updated.' }, 409)

    let auditRecorded = true
    try {
      await store.append('AuditLogs', { id: randomUUID(), userId: actor.id, userRole: 'admin', action: 'employee.update', recordId: id, timestamp: String(patch.updatedAt), summary: `Updated employee ${current.employeeId}: ${changedFields.join(', ')}.` })
    } catch { auditRecorded = false }
    return json({ updated: true, auditRecorded })
  } catch (error) {
    if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
    return json({ error: 'Employee could not be updated. Check the data source connection and try again.' }, 503)
  }
}

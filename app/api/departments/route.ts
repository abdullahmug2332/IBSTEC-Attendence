import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, hasUnsupportedKeys, json, readJsonBody, sameOrigin, stringField } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { getOperationalStore } from '@/lib/storage/repositories'
import type { ShiftRow } from '@/lib/shifts'
import type { DepartmentRow, EmployeeRow } from '@/lib/workforce'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    await requireRole('admin')
    const store = await getOperationalStore()
    const [departments, employees, shifts] = await Promise.all([
      store.list<DepartmentRow>('Departments'),
      store.list<EmployeeRow>('Employees'),
      store.list<ShiftRow>('Shifts'),
    ])
    const shiftNames = new Map(shifts.map((shift) => [shift.id, shift.name]))
    const enriched = departments.map((department) => {
      const assigned = employees.filter((employee) => employee.departmentId === department.id)
      return {
        ...department,
        shiftId: department.shiftId ?? '',
        shiftName: shiftNames.get(department.shiftId ?? '') ?? '',
        employeeCount: assigned.length,
        activeEmployeeCount: assigned.filter((employee) => employee.status.toLowerCase() === 'active').length,
      }
    }).sort((a, b) => a.name.localeCompare(b.name))
    return json({ departments: enriched })
  } catch (error) {
    return errorResponse(error, 'Departments could not be loaded.')
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { body, response } = await readJsonBody(request, 'Request is too large.', 'Enter valid department details.')
    if (response) return response
    const input = body!
    if (hasUnsupportedKeys(input, ['name', 'description', 'shiftId'])) return json({ error: 'The request contains unsupported fields.' }, 400)
    const name = stringField(input, 'name', 80).replace(/\s+/g, ' ')
    const description = stringField(input, 'description', 300)
    const shiftId = stringField(input, 'shiftId', 64)
    if (name.length < 2 || name.length > 80) return json({ error: 'Enter a department name between 2 and 80 characters.' }, 400)
    const store = await getOperationalStore()
    const [departments, shifts] = await Promise.all([store.list<DepartmentRow>('Departments'), store.list<ShiftRow>('Shifts')])
    if (departments.some((department) => department.name.trim().toLowerCase() === name.toLowerCase())) return json({ error: 'A department with this name already exists.' }, 409)
    if (shiftId && !shifts.some((shift) => shift.id === shiftId && shift.status.toLowerCase() === 'active')) return json({ error: 'Select an active shift.' }, 400)
    const now = new Date().toISOString()
    const department = { id: randomUUID(), name, description, status: 'active', createdAt: now, updatedAt: now, shiftId }
    await store.append('Departments', department)
    const auditRecorded = await recordAudit(store, actor, 'department.create', department.id, `Created department "${name}".`)
    return json({ department, auditRecorded }, 201)
  } catch (error) {
    return errorResponse(error, 'Department could not be created. Check the data source and try again.')
  }
}

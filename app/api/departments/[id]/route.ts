import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, hasUnsupportedKeys, json, readJsonBody, sameOrigin, stringField } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { getOperationalStore } from '@/lib/storage/repositories'
import type { ShiftRow } from '@/lib/shifts'
import type { DepartmentRow, EmployeeRow } from '@/lib/workforce'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { id } = await params
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Department not found.' }, 404)
    const { body, response } = await readJsonBody(request, 'Request is too large.', 'Enter valid department details.')
    if (response) return response
    const input = body!
    if (hasUnsupportedKeys(input, ['name', 'description', 'status', 'shiftId']) || Object.keys(input).length === 0) return json({ error: 'The update includes unsupported fields.' }, 400)
    const store = await getOperationalStore()
    const [departments, employees] = await Promise.all([store.list<DepartmentRow>('Departments'), store.list<EmployeeRow>('Employees')])
    const current = departments.find((department) => department.id === id)
    if (!current) return json({ error: 'Department not found.' }, 404)
    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() }
    const changed: string[] = []
    if ('name' in input) {
      const name = stringField(input, 'name', 80).replace(/\s+/g, ' ')
      if (name.length < 2 || name.length > 80) return json({ error: 'Enter a department name between 2 and 80 characters.' }, 400)
      if (departments.some((department) => department.id !== id && department.name.trim().toLowerCase() === name.toLowerCase())) return json({ error: 'A department with this name already exists.' }, 409)
      patch.name = name
      changed.push('name')
    }
    if ('description' in input) {
      const description = stringField(input, 'description', 300)
      patch.description = description
      changed.push('description')
    }
    if ('shiftId' in input) {
      if (typeof input.shiftId !== 'string' || input.shiftId.length > 64) return json({ error: 'Select a valid shift.' }, 400)
      const shiftId = input.shiftId.trim()
      if (shiftId) {
        const shifts = await store.list<ShiftRow>('Shifts')
        if (!shifts.some((shift) => shift.id === shiftId && shift.status.toLowerCase() === 'active')) return json({ error: 'Select an active shift.' }, 400)
      }
      patch.shiftId = shiftId
      changed.push('shift')
    }
    if ('status' in input) {
      const status = String(input.status)
      if (!['active', 'inactive'].includes(status)) return json({ error: 'Status must be active or inactive.' }, 400)
      if (status === 'inactive' && employees.some((employee) => employee.departmentId === id && employee.status.toLowerCase() === 'active')) {
        return json({ error: 'Reassign active employees before deactivating this department.' }, 409)
      }
      patch.status = status
      changed.push('status')
    }
    if (!await store.update('Departments', id, patch)) return json({ error: 'Department could not be updated.' }, 409)
    const auditRecorded = await recordAudit(store, actor, 'department.update', id, `Updated department "${String(patch.name ?? current.name)}": ${changed.join(', ')}.`)
    return json({ updated: true, auditRecorded })
  } catch (error) {
    return errorResponse(error, 'Department could not be updated. Check the data source and try again.')
  }
}

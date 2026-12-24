import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, json, readJsonBody, sameOrigin } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { SHIFT_DEFAULTS, SHIFT_PRESETS, normalizeShiftInput, type ShiftRow } from '@/lib/shifts'
import { getOperationalStore } from '@/lib/storage/repositories'
import type { DepartmentRow, EmployeeRow } from '@/lib/workforce'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    await requireRole('admin')
    const store = await getOperationalStore()
    const [shifts, employees, departments] = await Promise.all([
      store.list<ShiftRow>('Shifts'),
      store.list<EmployeeRow>('Employees'),
      store.list<DepartmentRow>('Departments'),
    ])
    const enriched = shifts.map((shift) => ({
      ...shift,
      employeeCount: employees.filter((employee) => employee.role === 'employee' && employee.shiftId === shift.id).length,
      departmentCount: departments.filter((department) => department.shiftId === shift.id).length,
    })).sort((a, b) => a.startTime.localeCompare(b.startTime) || a.name.localeCompare(b.name))
    return json({ shifts: enriched, presets: SHIFT_PRESETS, defaults: SHIFT_DEFAULTS })
  } catch (error) {
    return errorResponse(error, 'Shifts could not be loaded.')
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { body, response } = await readJsonBody(request, 'Request is too large.', 'Enter valid shift details.', 4_096)
    if (response) return response
    const result = normalizeShiftInput(body as Record<string, unknown>)
    if (result.error || !result.value) return json({ error: result.error ?? 'Enter valid shift details.' }, 400)
    const store = await getOperationalStore()
    const shifts = await store.list<ShiftRow>('Shifts')
    if (shifts.some((shift) => shift.name.trim().toLowerCase() === result.value!.name.toLowerCase())) {
      return json({ error: 'A shift with this name already exists.' }, 409)
    }
    const now = new Date().toISOString()
    const shift: ShiftRow = { id: randomUUID(), ...result.value, createdAt: now, updatedAt: now }
    await store.append('Shifts', shift)
    const auditRecorded = await recordAudit(store, actor, 'shift.create', shift.id, `Created shift "${shift.name}" (${shift.startTime}–${shift.endTime}).`)
    return json({ shift, auditRecorded }, 201)
  } catch (error) {
    return errorResponse(error, 'Shift could not be created. Check the data source and try again.')
  }
}

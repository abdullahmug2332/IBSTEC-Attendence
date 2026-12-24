import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { AuthorizationError, requireRole } from '@/lib/auth/authorization'
import type { SheetRecord } from '@/lib/sheets/repositories'
import { getOperationalStore } from '@/lib/storage/repositories'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Leave = SheetRecord & { id: string; employeeId: string; type: string; startDate: string; endDate: string; reason: string; status: string; reviewedBy: string; reviewedAt: string; rejectionReason: string; createdAt: string }
type Employee = SheetRecord & { employeeId: string; fullName: string; departmentId: string }
type Department = SheetRecord & { id: string; name: string }

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store, max-age=0' } })
}

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export async function GET() {
  try {
    const user = await requireRole('admin', 'employee')
    const store = await getOperationalStore()
    const leaves = await store.list<Leave>('Leaves')
    if (user.role === 'employee') return json({ leaves: leaves.filter((leave) => leave.employeeId === user.employeeId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) })
    const [employees, departments] = await Promise.all([store.list<Employee>('Employees'), store.list<Department>('Departments')])
    const people = new Map(employees.map((employee) => [employee.employeeId, employee]))
    const departmentNames = new Map(departments.map((department) => [department.id, department.name]))
    return json({
      leaves: leaves.map((leave) => {
        const person = people.get(leave.employeeId)
        return {
          ...leave,
          employeeName: person?.fullName ?? 'Former employee',
          departmentId: person?.departmentId ?? '',
          departmentName: departmentNames.get(person?.departmentId ?? '') ?? 'Unassigned',
        }
      }).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    })
  } catch (error) {
    if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
    return json({ error: 'Leave requests could not be loaded.' }, 503)
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  if (Number(request.headers.get('content-length') ?? 0) > 8_192) return json({ error: 'Request is too large.' }, 413)
  try {
    const user = await requireRole('employee')
    let body: unknown
    try { body = await request.json() } catch { return json({ error: 'Enter valid leave details.' }, 400) }
    if (!body || typeof body !== 'object') return json({ error: 'Enter valid leave details.' }, 400)
    const input = body as Record<string, unknown>
    if (Object.keys(input).some((key) => !['type', 'startDate', 'endDate', 'reason'].includes(key))) return json({ error: 'The request contains unsupported fields.' }, 400)
    const type = typeof input.type === 'string' ? input.type : ''
    const startDate = input.startDate
    const endDate = input.endDate
    const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
    if (!['Casual', 'Annual', 'Sick', 'Unpaid', 'Other'].includes(type) || !validDate(startDate) || !validDate(endDate) || endDate < startDate || reason.length < 3 || reason.length > 1000) {
      return json({ error: 'Check the leave type, dates, and reason.' }, 400)
    }
    const duration = (new Date(`${endDate}T00:00:00Z`).getTime() - new Date(`${startDate}T00:00:00Z`).getTime()) / 86_400_000 + 1
    if (duration > 366) return json({ error: 'A leave request cannot exceed 366 calendar days.' }, 400)

    const store = await getOperationalStore()
    const existing = await store.list<Leave>('Leaves')
    const overlap = existing.some((leave) => leave.employeeId === user.employeeId && ['pending', 'approved'].includes(leave.status.toLowerCase()) && startDate <= leave.endDate && endDate >= leave.startDate)
    if (overlap) return json({ error: 'These dates overlap an existing pending or approved leave request.' }, 409)

    const now = new Date().toISOString()
    const leave = { id: randomUUID(), employeeId: user.employeeId, type, startDate, endDate, reason, status: 'pending', reviewedBy: '', reviewedAt: '', rejectionReason: '', createdAt: now }
    await store.append('Leaves', leave)
    let auditRecorded = true
    try {
      await store.append('AuditLogs', { id: randomUUID(), userId: user.id, userRole: 'employee', action: 'leave.create', recordId: leave.id, timestamp: now, summary: `Submitted ${type.toLowerCase()} leave request for ${startDate} to ${endDate}.` })
    } catch { auditRecorded = false }
    return json({ leave, auditRecorded }, 201)
  } catch (error) {
    if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
    return json({ error: 'Leave request could not be submitted. Check the data source connection and try again.' }, 503)
  }
}

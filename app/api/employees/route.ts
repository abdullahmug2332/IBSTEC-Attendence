import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { hashPassword } from '@/lib/auth/password'
import { AuthorizationError, requireRole } from '@/lib/auth/authorization'
import type { SheetRecord } from '@/lib/sheets/repositories'
import { getOperationalStore } from '@/lib/storage/repositories'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Employee = SheetRecord & { id: string; employeeId: string; fullName: string; email: string; phone: string; departmentId: string; designation: string; joiningDate: string; role: string; status: string; createdAt: string }
type Department = SheetRecord & { id: string; name: string; status: string }

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store, max-age=0' } })
}

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

function publicEmployee(employee: Employee) {
  const { passwordHash: _passwordHash, ...safe } = employee
  return safe
}

export async function GET() {
  try {
    await requireRole('admin')
    const store = await getOperationalStore()
    const [employees, departments] = await Promise.all([store.list<Employee>('Employees'), store.list<Department>('Departments')])
    const departmentNames = new Map(departments.map((department) => [department.id, department.name]))
    return json({
      employees: employees.filter((employee) => employee.role === 'employee').map(publicEmployee).map((employee) => ({ ...employee, departmentName: departmentNames.get(employee.departmentId) ?? '' })).sort((a, b) => a.fullName.localeCompare(b.fullName)),
    })
  } catch (error) {
    if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
    return json({ error: 'Employee records could not be loaded.' }, 503)
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > 12_288) return json({ error: 'Request is too large.' }, 413)
  try {
    const actor = await requireRole('admin')
    let body: unknown
    try { body = await request.json() } catch { return json({ error: 'Enter valid employee details.' }, 400) }
    if (!body || typeof body !== 'object') return json({ error: 'Enter valid employee details.' }, 400)
    const input = body as Record<string, unknown>
    if (Object.keys(input).some((key) => !['fullName', 'email', 'phone', 'departmentId', 'designation', 'joiningDate', 'password'].includes(key))) return json({ error: 'The request contains unsupported fields.' }, 400)
    const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : ''
    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
    const phone = typeof input.phone === 'string' ? input.phone.trim() : ''
    const departmentId = typeof input.departmentId === 'string' ? input.departmentId.trim() : ''
    const designation = typeof input.designation === 'string' ? input.designation.trim() : ''
    const joiningDate = typeof input.joiningDate === 'string' ? input.joiningDate : ''
    const password = typeof input.password === 'string' ? input.password : ''
    const date = new Date(`${joiningDate}T00:00:00.000Z`)
    if (!fullName || fullName.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || phone.length > 32 || designation.length > 100 || !/^\d{4}-\d{2}-\d{2}$/.test(joiningDate) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== joiningDate || password.length < 12 || Buffer.byteLength(password, 'utf8') > 1024) {
      return json({ error: 'Check the employee details. Passwords must be at least 12 characters.' }, 400)
    }

    const store = await getOperationalStore()
    const [employees, departments] = await Promise.all([
      store.list<Employee>('Employees'),
      departmentId ? store.list<Department>('Departments') : Promise.resolve([]),
    ])
    if (employees.some((employee) => employee.email.trim().toLowerCase() === email)) return json({ error: 'An employee with this email already exists.' }, 409)
    if (departmentId && !departments.some((department) => department.id === departmentId && department.status.toLowerCase() === 'active')) return json({ error: 'Select an active department.' }, 400)

    let employeeId = ''
    do { employeeId = `EMP-${randomUUID().slice(0, 8).toUpperCase()}` } while (employees.some((employee) => employee.employeeId === employeeId))
    const now = new Date().toISOString()
    const id = randomUUID()
    const employee = {
      id, employeeId, fullName, email, passwordHash: await hashPassword(password), phone,
      departmentId, designation, joiningDate, role: 'employee', status: 'active', createdAt: now, updatedAt: now,
    }
    await store.append('Employees', employee)
    let auditRecorded = true
    try {
      await store.append('AuditLogs', { id: randomUUID(), userId: actor.id, userRole: 'admin', action: 'employee.create', recordId: id, timestamp: now, summary: `Created employee ${employeeId}.` })
    } catch {
      auditRecorded = false
    }
    return json({ employee: publicEmployee(employee), auditRecorded }, 201)
  } catch (error) {
    if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
    return json({ error: 'Employee could not be created. Check the data source connection and try again.' }, 503)
  }
}

import 'server-only'

import type { SheetRecord } from '@/lib/sheets/repositories'
import { getOperationalStore } from '@/lib/storage/repositories'

export type EmployeeAccount = SheetRecord & {
  id: string
  employeeId: string
  fullName: string
  email: string
  passwordHash: string
  phone: string
  departmentId: string
  designation: string
  joiningDate: string
  role: string
  status: string
  createdAt: string
  updatedAt: string
}

export async function findEmployeeByEmail(email: string) {
  const store = await getOperationalStore()
  const employees = await store.list<EmployeeAccount>('Employees')
  return employees.find((employee) => employee.email.trim().toLowerCase() === email) ?? null
}

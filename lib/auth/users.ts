import 'server-only'

import { getActiveSpreadsheetId, listRecords, type SheetRecord } from '@/lib/sheets/repositories'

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
  const spreadsheetId = await getActiveSpreadsheetId()
  const employees = await listRecords<EmployeeAccount>(spreadsheetId, 'Employees')
  return employees.find((employee) => employee.email.trim().toLowerCase() === email) ?? null
}

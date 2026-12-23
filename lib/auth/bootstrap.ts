import 'server-only'

import { getActiveSpreadsheetId, getControlValue, listRecords, type SheetRecord } from '@/lib/sheets/repositories'

type EmployeeRow = SheetRecord & { role: string; status: string }

export async function isBootstrapComplete() {
  try {
    if (await getControlValue('bootstrapComplete') === 'true') return true
    const spreadsheetId = await getActiveSpreadsheetId()
    const employees = await listRecords<EmployeeRow>(spreadsheetId, 'Employees')
    return employees.some((employee) => employee.role === 'admin' && employee.status.toLowerCase() === 'active')
  } catch {
    return false
  }
}

import 'server-only'

import { getControlValue, type SheetRecord } from '@/lib/sheets/repositories'
import { getOperationalStore } from '@/lib/storage/repositories'

type EmployeeRow = SheetRecord & { role: string; status: string }

export async function isBootstrapComplete() {
  try {
    if (await getControlValue('bootstrapComplete') === 'true') return true
    const store = await getOperationalStore()
    const employees = await store.list<EmployeeRow>('Employees')
    return employees.some((employee) => employee.role === 'admin' && employee.status.toLowerCase() === 'active')
  } catch {
    return false
  }
}

import 'server-only'

import { isValidDateKey } from './attendance'
import { normalizeShiftInput, type ShiftRow } from './shifts'
import { DEFAULT_SETTINGS, updateOperationalSettings, validateSettingsObject } from './settings'
import type { OperationalStore } from './storage/repositories'
import {
  loadWorkforce, publicEmployee,
  type AttendanceRow, type DepartmentRow, type EmployeeRow, type HolidayRow, type LeaveRow,
} from './workforce'

export const BACKUP_CATEGORIES = ['shifts', 'departments', 'employees', 'attendance', 'leaves', 'holidays', 'settings'] as const
export type BackupCategory = typeof BACKUP_CATEGORIES[number]
export const BACKUP_SCHEMA_VERSION = 1
export const LEAVE_TYPES = ['Casual', 'Sick', 'Annual', 'Unpaid', 'Other'] as const
const ATTENDANCE_STATUSES = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave'] as const
const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const

export function parseCategories(raw: string | null): { categories: BackupCategory[]; error?: string } {
  if (!raw || raw.trim() === '' || raw.trim().toLowerCase() === 'all') return { categories: [...BACKUP_CATEGORIES] }
  const requested = raw.split(',').map((value) => value.trim().toLowerCase()).filter(Boolean)
  const invalid = requested.filter((value) => !(BACKUP_CATEGORIES as readonly string[]).includes(value))
  if (invalid.length) return { categories: [], error: `Unknown backup categories: ${invalid.join(', ')}.` }
  return { categories: Array.from(new Set(requested)) as BackupCategory[] }
}

export async function buildBackup(store: OperationalStore, categories: BackupCategory[]) {
  const workforce = await loadWorkforce(store)
  const include = (category: BackupCategory) => categories.includes(category)
  const backup: Record<string, unknown> = {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    organization: {
      name: workforce.settings.organizationName,
      email: workforce.settings.organizationEmail,
      phone: workforce.settings.organizationPhone,
      address: workforce.settings.organizationAddress,
      website: workforce.settings.organizationWebsite,
      tagline: workforce.settings.organizationTagline,
      timezone: workforce.settings.timezone,
    },
  }
  if (include('shifts')) backup.shifts = workforce.shifts
  if (include('departments')) backup.departments = workforce.departments
  if (include('employees')) backup.employees = workforce.employees.map(publicEmployee)
  if (include('attendance')) backup.attendance = workforce.attendance
  if (include('leaves')) backup.leaves = workforce.leaves
  if (include('holidays')) backup.holidays = workforce.holidays
  if (include('settings')) backup.settings = workforce.settings
  return backup
}

export function buildJsonTemplate() {
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    organization: { name: 'My Organization', email: '', phone: '', address: '', website: '', tagline: '', timezone: 'Asia/Karachi' },
    shifts: [],
    departments: [],
    employees: [],
    attendance: [],
    leaves: [],
    holidays: [],
    settings: { ...DEFAULT_SETTINGS },
  }
}

export type ImportIssue = { category: string; index: number; id: string; reason: string }
export type CategoryCount = { total: number; valid: number; invalid: number; duplicates: number }

type NormalizedImport = {
  shifts: ShiftRow[]
  departments: DepartmentRow[]
  employees: EmployeeRow[]
  attendance: AttendanceRow[]
  leaves: LeaveRow[]
  holidays: HolidayRow[]
  settings?: Record<string, unknown>
}

export type ImportPreview = {
  canImport: boolean
  categories: BackupCategory[]
  counts: Record<string, CategoryCount>
  issues: ImportIssue[]
  issueTotal: number
  warnings: string[]
  newEmployees: number
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const boundedText = (value: unknown, min: number, max: number) => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length >= min && trimmed.length <= max ? trimmed : null
}
const optionalText = (value: unknown, max: number, fallback = '') => {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length <= max ? trimmed : null
}
const isoOrEmpty = (value: unknown) => {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string') return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}
const minuteText = (value: unknown, max: number, fallback = '') => {
  if (value === undefined || value === null || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > max || Math.round(parsed) !== parsed) return null
  return String(parsed)
}
const boolFlag = (value: unknown, fallback: boolean) => {
  if (typeof value === 'boolean') return value
  if (value === 'true') return true
  if (value === 'false') return false
  return fallback
}

export function validateImport(store: OperationalStore, mode: 'merge' | 'replace', categories: BackupCategory[], data: unknown): Promise<{ preview?: ImportPreview; normalized?: NormalizedImport; error?: string }> {
  return validateImportInternal(store, mode, categories, data)
}

async function validateImportInternal(store: OperationalStore, mode: 'merge' | 'replace', categories: BackupCategory[], data: unknown): Promise<{ preview?: ImportPreview; normalized?: NormalizedImport; error?: string }> {
  if (!isObject(data)) return { error: 'The uploaded file must contain a JSON backup object.' }
  if (data.schemaVersion !== BACKUP_SCHEMA_VERSION) return { error: `Unsupported backup schemaVersion. Expected ${BACKUP_SCHEMA_VERSION}.` }
  const workforce = await loadWorkforce(store)
  const existingDepartments = workforce.departments
  const existingEmployees = workforce.employees
  const existingShifts = workforce.shifts
  const now = new Date().toISOString()
  const issues: ImportIssue[] = []
  const warnings: string[] = []
  const counts: Record<string, CategoryCount> = {}
  const normalized: NormalizedImport = { shifts: [], departments: [], employees: [], attendance: [], leaves: [], holidays: [] }
  const categorySet = new Set(categories)
  const issue = (category: string, index: number, id: string, reason: string) => issues.push({ category, index, id: id || `#${index + 1}`, reason })
  const initCount = (category: string, total: number) => { counts[category] = { total, valid: 0, invalid: 0, duplicates: 0 } }

  const shiftIds = new Set(existingShifts.map((shift) => shift.id))
  const shiftNames = new Map(existingShifts.map((shift) => [shift.name.trim().toLowerCase(), shift.id]))
  if (categorySet.has('shifts')) {
    if (data.shifts === undefined) {
      initCount('shifts', 0)
    } else if (!Array.isArray(data.shifts)) {
      return { error: 'shifts must be an array.' }
    } else {
      initCount('shifts', data.shifts.length)
      const seenShiftIds = new Set<string>()
      data.shifts.forEach((raw, index) => {
        if (!isObject(raw)) { issue('shifts', index, '', 'Record must be an object.'); return }
        const id = boundedText(raw.id, 1, 64)
        if (!id) { issue('shifts', index, '', 'Missing or invalid id.'); counts.shifts.invalid += 1; return }
        if (seenShiftIds.has(id)) { issue('shifts', index, id, 'Duplicate shift id in file.'); counts.shifts.duplicates += 1; return }
        const shiftFields = ['name', 'startTime', 'endTime', 'workingDays', 'earlyCheckInMinutes', 'lateAfterMinutes', 'graceMinutes', 'checkInWindowMinutes', 'checkOutCutoffMinutes', 'halfDayThresholdMinutes', 'status']
        const result = normalizeShiftInput(Object.fromEntries(shiftFields.filter((key) => key in raw).map((key) => [key, raw[key]])))
        if (result.error || !result.value) { issue('shifts', index, id, result.error ?? 'Invalid shift.'); counts.shifts.invalid += 1; return }
        const nameKey = result.value.name.trim().toLowerCase()
        const conflicting = shiftNames.get(nameKey)
        if (mode === 'merge' && conflicting && conflicting !== id) { issue('shifts', index, id, 'Shift name already used by an existing shift.'); counts.shifts.invalid += 1; return }
        seenShiftIds.add(id)
        shiftIds.add(id)
        shiftNames.set(nameKey, id)
        normalized.shifts.push({
          id, ...result.value,
          createdAt: optionalText(raw.createdAt, 64, now) ?? now, updatedAt: optionalText(raw.updatedAt, 64, now) ?? now,
        })
        counts.shifts.valid += 1
      })
    }
  }

  const departmentsRaw = categorySet.has('departments') || categorySet.has('employees') ? data.departments : undefined
  const departmentsInput = departmentsRaw === undefined ? [] : departmentsRaw
  if (categorySet.has('departments') && !Array.isArray(departmentsInput)) return { error: 'departments must be an array.' }

  const existingDeptIds = new Set(existingDepartments.map((department) => department.id))
  const importedDeptIds = new Set<string>()
  const deptNames = new Map<string, string>()
  const normalizedDepts: DepartmentRow[] = []
  if (Array.isArray(departmentsInput)) {
    if (categorySet.has('departments')) initCount('departments', departmentsInput.length)
    departmentsInput.forEach((raw, index) => {
      const id = isObject(raw) ? boundedText(raw.id, 1, 64) : null
      if (!isObject(raw)) { issue('departments', index, '', 'Record must be an object.'); return }
      const problems: string[] = []
      if (!id) problems.push('Missing or invalid id.')
      else if (importedDeptIds.has(id)) problems.push('Duplicate department id in file.')
      const name = boundedText(raw.name, 2, 80)
      if (!name) problems.push('Name must be 2-80 characters.')
      const description = optionalText(raw.description, 300, '')
      if (description === null) problems.push('Description must be 300 characters or fewer.')
      const status = raw.status === undefined ? 'active' : String(raw.status)
      if (!['active', 'inactive'].includes(status)) problems.push('Status must be active or inactive.')
      if (id && name) {
        const nameKey = name.toLowerCase()
        const otherInFile = deptNames.get(nameKey)
        if (otherInFile && otherInFile !== id) problems.push('Duplicate department name in file.')
        const conflict = existingDepartments.find((department) => department.name.trim().toLowerCase() === nameKey && department.id !== id)
        if (conflict && mode === 'merge') problems.push(`Department name already used by existing department ${conflict.id}.`)
        if (categorySet.has('departments')) {
          if (importedDeptIds.has(id)) counts.departments.duplicates += 1
          else deptNames.set(nameKey, id)
        }
      }
      if (problems.length) { issue('departments', index, id ?? '', problems.join(' ')); if (categorySet.has('departments')) counts.departments.invalid += 1; return }
      if (id) importedDeptIds.add(id)
      const departmentShiftId = raw.shiftId === undefined || raw.shiftId === null ? '' : String(raw.shiftId)
      const record: DepartmentRow = {
        id: id!, name: name!, description: description ?? '', status, createdAt: optionalText(raw.createdAt, 64, now) ?? now, updatedAt: optionalText(raw.updatedAt, 64, now) ?? now,
        shiftId: shiftIds.has(departmentShiftId) ? departmentShiftId : '',
      }
      if (categorySet.has('departments')) { normalizedDepts.push(record); counts.departments.valid += 1 }
    })
  }
  normalized.departments = normalizedDepts

  const employeesInput = categorySet.has('employees') || categorySet.has('attendance') || categorySet.has('leaves') ? data.employees : undefined
  if (categorySet.has('employees') && !Array.isArray(employeesInput)) return { error: 'employees must be an array.' }
  const keptAdmins = mode === 'replace' && categorySet.has('employees') ? existingEmployees.filter((employee) => employee.role === 'admin') : existingEmployees
  const employeeUniverse = mode === 'replace' && categorySet.has('employees') ? keptAdmins : existingEmployees
  const existingEmpIds = new Set(existingEmployees.map((employee) => employee.id))
  const existingEmpEmails = new Map(existingEmployees.map((employee) => [employee.email.trim().toLowerCase(), employee.id]))
  const existingEmpNumbers = new Map(existingEmployees.map((employee) => [employee.employeeId, employee.id]))
  const importedEmpIds = new Set<string>()
  const importedEmpEmails = new Map<string, string>()
  const importedEmpNumbers = new Map<string, string>()
  const normalizedEmployees: EmployeeRow[] = []
  let newEmployees = 0
  if (Array.isArray(employeesInput)) {
    if (categorySet.has('employees')) initCount('employees', employeesInput.length)
    employeesInput.forEach((raw, index) => {
      if (!isObject(raw)) { issue('employees', index, '', 'Record must be an object.'); return }
      const id = boundedText(raw.id, 1, 64)
      const employeeId = boundedText(raw.employeeId, 1, 64)
      const fullName = boundedText(raw.fullName, 1, 100)
      const emailRaw = boundedText(raw.email, 3, 254)
      const email = emailRaw?.toLowerCase() ?? null
      const problems: string[] = []
      if (!id) problems.push('Missing or invalid id.')
      else if (importedEmpIds.has(id)) problems.push('Duplicate employee id in file.')
      if (!employeeId) problems.push('Missing employeeId.')
      else if (importedEmpNumbers.has(employeeId) && importedEmpNumbers.get(employeeId) !== id) problems.push('Duplicate employeeId in file.')
      if (!fullName) problems.push('Missing full name.')
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('Invalid email.')
      else if (importedEmpEmails.has(email) && importedEmpEmails.get(email) !== id) problems.push('Duplicate email in file.')
      const role = raw.role === undefined ? 'employee' : String(raw.role)
      if (!['admin', 'employee'].includes(role)) problems.push('Role must be admin or employee.')
      const status = raw.status === undefined ? 'active' : String(raw.status)
      if (!['active', 'inactive'].includes(status)) problems.push('Status must be active or inactive.')
      const phone = optionalText(raw.phone, 32, '')
      const designation = optionalText(raw.designation, 100, '')
      const joiningRaw = raw.joiningDate === undefined || raw.joiningDate === '' ? '' : String(raw.joiningDate)
      if (joiningRaw && !isValidDateKey(joiningRaw)) problems.push('Joining date is invalid.')
      const departmentId = raw.departmentId === undefined ? '' : String(raw.departmentId)
      if (departmentId && !importedDeptIds.has(departmentId) && !existingDeptIds.has(departmentId)) problems.push('Unknown department reference.')
      if (email && id) {
        const otherExisting = existingEmpEmails.get(email)
        if (otherExisting && otherExisting !== id && employeeUniverse.some((employee) => employee.id === otherExisting)) problems.push(`Email is already used by employee ${otherExisting}.`)
        const otherNumber = existingEmpNumbers.get(employeeId ?? '')
        if (otherNumber && otherNumber !== id && employeeUniverse.some((employee) => employee.id === otherNumber)) problems.push(`Employee ID is already used by record ${otherNumber}.`)
      }
      if (raw.passwordHash !== undefined) warnings.push(`Password hashes in the file were ignored (record ${id ?? index + 1}). Passwords are never imported.`)
      if (problems.length) { issue('employees', index, id ?? '', problems.join(' ')); if (categorySet.has('employees')) counts.employees.invalid += 1; return }
      importedEmpIds.add(id!)
      importedEmpEmails.set(email!, id!)
      importedEmpNumbers.set(employeeId!, id!)
      const existing = existingEmployees.find((employee) => employee.id === id)
      const employeeShiftId = raw.shiftId === undefined || raw.shiftId === null ? '' : String(raw.shiftId)
      const record: EmployeeRow = {
        id: id!, employeeId: employeeId!, fullName: fullName!, email: email!, passwordHash: existing?.passwordHash ?? '',
        phone: phone ?? '', departmentId, designation: designation ?? '', joiningDate: joiningRaw, role, status,
        createdAt: optionalText(raw.createdAt, 64, now) ?? now, updatedAt: optionalText(raw.updatedAt, 64, now) ?? now,
        shiftId: shiftIds.has(employeeShiftId) ? employeeShiftId : '',
      }
      if (categorySet.has('employees')) {
        normalizedEmployees.push(record)
        counts.employees.valid += 1
        if (!existingEmpIds.has(id!)) newEmployees += 1
      }
    })
  }
  normalized.employees = normalizedEmployees
  if (newEmployees > 0) warnings.push(`${newEmployees} new employee account${newEmployees === 1 ? '' : 's'} will be created without a password. Set a password from the Employees tab before they sign in.`)

  const finalEmployeeNumbers = new Set<string>()
  if (categorySet.has('employees') && mode === 'replace') {
    for (const employee of normalizedEmployees) finalEmployeeNumbers.add(employee.employeeId)
    for (const admin of keptAdmins) finalEmployeeNumbers.add(admin.employeeId)
  } else {
    for (const employee of existingEmployees) finalEmployeeNumbers.add(employee.employeeId)
    for (const employee of normalizedEmployees) finalEmployeeNumbers.add(employee.employeeId)
  }

  if (categorySet.has('attendance')) {
    if (!Array.isArray(data.attendance)) return { error: 'attendance must be an array.' }
    const list = data.attendance
    initCount('attendance', list.length)
    const seenIds = new Set<string>()
    const seenDays = new Set<string>()
    list.forEach((raw, index) => {
      if (!isObject(raw)) { issue('attendance', index, '', 'Record must be an object.'); return }
      const id = boundedText(raw.id, 1, 64)
      const employeeId = boundedText(raw.employeeId, 1, 64)
      const date = typeof raw.date === 'string' && isValidDateKey(raw.date) ? raw.date : null
      const status = raw.status === undefined ? 'Present' : String(raw.status)
      const checkInAt = isoOrEmpty(raw.checkInAt)
      const checkOutAt = isoOrEmpty(raw.checkOutAt)
      const totalWorkingMinutes = minuteText(raw.totalWorkingMinutes, 2880, '')
      const lateMinutes = minuteText(raw.lateMinutes, 1440, '0')
      const problems: string[] = []
      if (!id) problems.push('Missing or invalid id.')
      else if (seenIds.has(id)) problems.push('Duplicate attendance id in file.')
      if (!employeeId || !finalEmployeeNumbers.has(employeeId)) problems.push('Unknown employee reference.')
      if (!date) problems.push('Invalid date.')
      if (!(ATTENDANCE_STATUSES as readonly string[]).includes(status)) problems.push('Unsupported attendance status.')
      if (checkInAt === null || checkOutAt === null) problems.push('Invalid timestamp.')
      if (checkInAt && checkOutAt && new Date(checkOutAt) <= new Date(checkInAt)) problems.push('Check-out must be later than check-in.')
      if (totalWorkingMinutes === null) problems.push('Invalid working minutes.')
      if (lateMinutes === null) problems.push('Invalid late minutes.')
      if (id && employeeId && date && checkInAt && seenDays.has(`${employeeId}|${date}`)) problems.push('Duplicate attendance record for the same employee and date.')
      if (problems.length) { issue('attendance', index, id ?? '', problems.join(' ')); counts.attendance.invalid += 1; return }
      seenIds.add(id!)
      if (checkInAt) seenDays.add(`${employeeId}|${date}`)
      const overtimeMinutes = minuteText(raw.overtimeMinutes, 1440, '0')
      const attendanceShiftId = raw.shiftId === undefined || raw.shiftId === null ? '' : String(raw.shiftId)
      normalized.attendance.push({
        id: id!, employeeId: employeeId!, date: date!, checkInAt: checkInAt ?? '', checkOutAt: checkOutAt ?? '', status,
        totalWorkingMinutes: totalWorkingMinutes ?? '', lateMinutes: lateMinutes ?? '0',
        createdAt: optionalText(raw.createdAt, 64, now) ?? now, updatedAt: optionalText(raw.updatedAt, 64, now) ?? now,
        shiftId: shiftIds.has(attendanceShiftId) ? attendanceShiftId : '', overtimeMinutes: overtimeMinutes ?? '0',
      })
      counts.attendance.valid += 1
    })
  }

  if (categorySet.has('leaves')) {
    if (!Array.isArray(data.leaves)) return { error: 'leaves must be an array.' }
    const list = data.leaves
    initCount('leaves', list.length)
    const seenIds = new Set<string>()
    list.forEach((raw, index) => {
      if (!isObject(raw)) { issue('leaves', index, '', 'Record must be an object.'); return }
      const id = boundedText(raw.id, 1, 64)
      const employeeId = boundedText(raw.employeeId, 1, 64)
      const type = String(raw.type ?? '')
      const startDate = typeof raw.startDate === 'string' && isValidDateKey(raw.startDate) ? raw.startDate : null
      const endDate = typeof raw.endDate === 'string' && isValidDateKey(raw.endDate) ? raw.endDate : null
      const reason = boundedText(raw.reason, 1, 1000)
      const status = raw.status === undefined ? 'pending' : String(raw.status)
      const problems: string[] = []
      if (!id) problems.push('Missing or invalid id.')
      else if (seenIds.has(id)) problems.push('Duplicate leave id in file.')
      if (!employeeId || !finalEmployeeNumbers.has(employeeId)) problems.push('Unknown employee reference.')
      if (!(LEAVE_TYPES as readonly string[]).includes(type)) problems.push('Unsupported leave type.')
      if (!startDate || !endDate || endDate < startDate) problems.push('Invalid leave dates.')
      if (!reason) problems.push('Reason is required.')
      if (!(LEAVE_STATUSES as readonly string[]).includes(status)) problems.push('Unsupported leave status.')
      if (problems.length) { issue('leaves', index, id ?? '', problems.join(' ')); counts.leaves.invalid += 1; return }
      seenIds.add(id!)
      normalized.leaves.push({
        id: id!, employeeId: employeeId!, type, startDate: startDate!, endDate: endDate!, reason: reason!, status,
        reviewedBy: optionalText(raw.reviewedBy, 64, '') ?? '', reviewedAt: isoOrEmpty(raw.reviewedAt) ?? '',
        rejectionReason: optionalText(raw.rejectionReason, 500, '') ?? '', createdAt: optionalText(raw.createdAt, 64, now) ?? now,
        updatedAt: optionalText(raw.updatedAt, 64, now) ?? now,
      })
      counts.leaves.valid += 1
    })
  }

  if (categorySet.has('holidays')) {
    if (!Array.isArray(data.holidays)) return { error: 'holidays must be an array.' }
    const list = data.holidays
    initCount('holidays', list.length)
    const seenIds = new Set<string>()
    const seenDates = new Set<string>()
    const existingDates = new Map(workforce.holidays.map((holiday) => [holiday.date, holiday.id]))
    list.forEach((raw, index) => {
      if (!isObject(raw)) { issue('holidays', index, '', 'Record must be an object.'); return }
      const id = boundedText(raw.id, 1, 64)
      const name = boundedText(raw.name, 2, 80)
      const date = typeof raw.date === 'string' && isValidDateKey(raw.date) ? raw.date : null
      const problems: string[] = []
      if (!id) problems.push('Missing or invalid id.')
      else if (seenIds.has(id)) problems.push('Duplicate holiday id in file.')
      if (!name) problems.push('Holiday name must be 2-80 characters.')
      if (!date) problems.push('Invalid holiday date.')
      else if (seenDates.has(date)) problems.push('Duplicate holiday date in file.')
      else if (mode === 'merge' && existingDates.has(date) && existingDates.get(date) !== id) problems.push('A holiday already exists on this date.')
      if (problems.length) { issue('holidays', index, id ?? '', problems.join(' ')); counts.holidays.invalid += 1; return }
      seenIds.add(id!)
      seenDates.add(date!)
      normalized.holidays.push({ id: id!, name: name!, date: date!, createdAt: optionalText(raw.createdAt, 64, now) ?? now, updatedAt: optionalText(raw.updatedAt, 64, now) ?? now })
      counts.holidays.valid += 1
    })
  }

  if (categorySet.has('settings')) {
    initCount('settings', 1)
    if (!isObject(data.settings)) {
      issue('settings', 0, 'settings', 'settings must be an object.')
      counts.settings.invalid += 1
    } else {
      const settingsError = validateSettingsObject(data.settings)
      if (settingsError) {
        issue('settings', 0, 'settings', settingsError)
        counts.settings.invalid += 1
      } else {
        normalized.settings = data.settings
        counts.settings.valid += 1
      }
    }
  }

  if (mode === 'replace') warnings.push('Replace mode permanently removes existing records in the selected categories before importing. Download a backup first.')
  const issueTotal = issues.length
  const preview: ImportPreview = {
    canImport: issueTotal === 0 && Object.values(counts).some((count) => count.valid > 0),
    categories,
    counts,
    issues: issues.slice(0, 100),
    issueTotal,
    warnings: Array.from(new Set(warnings)),
    newEmployees,
  }
  return { preview, normalized }
}

export async function applyImport(store: OperationalStore, mode: 'merge' | 'replace', categories: BackupCategory[], normalized: NormalizedImport) {
  const imported: Record<string, number> = {}
  const now = new Date().toISOString()
  if (categories.includes('shifts')) {
    imported.shifts = mode === 'replace'
      ? await store.replaceAll('Shifts', normalized.shifts)
      : await store.upsert('Shifts', normalized.shifts)
  }
  if (categories.includes('departments')) {
    imported.departments = mode === 'replace'
      ? await store.replaceAll('Departments', normalized.departments)
      : await store.upsert('Departments', normalized.departments)
  }
  if (categories.includes('employees')) {
    const existing = await store.list<EmployeeRow>('Employees')
    const byId = new Map(existing.map((employee) => [employee.id, employee]))
    const merged = normalized.employees.map((employee) => ({ ...employee, passwordHash: byId.get(employee.id)?.passwordHash ?? '', updatedAt: now }))
    if (mode === 'replace') {
      const importedIds = new Set(merged.map((employee) => employee.id))
      const keptAdmins = existing.filter((employee) => employee.role === 'admin' && !importedIds.has(employee.id))
      imported.employees = await store.replaceAll('Employees', [...merged, ...keptAdmins])
    } else {
      imported.employees = await store.upsert('Employees', merged)
    }
  }
  if (categories.includes('attendance')) {
    imported.attendance = mode === 'replace'
      ? await store.replaceAll('Attendance', normalized.attendance)
      : await store.upsert('Attendance', normalized.attendance)
  }
  if (categories.includes('leaves')) {
    imported.leaves = mode === 'replace'
      ? await store.replaceAll('Leaves', normalized.leaves)
      : await store.upsert('Leaves', normalized.leaves)
  }
  if (categories.includes('holidays')) {
    imported.holidays = mode === 'replace'
      ? await store.replaceAll('Holidays', normalized.holidays)
      : await store.upsert('Holidays', normalized.holidays)
  }
  if (categories.includes('settings') && normalized.settings) {
    const payload = mode === 'replace' ? { ...DEFAULT_SETTINGS, ...normalized.settings } : normalized.settings
    const result = await updateOperationalSettings(store, payload)
    if (result.error) throw new Error(result.error)
    imported.settings = 1
  }
  return imported
}

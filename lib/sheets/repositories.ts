import 'server-only'

import { appendValues, batchUpdateSpreadsheet, batchUpdateValues, createSheets, getSpreadsheetInfo, readValues, updateValues } from '@/lib/sheets/google'

export const CONTROL_TABLES = {
  Control: ['key', 'value', 'updatedAt'],
  Sessions: ['sessionHash', 'userId', 'role', 'expiresAt', 'createdAt', 'revokedAt'],
  LoginAttempts: ['id', 'emailHash', 'createdAt'],
} as const

export const OPERATIONAL_TABLES = {
  Employees: ['id', 'employeeId', 'fullName', 'email', 'passwordHash', 'phone', 'departmentId', 'designation', 'joiningDate', 'role', 'status', 'createdAt', 'updatedAt', 'shiftId'],
  Departments: ['id', 'name', 'description', 'status', 'createdAt', 'updatedAt', 'shiftId'],
  Shifts: ['id', 'name', 'startTime', 'endTime', 'workingDays', 'earlyCheckInMinutes', 'lateAfterMinutes', 'graceMinutes', 'checkInWindowMinutes', 'checkOutCutoffMinutes', 'halfDayThresholdMinutes', 'status', 'createdAt', 'updatedAt'],
  Attendance: ['id', 'employeeId', 'date', 'checkInAt', 'checkOutAt', 'status', 'totalWorkingMinutes', 'lateMinutes', 'createdAt', 'updatedAt', 'shiftId', 'overtimeMinutes'],
  Leaves: ['id', 'employeeId', 'type', 'startDate', 'endDate', 'reason', 'status', 'reviewedBy', 'reviewedAt', 'rejectionReason', 'createdAt', 'updatedAt'],
  Holidays: ['id', 'name', 'date', 'createdAt', 'updatedAt'],
  Settings: ['key', 'value', 'updatedAt'],
  AuditLogs: ['id', 'userId', 'userRole', 'action', 'recordId', 'timestamp', 'summary'],
} as const

const controlId = () => {
  const id = process.env.GOOGLE_CONTROL_SPREADSHEET_ID?.trim()
  if (!id) throw new Error('The fixed control spreadsheet is not configured.')
  return id
}

function columnsFor(header: readonly string[]) {
  return `A1:${columnName(header.length - 1)}1`
}

const initializedControlSheets = new Map<string, Promise<void>>()

async function ensureTableHeaders(spreadsheetId: string, tables: Record<string, readonly string[]>) {
  await createSheets(spreadsheetId, Object.keys(tables))
  for (const [title, header] of Object.entries(tables)) {
    const current = await readValues(spreadsheetId, `${title}!A1:Z1`)
    if (current.length === 0 || current[0].every((cell) => cell === '' || cell == null)) {
      await updateValues(spreadsheetId, `${title}!${columnsFor(header)}`, [[...header]] )
      continue
    }
    const existing = (current[0] ?? []).map((cell) => cell == null ? '' : String(cell))
    while (existing.length && existing[existing.length - 1] === '') existing.pop()
    if (existing.length === header.length && existing.every((name, index) => name === header[index])) continue
    // Existing workspaces from earlier versions can be upgraded safely when new columns were appended.
    if (existing.length < header.length && existing.every((name, index) => name === header[index])) {
      const startColumn = columnName(existing.length)
      const endColumn = columnName(header.length - 1)
      await updateValues(spreadsheetId, `${title}!${startColumn}1:${endColumn}1`, [header.slice(existing.length)])
      continue
    }
    throw new Error(`The ${title} tab has an unexpected column structure. Existing data was left unchanged.`)
  }
}

export async function initializeControlTables() {
  const id = controlId()
  const existing = initializedControlSheets.get(id)
  if (existing) return existing
  const initialization = ensureTableHeaders(id, CONTROL_TABLES)
  initializedControlSheets.set(id, initialization)
  try {
    await initialization
  } catch (error) {
    initializedControlSheets.delete(id)
    throw error
  }
}

const initializedOperationalSheets = new Map<string, Promise<void>>()

export async function initializeOperationalTables(spreadsheetId: string) {
  const existing = initializedOperationalSheets.get(spreadsheetId)
  if (existing) return existing
  const initialization = ensureTableHeaders(spreadsheetId, OPERATIONAL_TABLES)
  initializedOperationalSheets.set(spreadsheetId, initialization)
  try {
    await initialization
  } catch (error) {
    initializedOperationalSheets.delete(spreadsheetId)
    throw error
  }
}

export async function getControlValue(key: string) {
  const rows = await readValues(controlId(), 'Control!A:C')
  const match = rows.slice(1).find((row) => row[0] === key)
  return match?.[1] == null ? null : String(match[1])
}

export async function getControlValues(keys: readonly string[]) {
  const rows = await readValues(controlId(), 'Control!A:C')
  const values = new Map<string, string>()
  rows.slice(1).forEach((row) => {
    if (row[0] != null && row[0] !== '') values.set(String(row[0]), row[1] == null ? '' : String(row[1]))
  })
  return Object.fromEntries(keys.map((key) => [key, values.get(key) ?? null])) as Record<string, string | null>
}

export async function setControlValue(key: string, value: string) {
  const id = controlId()
  await initializeControlTables()
  const rows = await readValues(id, 'Control!A:C')
  const index = rows.findIndex((row, rowIndex) => rowIndex > 0 && row[0] === key)
  const updatedAt = new Date().toISOString()
  if (index > 0) {
    await updateValues(id, `Control!A${index + 1}:C${index + 1}`, [[key, value, updatedAt]])
    return
  }
  await appendValues(id, 'Control!A:C', [[key, value, updatedAt]])
}

export async function setControlValues(entries: Record<string, string>) {
  const pairs = Object.entries(entries)
  if (!pairs.length) return
  const id = controlId()
  await initializeControlTables()
  const rows = await readValues(id, 'Control!A:C')
  const rowByKey = new Map<string, number>()
  rows.forEach((row, index) => {
    if (index > 0 && row[0] != null && row[0] !== '') rowByKey.set(String(row[0]), index + 1)
  })
  const updatedAt = new Date().toISOString()
  const updates: Array<{ range: string; values: unknown[][] }> = []
  const appends: unknown[][] = []
  for (const [key, value] of pairs) {
    const rowNumber = rowByKey.get(key)
    if (rowNumber) updates.push({ range: `Control!A${rowNumber}:C${rowNumber}`, values: [[key, value, updatedAt]] })
    else appends.push([key, value, updatedAt])
  }
  if (updates.length) await batchUpdateValues(id, updates)
  if (appends.length) await appendValues(id, 'Control!A:C', appends)
}

export async function getActiveSpreadsheetId() {
  const value = await getControlValue('activeOperationalSpreadsheetId')
  if (!value || !/^[A-Za-z0-9_-]{15,}$/.test(value)) throw new Error('An operational spreadsheet has not been connected.')
  return value
}

export type SheetRecord = Record<string, string>

export async function listRecords<T extends SheetRecord>(spreadsheetId: string, table: keyof typeof OPERATIONAL_TABLES | keyof typeof CONTROL_TABLES): Promise<T[]> {
  const rows = await readValues(spreadsheetId, `${table}!A:Z`)
  if (rows.length < 2) return []
  const headers = rows[0].map(String)
  return rows.slice(1).filter((row) => row.some((cell) => cell !== '' && cell != null)).map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] == null ? '' : String(row[index])])) as T)
}

export async function appendRecord(spreadsheetId: string, table: keyof typeof OPERATIONAL_TABLES | keyof typeof CONTROL_TABLES, record: Record<string, unknown>) {
  const headers = (OPERATIONAL_TABLES as Record<string, readonly string[]>)[table] ?? (CONTROL_TABLES as Record<string, readonly string[]>)[table]
  if (!headers) throw new Error('Unsupported data table.')
  const row = headers.map((header) => record[header] ?? '')
  await appendValues(spreadsheetId, `${table}!A:${columnName(headers.length - 1)}`, [row])
}

function columnName(index: number) {
  let value = index + 1
  let result = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    result = String.fromCharCode(65 + remainder) + result
    value = Math.floor((value - 1) / 26)
  }
  return result
}

export async function updateRecordById(spreadsheetId: string, table: keyof typeof OPERATIONAL_TABLES | keyof typeof CONTROL_TABLES, id: string, patch: Record<string, unknown>) {
  const headers = (OPERATIONAL_TABLES as Record<string, readonly string[]>)[table] ?? (CONTROL_TABLES as Record<string, readonly string[]>)[table]
  if (!headers) throw new Error('Unsupported data table.')
  const rows = await readValues(spreadsheetId, `${table}!A:Z`)
  const idColumn = rows[0]?.indexOf('id') ?? -1
  if (idColumn < 0) throw new Error('The target sheet does not contain record IDs.')
  const dataOffset = rows.slice(1).findIndex((row) => String(row[idColumn] ?? '') === id)
  if (dataOffset < 0) return false
  const rowNumber = dataOffset + 2
  const updates = Object.entries(patch).map(([key, value]) => {
    const column = headers.indexOf(key)
    if (column < 0) throw new Error('The update contains an unsupported field.')
    return { range: `${table}!${columnName(column)}${rowNumber}`, values: [[value ?? '']] }
  })
  if (updates.length) await batchUpdateValues(spreadsheetId, updates)
  return true
}

export async function deleteRecordById(spreadsheetId: string, table: keyof typeof OPERATIONAL_TABLES | keyof typeof CONTROL_TABLES, id: string) {
  const headers = (OPERATIONAL_TABLES as Record<string, readonly string[]>)[table] ?? (CONTROL_TABLES as Record<string, readonly string[]>)[table]
  if (!headers || !headers.includes('id')) throw new Error('This data table does not support row removal.')
  const rows = await readValues(spreadsheetId, `${table}!A:Z`)
  const idColumn = rows[0]?.indexOf('id') ?? -1
  if (idColumn < 0) throw new Error('The target sheet does not contain record IDs.')
  const dataOffset = rows.slice(1).findIndex((row) => String(row[idColumn] ?? '') === id)
  if (dataOffset < 0) return false
  const rowNumber = dataOffset + 2
  const info = await getSpreadsheetInfo(spreadsheetId)
  const sheetId = (info.sheets ?? []).find((sheet) => sheet.properties?.title === table)?.properties?.sheetId
  if (sheetId === undefined) throw new Error('The target tab could not be found.')
  await batchUpdateSpreadsheet(spreadsheetId, [{ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: rowNumber - 1, endIndex: rowNumber } } }])
  return true
}

export async function upsertRecords(spreadsheetId: string, table: keyof typeof OPERATIONAL_TABLES, records: Record<string, unknown>[]) {
  if (!records.length) return 0
  const headers: readonly string[] = OPERATIONAL_TABLES[table]
  const rows = await readValues(spreadsheetId, `${table}!A:Z`)
  const currentHeaders = rows[0]?.map((value) => String(value ?? '')) ?? []
  if (headers.some((name, index) => currentHeaders[index] !== name)) throw new Error(`The ${table} tab has an unexpected column structure.`)
  const keyHeader = headers.includes('id') ? 'id' : headers.includes('key') ? 'key' : null
  if (!keyHeader) throw new Error('Unsupported record key.')
  const keyIndex = headers.indexOf(keyHeader)
  const rowByKey = new Map<string, number>()
  rows.slice(1).forEach((row, index) => {
    const key = row[keyIndex] == null ? '' : String(row[keyIndex])
    if (key) rowByKey.set(key, index + 2)
  })
  const lastColumn = columnName(headers.length - 1)
  const updates: Array<{ range: string; values: unknown[][] }> = []
  const appends: unknown[][] = []
  for (const record of records) {
    const key = record[keyHeader] == null ? '' : String(record[keyHeader])
    if (!key) throw new Error('Every record needs a primary key.')
    const values = headers.map((header) => record[header] ?? '')
    const rowNumber = rowByKey.get(key)
    if (rowNumber) updates.push({ range: `${table}!A${rowNumber}:${lastColumn}${rowNumber}`, values: [values] })
    else {
      appends.push(values)
      rowByKey.set(key, -1)
    }
  }
  if (updates.length) await batchUpdateValues(spreadsheetId, updates)
  if (appends.length) await appendValues(spreadsheetId, `${table}!A:${lastColumn}`, appends)
  return records.length
}

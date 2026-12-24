import 'server-only'

import type { Pool, RowDataPacket } from 'mysql2/promise'
import { OPERATIONAL_TABLES } from '@/lib/sheets/repositories'

export type OperationalTableName = keyof typeof OPERATIONAL_TABLES

type TableSpec = {
  name: string
  primaryKey: string
  columns: readonly string[]
  indexes: readonly (readonly string[])[]
}

const TABLE_NAMES: Record<OperationalTableName, string> = {
  Employees: 'daymark_employees',
  Departments: 'daymark_departments',
  Shifts: 'daymark_shifts',
  Attendance: 'daymark_attendance',
  Leaves: 'daymark_leaves',
  Holidays: 'daymark_holidays',
  Settings: 'daymark_settings',
  AuditLogs: 'daymark_audit_logs',
}

const TABLE_INDEXES: Record<OperationalTableName, readonly (readonly string[])[]> = {
  Employees: [['email'], ['employeeId']],
  Departments: [['name']],
  Shifts: [['name']],
  Attendance: [['employeeId', 'date']],
  Leaves: [['employeeId', 'status']],
  Holidays: [['date']],
  Settings: [],
  AuditLogs: [['timestamp']],
}

const TEXT_COLUMNS = new Set(['description', 'reason', 'rejectionReason', 'summary', 'value'])

const COLUMN_LENGTHS: Record<string, number> = {
  id: 64,
  employeeId: 64,
  email: 320,
  phone: 64,
  departmentId: 64,
  shiftId: 64,
  name: 120,
  startTime: 5,
  endTime: 5,
  workingDays: 32,
  joiningDate: 10,
  date: 10,
  startDate: 10,
  endDate: 10,
  type: 32,
  role: 32,
  status: 32,
  reviewedBy: 64,
  reviewedAt: 64,
  createdAt: 64,
  updatedAt: 64,
  checkInAt: 64,
  checkOutAt: 64,
  timestamp: 64,
  key: 128,
}

export const MYSQL_TABLE_SPECS: Record<OperationalTableName, TableSpec> = {
  Employees: { name: TABLE_NAMES.Employees, primaryKey: 'id', columns: OPERATIONAL_TABLES.Employees, indexes: TABLE_INDEXES.Employees },
  Departments: { name: TABLE_NAMES.Departments, primaryKey: 'id', columns: OPERATIONAL_TABLES.Departments, indexes: TABLE_INDEXES.Departments },
  Shifts: { name: TABLE_NAMES.Shifts, primaryKey: 'id', columns: OPERATIONAL_TABLES.Shifts, indexes: TABLE_INDEXES.Shifts },
  Attendance: { name: TABLE_NAMES.Attendance, primaryKey: 'id', columns: OPERATIONAL_TABLES.Attendance, indexes: TABLE_INDEXES.Attendance },
  Leaves: { name: TABLE_NAMES.Leaves, primaryKey: 'id', columns: OPERATIONAL_TABLES.Leaves, indexes: TABLE_INDEXES.Leaves },
  Holidays: { name: TABLE_NAMES.Holidays, primaryKey: 'id', columns: OPERATIONAL_TABLES.Holidays, indexes: TABLE_INDEXES.Holidays },
  Settings: { name: TABLE_NAMES.Settings, primaryKey: 'key', columns: OPERATIONAL_TABLES.Settings, indexes: TABLE_INDEXES.Settings },
  AuditLogs: { name: TABLE_NAMES.AuditLogs, primaryKey: 'id', columns: OPERATIONAL_TABLES.AuditLogs, indexes: TABLE_INDEXES.AuditLogs },
}

function columnDefinition(column: string) {
  if (TEXT_COLUMNS.has(column)) return `\`${column}\` TEXT NULL`
  return `\`${column}\` VARCHAR(${COLUMN_LENGTHS[column] ?? 255}) NOT NULL DEFAULT ''`
}

function createTableSql(spec: TableSpec) {
  const definitions = spec.columns.map(columnDefinition)
  definitions.push(`PRIMARY KEY (\`${spec.primaryKey}\`)`)
  spec.indexes.forEach((columns, index) => {
    definitions.push(`KEY \`idx_${spec.name}_${index + 1}\` (${columns.map((column) => `\`${column}\``).join(', ')})`)
  })
  return `CREATE TABLE IF NOT EXISTS \`${spec.name}\` (${definitions.join(', ')}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
}

export async function initializeMysqlTables(pool: Pool) {
  for (const spec of Object.values(MYSQL_TABLE_SPECS)) {
    await pool.query(createTableSql(spec))
    const [existingRows] = await pool.query<RowDataPacket[]>(
      'SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
      [spec.name],
    )
    const existing = new Set(existingRows.map((row) => String(row.name ?? row.COLUMN_NAME ?? '')))
    for (const column of spec.columns) {
      if (!existing.has(column)) await pool.query(`ALTER TABLE \`${spec.name}\` ADD COLUMN ${columnDefinition(column)}`)
    }
  }
}

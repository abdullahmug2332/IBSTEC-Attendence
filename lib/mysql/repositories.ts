import 'server-only'

import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import type { SheetRecord } from '@/lib/sheets/repositories'
import type { MysqlConnectionConfig } from '@/lib/storage/types'
import { getMysqlPool } from './client'
import { MYSQL_TABLE_SPECS, type OperationalTableName } from './schema'

function specFor(table: OperationalTableName) {
  const spec = MYSQL_TABLE_SPECS[table]
  if (!spec) throw new Error('Unsupported data table.')
  return spec
}

function displayValue(value: unknown) {
  return value == null ? '' : String(value)
}

export async function listMysqlRecords<T extends SheetRecord>(config: MysqlConnectionConfig, table: OperationalTableName): Promise<T[]> {
  const spec = specFor(table)
  const pool = getMysqlPool(config)
  const [rows] = await pool.query(`SELECT * FROM \`${spec.name}\``)
  return (rows as RowDataPacket[]).map((row) => Object.fromEntries(
    spec.columns.map((column) => [column, displayValue(row[column])]),
  ) as T)
}

export async function appendMysqlRecord(config: MysqlConnectionConfig, table: OperationalTableName, record: Record<string, unknown>) {
  const spec = specFor(table)
  const pool = getMysqlPool(config)
  const columns = spec.columns
  const sql = `INSERT INTO \`${spec.name}\` (${columns.map((column) => `\`${column}\``).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
  await pool.execute(sql, columns.map((column) => displayValue(record[column])))
}

export async function updateMysqlRecordById(config: MysqlConnectionConfig, table: OperationalTableName, id: string, patch: Record<string, unknown>) {
  const spec = specFor(table)
  const pool = getMysqlPool(config)
  const entries = Object.entries(patch)
  if (entries.some(([key]) => key === spec.primaryKey || !spec.columns.includes(key))) throw new Error('The update contains an unsupported field.')
  if (!entries.length) {
    const [rows] = await pool.query(`SELECT 1 FROM \`${spec.name}\` WHERE \`${spec.primaryKey}\` = ? LIMIT 1`, [id])
    return (rows as RowDataPacket[]).length > 0
  }
  const assignments = entries.map(([key]) => `\`${key}\` = ?`).join(', ')
  const [result] = await pool.execute(
    `UPDATE \`${spec.name}\` SET ${assignments} WHERE \`${spec.primaryKey}\` = ?`,
    [...entries.map(([, value]) => displayValue(value)), id],
  )
  if ((result as ResultSetHeader).affectedRows > 0) return true
  const [rows] = await pool.query(`SELECT 1 FROM \`${spec.name}\` WHERE \`${spec.primaryKey}\` = ? LIMIT 1`, [id])
  return (rows as RowDataPacket[]).length > 0
}

export async function deleteMysqlRecordById(config: MysqlConnectionConfig, table: OperationalTableName, id: string) {
  const spec = specFor(table)
  const pool = getMysqlPool(config)
  const [result] = await pool.execute(`DELETE FROM \`${spec.name}\` WHERE \`${spec.primaryKey}\` = ?`, [id])
  if ((result as ResultSetHeader).affectedRows > 0) return true
  return false
}

export async function replaceMysqlTable(config: MysqlConnectionConfig, table: OperationalTableName, records: Record<string, unknown>[]) {
  const spec = specFor(table)
  const pool = getMysqlPool(config)
  await pool.query(`DELETE FROM \`${spec.name}\``)
  if (!records.length) return 0
  return upsertMysqlRecords(config, table, records)
}

export async function upsertMysqlRecords(config: MysqlConnectionConfig, table: OperationalTableName, records: Record<string, unknown>[]) {
  if (!records.length) return 0
  const spec = specFor(table)
  const pool = getMysqlPool(config)
  const columns = spec.columns
  const values = records.map((record) => columns.map((column) => displayValue(record[column])))
  const updates = columns.filter((column) => column !== spec.primaryKey).map((column) => `\`${column}\` = VALUES(\`${column}\`)`).join(', ')
  const sql = `INSERT INTO \`${spec.name}\` (${columns.map((column) => `\`${column}\``).join(', ')}) VALUES ? ON DUPLICATE KEY UPDATE ${updates}`
  await pool.query(sql, [values])
  return records.length
}

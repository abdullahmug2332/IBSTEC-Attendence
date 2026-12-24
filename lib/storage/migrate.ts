import 'server-only'

import { initializeOperationalTables, listRecords, OPERATIONAL_TABLES, upsertRecords, type SheetRecord } from '@/lib/sheets/repositories'
import { getMysqlPool } from '@/lib/mysql/client'
import { listMysqlRecords, upsertMysqlRecords } from '@/lib/mysql/repositories'
import { initializeMysqlTables, type OperationalTableName } from '@/lib/mysql/schema'
import type { MysqlConnectionConfig } from './types'

export type MigrationSummary = Record<OperationalTableName, number>

const OPERATIONAL_TABLE_NAMES = Object.keys(OPERATIONAL_TABLES) as OperationalTableName[]

function emptySummary(): MigrationSummary {
  return Object.fromEntries(OPERATIONAL_TABLE_NAMES.map((table) => [table, 0])) as MigrationSummary
}

export async function copySheetsToMysql(spreadsheetId: string, config: MysqlConnectionConfig) {
  await initializeOperationalTables(spreadsheetId)
  const pool = getMysqlPool(config)
  await initializeMysqlTables(pool)
  const summary = emptySummary()
  for (const table of OPERATIONAL_TABLE_NAMES) {
    const records = await listRecords<SheetRecord>(spreadsheetId, table)
    summary[table] = await upsertMysqlRecords(config, table, records)
  }
  return summary
}

export async function copyMysqlToMysql(source: MysqlConnectionConfig, target: MysqlConnectionConfig) {
  await initializeMysqlTables(getMysqlPool(target))
  const summary = emptySummary()
  for (const table of OPERATIONAL_TABLE_NAMES) {
    const records = await listMysqlRecords<SheetRecord>(source, table)
    summary[table] = await upsertMysqlRecords(target, table, records)
  }
  return summary
}

export async function copyMysqlToSheets(config: MysqlConnectionConfig, spreadsheetId: string) {
  await initializeOperationalTables(spreadsheetId)
  const summary = emptySummary()
  for (const table of OPERATIONAL_TABLE_NAMES) {
    const records = await listMysqlRecords<SheetRecord>(config, table)
    summary[table] = await upsertRecords(spreadsheetId, table, records)
  }
  return summary
}

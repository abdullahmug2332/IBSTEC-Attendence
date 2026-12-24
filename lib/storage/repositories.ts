import 'server-only'

import {
  appendRecord as appendSheetRecord,
  deleteRecordById as deleteSheetRecordById,
  getActiveSpreadsheetId,
  initializeOperationalTables,
  listRecords as listSheetRecords,
  OPERATIONAL_TABLES,
  updateRecordById as updateSheetRecordById,
  upsertRecords,
  type SheetRecord,
} from '@/lib/sheets/repositories'
import { clearValues, updateValues } from '@/lib/sheets/google'
import { appendMysqlRecord, deleteMysqlRecordById, listMysqlRecords, replaceMysqlTable, updateMysqlRecordById, upsertMysqlRecords } from '@/lib/mysql/repositories'
import type { OperationalTableName } from '@/lib/mysql/schema'
import { mysqlConnectionFromSettings, readStorageSettings } from './config'
import type { StorageBackend } from './types'

export type OperationalStore = {
  backend: StorageBackend
  sourceKey: string
  list<T extends SheetRecord>(table: OperationalTableName): Promise<T[]>
  append(table: OperationalTableName, record: Record<string, unknown>): Promise<void>
  update(table: OperationalTableName, id: string, patch: Record<string, unknown>): Promise<boolean>
  remove(table: OperationalTableName, id: string): Promise<boolean>
  upsert(table: OperationalTableName, records: Record<string, unknown>[]): Promise<number>
  replaceAll(table: OperationalTableName, records: Record<string, unknown>[]): Promise<number>
}

function sheetColumnName(index: number) {
  let value = index + 1
  let result = ''
  while (value > 0) {
    const remainder = (value - 1) % 26
    result = String.fromCharCode(65 + remainder) + result
    value = Math.floor((value - 1) / 26)
  }
  return result
}

async function replaceSheetTable(spreadsheetId: string, table: OperationalTableName, records: Record<string, unknown>[]) {
  await initializeOperationalTables(spreadsheetId)
  const headers: readonly string[] = OPERATIONAL_TABLES[table]
  const lastColumn = sheetColumnName(headers.length - 1)
  await clearValues(spreadsheetId, `${table}!A:Z`)
  const rows = [Array.from(headers), ...records.map((record) => headers.map((header) => record[header] ?? ''))]
  await updateValues(spreadsheetId, `${table}!A1:${lastColumn}${rows.length}`, rows)
  return records.length
}

export async function getOperationalStore(): Promise<OperationalStore> {
  const settings = await readStorageSettings()
  if (settings.backend === 'mysql') {
    const config = mysqlConnectionFromSettings(settings)
    return {
      backend: 'mysql',
      sourceKey: `mysql:${config.host}:${config.port}:${config.database}:${config.user}`,
      list: (table) => listMysqlRecords(config, table),
      append: (table, record) => appendMysqlRecord(config, table, record),
      update: (table, id, patch) => updateMysqlRecordById(config, table, id, patch),
      remove: (table, id) => deleteMysqlRecordById(config, table, id),
      upsert: (table, records) => upsertMysqlRecords(config, table, records),
      replaceAll: (table, records) => replaceMysqlTable(config, table, records),
    }
  }
  const spreadsheetId = await getActiveSpreadsheetId()
  const ensureSchema = () => initializeOperationalTables(spreadsheetId)
  return {
    backend: 'sheets',
    sourceKey: `sheets:${spreadsheetId}`,
    list: async (table) => { await ensureSchema(); return listSheetRecords(spreadsheetId, table) },
    append: async (table, record) => { await ensureSchema(); return appendSheetRecord(spreadsheetId, table, record) },
    update: async (table, id, patch) => { await ensureSchema(); return updateSheetRecordById(spreadsheetId, table, id, patch) },
    remove: async (table, id) => { await ensureSchema(); return deleteSheetRecordById(spreadsheetId, table, id) },
    upsert: async (table, records) => { await ensureSchema(); return upsertRecords(spreadsheetId, table, records) },
    replaceAll: (table, records) => replaceSheetTable(spreadsheetId, table, records),
  }
}

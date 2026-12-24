import 'server-only'

import {
  appendRecord as appendSheetRecord,
  getActiveSpreadsheetId,
  listRecords as listSheetRecords,
  updateRecordById as updateSheetRecordById,
  type SheetRecord,
} from '@/lib/sheets/repositories'
import { appendMysqlRecord, listMysqlRecords, updateMysqlRecordById } from '@/lib/mysql/repositories'
import type { OperationalTableName } from '@/lib/mysql/schema'
import { mysqlConnectionFromSettings, readStorageSettings } from './config'
import type { StorageBackend } from './types'

export type OperationalStore = {
  backend: StorageBackend
  sourceKey: string
  list<T extends SheetRecord>(table: OperationalTableName): Promise<T[]>
  append(table: OperationalTableName, record: Record<string, unknown>): Promise<void>
  update(table: OperationalTableName, id: string, patch: Record<string, unknown>): Promise<boolean>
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
    }
  }
  const spreadsheetId = await getActiveSpreadsheetId()
  return {
    backend: 'sheets',
    sourceKey: `sheets:${spreadsheetId}`,
    list: (table) => listSheetRecords(spreadsheetId, table),
    append: (table, record) => appendSheetRecord(spreadsheetId, table, record),
    update: (table, id, patch) => updateSheetRecordById(spreadsheetId, table, id, patch),
  }
}

import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, hasUnsupportedKeys, json, readJsonBody, sameOrigin, stringField } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { getSpreadsheetInfo, readValues, spreadsheetIdFromUrl } from '@/lib/sheets/google'
import {
  getActiveSpreadsheetId, initializeOperationalTables, listRecords, OPERATIONAL_TABLES, setControlValue, upsertRecords,
} from '@/lib/sheets/repositories'
import { readStorageSettings } from '@/lib/storage/config'
import { getOperationalStore } from '@/lib/storage/repositories'
import type { EmployeeRow } from '@/lib/workforce'
import type { OperationalTableName } from '@/lib/mysql/schema'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type TabStatus = { title: string; required: boolean; present: boolean; structureOk: boolean | null; expected: readonly string[]; actual: string[] }

const TABLE_NAMES = Object.keys(OPERATIONAL_TABLES) as OperationalTableName[]

async function inspectSpreadsheet(spreadsheetId: string) {
  const info = await getSpreadsheetInfo(spreadsheetId)
  const existingTitles = new Set((info.sheets ?? []).map((sheet) => sheet.properties?.title).filter(Boolean) as string[])
  const tabs: TabStatus[] = []
  for (const table of TABLE_NAMES) {
    const expected = OPERATIONAL_TABLES[table]
    const present = existingTitles.has(table)
    if (!present) {
      tabs.push({ title: table, required: true, present: false, structureOk: null, expected, actual: [] })
      continue
    }
    const headerRows = await readValues(spreadsheetId, `${table}!A1:Z1`)
    const actual = (headerRows[0] ?? []).map((cell) => String(cell ?? ''))
    while (actual.length && actual[actual.length - 1] === '') actual.pop()
    // Older workspaces are valid when their headers are a prefix of the current columns; missing columns are added automatically.
    const structureOk = actual.length > 0 && actual.length <= expected.length && actual.every((name, index) => name === expected[index])
    tabs.push({ title: table, required: true, present: true, structureOk, expected, actual })
  }
  return { id: spreadsheetId, title: info.properties?.title ?? 'Untitled spreadsheet', tabs }
}

async function activeSpreadsheetState() {
  try {
    const id = await getActiveSpreadsheetId()
    const inspect = await inspectSpreadsheet(id)
    const store = await getOperationalStore()
    let counts: Record<string, number> = {}
    try {
      const entries = await Promise.all(TABLE_NAMES.map(async (table) => [table, (await store.list(table)).length] as const))
      counts = Object.fromEntries(entries)
    } catch { /* Counts are informational only. */ }
    return {
      connected: true as const,
      spreadsheet: { ...inspect, url: `https://docs.google.com/spreadsheets/d/${id}/edit` },
      counts,
      valid: inspect.tabs.every((tab) => tab.present && tab.structureOk),
    }
  } catch {
    return { connected: false as const, spreadsheet: null, counts: {}, valid: false }
  }
}

export async function GET() {
  try {
    await requireRole('admin')
    const [storage, state] = await Promise.all([readStorageSettings(), activeSpreadsheetState()])
    return json({ backend: storage.backend, ...state })
  } catch (error) {
    return errorResponse(error, 'Database status could not be loaded.')
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { body, response } = await readJsonBody(request, 'Request is too large.', 'Enter a valid spreadsheet action.', 8_192)
    if (response) return response
    const input = body!
    if (hasUnsupportedKeys(input, ['action', 'url', 'copyData'])) return json({ error: 'The request contains unsupported fields.' }, 400)
    const action = String(input.action ?? '')
    if (action !== 'test' && action !== 'switch') return json({ error: 'Choose a supported database action.' }, 400)
    const url = stringField(input, 'url', 500)
    if (!url) return json({ error: 'Enter a Google Sheets URL.' }, 400)
    let spreadsheetId: string
    try { spreadsheetId = spreadsheetIdFromUrl(url) } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Enter a valid Google Sheets URL.' }, 400)
    }

    if (action === 'test') {
      try {
        const inspect = await inspectSpreadsheet(spreadsheetId)
        return json({ ok: true, spreadsheet: inspect, readyToUse: inspect.tabs.every((tab) => tab.present && tab.structureOk) })
      } catch {
        return json({ error: 'The service account cannot access this spreadsheet, or it does not exist. Share it with the service account email and try again.' }, 400)
      }
    }

    const copyData = input.copyData === true
    const store = await getOperationalStore()
    let currentId = ''
    try { currentId = await getActiveSpreadsheetId() } catch { /* No active sheet yet. */ }
    let targetInfo: Awaited<ReturnType<typeof inspectSpreadsheet>>
    try {
      targetInfo = await inspectSpreadsheet(spreadsheetId)
    } catch {
      return json({ error: 'The service account cannot access this spreadsheet, or it does not exist. Share it with the service account email and try again.' }, 400)
    }
    const brokenTabs = targetInfo.tabs.filter((tab) => tab.present && tab.structureOk === false)
    if (brokenTabs.length) {
      return json({ error: `These tabs have an unexpected column structure and were left unchanged: ${brokenTabs.map((tab) => tab.title).join(', ')}.` }, 409)
    }
    try {
      await initializeOperationalTables(spreadsheetId)
    } catch {
      return json({ error: 'The spreadsheet tabs could not be prepared. Check the column headers and try again.' }, 409)
    }

    let copied: Record<string, number> = {}
    if (copyData && currentId !== spreadsheetId) {
      for (const table of TABLE_NAMES) {
        const records = await store.list(table)
        if (records.length) await upsertRecords(spreadsheetId, table, records)
        copied[table] = records.length
      }
    }
    const employees = await listRecords<EmployeeRow>(spreadsheetId, 'Employees')
    const actorRecord = employees.find((employee) => employee.id === actor.id && employee.role === 'admin' && employee.status.toLowerCase() === 'active')
    if (!actorRecord) {
      return json({ error: 'The target spreadsheet does not contain your active administrator account. Enable copying current data or import a backup that includes your account before switching.' }, 409)
    }
    if (currentId !== spreadsheetId) await setControlValue('activeOperationalSpreadsheetId', spreadsheetId)
    const auditStore = await getOperationalStore()
    const auditRecorded = await recordAudit(auditStore, actor, 'database.switch', spreadsheetId, `Switched operational spreadsheet to "${targetInfo.title}" (${spreadsheetId}). Copied existing data: ${copyData ? 'yes' : 'no'}.`)
    return json({ ok: true, message: `The active spreadsheet is now "${targetInfo.title}".${copyData ? ' Existing records were copied.' : ''}`, copied, auditRecorded, state: await activeSpreadsheetState() })
  } catch (error) {
    return errorResponse(error, 'The spreadsheet could not be updated. Check the connection and try again.')
  }
}

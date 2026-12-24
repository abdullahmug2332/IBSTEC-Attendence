import { NextRequest, NextResponse } from 'next/server'
import { AuthorizationError, requireRole } from '@/lib/auth/authorization'
import { getMysqlPool, MysqlConnectionError, mysqlErrorMessage, testMysqlConnection } from '@/lib/mysql/client'
import { listMysqlRecords } from '@/lib/mysql/repositories'
import { initializeMysqlTables } from '@/lib/mysql/schema'
import { getActiveSpreadsheetId, listRecords, type SheetRecord } from '@/lib/sheets/repositories'
import {
  mysqlConnectionFromSettings,
  readStorageSettings,
  saveMysqlCredentials,
  setActiveStorageBackend,
  StorageConfigurationError,
} from '@/lib/storage/config'
import { copyMysqlToMysql, copyMysqlToSheets, copySheetsToMysql, type MigrationSummary } from '@/lib/storage/migrate'
import { parseMysqlConfigInput, StorageInputError } from '@/lib/storage/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type EmployeeSecurityRow = SheetRecord & { role: string; status: string }
type StorageAction = 'test' | 'switch-mysql' | 'switch-sheets'

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store, max-age=0' } })
}

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

function validAction(value: unknown): value is StorageAction {
  return value === 'test' || value === 'switch-mysql' || value === 'switch-sheets'
}

function hasActiveAdministrator(employees: EmployeeSecurityRow[]) {
  return employees.some((employee) => employee.role === 'admin' && employee.status.toLowerCase() === 'active')
}

function totalCopied(summary: MigrationSummary) {
  return Object.values(summary).reduce((total, count) => total + count, 0)
}

async function adminStorageState() {
  const settings = await readStorageSettings()
  let sheetsConnected = false
  try {
    await getActiveSpreadsheetId()
    sheetsConnected = true
  } catch { /* No operational spreadsheet is connected yet. */ }
  return {
    backend: settings.backend,
    sheetsConnected,
    mysql: {
      host: settings.mysql.host,
      port: settings.mysql.port,
      portValid: settings.mysql.portValid,
      user: settings.mysql.user,
      database: settings.mysql.database,
      ssl: settings.mysql.ssl,
      hasPassword: settings.mysql.passwordStored,
      passwordReadable: settings.mysql.passwordReadable,
    },
  }
}

export async function GET() {
  try {
    await requireRole('admin')
    return json(await adminStorageState())
  } catch (error) {
    if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
    return json({ error: 'Storage settings could not be loaded.' }, 503)
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  if (Number(request.headers.get('content-length') ?? 0) > 16_384) return json({ error: 'Request is too large.' }, 413)
  try {
    await requireRole('admin')
    let body: unknown
    try { body = await request.json() } catch { return json({ error: 'Enter valid storage settings.' }, 400) }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Enter valid storage settings.' }, 400)
    const input = body as Record<string, unknown>
    if (!validAction(input.action)) return json({ error: 'Choose a supported storage action.' }, 400)
    const action = input.action
    const allowedKeys = action === 'switch-sheets'
      ? ['action']
      : ['action', 'host', 'port', 'user', 'password', 'database', 'ssl']
    if (Object.keys(input).some((key) => !allowedKeys.includes(key))) return json({ error: 'The request contains unsupported fields.' }, 400)

    const settings = await readStorageSettings()

    if (action === 'switch-sheets') {
      if (settings.backend === 'sheets') return json({ ok: true, message: 'Google Sheets is already the active data source.', state: await adminStorageState() })
      const currentConfig = mysqlConnectionFromSettings(settings)
      let spreadsheetId: string
      try { spreadsheetId = await getActiveSpreadsheetId() } catch { return json({ error: 'Connect the operational Google spreadsheet before switching back.' }, 409) }
      const summary = await copyMysqlToSheets(currentConfig, spreadsheetId)
      const employees = await listRecords<EmployeeSecurityRow>(spreadsheetId, 'Employees')
      if (!hasActiveAdministrator(employees)) {
        return json({ error: 'Google Sheets was updated, but no active administrator record was found. The active data source was not changed.' }, 409)
      }
      await setActiveStorageBackend('sheets')
      return json({
        ok: true,
        message: `Google Sheets is now the active data source. ${totalCopied(summary)} records were copied.`,
        copied: summary,
        state: await adminStorageState(),
      })
    }

    const config = parseMysqlConfigInput(input, { password: settings.mysql.password, ssl: settings.mysql.ssl })
    const connection = await testMysqlConnection(config)

    if (action === 'test') {
      return json({ ok: true, message: `Connected to MySQL ${connection.version}. Credentials were not saved.` })
    }

    let summary: MigrationSummary | null = null
    let message = ''
    if (settings.backend === 'mysql') {
      const current = settings.mysql
      const sameDatabase = current.host.toLowerCase() === config.host.toLowerCase() && current.port === config.port && current.user === config.user && current.database === config.database
      if (sameDatabase) {
        await initializeMysqlTables(getMysqlPool(config))
        message = 'MySQL connection settings were updated.'
      } else {
        const currentConfig = mysqlConnectionFromSettings(settings)
        summary = await copyMysqlToMysql(currentConfig, config)
        message = `MySQL is now the active data source. ${totalCopied(summary)} records were copied.`
      }
    } else {
      let spreadsheetId: string
      try { spreadsheetId = await getActiveSpreadsheetId() } catch { return json({ error: 'Connect the operational Google spreadsheet before switching data sources.' }, 409) }
      summary = await copySheetsToMysql(spreadsheetId, config)
      message = `MySQL is now the active data source. ${totalCopied(summary)} records were copied.`
    }

    const employees = await listMysqlRecords<EmployeeSecurityRow>(config, 'Employees')
    if (!hasActiveAdministrator(employees)) {
      return json({ error: 'MySQL is connected, but no active administrator record was available in it. The active data source was not changed.' }, 409)
    }

    await saveMysqlCredentials(config)
    await setActiveStorageBackend('mysql')
    return json({
      ok: true,
      message,
      copied: summary,
      state: await adminStorageState(),
    })
  } catch (error) {
    if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
    if (error instanceof StorageInputError || error instanceof MysqlConnectionError) return json({ error: error.message }, 400)
    if (error instanceof StorageConfigurationError) return json({ error: error.message }, 409)
    const hasMysqlCode = Boolean(error && typeof error === 'object' && 'code' in error)
    if (hasMysqlCode) return json({ error: mysqlErrorMessage(error) }, 503)
    return json({ error: 'The storage backend could not be changed. Check the connection and try again.' }, 503)
  }
}

import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { batchUpdateSpreadsheet, getSpreadsheetInfo, SheetsRequestError, spreadsheetIdFromUrl } from '@/lib/sheets/google'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type AccessStatus = 'ready' | 'not_shared' | 'read_only' | 'not_found' | 'invalid_url' | 'error'
type SpreadsheetAccess = { status: AccessStatus; title?: string; tabCount?: number }

function response(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store, max-age=0' } })
}

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

function validSetupToken(request: NextRequest) {
  const expected = process.env.ATTENDANCE_SETUP_TOKEN?.trim()
  const provided = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!expected || Buffer.byteLength(expected) < 8 || !provided || Buffer.byteLength(expected) !== Buffer.byteLength(provided)) return false
  return timingSafeEqual(Buffer.from(expected), Buffer.from(provided))
}

function failureStatus(error: unknown): AccessStatus {
  if (error instanceof SheetsRequestError) {
    if (error.status === 403) return 'not_shared'
    if (error.status === 404) return 'not_found'
  }
  return 'error'
}

async function checkAccess(spreadsheetId: string): Promise<SpreadsheetAccess> {
  let info: Awaited<ReturnType<typeof getSpreadsheetInfo>>
  try {
    info = await getSpreadsheetInfo(spreadsheetId)
  } catch (error) {
    return { status: failureStatus(error) }
  }
  const title = info.properties?.title
  if (title) {
    // Writing the current title back proves Editor permission without changing the spreadsheet's contents.
    try {
      await batchUpdateSpreadsheet(spreadsheetId, [{ updateSpreadsheetProperties: { properties: { title }, fields: 'title' } }])
    } catch (error) {
      const status = failureStatus(error)
      return { status: status === 'not_shared' ? 'read_only' : status }
    }
  }
  return { status: 'ready', title: title ?? 'Untitled spreadsheet', tabCount: (info.sheets ?? []).length }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return response({ error: 'Request origin could not be verified.' }, 403)
  if (!validSetupToken(request)) return response({ error: 'Setup authorization failed. Check the one-time setup token.' }, 403)
  if (Number(request.headers.get('content-length') ?? 0) > 4_096) return response({ error: 'Request is too large.' }, 413)

  let body: unknown
  try { body = await request.json() } catch { return response({ error: 'Enter valid setup details.' }, 400) }
  if (!body || typeof body !== 'object') return response({ error: 'Enter valid setup details.' }, 400)
  const input = body as Record<string, unknown>
  if (Object.keys(input).some((key) => key !== 'spreadsheetUrl')) return response({ error: 'The request contains unsupported fields.' }, 400)
  const spreadsheetUrl = typeof input.spreadsheetUrl === 'string' ? input.spreadsheetUrl.trim() : ''
  if (spreadsheetUrl.length > 2_048) return response({ error: 'Enter a valid Google Sheets URL.' }, 400)

  const serviceAccount = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() ?? ''
  const controlId = process.env.GOOGLE_CONTROL_SPREADSHEET_ID?.trim() ?? ''
  if (!serviceAccount || !process.env.GOOGLE_PRIVATE_KEY || !controlId) {
    return response({ error: 'Google Sheets credentials are not configured on the server.' }, 503)
  }

  try {
    const control = await checkAccess(controlId)
    let operational: SpreadsheetAccess | null = null
    if (spreadsheetUrl) {
      let operationalId = ''
      try { operationalId = spreadsheetIdFromUrl(spreadsheetUrl) } catch { operational = { status: 'invalid_url' } }
      if (operationalId) operational = await checkAccess(operationalId)
    }
    return response({
      serviceAccount,
      control,
      operational,
      ready: control.status === 'ready' && (operational === null || operational.status === 'ready'),
    })
  } catch {
    return response({ error: 'The access test could not be completed. Try again.' }, 503)
  }
}

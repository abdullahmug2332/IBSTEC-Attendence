import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, hasUnsupportedKeys, json, readJsonBody, sameOrigin } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { applyImport, BACKUP_CATEGORIES, buildBackup, buildJsonTemplate, parseCategories, validateImport, type BackupCategory } from '@/lib/backup'
import { OPERATIONAL_TABLES } from '@/lib/sheets/repositories'
import { getOperationalStore } from '@/lib/storage/repositories'
import { buildWorkbook } from '@/lib/xlsx'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function attachment(body: string | Buffer | Uint8Array, contentType: string, filename: string) {
  return new NextResponse(typeof body === 'string' ? body : new Uint8Array(body), {
    status: 200,
    headers: {
      'content-type': contentType,
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'no-store, max-age=0',
    },
  })
}

export async function GET(request: NextRequest) {
  try {
    await requireRole('admin')
    const params = request.nextUrl.searchParams
    const template = params.get('template')
    if (template === 'json') {
      return attachment(JSON.stringify(buildJsonTemplate(), null, 2), 'application/json; charset=utf-8', 'daymark-json-template.json')
    }
    if (template === 'sheets') {
      const sheets = (Object.entries(OPERATIONAL_TABLES) as Array<[string, readonly string[]]>).map(([name, headers]) => ({ name, headers }))
      const workbook = await buildWorkbook(sheets)
      return attachment(workbook, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'daymark-google-sheets-template.xlsx')
    }
    const { categories, error } = parseCategories(params.get('categories'))
    if (error) return json({ error }, 400)
    const store = await getOperationalStore()
    const backup = await buildBackup(store, categories)
    const stamp = new Date().toISOString().slice(0, 10)
    return attachment(JSON.stringify(backup, null, 2), 'application/json; charset=utf-8', `daymark-backup-${stamp}.json`)
  } catch (error) {
    return errorResponse(error, 'The backup could not be exported.')
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { body, response } = await readJsonBody(request, 'The backup file is too large (2 MB maximum).', 'Upload a valid JSON backup file.', 2_000_000)
    if (response) return response
    const input = body!
    if (hasUnsupportedKeys(input, ['mode', 'importMode', 'categories', 'data', 'confirm'])) return json({ error: 'The request contains unsupported fields.' }, 400)
    const requestedMode = String(input.mode ?? 'preview')
    if (!['preview', 'merge', 'replace'].includes(requestedMode)) return json({ error: 'Choose preview, merge, or replace.' }, 400)
    let categories: BackupCategory[] = [...BACKUP_CATEGORIES]
    if (input.categories !== undefined) {
      if (!Array.isArray(input.categories)) return json({ error: 'Categories must be a list.' }, 400)
      const list = input.categories.map((value) => String(value).toLowerCase())
      const invalid = list.filter((value) => !(BACKUP_CATEGORIES as readonly string[]).includes(value))
      if (invalid.length) return json({ error: `Unknown backup categories: ${invalid.join(', ')}.` }, 400)
      categories = Array.from(new Set(list)) as BackupCategory[]
      if (!categories.length) return json({ error: 'Select at least one category to import.' }, 400)
    }
    const store = await getOperationalStore()
    const validationMode: 'merge' | 'replace' = requestedMode === 'preview'
      ? (input.importMode === 'replace' ? 'replace' : 'merge')
      : requestedMode as 'merge' | 'replace'
    const { preview, normalized, error: validationError } = await validateImport(store, validationMode, categories, input.data)
    if (validationError || !preview || !normalized) return json({ error: validationError ?? 'The backup could not be validated.' }, 400)
    if (requestedMode === 'preview') return json({ preview })

    if (!preview.canImport) {
      return json({ error: preview.issueTotal ? `Resolve ${preview.issueTotal} validation issue${preview.issueTotal === 1 ? '' : 's'} before importing.` : 'There are no valid records to import.', preview }, 400)
    }
    if (input.confirm !== requestedMode.toUpperCase()) {
      return json({ error: `${requestedMode === 'replace' ? 'Replace' : 'Merge'} confirmation is required before importing.` }, 400)
    }
    const imported = await applyImport(store, validationMode, categories, normalized)
    const auditRecorded = await recordAudit(
      store, actor, validationMode === 'replace' ? 'data.restore' : 'data.import', 'backup',
      `${validationMode === 'replace' ? 'Restored from' : 'Imported'} backup for ${categories.join(', ')}: ${Object.entries(imported).map(([category, count]) => `${category}=${count}`).join(', ') || 'no records'}.`,
    )
    return json({ ok: true, mode: validationMode, imported, auditRecorded, warnings: preview.warnings })
  } catch (error) {
    return errorResponse(error, 'The backup could not be imported. Check the file and try again.')
  }
}

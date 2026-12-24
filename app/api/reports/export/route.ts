import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, json } from '@/lib/api'
import { buildReport, exportReport, type ExportFormat } from '@/lib/reports'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole('admin', 'employee')
    const format = (request.nextUrl.searchParams.get('format') ?? 'csv').toLowerCase()
    if (!['csv', 'xlsx', 'pdf'].includes(format)) return json({ error: 'Choose CSV, Excel, or PDF export.' }, 400)
    const { report, error } = await buildReport(user, request.nextUrl.searchParams)
    if (error || !report) return json({ error: error ?? 'Report could not be built.' }, 400)
    const file = await exportReport(report, format as ExportFormat)
    return new NextResponse(new Uint8Array(file.body), {
      status: 200,
      headers: {
        'content-type': file.contentType,
        'content-disposition': `attachment; filename="${file.filename}"`,
        'cache-control': 'no-store, max-age=0',
      },
    })
  } catch (error) {
    return errorResponse(error, 'The report could not be exported.')
  }
}

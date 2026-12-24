import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, json } from '@/lib/api'
import { buildReport, REPORT_TYPE_LABELS } from '@/lib/reports'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole('admin', 'employee')
    const { report, error } = await buildReport(user, request.nextUrl.searchParams)
    if (error || !report) return json({ error: error ?? 'Report could not be built.' }, 400)
    return json({ report, types: Object.entries(REPORT_TYPE_LABELS).map(([value, label]) => ({ value, label })) })
  } catch (error) {
    return errorResponse(error, 'Reports could not be loaded.')
  }
}

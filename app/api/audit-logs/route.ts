import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, json } from '@/lib/api'
import { getOperationalStore } from '@/lib/storage/repositories'
import type { AuditRow } from '@/lib/workforce'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    await requireRole('admin')
    const params = request.nextUrl.searchParams
    const page = Math.max(1, Number(params.get('page') ?? 1) || 1)
    const pageSize = Math.min(100, Math.max(10, Number(params.get('pageSize') ?? 25) || 25))
    const query = (params.get('q') ?? '').trim().toLowerCase()
    const action = (params.get('action') ?? '').trim()
    const store = await getOperationalStore()
    const logs = await store.list<AuditRow>('AuditLogs')
    const actions = Array.from(new Set(logs.map((log) => log.action).filter(Boolean))).sort()
    const filtered = logs
      .filter((log) => !action || log.action === action)
      .filter((log) => !query || [log.summary, log.action, log.recordId, log.userRole].some((value) => String(value ?? '').toLowerCase().includes(query)))
      .sort((a, b) => (b.timestamp ?? '').localeCompare(a.timestamp ?? ''))
    const total = filtered.length
    const pages = Math.max(1, Math.ceil(total / pageSize))
    const safePage = Math.min(page, pages)
    const items = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)
    return json({ logs: items, total, page: safePage, pageSize, pages, actions })
  } catch (error) {
    return errorResponse(error, 'Audit logs could not be loaded.')
  }
}

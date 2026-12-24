import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { AuthorizationError, requireRole } from '@/lib/auth/authorization'
import type { SheetRecord } from '@/lib/sheets/repositories'
import { getOperationalStore } from '@/lib/storage/repositories'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Leave = SheetRecord & { id: string; employeeId: string; startDate: string; endDate: string; status: string; reviewedBy: string; reviewedAt: string; rejectionReason: string }

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store, max-age=0' } })
}

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  if (Number(request.headers.get('content-length') ?? 0) > 8_192) return json({ error: 'Request is too large.' }, 413)
  try {
    const actor = await requireRole('admin', 'employee')
    const { id } = await params
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Leave request not found.' }, 404)
    let body: unknown
    try { body = await request.json() } catch { return json({ error: 'Enter a decision.' }, 400) }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Enter a decision.' }, 400)
    const input = body as Record<string, unknown>
    if (Object.keys(input).some((key) => !['status', 'rejectionReason'].includes(key))) return json({ error: 'The request contains unsupported fields.' }, 400)
    const status = String(input.status ?? '')
    if (!['approved', 'rejected', 'cancelled'].includes(status)) return json({ error: 'Choose approve, reject, or cancel.' }, 400)
    const rejectionReason = typeof input.rejectionReason === 'string' ? input.rejectionReason.trim() : ''
    if (status === 'rejected' && (rejectionReason.length < 3 || rejectionReason.length > 500)) return json({ error: 'Enter a rejection reason between 3 and 500 characters.' }, 400)

    const store = await getOperationalStore()
    const leaves = await store.list<Leave>('Leaves')
    const leave = leaves.find((record) => record.id === id)
    if (!leave) return json({ error: 'Leave request not found.' }, 404)

    if (actor.role === 'employee') {
      if (status !== 'cancelled') return json({ error: 'Employees can only cancel their own pending requests.' }, 403)
      if (leave.employeeId !== actor.employeeId) return json({ error: 'You can only cancel your own leave requests.' }, 403)
      if (leave.status.toLowerCase() !== 'pending') return json({ error: 'Only pending requests can be cancelled.' }, 409)
    } else {
      if (status === 'cancelled') return json({ error: 'Administrators approve or reject requests; employees cancel their own.' }, 400)
      if (leave.status.toLowerCase() !== 'pending') return json({ error: 'This request has already been reviewed.' }, 409)
      if (status === 'approved') {
        const conflict = leaves.some((record) => record.id !== id && record.employeeId === leave.employeeId && record.status.toLowerCase() === 'approved' && leave.startDate <= record.endDate && leave.endDate >= record.startDate)
        if (conflict) return json({ error: 'This request overlaps an already approved leave.' }, 409)
      }
    }

    const reviewedAt = new Date().toISOString()
    const patch = { status, reviewedBy: actor.id, reviewedAt, rejectionReason: status === 'rejected' ? rejectionReason : '' }
    if (!await store.update('Leaves', id, patch)) return json({ error: 'Leave request could not be updated.' }, 409)
    let auditRecorded = true
    try {
      await store.append('AuditLogs', {
        id: randomUUID(), userId: actor.id, userRole: actor.role, action: `leave.${status}`, recordId: id, timestamp: reviewedAt,
        summary: `${status === 'cancelled' ? 'Cancelled' : status === 'approved' ? 'Approved' : 'Rejected'} leave request for employee ${leave.employeeId}.`,
      })
    } catch { auditRecorded = false }
    return json({ updated: true, status, auditRecorded })
  } catch (error) {
    if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
    return json({ error: 'Leave request could not be updated. Check the data source connection and try again.' }, 503)
  }
}

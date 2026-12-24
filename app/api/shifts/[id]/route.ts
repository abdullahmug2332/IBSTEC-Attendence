import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, json, readJsonBody, sameOrigin } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { normalizeShiftInput, type ShiftRow } from '@/lib/shifts'
import { getOperationalStore } from '@/lib/storage/repositories'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { id } = await params
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Shift not found.' }, 404)
    const { body, response } = await readJsonBody(request, 'Request is too large.', 'Enter valid shift details.', 4_096)
    if (response) return response
    if (!body || Object.keys(body).length === 0) return json({ error: 'Enter valid shift details.' }, 400)
    const store = await getOperationalStore()
    const shifts = await store.list<ShiftRow>('Shifts')
    const current = shifts.find((shift) => shift.id === id)
    if (!current) return json({ error: 'Shift not found.' }, 404)
    const result = normalizeShiftInput(body as Record<string, unknown>, current)
    if (result.error || !result.value) return json({ error: result.error ?? 'Enter valid shift details.' }, 400)
    if (shifts.some((shift) => shift.id !== id && shift.name.trim().toLowerCase() === result.value!.name.toLowerCase())) {
      return json({ error: 'A shift with this name already exists.' }, 409)
    }
    const changes = (Object.keys(result.value) as Array<keyof typeof result.value>).filter((key) => String(result.value![key]) !== String(current[key] ?? ''))
    if (!changes.length) return json({ error: 'No changes were detected in this shift.' }, 400)
    const updatedAt = new Date().toISOString()
    const saved = await store.update('Shifts', id, { ...result.value, updatedAt })
    if (!saved) return json({ error: 'The shift changed. Refresh and try again.' }, 409)
    const auditRecorded = await recordAudit(store, actor, 'shift.update', id, `Updated shift "${result.value.name}": ${changes.join(', ')}.`)
    return json({ shift: { ...current, ...result.value, updatedAt }, updated: true, auditRecorded })
  } catch (error) {
    return errorResponse(error, 'Shift could not be updated. Check the data source and try again.')
  }
}

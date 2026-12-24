import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, hasUnsupportedKeys, json, readJsonBody, sameOrigin, stringField } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { isValidDateKey } from '@/lib/attendance'
import { getOperationalStore } from '@/lib/storage/repositories'
import type { HolidayRow } from '@/lib/workforce'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { id } = await params
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Holiday not found.' }, 404)
    const { body, response } = await readJsonBody(request, 'Request is too large.', 'Enter valid holiday details.')
    if (response) return response
    const input = body!
    if (hasUnsupportedKeys(input, ['name', 'date']) || Object.keys(input).length === 0) return json({ error: 'The update includes unsupported fields.' }, 400)
    const store = await getOperationalStore()
    const holidays = await store.list<HolidayRow>('Holidays')
    const current = holidays.find((holiday) => holiday.id === id)
    if (!current) return json({ error: 'Holiday not found.' }, 404)
    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() }
    if ('name' in input) {
      const name = stringField(input, 'name', 80)
      if (name.length < 2 || name.length > 80) return json({ error: 'Enter a holiday name between 2 and 80 characters.' }, 400)
      patch.name = name
    }
    if ('date' in input) {
      const date = stringField(input, 'date', 10)
      if (!isValidDateKey(date)) return json({ error: 'Enter a valid holiday date.' }, 400)
      if (holidays.some((holiday) => holiday.id !== id && holiday.date === date)) return json({ error: 'A holiday already exists on this date.' }, 409)
      patch.date = date
    }
    if (!await store.update('Holidays', id, patch)) return json({ error: 'Holiday could not be updated.' }, 409)
    const auditRecorded = await recordAudit(store, actor, 'holiday.update', id, `Updated holiday "${String(patch.name ?? current.name)}" (${String(patch.date ?? current.date)}).`)
    return json({ updated: true, auditRecorded })
  } catch (error) {
    return errorResponse(error, 'Holiday could not be updated. Check the data source and try again.')
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { id } = await params
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'Holiday not found.' }, 404)
    const store = await getOperationalStore()
    const holidays = await store.list<HolidayRow>('Holidays')
    const current = holidays.find((holiday) => holiday.id === id)
    if (!current) return json({ error: 'Holiday not found.' }, 404)
    const removed = await store.remove('Holidays', id)
    if (!removed) return json({ error: 'Holiday could not be removed.' }, 409)
    const auditRecorded = await recordAudit(store, actor, 'holiday.delete', id, `Removed holiday "${current.name}" on ${current.date}.`)
    return json({ removed: true, auditRecorded })
  } catch (error) {
    return errorResponse(error, 'Holiday could not be removed. Check the data source and try again.')
  }
}

import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { requireRole } from '@/lib/auth/authorization'
import { errorResponse, hasUnsupportedKeys, json, readJsonBody, sameOrigin, stringField } from '@/lib/api'
import { recordAudit } from '@/lib/audit'
import { isValidDateKey } from '@/lib/attendance'
import { getOperationalStore } from '@/lib/storage/repositories'
import type { HolidayRow } from '@/lib/workforce'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    await requireRole('admin')
    const store = await getOperationalStore()
    const holidays = await store.list<HolidayRow>('Holidays')
    return json({ holidays: holidays.sort((a, b) => a.date.localeCompare(b.date)) })
  } catch (error) {
    return errorResponse(error, 'Holidays could not be loaded.')
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: 'Request origin could not be verified.' }, 403)
  try {
    const actor = await requireRole('admin')
    const { body, response } = await readJsonBody(request, 'Request is too large.', 'Enter valid holiday details.')
    if (response) return response
    const input = body!
    if (hasUnsupportedKeys(input, ['name', 'date'])) return json({ error: 'The request contains unsupported fields.' }, 400)
    const name = stringField(input, 'name', 80)
    const date = stringField(input, 'date', 10)
    if (name.length < 2 || name.length > 80) return json({ error: 'Enter a holiday name between 2 and 80 characters.' }, 400)
    if (!isValidDateKey(date)) return json({ error: 'Enter a valid holiday date.' }, 400)
    const store = await getOperationalStore()
    const holidays = await store.list<HolidayRow>('Holidays')
    if (holidays.some((holiday) => holiday.date === date)) return json({ error: 'A holiday already exists on this date.' }, 409)
    const now = new Date().toISOString()
    const holiday = { id: randomUUID(), name, date, createdAt: now, updatedAt: now }
    await store.append('Holidays', holiday)
    const auditRecorded = await recordAudit(store, actor, 'holiday.create', holiday.id, `Added holiday "${name}" on ${date}.`)
    return json({ holiday, auditRecorded }, 201)
  } catch (error) {
    return errorResponse(error, 'Holiday could not be added. Check the data source and try again.')
  }
}

import 'server-only'

import { createHmac, randomUUID } from 'node:crypto'
import { appendValues, readValues } from '@/lib/sheets/google'
import { initializeControlTables } from '@/lib/sheets/repositories'

const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 8

export async function registerLoginAttempt(email: string) {
  const secret = process.env.BETTER_AUTH_SECRET
  const spreadsheetId = process.env.GOOGLE_CONTROL_SPREADSHEET_ID?.trim()
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32 || !spreadsheetId) throw new Error('Login protection is not configured.')
  await initializeControlTables()
  const emailHash = createHmac('sha256', secret).update(email.trim().toLowerCase()).digest('hex')
  const rows = await readValues(spreadsheetId, 'LoginAttempts!A:C')
  const cutoff = Date.now() - WINDOW_MS
  const recent = rows.slice(1).filter((row) => row[1] === emailHash && new Date(String(row[2])).getTime() > cutoff).length
  if (recent >= MAX_ATTEMPTS) return false
  await appendValues(spreadsheetId, 'LoginAttempts!A:C', [[randomUUID(), emailHash, new Date().toISOString()]])
  return true
}

import 'server-only'

import { createHmac, randomUUID } from 'node:crypto'
import { appendValues, clearValues, readValues, updateValues } from '@/lib/sheets/google'
import { initializeControlTables } from '@/lib/sheets/repositories'
import { readSecuritySettings } from '@/lib/security-settings'

const PRUNE_THRESHOLD_MS = 24 * 60 * 60 * 1000

function requireConfig() {
  const secret = process.env.BETTER_AUTH_SECRET
  const spreadsheetId = process.env.GOOGLE_CONTROL_SPREADSHEET_ID?.trim()
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32 || !spreadsheetId) throw new Error('Login protection is not configured.')
  return { secret, spreadsheetId }
}

function emailHash(secret: string, email: string) {
  return createHmac('sha256', secret).update(email.trim().toLowerCase()).digest('hex')
}

export async function checkLoginAllowed(email: string) {
  const { secret, spreadsheetId } = requireConfig()
  await initializeControlTables()
  const { loginMaxAttempts, loginWindowMinutes } = await readSecuritySettings()
  const cutoff = Date.now() - loginWindowMinutes * 60 * 1000
  const hash = emailHash(secret, email)
  const rows = await readValues(spreadsheetId, 'LoginAttempts!A:C')
  const recent = rows.slice(1).filter((row) => row[1] === hash && new Date(String(row[2])).getTime() > cutoff).length
  return recent < loginMaxAttempts
}

export async function recordFailedLogin(email: string) {
  const { secret, spreadsheetId } = requireConfig()
  await initializeControlTables()
  const hash = emailHash(secret, email)
  const rows = await readValues(spreadsheetId, 'LoginAttempts!A:C')
  const now = Date.now()
  const recentRows = rows.slice(1).filter((row) => new Date(String(row[2])).getTime() > now - PRUNE_THRESHOLD_MS)
  if (rows.length > 500) {
    await clearValues(spreadsheetId, 'LoginAttempts!A:C')
    await updateValues(spreadsheetId, `LoginAttempts!A1:C${recentRows.length + 1}`, [['id', 'emailHash', 'createdAt'], ...recentRows])
  }
  await appendValues(spreadsheetId, 'LoginAttempts!A:C', [[randomUUID(), hash, new Date(now).toISOString()]])
}

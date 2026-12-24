import 'server-only'

import { createSign } from 'node:crypto'

const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets'
// Endpoint overrides exist for local integration tests against a mock Sheets server.
const TOKEN_URL = process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token'
const API_BASE = process.env.GOOGLE_SHEETS_API_BASE || 'https://sheets.googleapis.com/v4/spreadsheets'

type GoogleTokenResponse = { access_token: string; expires_in: number; token_type: string }
type SpreadsheetInfo = { spreadsheetId: string; properties?: { title?: string }; sheets?: Array<{ properties?: { sheetId: number; title: string } }> }

let tokenCache: { value: string; expiresAt: number } | undefined

export class SheetsConfigurationError extends Error {}
export class SheetsRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

function serviceAccount() {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim()
  const privateKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n')
  if (!email || !privateKey) throw new SheetsConfigurationError('Google Sheets credentials are not configured.')
  return { email, privateKey }
}

function encode(value: string) {
  return Buffer.from(value).toString('base64url')
}

async function accessToken() {
  if (tokenCache && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.value
  const { email, privateKey } = serviceAccount()
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${encode(JSON.stringify({ iss: email, scope: SHEETS_SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }))}`
  const signer = createSign('RSA-SHA256')
  signer.update(unsigned)
  signer.end()
  const assertion = `${unsigned}.${signer.sign(privateKey).toString('base64url')}`
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    cache: 'no-store',
  })
  if (!response.ok) throw new SheetsRequestError('Google service-account authorization failed.', response.status)
  const token = await response.json() as GoogleTokenResponse
  tokenCache = { value: token.access_token, expiresAt: Date.now() + token.expires_in * 1000 }
  return token.access_token
}

async function sheetsFetch<T>(spreadsheetId: string, path: string, init?: RequestInit): Promise<T> {
  const token = await accessToken()
  const response = await fetch(`${API_BASE}/${encodeURIComponent(spreadsheetId)}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init?.headers },
    cache: 'no-store',
  })
  if (!response.ok) {
    const status = response.status
    if (status === 403 || status === 404) throw new SheetsRequestError('The service account cannot access this spreadsheet, or the spreadsheet does not exist.', status)
    throw new SheetsRequestError('The Google Sheets request could not be completed.', status)
  }
  return response.json() as Promise<T>
}

export function spreadsheetIdFromUrl(input: string) {
  let url: URL
  try { url = new URL(input) } catch { throw new Error('Enter a valid Google Sheets URL.') }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') throw new Error('Only Google Sheets URLs are accepted.')
  const match = url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{15,})\/?/)
  if (!match) throw new Error('The URL does not contain a valid spreadsheet ID.')
  return match[1]
}

export async function getSpreadsheetInfo(spreadsheetId: string) {
  return sheetsFetch<SpreadsheetInfo>(spreadsheetId, '?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title)')
}

export async function readValues(spreadsheetId: string, range: string) {
  const query = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE' })
  const result = await sheetsFetch<{ values?: unknown[][] }>(spreadsheetId, `/values/${encodeURIComponent(range)}?${query}`)
  return result.values ?? []
}

export async function appendValues(spreadsheetId: string, range: string, values: unknown[][]) {
  const query = new URLSearchParams({ valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' })
  return sheetsFetch(spreadsheetId, `/values/${encodeURIComponent(range)}:append?${query}`, {
    method: 'POST',
    body: JSON.stringify({ majorDimension: 'ROWS', values }),
  })
}

export async function updateValues(spreadsheetId: string, range: string, values: unknown[][]) {
  const query = new URLSearchParams({ valueInputOption: 'RAW' })
  return sheetsFetch(spreadsheetId, `/values/${encodeURIComponent(range)}?${query}`, {
    method: 'PUT',
    body: JSON.stringify({ majorDimension: 'ROWS', values }),
  })
}

export async function clearValues(spreadsheetId: string, range: string) {
  return sheetsFetch<{ clearedRange?: string }>(spreadsheetId, `/values/${encodeURIComponent(range)}:clear`, {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

export async function batchUpdateValues(spreadsheetId: string, data: Array<{ range: string; values: unknown[][] }>) {
  return sheetsFetch(spreadsheetId, '/values:batchUpdate', {
    method: 'POST',
    body: JSON.stringify({ valueInputOption: 'RAW', data: data.map((entry) => ({ ...entry, majorDimension: 'ROWS' })) }),
  })
}

export async function batchUpdateSpreadsheet(spreadsheetId: string, requests: unknown[]) {
  return sheetsFetch<unknown>(spreadsheetId, ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) })
}

export async function createSheets(spreadsheetId: string, titles: string[]) {
  const info = await getSpreadsheetInfo(spreadsheetId)
  const existing = new Set((info.sheets ?? []).map((sheet) => sheet.properties?.title).filter(Boolean))
  const missing = titles.filter((title) => !existing.has(title))
  if (missing.length === 0) return info
  const requests = missing.map((title) => ({ addSheet: { properties: { title } } }))
  return sheetsFetch<SpreadsheetInfo>(spreadsheetId, ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) })
}

export async function verifyControlSpreadsheet() {
  const id = process.env.GOOGLE_CONTROL_SPREADSHEET_ID?.trim()
  if (!id) throw new SheetsConfigurationError('The fixed control spreadsheet ID is not configured.')
  return getSpreadsheetInfo(id)
}

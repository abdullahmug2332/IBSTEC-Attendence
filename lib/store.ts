import 'server-only'
import { createSign } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import mysql from 'mysql2/promise'
import { AppError, DATA_DIR, canWrite, isConfigured, readConfig, writePrivate, type Config } from './config'
import type { Row } from './calc'

export const TABLES = {
  users: ['id', 'code', 'name', 'email', 'role', 'department', 'designation', 'joinDate', 'active', 'passwordHash', 'sessionVersion', 'phone', 'shiftId', 'seenAt', 'teamId', 'workingDays'],
  attendance: ['id', 'userId', 'employee', 'date', 'checkIn', 'checkOut', 'status', 'note', 'editedBy', 'breakStart', 'breakMinutes', 'overtime', 'early', 'late'],
  leaves: ['id', 'userId', 'employee', 'type', 'from', 'to', 'reason', 'status', 'decidedBy', 'createdAt'],
  holidays: ['id', 'date', 'name', 'teamId'],
  settings: ['id', 'value'],
  shifts: ['id', 'name', 'start', 'end', 'workingDays', 'graceMinutes', 'halfDayHours', 'teamId', 'breaks'],
  teams: ['id', 'name', 'start', 'end', 'workingDays', 'graceMinutes', 'halfDayHours', 'breaks', 'quotaAnnual', 'quotaSick', 'quotaCasual', 'place'],
  corrections: ['id', 'userId', 'employee', 'date', 'checkIn', 'checkOut', 'reason', 'status', 'decidedBy', 'createdAt'],
  announcements: ['id', 'title', 'body', 'createdBy', 'createdAt', 'teamId'],
  notifications: ['id', 'userId', 'title', 'body', 'page', 'createdAt'],
  audit: ['id', 'createdAt', 'actor', 'action'],
  devices: ['id', 'userId', 'endpoint', 'p256dh', 'auth', 'createdAt'],
} as const
export type Table = keyof typeof TABLES
export const TABLE_NAMES = Object.keys(TABLES) as Table[]

/** Every storage type implements these five methods. Values are always strings. */
export interface Store {
  init(): Promise<void>
  all(table: Table): Promise<Row[]>
  insert(table: Table, rows: Row[]): Promise<void>
  update(table: Table, id: string, patch: Row): Promise<void>
  remove(table: Table, ids: string[]): Promise<void>
}
const clean = (table: Table, row: Row): Row => Object.fromEntries(TABLES[table].map((c) => [c, String(row[c] ?? '')]))
const missing = () => new AppError(404, 'This record no longer exists. Refresh the page.')

/* ---------- JSON file ---------- */
class JsonStore implements Store {
  file = path.join(DATA_DIR, 'attendance.json')
  async init() { if (!canWrite()) throw new AppError(400, 'JSON storage needs a permanent disk, so it does not work on Vercel. Use Google Sheets or MySQL.') }
  read(): Record<Table, Row[]> {
    const data = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : {}
    for (const t of TABLE_NAMES) data[t] ??= []
    return data
  }
  save(d: Record<Table, Row[]>) { writePrivate(this.file, JSON.stringify(d, null, 2)) }
  async all(t: Table) { return this.read()[t] }
  async insert(t: Table, rows: Row[]) { const d = this.read(); d[t].push(...rows.map((r) => clean(t, r))); this.save(d) }
  async update(t: Table, id: string, patch: Row) {
    const d = this.read(), row = d[t].find((r) => r.id === id)
    if (!row) throw missing()
    Object.assign(row, patch); this.save(d)
  }
  async remove(t: Table, ids: string[]) { const d = this.read(), gone = new Set(ids); d[t] = d[t].filter((r) => !gone.has(r.id)); this.save(d) }
}

/* ---------- MySQL / MariaDB ---------- */
class MysqlStore implements Store {
  pool: mysql.Pool
  constructor(c: Config['mysql']) {
    this.pool = mysql.createPool({
      host: c.host, port: c.port, user: c.user, password: c.password, database: c.database,
      ssl: c.ssl ? {} : undefined, connectionLimit: 5, connectTimeout: 10000, charset: 'utf8mb4',
    })
  }
  async run(sql: string, args: string[] = []) {
    try { return (await this.pool.query(sql, args))[0] } catch (e) {
      const code = (e as { code?: string }).code ?? 'unknown error'
      console.error('MySQL error', code)
      if (code === 'ER_DUP_ENTRY') throw new AppError(409, 'This record already exists.')
      throw new AppError(503, `MySQL did not accept the request (${code}). Check the host, user, password and database name.`)
    }
  }
  async init() {
    for (const t of TABLE_NAMES) {
      const cols = TABLES[t].map((c) => (c === 'id' ? '`id` VARCHAR(100) PRIMARY KEY' : `\`${c}\` TEXT NOT NULL`)).join(', ')
      await this.run(`CREATE TABLE IF NOT EXISTS \`att_${t}\` (${cols}) CHARACTER SET utf8mb4`)
      // tables made by an older version get their new columns here
      const have = new Set(((await this.run(`SHOW COLUMNS FROM \`att_${t}\``)) as { Field: string }[]).map((c) => c.Field))
      for (const c of TABLES[t]) if (!have.has(c)) await this.run(`ALTER TABLE \`att_${t}\` ADD COLUMN \`${c}\` TEXT NULL`)
    }
  }
  async all(t: Table) { return ((await this.run(`SELECT * FROM \`att_${t}\``)) as Row[]).map((r) => clean(t, r)) }
  async insert(t: Table, rows: Row[]) {
    for (let i = 0; i < rows.length; i += 200) {
      const part = rows.slice(i, i + 200)
      const marks = part.map(() => `(${TABLES[t].map(() => '?').join(',')})`).join(',')
      await this.run(`INSERT INTO \`att_${t}\` (${TABLES[t].map((c) => `\`${c}\``).join(',')}) VALUES ${marks}`, part.flatMap((r) => Object.values(clean(t, r))))
    }
  }
  async update(t: Table, id: string, patch: Row) {
    const cols = TABLES[t].filter((c) => c !== 'id' && c in patch)
    const r = await this.run(`UPDATE \`att_${t}\` SET ${cols.map((c) => `\`${c}\`=?`).join(',')} WHERE id=?`, [...cols.map((c) => String(patch[c])), id])
    if (!(r as mysql.ResultSetHeader).affectedRows) throw missing()
  }
  async remove(t: Table, ids: string[]) {
    for (let i = 0; i < ids.length; i += 500) {
      const part = ids.slice(i, i + 500)
      await this.run(`DELETE FROM \`att_${t}\` WHERE id IN (${part.map(() => '?').join(',')})`, part)
    }
  }
}

/* ---------- Google Sheets ---------- */
const TAB: Record<Table, string> = { users: 'Users', attendance: 'Attendance', leaves: 'Leaves', holidays: 'Holidays', settings: 'Settings', shifts: 'Shifts', teams: 'Teams', corrections: 'Corrections', announcements: 'Announcements', notifications: 'Notifications', audit: 'AuditLog', devices: 'Devices' }
const LOGS: Table[] = ['notifications', 'audit']
type SheetData = Record<Table, { header: string[]; rows: { n: number; row: Row }[]; every: { n: number; id: string }[] }>
class SheetsStore implements Store {
  token = ''; expires = 0; cache?: { at: number; data: SheetData }; tabIds: Record<string, number> = {}
  constructor(private c: Config['sheets']) {}

  async auth() {
    if (this.token && Date.now() < this.expires) return this.token
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const now = Math.floor(Date.now() / 1000), aud = 'https://oauth2.googleapis.com/token'
    const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: this.c.clientEmail, scope: 'https://www.googleapis.com/auth/spreadsheets', aud, iat: now, exp: now + 3600 })}`
    let sig: string
    try { sig = createSign('RSA-SHA256').update(body).sign(this.c.privateKey, 'base64url') } catch {
      throw new AppError(503, 'The Google private key is not valid. Paste the complete service account JSON again.')
    }
    const res = await fetch(aud, {
      method: 'POST', signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${body}.${sig}` }),
    }).catch(() => { throw new AppError(503, 'Google could not be reached. Check the internet connection.') })
    if (!res.ok) {
      const why = await res.json().catch(() => null), text = String(why?.error_description || why?.error || res.status).slice(0, 200)
      console.error('Google sign-in error', res.status, text)
      throw new AppError(503, `Google rejected the service account key. Create a new JSON key and add the complete file again. Google says: ${text}`)
    }
    const j = await res.json()
    this.token = j.access_token; this.expires = Date.now() + (j.expires_in - 120) * 1000
    return this.token
  }
  async call(url: string, method = 'GET', body?: object, tries = 0): Promise<any> {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${this.c.spreadsheetId}${url}`, {
      method, signal: AbortSignal.timeout(20000), cache: 'no-store',
      headers: { Authorization: `Bearer ${await this.auth()}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    }).catch((e) => { throw e instanceof AppError ? e : new AppError(503, 'Google Sheets did not answer. Try again.') })
    if (res.ok) return res.json()
    if (res.status === 429 && tries < 3) {
      await new Promise((r) => setTimeout(r, 1500 * 2 ** tries))
      return this.call(url, method, body, tries + 1)
    }
    const detail = String((await res.json().catch(() => null))?.error?.message ?? '')
    console.error('Google Sheets error', res.status, detail)
    if (/disabled|has not been used/i.test(detail)) throw new AppError(503, 'Turn on the Google Sheets API for this Google Cloud project, wait a minute, then try again.')
    if (/not supported for this document/i.test(detail)) throw new AppError(503, 'This file is an Excel file, not a Google Sheet. Open it, choose File > Save as Google Sheets, then use the link of the new file and share it with ' + this.c.clientEmail + ' as Editor.')
    throw new AppError(503, ({
      403: `Share the spreadsheet with ${this.c.clientEmail} as Editor, then try again.`,
      404: 'Spreadsheet not found. Check the spreadsheet link.', 429: 'Google Sheets is busy. Wait a minute and try again.',
    } as Record<number, string>)[res.status] ?? `Google Sheets returned an error (${res.status}). Google says: ${detail.slice(0, 250) || 'no reason given'}`)
  }
  async init() {
    const widths: Record<string, number> = {}
    const load = async () => {
      const meta = await this.call('?fields=sheets.properties(sheetId,title,gridProperties.columnCount)')
      for (const s of meta.sheets) widths[s.properties.title] = s.properties.gridProperties?.columnCount ?? 26
      this.tabIds = Object.fromEntries(meta.sheets.map((s: any) => [s.properties.title, s.properties.sheetId]))
    }
    await load()
    const add = Object.values(TAB).filter((t) => !(t in this.tabIds))
    if (add.length) {
      await this.call(':batchUpdate', 'POST', { requests: add.map((title) => ({ addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } } })) })
      await load()
    }
    const data = await this.load(true)
    const grow: object[] = []
    const fix = TABLE_NAMES.flatMap((t) => {
      const lost = TABLES[t].filter((c) => !data[t].header.includes(c))
      if (!lost.length) return []
      if (data[t].header.length && !data[t].header.includes('id')) throw new AppError(400, `The "${TAB[t]}" tab already contains other data. Use a new, empty spreadsheet.`)
      const short = data[t].header.length + lost.length - widths[TAB[t]]
      if (short > 0) grow.push({ appendDimension: { sheetId: this.tabIds[TAB[t]], dimension: 'COLUMNS', length: short } })
      return [{ range: `${TAB[t]}!A1`, values: [[...data[t].header, ...lost]] }]
    })
    if (grow.length) await this.call(':batchUpdate', 'POST', { requests: grow }) // a narrow tab gets room for the new columns first
    if (fix.length) { await this.call('/values:batchUpdate', 'POST', { valueInputOption: 'RAW', data: fix }); this.cache = undefined }
  }
  async load(fresh = false): Promise<SheetData> {
    if (!fresh && this.cache && Date.now() - this.cache.at < 5000) return this.cache.data
    const res = await this.call(`/values:batchGet?${TABLE_NAMES.map((t) => `ranges=${TAB[t]}`).join('&')}`)
    const data = Object.fromEntries(TABLE_NAMES.map((t, i) => {
      const [header = [], ...body] = (res.valueRanges[i].values ?? []) as string[][]
      const seen = new Set<string>()
      const full = body.map((v, k) => ({ n: k + 2, row: clean(t, Object.fromEntries(header.map((h, j) => [h, v[j] ?? '']))) })).filter(({ row }) => row.id)
      const rows = full.filter(({ row }) => !seen.has(row.id) && seen.add(row.id))
      return [t, { header, rows, every: full.map((r) => ({ n: r.n, id: r.row.id })) }]
    })) as SheetData
    this.cache = { at: Date.now(), data }
    return data
  }
  async all(t: Table) { return (await this.load())[t].rows.map((r) => ({ ...r.row })) }
  async insert(t: Table, rows: Row[]) {
    if (!rows.length) return
    // log rows have random ids, so a fresh duplicate check is not needed
    const { header, rows: old } = (await this.load(!LOGS.includes(t)))[t]
    if (rows.some((r) => old.some((o) => o.row.id === r.id))) throw new AppError(409, 'This record already exists.')
    this.cache = undefined
    await this.call(`/values/${TAB[t]}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, 'POST', { values: rows.map((r) => header.map((h) => String(r[h] ?? ''))) })
  }
  async update(t: Table, id: string, patch: Row) {
    const { header, rows } = (await this.load(true))[t]
    const hit = rows.find((r) => r.row.id === id)
    if (!hit) throw missing()
    this.cache = undefined
    // null leaves a cell unchanged, so extra columns added by the admin are kept
    await this.call(`/values/${TAB[t]}!A${hit.n}?valueInputOption=RAW`, 'PUT', { values: [header.map((h) => (h in patch ? String(patch[h]) : null))] })
  }
  async remove(t: Table, ids: string[]) {
    const gone = new Set(ids), blocks: [number, number][] = []
    for (const { n, id } of (await this.load(true))[t].every) {
      if (!gone.has(id)) continue
      const last = blocks.at(-1)
      if (last && last[1] === n - 1) last[1] = n
      else blocks.push([n - 1, n])
    }
    if (!blocks.length) return
    this.cache = undefined
    // one request from the bottom up: Google applies all of it or none of it
    await this.call(':batchUpdate', 'POST', { requests: blocks.reverse().map(([startIndex, endIndex]) => ({ deleteDimension: { range: { sheetId: this.tabIds[TAB[t]], dimension: 'ROWS', startIndex, endIndex } } })) })
  }
}

export async function openStore(c: Config): Promise<Store> {
  const s = c.provider === 'json' ? new JsonStore() : c.provider === 'mysql' ? new MysqlStore(c.mysql) : new SheetsStore(c.sheets)
  try { await s.init() } catch (e) { if (s instanceof MysqlStore) await s.pool.end().catch(() => {}); throw e }
  return s
}
const g = globalThis as unknown as { attStore?: { key: string; store: Promise<Store> }; attLock?: Promise<unknown> }
export function getStore(): Promise<Store> {
  const c = readConfig(), key = JSON.stringify(c)
  if (!isConfigured(c)) throw new AppError(503, 'Setup is not complete. Open the home page to connect your storage.')
  if (g.attStore?.key !== key) {
    const store = openStore(c)
    g.attStore = { key, store }
    store.catch(() => { if (g.attStore?.store === store) g.attStore = undefined })
  }
  return g.attStore!.store
}
/** Runs changes one at a time so that two clicks cannot overwrite each other. */
export function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = (g.attLock ?? Promise.resolve()).then(fn, fn)
  g.attLock = run.catch(() => {})
  return run
}

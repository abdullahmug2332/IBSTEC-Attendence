import { randomUUID, timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { COOKIE, MAX_AGE, checkPassword, failed, hashPassword, limit, makeSession, readSession, succeeded } from '@/lib/auth'
import { DEFAULT_SETTINGS, LEAVE_TYPES, clock, recordStatus, workDate, type Row, type Settings } from '@/lib/calc'
import { AppError, canWrite, isConfigured, readConfig, saveConfig, type Config, type Provider } from '@/lib/config'
import { TABLE_NAMES, getStore, locked, openStore, type Store } from '@/lib/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Body = Record<string, any>
type Ctx = { req: NextRequest; body: Body; id: string }
type AuthCtx = Ctx & { store: Store; me: Row }

/* ---------- validation ---------- */
const bad = (m: string) => new AppError(400, m)
function text(v: unknown, name: string, max = 100, required = true) {
  const s = typeof v === 'string' ? v.trim() : ''
  if (required && !s) throw bad(`${name} is required.`)
  if (s.length > max) throw bad(`${name} is too long (maximum ${max} characters).`)
  return s
}
function date(v: unknown, name = 'Date') {
  const s = text(v, name, 10)
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null
  if (!t || isNaN(+t) || t.toISOString().slice(0, 10) !== s) throw bad(`${name} is not a valid date.`)
  return s
}
function time(v: unknown, name: string, required = true) {
  const s = text(v, name, 5, required)
  if (s && !/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw bad(`${name} is not a valid time.`)
  return s
}
function email(v: unknown) {
  const s = text(v, 'Email', 200).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('Email is not valid.')
  return s
}
function password(v: unknown) {
  if (typeof v !== 'string' || v.length < 8 || v.length > 200) throw bad('Password must be 8 to 200 characters.')
  return v
}

/* ---------- helpers ---------- */
async function settings(store: Store): Promise<Settings> {
  const saved = Object.fromEntries((await store.all('settings')).filter((r) => r.id in DEFAULT_SETTINGS && r.value).map((r) => [r.id, r.value]))
  return { ...DEFAULT_SETTINGS, ...saved }
}
async function saveSettings(store: Store, values: Record<string, string>) {
  const have = new Set((await store.all('settings')).map((r) => r.id))
  const add = Object.entries(values).filter(([id]) => !have.has(id)).map(([id, value]) => ({ id, value }))
  for (const [id, value] of Object.entries(values)) if (have.has(id)) await store.update('settings', id, { value })
  if (add.length) await store.insert('settings', add)
}
function settingValues(b: Body): Settings {
  const timezone = text(b.timezone, 'Time zone', 60)
  try { clock(timezone) } catch { throw bad('Time zone is not valid. Example: Asia/Karachi') }
  const num = (v: unknown, name: string, max: number) => {
    const n = Number(v)
    if (v === '' || !Number.isFinite(n) || n < 0 || n > max) throw bad(`${name} must be between 0 and ${max}.`)
    return String(n)
  }
  const days = [...new Set(String(b.workingDays ?? '').split(','))].filter((d) => /^[0-6]$/.test(d)).sort()
  if (!days.length) throw bad('Choose at least one working day.')
  const officeStart = time(b.officeStart, 'Office start'), officeEnd = time(b.officeEnd, 'Office end')
  if (officeStart === officeEnd) throw bad('Office start and end cannot be the same.')
  return {
    companyName: text(b.companyName, 'Company name'), timezone, officeStart, officeEnd,
    graceMinutes: num(b.graceMinutes, 'Grace minutes', 240), halfDayHours: num(b.halfDayHours, 'Half-day hours', 12), workingDays: days.join(','),
  }
}
const publicUser = ({ passwordHash: _p, sessionVersion: _s, ...u }: Row) => u
const isAdmin = (u: Row) => u.role === 'admin' && u.active === 'yes'

function withSession(req: NextRequest, user: Row, data: object = { ok: true }) {
  const res = NextResponse.json(data)
  const https = (req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol).startsWith('https')
  res.cookies.set(COOKIE, makeSession(user), { httpOnly: true, sameSite: 'lax', secure: https, path: '/', maxAge: MAX_AGE })
  return res
}
async function currentUser(req: NextRequest, store: Store) {
  const s = readSession(req.cookies.get(COOKIE)?.value)
  return s ? (await store.all('users')).find((u) => u.id === s.u && u.sessionVersion === s.v && u.active === 'yes') : undefined
}

/** Builds a storage config from the form. Empty secret fields keep the saved value. */
function storageConfig(b: Body): Config {
  const old = readConfig()
  const provider = b.provider as Provider
  if (!['sheets', 'mysql', 'json'].includes(provider)) throw bad('Choose a storage type.')
  const c: Config = { ...old, provider }
  if (provider === 'sheets') {
    const link = text(b.spreadsheetId, 'Spreadsheet link', 300)
    const spreadsheetId = link.match(/\/d\/([\w-]+)/)?.[1] ?? link
    if (!/^[\w-]{20,}$/.test(spreadsheetId)) throw bad('Paste the full Google Sheets link.')
    let { clientEmail, privateKey } = old.sheets
    if (b.serviceAccount) {
      let j: Body | null = null
      try { j = JSON.parse(b.serviceAccount) } catch {}
      if (typeof j?.client_email !== 'string' || typeof j?.private_key !== 'string') throw bad('This is not a Google service account JSON key.')
      clientEmail = j.client_email; privateKey = j.private_key
    }
    c.sheets = { spreadsheetId, clientEmail, privateKey }
    if (!isConfigured(c)) throw bad('Add the Google service account JSON key.')
  }
  if (provider === 'mysql') {
    const port = Number(b.port || 3306)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw bad('Port is not valid.')
    const host = text(b.host, 'Host', 200), user = text(b.user, 'Username')
    // the saved password is only reused for the server it was saved for
    const same = host === old.mysql.host && user === old.mysql.user && port === old.mysql.port
    c.mysql = { host, port, user, database: text(b.database, 'Database name'), ssl: Boolean(b.ssl), password: String(b.password || (same ? old.mysql.password : '')) }
  }
  return c
}

/* ---------- public routes ---------- */
async function getState({ req }: Ctx) {
  const c = readConfig()
  const setup = { setup: true, needsKey: process.env.NODE_ENV === 'production', keyReady: Boolean(process.env.SETUP_KEY), canWrite: canWrite(), provider: c.provider, configured: isConfigured(c) }
  if (!setup.configured) return setup
  const store = await getStore()
  if (!(await store.all('users')).length) return setup
  const me = await currentUser(req, store)
  const s = await settings(store)
  return { setup: false, me: me ? publicUser(me) : null, companyName: s.companyName }
}
async function postSetup({ req, body }: Ctx) {
  if (process.env.NODE_ENV === 'production') {
    const want = Buffer.from(process.env.SETUP_KEY ?? ''), got = Buffer.from(String(body.setupKey ?? ''))
    const keys: [string, number][] = [['setup', 20]]
    limit(keys)
    if (!want.length) throw new AppError(403, 'Set SETUP_KEY in the server environment variables first, then restart.')
    if (want.length !== got.length || !timingSafeEqual(want, got)) { failed(keys); throw new AppError(403, 'Setup key is wrong.') }
  }
  const current = readConfig()
  if (isConfigured(current) && (await (await getStore()).all('users')).length) throw new AppError(409, 'Setup is already complete. Please sign in.')
  const user: Row = {
    id: randomUUID(), code: 'ADMIN', name: text(body.name, 'Your name'), email: email(body.email), role: 'admin', department: '', designation: 'Administrator',
    active: 'yes', passwordHash: await hashPassword(password(body.password)), sessionVersion: '1', joinDate: '',
  }
  const company = settingValues({ ...DEFAULT_SETTINGS, companyName: body.companyName, timezone: body.timezone })
  if (canWrite() && body.storage) {
    const next = storageConfig(body.storage)
    const target = await openStore(next)
    saveConfig(next)
    if ((await target.all('users')).length) return { ok: true, existing: true }
  }
  const store = await getStore()
  user.joinDate = clock(company.timezone).date
  await saveSettings(store, company)
  await store.insert('users', [user])
  return withSession(req, user)
}
async function postLogin({ req, body }: Ctx) {
  const mail = text(body.email, 'Email', 200).toLowerCase()
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim()
  const keys: [string, number][] = [[`${mail}|${ip}`, 6], [mail, 40]]
  limit(keys)
  const user = (await (await getStore()).all('users')).find((u) => u.email.toLowerCase() === mail)
  const ok = await checkPassword(String(body.password ?? '').slice(0, 200), user?.passwordHash)
  if (!user || !ok || user.active !== 'yes') { failed(keys); throw new AppError(401, 'Email or password is wrong.') }
  succeeded(keys)
  return withSession(req, user)
}
async function postLogout() {
  const res = NextResponse.json({ ok: true })
  res.cookies.delete(COOKIE)
  return res
}

/* ---------- signed-in routes ---------- */
async function getData({ req, store, me }: AuthCtx) {
  const s = await settings(store)
  const today = workDate(s)
  const month = req.nextUrl.searchParams.get('month') || today.slice(0, 7)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw bad('Month is not valid.')
  const admin = me.role === 'admin'
  const own = (r: Row) => admin || r.userId === me.id
  const users = admin ? await store.all('users') : [me]
  return {
    me: publicUser(me), settings: s, today, time: clock(s.timezone).time, month,
    users: users.map(publicUser).sort((a, b) => a.name.localeCompare(b.name)),
    attendance: (await store.all('attendance')).filter((r) => own(r) && (r.date.startsWith(month) || r.date === today)),
    leaves: (await store.all('leaves')).filter(own).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    holidays: (await store.all('holidays')).sort((a, b) => a.date.localeCompare(b.date)),
  }
}
async function postCheck({ store, me, body }: AuthCtx) {
  const s = await settings(store)
  const day = workDate(s), now = clock(s.timezone).time, id = `${me.id}_${day}`
  const rec = (await store.all('attendance')).find((r) => r.id === id)
  if (body.action === 'in') {
    if (rec) throw new AppError(409, 'You already checked in today.')
    await store.insert('attendance', [{ id, userId: me.id, employee: me.name, date: day, checkIn: now, checkOut: '', status: recordStatus(s, now, ''), note: '', editedBy: '' }])
  } else if (body.action === 'out') {
    if (!rec) throw new AppError(409, 'Check in first.')
    if (rec.checkOut) throw new AppError(409, 'You already checked out today.')
    await store.update('attendance', id, { checkOut: now, status: recordStatus(s, rec.checkIn, now) })
  } else throw bad('Unknown action.')
}
async function postPassword({ req, store, me, body }: AuthCtx) {
  const keys: [string, number][] = [[`pw|${me.id}`, 6]]
  limit(keys)
  if (!(await checkPassword(String(body.current ?? ''), me.passwordHash))) { failed(keys); throw bad('Current password is wrong.') }
  const patch = { passwordHash: await hashPassword(password(body.password)), sessionVersion: String(Number(me.sessionVersion) + 1) }
  await store.update('users', me.id, patch)
  return withSession(req, { ...me, ...patch })
}
async function postLeave({ store, me, body }: AuthCtx) {
  const from = date(body.from, 'From date'), to = date(body.to, 'To date')
  if (to < from) throw bad('To date must be after the from date.')
  if (Date.parse(to) - Date.parse(from) > 366 * 86400000) throw bad('A leave request can cover one year at most.')
  if (!LEAVE_TYPES.includes(body.type)) throw bad('Choose a leave type.')
  if ((await store.all('leaves')).some((l) => l.userId === me.id && l.status !== 'rejected' && l.from <= to && from <= l.to)) throw new AppError(409, 'You already have a leave request for these dates.')
  await store.insert('leaves', [{ id: randomUUID(), userId: me.id, employee: me.name, type: body.type, from, to, reason: text(body.reason, 'Reason', 500), status: 'pending', decidedBy: '', createdAt: new Date().toISOString() }])
}
async function deleteLeave({ store, me, id }: AuthCtx) {
  const l = (await store.all('leaves')).find((r) => r.id === id && (r.userId === me.id || me.role === 'admin'))
  if (!l) throw new AppError(404, 'Leave request not found.')
  if (l.status !== 'pending' && me.role !== 'admin') throw new AppError(409, 'This request was already decided. Ask your admin to change it.')
  await store.remove('leaves', id)
}

/* ---------- admin routes ---------- */
async function userFields(store: Store, body: Body, id: string) {
  const f: Row = {
    name: text(body.name, 'Name'), email: email(body.email), code: text(body.code, 'Employee code', 30),
    department: text(body.department, 'Department', 100, false), designation: text(body.designation, 'Job title', 100, false),
    joinDate: date(body.joinDate, 'Joining date'), role: body.role === 'admin' ? 'admin' : 'employee', active: body.active === 'no' ? 'no' : 'yes',
  }
  const others = (await store.all('users')).filter((u) => u.id !== id)
  if (others.some((u) => u.email.toLowerCase() === f.email)) throw new AppError(409, 'Another employee already uses this email.')
  if (others.some((u) => u.code.toLowerCase() === f.code.toLowerCase())) throw new AppError(409, 'Another employee already uses this code.')
  return f
}
async function postUser({ store, body }: AuthCtx) {
  const f = await userFields(store, body, '')
  await store.insert('users', [{ ...f, id: randomUUID(), passwordHash: await hashPassword(password(body.password)), sessionVersion: '1' }])
}
async function patchUser({ store, body, id, me }: AuthCtx) {
  const f = await userFields(store, body, id)
  if (id === me.id && !isAdmin(f)) throw bad('You cannot remove your own admin access or deactivate yourself.')
  const old = (await store.all('users')).find((u) => u.id === id)
  if (!old) throw new AppError(404, 'Employee not found.')
  if (body.password) {
    if (id === me.id) throw bad('Use "Change password" for your own account.')
    f.passwordHash = await hashPassword(password(body.password))
    f.sessionVersion = String(Number(old.sessionVersion) + 1)
  }
  await store.update('users', id, f)
}
async function postAttendance({ store, body, me }: AuthCtx) {
  const s = await settings(store)
  const user = (await store.all('users')).find((u) => u.id === body.userId)
  if (!user) throw bad('Choose an employee.')
  const day = date(body.date), checkIn = time(body.checkIn, 'Check-in time'), checkOut = time(body.checkOut, 'Check-out time', false)
  if (day > workDate(s)) throw bad('Attendance cannot be added for a future date.')
  const id = `${user.id}_${day}`
  const f = { checkIn, checkOut, status: recordStatus(s, checkIn, checkOut), note: text(body.note, 'Note', 300, false), editedBy: me.name }
  if ((await store.all('attendance')).some((r) => r.id === id)) await store.update('attendance', id, f)
  else await store.insert('attendance', [{ id, userId: user.id, employee: user.name, date: day, ...f }])
}
async function patchLeave({ store, body, id, me }: AuthCtx) {
  if (!['approved', 'rejected'].includes(body.status)) throw bad('Unknown decision.')
  await store.update('leaves', id, { status: body.status, decidedBy: me.name })
}
async function postHoliday({ store, body }: AuthCtx) {
  const day = date(body.date)
  if ((await store.all('holidays')).some((h) => h.date === day)) throw new AppError(409, 'This date is already a holiday.')
  await store.insert('holidays', [{ id: day, date: day, name: text(body.name, 'Holiday name') }])
}
async function getStorage() {
  const c = readConfig()
  return {
    provider: c.provider, canWrite: canWrite(),
    spreadsheetId: c.sheets.spreadsheetId, clientEmail: c.sheets.clientEmail, hasKey: Boolean(c.sheets.privateKey),
    host: c.mysql.host, port: String(c.mysql.port), user: c.mysql.user, database: c.mysql.database, ssl: c.mysql.ssl, hasPassword: Boolean(c.mysql.password),
  }
}
async function postStorage({ req, store, me, body }: AuthCtx) {
  if (!canWrite()) throw bad('On Vercel, change the storage with environment variables and redeploy.')
  const next = storageConfig(body), target = await openStore(next)
  const users = await target.all('users')
  if (body.test) return { message: users.length ? `Connected. This storage already has ${users.length} user(s).` : 'Connected. This storage is empty and ready.' }
  const here = JSON.stringify(readConfig()) === JSON.stringify(next)
  if (here) return { message: 'This storage is already in use.' }
  if (users.length) {
    const same = users.find((u) => u.email.toLowerCase() === me.email.toLowerCase() && isAdmin(u))
    if (!same) throw new AppError(409, 'That storage already has data from a different admin. Use an empty one.')
    if (!body.useExisting) throw new AppError(409, `That storage already has ${users.length} user(s). Its own data will be used and nothing will be copied from the current storage.`, 'existing')
    saveConfig(next)
    return withSession(req, same, { message: 'Storage changed. The data already saved there is now in use.' })
  }
  // users are copied last: an interrupted copy can then simply be repeated
  for (const t of [...TABLE_NAMES.filter((n) => n !== 'users'), 'users' as const]) {
    const have = new Set((await target.all(t)).map((r) => r.id))
    const rows = (await store.all(t)).filter((r) => !have.has(r.id))
    if (rows.length) await target.insert(t, rows)
  }
  saveConfig(next)
  return { message: 'Storage changed and all data copied.' }
}

/* ---------- router ---------- */
const PUBLIC: Record<string, (c: Ctx) => Promise<unknown>> = {
  'GET state': getState, 'POST setup': (c) => locked(() => postSetup(c)), 'POST login': postLogin, 'POST logout': postLogout,
}
const MEMBER: Record<string, (c: AuthCtx) => Promise<unknown>> = {
  'GET data': getData, 'POST check': postCheck, 'POST password': postPassword, 'POST leaves': postLeave, 'DELETE leaves': deleteLeave,
}
const ADMIN: Record<string, (c: AuthCtx) => Promise<unknown>> = {
  'POST users': postUser, 'PATCH users': patchUser, 'POST attendance': postAttendance, 'DELETE attendance': ({ store, id }) => store.remove('attendance', id),
  'PATCH leaves': patchLeave, 'POST holidays': postHoliday, 'DELETE holidays': ({ store, id }) => store.remove('holidays', id),
  'POST settings': ({ store, body }) => saveSettings(store, settingValues(body)), 'GET storage': getStorage, 'POST storage': postStorage,
}

async function handle(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    const [name, id = ''] = (await params).path
    const key = `${req.method} ${name}`
    let body: Body = {}
    if (req.method !== 'GET') {
      const origin = req.headers.get('origin'), host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
      if (origin && (!URL.canParse(origin) || new URL(origin).host !== host)) throw new AppError(403, 'Request blocked: wrong website address.')
      if (!req.headers.get('content-type')?.includes('application/json')) throw bad('JSON expected.')
      const j = await req.json().catch(() => null)
      if (!j || typeof j !== 'object') throw bad('JSON expected.')
      body = j
    }
    let out: unknown
    if (Object.hasOwn(PUBLIC, key)) out = await PUBLIC[key]({ req, body, id })
    else {
      const fn = Object.hasOwn(MEMBER, key) ? MEMBER[key] : Object.hasOwn(ADMIN, key) ? ADMIN[key] : null
      if (!fn) throw new AppError(404, 'Not found.')
      const run = async () => {
        if (!isConfigured(readConfig())) throw new AppError(401, 'Setup is not complete.')
        const store = await getStore()
        const me = await currentUser(req, store)
        if (!me) throw new AppError(401, 'Please sign in.')
        if (Object.hasOwn(ADMIN, key) && me.role !== 'admin') throw new AppError(403, 'Only an admin can do this.')
        return fn({ req, body, id, store, me })
      }
      out = await (req.method === 'GET' ? run() : locked(run))
    }
    return out instanceof NextResponse ? out : NextResponse.json(out ?? { ok: true })
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    console.error(e)
    return NextResponse.json({ error: 'Something went wrong on the server. Check the server log.' }, { status: 500 })
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE }

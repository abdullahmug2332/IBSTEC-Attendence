import { randomUUID, timingSafeEqual } from 'node:crypto'
import { NextResponse, after, type NextRequest } from 'next/server'
import { COOKIE, MAX_AGE, checkPassword, failed, hashPassword, limit, makeSession, readSession, succeeded } from '@/lib/auth'
import { DEFAULT_SETTINGS, LEAVE_TYPES, addDays, breakEvents, clock, distance, duration, evaluate, holidayOn, isWorkday, offset, range12, rulesFor, span, time12, todayOf, workDate, type Break, type Org, type Row, type Rules, type Settings } from '@/lib/calc'
import { AppError, canWrite, isConfigured, readConfig, saveConfig, type Config, type Provider } from '@/lib/config'
import { clientIp, ipAllowed, splitIps, validIp } from '@/lib/net'
import { deviceId, pushKey, pushTo, validEndpoint } from '@/lib/push'
import { TABLES, TABLE_NAMES, getStore, locked, openStore, type Store, type Table } from '@/lib/store'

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
async function getOrg(store: Store): Promise<Org> {
  return { settings: await settings(store), shifts: await store.all('shifts'), teams: await store.all('teams') }
}
const isDayOff = async (store: Store, r: Rules, user: Row, day: string) => !isWorkday(r, day) || Boolean(holidayOn(await store.all('holidays'), user.teamId, day))
async function saveSettings(store: Store, values: Row) {
  const have = new Map((await store.all('settings')).map((r) => [r.id, r.value]))
  const add = Object.entries(values).filter(([id]) => !have.has(id)).map(([id, value]) => ({ id, value }))
  for (const [id, value] of Object.entries(values)) if (have.has(id) && have.get(id) !== value) await store.update('settings', id, { value })
  if (add.length) await store.insert('settings', add)
}
const num = (v: unknown, name: string, max: number, min = 0) => {
  const n = Number(v)
  if (String(v ?? '').trim() === '' || !Number.isFinite(n) || n < min || n > max) throw bad(`${name} must be between ${min} and ${max}.`)
  return String(n)
}
function workdays(v: unknown) {
  const days = [...new Set(String(v ?? '').split(','))].filter((d) => /^[0-6]$/.test(d)).sort()
  if (!days.length) throw bad('Choose at least one working day.')
  return days.join(',')
}
function hoursRange(start: unknown, end: unknown) {
  const a = time(start, 'Start time'), b = time(end, 'End time')
  if (a === b) throw bad('Start and end time cannot be the same.')
  return [a, b]
}
/** Checks a break list: every break is inside the working hours and none overlap. */
function breakValues(v: unknown, start: string, end: string) {
  let list: unknown
  try { list = JSON.parse(String(v || '[]')) } catch { throw bad('The break list is not valid.') }
  if (!Array.isArray(list) || list.length > 12) throw bad('Add 12 breaks at most.')
  const length = span(start, end), hrs = { start, end }
  const out = list.map((b: Body): Break => ({ name: text(b?.name, 'Break name', 40), start: time(b?.start, 'Break start'), end: time(b?.end, 'Break end'), ...(b?.paid ? { paid: true } : {}) })).sort((a, b) => offset(hrs, a.start) - offset(hrs, b.start))
  let last = 0
  for (const b of out) {
    const from = offset(hrs, b.start), size = span(b.start, b.end)
    if (!size || from < 0 || from + size > length) throw bad(`The break "${b.name}" (${range12(b.start, b.end)}) must be inside the working hours ${range12(start, end)}.`)
    if (from < last) throw bad(`The break "${b.name}" overlaps another break.`)
    last = from + size
  }
  return JSON.stringify(out)
}
function ruleValues(b: Body) {
  const [start, end] = hoursRange(b.start, b.end)
  return { start, end, workingDays: workdays(b.workingDays), graceMinutes: num(b.graceMinutes, 'Grace minutes', 240), halfDayHours: num(b.halfDayHours, 'Half-day hours', 12), breaks: breakValues(b.breaks, start, end) }
}
const yes = (v: unknown) => (v === 'yes' ? 'yes' : 'no')
/** Checks a complete settings object. Forms send only their own part; the rest comes from the saved values. */
function settingValues(b: Body): Settings {
  const timezone = text(b.timezone, 'Time zone', 60)
  try { clock(timezone) } catch { throw bad('Time zone is not valid. Example: Asia/Karachi') }
  const [officeStart, officeEnd] = hoursRange(b.officeStart, b.officeEnd)
  if (!/^#[0-9a-f]{6}$/i.test(b.accent)) throw bad('Choose a valid color.')
  const logo = text(b.logo, 'Logo', 45000, false)
  if (logo && !/^data:image\/(png|jpeg|webp);base64,[\w+/=]+$/.test(logo)) throw bad('The logo must be a PNG or JPG picture.')
  const ips = splitIps(String(b.ipAllow ?? ''))
  const wrong = ips.find((i) => !validIp(i))
  if (wrong) throw bad(`"${wrong.slice(0, 40)}" is not a valid IP address.`)
  if (ips.length > 50) throw bad('You can add 50 IP addresses at most.')
  if (b.ipEnabled === 'yes' && !ips.length) throw bad('Add at least one office IP address first.')
  const geo = b.geoEnabled === 'yes'
  return {
    companyName: text(b.companyName, 'Company name'), logo, accent: b.accent.toLowerCase(), defaultTheme: ['light', 'dark'].includes(b.defaultTheme) ? b.defaultTheme : 'system',
    timezone, officeStart, officeEnd, graceMinutes: num(b.graceMinutes, 'Grace minutes', 240), halfDayHours: num(b.halfDayHours, 'Half-day hours', 12), workingDays: workdays(b.workingDays), breaks: breakValues(b.breaks, officeStart, officeEnd),
    notifyCheckins: yes(b.notifyCheckins), notifyBreaks: yes(b.notifyBreaks), ipEnabled: yes(b.ipEnabled), ipAllow: ips.join(', '), geoEnabled: yes(b.geoEnabled),
    geoLat: geo || b.geoLat ? num(b.geoLat, 'Latitude', 90, -90) : '', geoLng: geo || b.geoLng ? num(b.geoLng, 'Longitude', 180, -180) : '', geoRadius: num(b.geoRadius, 'Allowed distance', 10000, 20),
    quotaAnnual: num(b.quotaAnnual, 'Annual leave', 366), quotaSick: num(b.quotaSick, 'Sick leave', 366), quotaCasual: num(b.quotaCasual, 'Casual leave', 366),
  }
}
/** Keeps the log tables small. Neither function may ever block the real action. */
async function trim(store: Store, table: Table, keep: number) {
  const rows = await store.all(table)
  if (rows.length > keep + 200) await store.remove(table, rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(0, rows.length - keep).map((r) => r.id))
}
async function notify(store: Store, userIds: string[], title: string, body: string, page: string) {
  if (!userIds.length) return
  const createdAt = new Date().toISOString()
  try {
    await store.insert('notifications', userIds.map((userId) => ({ id: randomUUID(), userId, title, body: body.slice(0, 300), page, createdAt })))
    await trim(store, 'notifications', 1000)
  } catch (e) { console.error('Notification not saved', e) }
  after(() => pushTo(store, userIds, { title, body: body.slice(0, 200), page })) // sent after the reply, so nobody waits for it
}
async function audit(store: Store, actor: string, action: string) {
  try {
    await store.insert('audit', [{ id: randomUUID(), createdAt: new Date().toISOString(), actor, action: action.slice(0, 500) }])
    await trim(store, 'audit', 2000)
  } catch (e) { console.error('Audit entry not saved', e) }
}
const adminIds = async (store: Store, except = '') => (await store.all('users')).filter((u) => isAdmin(u) && u.id !== except).map((u) => u.id)
const publicUser = ({ passwordHash: _p, sessionVersion: _s, seenAt: _a, ...u }: Row) => u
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
  const { companyName, accent, defaultTheme, logo } = await settings(store)
  const out = { setup: false, me: me ? publicUser(me) : null, companyName, accent, defaultTheme, logo }
  return me ? withSession(req, me, out) : out // opening the app renews the sign-in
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
  const ip = clientIp(req.headers)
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
/** Break alerts are worked out from the schedule when someone looks, so no background job is needed. */
function breakAlerts(me: Row, users: Row[], attendance: Row[], org: Org, at: Date) {
  const time = clock(org.settings.timezone, at).time, minute = Math.floor(at.getTime() / 60000) * 60000, d = { ...org, now: at.toISOString() }
  const groups = new Map<string, Row>(), out: Row[] = []
  for (const u of users) {
    if (u.active !== 'yes') continue
    const r = rulesFor(u, org), rec = r.breaks.length ? attendance.find((a) => a.userId === u.id && a.date === todayOf(d, u)) : undefined
    if (!rec) continue
    for (const e of breakEvents(r, rec, time)) {
      const createdAt = new Date(minute - e.ago * 60000).toISOString(), id = `break-${r.key}-${rec.date}-${e.b.start}-${e.type}`
      const title = `${e.b.name} ${e.type === 'start' ? 'started' : 'ended'}`
      if (u.id === me.id) out.push({ id, userId: me.id, title, body: e.type === 'start' ? `Until ${time12(e.b.end)}` : 'Time to go back to work', page: 'Overview', createdAt })
      else if (me.role === 'admin' && org.settings.notifyBreaks === 'yes') {
        const g = groups.get(id)
        if (g) g.count = String(Number(g.count) + 1)
        else groups.set(id, { id: `${id}-team`, userId: me.id, title: `${title}: ${r.name}`, body: range12(e.b.start, e.b.end), page: 'Overview', createdAt, count: '1' })
      }
    }
  }
  return [...out, ...[...groups.values()].map(({ count, ...g }) => ({ ...g, body: `${g.body}, ${count} at work` }))]
}
async function getData({ req, store, me }: AuthCtx) {
  const org = await getOrg(store), all = org.settings, q = req.nextUrl.searchParams, admin = me.role === 'admin', at = new Date()
  const today = workDate(rulesFor(me, org), all.timezone, at)
  const month = q.get('month') || today.slice(0, 7)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw bad('Month is not valid.')
  const range = q.get('from') ? { from: date(q.get('from'), 'From date'), to: date(q.get('to'), 'To date') } : null
  if (range && (range.to < range.from || Date.parse(range.to) - Date.parse(range.from) > 366 * 86400000)) throw bad('Choose a period of up to one year.')
  // an admin can ask for one person; an employee always gets only their own rows
  const only = admin ? q.get('user') : me.id, own = (r: Row) => !only || r.userId === only, mine = (r: Row) => admin || !r.teamId || r.teamId === me.teamId
  const recent = addDays(today, -2)
  const newest = (a: Row, b: Row) => b.createdAt.localeCompare(a.createdAt)
  const users = (await store.all('users')).filter((u) => !only || u.id === only), attendance = (await store.all('attendance')).filter(own)
  return {
    me: publicUser(me), today, now: at.toISOString(), time: clock(all.timezone, at).time, month,
    settings: admin ? all : { ...all, ipAllow: '', geoLat: '', geoLng: '' },
    teams: org.teams.filter((t) => admin || t.id === me.teamId).sort((a, b) => a.name.localeCompare(b.name)), shifts: org.shifts.filter((x) => admin || x.id === me.shiftId),
    users: users.map(publicUser).sort((a, b) => a.name.localeCompare(b.name)),
    attendance: attendance.filter((r) => (range ? r.date >= range.from && r.date <= range.to : r.date.startsWith(month) || r.date >= recent)),
    leaves: (await store.all('leaves')).filter(own).sort(newest), corrections: (await store.all('corrections')).filter(own).sort(newest),
    holidays: (await store.all('holidays')).filter(mine).sort((a, b) => a.date.localeCompare(b.date)),
    announcements: (await store.all('announcements')).filter(mine).sort(newest).slice(0, 50),
    notifications: [...(await store.all('notifications')).filter((n) => n.userId === me.id), ...breakAlerts(me, users, attendance, org, at)].sort(newest).slice(0, 30), seenAt: me.seenAt, pushKey: pushKey(),
  }
}
function checkPlace(req: NextRequest, s: Settings, body: Body) {
  if (s.ipEnabled === 'yes') {
    const ip = clientIp(req.headers)
    if (!ipAllowed(ip, s.ipAllow)) throw new AppError(403, `You can check in only from the office network. Your address is ${ip || 'unknown'}.`)
  }
  if (s.geoEnabled === 'yes') {
    if (typeof body.lat !== 'number' || typeof body.lng !== 'number') throw new AppError(403, 'Allow location access in your browser to check in.')
    const m = distance(body.lat, body.lng, Number(s.geoLat), Number(s.geoLng))
    if (!(m <= Number(s.geoRadius))) throw new AppError(403, `You are about ${m} m from the office. Check in is allowed within ${s.geoRadius} m.`)
  }
}
async function postCheck({ req, store, me, body }: AuthCtx) {
  const org = await getOrg(store), s = org.settings, rules = rulesFor(me, org)
  const day = workDate(rules, s.timezone), now = clock(s.timezone).time, id = `${me.id}_${day}`
  const rec = (await store.all('attendance')).find((r) => r.id === id), off = await isDayOff(store, rules, me, day)
  const place = () => { if (org.teams.find((t) => t.id === me.teamId)?.place !== 'anywhere') checkPlace(req, s, body) }
  const tell = async (title: string) => { if (s.notifyCheckins === 'yes') await notify(store, await adminIds(store, me.id), title, `${time12(now)}, ${rules.name}`, 'Attendance') }
  if (body.action === 'in') {
    if (rec) throw new AppError(409, 'You already checked in today.')
    place()
    const row = { id, userId: me.id, employee: me.name, date: day, checkIn: now, checkOut: '', note: '', editedBy: '', breakStart: '' }
    const result = evaluate(rules, row, off), late = Number(result.late) ? `${duration(Number(result.late))} late` : ''
    await store.insert('attendance', [{ ...row, ...result }])
    await tell(`${me.name} checked in${late && `, ${late}`}`)
    return { message: `Checked in at ${time12(now)}${late && `, ${late}`}` }
  }
  if (body.action !== 'out') throw bad('Unknown action.')
  if (!rec) throw new AppError(409, 'Check in first.')
  if (rec.checkOut) throw new AppError(409, 'You already checked out today.')
  place()
  await store.update('attendance', id, { checkOut: now, breakStart: '', ...evaluate(rules, { ...rec, checkOut: now }, off) })
  await tell(`${me.name} checked out`)
  return { message: `Checked out at ${time12(now)}` }
}
async function postDevice({ store, me, body }: AuthCtx) {
  const endpoint = text(body.endpoint, 'Device address', 1000), p256dh = text(body.keys?.p256dh, 'Device key', 200), auth = text(body.keys?.auth, 'Device key', 100)
  if (!validEndpoint(endpoint)) throw bad('This browser is not supported for phone alerts.')
  const id = deviceId(endpoint), old = (await store.all('devices')).find((d) => d.id === id)
  if (old?.userId === me.id && old.p256dh === p256dh && old.auth === auth) return
  if (old) await store.update('devices', id, { userId: me.id, p256dh, auth })
  else await store.insert('devices', [{ id, userId: me.id, endpoint, p256dh, auth, createdAt: new Date().toISOString() }])
}
async function deleteDevice({ store, me, body }: AuthCtx) {
  const id = deviceId(String(body.endpoint ?? ''))
  if ((await store.all('devices')).some((d) => d.id === id && d.userId === me.id)) await store.remove('devices', [id])
}
async function postSeen({ store, me }: AuthCtx) { await store.update('users', me.id, { seenAt: new Date().toISOString() }) }
async function postCorrection({ store, me, body }: AuthCtx) {
  const org = await getOrg(store), day = date(body.date)
  if (day > workDate(rulesFor(me, org), org.settings.timezone)) throw bad('You cannot correct a future date.')
  if ((await store.all('corrections')).some((c) => c.userId === me.id && c.date === day && c.status === 'pending')) throw new AppError(409, 'You already have a pending request for this date.')
  await store.insert('corrections', [{ id: randomUUID(), userId: me.id, employee: me.name, date: day, checkIn: time(body.checkIn, 'Check-in time'), checkOut: time(body.checkOut, 'Check-out time', false), reason: text(body.reason, 'Reason', 500), status: 'pending', decidedBy: '', createdAt: new Date().toISOString() }])
  await notify(store, await adminIds(store, me.id), 'Attendance correction request', `${me.name} asked to correct ${day}`, 'Corrections')
}
async function deleteCorrection({ store, me, id }: AuthCtx) {
  const c = (await store.all('corrections')).find((r) => r.id === id && (r.userId === me.id || me.role === 'admin'))
  if (!c) throw new AppError(404, 'Request not found.')
  if (c.status !== 'pending' && me.role !== 'admin') throw new AppError(409, 'This request was already decided.')
  await store.remove('corrections', [id])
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
  await notify(store, await adminIds(store, me.id), 'New leave request', `${me.name}: ${body.type}, ${from} to ${to}`, 'Leave requests')
}
async function deleteLeave({ store, me, id }: AuthCtx) {
  const l = (await store.all('leaves')).find((r) => r.id === id && (r.userId === me.id || me.role === 'admin'))
  if (!l) throw new AppError(404, 'Leave request not found.')
  if (l.status !== 'pending' && me.role !== 'admin') throw new AppError(409, 'This request was already decided. Ask your admin to change it.')
  await store.remove('leaves', [id])
}

/* ---------- admin routes ---------- */
function userFields(users: Row[], { shifts, teams }: Org, body: Body, id: string) {
  const f: Row = {
    name: text(body.name, 'Name'), email: email(body.email), code: text(body.code, 'Employee code', 30), phone: text(body.phone, 'Phone', 30, false),
    department: text(body.department, 'Department', 100, false), designation: text(body.designation, 'Job title', 100, false),
    joinDate: date(body.joinDate, 'Joining date'), role: body.role === 'admin' ? 'admin' : 'employee', active: body.active === 'no' ? 'no' : 'yes', shiftId: text(body.shiftId, 'Shift', 100, false),
    teamId: text(body.teamId, 'Team', 100, false), workingDays: body.workingDays ? workdays(body.workingDays) : '',
  }
  if (f.teamId && !teams.some((t) => t.id === f.teamId)) throw bad('This team no longer exists.')
  const shift = shifts.find((x) => x.id === f.shiftId)
  if (f.shiftId && !shift) throw bad('This shift no longer exists.')
  if (shift?.teamId && shift.teamId !== f.teamId) throw bad(`The shift "${shift.name}" belongs to another team.`)
  const others = users.filter((u) => u.id !== id)
  if (others.some((u) => u.email.toLowerCase() === f.email)) throw new AppError(409, `Another employee already uses the email ${f.email}.`)
  if (others.some((u) => u.code.toLowerCase() === f.code.toLowerCase())) throw new AppError(409, `Another employee already uses the code ${f.code}.`)
  return f
}
const newUser = async (f: Row, pw: unknown): Promise<Row> => ({ ...f, id: randomUUID(), passwordHash: await hashPassword(password(pw)), sessionVersion: '1', seenAt: '' })
async function postUser({ store, body, me }: AuthCtx) {
  const u = await newUser(userFields(await store.all('users'), await getOrg(store), body, ''), body.password)
  await store.insert('users', [u])
  await audit(store, me.name, `Added employee ${u.name} (${u.code})`)
}
async function postImport({ store, body, me }: AuthCtx) {
  if (!Array.isArray(body.rows) || !body.rows.length || body.rows.length > 200) throw bad('Import 1 to 200 employees at a time.')
  const users = await store.all('users'), org = await getOrg(store), add: Row[] = []
  for (const [i, r] of body.rows.entries()) {
    try {
      const same = (a: string, b: unknown) => a.toLowerCase() === String(b).trim().toLowerCase()
      const teamId = r.team ? org.teams.find((t) => same(t.name, r.team))?.id : ''
      if (teamId === undefined) throw bad(`There is no team called "${r.team}".`)
      const shiftId = r.shift ? org.shifts.find((x) => same(x.name, r.shift) && (!x.teamId || x.teamId === teamId))?.id : ''
      if (shiftId === undefined) throw bad(`This team has no shift called "${r.shift}".`)
      add.push(await newUser(userFields([...users, ...add], org, { ...r, teamId, shiftId, workingDays: '', role: 'employee', active: 'yes' }, ''), r.password))
    } catch (e) { throw e instanceof AppError ? new AppError(e.status, `Row ${i + 2}: ${e.message} Nothing was imported.`) : e }
  }
  await store.insert('users', add)
  await audit(store, me.name, `Imported ${add.length} employees`)
  return { message: `${add.length} employees imported` }
}
async function patchUser({ store, body, id, me }: AuthCtx) {
  const users = await store.all('users'), f = userFields(users, await getOrg(store), body, id)
  if (id === me.id && !isAdmin(f)) throw bad('You cannot remove your own admin access or deactivate yourself.')
  const old = users.find((u) => u.id === id)
  if (!old) throw new AppError(404, 'Employee not found.')
  if (body.password) {
    if (id === me.id) throw bad('Use "Change password" for your own account.')
    f.passwordHash = await hashPassword(password(body.password))
    f.sessionVersion = String(Number(old.sessionVersion) + 1)
  }
  await store.update('users', id, f)
  await audit(store, me.name, `Updated employee ${f.name} (${f.code})${body.password ? ' and set a new password' : ''}${old.active !== f.active ? (f.active === 'yes' ? ', activated' : ', deactivated') : ''}`)
}
async function writeAttendance(store: Store, me: Row, body: Body) {
  const org = await getOrg(store)
  const user = (await store.all('users')).find((u) => u.id === body.userId)
  if (!user) throw bad('Choose an employee.')
  const rules = rulesFor(user, org)
  const day = date(body.date), checkIn = time(body.checkIn, 'Check-in time'), checkOut = time(body.checkOut, 'Check-out time', false)
  if (day > workDate(rules, org.settings.timezone)) throw bad('Attendance cannot be added for a future date.')
  const id = `${user.id}_${day}`, old = (await store.all('attendance')).find((r) => r.id === id)
  const f: Row = { checkIn, checkOut, breakStart: '', note: text(body.note, 'Note', 300, false), editedBy: me.name }
  Object.assign(f, evaluate(rules, { ...f, date: day }, await isDayOff(store, rules, user, day)))
  if (old) await store.update('attendance', id, f)
  else await store.insert('attendance', [{ id, userId: user.id, employee: user.name, date: day, ...f }])
  await audit(store, me.name, `Set attendance of ${user.name} on ${day}: ${old ? `${time12(old.checkIn)} - ${time12(old.checkOut) || 'open'} changed to ` : ''}${time12(checkIn)} - ${time12(checkOut) || 'open'}`)
}
async function deleteAttendance({ store, id, me }: AuthCtx) {
  const r = (await store.all('attendance')).find((x) => x.id === id)
  if (!r) return
  await store.remove('attendance', [id])
  await audit(store, me.name, `Deleted attendance of ${r.employee} on ${r.date} (${time12(r.checkIn)} - ${time12(r.checkOut) || 'open'})`)
}
async function decide(c: AuthCtx, table: 'leaves' | 'corrections') {
  const { store, body, id, me } = c
  if (!['approved', 'rejected'].includes(body.status)) throw bad('Unknown decision.')
  const r = (await store.all(table)).find((x) => x.id === id)
  if (!r) throw new AppError(404, 'This request no longer exists.')
  if (table === 'corrections') {
    if (r.status !== 'pending') throw new AppError(409, 'This request was already decided.')
    if (body.status === 'approved') await writeAttendance(store, me, { ...r, note: `Correction: ${r.reason}`.slice(0, 300) })
  }
  await store.update(table, id, { status: body.status, decidedBy: me.name })
  const what = table === 'leaves' ? `leave ${r.from} to ${r.to}` : `correction for ${r.date}`
  await notify(store, r.userId === me.id ? [] : [r.userId], `Your ${table === 'leaves' ? 'leave' : 'correction'} was ${body.status}`, `${what} (by ${me.name})`, table === 'leaves' ? 'Leave requests' : 'Corrections')
  await audit(store, me.name, `${body.status === 'approved' ? 'Approved' : 'Rejected'} ${what} of ${r.employee}`)
}
async function audience(store: Store, v: unknown) {
  const teamId = text(v, 'Team', 100, false), team = (await store.all('teams')).find((t) => t.id === teamId)
  if (teamId && !team) throw bad('This team no longer exists.')
  return { teamId, label: team?.name ?? 'everyone' }
}
async function postHoliday({ store, body, me }: AuthCtx) {
  const day = date(body.date), name = text(body.name, 'Holiday name'), { teamId, label } = await audience(store, body.teamId)
  if (holidayOn(await store.all('holidays'), teamId, day)) throw new AppError(409, `This date is already a holiday for ${label}.`)
  await store.insert('holidays', [{ id: teamId ? `${day}_${teamId}` : day, date: day, name, teamId }])
  await audit(store, me.name, `Added holiday ${name} on ${day} for ${label}`)
}
async function saveTeam({ store, body, id, me }: AuthCtx) {
  const quota = (v: unknown, n: string) => (String(v ?? '').trim() === '' ? '' : num(v, n, 366))
  const f = { name: text(body.name, 'Team name', 60), ...ruleValues(body), place: body.place === 'anywhere' ? 'anywhere' : '', quotaAnnual: quota(body.quotaAnnual, 'Annual leave'), quotaSick: quota(body.quotaSick, 'Sick leave'), quotaCasual: quota(body.quotaCasual, 'Casual leave') }
  if ((await store.all('teams')).some((x) => x.id !== id && x.name.toLowerCase() === f.name.toLowerCase())) throw new AppError(409, 'Another team already has this name.')
  if (id) await store.update('teams', id, f)
  else await store.insert('teams', [{ id: randomUUID(), ...f }])
  await audit(store, me.name, `Saved team ${f.name} (${range12(f.start, f.end)})`)
}
async function deleteTeam({ store, id, me }: AuthCtx) {
  const n = (await store.all('users')).filter((u) => u.teamId === id).length
  if (n) throw new AppError(409, `${n} employee(s) are in this team. Move them to another team first.`)
  for (const t of ['shifts', 'holidays', 'announcements'] as const) {
    const ids = (await store.all(t)).filter((r) => r.teamId === id).map((r) => r.id)
    if (ids.length) await store.remove(t, ids)
  }
  const name = (await store.all('teams')).find((t) => t.id === id)?.name
  await store.remove('teams', [id])
  if (name) await audit(store, me.name, `Deleted team ${name} with its shifts, holidays and announcements`)
}
async function saveShift({ store, body, id, me }: AuthCtx) {
  const shifts = await store.all('shifts'), { teamId } = await audience(store, body.teamId)
  const f = { name: text(body.name, 'Shift name', 60), ...ruleValues(body), teamId }
  if (shifts.some((x) => x.id !== id && x.teamId === teamId && x.name.toLowerCase() === f.name.toLowerCase())) throw new AppError(409, 'This team already has a shift with this name.')
  if (id && teamId && (await store.all('users')).some((u) => u.shiftId === id && u.teamId !== teamId)) throw new AppError(409, 'Employees from another team use this shift. Move them first.')
  if (id) await store.update('shifts', id, f)
  else await store.insert('shifts', [{ id: randomUUID(), ...f }])
  await audit(store, me.name, `Saved shift ${f.name} (${range12(f.start, f.end)})`)
}
async function deleteShift({ store, id, me }: AuthCtx) {
  const n = (await store.all('users')).filter((u) => u.shiftId === id).length
  if (n) throw new AppError(409, `${n} employee(s) use this shift. Move them to another shift first.`)
  await store.remove('shifts', [id])
  await audit(store, me.name, 'Deleted a shift')
}
async function postAnnouncement({ store, body, me }: AuthCtx) {
  const title = text(body.title, 'Title', 120), message = text(body.body, 'Message', 2000), { teamId, label } = await audience(store, body.teamId)
  await store.insert('announcements', [{ id: randomUUID(), title, body: message, createdBy: me.name, createdAt: new Date().toISOString(), teamId }])
  await notify(store, (await store.all('users')).filter((u) => u.active === 'yes' && u.id !== me.id && (!teamId || u.teamId === teamId)).map((u) => u.id), title, message, 'Announcements')
  await audit(store, me.name, `Posted announcement "${title}" for ${label}`)
}
async function postSettings({ store, body, me }: AuthCtx) {
  const old = await settings(store), next = settingValues({ ...old, ...body })
  await saveSettings(store, next)
  const changed = Object.keys(next).filter((k) => next[k as keyof Settings] !== old[k as keyof Settings])
  if (changed.length) await audit(store, me.name, `Changed settings: ${changed.join(', ')}`)
}

/* ---------- backup, restore, reset ---------- */
async function getBackup({ store, me }: AuthCtx) {
  const tables: Record<string, Row[]> = {}
  for (const t of TABLE_NAMES) if (t !== 'notifications' && t !== 'devices') tables[t] = await store.all(t)
  await audit(store, me.name, 'Downloaded a backup')
  return { app: 'daymark-attendance', version: 1, createdAt: new Date().toISOString(), tables }
}
async function postRestore({ store, body, me }: AuthCtx) {
  if (body.app !== 'daymark-attendance' || typeof body.tables !== 'object' || !body.tables) throw bad('This is not a backup file from this software.')
  const plan: [Table, Row[]][] = []
  for (const t of TABLE_NAMES) {
    if (t === 'notifications' || t === 'devices' || t === 'settings' || !Array.isArray(body.tables[t])) continue
    const old = await store.all(t), have = new Set(old.map((r) => r.id)), mails = new Set(t === 'users' ? old.map((u) => u.email.toLowerCase()) : [])
    const rows: Row[] = []
    for (const raw of body.tables[t]) {
      if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id || raw.id.length > 100) throw bad(`The backup has a broken row in "${t}".`)
      const r: Row = Object.fromEntries(TABLES[t].map((c) => [c, String(raw[c] ?? '').slice(0, 5000)]))
      if (have.has(r.id) || (t === 'users' && mails.has(r.email.toLowerCase()))) continue
      if (t === 'users') { r.email = email(r.email); r.role = r.role === 'admin' ? 'admin' : 'employee'; r.active = r.active === 'no' ? 'no' : 'yes'; mails.add(r.email) }
      for (const c of ['date', 'from', 'to']) if (c in r) date(r[c], `A date in "${t}"`)
      have.add(r.id); rows.push(r)
    }
    if (rows.length) plan.push([t, rows])
  }
  for (const [t, rows] of plan) await store.insert(t, rows)
  const saved = body.tables.settings
  if (Array.isArray(saved)) await saveSettings(store, settingValues({ ...(await settings(store)), ...Object.fromEntries(saved.filter((r: Row) => r?.id in DEFAULT_SETTINGS && r.value).map((r: Row) => [r.id, String(r.value)])) }))
  const n = plan.reduce((k, [, r]) => k + r.length, 0)
  await audit(store, me.name, `Restored a backup (${n} records)`)
  return { message: `Backup restored: ${n} records added. Records that already existed were not changed.` }
}
/** Deletes every record. The storage connection and the signed-in admin always stay. */
async function postReset({ store, body, me }: AuthCtx) {
  if (body.confirm !== 'RESET') throw bad('Type RESET to confirm.')
  const keys: [string, number][] = [[`pw|${me.id}`, 6]]
  limit(keys)
  if (!(await checkPassword(String(body.password ?? ''), me.passwordHash))) { failed(keys); throw bad('Password is wrong.') }
  succeeded(keys)
  let n = 0
  for (const t of [...TABLE_NAMES.filter((x) => x !== 'users' && (x !== 'settings' || body.settings === 'on')), 'users' as const]) {
    const ids = (await store.all(t)).map((r) => r.id).filter((id) => id !== me.id)
    if (ids.length) await store.remove(t, ids)
    if (!['notifications', 'devices', 'audit', 'settings'].includes(t)) n += ids.length
  }
  if (me.shiftId || me.teamId || me.seenAt) await store.update('users', me.id, { shiftId: '', teamId: '', seenAt: '' })
  await audit(store, me.name, `Reset the database (${n} records deleted)`)
  return { message: `Fresh start ready. ${n} records were deleted. Your storage is still connected.` }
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
  await audit(target, me.name, `Moved the data to ${next.provider}`)
  return { message: 'Storage changed and all data copied.' }
}

/* ---------- router ---------- */
const PUBLIC: Record<string, (c: Ctx) => Promise<unknown>> = {
  'GET state': getState, 'POST setup': (c) => locked(() => postSetup(c)), 'POST login': postLogin, 'POST logout': postLogout,
}
const MEMBER: Record<string, (c: AuthCtx) => Promise<unknown>> = {
  'GET data': getData, 'POST check': postCheck, 'POST password': postPassword, 'POST seen': postSeen, 'POST devices': postDevice, 'DELETE devices': deleteDevice,
  'POST leaves': postLeave, 'DELETE leaves': deleteLeave, 'POST corrections': postCorrection, 'DELETE corrections': deleteCorrection,
}
const ADMIN: Record<string, (c: AuthCtx) => Promise<unknown>> = {
  'POST users': postUser, 'PATCH users': patchUser, 'POST import': postImport,
  'POST attendance': ({ store, me, body }) => writeAttendance(store, me, body), 'DELETE attendance': deleteAttendance,
  'PATCH leaves': (c) => decide(c, 'leaves'), 'PATCH corrections': (c) => decide(c, 'corrections'),
  'POST holidays': postHoliday, 'DELETE holidays': async ({ store, id, me }) => { await store.remove('holidays', [id]); await audit(store, me.name, `Deleted the holiday on ${id}`) },
  'POST teams': saveTeam, 'PATCH teams': saveTeam, 'DELETE teams': deleteTeam,
  'POST shifts': saveShift, 'PATCH shifts': saveShift, 'DELETE shifts': deleteShift,
  'POST announcements': postAnnouncement, 'DELETE announcements': ({ store, id }) => store.remove('announcements', [id]),
  'GET audit': async ({ store }) => (await store.all('audit')).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 300),
  'GET ip': async ({ req }) => ({ ip: clientIp(req.headers) }),
  'POST settings': postSettings, 'GET storage': getStorage, 'POST storage': postStorage,
  'POST backup': getBackup, 'POST restore': postRestore, 'POST reset': postReset,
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

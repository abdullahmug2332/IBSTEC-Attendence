'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Download, Fingerprint, LogOut, Pencil, Plus, Printer, Trash2, Upload, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LEAVE_TYPES, addDays, balances, breakStates, clock, dateRange, dayStatus, duration, hours, isWorkday, lateBy, leaveDays, monthDays, offset, range12, rulesFor, span, summarize, time12, todayOf, weekday, worked, type Row } from '@/lib/calc'
import { Badge, DAYS, DayPicker, Field, Form, Heading, Modal, PasswordField, Person, Table, api, csv, download, niceDate, type Data, type ViewProps } from './kit'
import { Columns, DAY_COLORS } from './chart'
import { Audience, TeamFilter, TimeField, inTeam } from './fields'
import { CorrectionForm } from './more-views'

const shift = (m: string, n: number) => { const [y, x] = m.split('-').map(Number); return new Date(Date.UTC(y, x - 1 + n, 1)).toISOString().slice(0, 7) }
const late = (d: Data, u: Row | undefined, a?: Row) => lateBy(rulesFor(u, d), a)
const missedOut = (d: Data, u: Row, a?: Row) => Boolean(a && !a.checkOut && a.date < todayOf(d, u))

function MonthPicker({ data, setMonth }: Pick<ViewProps, 'data' | 'setMonth'>) {
  return <div className="month-picker"><Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setMonth(shift(data.month, -1))}><ChevronLeft /></Button><strong>{niceDate(`${data.month}-01`, { month: 'long', year: 'numeric' })}</strong><Button variant="ghost" size="icon" aria-label="Next month" onClick={() => setMonth(shift(data.month, 1))}><ChevronRight /></Button></div>
}

const position = () => new Promise<{ lat: number; lng: number }>((ok, no) => navigator.geolocation
  ? navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), () => no(new Error('Allow location access in your browser to check in.')), { enableHighAccuracy: true, timeout: 15000 })
  : no(new Error('This browser cannot share a location.')))

export function CheckCard({ data, act }: ViewProps) {
  const rec = data.attendance.find((a) => a.userId === data.me.id && a.date === data.today), rules = rulesFor(data.me, data)
  const [now, setNow] = useState(data.time), [busy, setBusy] = useState(false)
  useEffect(() => { // follows the server clock, not the clock of this device
    const lag = Date.parse(data.now) - Date.now(), f = () => setNow(clock(data.settings.timezone, new Date(Date.now() + lag)).time)
    f(); const t = setInterval(f, 5000); return () => clearInterval(t)
  }, [data.now, data.settings.timezone])
  const send = async (action: string) => { setBusy(true); await act(async () => api('check', 'POST', { action, ...(needPlace ? await position() : {}) })); setBusy(false) }
  const needPlace = data.settings.geoEnabled === 'yes' && data.teams.find((t) => t.id === data.me.teamId)?.place !== 'anywhere'
  const lateMin = late(data, data.me, rec), off = ['off', 'holiday', 'leave'].includes(dayStatus(data, data.me, data.today))
  return (
    <section className="surface check-card">
      <div><p className="eyebrow">MY ATTENDANCE · {niceDate(data.today)}</p>
        <h2>{!rec ? (off ? 'You are off today' : 'You have not checked in yet') : rec.checkOut ? `Done for today: ${hours(worked(rec))}` : `Checked in at ${time12(rec.checkIn)}`}</h2>
        {lateMin > 0 && <p className="late-text">{duration(lateMin)} late</p>}
        <p className="page-subtitle">{rules.name}: {range12(rules.start, rules.end)}{rec?.checkOut && ` · In ${time12(rec.checkIn)}, out ${time12(rec.checkOut)}`}</p></div>
      <div className="check-actions"><span className="clock" aria-label="Time now">{time12(now)}</span>
        {!rec ? <Button size="lg" disabled={busy} onClick={() => send('in')}><Fingerprint /> Check in</Button>
          : !rec.checkOut ? <Button size="lg" disabled={busy} onClick={() => confirm('Check out for today?') && send('out')}><LogOut /> Check out</Button> : <Badge s={rec.status} />}</div>
      {rules.breaks.length > 0 && (!off || rec) && <BreakStatus breaks={breakStates(rules, now)} />}
    </section>
  )
}
/** Read-only for employees: the admin sets the times and the clock does the rest. */
function BreakStatus({ breaks }: { breaks: ReturnType<typeof breakStates> }) {
  const on = breaks.find((b) => b.state === 'active'), next = breaks.find((b) => b.state === 'upcoming')
  return <div className="break-status" role="group" aria-label="Break times"><p className={on ? 'break-on' : ''} role="status"><strong>{on ? `Break active: ${on.name}` : 'Break not active'}</strong> {on ? `until ${time12(on.end)}` : next ? `Next: ${next.name} at ${time12(next.start)}` : 'No more breaks today'}</p>
    <ul>{breaks.map((b) => <li key={b.start} className={`break-${b.state}`}>{b.name}, {range12(b.start, b.end)} <b>{{ active: 'Active', upcoming: 'Upcoming', done: 'Ended' }[b.state]}</b></li>)}</ul></div>
}
function Reminder({ data }: { data: Data }) {
  const r = rulesFor(data.me, data), rec = data.attendance.find((a) => a.userId === data.me.id && a.date === data.today), now = offset(r, data.time), off = !isWorkday(r, data.today)
  const text = !rec && dayStatus(data, data.me, data.today) === 'pending' && now > 0 ? `Your work day started at ${time12(r.start)}. Do not forget to check in.`
    : rec && !rec.checkOut && !off && now > span(r.start, r.end) ? `Your work day ended at ${time12(r.end)}. Do not forget to check out.` : ''
  return text ? <p className="remind" role="status">{text}</p> : null
}
/** Live picture for admins: who is working in every team and shift right now. */
function MonthChart({ data }: { data: Data }) {
  const { days, series } = useMemo(() => {
    const to = data.month === data.today.slice(0, 7) ? data.today : monthDays(data.month).at(-1)!, days = dateRange(`${data.month}-01`, to), all = data.users.map((u) => summarize(data, u, `${data.month}-01`, to).days)
    const n = (s: string) => days.map((_, i) => all.filter((d) => d[i].status === s).length)
    return { days, series: [{ name: 'On time', color: DAY_COLORS.onTime, values: n('present') }, { name: 'Late', color: DAY_COLORS.late, values: n('late') }, { name: 'Leave', color: DAY_COLORS.leave, values: n('leave') }, { name: 'Half day', color: DAY_COLORS.half, values: n('half-day') }, { name: 'Absent', color: DAY_COLORS.absent, values: n('absent') }] }
  }, [data])
  return <Columns title="Attendance by day" note={`People, ${niceDate(`${data.month}-01`, { month: 'long', year: 'numeric' })}`} labels={days.map((d) => String(Number(d.slice(8))))} names={days.map((d) => niceDate(d, { weekday: 'short', day: 'numeric', month: 'short' }))} series={series} />
}
function LiveTeams({ data }: { data: Data }) {
  const groups = new Map<string, { r: ReturnType<typeof rulesFor>; list: { u: Row; s: string; a?: Row }[] }>()
  for (const u of data.users) {
    if (u.active !== 'yes') continue
    const r = rulesFor(u, data), day = todayOf(data, u), g = groups.get(r.key) ?? { r, list: [] }
    g.list.push({ u, s: dayStatus(data, u, day), a: data.attendance.find((a) => a.userId === u.id && a.date === day) }); groups.set(r.key, g)
  }
  return <Table head={['Team and shift', 'Hours', 'Working now', 'Break', 'Late', 'Not in yet', 'Off or leave']} empty="No employees.">{[...groups.values()].sort((a, b) => a.r.name.localeCompare(b.r.name)).map(({ r, list }) => { const b = breakStates(r, data.time).find((x) => x.state === 'active'), on = list.filter((x) => x.a && !x.a.checkOut), lateOnes = list.filter((x) => late(data, x.u, x.a) > 0)
    return <tr key={r.key}><td><strong>{r.name}</strong><small>{list.length === 1 ? '1 person' : `${list.length} people`}</small></td><td>{range12(r.start, r.end)}</td><td>{on.length}</td><td>{b ? <><span className="badge badge-late">Active</span><small>{b.name} until {time12(b.end)}</small></> : 'Not active'}</td><td className="cell-wrap">{lateOnes.length ? lateOnes.map((x) => <small key={x.u.id}>{x.u.name}: {duration(late(data, x.u, x.a))}</small>) : 0}</td><td>{list.filter((x) => x.s === 'pending').length}</td><td>{list.filter((x) => ['off', 'holiday', 'leave'].includes(x.s)).length}</td></tr> })}</Table>
}

export function Overview(p: ViewProps) {
  const { data, admin, go, open } = p
  const staff = data.users.filter((u) => u.active === 'yes')
  const today = staff.map((u) => dayStatus(data, u, todayOf(data, u)))
  const mine = monthDays(data.month).map((d) => dayStatus(data, data.me, d))
  const n = (list: string[], ...s: string[]) => list.filter((x) => s.includes(x)).length
  const myLate = data.attendance.filter((a) => a.userId === data.me.id && a.date.startsWith(data.month) && late(data, data.me, a) > 0)
  const cards = admin
    ? [['Team members', staff.length, 'Active employees', Users, ''], ['Present today', n(today, 'present', 'late', 'half-day'), `${n(today, 'pending')} not in yet`, Fingerprint, 'blue'], ['On leave', n(today, 'leave'), 'Approved leave today', CalendarDays, 'sage'], ['Late arrivals', staff.filter((u) => late(data, u, data.attendance.find((a) => a.userId === u.id && a.date === todayOf(data, u))) > 0).length, 'After the grace time', Clock3, '']] as const
    : [['Days present', n(mine, 'present', 'late', 'half-day'), 'This month', Fingerprint, 'blue'], ['Late days', myLate.length, myLate.length ? `${duration(myLate.reduce((t, a) => t + late(data, data.me, a), 0))} late in total` : 'This month', Clock3, ''], ['Leave days', n(mine, 'leave'), 'This month', CalendarDays, 'sage'], ['Absent days', n(mine, 'absent'), 'This month', Users, '']] as const
  const h = Number(data.time.slice(0, 2))
  const recent = data.attendance.filter((a) => (admin ? a.date === todayOf(data, data.users.find((u) => u.id === a.userId) ?? data.me) : true)).sort((a, b) => (b.date + b.checkIn).localeCompare(a.date + a.checkIn)).slice(0, 8)
  const pending = data.leaves.filter((l) => l.status === 'pending')
  return (
    <>
      <Heading eyebrow={niceDate(data.today, { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase()} title={`Good ${h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}, ${data.me.name.split(' ')[0]}`} sub={admin ? 'Attendance for your organization today.' : 'Your attendance at a glance.'}>
        <span className="timezone-chip"><Clock3 aria-hidden="true" /> {data.settings.timezone}</span></Heading>
      <Reminder data={data} />
      {data.announcements[0] && data.announcements[0].createdAt.slice(0, 10) >= addDays(data.today, -7) && <button className="note" style={{ display: 'block', width: '100%', border: 0, margin: '0 0 14px', textAlign: 'left', cursor: 'pointer' }} onClick={() => go('Announcements')}><strong>{data.announcements[0].title}</strong>: {data.announcements[0].body.slice(0, 140)}</button>}
      <CheckCard {...p} />
      <div className="metric-grid">{cards.map(([t, v, f, Icon, tone]) => <article className="metric-card" key={t}><div className="metric-top"><span>{t}</span><span className={`metric-icon metric-${tone}`}><Icon aria-hidden="true" /></span></div><div className="metric-value">{v}</div><div className="metric-foot">{f}</div></article>)}</div>
      {admin && data.users.length > 1 && <div style={{ marginTop: 14 }}><LiveTeams data={data} /></div>}
      {admin && data.users.length > 1 && <div style={{ marginTop: 14 }}><MonthChart data={data} /></div>}
      <div className="dashboard-grid">
        <section className="surface"><div className="surface-header"><div><h2>{admin ? 'Today’s check-ins' : 'My recent days'}</h2></div><Button variant="ghost" size="sm" onClick={() => go('Attendance')}>View all</Button></div>
          <ul className="list">{recent.map((a) => <li key={a.id}><span><strong>{admin ? <Person id={a.userId} name={data.users.find((u) => u.id === a.userId)?.name ?? a.employee} open={open} /> : niceDate(a.date)}</strong><small>In {time12(a.checkIn)}{a.checkOut && ` · Out ${time12(a.checkOut)}`}{late(data, data.users.find((u) => u.id === a.userId), a) > 0 && ` · ${duration(late(data, data.users.find((u) => u.id === a.userId), a))} late`}</small></span><Badge s={a.status} /></li>)}{!recent.length && <li className="muted">No check-ins yet.</li>}</ul></section>
        <section className="surface"><div className="surface-header"><div><h2>Pending leave</h2></div><Button variant="ghost" size="sm" onClick={() => go('Leave requests')}>View all</Button></div>
          <ul className="list">{pending.slice(0, 6).map((l) => <li key={l.id}><span><strong>{admin ? l.employee : l.type}</strong><small>{niceDate(l.from)} to {niceDate(l.to)}</small></span><Badge s="waiting" /></li>)}{!pending.length && <li className="muted">No pending requests.</li>}</ul></section>
      </div>
    </>
  )
}

export function EmployeeModal({ data, edit, act, onClose }: { data: Data; edit: Row; act: ViewProps['act']; onClose: () => void }) {
  const [pick, setPick] = useState(edit.teamId ?? '')
  const depts = [...new Set(data.users.map((u) => u.department).filter(Boolean))].sort()
  const nextCode = () => { let i = data.users.length; const used = new Set(data.users.map((u) => u.code)); while (used.has(`EMP-${String(i).padStart(3, '0')}`)) i++; return `EMP-${String(i).padStart(3, '0')}` }
  return <Modal title={edit.id ? 'Edit employee' : 'Add employee'} onClose={onClose}>
        <Form onSubmit={async (v) => { await api(edit.id ? `users/${edit.id}` : 'users', edit.id ? 'PATCH' : 'POST', v); onClose(); await act(async () => {}, 'Employee saved') }}>
          <div className="field-grid">
            <Field label="Full name" name="name" defaultValue={edit.name} required /><Field label="Employee code" name="code" defaultValue={edit.code ?? nextCode()} required />
            <Field label="Email" name="email" type="email" defaultValue={edit.email} autoComplete="off" required /><Field label="Joining date" name="joinDate" type="date" defaultValue={edit.joinDate || data.today} required />
            <Field label="Phone" name="phone" type="tel" defaultValue={edit.phone} /><Field label="Team"><select name="teamId" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">No team</option>{data.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
            <Field label="Shift"><select key={pick} name="shiftId" defaultValue={pick === (edit.teamId ?? '') ? edit.shiftId : ''}><option value="">{pick ? 'Team hours' : 'Office hours'}</option>{data.shifts.filter((x) => !x.teamId || x.teamId === pick).map((x) => <option key={x.id} value={x.id}>{x.name} ({range12(x.start, x.end)})</option>)}</select></Field>
            <Field label="Department" name="department" list="departments" defaultValue={edit.department} /><datalist id="departments">{depts.map((d) => <option key={d} value={d} />)}</datalist><Field label="Job title" name="designation" defaultValue={edit.designation} />
            <Field label="Role"><select name="role" defaultValue={edit.role ?? 'employee'}><option value="employee">Employee</option><option value="admin">Admin</option></select></Field>
            <Field label="Status"><select name="active" defaultValue={edit.active ?? 'yes'}><option value="yes">Active</option><option value="no">Deactivated</option></select></Field>
          </div>
          <OwnDays value={edit.workingDays ?? ''} fallback={rulesFor({ ...edit, workingDays: '' }, data).days.join(',')} />
          {edit.id !== data.me.id && <PasswordField label={edit.id ? 'New password' : 'Password'} name="password" minLength={8} autoComplete="new-password" required={!edit.id} hint={edit.id ? 'Leave empty to keep the current password.' : 'At least 8 characters. Give it to the employee; they can change it after signing in.'} />}
        </Form></Modal>
}
export function Employees({ data, act, query, open, setMonth }: ViewProps & { query: string }) {
  const [edit, setEdit] = useState<Row | null>(null), [q, setQ] = useState(query), [team, setTeam] = useState(''), [bulk, setBulk] = useState(false)
  useEffect(() => setQ(query), [query])
  const list = data.users.filter((u) => inTeam(u, team) && `${u.name} ${u.email} ${u.code} ${u.department}`.toLowerCase().includes(q.trim().toLowerCase())).map((u) => ({ u, t: summarize(data, u, `${data.month}-01`, monthDays(data.month).at(-1)!) }))
  return (
    <>
      <Heading eyebrow="TEAM" title="Employees" sub="Monthly totals for everyone. Click a person for the full record."><MonthPicker data={data} setMonth={setMonth} /><Button variant="outline" onClick={() => setBulk(true)}><Upload /> Import</Button><Button onClick={() => setEdit({})}><Plus /> Add employee</Button></Heading>
      <div className="filters"><input className="filter" aria-label="Filter employees" placeholder="Search name, email or code" value={q} onChange={(e) => setQ(e.target.value)} />
        <TeamFilter teams={data.teams} value={team} onChange={setTeam} /></div>
      <Table head={['Employee', 'Team and shift', 'Worked', 'Late', 'Half days', 'Leave', 'Absent', 'Attendance', 'Hours', 'Access', '']} empty="No employees match.">{list.map(({ u, t }) => (
        <tr key={u.id} className={`row-link ${u.active === 'yes' ? '' : 'row-off'}`} onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button')) open(u.id) }}><td><strong><Person id={u.id} name={u.name} open={open} /></strong><small>{u.code} · {u.email}</small></td><td>{rulesFor(u, data).name}<small>{range12(rulesFor(u, data).start, rulesFor(u, data).end)}</small></td><td>{t.present}</td><td>{t.lateDays}{t.lateMinutes > 0 && <small className="late-text">{duration(t.lateMinutes)}</small>}</td><td>{t.half}</td><td>{t.leave}</td><td>{t.absent}</td><td>{t.rate}</td><td>{hours(t.minutes)}</td><td>{u.active === 'yes' ? (u.role === 'admin' ? 'Admin' : 'Employee') : 'Deactivated'}</td>
          <td className="cell-actions"><Button variant="ghost" size="icon" aria-label={`Edit ${u.name}`} onClick={() => setEdit(u)}><Pencil /></Button></td></tr>))}</Table>
      <p className="muted small">Totals are for {niceDate(`${data.month}-01`, { month: 'long', year: 'numeric' })}. Click a person to see everything.</p>
      {edit && <EmployeeModal data={data} edit={edit} act={act} onClose={() => setEdit(null)} />}
      {bulk && <ImportModal onClose={() => setBulk(false)} act={act} />}
    </>
  )
}
function OwnDays({ value, fallback }: { value: string; fallback: string }) {
  const [own, setOwn] = useState(Boolean(value))
  return <><label className="check"><input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} /> Different working days for this person</label>{own ? <DayPicker value={value || fallback} /> : <input type="hidden" name="workingDays" value="" />}</>
}
const COLUMNS = ['name', 'email', 'code', 'phone', 'department', 'designation', 'joinDate', 'team', 'shift', 'password']
function parseCsv(text: string) {
  const rows: string[][] = [[]]; let cell = '', quoted = false
  const src = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) { if (c === '"' && src[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false; else cell += c }
    else if (c === '"') quoted = true
    else if (c === ',' || c === '\n') { rows.at(-1)!.push(cell); cell = ''; if (c === '\n') rows.push([]) } else cell += c
  }
  rows.at(-1)!.push(cell)
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()))
  const lost = COLUMNS.filter((c) => ['name', 'email', 'code', 'joinDate', 'password'].includes(c) && !head?.some((h) => h.trim().toLowerCase() === c.toLowerCase()))
  if (lost.length) throw new Error(`Missing columns: ${lost.join(', ')}. Download the template.`)
  return body.map((r) => Object.fromEntries(head.map((h, i) => [COLUMNS.find((c) => c.toLowerCase() === h.trim().toLowerCase()) ?? h, (r[i] ?? '').trim()])))
}
function ImportModal({ onClose, act }: { onClose: () => void; act: ViewProps['act'] }) {
  const [text, setText] = useState('')
  return <Modal title="Import employees" onClose={onClose}><Form submit="Import" onSubmit={async () => { const r = await api('import', 'POST', { rows: parseCsv(text) }); onClose(); await act(async () => {}, r.message) }}
    extra={<Button type="button" variant="outline" onClick={() => download('employees-template.csv', csv([COLUMNS, ['Ali Raza', 'ali@example.com', 'EMP-101', '', 'Sales', 'Executive', '2026-01-15', '', '', 'change-me-123']]), 'text/csv')}><Download /> Template</Button>}>
    <Field label="CSV file" hint="Dates look like 2026-01-15. Team and shift can be empty. If one row is wrong, nothing is imported."><input type="file" accept=".csv,text/csv" onChange={async (e) => setText((await e.target.files?.[0]?.text()) ?? '')} required /></Field></Form></Modal>
}

export function AttendanceModal({ data, edit, act, onClose }: { data: Data; edit: { u: Row; r?: Row; day: string }; act: ViewProps['act']; onClose: () => void }) {
  return <Modal title={`${edit.u.name}, ${niceDate(edit.day)}`} onClose={onClose}>
        <Form onSubmit={async (v) => { await api('attendance', 'POST', { ...v, userId: edit.u.id, date: edit.day }); onClose(); await act(async () => {}, 'Attendance saved') }}
          extra={edit.r && <Button type="button" variant="destructive" onClick={() => { if (confirm('Delete this attendance record?')) { act(() => api(`attendance/${edit.r!.id}`, 'DELETE'), 'Record deleted'); onClose() } }}><Trash2 /> Delete</Button>}>
          <div className="field-grid"><TimeField label="Check in" name="checkIn" defaultValue={edit.r?.checkIn ?? rulesFor(edit.u, data).start} required /><TimeField label="Check out" name="checkOut" defaultValue={edit.r?.checkOut} /></div>
          <p className="muted small" style={{ margin: 0 }}>Late, breaks and overtime are worked out from the schedule: {rulesFor(edit.u, data).name}, {range12(rulesFor(edit.u, data).start, rulesFor(edit.u, data).end)}.</p>
          <Field label="Note" name="note" defaultValue={edit.r?.note} maxLength={300} placeholder="Reason for the change" />
        </Form></Modal>
}
export function Attendance(p: ViewProps) {
  const { data, admin, act, setMonth, open } = p
  const [day, setDay] = useState(data.today), [edit, setEdit] = useState<{ u: Row; r?: Row; day: string } | null>(null), [fix, setFix] = useState(''), [team, setTeam] = useState('')
  const shown = useRef(data.today)
  useEffect(() => { // the app may stay open for days: move on when a new day starts
    if (shown.current !== data.today) { if (day === shown.current) setDay(data.today); shown.current = data.today }
  }, [data.today, day])
  const rows = admin
    ? data.users.filter((u) => inTeam(u, team) && (u.active === 'yes' || data.attendance.some((a) => a.userId === u.id && a.date === day))).map((u) => ({ u, day }))
    : monthDays(data.month).filter((d) => d <= data.today).reverse().map((d) => ({ u: data.me, day: d }))
  return (
    <>
      <Heading eyebrow="RECORDS" title="Attendance" sub={admin ? 'See and correct the records for any day.' : 'Your daily record.'}>{!admin && <Button variant="outline" onClick={() => setFix(data.today)}><Pencil /> Request correction</Button>}
        {admin && <TeamFilter teams={data.teams} value={team} onChange={setTeam} />}
        {admin ? <input className="filter" type="date" aria-label="Date" value={day} max={addDays(data.today, 1)} onChange={async (e) => { const d = e.target.value; if (!d) return; if (!d.startsWith(data.month)) await setMonth(d.slice(0, 7)); setDay(d) }} /> : <MonthPicker data={data} setMonth={setMonth} />}</Heading>
      {!admin && <CheckCard {...p} />}
      <Table head={[admin ? 'Employee' : 'Date', 'Check in', 'Check out', 'Break', 'Worked', 'Overtime', 'Status', '']} empty="No records.">{rows.map(({ u, day: d }) => {
        const r = data.attendance.find((a) => a.userId === u.id && a.date === d)
        return <tr key={u.id + d}><td><strong>{admin ? <Person id={u.id} name={u.name} open={open} /> : niceDate(d, { weekday: 'short', day: 'numeric', month: 'short' })}</strong><small>{r?.note}{r?.editedBy && ` (edited by ${r.editedBy})`}</small></td><td>{time12(r?.checkIn) || '—'}{late(data, u, r) > 0 && <small className="late-text">{duration(late(data, u, r))} late</small>}</td><td>{time12(r?.checkOut) || '—'}{Number(r?.early) > 0 && <small>{duration(Number(r!.early))} early</small>}</td><td>{Number(r?.breakMinutes) > 0 ? duration(Number(r!.breakMinutes)) : '—'}</td><td>{r?.checkOut ? hours(worked(r)) : '—'}</td><td>{Number(r?.overtime) > 0 ? hours(Number(r!.overtime)) : '—'}</td><td><Badge s={dayStatus(data, u, d)} />{missedOut(data, u, r) && <small>No check-out</small>}</td>
          {!admin && <td className="cell-actions"><Button variant="ghost" size="icon" aria-label={`Correct ${d}`} title="Request correction" onClick={() => setFix(d)}><Pencil /></Button></td>}
          {admin && <td className="cell-actions"><Button variant="ghost" size="icon" aria-label={`Edit attendance for ${u.name}`} onClick={() => setEdit({ u, r, day: d })}><Pencil /></Button></td>}</tr>
      })}</Table>
      {edit && <AttendanceModal data={data} edit={edit} act={act} onClose={() => setEdit(null)} />}
      {fix && <CorrectionForm {...p} day={fix} onClose={() => setFix('')} />}
    </>
  )
}

export function Leaves({ data, admin, act }: ViewProps) {
  const [open, setOpen] = useState(false)
  const remove = (l: Row) => confirm('Delete this leave request?') && act(() => api(`leaves/${l.id}`, 'DELETE'), 'Request deleted')
  return (
    <>
      <Heading eyebrow="TIME OFF" title="Leave requests" sub={admin ? 'Approve or reject requests from your team.' : 'Ask for time off and follow the decision.'}><Button onClick={() => setOpen(true)}><Plus /> Request leave</Button></Heading>
      <div className="balance" aria-label="My leave balance">{balances(data, data.me).map((b) => <div key={b.type}><strong>{b.quota - b.used} of {b.quota}</strong><span className="muted">{b.type} days left</span></div>)}</div>
      <Table head={['Employee', 'Type', 'Dates', 'Reason', 'Status', '']} empty="No leave requests yet.">{[...data.leaves].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending')).map((l) => (
        <tr key={l.id}><td><strong>{data.users.find((u) => u.id === l.userId)?.name ?? l.employee}</strong></td><td>{l.type}</td><td>{niceDate(l.from)}{l.to !== l.from && ` to ${niceDate(l.to)}`}<small>{leaveDays(l, data.users.find((u) => u.id === l.userId), data)} working day(s){admin && l.status === 'pending' && (() => { const u = data.users.find((x) => x.id === l.userId), b = u && balances(data, u).find((x) => x.type === l.type); return b ? `, ${b.quota - b.used} left` : '' })()}</small></td><td className="cell-wrap">{l.reason}</td><td><Badge s={l.status === 'pending' ? 'waiting' : l.status} />{l.decidedBy && <small>by {l.decidedBy}</small>}</td>
          <td className="cell-actions">{admin && l.status !== 'approved' && <Button variant="outline" size="sm" onClick={() => act(() => api(`leaves/${l.id}`, 'PATCH', { status: 'approved' }), 'Leave approved')}><Check /> Approve</Button>}
            {admin && l.status !== 'rejected' && <Button variant="ghost" size="sm" onClick={() => act(() => api(`leaves/${l.id}`, 'PATCH', { status: 'rejected' }), 'Leave rejected')}><X /> Reject</Button>}
            {(admin || l.status === 'pending') && <Button variant="ghost" size="icon" aria-label="Delete request" onClick={() => remove(l)}><Trash2 /></Button>}</td></tr>))}</Table>
      {open && <Modal title="Request leave" onClose={() => setOpen(false)}><Form submit="Send request" onSubmit={async (v) => { await api('leaves', 'POST', v); setOpen(false); await act(async () => {}, 'Leave request sent') }}>
        <Field label="Type"><select name="type">{LEAVE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <div className="field-grid"><Field label="From" name="from" type="date" defaultValue={data.today} required /><Field label="To" name="to" type="date" defaultValue={data.today} required /></div>
        <Field label="Reason"><textarea name="reason" rows={3} maxLength={500} required /></Field></Form></Modal>}
    </>
  )
}

export function Calendar({ data, admin, act, setMonth }: ViewProps) {
  const [open, setOpen] = useState(false), [team, setTeam] = useState('')
  const days = monthDays(data.month), rules = rulesFor(admin ? { teamId: team } : data.me, data), people = new Set(data.users.filter((u) => !team || u.teamId === team).map((u) => u.id))
  return (
    <>
      <Heading eyebrow="PLANNING" title="Calendar" sub="Working days, holidays and approved leave.">{admin && <TeamFilter teams={data.teams} value={team} onChange={setTeam} all="Whole company" />}<MonthPicker data={data} setMonth={setMonth} />{admin && <Button onClick={() => setOpen(true)}><Plus /> Add holiday</Button>}</Heading>
      <div className="calendar surface"><div className="calendar-grid">{DAYS.map((d) => <div className="calendar-head" key={d}>{d}</div>)}
        {Array.from({ length: weekday(days[0]) }, (_, i) => <div key={i} className="calendar-day calendar-blank" />)}
        {days.map((d) => {
          return <div key={d} className={`calendar-day ${isWorkday(rules, d) ? '' : 'calendar-off'} ${d === data.today ? 'calendar-today' : ''}`}><b>{Number(d.slice(8))}</b>
            {data.holidays.filter((h) => h.date === d && (!team || !h.teamId || h.teamId === team)).map((h) => <span className="cal-tag cal-holiday" key={h.id}><span>{h.name}{admin && h.teamId && ` (${data.teams.find((t) => t.id === h.teamId)?.name})`}</span>{admin && <button aria-label={`Delete ${h.name}`} onClick={() => confirm(`Delete the holiday "${h.name}"?`) && act(() => api(`holidays/${h.id}`, 'DELETE'), 'Holiday deleted')}><X /></button>}</span>)}
            {data.leaves.filter((l) => l.status === 'approved' && people.has(l.userId) && l.from <= d && d <= l.to).map((l) => <span className="cal-tag" key={l.id}>{admin ? l.employee : `${l.type} leave`}</span>)}</div> })}</div></div>
      {open && <Modal title="Add holiday" onClose={() => setOpen(false)}><Form onSubmit={async (v) => { await api('holidays', 'POST', v); setOpen(false); await act(async () => {}, 'Holiday added') }}>
        <Audience teams={data.teams} /><Field label="Date" name="date" type="date" required /><Field label="Name" name="name" placeholder="Eid holiday" required /></Form></Modal>}
    </>
  )
}

export function Reports({ data: live, open }: ViewProps) {
  const first = `${live.today.slice(0, 7)}-01`, shown = useRef(live.today)
  const [from, setFrom] = useState(first), [to, setTo] = useState(live.today), [team, setTeam] = useState(''), [data, setData] = useState<Data>(live), [err, setErr] = useState('')
  useEffect(() => { if (shown.current !== live.today) { if (to === shown.current) setTo(live.today); shown.current = live.today } }, [live.today, to])
  useEffect(() => {
    let on = true
    if (from && to) api<Data>(`data?from=${from}&to=${to}`).then((d) => { if (on) { setData(d); setErr('') } }, (e) => on && setErr(e.message))
    return () => { on = false }
  }, [from, to, live])
  const rows = useMemo(() => data.users.filter((u) => inTeam(u, team)).map((u) => ({ u, t: summarize(data, u, from, to) })).filter((r) => r.u.active === 'yes' || r.t.present), [data, team, from, to])
  const name = `${from}-to-${to}`
  const summary = () => download(`attendance-summary-${name}.csv`, csv([['Code', 'Name', 'Team and shift', 'Days worked', 'Late days', 'Late minutes', 'Half day', 'Leave', 'Absent', 'Attendance', 'Hours', 'Overtime hours'], ...rows.map(({ u, t }) => [u.code, u.name, rulesFor(u, data).name, t.present, t.lateDays, t.lateMinutes, t.half, t.leave, t.absent, t.rate, (t.minutes / 60).toFixed(2), (t.overtime / 60).toFixed(2)])]), 'text/csv')
  const daily = () => download(`attendance-daily-${name}.csv`, csv([['Date', 'Code', 'Name', 'Status', 'Check in', 'Check out', 'Late minutes', 'Break minutes', 'Hours', 'Overtime minutes', 'Left early minutes', 'Note'], ...rows.flatMap(({ u, t }) => t.days.filter((x) => x.status && x.status !== 'off' && x.status !== 'pending').map(({ date: d, status: s, record: a }) => [d, u.code, u.name, s, time12(a?.checkIn), time12(a?.checkOut), a ? late(data, u, a) : '', a?.breakMinutes ?? '', a ? (worked(a) / 60).toFixed(2) : '', a?.overtime ?? '', a?.early ?? '', a?.note ?? '']))]), 'text/csv')
  return (
    <>
      <Heading eyebrow="INSIGHTS" title="Reports" sub={`${niceDate(from)} to ${niceDate(to)}`}><Button variant="outline" onClick={() => print()}><Printer /> Print or PDF</Button><Button variant="outline" onClick={daily}><Download /> Daily CSV</Button><Button onClick={summary}><Download /> Summary CSV</Button></Heading>
      <div className="filters"><input className="filter" type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /><input className="filter" type="date" aria-label="To" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        <TeamFilter teams={data.teams} value={team} onChange={setTeam} /></div>
      {err && <p className="form-error">{err}</p>}
      <Table head={['Employee', 'Worked', 'Late', 'Half day', 'Leave', 'Absent', 'Attendance', 'Hours', 'Overtime']} empty="No employees.">{rows.map(({ u, t }) => <tr key={u.id}><td><strong><Person id={u.id} name={u.name} open={open} /></strong><small>{u.code}</small></td><td>{t.present}</td><td>{t.lateDays}{t.lateMinutes > 0 && <small>{duration(t.lateMinutes)}</small>}</td><td>{t.half}</td><td>{t.leave}</td><td>{t.absent}</td><td>{t.rate}</td><td>{hours(t.minutes)}</td><td>{hours(t.overtime)}</td></tr>)}</Table>
      <p className="muted small">Hours count only days with a check-out and leave out breaks. Weekends, holidays and approved leave are not counted as absent.</p>
    </>
  )
}

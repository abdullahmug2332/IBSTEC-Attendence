'use client'
import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Coffee, Download, Fingerprint, LogOut, Pencil, Plus, Printer, Trash2, Upload, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LEAVE_TYPES, addDays, balances, clock, dateRange, dayStatus, hours, isWorkday, leaveDays, monthDays, rulesFor, todayOf, weekday, worked, type Row } from '@/lib/calc'
import { Badge, DAYS, Field, Form, Heading, Modal, PasswordField, Table, api, csv, download, niceDate, type Data, type ViewProps } from './kit'
import { CorrectionForm } from './more-views'

const shift = (m: string, n: number) => { const [y, x] = m.split('-').map(Number); return new Date(Date.UTC(y, x - 1 + n, 1)).toISOString().slice(0, 7) }
const missedOut = (d: Data, u: Row, a?: Row) => Boolean(a && !a.checkOut && a.date < todayOf(d, u))

function MonthPicker({ data, setMonth }: Pick<ViewProps, 'data' | 'setMonth'>) {
  return <div className="month-picker"><Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setMonth(shift(data.month, -1))}><ChevronLeft /></Button><strong>{niceDate(`${data.month}-01`, { month: 'long', year: 'numeric' })}</strong><Button variant="ghost" size="icon" aria-label="Next month" onClick={() => setMonth(shift(data.month, 1))}><ChevronRight /></Button></div>
}

const position = () => new Promise<{ lat: number; lng: number }>((ok, no) => navigator.geolocation
  ? navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), () => no(new Error('Allow location access in your browser to check in.')), { enableHighAccuracy: true, timeout: 15000 })
  : no(new Error('This browser cannot share a location.')))

export function CheckCard({ data, act }: ViewProps) {
  const rec = data.attendance.find((a) => a.userId === data.me.id && a.date === data.today), rules = rulesFor(data.me, data.settings, data.shifts)
  const [now, setNow] = useState(data.time), [busy, setBusy] = useState(false)
  useEffect(() => { // follows the server clock, not the clock of this device
    const lag = Date.parse(data.now) - Date.now(), f = () => setNow(clock(data.settings.timezone, new Date(Date.now() + lag)).time)
    f(); const t = setInterval(f, 5000); return () => clearInterval(t)
  }, [data.now, data.settings.timezone])
  const send = async (action: string, done: string) => { setBusy(true); await act(async () => api('check', 'POST', { action, ...(data.settings.geoEnabled === 'yes' && action !== 'break' ? await position() : {}) }), done); setBusy(false) }
  return (
    <section className="surface check-card">
      <div><p className="eyebrow">MY ATTENDANCE · {niceDate(data.today)}</p>
        <h2>{!rec ? 'You have not checked in yet' : rec.checkOut ? `Done for today: ${hours(worked(rec))}` : rec.breakStart ? `On a break since ${rec.breakStart}` : `Checked in at ${rec.checkIn}`}</h2>
        <p className="page-subtitle">{rules.name}: {rules.start} to {rules.end}{rec?.checkOut && ` · In ${rec.checkIn}, out ${rec.checkOut}`}{Number(rec?.breakMinutes) > 0 && ` · Break ${rec!.breakMinutes} min`}</p></div>
      <div className="check-actions"><span className="clock" aria-label="Time now">{now}</span>
        {!rec ? <Button size="lg" disabled={busy} onClick={() => send('in', 'Checked in')}><Fingerprint /> Check in</Button>
          : !rec.checkOut ? <><Button size="lg" variant="outline" disabled={busy} onClick={() => send('break', rec.breakStart ? 'Break ended' : 'Break started')}><Coffee /> {rec.breakStart ? 'End break' : 'Start break'}</Button><Button size="lg" disabled={busy} onClick={() => confirm('Check out for today?') && send('out', 'Checked out')}><LogOut /> Check out</Button></> : <Badge s={rec.status} />}</div>
    </section>
  )
}
function Reminder({ data }: { data: Data }) {
  const r = rulesFor(data.me, data.settings, data.shifts), rec = data.attendance.find((a) => a.userId === data.me.id && a.date === data.today)
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), since = (t: string) => { const d = (m(data.time) - m(t) + 1440) % 1440; return d > 720 ? d - 1440 : d }
  const text = !rec && dayStatus(data, data.me, data.today) === 'pending' && since(r.start) > 0 ? `Your work day started at ${r.start}. Do not forget to check in.`
    : rec && !rec.checkOut && isWorkday(r, data.today) && since(r.end) > 0 ? `Your work day ended at ${r.end}. Do not forget to check out.` : ''
  return text ? <p className="remind" role="status">{text}</p> : null
}

export function Overview(p: ViewProps) {
  const { data, admin, go } = p
  const staff = data.users.filter((u) => u.active === 'yes')
  const today = staff.map((u) => dayStatus(data, u, todayOf(data, u)))
  const mine = monthDays(data.month).map((d) => dayStatus(data, data.me, d))
  const n = (list: string[], ...s: string[]) => list.filter((x) => s.includes(x)).length
  const cards = admin
    ? [['Team members', staff.length, 'Active employees', Users, ''], ['Present today', n(today, 'present', 'late', 'half-day'), `${n(today, 'pending')} not in yet`, Fingerprint, 'blue'], ['On leave', n(today, 'leave'), 'Approved leave today', CalendarDays, 'sage'], ['Late arrivals', n(today, 'late'), `After ${data.settings.graceMinutes} minutes grace`, Clock3, '']] as const
    : [['Days present', n(mine, 'present', 'late', 'half-day'), 'This month', Fingerprint, 'blue'], ['Late days', n(mine, 'late'), 'This month', Clock3, ''], ['Leave days', n(mine, 'leave'), 'This month', CalendarDays, 'sage'], ['Absent days', n(mine, 'absent'), 'This month', Users, '']] as const
  const h = Number(data.time.slice(0, 2))
  const recent = data.attendance.filter((a) => (admin ? a.date >= addDays(data.today, -1) && !(a.date < data.today && a.checkOut) : true)).sort((a, b) => (b.date + b.checkIn).localeCompare(a.date + a.checkIn)).slice(0, 8)
  const pending = data.leaves.filter((l) => l.status === 'pending')
  return (
    <>
      <Heading eyebrow={niceDate(data.today, { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase()} title={`Good ${h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}, ${data.me.name.split(' ')[0]}`} sub={admin ? 'Attendance for your organization today.' : 'Your attendance at a glance.'}>
        <span className="timezone-chip"><Clock3 aria-hidden="true" /> {data.settings.timezone}</span></Heading>
      <Reminder data={data} />
      {data.announcements[0] && data.announcements[0].createdAt.slice(0, 10) >= addDays(data.today, -7) && <button className="note" style={{ display: 'block', width: '100%', border: 0, margin: '0 0 14px', textAlign: 'left', cursor: 'pointer' }} onClick={() => go('Announcements')}><strong>{data.announcements[0].title}</strong>: {data.announcements[0].body.slice(0, 140)}</button>}
      <CheckCard {...p} />
      <div className="metric-grid">{cards.map(([t, v, f, Icon, tone]) => <article className="metric-card" key={t}><div className="metric-top"><span>{t}</span><span className={`metric-icon metric-${tone}`}><Icon aria-hidden="true" /></span></div><div className="metric-value">{v}</div><div className="metric-foot">{f}</div></article>)}</div>
      <div className="dashboard-grid">
        <section className="surface"><div className="surface-header"><div><h2>{admin ? 'Today’s check-ins' : 'My recent days'}</h2></div><Button variant="ghost" size="sm" onClick={() => go('Attendance')}>View all</Button></div>
          <ul className="list">{recent.map((a) => <li key={a.id}><span><strong>{admin ? data.users.find((u) => u.id === a.userId)?.name ?? a.employee : niceDate(a.date)}</strong><small>In {a.checkIn}{a.checkOut && ` · Out ${a.checkOut}`}</small></span><Badge s={a.status} /></li>)}{!recent.length && <li className="muted">No check-ins yet.</li>}</ul></section>
        <section className="surface"><div className="surface-header"><div><h2>Pending leave</h2></div><Button variant="ghost" size="sm" onClick={() => go('Leave requests')}>View all</Button></div>
          <ul className="list">{pending.slice(0, 6).map((l) => <li key={l.id}><span><strong>{admin ? l.employee : l.type}</strong><small>{niceDate(l.from)} to {niceDate(l.to)}</small></span><Badge s="waiting" /></li>)}{!pending.length && <li className="muted">No pending requests.</li>}</ul></section>
      </div>
    </>
  )
}

export function Employees({ data, act, query }: ViewProps & { query: string }) {
  const [edit, setEdit] = useState<Row | null>(null), [q, setQ] = useState(query), [dept, setDept] = useState(''), [bulk, setBulk] = useState(false)
  const depts = [...new Set(data.users.map((u) => u.department).filter(Boolean))].sort()
  useEffect(() => setQ(query), [query])
  const list = data.users.filter((u) => (!dept || u.department === dept) && `${u.name} ${u.email} ${u.code} ${u.department}`.toLowerCase().includes(q.trim().toLowerCase()))
  const nextCode = () => { let i = data.users.length; const used = new Set(data.users.map((u) => u.code)); while (used.has(`EMP-${String(i).padStart(3, '0')}`)) i++; return `EMP-${String(i).padStart(3, '0')}` }
  return (
    <>
      <Heading eyebrow="TEAM" title="Employees" sub="Add people and manage their access."><Button variant="outline" onClick={() => setBulk(true)}><Upload /> Import</Button><Button onClick={() => setEdit({})}><Plus /> Add employee</Button></Heading>
      <div className="filters"><input className="filter" aria-label="Filter employees" placeholder="Search name, email or code" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="filter" aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All departments</option>{depts.map((d) => <option key={d}>{d}</option>)}</select></div>
      <Table head={['Code', 'Name', 'Department', 'Shift', 'Joined', 'Access', '']} empty="No employees match.">{list.map((u) => (
        <tr key={u.id} className={u.active === 'yes' ? '' : 'row-off'}><td>{u.code}</td><td><strong>{u.name}</strong><small>{u.email}{u.phone && ` · ${u.phone}`}</small></td><td>{u.department || '—'}<small>{u.designation}</small></td><td>{rulesFor(u, data.settings, data.shifts).name}</td><td>{niceDate(u.joinDate)}</td><td>{u.active === 'yes' ? (u.role === 'admin' ? 'Admin' : 'Employee') : 'Deactivated'}</td>
          <td className="cell-actions"><Button variant="ghost" size="icon" aria-label={`Edit ${u.name}`} onClick={() => setEdit(u)}><Pencil /></Button></td></tr>))}</Table>
      {edit && <Modal title={edit.id ? 'Edit employee' : 'Add employee'} onClose={() => setEdit(null)}>
        <Form onSubmit={async (v) => { await api(edit.id ? `users/${edit.id}` : 'users', edit.id ? 'PATCH' : 'POST', v); setEdit(null); await act(async () => {}, 'Employee saved') }}>
          <div className="field-grid">
            <Field label="Full name" name="name" defaultValue={edit.name} required /><Field label="Employee code" name="code" defaultValue={edit.code ?? nextCode()} required />
            <Field label="Email" name="email" type="email" defaultValue={edit.email} autoComplete="off" required /><Field label="Joining date" name="joinDate" type="date" defaultValue={edit.joinDate || data.today} required />
            <Field label="Phone" name="phone" type="tel" defaultValue={edit.phone} /><Field label="Shift"><select name="shiftId" defaultValue={edit.shiftId}><option value="">Office hours</option>{data.shifts.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.start} to {x.end})</option>)}</select></Field>
            <Field label="Department" name="department" list="departments" defaultValue={edit.department} /><datalist id="departments">{depts.map((d) => <option key={d} value={d} />)}</datalist><Field label="Job title" name="designation" defaultValue={edit.designation} />
            <Field label="Role"><select name="role" defaultValue={edit.role ?? 'employee'}><option value="employee">Employee</option><option value="admin">Admin</option></select></Field>
            <Field label="Status"><select name="active" defaultValue={edit.active ?? 'yes'}><option value="yes">Active</option><option value="no">Deactivated</option></select></Field>
          </div>
          {edit.id !== data.me.id && <PasswordField label={edit.id ? 'New password' : 'Password'} name="password" minLength={8} autoComplete="new-password" required={!edit.id} hint={edit.id ? 'Leave empty to keep the current password.' : 'At least 8 characters. Give it to the employee; they can change it after signing in.'} />}
        </Form></Modal>}
      {bulk && <ImportModal onClose={() => setBulk(false)} act={act} />}
    </>
  )
}
const COLUMNS = ['name', 'email', 'code', 'phone', 'department', 'designation', 'joinDate', 'shift', 'password']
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
    extra={<Button type="button" variant="outline" onClick={() => download('employees-template.csv', csv([COLUMNS, ['Ali Raza', 'ali@example.com', 'EMP-101', '', 'Sales', 'Executive', '2026-01-15', '', 'change-me-123']]), 'text/csv')}><Download /> Template</Button>}>
    <Field label="CSV file" hint="Dates look like 2026-01-15. Leave shift empty for office hours. If one row is wrong, nothing is imported."><input type="file" accept=".csv,text/csv" onChange={async (e) => setText((await e.target.files?.[0]?.text()) ?? '')} required /></Field></Form></Modal>
}

export function Attendance(p: ViewProps) {
  const { data, admin, act, setMonth } = p
  const [day, setDay] = useState(data.today), [edit, setEdit] = useState<{ u: Row; r?: Row; day: string } | null>(null), [fix, setFix] = useState('')
  const rows = admin
    ? data.users.filter((u) => u.active === 'yes' || data.attendance.some((a) => a.userId === u.id && a.date === day)).map((u) => ({ u, day }))
    : monthDays(data.month).filter((d) => d <= data.today).reverse().map((d) => ({ u: data.me, day: d }))
  return (
    <>
      <Heading eyebrow="RECORDS" title="Attendance" sub={admin ? 'See and correct the records for any day.' : 'Your daily record.'}>{!admin && <Button variant="outline" onClick={() => setFix(data.today)}><Pencil /> Request correction</Button>}
        {admin ? <input className="filter" type="date" aria-label="Date" value={day} max={data.today} onChange={async (e) => { const d = e.target.value; if (!d) return; if (!d.startsWith(data.month)) await setMonth(d.slice(0, 7)); setDay(d) }} /> : <MonthPicker data={data} setMonth={setMonth} />}</Heading>
      {!admin && <CheckCard {...p} />}
      <Table head={[admin ? 'Employee' : 'Date', 'Check in', 'Check out', 'Break', 'Worked', 'Overtime', 'Status', '']} empty="No records.">{rows.map(({ u, day: d }) => {
        const r = data.attendance.find((a) => a.userId === u.id && a.date === d)
        return <tr key={u.id + d}><td><strong>{admin ? u.name : niceDate(d, { weekday: 'short', day: 'numeric', month: 'short' })}</strong><small>{r?.note}{r?.editedBy && ` (edited by ${r.editedBy})`}</small></td><td>{r?.checkIn || '—'}</td><td>{r?.checkOut || '—'}{Number(r?.early) > 0 && <small>{r!.early} min early</small>}</td><td>{r?.breakStart ? 'On break' : Number(r?.breakMinutes) > 0 ? `${r!.breakMinutes} min` : '—'}</td><td>{r?.checkOut ? hours(worked(r)) : '—'}</td><td>{Number(r?.overtime) > 0 ? hours(Number(r!.overtime)) : '—'}</td><td><Badge s={dayStatus(data, u, d)} />{missedOut(data, u, r) && <small>No check-out</small>}</td>
          {!admin && <td className="cell-actions"><Button variant="ghost" size="icon" aria-label={`Correct ${d}`} title="Request correction" onClick={() => setFix(d)}><Pencil /></Button></td>}
          {admin && <td className="cell-actions"><Button variant="ghost" size="icon" aria-label={`Edit attendance for ${u.name}`} onClick={() => setEdit({ u, r, day: d })}><Pencil /></Button></td>}</tr>
      })}</Table>
      {edit && <Modal title={`${edit.u.name}, ${niceDate(edit.day)}`} onClose={() => setEdit(null)}>
        <Form onSubmit={async (v) => { await api('attendance', 'POST', { ...v, userId: edit.u.id, date: edit.day }); setEdit(null); await act(async () => {}, 'Attendance saved') }}
          extra={edit.r && <Button type="button" variant="destructive" onClick={() => { if (confirm('Delete this attendance record?')) { act(() => api(`attendance/${edit.r!.id}`, 'DELETE'), 'Record deleted'); setEdit(null) } }}><Trash2 /> Delete</Button>}>
          <div className="field-grid"><Field label="Check in" name="checkIn" type="time" defaultValue={edit.r?.checkIn ?? rulesFor(edit.u, data.settings, data.shifts).start} required /><Field label="Check out" name="checkOut" type="time" defaultValue={edit.r?.checkOut} /><Field label="Break minutes" name="breakMinutes" type="number" min={0} max={720} defaultValue={edit.r?.breakMinutes || 0} /></div>
          <Field label="Note" name="note" defaultValue={edit.r?.note} maxLength={300} placeholder="Reason for the change" />
        </Form></Modal>}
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
        <tr key={l.id}><td><strong>{data.users.find((u) => u.id === l.userId)?.name ?? l.employee}</strong></td><td>{l.type}</td><td>{niceDate(l.from)}{l.to !== l.from && ` to ${niceDate(l.to)}`}<small>{leaveDays(l, rulesFor(data.users.find((u) => u.id === l.userId), data.settings, data.shifts), data.holidays)} working day(s){admin && l.status === 'pending' && (() => { const u = data.users.find((x) => x.id === l.userId), b = u && balances(data, u).find((x) => x.type === l.type); return b ? `, ${b.quota - b.used} left` : '' })()}</small></td><td className="cell-wrap">{l.reason}</td><td><Badge s={l.status === 'pending' ? 'waiting' : l.status} />{l.decidedBy && <small>by {l.decidedBy}</small>}</td>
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
  const [open, setOpen] = useState(false)
  const days = monthDays(data.month), rules = rulesFor(admin ? undefined : data.me, data.settings, data.shifts)
  return (
    <>
      <Heading eyebrow="PLANNING" title="Calendar" sub="Working days, holidays and approved leave."><MonthPicker data={data} setMonth={setMonth} />{admin && <Button onClick={() => setOpen(true)}><Plus /> Add holiday</Button>}</Heading>
      <div className="calendar surface"><div className="calendar-grid">{DAYS.map((d) => <div className="calendar-head" key={d}>{d}</div>)}
        {Array.from({ length: weekday(days[0]) }, (_, i) => <div key={i} className="calendar-day calendar-blank" />)}
        {days.map((d) => { const h = data.holidays.find((x) => x.date === d)
          return <div key={d} className={`calendar-day ${isWorkday(rules, d) ? '' : 'calendar-off'} ${d === data.today ? 'calendar-today' : ''}`}><b>{Number(d.slice(8))}</b>
            {h && <span className="cal-tag cal-holiday">{h.name}{admin && <button aria-label={`Delete ${h.name}`} onClick={() => confirm(`Delete the holiday "${h.name}"?`) && act(() => api(`holidays/${h.id}`, 'DELETE'), 'Holiday deleted')}><X /></button>}</span>}
            {data.leaves.filter((l) => l.status === 'approved' && l.from <= d && d <= l.to).map((l) => <span className="cal-tag" key={l.id}>{admin ? l.employee : `${l.type} leave`}</span>)}</div> })}</div></div>
      {open && <Modal title="Add holiday" onClose={() => setOpen(false)}><Form onSubmit={async (v) => { await api('holidays', 'POST', v); setOpen(false); await act(async () => {}, 'Holiday added') }}>
        <Field label="Date" name="date" type="date" required /><Field label="Name" name="name" placeholder="Eid holiday" required /></Form></Modal>}
    </>
  )
}

export function Reports({ data: live }: ViewProps) {
  const first = `${live.today.slice(0, 7)}-01`
  const [from, setFrom] = useState(first), [to, setTo] = useState(live.today), [dept, setDept] = useState(''), [data, setData] = useState<Data>(live), [err, setErr] = useState('')
  useEffect(() => {
    let on = true
    if (from && to) api<Data>(`data?from=${from}&to=${to}`).then((d) => { if (on) { setData(d); setErr('') } }, (e) => on && setErr(e.message))
    return () => { on = false }
  }, [from, to, live])
  const depts = [...new Set(data.users.map((u) => u.department).filter(Boolean))].sort()
  const rows = useMemo(() => data.users.filter((u) => !dept || u.department === dept).map((u) => {
    const c: Record<string, number> = {}, mine = data.attendance.filter((a) => a.userId === u.id && a.date >= from && a.date <= to), one = { ...data, attendance: mine }
    for (const d of dateRange(from, to)) { const s = dayStatus(one, u, d); if (s) c[s] = (c[s] ?? 0) + 1 }
    const n = (c.present ?? 0) + (c.late ?? 0) + (c['half-day'] ?? 0), due = n + (c.absent ?? 0)
    return { u, c, n, mine, min: mine.reduce((t, a) => t + worked(a), 0), over: mine.reduce((t, a) => t + Number(a.overtime || 0), 0), rate: due ? `${Math.round((n / due) * 100)}%` : '—' }
  }).filter((r) => r.u.active === 'yes' || r.n), [data, dept, from, to])
  const name = `${from}-to-${to}`
  const summary = () => download(`attendance-summary-${name}.csv`, csv([['Code', 'Name', 'Department', 'Days worked', 'On time', 'Late', 'Half day', 'Leave', 'Absent', 'Attendance', 'Hours', 'Overtime hours'], ...rows.map(({ u, c, n, min, over, rate }) => [u.code, u.name, u.department, n, c.present ?? 0, c.late ?? 0, c['half-day'] ?? 0, c.leave ?? 0, c.absent ?? 0, rate, (min / 60).toFixed(2), (over / 60).toFixed(2)])]), 'text/csv')
  const daily = () => download(`attendance-daily-${name}.csv`, csv([['Date', 'Code', 'Name', 'Status', 'Check in', 'Check out', 'Break minutes', 'Hours', 'Overtime minutes', 'Left early minutes', 'Note'], ...rows.flatMap(({ u, mine }) => { const one = { ...data, attendance: mine }; return dateRange(from, to).map((d) => [d, dayStatus(one, u, d), mine.find((a) => a.date === d)] as const).filter(([, s]) => s && s !== 'off' && s !== 'pending').map(([d, s, a]) => [d, u.code, u.name, s, a?.checkIn ?? '', a?.checkOut ?? '', a?.breakMinutes ?? '', a ? (worked(a) / 60).toFixed(2) : '', a?.overtime ?? '', a?.early ?? '', a?.note ?? '']) })]), 'text/csv')
  return (
    <>
      <Heading eyebrow="INSIGHTS" title="Reports" sub={`${niceDate(from)} to ${niceDate(to)}`}><Button variant="outline" onClick={() => print()}><Printer /> Print or PDF</Button><Button variant="outline" onClick={daily}><Download /> Daily CSV</Button><Button onClick={summary}><Download /> Summary CSV</Button></Heading>
      <div className="filters"><input className="filter" type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /><input className="filter" type="date" aria-label="To" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
        <select className="filter" aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All departments</option>{depts.map((d) => <option key={d}>{d}</option>)}</select></div>
      {err && <p className="form-error">{err}</p>}
      <Table head={['Employee', 'Worked', 'On time', 'Late', 'Half day', 'Leave', 'Absent', 'Attendance', 'Hours', 'Overtime']} empty="No employees.">{rows.map(({ u, c, n, min, over, rate }) => <tr key={u.id}><td><strong>{u.name}</strong><small>{u.code}</small></td><td>{n}</td><td>{c.present ?? 0}</td><td>{c.late ?? 0}</td><td>{c['half-day'] ?? 0}</td><td>{c.leave ?? 0}</td><td>{c.absent ?? 0}</td><td>{rate}</td><td>{hours(min)}</td><td>{hours(over)}</td></tr>)}</Table>
      <p className="muted small">Hours count only days with a check-out and leave out breaks. Weekends, holidays and approved leave are not counted as absent.</p>
    </>
  )
}

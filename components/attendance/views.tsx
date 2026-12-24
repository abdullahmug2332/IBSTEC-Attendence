'use client'
import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Download, Fingerprint, LogOut, Pencil, Plus, Trash2, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LEAVE_TYPES, dayStatus, hours, monthDays, weekday, workedMinutes, type Row } from '@/lib/calc'
import { ApiError, Badge, Field, Form, Heading, Modal, Table, api, niceDate, type Data } from './kit'
import { StorageFields, storageBody, type StorageInfo } from './storage-form'

export type ViewProps = { data: Data; admin: boolean; act: (fn: () => Promise<any>, done?: string) => Promise<void>; setMonth: (m: string) => Promise<void>; go: (s: string) => void }
const statusOf = (d: Data, u: Row, date: string) => dayStatus(u, date, d.today, d.settings, d.attendance, d.leaves, d.holidays)
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const shift = (m: string, n: number) => { const [y, x] = m.split('-').map(Number); return new Date(Date.UTC(y, x - 1 + n, 1)).toISOString().slice(0, 7) }

function MonthPicker({ data, setMonth }: Pick<ViewProps, 'data' | 'setMonth'>) {
  return <div className="month-picker"><Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setMonth(shift(data.month, -1))}><ChevronLeft /></Button><strong>{niceDate(`${data.month}-01`, { month: 'long', year: 'numeric' })}</strong><Button variant="ghost" size="icon" aria-label="Next month" onClick={() => setMonth(shift(data.month, 1))}><ChevronRight /></Button></div>
}

export function CheckCard({ data, act }: ViewProps) {
  const rec = data.attendance.find((a) => a.userId === data.me.id && a.date === data.today)
  return (
    <section className="surface check-card">
      <div><p className="eyebrow">MY ATTENDANCE · {niceDate(data.today)}</p>
        <h2>{!rec ? 'You have not checked in yet' : rec.checkOut ? `Done for today: ${hours(workedMinutes(rec.checkIn, rec.checkOut))}` : `Checked in at ${rec.checkIn}`}</h2>
        <p className="page-subtitle">Office hours {data.settings.officeStart} to {data.settings.officeEnd}{rec?.checkOut && ` · In ${rec.checkIn}, out ${rec.checkOut}`}</p></div>
      {!rec ? <Button size="lg" onClick={() => act(() => api('check', 'POST', { action: 'in' }), 'Checked in')}><Fingerprint /> Check in</Button>
        : !rec.checkOut ? <Button size="lg" variant="outline" onClick={() => confirm('Check out for today?') && act(() => api('check', 'POST', { action: 'out' }), 'Checked out')}><LogOut /> Check out</Button> : <Badge s={rec.status} />}
    </section>
  )
}

export function Overview(p: ViewProps) {
  const { data, admin, go } = p
  const staff = data.users.filter((u) => u.active === 'yes')
  const today = staff.map((u) => statusOf(data, u, data.today))
  const mine = monthDays(data.month).map((d) => statusOf(data, data.me, d))
  const n = (list: string[], ...s: string[]) => list.filter((x) => s.includes(x)).length
  const cards = admin
    ? [['Team members', staff.length, 'Active employees', Users, ''], ['Present today', n(today, 'present', 'late', 'half-day'), `${n(today, 'pending')} not in yet`, Fingerprint, 'blue'], ['On leave', n(today, 'leave'), 'Approved leave today', CalendarDays, 'sage'], ['Late arrivals', n(today, 'late'), `After ${data.settings.graceMinutes} minutes grace`, Clock3, '']] as const
    : [['Days present', n(mine, 'present', 'late', 'half-day'), 'This month', Fingerprint, 'blue'], ['Late days', n(mine, 'late'), 'This month', Clock3, ''], ['Leave days', n(mine, 'leave'), 'This month', CalendarDays, 'sage'], ['Absent days', n(mine, 'absent'), 'This month', Users, '']] as const
  const h = Number(data.time.slice(0, 2))
  const recent = data.attendance.filter((a) => (admin ? a.date === data.today : true)).sort((a, b) => (b.date + b.checkIn).localeCompare(a.date + a.checkIn)).slice(0, 8)
  const pending = data.leaves.filter((l) => l.status === 'pending')
  return (
    <>
      <Heading eyebrow={niceDate(data.today, { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase()} title={`Good ${h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}, ${data.me.name.split(' ')[0]}`} sub={admin ? 'Attendance for your organization today.' : 'Your attendance at a glance.'}>
        <span className="timezone-chip"><Clock3 aria-hidden="true" /> {data.settings.timezone}</span></Heading>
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
  const [edit, setEdit] = useState<Row | null>(null), [q, setQ] = useState(query)
  useEffect(() => setQ(query), [query])
  const list = data.users.filter((u) => `${u.name} ${u.email} ${u.code} ${u.department}`.toLowerCase().includes(q.trim().toLowerCase()))
  const nextCode = () => { let i = data.users.length; const used = new Set(data.users.map((u) => u.code)); while (used.has(`EMP-${String(i).padStart(3, '0')}`)) i++; return `EMP-${String(i).padStart(3, '0')}` }
  return (
    <>
      <Heading eyebrow="TEAM" title="Employees" sub="Add people and manage their access."><Button onClick={() => setEdit({})}><Plus /> Add employee</Button></Heading>
      <input className="filter" aria-label="Filter employees" placeholder="Search name, email, code or department" value={q} onChange={(e) => setQ(e.target.value)} />
      <Table head={['Code', 'Name', 'Department', 'Joined', 'Access', '']} empty="No employees match.">{list.map((u) => (
        <tr key={u.id} className={u.active === 'yes' ? '' : 'row-off'}><td>{u.code}</td><td><strong>{u.name}</strong><small>{u.email}</small></td><td>{u.department || '—'}<small>{u.designation}</small></td><td>{niceDate(u.joinDate)}</td><td>{u.active === 'yes' ? (u.role === 'admin' ? 'Admin' : 'Employee') : 'Deactivated'}</td>
          <td className="cell-actions"><Button variant="ghost" size="icon" aria-label={`Edit ${u.name}`} onClick={() => setEdit(u)}><Pencil /></Button></td></tr>))}</Table>
      {edit && <Modal title={edit.id ? 'Edit employee' : 'Add employee'} onClose={() => setEdit(null)}>
        <Form onSubmit={async (v) => { await api(edit.id ? `users/${edit.id}` : 'users', edit.id ? 'PATCH' : 'POST', v); setEdit(null); await act(async () => {}, 'Employee saved') }}>
          <div className="field-grid">
            <Field label="Full name" name="name" defaultValue={edit.name} required /><Field label="Employee code" name="code" defaultValue={edit.code ?? nextCode()} required />
            <Field label="Email" name="email" type="email" defaultValue={edit.email} autoComplete="off" required /><Field label="Joining date" name="joinDate" type="date" defaultValue={edit.joinDate || data.today} required />
            <Field label="Department" name="department" defaultValue={edit.department} /><Field label="Job title" name="designation" defaultValue={edit.designation} />
            <Field label="Role"><select name="role" defaultValue={edit.role ?? 'employee'}><option value="employee">Employee</option><option value="admin">Admin</option></select></Field>
            <Field label="Status"><select name="active" defaultValue={edit.active ?? 'yes'}><option value="yes">Active</option><option value="no">Deactivated</option></select></Field>
          </div>
          {edit.id !== data.me.id && <Field label={edit.id ? 'New password' : 'Password'} name="password" type="password" minLength={8} autoComplete="new-password" required={!edit.id} hint={edit.id ? 'Leave empty to keep the current password.' : 'At least 8 characters. Give it to the employee; they can change it after signing in.'} />}
        </Form></Modal>}
    </>
  )
}

export function Attendance(p: ViewProps) {
  const { data, admin, act, setMonth } = p
  const [day, setDay] = useState(data.today), [edit, setEdit] = useState<{ u: Row; r?: Row; day: string } | null>(null)
  const rows = admin
    ? data.users.filter((u) => u.active === 'yes' || data.attendance.some((a) => a.userId === u.id && a.date === day)).map((u) => ({ u, day }))
    : monthDays(data.month).filter((d) => d <= data.today).reverse().map((d) => ({ u: data.me, day: d }))
  return (
    <>
      <Heading eyebrow="RECORDS" title="Attendance" sub={admin ? 'See and correct the records for any day.' : 'Your daily record.'}>
        {admin ? <input className="filter" type="date" aria-label="Date" value={day} max={data.today} onChange={async (e) => { const d = e.target.value; if (!d) return; if (!d.startsWith(data.month)) await setMonth(d.slice(0, 7)); setDay(d) }} /> : <MonthPicker data={data} setMonth={setMonth} />}</Heading>
      {!admin && <CheckCard {...p} />}
      <Table head={[admin ? 'Employee' : 'Date', 'Check in', 'Check out', 'Worked', 'Status', ...(admin ? [''] : [])]} empty="No records.">{rows.map(({ u, day: d }) => {
        const r = data.attendance.find((a) => a.userId === u.id && a.date === d)
        return <tr key={u.id + d}><td><strong>{admin ? u.name : niceDate(d, { weekday: 'short', day: 'numeric', month: 'short' })}</strong><small>{r?.note}{r?.editedBy && ` (edited by ${r.editedBy})`}</small></td><td>{r?.checkIn || '—'}</td><td>{r?.checkOut || '—'}</td><td>{r?.checkOut ? hours(workedMinutes(r.checkIn, r.checkOut)) : '—'}</td><td><Badge s={statusOf(data, u, d)} /></td>
          {admin && <td className="cell-actions"><Button variant="ghost" size="icon" aria-label={`Edit attendance for ${u.name}`} onClick={() => setEdit({ u, r, day: d })}><Pencil /></Button></td>}</tr>
      })}</Table>
      {edit && <Modal title={`${edit.u.name}, ${niceDate(edit.day)}`} onClose={() => setEdit(null)}>
        <Form onSubmit={async (v) => { await api('attendance', 'POST', { ...v, userId: edit.u.id, date: edit.day }); setEdit(null); await act(async () => {}, 'Attendance saved') }}
          extra={edit.r && <Button type="button" variant="destructive" onClick={() => { if (confirm('Delete this attendance record?')) { act(() => api(`attendance/${edit.r!.id}`, 'DELETE'), 'Record deleted'); setEdit(null) } }}><Trash2 /> Delete</Button>}>
          <div className="field-grid"><Field label="Check in" name="checkIn" type="time" defaultValue={edit.r?.checkIn ?? data.settings.officeStart} required /><Field label="Check out" name="checkOut" type="time" defaultValue={edit.r?.checkOut} /></div>
          <Field label="Note" name="note" defaultValue={edit.r?.note} maxLength={300} placeholder="Reason for the change" />
        </Form></Modal>}
    </>
  )
}

export function Leaves({ data, admin, act }: ViewProps) {
  const [open, setOpen] = useState(false)
  const remove = (l: Row) => confirm('Delete this leave request?') && act(() => api(`leaves/${l.id}`, 'DELETE'), 'Request deleted')
  return (
    <>
      <Heading eyebrow="TIME OFF" title="Leave requests" sub={admin ? 'Approve or reject requests from your team.' : 'Ask for time off and follow the decision.'}><Button onClick={() => setOpen(true)}><Plus /> Request leave</Button></Heading>
      <Table head={['Employee', 'Type', 'Dates', 'Reason', 'Status', '']} empty="No leave requests yet.">{[...data.leaves].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending')).map((l) => (
        <tr key={l.id}><td><strong>{data.users.find((u) => u.id === l.userId)?.name ?? l.employee}</strong></td><td>{l.type}</td><td>{niceDate(l.from)}{l.to !== l.from && ` to ${niceDate(l.to)}`}</td><td className="cell-wrap">{l.reason}</td><td><Badge s={l.status === 'pending' ? 'waiting' : l.status} />{l.decidedBy && <small>by {l.decidedBy}</small>}</td>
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
  const days = monthDays(data.month), working = data.settings.workingDays.split(',')
  return (
    <>
      <Heading eyebrow="PLANNING" title="Calendar" sub="Working days, holidays and approved leave."><MonthPicker data={data} setMonth={setMonth} />{admin && <Button onClick={() => setOpen(true)}><Plus /> Add holiday</Button>}</Heading>
      <div className="calendar surface"><div className="calendar-grid">{DAYS.map((d) => <div className="calendar-head" key={d}>{d}</div>)}
        {Array.from({ length: weekday(days[0]) }, (_, i) => <div key={i} className="calendar-day calendar-blank" />)}
        {days.map((d) => { const h = data.holidays.find((x) => x.date === d)
          return <div key={d} className={`calendar-day ${working.includes(String(weekday(d))) ? '' : 'calendar-off'} ${d === data.today ? 'calendar-today' : ''}`}><b>{Number(d.slice(8))}</b>
            {h && <span className="cal-tag cal-holiday">{h.name}{admin && <button aria-label={`Delete ${h.name}`} onClick={() => confirm(`Delete the holiday "${h.name}"?`) && act(() => api(`holidays/${h.id}`, 'DELETE'), 'Holiday deleted')}><X /></button>}</span>}
            {data.leaves.filter((l) => l.status === 'approved' && l.from <= d && d <= l.to).map((l) => <span className="cal-tag" key={l.id}>{admin ? l.employee : `${l.type} leave`}</span>)}</div> })}</div></div>
      {open && <Modal title="Add holiday" onClose={() => setOpen(false)}><Form onSubmit={async (v) => { await api('holidays', 'POST', v); setOpen(false); await act(async () => {}, 'Holiday added') }}>
        <Field label="Date" name="date" type="date" required /><Field label="Name" name="name" placeholder="Eid holiday" required /></Form></Modal>}
    </>
  )
}

export function Reports({ data, setMonth }: ViewProps) {
  const rows = useMemo(() => data.users.map((u) => {
    const c: Record<string, number> = {}
    for (const d of monthDays(data.month)) { const s = statusOf(data, u, d); if (s) c[s] = (c[s] ?? 0) + 1 }
    const min = data.attendance.filter((a) => a.userId === u.id && a.date.startsWith(data.month)).reduce((t, a) => t + workedMinutes(a.checkIn, a.checkOut), 0)
    return { u, c, min, worked: (c.present ?? 0) + (c.late ?? 0) + (c['half-day'] ?? 0) }
  }).filter((r) => r.u.active === 'yes' || r.worked), [data])
  const save = () => {
    // a leading quote stops Excel from running names or codes as formulas
    const cell = (v: string | number) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`
    const csv = [['Code', 'Name', 'Department', 'Days worked', 'On time', 'Late', 'Half day', 'Leave', 'Absent', 'Hours'], ...rows.map(({ u, c, min, worked }) => [u.code, u.name, u.department, worked, c.present ?? 0, c.late ?? 0, c['half-day'] ?? 0, c.leave ?? 0, c.absent ?? 0, (min / 60).toFixed(2)])].map((r) => r.map(cell).join(',')).join('\r\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = `attendance-${data.month}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <>
      <Heading eyebrow="INSIGHTS" title="Reports" sub="Monthly totals from the saved records."><MonthPicker data={data} setMonth={setMonth} /><Button variant="outline" onClick={save} disabled={!rows.length}><Download /> Download CSV</Button></Heading>
      <Table head={['Employee', 'Worked', 'On time', 'Late', 'Half day', 'Leave', 'Absent', 'Hours']} empty="No employees yet.">{rows.map(({ u, c, min, worked }) => <tr key={u.id}><td><strong>{u.name}</strong><small>{u.code}</small></td><td>{worked}</td><td>{c.present ?? 0}</td><td>{c.late ?? 0}</td><td>{c['half-day'] ?? 0}</td><td>{c.leave ?? 0}</td><td>{c.absent ?? 0}</td><td>{hours(min)}</td></tr>)}</Table>
      <p className="muted small">Hours count only days with a check-out. Weekends and holidays are not counted as absent.</p>
    </>
  )
}

export function SettingsView({ data, act }: ViewProps) {
  const s = data.settings
  const [days, setDays] = useState(s.workingDays.split(',')), [info, setInfo] = useState<(StorageInfo & { canWrite: boolean }) | null>(null), [msg, setMsg] = useState(''), [err, setErr] = useState('')
  const load = () => api('storage').then(setInfo).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  const storage = async (v: object, test: boolean) => {
    setMsg('')
    const body = { ...storageBody(v as Record<string, unknown>), test }
    let r
    try { r = await api('storage', 'POST', body) } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'existing' || !confirm(`${e.message}\n\nUse that data?`)) throw e
      r = await api('storage', 'POST', { ...body, useExisting: true })
    }
    setMsg(r.message)
    if (!test) { await load(); await act(async () => {}) }
  }
  return (
    <>
      <Heading eyebrow="CONFIGURATION" title="Settings" sub="Office rules and data storage." />
      <div className="settings-grid">
        <section className="surface"><div className="surface-header"><div><h2>Office rules</h2><p>Changes apply to new check-ins. Past records keep their status.</p></div></div>
          <Form onSubmit={async (v) => { await api('settings', 'POST', { ...v, workingDays: days.join(',') }); await act(async () => {}, 'Settings saved') }}>
            <div className="field-grid"><Field label="Company name" name="companyName" defaultValue={s.companyName} required /><Field label="Time zone" name="timezone" defaultValue={s.timezone} required />
              <Field label="Office start" name="officeStart" type="time" defaultValue={s.officeStart} required /><Field label="Office end" name="officeEnd" type="time" defaultValue={s.officeEnd} hint="For a night shift, set an end earlier than the start." required />
              <Field label="Grace minutes" name="graceMinutes" type="number" min={0} max={240} defaultValue={s.graceMinutes} hint="Later than this counts as late." required /><Field label="Half-day hours" name="halfDayHours" type="number" min={0} max={12} step="0.5" defaultValue={s.halfDayHours} hint="Working less than this counts as a half day." required /></div>
            <fieldset className="days"><legend>Working days</legend>{DAYS.map((d, i) => <label key={d} className={days.includes(String(i)) ? 'day-on' : ''}><input type="checkbox" checked={days.includes(String(i))} onChange={(e) => setDays(e.target.checked ? [...days, String(i)] : days.filter((x) => x !== String(i)))} />{d}</label>)}</fieldset>
          </Form></section>
        <section className="surface"><div className="surface-header"><div><h2>Data storage</h2><p>Your data is copied when you move to an empty storage.</p></div></div>
          {err && <p className="form-error">{err}</p>}
          {info && !info.canWrite && <p className="note pad">In use: <strong>{info.provider === 'sheets' ? 'Google Sheets' : 'MySQL'}</strong>. On Vercel, change it with environment variables and redeploy. Data is not copied automatically there.</p>}
          {info?.canWrite && <StorageForm key={JSON.stringify(info)} info={info} send={storage} />}
          {msg && <p className="note pad" role="status">{msg}</p>}</section>
      </div>
    </>
  )
}
function StorageForm({ info, send }: { info: StorageInfo; send: (v: object, test: boolean) => Promise<void> }) {
  return <Form submit="Save and use" onSubmit={(v) => send(v, v.test === '1')} extra={<Button type="submit" variant="outline" name="test" value="1">Test connection</Button>}><StorageFields info={info} /></Form>
}

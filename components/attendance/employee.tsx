'use client'
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Download, Pencil, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { addDays, balances, duration, hours, lateBy, leaveDays, monthDays, range12, rulesFor, summarize, time12, worked, type Row } from '@/lib/calc'
import { Columns, DAY_COLORS } from './chart'
import { Badge, DAYS, Table, api, csv, download, niceDate, when, type Data, type ViewProps } from './kit'
import { AttendanceModal, EmployeeModal } from './views'

const SHOW = [['', 'All days'], ['worked', 'Days worked'], ['is-late', 'Late'], ['half-day', 'Half days'], ['leave', 'Leave'], ['absent', 'Absent'], ['overtime', 'Overtime'], ['missed', 'No check-out']]
const month = (m: string, n: number) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7)

/** Everything about one person. Admins open anyone; an employee sees only their own record. */
export function EmployeePage(p: ViewProps & { id: string; back?: () => void }) {
  const { data: live, admin, act, id, back } = p, thisMonth = live.today.slice(0, 7)
  const [period, setPeriod] = useState('month'), [from, setFrom] = useState(`${thisMonth}-01`), [to, setTo] = useState(live.today), [show, setShow] = useState('')
  const [data, setData] = useState<Data | null>(null), [err, setErr] = useState(''), [edit, setEdit] = useState<Row | null>(null), [day, setDay] = useState<{ u: Row; r?: Row; day: string } | null>(null)
  useEffect(() => {
    let on = true
    api<Data>(`data?from=${from}&to=${to}&user=${encodeURIComponent(id)}`).then((d) => { if (on) { setData(d); setErr('') } }, (e) => on && setErr(e.message))
    return () => { on = false }
  }, [from, to, id, live])
  const choose = (v: string) => {
    setPeriod(v)
    const last = month(thisMonth, -1), set = (a: string, b: string) => { setFrom(a); setTo(b) }
    if (v === 'month') set(`${thisMonth}-01`, live.today)
    if (v === 'last') set(`${last}-01`, monthDays(last).at(-1)!)
    if (v === 'quarter') set(`${month(thisMonth, -2)}-01`, live.today)
    if (v === 'year') set(`${live.today.slice(0, 4)}-01-01`, live.today)
  }
  useEffect(() => { if (period !== 'custom') choose(period) }, [live.today]) // a new day started while the page was open
  const user = data?.users.find((u) => u.id === id), s = useMemo(() => (data && user ? summarize(data, user, from, to) : null), [data, user, from, to])
  const goBack = back && <Button variant="ghost" size="sm" className="back" onClick={back}><ArrowLeft /> Employees</Button>
  if (!data || !user || !s) return <>{goBack}<p className={`surface table-empty ${err ? 'form-error' : ''}`}>{err || (data ? 'This employee was not found.' : 'Loading…')}</p></>

  const rules = rulesFor(user, data), leaves = data.leaves.filter((l) => l.userId === id), fixes = data.corrections.filter((c) => c.userId === id), late = (a?: Row) => lateBy(rules, a)
  const counted = s.days.filter((d) => d.status), rows = counted.filter(({ status, record: r }) => !show || (show === 'worked' ? r : show === 'is-late' ? late(r) > 0 : show === 'overtime' ? Number(r?.overtime) > 0 : show === 'missed' ? r && !r.checkOut && r.date < live.today : status === show)).reverse()
  // one column per day for short periods, one per month for long ones
  const long = counted.length > 62, keys = long ? [...new Set(counted.map((d) => d.date.slice(0, 7)))] : counted.map((d) => d.date)
  const pick = (k: string) => counted.filter((d) => d.date.startsWith(k)), add = (f: (a: Row) => number) => keys.map((k) => pick(k).reduce((n, d) => n + (d.record ? f(d.record) : 0), 0))
  const axis = { labels: keys.map((k) => (long ? niceDate(`${k}-01`, { month: 'short' }) : String(Number(k.slice(8))))), names: keys.map((k) => (long ? niceDate(`${k}-01`, { month: 'long', year: 'numeric' }) : niceDate(k, { weekday: 'short', day: 'numeric', month: 'short' }))) }
  const days = (st: string) => keys.map((k) => pick(k).filter((d) => d.status === st).length)
  const tiles: [string, string | number, string][] = [
    ['Attendance', s.rate, `${s.present} of ${s.present + s.absent} working days`], ['Days worked', s.present, s.averageIn ? `Usually in at ${time12(s.averageIn)}` : 'No check-ins'],
    ['Late', s.lateDays, s.lateDays ? `${duration(s.lateMinutes)} in total, longest ${duration(s.lateMost)}` : 'Never late'], ['Half days', s.half, `Less than ${rules.half} hours worked`],
    ['Leave', s.leave, 'Approved working days'], ['Absent', s.absent, 'No record and no leave'],
    ['Hours worked', hours(s.minutes), s.breakMinutes ? `Breaks: ${duration(s.breakMinutes)}` : 'Breaks not included'], ['Overtime', hours(s.overtime), `On ${s.overtimeDays} day${s.overtimeDays === 1 ? '' : 's'}`],
    ['Left early', s.earlyDays, s.earlyDays ? `${duration(s.earlyMinutes)} in total` : 'Never left early'], ['No check-out', s.missed, 'Days without a check-out'],
  ]
  const save = () => download(`${user.code}-${from}-to-${to}.csv`.replace(/[^\w.-]/g, '-'), csv([['Date', 'Day', 'Status', 'Check in', 'Check out', 'Late minutes', 'Break minutes', 'Hours', 'Overtime minutes', 'Left early minutes', 'Note', 'Edited by'], ...counted.map(({ date, status, record: r }) => [date, DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()], status, time12(r?.checkIn), time12(r?.checkOut), r ? late(r) : '', r?.breakMinutes ?? '', r ? (worked(r) / 60).toFixed(2) : '', r?.overtime ?? '', r?.early ?? '', r?.note ?? '', r?.editedBy ?? ''])]), 'text/csv')
  return (
    <>
      {goBack}
      <section className="surface person"><div className="person-top"><div className="person-avatar" aria-hidden="true">{user.name[0]?.toUpperCase()}</div><div><h1>{user.name}</h1><p>{[user.designation, user.department, user.code].filter(Boolean).join(' · ')}{user.active !== 'yes' && ' · Deactivated'}</p></div>
        <div className="heading-actions">{admin && <Button variant="outline" onClick={() => setEdit(live.users.find((u) => u.id === id) ?? user)}><Pencil /> Edit</Button>}<Button variant="outline" onClick={() => print()}><Printer /> Print or PDF</Button><Button variant="outline" onClick={save}><Download /> CSV</Button></div></div>
        <dl className="facts">{[['Email', user.email], ['Phone', user.phone], ['Joined', niceDate(user.joinDate)], ['Access', user.role === 'admin' ? 'Admin' : 'Employee'], ['Team and shift', rules.name], ['Hours', range12(rules.start, rules.end)], ['Working days', rules.days.length === 7 ? 'Every day' : rules.days.map((d) => DAYS[+d]).join(', ')], ['Late after', `${rules.grace} min`], ['Breaks', rules.breaks.map((b) => `${b.name} ${range12(b.start, b.end)}`).join(', ')]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}</dl></section>
      <div className="filters"><select className="filter" aria-label="Period" value={period} onChange={(e) => choose(e.target.value)}><option value="month">This month</option><option value="last">Last month</option><option value="quarter">Last 3 months</option><option value="year">This year</option><option value="custom">Choose dates</option></select>
        {period === 'custom' && <><input className="filter" type="date" aria-label="From" value={from} min={addDays(to, -365)} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /><input className="filter" type="date" aria-label="To" value={to} min={from} max={addDays(from, 365)} onChange={(e) => e.target.value && setTo(e.target.value)} /></>}<span className="muted period">{niceDate(from)} to {niceDate(to)}</span></div>
      {err && <p className="form-error">{err}</p>}
      <div className="metric-grid tiles">{tiles.map(([t, v, f]) => <article className="metric-card" key={t}><div className="metric-top"><span>{t}</span></div><div className="metric-value">{v}</div><div className="metric-foot">{f}</div></article>)}</div>
      {s.records.length > 0 && <div className="viz-grid">
        {long && <Columns title="Days by type" note="Each month" {...axis} series={[{ name: 'On time', color: DAY_COLORS.onTime, values: days('present') }, { name: 'Late', color: DAY_COLORS.late, values: days('late') }, { name: 'Leave', color: DAY_COLORS.leave, values: days('leave') }, { name: 'Half day', color: DAY_COLORS.half, values: days('half-day') }, { name: 'Absent', color: DAY_COLORS.absent, values: days('absent') }]} />}
        {s.minutes > 0 && <Columns title="Hours worked" note={long ? 'Each month, without breaks' : 'Each day, without breaks'} {...axis} format={(v) => `${Math.round(v * 10) / 10}h`} series={[{ name: 'Worked', color: DAY_COLORS.onTime, values: add(worked).map((m) => m / 60) }]} />}
        {s.lateDays > 0 && <Columns title="Minutes late" note={long ? 'Each month' : 'Each day'} {...axis} format={(v) => `${Math.round(v)}m`} series={[{ name: 'Late', color: DAY_COLORS.late, values: add(late) }]} />}</div>}
      <div className="section-title"><h2>Daily records</h2><select className="filter" aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}>{SHOW.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
      <Table head={['Date', 'Check in', 'Late', 'Check out', 'Left early', 'Break', 'Worked', 'Overtime', 'Status', ...(admin ? [''] : [])]} empty="No days match.">{rows.map(({ date, status, record: r }) => <tr key={date}>
        <td><strong>{niceDate(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</strong>{(r?.note || r?.editedBy) && <small>{r.note}{r.editedBy && ` (edited by ${r.editedBy})`}</small>}</td><td>{time12(r?.checkIn) || '—'}</td><td>{late(r) > 0 ? <span className="late-text">{duration(late(r))}</span> : '—'}</td><td>{time12(r?.checkOut) || (r && date < live.today ? 'No check-out' : '—')}</td><td>{Number(r?.early) > 0 ? duration(Number(r!.early)) : '—'}</td><td>{Number(r?.breakMinutes) > 0 ? duration(Number(r!.breakMinutes)) : '—'}</td><td>{r?.checkOut ? hours(worked(r)) : '—'}</td><td>{Number(r?.overtime) > 0 ? hours(Number(r!.overtime)) : '—'}</td><td><Badge s={status} /></td>
        {admin && <td className="cell-actions"><Button variant="ghost" size="icon" aria-label={`Edit ${date}`} onClick={() => setDay({ u: user, r, day: date })}><Pencil /></Button></td>}</tr>)}</Table>
      <div className="section-title"><h2>Leave</h2></div>
      <div className="balance">{balances(data, user).map((b) => <div key={b.type}><strong>{b.quota - b.used} of {b.quota}</strong><span className="muted">{b.type} days left this year</span></div>)}</div>
      <Table head={['Type', 'Dates', 'Days', 'Reason', 'Status', 'Requested']} empty="No leave requests.">{leaves.map((l) => <tr key={l.id}><td><strong>{l.type}</strong></td><td>{niceDate(l.from)}{l.to !== l.from && ` to ${niceDate(l.to)}`}</td><td>{leaveDays(l, user, data)}</td><td className="cell-wrap">{l.reason}</td><td><Badge s={l.status === 'pending' ? 'waiting' : l.status} />{l.decidedBy && <small>by {l.decidedBy}</small>}</td><td>{when(l.createdAt, data.settings.timezone)}</td></tr>)}</Table>
      {fixes.length > 0 && <><div className="section-title"><h2>Correction requests</h2></div><Table head={['Date', 'Requested times', 'Reason', 'Status']} empty="">{fixes.map((c) => <tr key={c.id}><td><strong>{niceDate(c.date)}</strong></td><td>{time12(c.checkIn)} to {time12(c.checkOut) || '—'}</td><td className="cell-wrap">{c.reason}</td><td><Badge s={c.status === 'pending' ? 'waiting' : c.status} />{c.decidedBy && <small>by {c.decidedBy}</small>}</td></tr>)}</Table></>}
      {edit && <EmployeeModal data={live} edit={edit} act={act} onClose={() => setEdit(null)} />}
      {day && <AttendanceModal data={live} edit={day} act={act} onClose={() => setDay(null)} />}
    </>
  )
}

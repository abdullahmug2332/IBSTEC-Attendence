'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, ClipboardPen, CloudOff, FileBarChart2, Fingerprint, History, KeyRound, LayoutDashboard, LogOut, Megaphone, Menu, Moon, Plane, Search, Settings2, Timer, UserRound, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ApiError, Form, Modal, PasswordField, api, type Data } from './kit'
import { Alerts, Announcements, AuditLog, Corrections } from './more-views'
import { BrandMark, Center, Login, Setup, type SetupInfo } from './screens'
import { Attendance, Calendar, Employees, Leaves, Overview, Reports } from './views'
import { InstallApp, connectPush, disconnectPush } from './device'
import { Finder } from './finder'
import { EmployeePage } from './employee'
import { Teams } from './teams'
import { SettingsView, ThemeModal } from './settings'
import { applyCompany, applyTheme } from './theme'

const NAV = [
  { label: 'Overview', icon: LayoutDashboard, group: 'WORKSPACE' }, { label: 'Employees', icon: Users, group: 'WORKSPACE', admin: true },
  { label: 'My record', icon: UserRound, group: 'WORKSPACE' },
  { label: 'Attendance', icon: Fingerprint, group: 'WORKSPACE' }, { label: 'Leave requests', icon: Plane, group: 'WORKSPACE' }, { label: 'Corrections', icon: ClipboardPen, group: 'WORKSPACE' },
  { label: 'Calendar', icon: CalendarDays, group: 'MANAGE' }, { label: 'Announcements', icon: Megaphone, group: 'MANAGE' }, { label: 'Teams', icon: Timer, group: 'MANAGE', admin: true }, { label: 'Reports', icon: FileBarChart2, group: 'MANAGE', admin: true },
  { label: 'Activity log', icon: History, group: 'MANAGE', admin: true }, { label: 'Settings', icon: Settings2, group: 'MANAGE', admin: true },
]
// How often new data is fetched. Closed and hidden apps get phone alerts instead, which keeps hosting costs low.
const ADMIN_MS = 15000, EMPLOYEE_MS = 20000, HIDDEN_MS = 120000
type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'setup'; info: SetupInfo } | { kind: 'login'; company: string; logo: string } | { kind: 'ready'; data: Data }

export default function App() {
  const [state, setState] = useState<State>({ kind: 'loading' }), [message, setMessage] = useState('')
  const start = useCallback(async (note = '') => {
    setMessage(note)
    try {
      const s = await api('state')
      if (s.setup) setState({ kind: 'setup', info: s })
      else applyCompany(s.accent, s.defaultTheme)
      if (s.setup) return
      if (!s.me) setState({ kind: 'login', company: s.companyName, logo: s.logo })
      else setState({ kind: 'ready', data: await api<Data>('data') })
    } catch (e) { setState({ kind: 'error', message: (e as Error).message }) }
  }, [])
  useEffect(() => { const m = matchMedia('(prefers-color-scheme: dark)'); m.addEventListener('change', applyTheme); return () => m.removeEventListener('change', applyTheme) }, [])
  useEffect(() => { start(); if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => undefined) }, [start])
  if (state.kind === 'loading') return <Center title="Loading" sub="Opening your workspace…" />
  if (state.kind === 'error') return <Center title="Cannot open the workspace" sub={state.message}><Button onClick={() => start()}>Try again</Button></Center>
  if (state.kind === 'setup') return <Setup info={state.info} done={start} />
  if (state.kind === 'login') return <Login company={state.company} logo={state.logo} message={message} done={start} />
  return <Shell data={state.data} setData={(data) => setState({ kind: 'ready', data })} restart={start} />
}

function Shell({ data, setData, restart }: { data: Data; setData: (d: Data) => void; restart: (m?: string) => Promise<void> }) {
  const admin = data.me.role === 'admin'
  const [active, setActive] = useState('Overview'), [menu, setMenu] = useState(false), [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null)
  const [pw, setPw] = useState(false), [look, setLook] = useState(false), [find, setFind] = useState(false), [online, setOnline] = useState(true)
  const pending = data.leaves.filter((l) => l.status === 'pending').length
  const fixes = data.corrections.filter((c) => c.status === 'pending').length, counts: Record<string, number> = { 'Leave requests': pending, Corrections: fixes }
  const month = data.month === data.today.slice(0, 7) ? '' : data.month, turn = useRef(0), seen = useRef(new Set(data.notifications.map((n) => n.id))), pushed = useRef(false)
  const load = useCallback(async (m: string) => {
    const mine = ++turn.current, d = await api<Data>(`data?month=${m}`)
    if (mine !== turn.current) return // a newer request is already on its way
    const fresh = d.notifications.filter((n) => !seen.current.has(n.id) && n.createdAt > d.seenAt)
    d.notifications.forEach((n) => seen.current.add(n.id))
    if (fresh.length) {
      const text = fresh.length > 1 ? `${fresh.length} new notifications. ${fresh[0].title}` : fresh[0].title
      setToast({ text })
      const local = fresh.filter((n) => !pushed.current || n.id.startsWith('break')) // breaks follow the clock, so no server message exists for them
      if (local.length && document.hidden && 'Notification' in window && Notification.permission === 'granted') navigator.serviceWorker?.ready.then((r) => r.showNotification(local[0].title, { body: local[0].body, icon: '/icon-192.png', badge: '/badge.png', tag: 'attendance', data: { page: local[0].page } })).catch(() => {})
    }
    setData(d)
  }, [setData])
  const fail = useCallback((e: unknown) => { if (e instanceof ApiError && e.status === 401) restart('Please sign in again.'); else setToast({ text: (e as Error).message, bad: true }) }, [restart])
  const act = async (fn: () => Promise<any>, done?: string) => { try { const r = await fn(); await load(month); const text = r?.message ?? done; if (text) setToast({ text }) } catch (e) { fail(e) } }
  const setMonth = async (m: string) => { try { await load(m) } catch (e) { fail(e) } }
  const [person, setPerson] = useState('')
  // the address always names the page, so refresh, back and shared links work
  const visit = (page: string, id = '') => { setActive(page); setPerson(id); setMenu(false); history.pushState(null, '', id ? `/employees/${id}` : page === 'Overview' ? '/' : `/?page=${encodeURIComponent(page)}`); scrollTo(0, 0) }
  const go = (s: string) => visit(s), open = (id: string) => (admin ? visit('Employees', id) : visit('My record'))
  useEffect(() => {
    const show = (page: string | null) => { setActive(NAV.some((n) => n.label === page && (admin || !n.admin)) ? page! : 'Overview'); setPerson('') }
    const read = () => { const id = location.pathname.match(/^\/employees\/([^/]+)$/)?.[1]; if (id && admin) { setActive('Employees'); setPerson(id) } else show(id ? 'My record' : new URLSearchParams(location.search).get('page')) }
    const tapped = (e: MessageEvent) => { if (e.data?.page) { history.pushState(null, '', `/?page=${encodeURIComponent(e.data.page)}`); show(e.data.page) } } // a phone alert was tapped
    read(); addEventListener('popstate', read); navigator.serviceWorker?.addEventListener('message', tapped)
    return () => { removeEventListener('popstate', read); navigator.serviceWorker?.removeEventListener('message', tapped) }
  }, [admin])

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.bad ? 7000 : 3000); return () => clearTimeout(t) }, [toast])
  useEffect(() => {
    const net = () => setOnline(navigator.onLine)
    net(); addEventListener('online', net); addEventListener('offline', net)
    return () => { removeEventListener('online', net); removeEventListener('offline', net) }
  }, [])
  useEffect(() => { // live updates: new records and alerts arrive without a page reload
    let t: ReturnType<typeof setTimeout>
    const tick = async () => { clearTimeout(t); if (navigator.onLine) await load(month).catch((e) => { if (e instanceof ApiError && e.status === 401) fail(e) }); wait() }
    const wait = () => { clearTimeout(t); if (alive) t = setTimeout(tick, document.hidden ? HIDDEN_MS : admin ? ADMIN_MS : EMPLOYEE_MS) }
    const shown = () => (document.hidden ? wait() : tick())
    let alive = true
    wait(); document.addEventListener('visibilitychange', shown)
    return () => { alive = false; clearTimeout(t); document.removeEventListener('visibilitychange', shown) }
  }, [load, month, fail, admin])
  useEffect(() => { connectPush(data.pushKey).then(() => { pushed.current = 'Notification' in window && Notification.permission === 'granted' }, () => {}) }, [data.pushKey, data.me.id])
  const title = person ? data.users.find((u) => u.id === person)?.name ?? 'Employee' : active
  useEffect(() => { document.title = `${title} | ${data.settings.companyName}` }, [title, data.settings.companyName])
  const { accent, defaultTheme } = data.settings
  useEffect(() => applyCompany(accent, defaultTheme), [accent, defaultTheme])

  const p = { data, admin, act, setMonth, go, open }
  const pages = NAV.filter((n) => admin || !n.admin).map((n) => n.label)
  const signOut = async () => { await disconnectPush().catch(() => {}); try { await api('logout', 'POST'); history.replaceState(null, '', '/'); await restart() } catch (e) { fail(e) } }
  return (
    <main className="app-frame">
      {menu && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMenu(false)} />}
      <aside className={`sidebar ${menu ? 'sidebar-open' : ''}`}>
        <div className="brand"><BrandMark logo={data.settings.logo} /><span className="brand-name">{data.settings.companyName}<span>.</span></span></div>
        <nav className="side-nav" aria-label="Main navigation">{['WORKSPACE', 'MANAGE'].map((g) => <div className="nav-group" key={g}><div className="nav-label">{g}</div>
          {NAV.filter((n) => n.group === g && (admin || !n.admin)).map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${active === label ? 'nav-active' : ''}`} aria-current={active === label ? 'page' : undefined} onClick={() => go(label)}><Icon aria-hidden="true" /><span>{label}</span>{counts[label] > 0 && <span className="nav-count">{counts[label]}</span>}</button>)}</div>)}</nav>
        <div className="sidebar-bottom"><InstallApp /><div className="profile-row"><div className="profile-avatar">{data.me.name[0]?.toUpperCase()}</div><span className="profile-copy"><strong>{data.me.name}</strong><small>{admin ? 'Administrator' : data.me.designation || 'Employee'}</small></span>
          <Button variant="ghost" size="icon" aria-label="Change password" title="Change password" onClick={() => setPw(true)}><KeyRound /></Button>
          <Button variant="ghost" size="icon" aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut /></Button></div></div>
      </aside>
      <section className="main-column">
        <header className="topbar"><div className="topbar-left"><Button variant="ghost" size="icon" className="mobile-menu" aria-label="Open navigation" onClick={() => setMenu(true)}><Menu /></Button><div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>{title}</strong></div></div>
          <div className="topbar-actions">
            <Finder pages={pages} users={admin ? data.users : []} go={go} open={open} />
            <Button variant="ghost" size="icon" className="find-mobile" aria-label="Search" onClick={() => setFind(true)}><Search /></Button>
            <span className={`connection-pill ${online ? 'is-online' : 'is-offline'}`} role="status">{online ? <><span className="connection-dot" />Online</> : <><CloudOff aria-hidden="true" /> Offline</>}</span>
            <Button variant="ghost" size="icon" aria-label="Light or dark theme" title="Light or dark theme" onClick={() => setLook(true)}><Moon /></Button>
            <Alerts {...p} /></div></header>
        <div className="page-content">
          {active === 'Overview' && <Overview {...p} />}{active === 'My record' && <EmployeePage key={data.me.id} {...p} id={data.me.id} />}
          {active === 'Employees' && admin && person && <EmployeePage key={person} {...p} id={person} back={() => go('Employees')} />}{active === 'Employees' && admin && !person && <Employees {...p} query="" />}{active === 'Attendance' && <Attendance {...p} />}
          {active === 'Leave requests' && <Leaves {...p} />}{active === 'Calendar' && <Calendar {...p} />}{active === 'Corrections' && <Corrections {...p} />}{active === 'Announcements' && <Announcements {...p} />}{active === 'Teams' && admin && <Teams {...p} />}{active === 'Activity log' && admin && <AuditLog {...p} />}
          {active === 'Reports' && admin && <Reports {...p} />}{active === 'Settings' && admin && <SettingsView {...p} />}
        </div>
      </section>
      <nav className="bottom-nav" aria-label="Quick navigation">{(admin ? ['Overview', 'Employees', 'Attendance', 'Leave requests'] : ['Overview', 'Attendance', 'Leave requests', 'My record']).map((label) => { const { icon: Icon } = NAV.find((n) => n.label === label)!; return <button key={label} className={active === label ? 'on' : ''} aria-current={active === label ? 'page' : undefined} onClick={() => go(label)}><span><Icon aria-hidden="true" />{counts[label] > 0 && <i>{counts[label]}</i>}</span>{label === 'Leave requests' ? 'Leave' : label}</button> })}<button onClick={() => setMenu(true)}><span><Menu aria-hidden="true" /></span>More</button></nav>
      {find && <Modal title="Search" onClose={() => setFind(false)}><Finder big pages={pages} users={admin ? data.users : []} go={go} open={open} done={() => setFind(false)} /></Modal>}
      {toast && <div className={`toast ${toast.bad ? 'toast-bad' : ''}`} role={toast.bad ? 'alert' : 'status'}>{toast.text}</div>}
      {look && <ThemeModal onClose={() => setLook(false)} />}
      {pw && <Modal title="Change password" onClose={() => setPw(false)}><Form submit="Change password" onSubmit={async (v) => { await api('password', 'POST', v); setPw(false); setToast({ text: 'Password changed. Other devices were signed out.' }) }}>
        <PasswordField label="Current password" name="current" autoComplete="current-password" required /><PasswordField label="New password" name="password" minLength={8} autoComplete="new-password" hint="At least 8 characters." required /></Form></Modal>}
    </main>
  )
}

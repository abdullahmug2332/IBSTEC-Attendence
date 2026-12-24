'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, ClipboardPen, CloudOff, FileBarChart2, Fingerprint, History, KeyRound, LayoutDashboard, LogOut, Megaphone, Menu, Moon, Plane, Search, Settings2, Timer, UserRound, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ApiError, Form, Modal, PasswordField, api, type Data } from './kit'
import { Alerts, Announcements, AuditLog, Corrections } from './more-views'
import { BrandMark, Center, Login, Setup, type SetupInfo } from './screens'
import { Attendance, Calendar, Employees, Leaves, Overview, Reports } from './views'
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
const VISIBLE_MS = 15000, HIDDEN_MS = 60000 // how often new data is fetched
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
  const [query, setQuery] = useState(''), [pw, setPw] = useState(false), [look, setLook] = useState(false), [online, setOnline] = useState(true)
  const pending = data.leaves.filter((l) => l.status === 'pending').length
  const fixes = data.corrections.filter((c) => c.status === 'pending').length, counts: Record<string, number> = { 'Leave requests': pending, Corrections: fixes }
  const month = data.month, turn = useRef(0), seen = useRef(new Set(data.notifications.map((n) => n.id)))
  const load = useCallback(async (m: string) => {
    const mine = ++turn.current, d = await api<Data>(`data?month=${m}`)
    if (mine !== turn.current) return // a newer request is already on its way
    const fresh = d.notifications.filter((n) => !seen.current.has(n.id) && n.createdAt > d.seenAt)
    d.notifications.forEach((n) => seen.current.add(n.id))
    if (fresh.length) {
      const text = fresh.length > 1 ? `${fresh.length} new notifications. ${fresh[0].title}` : fresh[0].title
      setToast({ text })
      if (document.hidden && 'Notification' in window && Notification.permission === 'granted') navigator.serviceWorker?.ready.then((r) => r.showNotification(d.settings.companyName, { body: text, icon: '/apple-icon.png', tag: 'attendance' })).catch(() => {})
    }
    setData(d)
  }, [setData])
  const fail = useCallback((e: unknown) => { if (e instanceof ApiError && e.status === 401) restart('Please sign in again.'); else setToast({ text: (e as Error).message, bad: true }) }, [restart])
  const act = async (fn: () => Promise<any>, done?: string) => { try { const r = await fn(); await load(month); const text = r?.message ?? done; if (text) setToast({ text }) } catch (e) { fail(e) } }
  const setMonth = async (m: string) => { try { await load(m) } catch (e) { fail(e) } }
  const [person, setPerson] = useState('')
  // each page is a step in the browser history, so the back button works
  const visit = (page: string, id = '') => { setActive(page); setPerson(id); setMenu(false); history.pushState({ page }, '', id ? `/employees/${id}` : '/'); scrollTo(0, 0) }
  const go = (s: string) => visit(s), open = (id: string) => (admin ? visit('Employees', id) : visit('My record'))
  useEffect(() => {
    const read = (page?: string) => { const id = location.pathname.match(/^\/employees\/([^/]+)$/)?.[1]; if (id && admin) { setActive('Employees'); setPerson(id) } else { const known = NAV.some((n) => n.label === page && (admin || !n.admin)); setActive(id ? 'My record' : known ? page! : 'Overview'); setPerson('') } }
    const back = (e: PopStateEvent) => read(e.state?.page)
    read(history.state?.page); addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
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
    const wait = () => { clearTimeout(t); if (alive) t = setTimeout(tick, document.hidden ? HIDDEN_MS : VISIBLE_MS) }
    const shown = () => (document.hidden ? wait() : tick())
    let alive = true
    wait(); document.addEventListener('visibilitychange', shown)
    return () => { alive = false; clearTimeout(t); document.removeEventListener('visibilitychange', shown) }
  }, [load, month, fail])
  const { accent, defaultTheme } = data.settings
  useEffect(() => applyCompany(accent, defaultTheme), [accent, defaultTheme])

  const p = { data, admin, act, setMonth, go, open }
  return (
    <main className="app-frame">
      {menu && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMenu(false)} />}
      <aside className={`sidebar ${menu ? 'sidebar-open' : ''}`}>
        <div className="brand"><BrandMark logo={data.settings.logo} /><span className="brand-name">{data.settings.companyName}<span>.</span></span></div>
        <nav className="side-nav" aria-label="Main navigation">{['WORKSPACE', 'MANAGE'].map((g) => <div className="nav-group" key={g}><div className="nav-label">{g}</div>
          {NAV.filter((n) => n.group === g && (admin || !n.admin)).map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${active === label ? 'nav-active' : ''}`} aria-current={active === label ? 'page' : undefined} onClick={() => go(label)}><Icon aria-hidden="true" /><span>{label}</span>{counts[label] > 0 && <span className="nav-count">{counts[label]}</span>}</button>)}</div>)}</nav>
        <div className="sidebar-bottom"><div className="profile-row"><div className="profile-avatar">{data.me.name[0]?.toUpperCase()}</div><span className="profile-copy"><strong>{data.me.name}</strong><small>{admin ? 'Administrator' : data.me.designation || 'Employee'}</small></span>
          <Button variant="ghost" size="icon" aria-label="Change password" title="Change password" onClick={() => setPw(true)}><KeyRound /></Button>
          <Button variant="ghost" size="icon" aria-label="Sign out" title="Sign out" onClick={() => api('logout', 'POST').then(() => restart(), fail)}><LogOut /></Button></div></div>
      </aside>
      <section className="main-column">
        <header className="topbar"><div className="topbar-left"><Button variant="ghost" size="icon" className="mobile-menu" aria-label="Open navigation" onClick={() => setMenu(true)}><Menu /></Button><div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>{person ? data.users.find((u) => u.id === person)?.name ?? 'Employee' : active}</strong></div></div>
          <div className="topbar-actions">
            {admin && <form className="top-search" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(String(new FormData(e.currentTarget).get('q') ?? '')); go('Employees') }}><Search aria-hidden="true" /><input name="q" aria-label="Find employee" placeholder="Find employee" /></form>}
            <span className={`connection-pill ${online ? 'is-online' : 'is-offline'}`} role="status">{online ? <><span className="connection-dot" />Online</> : <><CloudOff aria-hidden="true" /> Offline</>}</span>
            <Button variant="ghost" size="icon" aria-label="Light or dark theme" title="Light or dark theme" onClick={() => setLook(true)}><Moon /></Button>
            <Alerts {...p} /></div></header>
        <div className="page-content">
          {active === 'Overview' && <Overview {...p} />}{active === 'My record' && <EmployeePage key={data.me.id} {...p} id={data.me.id} />}
          {active === 'Employees' && admin && person && <EmployeePage key={person} {...p} id={person} back={() => go('Employees')} />}{active === 'Employees' && admin && !person && <Employees {...p} query={query} />}{active === 'Attendance' && <Attendance {...p} />}
          {active === 'Leave requests' && <Leaves {...p} />}{active === 'Calendar' && <Calendar {...p} />}{active === 'Corrections' && <Corrections {...p} />}{active === 'Announcements' && <Announcements {...p} />}{active === 'Teams' && admin && <Teams {...p} />}{active === 'Activity log' && admin && <AuditLog {...p} />}
          {active === 'Reports' && admin && <Reports {...p} />}{active === 'Settings' && admin && <SettingsView {...p} />}
        </div>
      </section>
      {toast && <div className={`toast ${toast.bad ? 'toast-bad' : ''}`} role={toast.bad ? 'alert' : 'status'}>{toast.text}</div>}
      {look && <ThemeModal onClose={() => setLook(false)} />}
      {pw && <Modal title="Change password" onClose={() => setPw(false)}><Form submit="Change password" onSubmit={async (v) => { await api('password', 'POST', v); setPw(false); setToast({ text: 'Password changed. Other devices were signed out.' }) }}>
        <PasswordField label="Current password" name="current" autoComplete="current-password" required /><PasswordField label="New password" name="password" minLength={8} autoComplete="new-password" hint="At least 8 characters." required /></Form></Modal>}
    </main>
  )
}

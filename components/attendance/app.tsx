'use client'
import { useCallback, useEffect, useState } from 'react'
import { Bell, CalendarDays, CloudOff, FileBarChart2, Fingerprint, KeyRound, LayoutDashboard, LogOut, Menu, Search, Settings2, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ApiError, Field, Form, Modal, api, type Data } from './kit'
import { BrandMark, Center, Login, Setup, type SetupInfo } from './screens'
import { Attendance, Calendar, Employees, Leaves, Overview, Reports, SettingsView } from './views'

const NAV = [
  { label: 'Overview', icon: LayoutDashboard, group: 'WORKSPACE' }, { label: 'Employees', icon: Users, group: 'WORKSPACE', admin: true },
  { label: 'Attendance', icon: Fingerprint, group: 'WORKSPACE' }, { label: 'Leave requests', icon: CalendarDays, group: 'WORKSPACE' },
  { label: 'Calendar', icon: CalendarDays, group: 'MANAGE' }, { label: 'Reports', icon: FileBarChart2, group: 'MANAGE', admin: true }, { label: 'Settings', icon: Settings2, group: 'MANAGE', admin: true },
]
type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'setup'; info: SetupInfo } | { kind: 'login'; company: string } | { kind: 'ready'; data: Data }

export default function App() {
  const [state, setState] = useState<State>({ kind: 'loading' }), [message, setMessage] = useState('')
  const start = useCallback(async (note = '') => {
    setMessage(note)
    try {
      const s = await api('state')
      if (s.setup) setState({ kind: 'setup', info: s })
      else if (!s.me) setState({ kind: 'login', company: s.companyName })
      else setState({ kind: 'ready', data: await api<Data>('data') })
    } catch (e) { setState({ kind: 'error', message: (e as Error).message }) }
  }, [])
  useEffect(() => { start(); if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => undefined) }, [start])
  if (state.kind === 'loading') return <Center title="Loading" sub="Opening your workspace…" />
  if (state.kind === 'error') return <Center title="Cannot open the workspace" sub={state.message}><Button onClick={() => start()}>Try again</Button></Center>
  if (state.kind === 'setup') return <Setup info={state.info} done={start} />
  if (state.kind === 'login') return <Login company={state.company} message={message} done={start} />
  return <Shell data={state.data} setData={(data) => setState({ kind: 'ready', data })} restart={start} />
}

function Shell({ data, setData, restart }: { data: Data; setData: (d: Data) => void; restart: (m?: string) => Promise<void> }) {
  const admin = data.me.role === 'admin'
  const [active, setActive] = useState('Overview'), [menu, setMenu] = useState(false), [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null)
  const [query, setQuery] = useState(''), [pw, setPw] = useState(false), [online, setOnline] = useState(true)
  const pending = data.leaves.filter((l) => l.status === 'pending').length
  const month = data.month
  const load = useCallback(async (m: string) => setData(await api<Data>(`data?month=${m}`)), [setData])
  const fail = useCallback((e: unknown) => { if (e instanceof ApiError && e.status === 401) restart('Please sign in again.'); else setToast({ text: (e as Error).message, bad: true }) }, [restart])
  const act = async (fn: () => Promise<any>, done?: string) => { try { await fn(); await load(month); if (done) setToast({ text: done }) } catch (e) { fail(e) } }
  const setMonth = async (m: string) => { try { await load(m) } catch (e) { fail(e) } }
  const go = (s: string) => { setActive(s); setMenu(false) }

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), toast.bad ? 7000 : 3000); return () => clearTimeout(t) }, [toast])
  useEffect(() => {
    const net = () => setOnline(navigator.onLine)
    net(); addEventListener('online', net); addEventListener('offline', net)
    return () => { removeEventListener('online', net); removeEventListener('offline', net) }
  }, [])
  useEffect(() => { // refresh when the tab is opened again, so the date and records are current
    const f = () => { if (document.visibilityState === 'visible') load(month).catch(fail) }
    document.addEventListener('visibilitychange', f)
    return () => document.removeEventListener('visibilitychange', f)
  }, [load, month, fail])

  const p = { data, admin, act, setMonth, go }
  return (
    <main className="app-frame">
      {menu && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMenu(false)} />}
      <aside className={`sidebar ${menu ? 'sidebar-open' : ''}`}>
        <div className="brand"><BrandMark /><span className="brand-name">daymark<span>.</span></span></div>
        <div className="workspace-switcher"><div className="workspace-avatar">{data.settings.companyName[0]?.toUpperCase()}</div><div className="workspace-copy"><strong>{data.settings.companyName}</strong><span>Workspace</span></div></div>
        <nav className="side-nav" aria-label="Main navigation">{['WORKSPACE', 'MANAGE'].map((g) => <div className="nav-group" key={g}><div className="nav-label">{g}</div>
          {NAV.filter((n) => n.group === g && (admin || !n.admin)).map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${active === label ? 'nav-active' : ''}`} aria-current={active === label ? 'page' : undefined} onClick={() => go(label)}><Icon aria-hidden="true" /><span>{label}</span>{label === 'Leave requests' && pending > 0 && <span className="nav-count">{pending}</span>}</button>)}</div>)}</nav>
        <div className="sidebar-bottom"><div className="profile-row"><div className="profile-avatar">{data.me.name[0]?.toUpperCase()}</div><span className="profile-copy"><strong>{data.me.name}</strong><small>{admin ? 'Administrator' : data.me.designation || 'Employee'}</small></span>
          <Button variant="ghost" size="icon" aria-label="Change password" title="Change password" onClick={() => setPw(true)}><KeyRound /></Button>
          <Button variant="ghost" size="icon" aria-label="Sign out" title="Sign out" onClick={() => api('logout', 'POST').then(() => restart(), fail)}><LogOut /></Button></div></div>
      </aside>
      <section className="main-column">
        <header className="topbar"><div className="topbar-left"><Button variant="ghost" size="icon" className="mobile-menu" aria-label="Open navigation" onClick={() => setMenu(true)}><Menu /></Button><div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>{active}</strong></div></div>
          <div className="topbar-actions">
            {admin && <form className="top-search" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(String(new FormData(e.currentTarget).get('q') ?? '')); go('Employees') }}><Search aria-hidden="true" /><input name="q" aria-label="Find employee" placeholder="Find employee" /></form>}
            <span className={`connection-pill ${online ? 'is-online' : 'is-offline'}`} role="status">{online ? <><span className="connection-dot" />Online</> : <><CloudOff aria-hidden="true" /> Offline</>}</span>
            <Button variant="ghost" size="icon" className="bell" aria-label={`${pending} pending leave requests`} title={`${pending} pending leave requests`} onClick={() => go('Leave requests')}><Bell />{pending > 0 && <i />}</Button></div></header>
        <div className="page-content">
          {active === 'Overview' && <Overview {...p} />}{active === 'Employees' && admin && <Employees {...p} query={query} />}{active === 'Attendance' && <Attendance {...p} />}
          {active === 'Leave requests' && <Leaves {...p} />}{active === 'Calendar' && <Calendar {...p} />}{active === 'Reports' && admin && <Reports {...p} />}{active === 'Settings' && admin && <SettingsView {...p} />}
        </div>
      </section>
      {toast && <div className={`toast ${toast.bad ? 'toast-bad' : ''}`} role={toast.bad ? 'alert' : 'status'}>{toast.text}</div>}
      {pw && <Modal title="Change password" onClose={() => setPw(false)}><Form submit="Change password" onSubmit={async (v) => { await api('password', 'POST', v); setPw(false); setToast({ text: 'Password changed. Other devices were signed out.' }) }}>
        <Field label="Current password" name="current" type="password" autoComplete="current-password" required /><Field label="New password" name="password" type="password" minLength={8} autoComplete="new-password" hint="At least 8 characters." required /></Form></Modal>}
    </main>
  )
}

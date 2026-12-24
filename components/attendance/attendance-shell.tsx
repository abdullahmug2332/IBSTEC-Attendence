'use client'

import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import {
  ArrowRight, Bell, Building2, CalendarDays, CalendarRange, ChevronDown, CircleHelp, Clock3, CloudOff, Database, FileBarChart2, Fingerprint,
  LayoutDashboard, LogOut, Menu, ScrollText, Search, Settings2, ShieldCheck, Users, X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiFetch } from '@/lib/client'
import type { PublicBranding } from '@/lib/branding'
import InstallApp from '@/components/pwa/install-app'
import ThemeToggle from '@/components/theme/theme-toggle'
import AdminOverview, { type AdminSection } from './admin-overview'
import AdminAttendance from './admin-attendance'
import AuditLogsPanel from './audit-logs-panel'
import CalendarManager from './calendar-manager'
import DatabaseManager from './database-manager'
import DepartmentManager from './department-manager'
import EmployeeManager from './employee-manager'
import LeavePanel from './leave-panel'
import ReportsPanel from './reports-panel'
import SettingsPanel from './settings-panel'
import ShiftManager from './shift-manager'

type Account = { fullName: string; role: 'admin' | 'employee' }
type Section = AdminSection

const navigation: { label: Section; icon: typeof LayoutDashboard; group: string }[] = [
  { label: 'Overview', icon: LayoutDashboard, group: 'WORKSPACE' },
  { label: 'Employees', icon: Users, group: 'WORKSPACE' },
  { label: 'Departments', icon: Building2, group: 'WORKSPACE' },
  { label: 'Teams & shifts', icon: Clock3, group: 'WORKSPACE' },
  { label: 'Attendance', icon: Fingerprint, group: 'WORKSPACE' },
  { label: 'Leave requests', icon: CalendarDays, group: 'WORKSPACE' },
  { label: 'Calendar', icon: CalendarRange, group: 'MANAGE' },
  { label: 'Reports', icon: FileBarChart2, group: 'MANAGE' },
  { label: 'Database', icon: Database, group: 'MANAGE' },
  { label: 'Audit logs', icon: ScrollText, group: 'MANAGE' },
  { label: 'Settings', icon: Settings2, group: 'MANAGE' },
]

type OverviewGlance = { organizationName: string; counts: { pendingLeaves: number }; recentLeaves: Array<{ id: string; employeeName: string; type: string; status: string }> }

function OfflineStatus() {
  const [online, setOnline] = useState(true)

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  return (
    <span className={`connection-pill ${online ? 'is-online' : 'is-offline'}`} role="status">
      <span className="connection-dot" />
      {online ? 'Online' : <><CloudOff aria-hidden="true" /> Offline</>}
    </span>
  )
}

function BrandMark() {
  return <div className="brand-mark" aria-hidden="true"><span /><span /><span /><span /></div>
}

function Sidebar({ active, onSelect, open, onClose, user, onLogout, organizationName, pendingLeaves, branding }: {
  active: Section; onSelect: (section: Section) => void; open: boolean; onClose: () => void
  user?: Account; onLogout: () => void; organizationName: string; pendingLeaves: number; branding: PublicBranding
}) {
  return (
    <>
      {open && <button className="mobile-scrim" aria-label="Close navigation" onClick={onClose} />}
      <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
        <a className="brand" href="#overview" onClick={(event) => { event.preventDefault(); onSelect('Overview') }}>
          {branding.organizationLogo ? <img className="brand-logo" src={branding.organizationLogo} alt={`${organizationName} logo`} /> : <BrandMark />}
          <span className="brand-name brand-name-org">{organizationName}<span>.</span></span>
        </a>
        <div className="workspace-switcher">
          <div className="workspace-avatar">{organizationName.slice(0, 1).toUpperCase() || 'W'}</div>
          <div className="workspace-copy"><strong>{organizationName}</strong><span>{branding.organizationTagline || 'Attendance workspace'}</span></div>
          <ChevronDown aria-hidden="true" />
        </div>
        <nav className="side-nav" aria-label="Main navigation">
          {['WORKSPACE', 'MANAGE'].map((group) => (
            <div className="nav-group" key={group}>
              <div className="nav-label">{group}</div>
              {navigation.filter((item) => item.group === group).map(({ label, icon: Icon }) => (
                <button key={label} className={`nav-item ${active === label ? 'nav-active' : ''}`} onClick={() => { onSelect(label); onClose() }} aria-current={active === label ? 'page' : undefined}>
                  <Icon aria-hidden="true" />
                  <span>{label}</span>
                  {label === 'Leave requests' && pendingLeaves > 0 && <span className="nav-count">{pendingLeaves}</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon"><CircleHelp aria-hidden="true" /></div>
            <strong>Need a hand?</strong>
            <span>Adjust timings, rules, and data sources from settings.</span>
            <button onClick={() => { onSelect('Settings'); onClose() }}>Open settings <ArrowRight aria-hidden="true" /></button>
          </div>
          <button className="profile-row" aria-label={`Sign out ${user?.fullName ?? 'of workspace'}`} onClick={onLogout}>
            <div className="profile-avatar">{user?.fullName?.slice(0, 1).toUpperCase() ?? 'A'}</div>
            <span className="profile-copy"><strong>{user?.fullName ?? 'Administrator'}</strong><small>{user?.role === 'admin' ? 'Administrator' : 'Employee'}</small></span>
            <LogOut aria-hidden="true" />
          </button>
        </div>
      </aside>
    </>
  )
}

export default function AttendanceShell({ user, branding }: { user?: Account; branding: PublicBranding }) {
  const [active, setActive] = useState<Section>('Overview')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const { data: glance, mutate: refreshGlance } = useSWR<OverviewGlance>('/api/admin/overview', (url: string) => apiFetch<OverviewGlance>(url), { revalidateOnFocus: true })
  const organizationName = glance?.organizationName || 'Organization'
  const pendingLeaves = glance?.counts?.pendingLeaves ?? 0

  const matches = useMemo(() => {
    const value = query.trim().toLowerCase()
    if (!value) return navigation
    return navigation.filter((item) => item.label.toLowerCase().includes(value))
  }, [query])

  function select(section: Section) {
    setActive(section)
    setSearchOpen(false)
    setNotificationsOpen(false)
    setQuery('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function logout() {
    await fetch('/api/auth/session', { method: 'DELETE' })
    window.location.assign('/login')
  }

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setSearchOpen(false); setNotificationsOpen(false) }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  function renderSection() {
    switch (active) {
      case 'Overview': return <AdminOverview onNavigate={(section) => { select(section); void refreshGlance() }} />
      case 'Employees': return <EmployeeManager />
      case 'Departments': return <DepartmentManager />
      case 'Teams & shifts': return <ShiftManager />
      case 'Attendance': return <AdminAttendance />
      case 'Leave requests': return <LeavePanel role="admin" />
      case 'Calendar': return <CalendarManager />
      case 'Reports': return <ReportsPanel />
      case 'Database': return <DatabaseManager />
      case 'Audit logs': return <AuditLogsPanel />
      case 'Settings': return <SettingsPanel />
      default: return null
    }
  }

  return (
    <main className="app-frame">
      <Sidebar active={active} onSelect={select} open={mobileOpen} onClose={() => setMobileOpen(false)} user={user} onLogout={() => void logout()} organizationName={organizationName} pendingLeaves={pendingLeaves} branding={branding} />
      <section className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <Button variant="ghost" size="icon" className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu /></Button>
            <div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>{active}</strong></div>
          </div>
          <div className="topbar-actions">
            <InstallApp />
            <ThemeToggle />
            <OfflineStatus />
            <span className="topbar-divider" />
            <Button variant="ghost" size="icon" aria-label="Search sections" aria-expanded={searchOpen} onClick={() => { setSearchOpen(!searchOpen); setNotificationsOpen(false) }}><Search /></Button>
            <Button variant="ghost" size="icon" aria-label={`Notifications${pendingLeaves ? `, ${pendingLeaves} pending leave request${pendingLeaves === 1 ? '' : 's'}` : ''}`} aria-expanded={notificationsOpen} onClick={() => { setNotificationsOpen(!notificationsOpen); setSearchOpen(false) }}><Bell /></Button>
            <div className="topbar-avatar" aria-label={user?.fullName ?? 'Account not signed in'}>{user?.fullName?.slice(0, 1).toUpperCase() ?? 'A'}</div>
          </div>
        </header>

        {searchOpen && (
          <div className="search-panel" role="dialog" aria-label="Search workspace sections">
            <Search aria-hidden="true" />
            <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && matches[0]) select(matches[0].label) }} aria-label="Search sections" placeholder="Jump to a section…" />
            <kbd>ESC</kbd>
            <button aria-label="Close search" onClick={() => setSearchOpen(false)}><X /></button>
            <div className="search-results">
              {matches.length === 0 ? <span className="search-empty">No sections match &ldquo;{query}&rdquo;.</span> : matches.map(({ label, icon: Icon, group }) => (
                <button key={label} type="button" className="search-result" onClick={() => select(label)}><Icon aria-hidden="true" /><span>{label}</span><small>{group}</small></button>
              ))}
            </div>
          </div>
        )}

        {notificationsOpen && (
          <div className="notifications-panel" role="dialog" aria-label="Notifications">
            <div className="notifications-head"><strong>Notifications</strong><button aria-label="Close notifications" onClick={() => setNotificationsOpen(false)}><X aria-hidden="true" /></button></div>
            {pendingLeaves === 0 && (glance?.recentLeaves?.length ?? 0) === 0 ? <p className="notifications-empty"><ShieldCheck aria-hidden="true" /> You&apos;re all caught up.</p> : (
              <ul>
                {pendingLeaves > 0 && <li><Bell aria-hidden="true" /><span>{pendingLeaves} leave request{pendingLeaves === 1 ? '' : 's'} waiting for review.</span></li>}
                {(glance?.recentLeaves ?? []).slice(0, 3).map((leave) => <li key={leave.id}><CalendarDays aria-hidden="true" /><span>{leave.employeeName} · {leave.type} ({leave.status}).</span></li>)}
              </ul>
            )}
            <button className="notifications-link" onClick={() => select('Leave requests')}>Open leave requests <ArrowRight aria-hidden="true" /></button>
          </div>
        )}

        <div className="page-content">
          {renderSection()}
          <footer className="page-footer"><span>DAYMARK ATTENDANCE</span><span>Secure by design <ShieldCheck aria-hidden="true" /></span></footer>
        </div>
      </section>
    </main>
  )
}

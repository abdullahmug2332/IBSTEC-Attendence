'use client'

import { useEffect, useState } from 'react'
import EmployeeManager from '@/components/attendance/employee-manager'
import LeavePanel from '@/components/attendance/leave-panel'
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  CloudOff,
  Command,
  Database,
  FileBarChart2,
  Fingerprint,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  Network,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'

type SetupStatus = { sheetsReady: boolean; sessionReady: boolean }
type Account = { fullName: string; role: 'admin' | 'employee' }
type Section = 'Overview' | 'Employees' | 'Attendance' | 'Leave requests' | 'Calendar' | 'Reports' | 'Settings'

const navigation: { label: Section; icon: typeof LayoutDashboard; group: string }[] = [
  { label: 'Overview', icon: LayoutDashboard, group: 'WORKSPACE' },
  { label: 'Employees', icon: Users, group: 'WORKSPACE' },
  { label: 'Attendance', icon: Fingerprint, group: 'WORKSPACE' },
  { label: 'Leave requests', icon: CalendarDays, group: 'WORKSPACE' },
  { label: 'Calendar', icon: CalendarDays, group: 'MANAGE' },
  { label: 'Reports', icon: FileBarChart2, group: 'MANAGE' },
  { label: 'Settings', icon: Settings2, group: 'MANAGE' },
]

function OfflineStatus() {
  const [online, setOnline] = useState(true)

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined)
    }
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

function Sidebar({ active, onSelect, open, onClose, user, onLogout }: { active: Section; onSelect: (section: Section) => void; open: boolean; onClose: () => void; user?: Account; onLogout: () => void }) {
  return (
    <>
      {open && <button className="mobile-scrim" aria-label="Close navigation" onClick={onClose} />}
      <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
        <a className="brand" href="#overview" onClick={() => onSelect('Overview')}>
          <BrandMark />
          <span className="brand-name">daymark<span>.</span></span>
        </a>
        <div className="workspace-switcher">
          <div className="workspace-avatar">N</div>
          <div className="workspace-copy"><strong>Attendance workspace</strong><span>Workspace</span></div>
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
                  {label === 'Leave requests' && <span className="nav-count">0</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon"><CircleHelp aria-hidden="true" /></div>
            <strong>Need a hand?</strong>
            <span>Explore the setup guide to connect your workspace.</span>
            <button onClick={() => onSelect('Settings')}>Open setup guide <ArrowRight aria-hidden="true" /></button>
          </div>
          <button className="profile-row" aria-label={`Sign out ${user?.fullName ?? 'of workspace'}`} onClick={onLogout}>
            <div className="profile-avatar">{user?.fullName?.slice(0, 1).toUpperCase() ?? 'A'}</div>
            <span className="profile-copy"><strong>{user?.fullName ?? 'Setup required'}</strong><small>{user?.role === 'admin' ? 'Administrator' : user?.role === 'employee' ? 'Employee' : 'Not signed in'}</small></span>
            <LogOut aria-hidden="true" />
          </button>
        </div>
      </aside>
    </>
  )
}

function SetupBanner({ setup }: { setup: SetupStatus }) {
  const remaining = Number(!setup.sheetsReady) + Number(!setup.sessionReady)
  if (!remaining) return null
  return (
    <section className="setup-banner" aria-labelledby="setup-title">
      <div className="setup-symbol"><Database aria-hidden="true" /></div>
      <div className="setup-copy">
        <div className="setup-eyebrow"><span className="setup-indicator" /> SETUP REQUIRED</div>
        <h2 id="setup-title">Connect your workspace to get started</h2>
        <p>Live attendance, sign-in, and employee data stay unavailable until the server is configured. No sample records are shown.</p>
        <div className="setup-checks">
          <span className={setup.sheetsReady ? 'check-ready' : ''}>{setup.sheetsReady ? <Check /> : <span className="check-empty" />} Google Sheets connection</span>
          <span className={setup.sessionReady ? 'check-ready' : ''}>{setup.sessionReady ? <Check /> : <span className="check-empty" />} Secure session secret</span>
        </div>
      </div>
      <Button variant="outline" className="setup-action" onClick={() => window.dispatchEvent(new CustomEvent('daymark:open-settings'))}>Configure setup <ArrowRight data-icon="inline-end" /></Button>
    </section>
  )
}

function EmptyPanel({ section }: { section: Section }) {
  const copy: Record<Section, { title: string; description: string; icon: typeof Users }> = {
    Overview: { title: 'Your workspace is ready for setup', description: 'Connect the fixed control spreadsheet and configure secure access to begin using attendance management.', icon: Database },
    Employees: { title: 'Employee records will appear here', description: 'Connect Google Sheets to load employee records. This view will not display placeholder or fabricated people.', icon: Users },
    Attendance: { title: 'Attendance records will appear here', description: 'Live records become available after the operational spreadsheet is connected and validated.', icon: Fingerprint },
    'Leave requests': { title: 'Leave requests will appear here', description: 'Requests are loaded from your connected operational spreadsheet.', icon: CalendarDays },
    Calendar: { title: 'Your organization calendar', description: 'Working days and holidays will be available once workspace settings are connected.', icon: CalendarDays },
    Reports: { title: 'Reports need connected data', description: 'Reports and exports will be calculated from stored attendance records, never estimated.', icon: FileBarChart2 },
    Settings: { title: 'Workspace setup', description: 'Configure the server environment before enabling authentication and employee data.', icon: Settings2 },
  }
  const item = copy[section]
  const Icon = item.icon
  return (
    <div className="empty-panel">
      <div className="empty-emblem"><Icon aria-hidden="true" /></div>
      <h3>{item.title}</h3>
      <p>{item.description}</p>
      <span className="empty-note"><ShieldCheck aria-hidden="true" /> No live data is being accessed</span>
    </div>
  )
}

function SettingsPanel({ setup }: { setup: SetupStatus }) {
  return (
    <div className="settings-panel">
      <div className="settings-heading"><div><p className="eyebrow">WORKSPACE CONFIGURATION</p><h2>Settings</h2><p>Server credentials are never requested or stored in this browser.</p></div></div>
      <div className="settings-card">
        <div className="settings-card-icon"><Database aria-hidden="true" /></div>
        <div className="settings-card-content"><strong>Google Sheets data source</strong><p>Requires a fixed control spreadsheet ID and a server-side Google service account with access to the control spreadsheet.</p><span className={`settings-status ${setup.sheetsReady ? 'status-ready' : ''}`}><i />{setup.sheetsReady ? 'Environment configured' : 'Not configured'}</span></div>
        <ArrowRight className="settings-arrow" aria-hidden="true" />
      </div>
      <div className="settings-card">
        <div className="settings-card-icon"><ShieldCheck aria-hidden="true" /></div>
        <div className="settings-card-content"><strong>Authentication and sessions</strong><p>A strong BETTER_AUTH_SECRET is required before login or protected routes can be enabled.</p><span className={`settings-status ${setup.sessionReady ? 'status-ready' : ''}`}><i />{setup.sessionReady ? 'Environment configured' : 'Not configured'}</span></div>
        <ArrowRight className="settings-arrow" aria-hidden="true" />
      </div>
      <div className="settings-note"><Network aria-hidden="true" /><span>For this deployment, set environment variables through the project’s Vars settings. Share the spreadsheet with the service account email. Never paste private keys into this page.</span></div>
    </div>
  )
}

export default function AttendanceShell({ setup, user }: { setup: SetupStatus; user?: Account }) {
  const [active, setActive] = useState<Section>('Overview')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const ready = setup.sheetsReady && setup.sessionReady
  const date = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())

  useEffect(() => {
    const openSettings = () => setActive('Settings')
    window.addEventListener('daymark:open-settings', openSettings)
    return () => window.removeEventListener('daymark:open-settings', openSettings)
  }, [])

  return (
    <main className="app-frame">
      <Sidebar active={active} onSelect={setActive} open={mobileOpen} onClose={() => setMobileOpen(false)} user={user} onLogout={async () => { await fetch('/api/auth/session', { method: 'DELETE' }); window.location.assign('/login') }} />
      <section className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <Button variant="ghost" size="icon" className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><Menu /></Button>
            <div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><strong>{active}</strong></div>
          </div>
          <div className="topbar-actions">
            <OfflineStatus />
            <span className="topbar-divider" />
            <Button variant="ghost" size="icon" aria-label="Search" onClick={() => setSearchOpen(!searchOpen)}><Search /></Button>
            <Button variant="ghost" size="icon" aria-label="Notifications"><Bell /></Button>
            <div className="topbar-avatar" aria-label={user?.fullName ?? 'Account not signed in'}>{user?.fullName?.slice(0, 1).toUpperCase() ?? 'A'}</div>
          </div>
        </header>
        {searchOpen && <div className="search-panel"><Search aria-hidden="true" /><input autoFocus aria-label="Search workspace" placeholder="Search employees, attendance, settings..." /><kbd>ESC</kbd><button aria-label="Close search" onClick={() => setSearchOpen(false)}><X /></button></div>}
        <div className="page-content">
          <SetupBanner setup={setup} />
          {active === 'Overview' ? (
            <>
              <div className="page-heading">
                <div><p className="eyebrow">{date.toUpperCase()}</p><h1>Good morning<span className="heading-period">.</span></h1><p className="page-subtitle">Here&apos;s your attendance overview for today.</p></div>
                <div className="heading-actions"><span className="timezone-chip"><Clock3 aria-hidden="true" /> Asia/Karachi</span><Button variant="outline" disabled={!ready}><Plus data-icon="inline-start" /> Add employee</Button></div>
              </div>
              <div className="metric-grid" aria-label="Attendance summary">
                <MetricCard title="Team members" value="—" foot="Connect data to view employees" icon={Users} tone="plain" trend="" />
                <MetricCard title="Present today" value="—" foot="No live records available" icon={Fingerprint} tone="blue" trend="" />
                <MetricCard title="On leave" value="—" foot="No live records available" icon={CalendarDays} tone="sage" trend="" />
                <MetricCard title="Late arrivals" value="—" foot="No live records available" icon={Clock3} tone="plain" trend="" />
              </div>
              <div className="dashboard-grid">
                <section className="surface attendance-surface">
                  <div className="surface-header"><div><h2>Attendance activity</h2><p>Today&apos;s check-ins across your organization</p></div><Button variant="ghost" size="sm" disabled={!ready}>View all <ArrowRight data-icon="inline-end" /></Button></div>
                  <div className="activity-empty"><div className="activity-icon"><Activity aria-hidden="true" /></div><strong>{ready ? 'No attendance activity yet' : 'Waiting for your data source'}</strong><span>{ready ? 'Records will show here when they are available.' : 'Connect Google Sheets to load your organization’s activity.'}</span><div className="activity-line" /></div>
                </section>
                <section className="surface schedule-surface">
                  <div className="surface-header"><div><h2>Today&apos;s schedule</h2><p>Office hours and attendance window</p></div><Button variant="ghost" size="icon" aria-label="Schedule options" disabled={!ready}><MoreHorizontal /></Button></div>
                  <div className="schedule-empty"><div className="schedule-clock"><Clock3 aria-hidden="true" /></div><strong>Schedule not configured</strong><span>Office timing comes from your workspace settings.</span><Button variant="outline" size="sm" onClick={() => setActive('Settings')}>Configure schedule <ArrowRight data-icon="inline-end" /></Button></div>
                </section>
              </div>
              <div className="bottom-grid">
                <section className="surface recent-surface"><div className="surface-header"><div><h2>Recent activity</h2><p>A live feed of changes in your workspace</p></div><Button variant="ghost" size="icon" aria-label="More recent activity"><MoreHorizontal /></Button></div><div className="recent-empty"><div className="recent-empty-mark"><Activity aria-hidden="true" /></div><span>Activity will appear here once connected</span></div></section>
                <section className="surface quick-surface"><div className="surface-header"><div><h2>Quick actions</h2><p>Common workspace tasks</p></div><Command className="command-icon" aria-hidden="true" /></div><div className="quick-actions"><QuickAction icon={Users} title="Manage employees" detail="View and organize your team" onClick={() => setActive('Employees')} disabled={!ready} /><QuickAction icon={CalendarDays} title="Review leave requests" detail="See pending time off" onClick={() => setActive('Leave requests')} disabled={!ready} /><QuickAction icon={FileBarChart2} title="Create a report" detail="Explore attendance insights" onClick={() => setActive('Reports')} disabled={!ready} /></div></section>
              </div>
              <footer className="page-footer"><span>DAYMARK ATTENDANCE</span><span>Secure by design <ShieldCheck aria-hidden="true" /></span></footer>
            </>
          ) : active === 'Settings' ? <SettingsPanel setup={setup} /> : active === 'Employees' ? <EmployeeManager /> : active === 'Leave requests' ? <LeavePanel role="admin" /> : <SectionView section={active} setup={setup} onSettings={() => setActive('Settings')} />}
        </div>
      </section>
    </main>
  )
}

function MetricCard({ title, value, foot, icon: Icon, tone, trend }: { title: string; value: string; foot: string; icon: typeof Users; tone: string; trend: string }) {
  return <article className="metric-card"><div className="metric-top"><span>{title}</span><span className={`metric-icon metric-${tone}`}><Icon aria-hidden="true" /></span></div><div className="metric-value">{value}</div><div className="metric-foot">{trend && <span className="metric-trend"><ArrowUpRight aria-hidden="true" />{trend}</span>}{foot}</div></article>
}

function QuickAction({ icon: Icon, title, detail, onClick, disabled }: { icon: typeof Users; title: string; detail: string; onClick: () => void; disabled: boolean }) {
  return <button className="quick-action" onClick={onClick} disabled={disabled}><span className="quick-icon"><Icon aria-hidden="true" /></span><span className="quick-copy"><strong>{title}</strong><small>{detail}</small></span><ArrowRight className="quick-arrow" aria-hidden="true" /></button>
}

function SectionView({ section, setup, onSettings }: { section: Section; setup: SetupStatus; onSettings: () => void }) {
  return <div className="section-view"><div className="page-heading"><div><p className="eyebrow">DAYMARK / {section.toUpperCase()}</p><h1>{section}<span className="heading-period">.</span></h1><p className="page-subtitle">Manage your organization’s {section.toLowerCase()} in one place.</p></div><Button variant="outline" disabled={!setup.sheetsReady}><Plus data-icon="inline-start" /> Add {section === 'Employees' ? 'employee' : section === 'Calendar' ? 'holiday' : 'record'}</Button></div><EmptyPanel section={section} />{!setup.sheetsReady && <div className="section-setup-link"><span>Connect the data source to unlock this section.</span><Button variant="link" onClick={onSettings}>View setup <ArrowRight data-icon="inline-end" /></Button></div>}</div>
}

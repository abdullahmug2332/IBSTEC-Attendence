'use client'

import { FormEvent, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, CheckCircle2, LoaderCircle, ShieldCheck, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

type AccessStatus = 'ready' | 'not_shared' | 'read_only' | 'not_found' | 'invalid_url' | 'error'
type SpreadsheetAccess = { status: AccessStatus; title?: string; tabCount?: number }
type AccessReport = { serviceAccount: string; control: SpreadsheetAccess; operational: SpreadsheetAccess | null; ready: boolean }

function describeAccess(access: SpreadsheetAccess) {
  switch (access.status) {
    case 'ready': return `Ready — ${access.title}${access.tabCount ? ` (${access.tabCount} tabs)` : ''}`
    case 'not_shared': return 'Not shared with the service account'
    case 'read_only': return 'View only — Editor access is required'
    case 'not_found': return 'Spreadsheet not found — check the URL'
    case 'invalid_url': return 'Enter a valid Google Sheets URL to test it'
    default: return 'Could not be checked — try again'
  }
}

function AccessRow({ label, access }: { label: string; access: SpreadsheetAccess }) {
  const ready = access.status === 'ready'
  return (
    <li data-status={access.status}>
      {ready ? <CheckCircle2 aria-hidden="true" /> : <XCircle aria-hidden="true" />}
      <span><strong>{label}</strong> — {describeAccess(access)}</span>
    </li>
  )
}

export default function BootstrapForm({ enabled }: { enabled: boolean }) {
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [access, setAccess] = useState<AccessReport | null>(null)
  const [accessError, setAccessError] = useState('')
  const [copied, setCopied] = useState(false)

  async function testAccess() {
    const form = formRef.current
    if (!form || !enabled || checking) return
    const data = new FormData(form)
    const setupToken = String(data.get('setupToken') ?? '').trim()
    const spreadsheetUrl = String(data.get('spreadsheetUrl') ?? '').trim()
    setAccess(null)
    setAccessError('')
    setCopied(false)
    if (!setupToken) {
      setAccessError('Enter the one-time setup token first, then run the test.')
      return
    }
    setChecking(true)
    try {
      const response = await fetch('/api/setup/access', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${setupToken}` },
        body: JSON.stringify({ spreadsheetUrl }),
      })
      const result = await response.json() as (AccessReport & { error?: string })
      if (!response.ok) throw new Error(result.error ?? 'The access test could not be completed.')
      setAccess(result)
    } catch (cause) {
      setAccessError(cause instanceof Error ? cause.message : 'The access test could not be completed.')
    } finally {
      setChecking(false)
    }
  }

  async function copyAccount() {
    if (!access?.serviceAccount) return
    try {
      await navigator.clipboard.writeText(access.serviceAccount)
      setCopied(true)
    } catch { /* Clipboard access can be blocked by the browser. */ }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!enabled || pending) return
    setPending(true)
    setError('')
    const form = new FormData(event.currentTarget)
    const setupToken = String(form.get('setupToken') ?? '')
    const payload = {
      fullName: form.get('fullName'),
      email: form.get('email'),
      password: form.get('password'),
      spreadsheetUrl: form.get('spreadsheetUrl'),
    }
    try {
      const response = await fetch('/api/setup/bootstrap', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${setupToken}` },
        body: JSON.stringify(payload),
      })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error ?? 'Initial setup failed.')
      router.replace('/login')
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Initial setup failed.')
      setPending(false)
    }
  }

  return (
    <main className="login-page bootstrap-page">
      <div className="login-brand"><span className="login-mark"><i /><i /><i /><i /></span><span>daymark<span>.</span></span></div>
      <section className="login-card bootstrap-card" aria-labelledby="setup-title">
        <div className="login-lock"><ShieldCheck aria-hidden="true" /></div>
        <p className="login-kicker">ONE-TIME ORGANIZATION SETUP</p>
        <h1 id="setup-title">Connect your workspace</h1>
        <p className="login-intro">Set the private spreadsheet and create the first administrator account.</p>
        <div className="login-setup-notice"><CheckCircle2 aria-hidden="true" /><span>The service account needs Editor access to both the fixed control spreadsheet and your operational spreadsheet.</span></div>
        <form ref={formRef} onSubmit={submit}>
          <label htmlFor="setup-name">Administrator name</label>
          <input id="setup-name" name="fullName" autoComplete="name" maxLength={100} required disabled={!enabled || pending} />
          <label htmlFor="setup-email" className="bootstrap-label-spaced">Work email</label>
          <input id="setup-email" name="email" type="email" autoComplete="email" maxLength={254} required disabled={!enabled || pending} />
          <label htmlFor="setup-password" className="bootstrap-label-spaced">Password <span className="label-hint">12+ characters</span></label>
          <input id="setup-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required disabled={!enabled || pending} />
          <label htmlFor="setup-sheet" className="bootstrap-label-spaced">Operational Google Sheets URL</label>
          <input id="setup-sheet" name="spreadsheetUrl" type="url" placeholder="https://docs.google.com/spreadsheets/d/…" required disabled={!enabled || pending} />
          <div className="bootstrap-access-actions">
            <Button type="button" variant="outline" size="sm" className="bootstrap-test" onClick={testAccess} disabled={!enabled || pending || checking}>
              {checking ? <><LoaderCircle className="spin" /> Testing access…</> : <><ShieldCheck /> Test spreadsheet access</>}
            </Button>
          </div>
          {accessError && <p className="login-error" role="alert">{accessError}</p>}
          {access && (
            <div className="bootstrap-access" role="status" aria-live="polite">
              <p className="bootstrap-access-account">
                <span>Share both spreadsheets with <code>{access.serviceAccount}</code></span>
                <button type="button" className="bootstrap-copy" onClick={copyAccount}>{copied ? 'Copied' : 'Copy'}</button>
              </p>
              <ul>
                <AccessRow label="Control spreadsheet" access={access.control} />
                {access.operational && <AccessRow label="Operational spreadsheet" access={access.operational} />}
              </ul>
              <p className="bootstrap-access-summary">
                {access.ready && access.operational
                  ? 'Both spreadsheets are ready for setup.'
                  : access.ready
                    ? 'Control spreadsheet is ready. Add the operational spreadsheet URL and test again.'
                    : 'Resolve the items above, then test again before connecting.'}
              </p>
            </div>
          )}
          <label htmlFor="setup-token" className="bootstrap-label-spaced">One-time setup token</label>
          <input id="setup-token" name="setupToken" type="password" autoComplete="off" required disabled={!enabled || pending} />
          {error && <p className="login-error" role="alert">{error}</p>}
          <Button type="submit" className="login-submit" disabled={!enabled || pending}>{pending ? <><LoaderCircle className="spin" /> Connecting…</> : <>Connect and create admin <ArrowRight data-icon="inline-end" /></>}</Button>
        </form>
        {!enabled && <p className="bootstrap-config-note" role="status">Add the Google service-account credentials, session secret, control spreadsheet ID, and one-time setup token to the project environment before continuing.</p>}
        <div className="login-security"><ShieldCheck aria-hidden="true" /><span>Credentials are sent only to this server.</span></div>
      </section>
      <p className="login-footer">Attendance, made clear.</p>
    </main>
  )
}

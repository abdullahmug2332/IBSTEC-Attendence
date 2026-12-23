'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, CheckCircle2, LoaderCircle, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'

export default function BootstrapForm({ enabled }: { enabled: boolean }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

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
        <form onSubmit={submit}>
          <label htmlFor="setup-name">Administrator name</label>
          <input id="setup-name" name="fullName" autoComplete="name" maxLength={100} required disabled={!enabled || pending} />
          <label htmlFor="setup-email" className="bootstrap-label-spaced">Work email</label>
          <input id="setup-email" name="email" type="email" autoComplete="email" maxLength={254} required disabled={!enabled || pending} />
          <label htmlFor="setup-password" className="bootstrap-label-spaced">Password <span className="label-hint">12+ characters</span></label>
          <input id="setup-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required disabled={!enabled || pending} />
          <label htmlFor="setup-sheet" className="bootstrap-label-spaced">Operational Google Sheets URL</label>
          <input id="setup-sheet" name="spreadsheetUrl" type="url" placeholder="https://docs.google.com/spreadsheets/d/…" required disabled={!enabled || pending} />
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

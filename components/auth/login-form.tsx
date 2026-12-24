'use client'

import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, EyeOff, Fingerprint, LoaderCircle, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import InstallApp from '@/components/pwa/install-app'
import ThemeToggle from '@/components/theme/theme-toggle'
import type { PublicBranding } from '@/lib/branding'

export default function LoginForm({ enabled, branding }: { enabled: boolean; branding: PublicBranding }) {
  const router = useRouter()
  const [showPassword, setShowPassword] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !enabled) return
    setPending(true)
    setError('')
    const form = new FormData(event.currentTarget)
    try {
      const response = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
      })
      const result = await response.json() as { user?: { role?: string }; error?: string }
      if (!response.ok || !result.user) throw new Error(result.error ?? 'Sign-in failed.')
      router.replace(result.user.role === 'employee' ? '/employee' : '/')
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign-in is temporarily unavailable.')
      setPending(false)
    }
  }

  return (
    <main className="login-page">
      <div className="login-tools"><ThemeToggle /><InstallApp label="Install app" /></div>
      <div className="login-brand">
        {branding.organizationLogo ? <img className="brand-logo" src={branding.organizationLogo} alt={`${branding.organizationName} logo`} /> : <span className="login-mark"><i /><i /><i /><i /></span>}
        <span className="brand-name-org">{branding.organizationName}<span>.</span></span>
      </div>
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-lock"><Fingerprint aria-hidden="true" /></div>
        <p className="login-kicker">ORGANIZATION PORTAL</p>
        <h1 id="login-title">Welcome back</h1>
        <p className="login-intro">{branding.organizationTagline || 'Sign in to your attendance workspace.'}</p>
        {!enabled && <div className="login-setup-notice" role="status"><ShieldCheck aria-hidden="true" /><span>Sign-in is unavailable until an administrator completes the server and spreadsheet setup.</span></div>}
        <form onSubmit={submit}>
          <label htmlFor="login-email">Work email</label>
          <input id="login-email" name="email" type="email" autoComplete="username" maxLength={254} placeholder="you@organization.com" required disabled={!enabled || pending} />
          <div className="password-label"><label htmlFor="login-password">Password</label><span>Contact your administrator if you need help.</span></div>
          <div className="password-field"><input id="login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" maxLength={1024} placeholder="Enter your password" required disabled={!enabled || pending} /><button type="button" className="password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)} disabled={!enabled || pending}>{showPassword ? <EyeOff /> : <Eye />}</button></div>
          {error && <p className="login-error" role="alert">{error}</p>}
          <Button type="submit" className="login-submit" disabled={!enabled || pending}>{pending ? <><LoaderCircle className="spin" /> Signing in…</> : 'Sign in'}</Button>
        </form>
        <div className="login-security"><ShieldCheck aria-hidden="true" /><span>Your session is private and protected.</span></div>
      </section>
      <p className="login-footer">{branding.organizationWebsite ? <a href={branding.organizationWebsite} target="_blank" rel="noreferrer noopener">{branding.organizationName}</a> : branding.organizationName} · Attendance, made clear.</p>
    </main>
  )
}

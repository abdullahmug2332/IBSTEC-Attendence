'use client'
import { useState, type ReactNode } from 'react'
import { api, Field, Form, PasswordField } from './kit'
import { InstallApp } from './device'
import { StorageFields, storageBody } from './storage-form'

export function BrandMark({ logo }: { logo?: string }) { return logo ? <img className="brand-logo" src={logo} alt="" /> : <div className="brand-mark" aria-hidden="true"><span /><span /><span /><span /></div> }
export function Center({ title, sub, logo, name, children }: { title: string; sub: string; logo?: string; name?: string; children?: ReactNode }) {
  return <main className="center-page"><div className="center-card"><div className="brand"><BrandMark logo={logo} /><span className="brand-name">{name || 'daymark'}<span>.</span></span></div><h1>{title}</h1><p className="page-subtitle">{sub}</p>{children}</div></main>
}
export function Login({ company, logo, message, done }: { company: string; logo: string; message: string; done: () => void }) {
  return (
    <Center title="Sign in" sub="Use the email and password from your admin." logo={logo} name={company}>
      {message && <p className="note" role="status">{message}</p>}
      <Form submit="Sign in" label="Sign in" onSubmit={async (v) => { await api('login', 'POST', v); done() }}>
        <Field label="Email" name="email" type="email" autoComplete="username" required autoFocus />
        <PasswordField label="Password" name="password" autoComplete="current-password" required />
      </Form>
      <p className="muted small">Forgot your password? Ask your admin to set a new one. You stay signed in until you sign out.</p>
      <InstallApp />
    </Center>
  )
}
export type SetupInfo = { needsKey: boolean; keyReady: boolean; canWrite: boolean; provider: string; configured: boolean }
export function Setup({ info, done }: { info: SetupInfo; done: (m?: string) => void }) {
  const [tz] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Karachi')
  if (!info.canWrite && !info.configured) return <Center title="Connect your storage" sub="On Vercel, storage is connected with environment variables. Follow the Vercel steps in README.md, redeploy, then open this page again." />
  if (info.needsKey && !info.keyReady) return <Center title="Setup key needed" sub="Add SETUP_KEY to the server environment variables and restart. This stops strangers from creating the first admin. The steps are in README.md." />
  return (
    <Center title="Set up your workspace" sub="Choose where to keep the data, then create the first admin.">
      <Form submit="Finish setup" label="Setup" onSubmit={async (v) => {
        const { companyName, timezone, name, email, adminPassword, setupKey, ...storage } = v
        const r = await api('setup', 'POST', { companyName, timezone, name, email, password: adminPassword, setupKey, storage: info.canWrite ? storageBody(storage) : undefined })
        done(r.existing ? 'This storage already has your data. Sign in with your existing account.' : '')
      }}>
        {info.needsKey && <PasswordField label="Setup key" name="setupKey" hint="The SETUP_KEY value from your server." autoComplete="off" required />}
        {info.canWrite && <><h2 className="form-title">1. Storage</h2><StorageFields info={{ provider: info.provider }} /></>}
        <h2 className="form-title">{info.canWrite ? '2. ' : ''}Company and admin</h2>
        <div className="field-grid">
          <Field label="Company name" name="companyName" required /><Field label="Time zone" name="timezone" defaultValue={tz} required />
          <Field label="Your name" name="name" autoComplete="name" required /><Field label="Your email" name="email" type="email" autoComplete="username" required />
        </div>
        <PasswordField label="Password" name="adminPassword" minLength={8} autoComplete="new-password" hint="At least 8 characters." required />
      </Form>
    </Center>
  )
}

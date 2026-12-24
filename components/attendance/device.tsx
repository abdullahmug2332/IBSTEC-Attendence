'use client'
import { useEffect, useState } from 'react'
import { Download, Share } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, Modal } from './kit'

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
declare global { interface Window { installEvent?: InstallEvent } }

const installed = () => matchMedia('(display-mode: standalone)').matches || Boolean((navigator as { standalone?: boolean }).standalone)
/** Shows only when the app is not installed yet. iPhones have no install window, so they get the steps instead. */
export function InstallApp() {
  const [kind, setKind] = useState<'' | 'ask' | 'ios' | 'help'>(''), [steps, setSteps] = useState(false)
  useEffect(() => {
    const look = () => setKind(installed() ? '' : window.installEvent ? 'ask' : /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : /android/i.test(navigator.userAgent) ? 'help' : '')
    const done = () => { window.installEvent = undefined; look() }
    look(); addEventListener('installready', look); addEventListener('appinstalled', done)
    return () => { removeEventListener('installready', look); removeEventListener('appinstalled', done) }
  }, [])
  if (!kind) return null
  const click = async () => {
    const e = window.installEvent
    if (!e) return setSteps(true)
    await e.prompt(); await e.userChoice
    window.installEvent = undefined; setKind(installed() ? '' : 'help')
  }
  return <><Button variant="outline" className="install" onClick={click}><Download /> Install app</Button>
    {steps && <Modal title="Install the app" onClose={() => setSteps(false)}><ol className="steps">{kind === 'ios'
      ? <><li>Open this page in <strong>Safari</strong>.</li><li>Tap the <strong>Share</strong> button <Share aria-hidden="true" />.</li><li>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li></>
      : <><li>Open this page in <strong>Chrome</strong>.</li><li>Tap the <strong>⋮</strong> menu at the top.</li><li>Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li></>}</ol><p className="muted">The app then opens from its own icon. Sign in there once.</p></Modal>}</>
}

export const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
/** Connects this phone or browser to the signed-in person, so alerts arrive while the app is closed. */
export async function connectPush(key: string) {
  if (!canPush() || Notification.permission !== 'granted') return
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  const used = sub?.options.applicationServerKey, want = bytes(key)
  if (sub && used && String(new Uint8Array(used)) !== String(want)) { await sub.unsubscribe(); sub = null }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want })
  await api('devices', 'POST', sub.toJSON())
}
/** On sign-out this device must stop getting the alerts of that person. */
export async function disconnectPush() {
  if (!canPush()) return
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
  if (sub) { await api('devices', 'DELETE', { endpoint: sub.endpoint }); await sub.unsubscribe() }
}

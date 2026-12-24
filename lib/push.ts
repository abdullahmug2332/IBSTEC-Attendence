import 'server-only'
import { createECDH, createHash } from 'node:crypto'
import { generateRequestDetails } from 'web-push'
import { secret } from './config'
import type { Store } from './store'

/** Phone alerts need a key pair. It is made from AUTH_SECRET, so there is nothing extra to set up. */
function keys() {
  const pair = createECDH('prime256v1')
  pair.setPrivateKey(createHash('sha256').update(`push:${secret()}`).digest())
  return { publicKey: pair.getPublicKey('base64url'), privateKey: pair.getPrivateKey('base64url') }
}
export const pushKey = () => keys().publicKey
export const deviceId = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex').slice(0, 40)

/** Only the push services of real browsers: this server must never call an address chosen by a visitor. */
const HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/]
export function validEndpoint(url: string) {
  if (!URL.canParse(url)) return false
  const u = new URL(url)
  return u.protocol === 'https:' && !u.port && !u.username && HOSTS.some((h) => h.test(u.hostname))
}

export async function pushTo(store: Store, userIds: string[], message: { title: string; body: string; page: string }) {
  try {
    const active = new Set((await store.all('users')).filter((u) => u.active === 'yes').map((u) => u.id)), to = new Set(userIds)
    const devices = (await store.all('devices')).filter((d) => to.has(d.userId) && active.has(d.userId) && validEndpoint(d.endpoint))
    if (!devices.length) return
    const site = process.env.VERCEL_PROJECT_PRODUCTION_URL, vapidDetails = { subject: site ? `https://${site}` : 'mailto:no-reply@example.com', ...keys() }
    const dead: string[] = []
    await Promise.all(devices.map(async (d) => {
      try {
        const r = generateRequestDetails({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(message), { vapidDetails, TTL: 43200, urgency: 'high' })
        const headers = Object.fromEntries(Object.entries(r.headers).filter(([k]) => k.toLowerCase() !== 'content-length').map(([k, v]) => [k, String(v)]))
        const res = await fetch(r.endpoint, { method: 'POST', headers, body: new Uint8Array(r.body!), signal: AbortSignal.timeout(8000), redirect: 'error' })
        if (res.status === 404 || res.status === 410) dead.push(d.id) // the app was removed from that phone
        else if (!res.ok) console.error('Phone alert refused', res.status)
      } catch (e) { console.error('Phone alert not sent', (e as Error).message) }
    }))
    if (dead.length) await store.remove('devices', dead)
  } catch (e) { console.error('Phone alerts failed', e) }
}

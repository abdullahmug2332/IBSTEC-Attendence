import 'server-only'
import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { AppError, secret } from './config'
import type { Row } from './calc'

export const COOKIE = 'daymark_session'
/** People stay signed in until they sign out. 400 days is the longest that browsers allow; every visit starts it again. */
export const MAX_AGE = 400 * 86400
const derive = (pw: string, salt: string) => new Promise<Buffer>((ok, no) => scrypt(pw, salt, 64, (e, k) => (e ? no(e) : ok(k))))

export async function hashPassword(pw: string) {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${(await derive(pw, salt)).toString('hex')}`
}
export async function checkPassword(pw: string, stored = '') {
  const [salt, hash] = stored.split(':')
  const got = await derive(pw, salt || 'none')
  const want = Buffer.from(hash ?? '', 'hex')
  return want.length === got.length && timingSafeEqual(want, got)
}
const sign = (s: string) => createHmac('sha256', secret()).update(`session:${s}`).digest('base64url')
export function makeSession(user: Row) {
  const body = Buffer.from(JSON.stringify({ u: user.id, v: user.sessionVersion, e: Date.now() + MAX_AGE * 1000 })).toString('base64url')
  return `${body}.${sign(body)}`
}
export function readSession(token = ''): { u: string; v: string } | null {
  const [body, sig = ''] = token.split('.')
  const want = Buffer.from(sign(body)), got = Buffer.from(sig)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null
  const s = JSON.parse(Buffer.from(body, 'base64url').toString())
  return s.e > Date.now() ? s : null
}

const fails = new Map<string, { n: number; until: number }>()
export function limit(keys: [string, number][]) {
  for (const [k, max] of keys) {
    const f = fails.get(k)
    if (f && f.until > Date.now() && f.n >= max) throw new AppError(429, 'Too many wrong attempts. Try again in 10 minutes.')
  }
}
export function failed(keys: [string, number][]) {
  if (fails.size > 5000) fails.clear()
  for (const [k] of keys) {
    const f = fails.get(k)
    fails.set(k, { n: f && f.until > Date.now() ? f.n + 1 : 1, until: Date.now() + 600000 })
  }
}
export const succeeded = (keys: [string, number][]) => keys.forEach(([k]) => fails.delete(k))

import 'server-only'
import { BlockList, isIP } from 'node:net'

/** The visitor's address. Vercel sets it itself; on your own server the reverse proxy must set x-forwarded-for. */
export function clientIp(h: Headers) {
  const raw = (process.env.VERCEL && h.get('x-vercel-forwarded-for')) || h.get('x-forwarded-for') || h.get('x-real-ip') || ''
  return raw.split(',')[0].trim().replace(/^::ffff:/i, '')
}
const parse = (s: string) => {
  const [ip, bits] = s.split('/'), v = isIP(ip)
  if (!v) return null
  const n = bits === undefined ? (v === 4 ? 32 : 128) : /^\d{1,3}$/.test(bits) ? Number(bits) : -1
  return n < 1 || n > (v === 4 ? 32 : 128) ? null : { ip, n, type: v === 4 ? ('ipv4' as const) : ('ipv6' as const) }
}
export const splitIps = (s: string) => s.split(/[\s,]+/).filter(Boolean)
export const validIp = (s: string) => Boolean(parse(s))
export function ipAllowed(ip: string, list: string) {
  const v = isIP(ip)
  if (!v) return false
  const b = new BlockList()
  for (const e of splitIps(list)) { const p = parse(e); if (p) b.addSubnet(p.ip, p.n, p.type) }
  return b.check(ip, v === 4 ? 'ipv4' : 'ipv6')
}

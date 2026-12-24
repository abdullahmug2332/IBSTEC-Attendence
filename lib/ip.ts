import 'server-only'

import { randomUUID } from 'node:crypto'
import { getControlValues, setControlValues } from '@/lib/sheets/repositories'

export type IpEntry = { id: string; ip: string; description: string; enabled: boolean }
export type IpSettings = { enabled: boolean; entries: IpEntry[] }

const MAX_ENTRIES = 50

export function normalizeIp(raw: string) {
  let value = raw.trim()
  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    if (end > 0) value = value.slice(1, end)
  }
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(value)) value = value.split(':')[0]
  if (value.toLowerCase().startsWith('::ffff:') && value.includes('.')) value = value.slice(7)
  return value.toLowerCase()
}

function isIPv4(value: string) {
  const parts = value.split('.')
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
}

function isIPv6(value: string) {
  if (!value.includes(':') || !/^[0-9a-f:]+$/i.test(value)) return false
  const doubleColons = value.split('::').length - 1
  if (doubleColons > 1) return false
  const groups = value.split(':').filter((group) => group.length > 0)
  if (groups.some((group) => group.length > 4)) return false
  return doubleColons === 1 ? groups.length <= 7 : groups.length === 8
}

export function isValidIpOrCidr(input: string) {
  const value = normalizeIp(input)
  if (!value || value.length > 64) return false
  if (value.includes('/')) {
    const [address, prefix] = value.split('/')
    if (!isIPv4(address) || !/^\d{1,2}$/.test(prefix)) return false
    const bits = Number(prefix)
    return bits >= 0 && bits <= 32
  }
  return isIPv4(value) || isIPv6(value)
}

function ipv4ToNumber(value: string) {
  return value.split('.').reduce((total, part) => (total * 256) + Number(part), 0)
}

function cidrMatches(ip: string, cidr: string) {
  const [network, prefix] = cidr.split('/')
  if (!isIPv4(ip) || !isIPv4(network)) return false
  const bits = Number(prefix)
  if (bits <= 0) return true
  const mask = bits >= 32 ? 0xffffffff : (0xffffffff << (32 - bits)) >>> 0
  return ((ipv4ToNumber(ip) & mask) >>> 0) === ((ipv4ToNumber(network) & mask) >>> 0)
}

export function ipMatchesEntry(ip: string, entryIp: string) {
  const candidate = normalizeIp(ip)
  const pattern = normalizeIp(entryIp)
  if (!candidate || !pattern) return false
  if (pattern.includes('/')) return cidrMatches(candidate, pattern)
  return candidate === pattern
}

export function isIpAllowed(ip: string, settings: IpSettings) {
  if (!settings.enabled) return true
  return settings.entries.some((entry) => entry.enabled && ipMatchesEntry(ip, entry.ip))
}

export function requestIpFromHeaders(headers: Headers) {
  const trustProxy = process.env.VERCEL === '1' || process.env.TRUST_PROXY === '1'
  if (trustProxy) {
    const forwarded = headers.get('x-vercel-forwarded-for') || headers.get('x-real-ip') || headers.get('x-forwarded-for')
    const first = forwarded?.split(',')[0]?.trim()
    if (first && isValidIpOrCidr(first)) return normalizeIp(first)
  }
  return '127.0.0.1'
}

export async function readIpSettings(): Promise<IpSettings> {
  try {
    const values = await getControlValues(['ipRestrictionsEnabled', 'ipAllowlist'])
    let entries: IpEntry[] = []
    if (values.ipAllowlist) {
      try {
        const parsed = JSON.parse(values.ipAllowlist)
        if (Array.isArray(parsed)) {
          entries = parsed
            .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
            .filter((item) => typeof item.ip === 'string' && isValidIpOrCidr(item.ip))
            .map((item) => ({
              id: typeof item.id === 'string' && item.id ? item.id : randomUUID(),
              ip: normalizeIp(String(item.ip)),
              description: typeof item.description === 'string' ? item.description.slice(0, 80) : '',
              enabled: item.enabled !== false,
            }))
        }
      } catch {
        entries = []
      }
    }
    return { enabled: values.ipRestrictionsEnabled === 'true', entries }
  } catch {
    return { enabled: false, entries: [] }
  }
}

export async function saveIpSettings(input: { enabled: boolean; entries: Array<{ id?: string; ip: string; description?: string; enabled?: boolean }> }): Promise<{ settings: IpSettings; error?: string }> {
  if (typeof input.enabled !== 'boolean') return { settings: await readIpSettings(), error: 'Choose whether IP restrictions are enabled.' }
  if (!Array.isArray(input.entries)) return { settings: await readIpSettings(), error: 'Enter a valid IP allowlist.' }
  if (input.entries.length > MAX_ENTRIES) return { settings: await readIpSettings(), error: `The allowlist can contain up to ${MAX_ENTRIES} entries.` }
  const seen = new Set<string>()
  const entries: IpEntry[] = []
  for (const raw of input.entries) {
    if (!raw || typeof raw.ip !== 'string') return { settings: await readIpSettings(), error: 'Every allowlist entry needs a valid IP address.' }
    const ip = normalizeIp(raw.ip)
    if (!isValidIpOrCidr(ip)) return { settings: await readIpSettings(), error: `"${raw.ip.slice(0, 40)}" is not a valid IPv4, IPv6, or IPv4 CIDR address.` }
    if (seen.has(ip)) return { settings: await readIpSettings(), error: `The address ${ip} is listed more than once.` }
    seen.add(ip)
    const description = typeof raw.description === 'string' ? raw.description.trim() : ''
    if (description.length > 80) return { settings: await readIpSettings(), error: 'Keep each IP description under 80 characters.' }
    entries.push({
      id: typeof raw.id === 'string' && /^[0-9a-f-]{36}$/i.test(raw.id) ? raw.id : randomUUID(),
      ip,
      description,
      enabled: raw.enabled !== false,
    })
  }
  await setControlValues({
    ipRestrictionsEnabled: input.enabled ? 'true' : 'false',
    ipAllowlist: JSON.stringify(entries),
  })
  return { settings: { enabled: input.enabled, entries } }
}

export async function checkEmployeeNetwork(headers: Headers): Promise<{ allowed: boolean; ip: string; enabled: boolean; message: string }> {
  const settings = await readIpSettings()
  const ip = requestIpFromHeaders(headers)
  if (!settings.enabled) return { allowed: true, ip, enabled: false, message: '' }
  if (settings.entries.every((entry) => !entry.enabled)) {
    return { allowed: false, ip, enabled: true, message: 'Network restrictions are enabled, but no approved network is active. Ask an administrator for help.' }
  }
  const allowed = isIpAllowed(ip, settings)
  return {
    allowed,
    ip,
    enabled: true,
    message: allowed ? '' : 'Attendance is restricted to the organization network. Connect to the office network and try again.',
  }
}

export type { IpSettings as IpRestrictionSettings }

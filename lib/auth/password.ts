import 'server-only'

import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'

type ScryptOptions = { N: number; r: number; p: number; maxmem: number }
const COST = 32_768
const OPTIONS: ScryptOptions = { N: COST, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

function derive(password: string, salt: Buffer, options = OPTIONS) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(password, salt, 64, options, (error, key) => error ? reject(error) : resolve(key))
  })
}

export async function hashPassword(password: string) {
  if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 1024) throw new Error('Use a password between 12 and 1024 bytes.')
  const salt = randomBytes(16)
  const derived = await derive(password, salt)
  return `scrypt$${COST}$8$1$${salt.toString('base64url')}$${derived.toString('base64url')}`
}

export async function verifyPassword(password: string, encoded: string) {
  const [algorithm, n, r, p, saltText, hashText, ...extra] = encoded.split('$')
  if (algorithm !== 'scrypt' || extra.length > 0 || !/^\d+$/.test(n ?? '') || !/^\d+$/.test(r ?? '') || !/^\d+$/.test(p ?? '') || !saltText || !hashText) return false
  const cost = Number(n)
  const blockSize = Number(r)
  const parallelization = Number(p)
  if (cost < 16_384 || cost > 65_536 || (cost & (cost - 1)) !== 0 || blockSize !== 8 || parallelization !== 1) return false
  const salt = Buffer.from(saltText, 'base64url')
  const expected = Buffer.from(hashText, 'base64url')
  if (salt.length !== 16 || expected.length !== 64) return false
  const actual = await derive(password, salt, { N: cost, r: blockSize, p: parallelization, maxmem: 128 * 1024 * 1024 })
  return timingSafeEqual(actual, expected)
}

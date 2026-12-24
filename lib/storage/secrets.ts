import 'server-only'

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const AAD = Buffer.from('daymark:mysql-password:v1')

function encryptionKey() {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) throw new Error('The session secret is unavailable for credential encryption.')
  return createHash('sha256').update(`daymark-mysql:${secret}`).digest()
}

export function encryptSecret(value: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  cipher.setAAD(AAD)
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`
}

export function decryptSecret(payload: string) {
  const [version, iv, tag, encrypted] = payload.split('.')
  if (version !== 'v1' || !iv || !tag || !encrypted) throw new Error('Unsupported encrypted credential format.')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'))
  decipher.setAAD(AAD)
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8')
}

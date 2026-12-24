import 'server-only'

import { NextRequest, NextResponse } from 'next/server'
import { AuthorizationError } from '@/lib/auth/authorization'

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store, max-age=0' } })
}

export function sameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

export function isTooLarge(request: NextRequest, maxBytes: number) {
  return Number(request.headers.get('content-length') ?? 0) > maxBytes
}

export function errorResponse(error: unknown, fallback: string) {
  if (error instanceof AuthorizationError) return json({ error: error.message }, error.status)
  return json({ error: fallback }, 503)
}

export async function readJsonBody(request: NextRequest, tooLargeMessage: string, invalidMessage: string, maxBytes = 16_384): Promise<{ body?: Record<string, unknown>; response?: NextResponse }> {
  if (isTooLarge(request, maxBytes)) return { response: json({ error: tooLargeMessage }, 413) }
  let body: unknown
  try { body = await request.json() } catch { return { response: json({ error: invalidMessage }, 400) } }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { response: json({ error: invalidMessage }, 400) }
  return { body: body as Record<string, unknown> }
}

export function stringField(input: Record<string, unknown>, key: string, max: number) {
  const value = input[key]
  return typeof value === 'string' ? value.trim().slice(0, max + 1) : ''
}

export function hasUnsupportedKeys(input: Record<string, unknown>, allowed: readonly string[]) {
  return Object.keys(input).some((key) => !allowed.includes(key))
}

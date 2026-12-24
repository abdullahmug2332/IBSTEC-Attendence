export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json')
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...init, headers })
  let data: unknown = null
  try { data = await response.json() } catch { /* Non-JSON error responses are handled below. */ }
  if (!response.ok) {
    const message = data && typeof data === 'object' && 'error' in data ? String((data as { error?: string }).error ?? '') : ''
    throw new Error(message || 'The request could not be completed. Try again.')
  }
  return data as T
}

export function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback
}

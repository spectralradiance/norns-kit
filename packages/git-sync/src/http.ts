import { AuthError, HostError, NotFoundError } from './remote.ts'

export type Fetch = typeof fetch

export interface Requester {
  /** JSON from the host; throws the matching SyncError on failure. */
  json<T>(url: string, init?: RequestInit & { signal?: AbortSignal }): Promise<T>
  /** Like json, but resolves to null on 404 (and on the statuses listed). */
  jsonOrNull<T>(url: string, init?: RequestInit, nullOn?: number[]): Promise<T | null>
  text(url: string, init?: RequestInit): Promise<string>
  /** The raw response, for adapters that read headers or handle statuses themselves. */
  raw(url: string, init?: RequestInit): Promise<Response>
}

/** The host's own error message, if its reply carries one. */
export async function hostMessage(res: Response): Promise<string> {
  try {
    const body = (await res.clone().json()) as { message?: unknown; error?: unknown }
    const m = body.message ?? body.error
    if (typeof m === 'string') return m
    if (m && typeof m === 'object') return JSON.stringify(m)
  } catch {
    // Not JSON.
  }
  return res.statusText
}

export async function failure(hostName: string, res: Response): Promise<Error> {
  const message = await hostMessage(res)
  if (res.status === 401) return new AuthError(`${hostName} didn’t accept the token (${message}).`)
  // GitHub answers 403 both for "not allowed" and for "rate limited".
  if (res.status === 403 && res.headers.get('x-ratelimit-remaining') !== '0')
    return new AuthError(`The token isn’t allowed to do this on ${hostName} (${message}).`)
  if (res.status === 404) return new NotFoundError(`${hostName} found nothing there (${message}).`)
  return new HostError(`${hostName} answered ${res.status}: ${message}`, res.status)
}

export function requester(
  hostName: string,
  headers: Record<string, string>,
  fetchFn: Fetch = (...args) => fetch(...args),
): Requester {
  const raw = (url: string, init: RequestInit = {}) =>
    fetchFn(url, {
      ...init,
      // Never send or store credentials in the browser's HTTP cache.
      cache: 'no-store',
      headers: {
        ...headers,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    })

  return {
    raw,
    async json<T>(url: string, init?: RequestInit) {
      const res = await raw(url, init)
      if (!res.ok) throw await failure(hostName, res)
      return (await res.json()) as T
    },
    async jsonOrNull<T>(url: string, init?: RequestInit, nullOn: number[] = []) {
      const res = await raw(url, init)
      if (res.status === 404 || nullOn.includes(res.status)) return null
      if (!res.ok) throw await failure(hostName, res)
      return (await res.json()) as T
    },
    async text(url: string, init?: RequestInit) {
      const res = await raw(url, init)
      if (!res.ok) throw await failure(hostName, res)
      return res.text()
    },
  }
}

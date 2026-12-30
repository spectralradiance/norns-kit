import { AuthError, HostError, NotFoundError } from './remote.ts'

export type Fetch = typeof fetch

/** A host that hasn't answered by now won't; without a limit, a dropped connection hangs a sync. */
export const READ_MS = 45_000
/** A first push can carry a whole library over a slow line. */
const WRITE_MS = 5 * 60_000

export interface Requester {
  /** JSON from the host; throws the matching SyncError on failure. */
  json<T>(url: string, init?: RequestInit & { signal?: AbortSignal }): Promise<T>
  /** Like json, but resolves to null on 404 (and on the statuses listed). */
  jsonOrNull<T>(url: string, init?: RequestInit, nullOn?: number[]): Promise<T | null>
  text(url: string, init?: RequestInit): Promise<string>
  /** For long downloads, so given as long as an upload. */
  bytes(url: string, init?: RequestInit): Promise<ArrayBuffer>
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

function retryAfter(res: Response, message: string): number | undefined {
  if (res.status !== 403 && res.status !== 429) return undefined
  const asked = Number(res.headers.get('retry-after'))
  if (asked > 0) return asked
  if (res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(res.headers.get('x-ratelimit-reset'))
    return Math.max(60, reset - Date.now() / 1000)
  }
  return res.status === 429 || /rate limit/i.test(message) ? 60 : undefined
}

export async function failure(hostName: string, res: Response): Promise<Error> {
  const message = await hostMessage(res)
  if (res.status === 401) return new AuthError(`${hostName} didn’t accept the token (${message}).`)
  // GitHub answers 403 both for "not allowed" and for "rate limited".
  const wait = retryAfter(res, message)
  if (wait !== undefined)
    return new HostError(`${hostName} asked to slow down (${message}).`, res.status, wait)
  if (res.status === 403)
    return new AuthError(`The token isn’t allowed to do this on ${hostName} (${message}).`)
  if (res.status === 404) return new NotFoundError(`${hostName} found nothing there (${message}).`)
  return new HostError(`${hostName} answered ${res.status}: ${message}`, res.status)
}

export function requester(
  hostName: string,
  headers: Record<string, string>,
  fetchFn: Fetch = (...args) => fetch(...args),
): Requester {
  const late = (e: unknown) =>
    e instanceof DOMException && e.name === 'TimeoutError'
      ? new HostError(`${hostName} didn’t answer in time.`, 0)
      : e
  const raw = (url: string, init: RequestInit = {}, ms = init.body ? WRITE_MS : READ_MS) => {
    const limit = AbortSignal.timeout(ms)
    return fetchFn(url, {
      ...init,
      signal: init.signal ? AbortSignal.any([init.signal, limit]) : limit,
      // Never send or store credentials in the browser's HTTP cache.
      cache: 'no-store',
      headers: {
        ...headers,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    }).catch((e: unknown) => {
      throw late(e)
    })
  }
  /** The limit covers the body too, which can stall after the headers came. */
  const body = <T>(reading: Promise<T>) =>
    reading.catch((e: unknown) => {
      throw late(e)
    })

  return {
    raw,
    async json<T>(url: string, init?: RequestInit) {
      const res = await raw(url, init)
      if (!res.ok) throw await failure(hostName, res)
      return (await body(res.json())) as T
    },
    async jsonOrNull<T>(url: string, init?: RequestInit, nullOn: number[] = []) {
      const res = await raw(url, init)
      if (res.status === 404 || nullOn.includes(res.status)) return null
      if (!res.ok) throw await failure(hostName, res)
      return (await body(res.json())) as T
    },
    async text(url: string, init?: RequestInit) {
      const res = await raw(url, init)
      if (!res.ok) throw await failure(hostName, res)
      return body(res.text())
    },
    async bytes(url: string, init?: RequestInit) {
      const res = await raw(url, init, WRITE_MS)
      if (!res.ok) throw await failure(hostName, res)
      return body(res.arrayBuffer())
    },
  }
}

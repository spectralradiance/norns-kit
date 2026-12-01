import type { Fetch } from './http.ts'

export interface Call {
  method: string
  url: string
  headers: Record<string, string>
  body: unknown
}

type Handler = (call: Call) => Response | Promise<Response>

/**
 * A fetch for adapter tests: routes are "METHOD url-prefix" (longest prefix wins) and every
 * call is recorded. An unmatched call fails the test.
 */
export function fakeFetch(routes: Record<string, Handler>) {
  const calls: Call[] = []
  const fetchFn: Fetch = async (input, init) => {
    const method = init?.method ?? 'GET'
    const url = String(input)
    const headers = Object.fromEntries(new Headers(init?.headers).entries())
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    const call = { method, url, headers, body }
    calls.push(call)
    const match = Object.keys(routes)
      .filter((k) => {
        const [m, prefix] = k.split(' ')
        return m === method && url.startsWith(prefix!)
      })
      .toSorted((a, b) => b.length - a.length)[0]
    if (!match) throw new Error(`Unexpected ${method} ${url}`)
    return routes[match]!(call)
  }
  return { fetch: fetchFn, calls }
}

export const json = (body: unknown, status = 200, headers?: Record<string, string>) =>
  Response.json(body, { status, headers })

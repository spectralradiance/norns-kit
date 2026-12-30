/// <reference types="node" />
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * For desktop apps (Node only): opens a sign-in page in the user's browser and waits for it to
 * send its code to a one-time address on this computer. Pass the result to `SignIn.finish`.
 */
export async function signInThroughBrowser(options: {
  /** From `startSignIn`. */
  url: string
  /** Opens an address in the user's own browser. */
  open: (url: string) => Promise<unknown>
  /** Named on the page the user sees at the end. */
  app: string
  /** How long to wait for the user, in milliseconds. */
  timeout?: number
}): Promise<{ code: string; redirectUri: string }> {
  const state = crypto.randomUUID()
  let resolve!: (code: string) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<string>((done, failed) => {
    resolve = done
    reject = failed
  })
  // Whoever awaits below sees a failure; this keeps Node from calling it unhandled before then.
  promise.catch(() => {})
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://127.0.0.1')
    // Anything else that finds the port, another web page included, doesn't know the state.
    if (pathname !== '/' || searchParams.get('state') !== state) {
      response.writeHead(404).end()
      return
    }
    const code = searchParams.get('code')
    response
      .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' })
      .end(
        `<!doctype html><title>${options.app}</title><p style="font:16px system-ui;margin:3em">` +
          `${code ? 'You’re signed in.' : 'Not signed in.'} You can close this tab and go back to ${options.app}.`,
      )
    if (code) resolve(code)
    else reject(new Error('The sign-in was canceled.'))
  })
  const timer = setTimeout(
    () => reject(new Error('The sign-in took too long. Try again.')),
    options.timeout ?? 5 * 60_000,
  )
  try {
    await new Promise<void>((listening, failed) => {
      server.once('error', failed)
      server.listen(0, '127.0.0.1', listening)
    })
    const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    const url = new URL(options.url)
    url.searchParams.set('redirect_uri', redirectUri)
    url.searchParams.set('state', state)
    await options.open(url.href)
    return { code: await promise, redirectUri }
  } finally {
    clearTimeout(timer)
    server.close()
  }
}

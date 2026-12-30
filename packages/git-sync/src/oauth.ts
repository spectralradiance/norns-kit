import type { Fetch } from './http.ts'
import { AuthError, HostError, SyncError } from './remote.ts'

/**
 * Signing in to a cloud drive: OAuth's authorization code flow with PKCE, for apps that can't
 * keep a secret. The refresh token it ends with is what an app stores as the "token".
 */

/** The app's registration with the drive. Google also gives desktop apps a "secret" that isn't one. */
export interface OAuthClient {
  id: string
  secret?: string
}

interface Provider {
  name: string
  authorize: string
  token: string
  params: Record<string, string>
}

const PROVIDERS = {
  dropbox: {
    name: 'Dropbox',
    authorize: 'https://www.dropbox.com/oauth2/authorize',
    token: 'https://api.dropboxapi.com/oauth2/token',
    params: {
      token_access_type: 'offline',
      scope: 'account_info.read files.metadata.read files.content.read files.content.write',
    },
  },
  googledrive: {
    name: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    // drive.file: only the files this app made, not the rest of the user's Drive.
    params: {
      scope: 'https://www.googleapis.com/auth/drive.file',
      access_type: 'offline',
      prompt: 'consent',
    },
  },
} satisfies Record<string, Provider>

export type DriveKind = keyof typeof PROVIDERS

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

export interface SignIn {
  /** The drive's page where the user allows the app. */
  url: string
  /** Turns the code that page ends with into the token to store. */
  finish(code: string, redirectUri?: string): Promise<string>
}

/**
 * Starts a sign-in. Dropbox shows the user a code to paste into the app, so it works anywhere.
 * Google sends the code to an address on this computer (see loopback.ts), which adds its
 * `redirect_uri` and `state` to the page's address.
 */
export async function startSignIn(
  kind: DriveKind,
  client: OAuthClient,
  fetchFn: Fetch = (...args) => fetch(...args),
): Promise<SignIn> {
  const provider: Provider = PROVIDERS[kind]
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const url = new URL(provider.authorize)
  url.search = new URLSearchParams({
    client_id: client.id,
    response_type: 'code',
    code_challenge: base64url(new Uint8Array(digest)),
    code_challenge_method: 'S256',
    ...provider.params,
  }).toString()
  return {
    url: url.href,
    async finish(code, redirectUri) {
      const reply = await askForToken(provider, client, fetchFn, {
        grant_type: 'authorization_code',
        code: code.trim(),
        code_verifier: verifier,
        ...(redirectUri ? { redirect_uri: redirectUri } : {}),
      })
      if (!reply.refresh_token)
        throw new SyncError(`${provider.name} didn’t give a lasting sign-in. Try again.`)
      return reply.refresh_token
    },
  }
}

interface TokenReply {
  access_token: string
  expires_in?: number
  refresh_token?: string
}

async function askForToken(
  provider: Provider,
  client: OAuthClient,
  fetchFn: Fetch,
  params: Record<string, string>,
): Promise<TokenReply> {
  const res = await fetchFn(provider.token, {
    method: 'POST',
    cache: 'no-store',
    body: new URLSearchParams({
      client_id: client.id,
      ...(client.secret ? { client_secret: client.secret } : {}),
      ...params,
    }),
  })
  if (res.ok) return (await res.json()) as TokenReply
  const body = (await res.json().catch(() => ({}))) as {
    error?: string
    error_description?: string
  }
  const why = body.error_description ?? body.error ?? res.statusText
  if (body.error === 'invalid_grant')
    throw new AuthError(
      params.code
        ? `${provider.name} didn’t accept the code (${why}). Start the sign-in again for a new one.`
        : `The ${provider.name} sign-in has ended (${why}).`,
    )
  if (res.status < 500 && res.status !== 429)
    throw new AuthError(`${provider.name} refused the sign-in (${why}).`)
  throw new HostError(`${provider.name} answered ${res.status}: ${why}`, res.status)
}

export type DriveRequest = (url: string, init?: RequestInit) => Promise<Response>

const pause = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted()
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason as Error)
      },
      { once: true },
    )
  })

const TRIES = 5

/** Requests signed with an access token, renewed as needed, waiting when asked to slow down. */
export function driveRequests(
  kind: DriveKind,
  client: OAuthClient,
  refreshToken: string,
  fetchFn: Fetch = (...args) => fetch(...args),
): DriveRequest {
  const provider = PROVIDERS[kind]
  let access: { token: string; until: number } | null = null
  let renewing: Promise<string> | null = null

  const token = () => {
    if (access && Date.now() < access.until) return Promise.resolve(access.token)
    renewing ??= askForToken(provider, client, fetchFn, {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    })
      .then((reply) => {
        const seconds = reply.expires_in ?? 3600
        access = { token: reply.access_token, until: Date.now() + (seconds - 60) * 1000 }
        return reply.access_token
      })
      .finally(() => {
        renewing = null
      })
    return renewing
  }

  return async (url, init = {}) => {
    for (let attempt = 1; ; attempt++) {
      const used = await token()
      const res = await fetchFn(url, {
        ...init,
        cache: 'no-store',
        headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${used}` },
      })
      if (attempt >= TRIES) return res
      if (res.status === 401 && attempt === 1) {
        if (access?.token === used) access = null
        continue
      }
      if (!(await isBusy(res))) return res
      const asked = Number(res.headers.get('retry-after'))
      await pause(asked > 0 ? asked * 1000 : 250 * 2 ** attempt, init.signal)
    }
  }
}

/** Whether the drive asks to try again in a moment. Google says so with a 403, too. */
async function isBusy(res: Response) {
  if (res.status === 429 || res.status === 503) return true
  if (res.status !== 403) return false
  return /rateLimitExceeded/i.test(await res.clone().text())
}

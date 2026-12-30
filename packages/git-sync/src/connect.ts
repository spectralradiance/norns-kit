import { dropbox } from './dropbox.ts'
import { forgejo } from './forgejo.ts'
import { github } from './github.ts'
import { gitlab } from './gitlab.ts'
import { googleDrive } from './googleDrive.ts'
import type { Fetch } from './http.ts'
import type { DriveKind, OAuthClient } from './oauth.ts'
import { SyncError, type GitHostKind, type HostKind, type Remote, type RepoInfo } from './remote.ts'

/** Everything needed to reach a repository again, apart from the token. Safe to store. */
export interface RemoteConfig {
  host: HostKind
  /** "https://github.com", "https://codeberg.org", ... */
  origin: string
  /** "owner/repo", or "group/subgroup/project" on GitLab; the folder's name on a cloud drive. */
  path: string
  /** The app's registration with the cloud drive. */
  client?: OAuthClient
}

/** Hosts known without asking them. */
const KNOWN: Record<string, GitHostKind> = {
  'github.com': 'github',
  'gitlab.com': 'gitlab',
  'codeberg.org': 'forgejo',
  'gitea.com': 'forgejo',
}

/**
 * Reads the repository address people copy from their host: the page, the HTTPS clone URL or
 * the SSH one. GitLab's own pages (after "/-/") are dropped here; for other hosts, whose
 * repositories are always owner/repo, `connect` drops anything after those two.
 */
export function parseRepoUrl(input: string): { origin: string; path: string } {
  const text = input.trim()
  const ssh = /^(?:ssh:\/\/)?[\w.-]+@([\w.-]+)(?::\d+)?[:/](.+)$/.exec(text)
  let origin: string
  let rest: string
  if (ssh) {
    origin = `https://${ssh[1]}`
    rest = ssh[2]!
  } else {
    let url: URL
    try {
      url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
    } catch {
      throw new SyncError('That doesn’t look like a repository address.')
    }
    if (url.protocol !== 'https:' && url.hostname !== 'localhost')
      throw new SyncError('Use the https:// address of the repository.')
    origin = url.origin
    rest = url.pathname
  }
  const parts = rest
    .replace(/\.git\/?$/, '')
    .split('/')
    .filter(Boolean)
  // GitLab puts its own pages after "/-/"; GitHub and Forgejo after the repository name.
  const dash = parts.indexOf('-')
  const kept = dash >= 0 ? parts.slice(0, dash) : parts
  const path = kept.join('/')
  if (path.split('/').length < 2)
    throw new SyncError(
      'The address needs both the owner and the repository, like host/owner/repo.',
    )
  return { origin, path }
}

/** The API a well-known host speaks, without asking it; null for any other host. */
export function knownHost(origin: string): GitHostKind | null {
  try {
    return KNOWN[new URL(origin).hostname] ?? null
  } catch {
    return null
  }
}

/** Which API a host speaks. Asks the host itself when it isn't a well-known one. */
export async function detectHost(
  origin: string,
  token: string,
  fetchFn: Fetch = (...args) => fetch(...args),
): Promise<GitHostKind> {
  const known = knownHost(origin)
  if (known) return known
  const probe = async (url: string, headers: Record<string, string> = {}) => {
    try {
      const res = await fetchFn(url, { headers, cache: 'no-store' })
      return res.ok
    } catch {
      return false
    }
  }
  if (await probe(`${origin}/api/v1/version`)) return 'forgejo'
  if (await probe(`${origin}/api/v4/version`, { Authorization: `Bearer ${token}` })) return 'gitlab'
  if (await probe(`${origin}/api/v3/meta`)) return 'github'
  throw new SyncError(
    `Couldn’t tell what kind of Git host ${origin} is. GitHub, GitLab, Forgejo and Gitea work; a self-hosted one must allow requests from other sites (CORS).`,
  )
}

/** A Remote for a saved configuration. */
export function remoteFor(config: RemoteConfig, token: string, fetchFn?: Fetch): Remote {
  const [owner = '', repo = ''] = config.path.split('/')
  switch (config.host) {
    case 'github':
      return github({
        owner,
        repo,
        token,
        fetch: fetchFn,
        apiBase: config.origin === 'https://github.com' ? undefined : `${config.origin}/api/v3`,
      })
    case 'gitlab':
      return gitlab({ origin: config.origin, path: config.path, token, fetch: fetchFn })
    case 'forgejo':
      return forgejo({ origin: config.origin, owner, repo, token, fetch: fetchFn })
    case 'dropbox':
    case 'googledrive': {
      if (!config.client) throw new SyncError('Sign in to the drive again.')
      const options = { client: config.client, token, folder: config.path, fetch: fetchFn }
      return config.host === 'dropbox' ? dropbox(options) : googleDrive(options)
    }
  }
}

export interface Connection {
  config: RemoteConfig
  remote: Remote
  info: RepoInfo
}

/**
 * Turns a pasted address and token into a working connection: finds the host, checks the
 * token can see the repository and push to it.
 */
export async function connect(url: string, token: string, fetchFn?: Fetch): Promise<Connection> {
  const { origin, path } = parseRepoUrl(url)
  if (!token.trim()) throw new SyncError('Paste an access token for the repository.')
  const host = await detectHost(origin, token.trim(), fetchFn)
  // GitLab nests groups; GitHub and Forgejo pages like /tree/main follow owner/repo.
  const repoPath = host === 'gitlab' ? path : path.split('/').slice(0, 2).join('/')
  const config: RemoteConfig = { host, origin, path: repoPath }
  const remote = remoteFor(config, token.trim(), fetchFn)
  const info = await remote.info()
  if (!info.canPush)
    throw new SyncError(
      `The token can read ${info.name} but not write to it. Give it write access to the repository’s contents.`,
    )
  return { config, remote, info }
}

/** Whether a remote is a cloud drive rather than a Git host. */
export const isDrive = (host: HostKind): host is DriveKind =>
  host === 'dropbox' || host === 'googledrive'

/** Connects to a folder in a cloud drive, with the token a sign-in (oauth.ts) ended with. */
export async function connectDrive(
  kind: DriveKind,
  client: OAuthClient,
  token: string,
  folder: string,
  fetchFn?: Fetch,
): Promise<Connection> {
  const origin = kind === 'dropbox' ? 'https://www.dropbox.com' : 'https://drive.google.com'
  const config: RemoteConfig = { host: kind, origin, path: folder, client }
  const remote = remoteFor(config, token, fetchFn)
  return { config, remote, info: await remote.info() }
}

/** Where to make a token for this repository, and what to give it. */
export function tokenHelp(config: { host: GitHostKind; origin: string }): {
  url: string
  steps: string
} {
  switch (config.host) {
    case 'github':
      return {
        url: `${config.origin}/settings/personal-access-tokens/new`,
        steps:
          'Create a fine-grained token. Under Repository access choose “Only select repositories” and pick the repository. Under Permissions set Contents to “Read and write”.',
      }
    case 'gitlab':
      return {
        url: `${config.origin}/-/user_settings/personal_access_tokens`,
        steps:
          'Add a token with the “api” scope (GitLab needs it to commit through the API). A project access token with the Developer role and the “api” scope limits it to this one project.',
      }
    case 'forgejo':
      return {
        url: `${config.origin}/user/settings/applications`,
        steps:
          'Generate a token with “repository” set to “Read and write”. Leave the other permissions off.',
      }
  }
}

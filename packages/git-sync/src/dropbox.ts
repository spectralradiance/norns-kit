import { driveFailure, eachOf, exactText, listingId, type Listing } from './drive.ts'
import type { Fetch } from './http.ts'
import { driveRequests, type OAuthClient } from './oauth.ts'
import { ConflictError, NotFoundError, type Remote } from './remote.ts'

export interface DropboxOptions {
  client: OAuthClient
  /** The refresh token a sign-in ended with. */
  token: string
  /** The app's folder inside the ones Dropbox gives it, such as "Verdandi". */
  folder: string
  fetch?: Fetch
}

const API = 'https://api.dropboxapi.com/2'
const CONTENT = 'https://content.dropboxapi.com/2'
const BLOCK = 4 * 1024 * 1024
/** Dropbox lets only one write change a folder at a time; more than a few wait on each other. */
const UPLOADS = 4

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))

/** Dropbox's checksum: SHA-256 of the SHA-256 of each 4 MB block. */
export async function dropboxHash(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const count = Math.ceil(bytes.length / BLOCK)
  const hashes = new Uint8Array(count * 32)
  for (let i = 0; i < count; i++)
    hashes.set(await sha256(bytes.slice(i * BLOCK, (i + 1) * BLOCK)), i * 32)
  return hex(await sha256(hashes))
}

/** A header holds only ASCII, so other characters are written as \uXXXX. */
const headerJson = (value: unknown) =>
  JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )

interface Entry {
  '.tag': 'file' | 'folder' | 'deleted'
  name: string
  path_lower: string
  rev: string
  content_hash: string
}

/**
 * A folder in the user's Dropbox (https://www.dropbox.com/developers/documentation/http).
 * Each write names the version it replaces, so Dropbox itself refuses one that lost a race.
 */
export function dropbox(options: DropboxOptions): Remote {
  const root = `/${options.folder}`
  const request = driveRequests('dropbox', options.client, options.token, options.fetch)
  /** The files of the latest listing, and which listing that was. */
  let latest: { id: string | null; files: Listing } = { id: null, files: new Map() }

  async function fail(res: Response): Promise<Error> {
    const text = await res.text()
    let summary = text
    try {
      summary = (JSON.parse(text) as { error_summary?: string }).error_summary ?? text
    } catch {
      // Plain text.
    }
    if (res.status === 409) {
      if (/not_found/.test(summary)) return new NotFoundError(`Dropbox: ${summary}`)
      if (/conflict/.test(summary)) return new ConflictError('Someone changed the files first.')
      if (/insufficient_space/.test(summary)) return new Error('Your Dropbox is full.')
    }
    return driveFailure('Dropbox', res.status, summary)
  }

  async function call<T>(route: string, args: unknown, signal?: AbortSignal): Promise<T> {
    const res = await request(`${API}/${route}`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    })
    if (!res.ok) throw await fail(res)
    return (await res.json()) as T
  }

  async function list(signal?: AbortSignal): Promise<Listing> {
    interface Page {
      entries: Entry[]
      cursor: string
      has_more: boolean
    }
    const entries: Entry[] = []
    try {
      let page = await call<Page>(
        'files/list_folder',
        { path: root, recursive: true, limit: 2000 },
        signal,
      )
      entries.push(...page.entries)
      while (page.has_more) {
        page = await call<Page>('files/list_folder/continue', { cursor: page.cursor }, signal)
        entries.push(...page.entries)
      }
    } catch (e) {
      if (e instanceof NotFoundError) return new Map()
      throw e
    }
    // Only an entry's own name is sure to have the right capitals, so paths are built from those.
    const names = new Map(entries.map((e) => [e.path_lower, e.name]))
    const prefix = root.toLowerCase()
    const files: Listing = new Map()
    for (const e of entries) {
      if (e['.tag'] !== 'file') continue
      let at = prefix
      const path = e.path_lower
        .slice(prefix.length + 1)
        .split('/')
        .map((part) => names.get((at += `/${part}`)) ?? part)
      files.set(path.join('/'), { hash: e.content_hash, ref: e.rev })
    }
    return files
  }

  async function download(rev: string, signal?: AbortSignal) {
    const res = await request(`${CONTENT}/files/download`, {
      method: 'POST',
      signal,
      headers: { 'Dropbox-API-Arg': headerJson({ path: `rev:${rev}` }) },
    })
    if (!res.ok) throw await fail(res)
    return exactText(res)
  }

  async function head(_branch: string, signal?: AbortSignal) {
    const files = await list(signal)
    latest = { id: await listingId(files), files }
    return latest.id
  }

  return {
    host: 'dropbox',
    fileId: dropboxHash,
    head,

    async info(signal) {
      const res = await request(`${API}/users/get_current_account`, { method: 'POST', signal })
      if (!res.ok) throw await fail(res)
      const { email } = (await res.json()) as { email: string }
      return {
        host: 'dropbox',
        name: `Dropbox (${email})`,
        webUrl: 'https://www.dropbox.com/home/Apps',
        defaultBranch: 'main',
        canPush: true,
        isPrivate: true,
      }
    },

    async tree(commit, signal) {
      if (latest.id !== commit && (await head('', signal)) !== commit)
        throw new ConflictError('The files changed while syncing.')
      return new Map([...latest.files].map(([path, file]) => [path, file.hash]))
    },

    async readBlob(hash, signal, path) {
      const now = [...latest.files.values()].find((file) => file.hash === hash)
      if (now) return download(now.ref, signal)
      // An earlier version: Dropbox keeps them for 30 days or more.
      if (path) {
        const { entries } = await call<{ entries: Entry[] }>(
          'files/list_revisions',
          { path: `${root}/${path}`, limit: 100 },
          signal,
        )
        const then = entries.find((entry) => entry.content_hash === hash)
        if (then) return download(then.rev, signal)
      }
      throw new NotFoundError('Dropbox no longer has that version.')
    },

    async commit({ parent, changes }, signal) {
      if (latest.id !== parent) throw new ConflictError('The files changed while syncing.')
      const files: Listing = new Map(latest.files)
      // Deletions first, so a file renamed only in its capitals isn't in its own way.
      await eachOf(
        changes.filter((c) => c.content === null),
        UPLOADS,
        async ({ path }) => {
          const old = files.get(path)
          if (!old) return
          await call('files/delete_v2', { path: `${root}/${path}`, parent_rev: old.ref }, signal)
          files.delete(path)
        },
      )
      await eachOf(
        changes.filter((c) => c.content !== null),
        UPLOADS,
        async ({ path, content }) => {
          const old = files.get(path)
          const res = await request(`${CONTENT}/files/upload`, {
            method: 'POST',
            signal,
            headers: {
              'Content-Type': 'application/octet-stream',
              'Dropbox-API-Arg': headerJson({
                path: `${root}/${path}`,
                mode: old ? { '.tag': 'update', update: old.ref } : 'add',
                autorename: false,
                strict_conflict: true,
                mute: true,
              }),
            },
            body: new TextEncoder().encode(content!),
          })
          if (!res.ok) throw await fail(res)
          const saved = (await res.json()) as Entry
          files.set(path, { hash: saved.content_hash, ref: saved.rev })
        },
      )
      latest = { id: await listingId(files), files }
      return latest.id ?? 'empty'
    },
  }
}

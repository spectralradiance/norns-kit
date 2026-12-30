import { driveFailure, eachOf, exactText, listingId, type Listing } from './drive.ts'
import type { Fetch } from './http.ts'
import { md5 } from './md5.ts'
import { driveRequests, type OAuthClient } from './oauth.ts'
import { ConflictError, NotFoundError, type Remote } from './remote.ts'

export interface GoogleDriveOptions {
  client: OAuthClient
  /** The refresh token a sign-in ended with. */
  token: string
  /** The app's folder in My Drive, such as "Verdandi". The user may rename or move it. */
  folder: string
  fetch?: Fetch
}

const API = 'https://www.googleapis.com/drive/v3/files'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files'
const FOLDER = 'application/vnd.google-apps.folder'
const FIELDS = 'id,name,mimeType,parents,md5Checksum,createdTime,appProperties'
const UPLOADS = 4

interface Item {
  id: string
  name: string
  mimeType: string
  parents?: string[]
  md5Checksum?: string
  createdTime: string
  appProperties?: Record<string, string>
}

interface Listed {
  files: Listing
  /** Folder path → its ID; "" is the app's own folder, missing until it's made. */
  folders: Map<string, string>
}

/** Oldest first, the same on every device, so that all of them settle on the same one of two. */
const byAge = (a: Item, b: Item) =>
  a.createdTime.localeCompare(b.createdTime) || a.id.localeCompare(b.id)

/**
 * A folder in the user's Google Drive (https://developers.google.com/workspace/drive/api).
 * The app may see only files it made. Drive has no "only if unchanged" option for writes, so
 * each file is checked just before it's written; Drive also keeps its earlier versions.
 */
export function googleDrive(options: GoogleDriveOptions): Remote {
  const request = driveRequests('googledrive', options.client, options.token, options.fetch)
  let latest: { id: string | null } & Listed = { id: null, files: new Map(), folders: new Map() }

  async function ask<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await request(url, init)
    if (res.ok) return (await res.json()) as T
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
    const message = body.error?.message ?? res.statusText
    if (/storageQuotaExceeded|storage quota/i.test(message))
      throw new Error('Your Google Drive is full.')
    throw driveFailure('Google Drive', res.status, message)
  }

  const send = <T>(url: string, method: string, body: unknown, signal?: AbortSignal) =>
    ask<T>(url, {
      method,
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

  async function list(signal?: AbortSignal): Promise<Listed> {
    const items: Item[] = []
    let page: string | undefined
    do {
      const url = new URL(API)
      url.search = new URLSearchParams({
        q: 'trashed = false',
        pageSize: '1000',
        fields: `nextPageToken,files(${FIELDS})`,
        ...(page ? { pageToken: page } : {}),
      }).toString()
      const got = await ask<{ files: Item[]; nextPageToken?: string }>(url.href, { signal })
      items.push(...got.files)
      page = got.nextPageToken
    } while (page)

    const inside = new Map<string, Item[]>()
    for (const item of items)
      for (const parent of item.parents ?? [])
        inside.set(parent, [...(inside.get(parent) ?? []), item])
    const files: Listing = new Map()
    const folders = new Map<string, string>()
    // Two devices can each make the same folder at once; their contents count as one folder's.
    const walk = (folder: Item, path: string) => {
      if (!folders.has(path)) folders.set(path, folder.id)
      for (const item of (inside.get(folder.id) ?? []).toSorted(byAge)) {
        if (item.name.includes('/')) continue
        const at = path ? `${path}/${item.name}` : item.name
        if (item.mimeType === FOLDER) walk(item, at)
        else if (item.md5Checksum && !files.has(at))
          files.set(at, { hash: item.md5Checksum, ref: item.id })
      }
    }
    for (const item of items.toSorted(byAge))
      if (item.appProperties?.nornFolder === options.folder) walk(item, '')
    return { files, folders }
  }

  async function head(_branch: string, signal?: AbortSignal) {
    const listed = await list(signal)
    latest = { id: await listingId(listed.files), ...listed }
    return latest.id
  }

  /** Throws unless the file is still the version this sync read. */
  async function check(id: string, hash: string, signal?: AbortSignal) {
    const now = await ask<{ md5Checksum?: string; trashed?: boolean }>(
      `${API}/${id}?fields=md5Checksum,trashed`,
      { signal },
    )
    if (now.trashed || now.md5Checksum !== hash)
      throw new ConflictError('Someone changed the files first.')
  }

  const trash = (id: string, signal?: AbortSignal) =>
    send(`${API}/${id}?fields=id`, 'PATCH', { trashed: true }, signal)

  async function create(name: string, parent: string, content: string, signal?: AbortSignal) {
    const boundary = `norn-${crypto.randomUUID()}`
    const metadata = JSON.stringify({ name, parents: [parent] })
    return ask<Item>(`${UPLOAD}?uploadType=multipart&fields=${FIELDS}`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: new TextEncoder().encode(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
          `--${boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`,
      ),
    })
  }

  return {
    host: 'googledrive',
    fileId: async (text) => md5(text),
    head,

    async info(signal) {
      const { user } = await ask<{ user: { emailAddress?: string; displayName?: string } }>(
        'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)',
        { signal },
      )
      return {
        host: 'googledrive',
        name: `Google Drive (${user.emailAddress ?? user.displayName ?? 'your account'})`,
        webUrl: 'https://drive.google.com/drive/my-drive',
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
      const read = async (url: string) => {
        const res = await request(url, { signal })
        if (!res.ok) throw driveFailure('Google Drive', res.status, res.statusText)
        return exactText(res)
      }
      const now = [...latest.files.values()].find((file) => file.hash === hash)
      if (now) {
        const text = await read(`${API}/${now.ref}?alt=media`)
        // Unlike a Git blob, a file can change between the listing and this.
        if (md5(text) === hash || text.includes('\ufffd')) return text
        throw new ConflictError('The files changed while syncing.')
      }
      const file = path ? latest.files.get(path) : undefined
      if (file) {
        // Drive keeps earlier versions for 30 days.
        const { revisions } = await ask<{ revisions: { id: string; md5Checksum?: string }[] }>(
          `${API}/${file.ref}/revisions?pageSize=1000&fields=revisions(id,md5Checksum)`,
          { signal },
        )
        const then = revisions.find((revision) => revision.md5Checksum === hash)
        if (then) return read(`${API}/${file.ref}/revisions/${then.id}?alt=media`)
      }
      throw new NotFoundError('Google Drive no longer has that version.')
    },

    async commit({ parent, changes }, signal) {
      if (latest.id !== parent) throw new ConflictError('The files changed while syncing.')
      const files: Listing = new Map(latest.files)
      const folders = new Map(latest.folders)
      const folderFor = async (path: string): Promise<string> => {
        const known = folders.get(path)
        if (known) return known
        const slash = path.lastIndexOf('/')
        const made = await send<Item>(
          `${API}?fields=id`,
          'POST',
          path
            ? {
                name: path.slice(slash + 1),
                mimeType: FOLDER,
                parents: [await folderFor(path.slice(0, Math.max(slash, 0)))],
              }
            : {
                name: options.folder,
                mimeType: FOLDER,
                appProperties: { nornFolder: options.folder },
              },
          signal,
        )
        folders.set(path, made.id)
        return made.id
      }

      const added = changes.filter((c) => c.content !== null && !files.has(c.path))
      // One at a time, so no folder is made twice.
      const parents = new Map<string, string>()
      for (const { path } of added)
        parents.set(path, await folderFor(path.slice(0, Math.max(path.lastIndexOf('/'), 0))))

      const mine = new Map<string, string>()
      await eachOf(changes, UPLOADS, async ({ path, content }) => {
        const old = files.get(path)
        if (content === null) {
          if (!old) return
          await check(old.ref, old.hash, signal)
          await trash(old.ref, signal)
          files.delete(path)
        } else if (old) {
          await check(old.ref, old.hash, signal)
          const saved = await ask<Item>(`${UPLOAD}/${old.ref}?uploadType=media&fields=${FIELDS}`, {
            method: 'PATCH',
            signal,
            headers: { 'Content-Type': 'text/plain; charset=UTF-8' },
            body: new TextEncoder().encode(content),
          })
          files.set(path, { hash: saved.md5Checksum!, ref: old.ref })
        } else {
          const name = path.slice(path.lastIndexOf('/') + 1)
          const saved = await create(name, parents.get(path)!, content, signal)
          mine.set(path, saved.id)
          files.set(path, { hash: saved.md5Checksum!, ref: saved.id })
        }
      })

      // Drive allows two files of one name. If another device made one first, this one goes,
      // and the next try merges the two texts.
      if (mine.size) {
        const now = await list(signal)
        const late = [...mine].filter(([path, id]) => {
          const kept = now.files.get(path)
          return kept !== undefined && kept.ref !== id
        })
        for (const [, id] of late) await trash(id, signal)
        if (late.length) throw new ConflictError('Someone added the same file first.')
        for (const [path, id] of now.folders) folders.set(path, id)
      }
      latest = { id: await listingId(files), files, folders }
      return latest.id ?? 'empty'
    },
  }
}

import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'

import { connectDrive } from './connect.ts'
import { dropboxHash } from './dropbox.ts'
import type { Fetch } from './http.ts'
import { signInThroughBrowser } from './loopback.ts'
import { md5 } from './md5.ts'
import { textMerge } from './mergeText.ts'
import { startSignIn } from './oauth.ts'
import { EMPTY_BASE, sync, type SyncBase } from './sync.ts'

// Stand-ins for the two drives, keeping to what their documentation says of these calls.

const client = { id: 'app' }
const reply = (body: unknown, status = 200, headers?: Record<string, string>) =>
  Response.json(body, { status, headers })

interface Fake {
  fetch: Fetch
  /** Every file's text, by path in the app's folder. */
  files(): Record<string, string>
  /** An edit made on the drive itself. */
  put(path: string, text: string): void
  remove(path: string): void
  /** Forgets all but the current versions. */
  forget(): void
  /** Runs once, just before the next write lands. */
  before: (() => Promise<unknown>) | null
  /** Answers the next API call instead of the drive. */
  next: Response | null
  tokens: number
}

const bodyText = (body: unknown) =>
  body instanceof Uint8Array ? new TextDecoder().decode(body) : String(body)

function fakeDropbox(): Fake {
  type Version = { rev: string; content_hash: string; text: string }
  const store = new Map<string, { path: string; versions: Version[]; deleted: boolean }>()
  let count = 0
  const hash = (text: string) => {
    const block = createHash('sha256').update(text).digest()
    return createHash('sha256')
      .update(text ? block : '')
      .digest('hex')
  }
  const write = (path: string, text: string) => {
    const file = store.get(path.toLowerCase()) ?? { path, versions: [], deleted: false }
    file.versions.unshift({ rev: `rev${++count}`, content_hash: hash(text), text })
    file.deleted = false
    store.set(path.toLowerCase(), file)
    return file
  }
  const entry = (path: string, v: Version) => ({
    '.tag': 'file',
    name: path.split('/').at(-1),
    path_lower: path.toLowerCase(),
    rev: v.rev,
    content_hash: v.content_hash,
  })
  const live = () => [...store.values()].filter((file) => !file.deleted)
  const conflict = (summary: string) => reply({ error_summary: summary }, 409)

  const fake: Fake = {
    before: null,
    next: null,
    tokens: 0,
    files: () =>
      Object.fromEntries(
        live().map((f) => [f.path.slice('/Verdandi/'.length), f.versions[0]!.text]),
      ),
    put: (path, text) => void write(`/Verdandi/${path}`, text),
    remove: (path) => {
      store.get(`/verdandi/${path.toLowerCase()}`)!.deleted = true
    },
    forget: () => store.forEach((file) => file.versions.splice(1)),
    async fetch(input, init) {
      const url = String(input)
      if (url.endsWith('/oauth2/token')) {
        fake.tokens++
        return reply({ access_token: `access${fake.tokens}`, expires_in: 14400 })
      }
      const headers = new Headers(init?.headers)
      expect(headers.get('authorization')).toMatch(/^Bearer access\d+$/)
      if (fake.next) {
        const answer = fake.next
        fake.next = null
        return answer
      }
      const route = url.replace(/^https:\/\/\w+\.dropboxapi\.com\/2\//, '')
      const args = JSON.parse(headers.get('dropbox-api-arg') ?? (init?.body as string) ?? 'null')
      if (route === 'users/get_current_account') return reply({ email: 'me@example.test' })
      if (route === 'files/list_folder') {
        const under = live().filter((f) =>
          f.path.toLowerCase().startsWith(`${args.path.toLowerCase()}/`),
        )
        if (!under.length) return conflict('path/not_found/..')
        const folders = new Map<string, string>()
        for (const f of under) {
          const parts = f.path.split('/')
          for (let i = 2; i < parts.length; i++)
            folders.set(parts.slice(0, i).join('/').toLowerCase(), parts[i - 1]!)
        }
        return reply({
          entries: [
            ...[...folders].map(([path_lower, name]) => ({ '.tag': 'folder', name, path_lower })),
            ...under.map((f) => entry(f.path, f.versions[0]!)),
          ],
          cursor: 'c',
          has_more: false,
        })
      }
      if (route === 'files/list_revisions')
        return reply({
          entries: store.get(args.path.toLowerCase())?.versions.map((v) => entry(args.path, v)),
        })
      if (route === 'files/download') {
        const rev = args.path.slice(4)
        const found = [...store.values()].flatMap((f) => f.versions).find((v) => v.rev === rev)
        return found ? new Response(found.text) : conflict('path/not_found/')
      }
      const hook = fake.before
      fake.before = null
      await hook?.()
      const now = store.get(args.path.toLowerCase())
      if (route === 'files/delete_v2') {
        if (now?.versions[0]!.rev !== args.parent_rev) return conflict('path_write/conflict/file/')
        now!.deleted = true
        return reply({})
      }
      if (route === 'files/upload') {
        const isNew = !now || now.deleted
        if (args.mode === 'add' ? !isNew : isNew || now.versions[0]!.rev !== args.mode.update)
          return conflict('path/conflict/file/')
        const file = write(args.path, bodyText(init?.body))
        return reply(entry(file.path, file.versions[0]!))
      }
      throw new Error(`Unexpected ${route}`)
    },
  }
  return fake
}

function fakeDrive(): Fake {
  interface Item {
    id: string
    name: string
    mimeType: string
    parents: string[]
    createdTime: string
    appProperties?: Record<string, string>
    trashed: boolean
    versions: string[]
  }
  const items: Item[] = []
  const FOLDER = 'application/vnd.google-apps.folder'
  const hash = (text: string) => createHash('md5').update(text).digest('hex')
  const make = (meta: Partial<Item>, text?: string) => {
    const n = items.length + 1
    const item: Item = {
      id: `id${n}`,
      name: '',
      mimeType: 'text/plain',
      parents: ['my-drive'],
      createdTime: new Date(n * 1000).toISOString(),
      trashed: false,
      versions: text === undefined ? [] : [text],
      ...meta,
    }
    items.push(item)
    return item
  }
  const show = (i: Item) => ({
    ...i,
    versions: undefined,
    md5Checksum: i.versions.length ? hash(i.versions[0]!) : undefined,
  })
  const pathOf = (i: Item): string => {
    const parent = items.find((p) => p.id === i.parents[0])
    return parent?.appProperties ? i.name : `${pathOf(parent!)}/${i.name}`
  }
  const live = () => items.filter((i) => !i.trashed && i.mimeType !== FOLDER)
  const at = (path: string) => live().find((i) => pathOf(i) === path)

  const fake: Fake = {
    before: null,
    next: null,
    tokens: 0,
    files: () => Object.fromEntries(live().map((i) => [pathOf(i), i.versions[0]!])),
    put: (path, text) => {
      const known = at(path)
      if (known) return void known.versions.unshift(text)
      const parts = path.split('/')
      const folder = items.find((i) => i.name === parts.at(-2) && i.mimeType === FOLDER)
      make({ name: parts.at(-1)!, parents: [folder!.id] }, text)
    },
    remove: (path) => {
      at(path)!.trashed = true
    },
    forget: () => items.forEach((i) => i.versions.splice(1)),
    async fetch(input, init) {
      const url = new URL(String(input))
      if (url.hostname === 'oauth2.googleapis.com') {
        fake.tokens++
        return reply({ access_token: `access${fake.tokens}`, expires_in: 3600 })
      }
      const headers = new Headers(init?.headers)
      expect(headers.get('authorization')).toMatch(/^Bearer access\d+$/)
      if (fake.next) {
        const answer = fake.next
        fake.next = null
        return answer
      }
      if (url.pathname.endsWith('/about')) return reply({ user: { emailAddress: 'me@x.test' } })
      const method = init?.method ?? 'GET'
      const [id, sub, revision] = url.pathname.split('/files')[1]!.split('/').slice(1)
      if (method === 'GET') {
        if (!id) return reply({ files: items.filter((i) => !i.trashed).map(show) })
        const item = items.find((i) => i.id === id)!
        if (sub && !revision)
          return reply({
            revisions: item.versions.map((v, i) => ({ id: `${i}`, md5Checksum: hash(v) })),
          })
        if (url.searchParams.get('alt') === 'media')
          return new Response(item.versions[Number(revision ?? 0)])
        return reply(show(item))
      }
      const body = bodyText(init?.body)
      if (method === 'POST' && !url.pathname.startsWith('/upload'))
        return reply(show(make(JSON.parse(body))))
      const hook = fake.before
      fake.before = null
      await hook?.()
      if (method === 'POST') {
        const boundary = headers.get('content-type')!.split('boundary=')[1]!
        const [, meta, media] = body.split(`--${boundary}`)
        const part = (text: string) => text.slice(text.indexOf('\r\n\r\n') + 4, -2)
        return reply(show(make(JSON.parse(part(meta!)), part(media!))))
      }
      const item = items.find((i) => i.id === id)!
      if (url.pathname.startsWith('/upload')) item.versions.unshift(body)
      else Object.assign(item, JSON.parse(body))
      return reply(show(item))
    },
  }
  return fake
}

describe.each([
  ['dropbox', fakeDropbox],
  ['googledrive', fakeDrive],
] as const)('%s', (kind, makeFake) => {
  let fake: Fake
  beforeEach(() => {
    fake = makeFake()
  })

  /** A device with its own files, connected to the drive. */
  function device(start: Record<string, string> = {}) {
    const files = new Map(Object.entries(start))
    let base: SyncBase = EMPTY_BASE
    return {
      files,
      async sync() {
        // Each sync as after a restart: nothing remembered but the base.
        const { remote } = await connectDrive(kind, client, 'refresh', 'Verdandi', fake.fetch)
        const result = await sync({
          remote,
          branch: 'main',
          base,
          include: () => true,
          merge: textMerge,
          message: '',
          local: {
            read: async () => new Map(files),
            apply: async (changes) => {
              for (const { path, content } of changes)
                if (content === null) files.delete(path)
                else files.set(path, content)
            },
          },
        })
        base = JSON.parse(JSON.stringify(result.base)) as SyncBase
        return result
      },
    }
  }

  const DOC = 'one\n\ntwo\n\nthree\n'

  it('sends files to an empty drive, and another device gets them', async () => {
    const desk = device({ 'Essays/Ægir – 海.md': DOC, 'Essays/Deep/empty.md': '' })
    await desk.sync()
    expect(fake.files()).toEqual(Object.fromEntries(desk.files))
    const phone = device()
    const { pulled } = await phone.sync()
    expect(pulled).toHaveLength(2)
    expect(phone.files).toEqual(desk.files)
    // Nothing changed: nothing to do.
    expect(await desk.sync()).toMatchObject({ pulled: [], pushed: [], merged: [] })
  })

  it('merges edits made in two places, and passes on deletions', async () => {
    const desk = device({ 'E/a.md': DOC, 'E/b.md': 'b\n' })
    const phone = device()
    await desk.sync()
    await phone.sync()
    desk.files.set('E/a.md', DOC.replace('one', 'ONE'))
    phone.files.set('E/a.md', DOC.replace('three', 'THREE'))
    phone.files.delete('E/b.md')
    await desk.sync()
    const { merged } = await phone.sync()
    expect(merged).toEqual([{ path: 'E/a.md', conflicts: [] }])
    await desk.sync()
    expect(fake.files()).toEqual({ 'E/a.md': 'ONE\n\ntwo\n\nTHREE\n' })
    expect(Object.fromEntries(desk.files)).toEqual(fake.files())
  })

  it('takes an edit made on the drive itself', async () => {
    const desk = device({ 'E/a.md': DOC })
    await desk.sync()
    fake.put('E/a.md', '\ufeffchanged\n')
    await desk.sync()
    expect(desk.files.get('E/a.md')).toBe('\ufeffchanged\n')
    expect((await desk.sync()).pushed).toEqual([])
  })

  it('merges when an edit lands between reading and writing', async () => {
    const desk = device({ 'E/a.md': DOC })
    await desk.sync()
    desk.files.set('E/a.md', DOC.replace('one', 'ONE'))
    // Drive is checked as each write starts, so there the edit has to come before the check.
    if (kind === 'dropbox') fake.before = async () => fake.put('E/a.md', DOC.replace('three', '3'))
    else fake.put('E/a.md', DOC.replace('three', '3'))
    await desk.sync()
    expect(fake.files()['E/a.md']).toBe('ONE\n\ntwo\n\n3\n')
    expect(desk.files.get('E/a.md')).toBe('ONE\n\ntwo\n\n3\n')
  })

  it('merges a file two devices add at the same moment', async () => {
    const desk = device({ 'E/a.md': DOC })
    const phone = device()
    await desk.sync()
    await phone.sync()
    desk.files.set('E/new.md', 'desk\n')
    phone.files.set('E/new.md', 'phone\n')
    fake.before = () => phone.sync()
    const { merged } = await desk.sync()
    expect(merged).toMatchObject([{ path: 'E/new.md', conflicts: [{ theirs: 'phone\n' }] }])
    expect(fake.files()['E/new.md']).toBe('desk\n')
    await phone.sync()
    expect(phone.files.get('E/new.md')).toBe('desk\n')
  })

  it('keeps both texts to review when the drive has forgotten the version they share', async () => {
    const desk = device({ 'E/a.md': DOC })
    await desk.sync()
    fake.put('E/a.md', 'drive\n')
    fake.forget()
    desk.files.set('E/a.md', 'desk\n')
    const { merged } = await desk.sync()
    expect(merged).toMatchObject([{ conflicts: [{ ours: 'desk\n', theirs: 'drive\n' }] }])
  })

  it('stops, and deletes nothing here, when the folder has been emptied', async () => {
    const desk = device({ 'E/a.md': DOC })
    await desk.sync()
    fake.remove('E/a.md')
    await expect(desk.sync()).rejects.toThrow('empty or gone')
    expect(desk.files.size).toBe(1)
  })

  it('renews an ended access token, and waits when asked to slow down', async () => {
    const desk = device({ 'E/a.md': DOC })
    await desk.sync()
    fake.next = reply({}, 401)
    const before = fake.tokens
    await desk.sync()
    expect(fake.tokens).toBe(before + 2)
    fake.next = reply({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }, 403)
    if (kind === 'dropbox') fake.next = reply({}, 429, { 'Retry-After': '0.01' })
    await desk.sync()
  })
})

it('computes each drive’s checksum', async () => {
  for (const text of ['', 'a', 'é'.repeat(100), ...[55, 56, 63, 64, 65].map((n) => 'x'.repeat(n))])
    expect(md5(text)).toBe(createHash('md5').update(text).digest('hex'))
  const block = 4 * 1024 * 1024
  const long = 'x'.repeat(block + 5)
  const sha = (data: string | Buffer) => createHash('sha256').update(data).digest()
  expect(await dropboxHash(long)).toBe(
    sha(Buffer.concat([sha(long.slice(0, block)), sha(long.slice(block))])).toString('hex'),
  )
})

describe('signing in', () => {
  it('trades the pasted code for a lasting token, proving it began the sign-in', async () => {
    let sent = new URLSearchParams()
    const signIn = await startSignIn('dropbox', client, async (_, init) => {
      sent = init!.body as URLSearchParams
      return reply({ access_token: 'a', refresh_token: 'lasting' })
    })
    const url = new URL(signIn.url)
    expect(url.searchParams.has('redirect_uri')).toBe(false)
    expect(await signIn.finish(' code ')).toBe('lasting')
    const proof = createHash('sha256').update(sent.get('code_verifier')!).digest('base64url')
    expect(proof).toBe(url.searchParams.get('code_challenge'))
    expect(sent.get('code')).toBe('code')
  })

  it('says so when the code is wrong', async () => {
    const signIn = await startSignIn('dropbox', client, async () =>
      reply({ error: 'invalid_grant' }, 400),
    )
    await expect(signIn.finish('x')).rejects.toThrow('didn’t accept the code')
  })

  it('takes Google’s answer on this computer, and only the one it asked for', async () => {
    const result = await signInThroughBrowser({
      url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=app',
      app: 'Verdandi',
      open: async (opened) => {
        const { searchParams } = new URL(opened)
        const back = searchParams.get('redirect_uri')!
        expect(back).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/)
        expect((await fetch(`${back}?code=forged&state=guess`)).status).toBe(404)
        const page = await fetch(`${back}?code=real&state=${searchParams.get('state')}`)
        expect(await page.text()).toContain('go back to Verdandi')
      },
    })
    expect(result.code).toBe('real')
  })

  it('ends when the user says no, or never answers', async () => {
    const answer = (query: string) => (opened: string) => {
      const { searchParams } = new URL(opened)
      const back = `${searchParams.get('redirect_uri')}?state=${searchParams.get('state')}`
      return fetch(`${back}&${query}`)
    }
    const url = 'https://accounts.google.com/'
    await expect(
      signInThroughBrowser({ url, app: 'V', open: answer('error=access_denied') }),
    ).rejects.toThrow('canceled')
    await expect(
      signInThroughBrowser({ url, app: 'V', open: async () => {}, timeout: 20 }),
    ).rejects.toThrow('too long')
  })
})

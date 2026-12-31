import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LocalChangedError,
  SyncController,
  syncInBrowser,
  type SyncControllerOptions,
  type SyncSaved,
  type SyncStore,
} from './controller.ts'
import { MemoryRemote } from './memory.ts'
import { AuthError, type Remote } from './remote.ts'
import { sync } from './sync.ts'

interface Conflict {
  path: string
  theirs: string | null
}

/** Survives a restart, as a device's storage does. */
class MemoryStore implements SyncStore<Conflict> {
  saved: string | null = null
  token: string | null = null
  conflicts: Conflict[] = []
  load = async () => (this.saved ? (JSON.parse(this.saved) as SyncSaved) : null)
  save = async (saved: SyncSaved | null) => {
    this.saved = saved && JSON.stringify(saved)
  }
  loadToken = async () => this.token
  saveToken = async (token: string | null) => {
    this.token = token
  }
  loadConflicts = async () => this.conflicts
  saveConflicts = async (conflicts: Conflict[]) => {
    this.conflicts = conflicts
  }
}

function device(
  remote: Remote,
  files: Record<string, string> = {},
  options: Partial<SyncControllerOptions<Conflict>> = {},
) {
  const local = new Map(Object.entries(files))
  const store = new MemoryStore()
  const connection = async () => ({
    config: { host: 'github' as const, origin: 'https://github.com', path: 'me/library' },
    remote,
    info: await remote.info(),
  })
  const start = () =>
    new SyncController<Conflict>({
      store,
      hosts: { connect: connection, connectDrive: connection, remoteFor: () => remote },
      sync: (run) =>
        sync({
          ...run,
          include: () => true,
          message: 'Test',
          local: {
            read: async () => new Map(local),
            apply: async (changes) => {
              for (const { path, content } of changes)
                if (content === null) local.delete(path)
                else local.set(path, content)
            },
          },
          merge: ({ path, ours, theirs }) => ({ content: ours, conflicts: [{ path, theirs }] }),
        }),
      ...options,
    })
  return { local, store, start, controller: start() }
}

const state = (controller: SyncController<Conflict>) => controller.getSnapshot().status.state

let remote: MemoryRemote
beforeEach(() => {
  remote = new MemoryRemote()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Makes the next look at the repository wait, then answer or fail. */
function hold() {
  let resolve: () => void = () => {}
  let reject: (error: Error) => void = () => {}
  const answer = new Promise<void>((yes, no) => {
    resolve = yes
    reject = no
  })
  const real = remote.head.bind(remote)
  const head = vi
    .spyOn(remote, 'head')
    .mockImplementationOnce((branch) => answer.then(() => real(branch)))
  return { reached: () => vi.waitFor(() => expect(head).toHaveBeenCalled()), resolve, reject }
}

describe('SyncController', () => {
  it('connects, syncs, and carries on after a restart without sending anything again', async () => {
    const a = device(remote, { 'a.md': 'one' })
    await a.controller.connect('url', ' token ')
    expect(a.controller.getSnapshot()).toMatchObject({
      status: { state: 'idle', lastSynced: expect.any(String) },
      repo: { name: 'me/library', host: 'github' },
    })
    expect(a.store.token).toBe('token')
    expect(await remote.files()).toEqual({ 'a.md': 'one' })

    const again = a.start()
    expect(state(again)).toBe('off')
    await again.load()
    expect(state(again)).toBe('idle')
    await again.syncNow()
    expect(remote.commits.size).toBe(1)
  })

  it('stays disconnected when the token can’t be kept', async () => {
    const a = device(remote)
    a.store.saveToken = () => Promise.reject(new Error('No encryption here'))
    await expect(a.controller.connect('url', 'token')).rejects.toThrow('No encryption')
    expect(a.controller.connected).toBe(false)
    expect(a.store.saved).toBeNull()
  })

  it('keeps conflicts through disconnecting, connecting again and restarting', async () => {
    const a = device(remote, { 'a.md': 'mine' })
    await remote.push({ 'a.md': 'theirs' })
    await a.controller.connect('url', 'token')
    const kept = [{ path: 'a.md', theirs: 'theirs' }]
    expect(a.controller.getSnapshot().conflicts).toEqual(kept)

    await a.controller.disconnect()
    expect(a.store).toMatchObject({ saved: null, token: null })
    expect(a.controller.getSnapshot()).toEqual({
      status: { state: 'off' },
      repo: null,
      conflicts: kept,
    })
    await a.controller.connect('url', 'token')
    expect(a.controller.getSnapshot().conflicts).toEqual(kept)

    const again = a.start()
    await again.load()
    expect(again.getSnapshot().conflicts).toEqual(kept)
    await again.dismissConflicts((conflict) => conflict.path === 'a.md')
    expect(a.store.conflicts).toEqual([])
  })

  it('puts new conflicts first and drops the oldest', async () => {
    const a = device(remote, { a: '1', b: '1' }, { maxConflicts: 2 })
    a.store.conflicts = [
      { path: 'old', theirs: '' },
      { path: 'older', theirs: '' },
    ]
    await remote.push({ a: '2' })
    await a.controller.connect('url', 'token')
    expect(a.controller.getSnapshot().conflicts.map((c) => c.path)).toEqual(['a', 'old'])
  })

  it('stays off when a sync fails after disconnecting', async () => {
    const onFailed = vi.fn()
    const a = device(remote, { 'a.md': 'one' }, { onFailed })
    await a.controller.connect('url', 'token')
    for (const error of [
      new Error('boom'),
      new TypeError('fetch failed'),
      new LocalChangedError('changed'),
    ]) {
      const held = hold()
      const running = a.controller.syncNow()
      await held.reached()
      await a.controller.disconnect()
      held.reject(error)
      await running
      expect(a.controller.getSnapshot()).toMatchObject({ status: { state: 'off' }, repo: null })
      expect(a.store.saved).toBeNull()
      await a.controller.connect('url', 'token')
      vi.mocked(remote.head).mockRestore()
    }
    expect(onFailed).not.toHaveBeenCalled()
  })

  it('stays off when a sync finishes after disconnecting, but keeps what its merge left out', async () => {
    const onSynced = vi.fn()
    const a = device(remote, { 'a.md': 'one' }, { onSynced })
    await a.controller.connect('url', 'token')
    onSynced.mockClear()
    await remote.push({ 'a.md': 'theirs' })
    a.local.set('a.md', 'mine')
    const held = hold()
    const running = a.controller.syncNow()
    await held.reached()
    await a.controller.disconnect()
    held.resolve()
    await running
    expect(a.store).toMatchObject({ saved: null, conflicts: [{ path: 'a.md', theirs: 'theirs' }] })
    expect(state(a.controller)).toBe('off')
    // Its files were written, so the app still hears of them.
    expect(onSynced).toHaveBeenCalledTimes(1)
  })

  it('runs one sync at a time, and once more for calls made meanwhile', async () => {
    let running = 0
    let most = 0
    const run = vi.fn(async () => {
      most = Math.max(most, ++running)
      await new Promise((done) => setTimeout(done, 5))
      running--
      return { base: { commit: null, files: {} }, pulled: [], pushed: [], merged: [] }
    })
    const a = device(remote, {}, { sync: run })
    await a.controller.connect('url', 'token')
    run.mockClear()
    await Promise.all([a.controller.syncNow(), a.controller.syncNow(), a.controller.syncNow()])
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2))
    await new Promise((done) => setTimeout(done, 20))
    expect(run).toHaveBeenCalledTimes(2)
    expect(most).toBe(1)
  })

  it('waits for a pause after changes, and knows one is waiting', async () => {
    const a = device(remote, { 'a.md': 'one' }, { changeDelayMs: 3000 })
    a.controller.schedule()
    expect(a.controller.waiting).toBe(false)
    await a.controller.connect('url', 'token')
    vi.useFakeTimers()
    a.local.set('a.md', 'two')
    a.controller.schedule()
    await vi.advanceTimersByTimeAsync(2000)
    a.controller.schedule()
    await vi.advanceTimersByTimeAsync(2000)
    expect(await remote.files()).toEqual({ 'a.md': 'one' })
    expect(a.controller.waiting).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    vi.useRealTimers()
    await vi.waitFor(async () => expect(await remote.files()).toEqual({ 'a.md': 'two' }))
    expect(a.controller.waiting).toBe(false)
  })

  it('tries again shortly, without an error, when a file changed meanwhile', async () => {
    const onFailed = vi.fn()
    let changed = true
    const base = { commit: null, files: {} }
    const run = vi.fn(async () => {
      if (changed) throw new LocalChangedError('a.md changed')
      return { base, pulled: [], pushed: [], merged: [] }
    })
    const a = device(remote, {}, { sync: run, onFailed })
    vi.useFakeTimers()
    await a.controller.connect('url', 'token')
    expect(state(a.controller)).toBe('idle')
    changed = false
    await vi.advanceTimersByTimeAsync(2000)
    expect(run).toHaveBeenCalledTimes(2)
    expect(onFailed).not.toHaveBeenCalled()
  })

  it('tells being offline from a lost token, and still has the change to send', async () => {
    const onFailed = vi.fn()
    const a = device(remote, { 'a.md': 'one' }, { onFailed })
    await a.controller.connect('url', 'token')
    const { lastSynced } = a.controller.getSnapshot().status as { lastSynced: string }

    vi.spyOn(remote, 'head').mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await a.controller.syncNow()
    expect(a.controller.getSnapshot().status).toEqual({ state: 'offline', lastSynced })
    expect(a.controller.waiting).toBe(true)

    vi.spyOn(remote, 'head').mockRejectedValueOnce(new AuthError('Bad credentials'))
    await a.controller.syncNow()
    expect(a.controller.getSnapshot().status).toEqual({
      state: 'error',
      message: 'Bad credentials',
      needsReconnect: true,
      lastSynced,
    })
    expect(onFailed.mock.calls.map(([, offline]) => offline as boolean)).toEqual([true, false])

    await a.controller.syncNow()
    expect(state(a.controller)).toBe('idle')
    expect(a.controller.waiting).toBe(false)
  })

  it('reports how far a long download is, only when asked to', async () => {
    await remote.push({ a: '1', b: '2', c: '3' })
    for (const [progressFrom, seen] of [
      [3, true],
      [4, false],
      [undefined, false],
    ] as const) {
      const a = device(remote, {}, { progressFrom })
      const counts: number[] = []
      a.controller.subscribe(() => {
        const { status } = a.controller.getSnapshot()
        if (status.state === 'syncing' && status.files) counts.push(status.files.done)
      })
      await a.controller.connect('url', 'token')
      expect(counts).toEqual(seen ? [0, 1, 2, 3] : [])
    }
  })
})

describe('syncInBrowser', () => {
  it('syncs on launch, on coming back, on leaving with a change, and every five minutes', async () => {
    vi.useFakeTimers()
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    const win = new EventTarget()
    vi.stubGlobal('document', page)
    vi.stubGlobal('window', win)
    const run = vi.fn(async () => ({
      base: { commit: null, files: {} },
      pulled: [],
      pushed: [],
      merged: [],
    }))
    const a = device(remote, {}, { sync: run, changeDelayMs: 10 * 60_000 })
    await a.controller.connect('url', 'token')
    /** How many syncs doing this starts. */
    const syncs = async (act: () => unknown) => {
      run.mockClear()
      await act()
      await vi.advanceTimersByTimeAsync(0)
      return run.mock.calls.length
    }
    const show = (visibilityState: string) => {
      page.visibilityState = visibilityState
      page.dispatchEvent(new Event('visibilitychange'))
    }
    expect(await syncs(() => syncInBrowser(a.controller))).toBe(1)
    expect(await syncs(() => win.dispatchEvent(new Event('focus')))).toBe(0)
    expect(await syncs(() => win.dispatchEvent(new Event('online')))).toBe(1)
    expect(await syncs(() => vi.advanceTimersByTimeAsync(5 * 60_000))).toBe(1)

    expect(await syncs(() => show('hidden'))).toBe(0)
    expect(await syncs(() => vi.advanceTimersByTimeAsync(5 * 60_000))).toBe(0)
    expect(await syncs(() => show('visible'))).toBe(1)
    a.controller.schedule()
    expect(await syncs(() => show('hidden'))).toBe(1)

    await a.controller.disconnect()
    expect(await syncs(() => show('visible'))).toBe(0)
    expect(await syncs(() => vi.advanceTimersByTimeAsync(5 * 60_000))).toBe(0)
  })
})

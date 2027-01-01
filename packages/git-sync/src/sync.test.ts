import { describe, expect, it, vi } from 'vitest'
import { MemoryRemote } from './memory.ts'
import { ConflictError, SyncError } from './remote.ts'
import { EMPTY_BASE, sync, type LocalFiles, type Merge, type SyncBase } from './sync.ts'

/** One device: its files and what it last synced. */
class Device implements LocalFiles {
  files = new Map<string, string>()
  base: SyncBase = EMPTY_BASE
  constructor(initial: Record<string, string> = {}) {
    this.files = new Map(Object.entries(initial))
  }
  async read() {
    return new Map(this.files)
  }
  async apply(changes: { path: string; content: string | null }[]) {
    for (const c of changes)
      if (c.content === null) this.files.delete(c.path)
      else this.files.set(c.path, c.content)
  }
}

/** Keeps both versions, joined, and reports a conflict. */
const joinMerge: Merge<string> = ({ path, ours, theirs }) => ({
  content: [ours, theirs].filter((x) => x !== null).join('|'),
  conflicts: [path],
})

const include = (p: string) => p.startsWith('items/')

async function run(remote: MemoryRemote, device: Device, merge: Merge<string> = joinMerge) {
  const result = await sync({
    remote,
    branch: 'main',
    local: device,
    base: device.base,
    include,
    merge,
    message: 'Sync',
  })
  device.base = result.base
  return result
}

describe('sync', () => {
  it('pushes a new library to an empty repository, then has nothing to do', async () => {
    const remote = new MemoryRemote()
    const a = new Device({ 'items/1.json': 'one', 'items/2.json': 'two' })
    const first = await run(remote, a)
    expect(first.pushed.toSorted()).toEqual(['items/1.json', 'items/2.json'])
    expect(await remote.files()).toEqual({ 'items/1.json': 'one', 'items/2.json': 'two' })

    const again = await run(remote, a)
    expect(again).toMatchObject({ pulled: [], pushed: [], merged: [] })
    expect(remote.commits.size).toBe(1)
  })

  it('brings a second device up to date and carries edits both ways', async () => {
    const remote = new MemoryRemote()
    const a = new Device({ 'items/1.json': 'one' })
    const b = new Device()
    await run(remote, a)
    expect((await run(remote, b)).pulled).toEqual(['items/1.json'])
    expect(b.files.get('items/1.json')).toBe('one')

    b.files.set('items/2.json', 'two')
    b.files.delete('items/1.json')
    await run(remote, b)
    const back = await run(remote, a)
    expect(back.pulled.toSorted()).toEqual(['items/1.json', 'items/2.json'])
    expect(Object.fromEntries(a.files)).toEqual({ 'items/2.json': 'two' })
  })

  it('merges a file changed on both sides and pushes the result', async () => {
    const remote = new MemoryRemote()
    const a = new Device({ 'items/1.json': 'v1' })
    const b = new Device()
    await run(remote, a)
    await run(remote, b)
    a.files.set('items/1.json', 'a-edit')
    b.files.set('items/1.json', 'b-edit')
    await run(remote, a)

    let seenBase: string | null = 'unset'
    const result = await run(remote, b, (input) => {
      seenBase = input.base
      return joinMerge(input)
    })
    expect(seenBase).toBe('v1')
    expect(result.merged).toEqual([{ path: 'items/1.json', conflicts: ['items/1.json'] }])
    expect(b.files.get('items/1.json')).toBe('b-edit|a-edit')
    expect((await remote.files())['items/1.json']).toBe('b-edit|a-edit')

    await run(remote, a)
    expect(a.files.get('items/1.json')).toBe('b-edit|a-edit')
  })

  it('treats the same edit on both sides as no conflict', async () => {
    const remote = new MemoryRemote()
    const a = new Device({ 'items/1.json': 'v1' })
    const b = new Device()
    await run(remote, a)
    await run(remote, b)
    a.files.set('items/1.json', 'same')
    b.files.set('items/1.json', 'same')
    await run(remote, a)
    expect(await run(remote, b)).toMatchObject({ pulled: [], pushed: [], merged: [] })
  })

  it('merges two libraries that started apart, with no shared base', async () => {
    const remote = new MemoryRemote()
    await remote.push({ 'items/1.json': 'remote', 'items/2.json': 'only-remote' })
    const a = new Device({ 'items/1.json': 'local', 'items/3.json': 'only-local' })
    const result = await run(remote, a, (input) => {
      expect(input.base).toBeNull()
      return joinMerge(input)
    })
    expect(result.pulled).toEqual(['items/2.json'])
    expect(result.pushed.toSorted()).toEqual(['items/1.json', 'items/3.json'])
    expect(await remote.files()).toEqual({
      'items/1.json': 'local|remote',
      'items/2.json': 'only-remote',
      'items/3.json': 'only-local',
    })
  })

  it('pulls and tries again when someone pushes between pull and push', async () => {
    const remote = new MemoryRemote()
    const a = new Device({ 'items/1.json': 'one' })
    await run(remote, a)
    a.files.set('items/2.json', 'two')
    remote.beforeCommit = async () => {
      await remote.push({ 'items/3.json': 'three' })
    }
    const result = await run(remote, a)
    expect(result.pulled).toEqual(['items/3.json'])
    expect(Object.keys(await remote.files()).toSorted()).toEqual([
      'items/1.json',
      'items/2.json',
      'items/3.json',
    ])
  })

  it('gives up after repeated races', async () => {
    const remote = new MemoryRemote()
    const a = new Device({ 'items/1.json': 'one' })
    let n = 0
    const keepPushing = async () => {
      await remote.push({ [`items/other-${++n}.json`]: 'x' })
      remote.beforeCommit = keepPushing
    }
    remote.beforeCommit = keepPushing
    await expect(run(remote, a)).rejects.toThrow(ConflictError)
  })

  it('downloads several files at once, and changes nothing here if one fails', async () => {
    const remote = new MemoryRemote()
    const files = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`items/${i}.json`, `text ${i}`]),
    )
    await remote.push(files)
    const readBlob = remote.readBlob.bind(remote)
    let open = 0
    let most = 0
    let started = 0
    let failAt = 12
    remote.readBlob = async (blob) => {
      const n = ++started
      most = Math.max(most, ++open)
      await new Promise((r) => setTimeout(r, 1))
      open--
      if (n === failAt) throw new Error('dropped')
      return readBlob(blob)
    }
    const a = new Device()
    await expect(run(remote, a)).rejects.toThrow('dropped')
    expect(a.files.size).toBe(0)
    expect(started).toBeLessThan(30)

    // Let the downloads already under way finish, so they aren't counted with the next run's.
    await vi.waitFor(() => expect(open).toBe(0))
    most = 0
    failAt = 0
    expect((await run(remote, a)).pulled).toHaveLength(30)
    expect(Object.fromEntries(a.files)).toEqual(files)
    expect(most).toBe(8)
  })

  it('downloads in batches where the host can, and reads what a batch missed one by one', async () => {
    const remote = new MemoryRemote()
    const files = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`items/${i}.json`, `text ${i}`]),
    )
    await remote.push(files)
    const single = vi.spyOn(remote, 'readBlob')
    let asked = 0
    const readBlobs = async (ids: string[]) => {
      // The second batch fails, and every other one is a file short.
      if (++asked === 2) throw new Error('dropped')
      return new Map(ids.slice(1).map((id) => [id, remote.blobs.get(id)!]))
    }
    const seen: [number, number][] = []
    const a = new Device()
    await sync({
      remote: Object.assign(remote, { batch: 10, readBlobs }),
      branch: 'main',
      base: a.base,
      include: (path) => path.startsWith('items/'),
      local: a,
      merge: joinMerge,
      message: 'test',
      onProgress: (done, total) => seen.push([done, total]),
    })
    expect(asked).toBe(3)
    expect(single).toHaveBeenCalledTimes(12)
    expect(Object.fromEntries(a.files)).toEqual(files)
    expect(seen[0]).toEqual([0, 30])
    expect(seen.at(-1)).toEqual([30, 30])
  })

  it('leaves files outside `include` alone on both sides', async () => {
    const remote = new MemoryRemote()
    await remote.push({ 'README.md': 'hello' })
    const a = new Device({ 'items/1.json': 'one', 'cache/x': 'local only' })
    const result = await run(remote, a)
    expect(result.pulled).toEqual([])
    expect(await remote.files()).toEqual({ 'README.md': 'hello', 'items/1.json': 'one' })
    expect(a.files.has('README.md')).toBe(false)
  })

  it('refuses to empty the repository when every file here is gone', async () => {
    const remote = new MemoryRemote()
    const a = new Device({ 'items/1.json': 'one', 'items/2.json': 'two' })
    await run(remote, a)
    a.files.clear()
    await expect(run(remote, a)).rejects.toThrow(SyncError)
    expect(await remote.files()).toEqual({ 'items/1.json': 'one', 'items/2.json': 'two' })

    // Once anything is back, a missing file is a deleted one again.
    a.files.set('items/1.json', 'one')
    await run(remote, a)
    expect(await remote.files()).toEqual({ 'items/1.json': 'one' })
  })

  /** Two devices in step, with enough files that losing most of them is no everyday deletion. */
  async function inStep() {
    const remote = new MemoryRemote()
    const all = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`items/${i}.json`, `book ${i}`]),
    )
    const a = new Device(all)
    const b = new Device()
    await run(remote, a)
    await run(remote, b)
    return { remote, all, a, b }
  }

  it('refuses to send deletions when most files here are gone, even with a few new ones', async () => {
    const { remote, all, a, b } = await inStep()
    a.files = new Map([['items/new.json', 'opened since']])
    await expect(run(remote, a)).rejects.toThrow('missing from this device')
    expect(await remote.files()).toEqual(all)

    // Connecting again starts from nothing, and brings them back.
    a.base = EMPTY_BASE
    await run(remote, a)
    expect(Object.fromEntries(a.files)).toEqual({ ...all, 'items/new.json': 'opened since' })
    await run(remote, b)
    expect(b.files.size).toBe(31)
  })

  it('refuses to delete most files here when another device emptied the repository', async () => {
    const { remote, all, b } = await inStep()
    // As a device with an older version of this package could.
    await remote.commit({
      branch: 'main',
      parent: await remote.head('main'),
      message: 'Emptied',
      changes: Object.keys(all).map((path) => ({ path, content: null, previousBlob: null })),
    })
    await expect(run(remote, b)).rejects.toThrow('deleted from the repository')
    expect(Object.fromEntries(b.files)).toEqual(all)

    // Connecting again sends this device's copies back.
    b.base = EMPTY_BASE
    await run(remote, b)
    expect(await remote.files()).toEqual(all)
  })

  it('still syncs deleting some files, and moving every one', async () => {
    const { remote, a, b } = await inStep()
    for (let i = 0; i < 12; i++) a.files.delete(`items/${i}.json`)
    await run(remote, a)
    await run(remote, b)
    expect(b.files.size).toBe(18)

    a.files = new Map([...a.files].map(([p, text]) => [p.replace('items/', 'items/moved/'), text]))
    await run(remote, a)
    await run(remote, b)
    expect(b.files).toEqual(a.files)
  })

  it('has nothing to refuse when both sides were emptied', async () => {
    const remote = new MemoryRemote()
    const a = new Device({ 'items/1.json': 'one' })
    await run(remote, a)
    await remote.push({ 'items/1.json': null })
    a.files.clear()
    expect(await run(remote, a)).toMatchObject({ pulled: [], pushed: [] })
  })

  it('refuses to wipe the library when the branch disappears', async () => {
    const remote = new MemoryRemote()
    const a = new Device({ 'items/1.json': 'one' })
    await run(remote, a)
    remote.branches.delete('main')
    await expect(run(remote, a)).rejects.toThrow(SyncError)
    expect(a.files.size).toBe(1)
  })
})

import { appendFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { canUndo, checkInput, runTool, type HistoryEntry, type Tool } from './index.ts'
import { History, serveTools } from './node.ts'

const add: Tool = {
  name: 'add',
  description: 'Adds a thing.',
  changes: true,
  input: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      size: { type: 'string', enum: ['Big', 'Small'] },
      count: { type: 'integer', minimum: 1 },
    },
    required: ['name'],
  },
  run: async ({ name }) => {
    if (name === 'bad') throw new Error('Not that one.')
    return {
      content: `Added ${name}.`,
      summary: `Added “${name}”`,
      changes: [{ path: 'things/1.json', before: null, after: { name } }],
    }
  },
}
const who = { app: 'test', by: 'Claude' }

const entry = (id: string, at: string): HistoryEntry => ({ ...who, id, at, did: '', summary: '' })

const talk = async (messages: unknown[], keep: (e: HistoryEntry) => Promise<void>) => {
  let out = ''
  await serveTools({
    app: 'test',
    version: '1',
    instructions: 'Hello',
    tools: [add],
    keep,
    input: Readable.from(
      messages.map((m) => (typeof m === 'string' ? m : JSON.stringify(m)) + '\n'),
    ),
    output: new Writable({
      write(chunk, _, next) {
        out += String(chunk)
        next()
      },
    }),
  })
  return out
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { id: unknown; result?: never; error?: unknown })
}

describe('tools', () => {
  it('says what is wrong with an input', () => {
    expect(checkInput(add.input, { name: 'a', size: 'Big', count: 2 })).toBeUndefined()
    expect(checkInput(add.input, {})).toBe('Missing: name.')
    expect(checkInput(add.input, { name: 1 })).toContain('type string')
    expect(checkInput(add.input, { name: 'a', size: 'Huge' })).toContain('Big, Small')
    expect(checkInput(add.input, { name: 'a', count: 0 })).toContain('at least 1')
    expect(checkInput(add.input, { name: 'a', toString: 'x' })).toContain('no “toString”')
    expect(checkInput(add.input, [])).toBeDefined()
  })
  it('runs, and says what was done', async () => {
    const done = await runTool([add], 'add', { name: 'a' }, who)
    expect(done).toMatchObject({ content: 'Added a.', isError: false })
    expect(done.entry).toMatchObject({ ...who, did: 'add', summary: 'Added “a”' })
    expect(done.entry.changes).toHaveLength(1)
    const failed = await runTool([add], 'add', { name: 'bad' }, who)
    expect(failed).toMatchObject({ content: 'Not that one.', isError: true })
    expect(failed.entry).toMatchObject({ error: 'Not that one.' })
    expect((await runTool([add], 'nope', {}, who)).isError).toBe(true)
  })
  it('can be undone only while nothing has changed since', async () => {
    const { entry: done } = await runTool([add], 'add', { name: 'a' }, who)
    expect(canUndo(done, () => ({ name: 'a', note: undefined }))).toBe(true)
    expect(canUndo(done, () => ({ name: 'b' }))).toBe(false)
    expect(canUndo(done, () => undefined)).toBe(false)
    expect(canUndo({ ...done, changes: undefined }, () => undefined)).toBe(false)
  })
})

describe('the history', () => {
  let folder: string
  beforeEach(async () => void (folder = await mkdtemp(join(tmpdir(), 'ai-core-'))))
  afterEach(() => rm(folder, { recursive: true }))

  it('keeps a file a month and reads the newest first', async () => {
    const history = new History(join(folder, 'History'))
    expect(await history.latest()).toEqual([])
    await history.add(entry('a', '2026-12-31T00:00:00Z'))
    await history.add(entry('b', '2027-01-01T00:00:00Z'))
    await appendFile(join(folder, 'History', '2027-01.jsonl'), '{"half\n')
    await history.add(entry('c', '2027-01-02T00:00:00Z'))
    expect((await history.latest()).map((e) => e.id)).toEqual(['c', 'b', 'a'])
    expect((await history.latest(2)).map((e) => e.id)).toEqual(['c', 'b'])
  })
  it('keeps every line when several write at once', async () => {
    const many = Array.from({ length: 60 }, (_, i) => `e${i}`)
    await Promise.all(many.map((id) => new History(folder).add(entry(id, '2027-01-01T00:00:00Z'))))
    expect((await new History(folder).latest()).map((e) => e.id).toSorted()).toEqual(
      many.toSorted(),
    )
  })
})

describe('the server', () => {
  const hello = {
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code' } },
  }

  it('introduces itself, lists its tools and runs them', async () => {
    const kept: HistoryEntry[] = []
    const answers = await talk(
      [
        hello,
        { method: 'notifications/initialized' },
        { id: 2, method: 'tools/list' },
        { id: 3, method: 'tools/call', params: { name: 'add', arguments: { name: 'a' } } },
        { id: 4, method: 'tools/call', params: { name: 'add' } },
      ],
      async (e) => void kept.push(e),
    )
    expect(answers.map((a) => a.id)).toEqual([1, 2, 3, 4])
    expect(answers[0].result).toMatchObject({
      protocolVersion: '2025-06-18',
      instructions: 'Hello',
    })
    expect(answers[1].result).toMatchObject({
      tools: [{ name: 'add', annotations: { readOnlyHint: false } }],
    })
    expect(answers[2].result).toEqual({
      content: [{ type: 'text', text: 'Added a.' }],
      isError: false,
      _meta: { 'norn-apps/summary': 'Added “a”' },
    })
    expect(answers[3].result).toMatchObject({ isError: true })
    expect(kept.map((e) => [e.by, e.error])).toEqual([
      ['claude-code', undefined],
      ['claude-code', 'Missing: name.'],
    ])
  })
  it('carries on past what it does not understand', async () => {
    const answers = await talk(
      [
        'nonsense',
        { id: 1, method: 'resources/list' },
        { ...hello, params: { protocolVersion: '2099-01-01' } },
        { id: 2, method: 'ping' },
      ],
      async () => {},
    )
    expect(answers[0].error).toMatchObject({ code: -32700 })
    expect(answers[1].error).toMatchObject({ code: -32601 })
    expect(answers[2].result).toMatchObject({ protocolVersion: '2025-11-25' })
    expect(answers[3].result).toEqual({})
  })
})

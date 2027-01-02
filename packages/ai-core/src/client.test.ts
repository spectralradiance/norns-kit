import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findByWords, runTool } from './index.ts'
import { useTools } from './node.ts'

describe('the tools of another program', () => {
  let folder: string
  beforeEach(async () => (folder = await mkdtemp(join(tmpdir(), 'norn-tools-'))))
  afterEach(() => rm(folder, { recursive: true, force: true }))
  const start = async (text: string, waitMs?: number) => {
    const script = join(folder, 'tools.mjs')
    await writeFile(script, text)
    return useTools({ app: 'other', by: 'Test', command: process.execPath, args: [script], waitMs })
  }
  const offering = `
    const { serveTools } = await import(${JSON.stringify(new URL('mcp.ts', pathToFileURL(import.meta.filename)).href)})
    await serveTools({ app: 'other', version: '1', instructions: 'About it', tools: [
      { name: 'look', description: 'Looks', input: { type: 'object', properties: { at: { type: 'string' } }, required: ['at'] },
        run: async ({ at }) => { if (at === 'nothing') throw new Error('Nothing there.'); return { content: 'Saw ' + at, summary: 'Looked at ' + at } } },
      { name: 'move', description: 'Moves', changes: true, input: { type: 'object', properties: {} }, run: async () => process.exit(3) },
    ] })`

  it('are used as if they were its own, and recorded under its name', async () => {
    const source = await start(offering)
    expect(source.instructions).toBe('About it')
    expect(source.tools.map((t) => [t.name, t.changes])).toEqual([
      ['look', false],
      ['move', true],
    ])
    const who = { app: 'this', by: 'A model' }
    const good = await runTool(source.tools, 'look', { at: 'the sea' }, who)
    expect(good).toMatchObject({
      content: 'Saw the sea',
      isError: false,
      entry: { app: 'other', by: 'A model', summary: 'Looked at the sea' },
    })
    const bad = await runTool(source.tools, 'look', { at: 'nothing' }, who)
    expect(bad).toMatchObject({ content: 'Nothing there.', isError: true })
    // One that ends in the middle is an error like any other.
    expect(await runTool(source.tools, 'move', {}, who)).toMatchObject({ isError: true })
    expect(await runTool(source.tools, 'look', { at: 'it' }, who)).toMatchObject({ isError: true })
    source.close()
  })

  it('says why, when it can’t start or doesn’t answer', async () => {
    await expect(start('throw new Error("No folder")')).rejects.toThrow('No folder')
    await expect(start('setInterval(() => {}, 1000)', 300)).rejects.toThrow('took too long')
  })
})

describe('finding by words', () => {
  const things = [
    { name: 'The Living River', text: 'Walking the Cairngorms.' },
    {
      name: 'Notes',
      text: `${'Long before. '.repeat(30)}Où les fleuves et rivières — two RIVERS meet.`,
    },
    { name: 'Articles of war', text: 'A story about the sea, and a river' },
    { name: 'Empty', text: undefined },
  ]
  const names = (words: string) =>
    findByWords(things, (t) => [t.name, t.text], words).map((f) => f.thing.name)

  it('finds one and several, whatever the case or the accents', () => {
    expect(names('rivers')).toEqual(['The Living River', 'Notes', 'Articles of war'])
    expect(names('stories')).toEqual(['Articles of war'])
    expect(names('rivieres')).toEqual(['Notes'])
    expect(names('art')).toEqual([])
    expect(names('article')).toEqual(['Articles of war'])
    expect(names('?!')).toEqual([])
  })
  it('puts what has every word first, and passes over small ones', () => {
    expect(names('what about the sea and a river')[0]).toBe('Articles of war')
    expect(names('river sea')).toHaveLength(3)
  })
  it('shows what’s around it', () => {
    const [, notes] = findByWords(things, (t) => [t.name, t.text], 'rivers')
    expect(notes!.excerpt).toMatch(/^….*rivières/)
    expect(notes!.excerpt!.length).toBeLessThan(300)
  })
})

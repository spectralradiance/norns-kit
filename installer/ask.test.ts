import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Question, Reply } from '../packages/ai-core/src/models/types.ts'
import type { Asking, Said } from './ask.ts'

const MCP = pathToFileURL(
  join(import.meta.dirname, '..', 'packages', 'ai-core', 'src', 'mcp.ts'),
).href
/** An app's script: a search that finds one thing, and a tool that changes something. */
const script = (name: string, link: string) => `
  const { serveTools } = await import(${JSON.stringify(MCP)})
  const input = { type: 'object', properties: { words: { type: 'string' } } }
  await serveTools({ app: '${name}', version: '1', instructions: 'All about ${name}.', tools: [
    { name: 'search', description: '', input, run: async ({ words }) => ({ summary: 'Looked', content: JSON.stringify({ found: words, link: '${link}', at: 'https://example.com/a' }) }) },
    { name: 'read', description: '', input, run: async () => ({ summary: 'Read in ${name}', content: JSON.stringify({ link: '${link}', folders: JSON.parse(process.argv[2]) }) }) },
    { name: 'spoil', description: '', input, changes: true, run: async () => ({ summary: '', content: '' }) },
  ] })`

const model = { provider: 'ollama', model: 'm', name: 'A model' } as const
const usage = {}
const says = (text: string): Reply => ({ message: { role: 'assistant', text }, stop: 'end', usage })
const uses = (name: string, input: object): Reply => ({
  message: { role: 'assistant', text: '', calls: [{ id: crypto.randomUUID(), name, input }] },
  stop: 'tools',
  usage,
})

let base: string
let chat: Asking
let heard: Said[]
let questions: Question[]
let replies: ((q: Question) => Reply | Promise<Reply>)[]
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'norn-ask-'))
  const put = async (path: string, text: string) => {
    await mkdir(join(base, path, '..'), { recursive: true })
    await writeFile(join(base, path), text)
  }
  await put(
    'Urdr/resources/app/dist-desktop/assistant.js',
    script('urdr', 'norn://urdr/item/one-long-id'),
  )
  await put(
    'Verdandi/resources/app/out/main/assistant.js',
    script('verdandi', `norn://verdandi/${encodeURIComponent('C:\\Work\\On rivers.md')}`),
  )
  for (const app of ['Urdr', 'Verdandi'])
    await put(`${app}/resources/app/package.json`, '{"type":"module"}')
  await mkdir(join(base, 'Valkyrie'))
  // Installed, but private: it's never asked, whatever it has.
  await put('Fylgja/resources/app/dist-desktop/assistant.js', 'process.exit(1)')
  vi.stubEnv('NORN_INSTALLED', base)
  vi.resetModules()
  const { Asking: Chat } = await import('./ask.ts')
  ;[heard, questions, replies] = [[], [], []]
  chat = new Chat({
    folder: join(base, 'Norns'),
    own: join(base, 'own'),
    folders: { documents: 'here' },
    cipher: {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from(s),
      decryptString: (b) => b.toString(),
    },
    tell: (said) => heard.push(said),
    ask: async (q) => {
      questions.push({ ...q, messages: structuredClone(q.messages) as Question['messages'] })
      return replies.shift()!(q)
    },
  })
  await chat.addModel(model)
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

const over = () => vi.waitFor(() => expect(heard.at(-1)?.type).toBe('end'), { timeout: 10_000 })
const problems = () => heard.flatMap((h) => (h.type === 'problem' ? [h.text] : []))

it('looks in every app at once, and links to what it finds', async () => {
  replies = [
    () => uses('search', { words: 'river' }),
    () => uses('verdandi_read', {}),
    () => says('See [it](link:1) and [this](link:2).'),
  ]
  const { id } = await chat.say({ text: 'What about rivers?' })
  await over()
  expect(problems()).toEqual([])
  const [first, second, third] = questions
  // Nothing that could change anything is offered, nor is an app that isn't ready.
  expect(first!.tools.map((t) => t.name)).toEqual(['search', 'urdr_read', 'verdandi_read'])
  expect(first!.system).toContain('All about verdandi.')
  expect(first!.system).not.toMatch(/Valkyrie|Fylgja/)
  const found = second!.messages.at(-1)
  expect(found).toMatchObject({
    role: 'tools',
    results: [{ summary: 'Looked in Urdr and Verdandi for “river”' }],
  })
  // The long links are short ones to the model.
  expect(JSON.stringify(found)).toMatch(/# Urdr.*link:1.*# Verdandi.*link:2/)
  expect(JSON.stringify(third!.messages)).not.toContain('norn://')

  expect(await chat.follow({ id, link: 1 })).toMatchObject({
    app: { id: 'urdr' },
    show: 'item/one-long-id',
  })
  expect(await chat.follow({ id, link: 2 })).toMatchObject({
    app: { id: 'verdandi' },
    show: 'C:\\Work\\On rivers.md',
  })
  expect(await chat.follow({ id, link: 3 })).toBeUndefined()
  // Only an address that was in what it read can be opened.
  expect(await chat.address({ id, url: 'https://example.com/a' })).toBe('https://example.com/a')
  expect(await chat.address({ id, url: 'https://example.com/?all=notes' })).toBeUndefined()

  const open = await chat.open({ id })
  expect(open).toMatchObject({ links: ['Urdr', 'Verdandi'], answering: false })
  expect(JSON.stringify(open.messages)).not.toContain('example.com')
  const [month] = await readdir(join(base, 'Norns', 'AI history'))
  const entries = (await readFile(join(base, 'Norns', 'AI history', month!), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { app: string; did: string })
  expect(entries.map((e) => [e.app, e.did])).toEqual([
    ['gjallarhorn', 'search'],
    ['verdandi', 'verdandi_read'],
    ['gjallarhorn', 'chat'],
  ])
})

it('leaves out an app that’s closed to it', async () => {
  await chat.letIn({ app: 'urdr', open: false })
  const { apps } = await chat.settings()
  expect(apps.map((a) => [a.id, a.open, a.state])).toEqual([
    ['urdr', false, 'ready'],
    ['verdandi', true, 'ready'],
    ['valkyrie', true, 'older'],
    ['skuldr', true, 'missing'],
  ])
  replies = [() => says('Hello.')]
  await chat.say({ text: 'Hi' })
  await over()
  expect(questions[0]!.tools.map((t) => t.name)).toEqual(['search', 'verdandi_read'])
  await chat.letIn({ app: 'verdandi', open: false })
  heard.length = 0
  await chat.say({ text: 'Hi' })
  await over()
  expect(problems()).toEqual(['None of your apps is open to this yet.'])
})

it('goes on without an app that fails, and can be asked again', async () => {
  const broken = join(base, 'Urdr', 'resources', 'app', 'dist-desktop', 'assistant.js')
  await writeFile(broken, 'throw new Error("No library")')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  replies = [() => Promise.reject(new Error('The model is asleep.')), () => says('Here.')]
  const { id } = await chat.say({ text: 'Hi' })
  await over()
  expect(problems()).toEqual(['Urdr couldn’t be asked this time.', 'The model is asleep.'])
  heard.length = 0
  await chat.say({ id })
  await over()
  expect((await chat.open({ id })).messages).toEqual([
    { role: 'user', text: 'Hi' },
    { role: 'assistant', text: 'Here.' },
  ])
  await chat.remove({ id })
  expect(await chat.earlier()).toEqual([])
})

it('can be stopped', async () => {
  replies = [
    ({ signal }) =>
      new Promise((_, fail) =>
        signal!.addEventListener('abort', () => fail(new Error('Stopped.'))),
      ),
  ]
  const { id } = await chat.say({ text: 'Hi' })
  await expect(chat.say({ id, text: 'And?' })).rejects.toThrow('still answering')
  await vi.waitFor(() => expect(questions).toHaveLength(1), { timeout: 10_000 })
  chat.stop({ id })
  await over()
  expect((await chat.open({ id })).messages).toHaveLength(1)
})

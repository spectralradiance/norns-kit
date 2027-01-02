import { mkdir, mkdtemp, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { App } from './apps.ts'

const app: App = {
  id: 'a',
  name: 'A',
  about: '',
  repo: 'a-repo',
  dir: '.',
  build: [],
  files: [],
  icon: '',
  background: 'closed.mjs',
}
let base: string
let background: import('./background.ts').Background | undefined
const inside = () => join(base, 'A', 'resources', 'app')

/** Writes down what becomes of it. */
const script = (name: string, more = '') => `import { appendFileSync } from 'node:fs'
const said = (t) => appendFileSync(${JSON.stringify(join(base, 'said'))}, t + '\\n')
said('${name} begins with ' + JSON.parse(process.argv[2]).documents)
${more}
process.on('message', (m) => { said('${name} told ' + m); process.exit(0) })
process.on('disconnect', () => { said('${name} left alone'); process.exit(0) })
`
async function put(text: string, at: number) {
  await mkdir(inside(), { recursive: true })
  await writeFile(join(inside(), 'closed.mjs'), text)
  await writeFile(join(inside(), 'made.json'), '{}')
  await utimes(join(inside(), 'made.json'), at, at)
}
const said = async () =>
  (await readFile(join(base, 'said'), 'utf8').catch(() => '')).split('\n').filter(Boolean)
const become = (lines: string[]) =>
  vi.waitFor(async () => expect(await said()).toEqual(lines), { timeout: 8000, interval: 50 })

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'norn-background-'))
  vi.stubEnv('NORN_INSTALLED', base)
  vi.resetModules()
  const { Background } = await import('./background.ts')
  background = new Background([app, { ...app, id: 'b', name: 'B' }], { documents: 'here' }, 200)
})
afterEach(async () => {
  background?.stop()
  vi.unstubAllEnvs()
  await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

it('runs an app’s background part, and the new one once it’s updated', async () => {
  background!.watch(50)
  await put(script('first'), 1000)
  await become(['first begins with here'])
  // Nothing it does keeps the app's folder from being replaced.
  await rename(join(base, 'A'), join(base, 'old'))
  await become(['first begins with here', 'first told stop'])
  await put(script('second'), 2000)
  await become(['first begins with here', 'first told stop', 'second begins with here'])
  background!.stop()
  await vi.waitFor(async () => expect((await said()).at(-1)).toBe('second told stop'))
})

it('tries again after a while when it fails, and keeps what it said', async () => {
  await put(script('it', `console.error('broken'); process.exit(3)`), 1000)
  background!.watch(20)
  await vi.waitFor(async () => expect((await said()).length).toBe(3), { timeout: 5000 })
  const log = await readFile(join(base, '.logs', 'a-background.log'), 'utf8')
  expect(log.match(/broken/g)!.length).toBeGreaterThan(1)
})

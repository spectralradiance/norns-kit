import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { App } from './apps.ts'

let base: string
let install: typeof import('./install.ts').install
const app: App = {
  id: 'a',
  name: 'A',
  about: '',
  repo: 'a-repo',
  dir: '.',
  build: [],
  files: [],
  icon: '',
}
const git = (...args: string[]) =>
  execFileSync(
    'git',
    ['-C', join(base, 'a-repo'), '-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
    { encoding: 'utf8' },
  ).trim()
const commit = () => {
  git('commit', '-q', '--allow-empty', '-m', 'x')
  return git('rev-parse', 'HEAD')
}
/** A made app, as far as installing looks at it. */
async function put(where: string, from: string | null, fromFolder = false) {
  const inside = join(base, 'apps', where, 'A', 'resources', 'app')
  await mkdir(inside, { recursive: true })
  await writeFile(join(base, 'apps', where, 'A', 'A.exe'), '')
  await writeFile(join(inside, 'made.json'), JSON.stringify({ commit: from, fromFolder, at: '' }))
}
const installed = async (where = '') =>
  (
    JSON.parse(
      await readFile(join(base, 'apps', where, 'A', 'resources', 'app', 'made.json'), 'utf8'),
    ) as { commit: string | null }
  ).commit
const states = async () => {
  const all: string[] = []
  await install(app, (state) => all.push(state))
  return all
}

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'norn-installer-'))
  vi.stubEnv('NORN_SOURCES', base)
  vi.stubEnv('NORN_INSTALLED', join(base, 'apps'))
  ;({ install } = await import('./install.ts'))
})
beforeEach(async () => {
  for (const folder of ['a-repo', 'apps'])
    await rm(join(base, folder), { recursive: true, force: true })
  await mkdir(join(base, 'a-repo'))
  git('init', '-q', '-b', 'main')
})
afterAll(() => rm(base, { recursive: true, force: true }))

it('leaves an app alone until there’s a commit it wasn’t made from', async () => {
  const first = commit()
  await put('', first, true)
  expect(await states()).toEqual(['checking', 'current'])

  const second = commit()
  await put('.ready', second)
  expect(await states()).toEqual(['checking', 'done'])
  expect(await installed()).toBe(second)
  // What it was is kept.
  expect(await installed('.previous')).toBe(first)
})

it('leaves alone one made from a folder where nothing is committed yet', async () => {
  await put('', null, true)
  expect(await states()).toEqual(['checking', 'current'])
})

it('won’t install an app with nothing committed', async () => {
  await expect(states()).rejects.toThrow('Nothing is committed')
  expect(existsSync(join(base, 'apps', 'A'))).toBe(false)
})

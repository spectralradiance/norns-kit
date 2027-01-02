import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import type { App } from './apps.ts'

let base: string
let folders: typeof import('./folders.ts')
let shared: typeof import('./shared.ts')
const app = { id: 'a', name: 'A', repo: 'a-repo', dir: '.' } as App

const git = (...args: string[]) =>
  execFileSync('git', [
    '-C',
    join(base, 'norns-kit'),
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t',
    ...args,
  ])
async function write(path: string, text: string) {
  await mkdir(join(base, path, '..'), { recursive: true })
  await writeFile(join(base, path), text)
}
const link = async (to: string, from: string) => {
  await mkdir(join(base, from, '..'), { recursive: true })
  await symlink(join(base, to), join(base, from), 'junction')
}
const commit = () => {
  git('add', '-A')
  git('commit', '-q', '-m', 'x')
}

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'norn-shared-'))
  vi.stubEnv('NORN_SOURCES', base)
  folders = await import('./folders.ts')
  shared = await import('./shared.ts')
  await write('norns-kit/.gitignore', 'node_modules')
  git('init', '-q', '-b', 'main')
  await write(
    'norns-kit/packages/one/package.json',
    '{"dependencies":{"@norn-apps/two":"*","other":"*"}}',
  )
  await write('norns-kit/packages/one/index.js', 'finished')
  await write('norns-kit/packages/two/package.json', '{}')
  await write('norns-kit/packages/unused/package.json', '{}')
  commit()
  await write('norns-kit/node_modules/other/index.js', 'other')
  await write('a-repo/node_modules/plain/index.js', 'plain')
  await write('a-repo/node_modules/@norn-apps/bought/index.js', 'bought')
  await link('norns-kit/packages/one', 'a-repo/node_modules/@norn-apps/one')
})
afterAll(() => folders.removeCopy(base))

it('copies an app’s packages, with those from norns-kit linked', async () => {
  const to = join(base, 'copied', 'node_modules')
  const from = join(base, 'a-repo', 'node_modules')
  const { packages } = await shared.sharedBy(app)
  await folders.copyPackages(from, to, shared.nowShared({ commit: null, packages, version: '' }))
  expect(await readFile(join(to, 'plain', 'index.js'), 'utf8')).toBe('plain')
  expect(await readFile(join(to, '@norn-apps', 'bought', 'index.js'), 'utf8')).toBe('bought')
  expect(await realpath(join(to, '@norn-apps', 'one'))).toBe(
    await realpath(join(base, 'norns-kit', 'packages', 'one')),
  )
})

it('builds with what’s committed in norns-kit, not what’s being changed there', async () => {
  await write('norns-kit/packages/one/index.js', 'half done')
  const uses = await shared.sharedBy(app)
  // What a package uses itself comes before it.
  expect(uses.packages).toEqual(['two', 'one'])

  const made = await shared.buildShared(uses, join(base, 'copy'), () => Promise.resolve())
  await folders.linkPackages(join(base, 'a-repo/node_modules'), join(base, 'work'), made)
  const read = (path: string) => readFile(join(base, 'work', path), 'utf8')
  expect(await read('@norn-apps/one/index.js')).toBe('finished')
  expect(await read('@norn-apps/bought/index.js')).toBe('bought')
  expect(await read('plain/index.js')).toBe('plain')
})

it('tells when one of the packages an app uses has changed, and only those', async () => {
  const { version } = await shared.sharedBy(app)
  await write('norns-kit/packages/unused/index.js', 'new')
  git('add', 'packages/unused')
  git('commit', '-q', '-m', 'x')
  expect((await shared.sharedBy(app)).version).toBe(version)
  commit()
  expect((await shared.sharedBy(app)).version).not.toBe(version)
})

it('removes a copy without what its links lead to', async () => {
  for (const copy of ['work', 'copy']) {
    await folders.removeCopy(join(base, copy))
    expect(existsSync(join(base, copy))).toBe(false)
  }
  for (const kept of [
    'a-repo/node_modules/plain/index.js',
    'a-repo/node_modules/@norn-apps/bought/index.js',
    'norns-kit/node_modules/other/index.js',
    'norns-kit/packages/one/index.js',
  ])
    expect(existsSync(join(base, kept)), kept).toBe(true)
})

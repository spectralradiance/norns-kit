import { execFile, spawn } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import {
  cp,
  lstat,
  mkdir,
  readFile,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { INSTALLED, SOURCES, type App } from './apps.ts'
import { makeProgram } from './program.ts'

const run = promisify(execFile)

/** What an installed app was made from. */
interface Made {
  /** The last commit there was; null before the first. */
  commit: string | null
  /** It was made from the folder as it stood, with work that wasn't committed. */
  fromFolder: boolean
  at: string
}

export type State = 'checking' | 'building' | 'waiting' | 'done' | 'current' | 'failed'
export type Tell = (state: State, message: string) => void

const folderOf = (app: App) => join(INSTALLED, app.name)
const readyOf = (app: App) => join(INSTALLED, '.ready', app.name)
const oldOf = (app: App) => join(INSTALLED, '.previous', app.name)
export const logOf = (app: App) => join(INSTALLED, '.logs', `${app.id}.log`)

async function git(app: App, ...args: string[]): Promise<string> {
  const { stdout } = await run('git', ['-C', join(SOURCES, app.repo), ...args], {
    maxBuffer: 2 ** 26,
    windowsHide: true,
  })
  return stdout.trim()
}

/** The newest finished version: what's committed on main, pushed or not. */
const newest = (app: App): Promise<string | null> =>
  git(app, 'rev-parse', '--verify', '--quiet', 'refs/heads/main').then(
    (commit) => commit,
    // Git says nothing when there's no such branch, and why when it's something else.
    (e: { stderr?: string }) => {
      if (e.stderr === '') return null
      throw e
    },
  )

async function madeFrom(folder: string): Promise<Made | null> {
  try {
    return JSON.parse(await readFile(join(folder, 'resources', 'app', 'made.json'), 'utf8')) as Made
  } catch {
    return null
  }
}

export const isInstalled = (app: App) => existsSync(join(folderOf(app), `${app.name}.exe`))

/**
 * Brings an installed app up to the newest finished version, or installs it. With `fromFolder`,
 * it's made from the app's folder as it stands. An app that's open is changed once it's closed.
 */
export async function install(app: App, tell: Tell, fromFolder = false): Promise<void> {
  tell('checking', 'Looking for a newer version…')
  const commit = await newest(app)
  const now = isInstalled(app) ? await madeFrom(folderOf(app)) : null
  if (!fromFolder) {
    if (now && now.commit === commit) return tell('current', 'Up to date')
    if (!commit) throw new Error('Nothing is committed on its main branch yet.')
  }
  const ready = await madeFrom(readyOf(app))
  if (fromFolder || !ready || ready.fromFolder || ready.commit !== commit) {
    tell('building', now ? 'Building the new version…' : 'Building…')
    await build(app, commit, fromFolder)
  }
  await swap(app, tell)
  tell('done', now ? 'Updated' : 'Installed')
}

/** A link to a folder elsewhere, which goes without touching what it leads to. */
async function unlinkFolder(path: string) {
  const found = await lstat(path).catch(() => null)
  if (found?.isSymbolicLink()) await unlink(path)
}

/** Builds the app in a copy of its own, and leaves it in .ready. */
async function build(app: App, commit: string | null, fromFolder: boolean) {
  const source = join(SOURCES, app.repo)
  const copy = join(INSTALLED, '.building', app.id)
  const work = join(copy, app.dir)
  const links = ['node_modules', ...(app.uncommitted ?? [])]
  const clear = async () => {
    for (const link of links) await unlinkFolder(join(work, link))
    await rm(copy, { recursive: true, force: true, maxRetries: 5 })
  }
  await clear()
  await mkdir(copy, { recursive: true })
  await mkdir(dirname(logOf(app)), { recursive: true })
  if (fromFolder) {
    const files = (await git(app, 'ls-files', '-co', '--exclude-standard', '-z')).split('\0')
    for (const file of files)
      if (file && existsSync(join(source, file))) await cp(join(source, file), join(copy, file))
  } else {
    const packed = join(copy, '.packed.tar')
    await git(app, 'archive', '--format=tar', '-o', packed, commit!)
    await run(
      join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tar.exe'),
      ['-xf', packed, '-C', copy],
      { windowsHide: true },
    )
    await rm(packed)
  }
  for (const link of links) {
    const from = join(source, app.dir, link)
    if (!existsSync(from)) throw new Error(`${from} is missing, and it can’t be built without it.`)
    await mkdir(dirname(join(work, link)), { recursive: true })
    await symlink(from, join(work, link), 'junction')
  }
  for (const [name, text] of Object.entries(app.extra ?? {}))
    await writeFile(join(work, name), text)

  const log = createWriteStream(logOf(app))
  for (const args of app.build) await runNode(args, work, log)
  log.end()

  const ready = readyOf(app)
  await rm(ready, { recursive: true, force: true, maxRetries: 5 })
  const about = JSON.parse(await readFile(join(work, 'package.json'), 'utf8')) as {
    version: string
    scripts?: unknown
    dependencies?: unknown
    devDependencies?: unknown
  }
  await makeProgram({
    electron: join(source, app.dir, 'node_modules', 'electron', 'dist'),
    folder: ready,
    name: app.name,
    version: about.version,
    icon: join(work, app.icon),
  })
  const inside = join(ready, 'resources', 'app')
  for (const file of app.files) await cp(join(work, file), join(inside, file), { recursive: true })
  const { scripts: _, dependencies: __, devDependencies: ___, ...rest } = about
  await writeFile(join(inside, 'package.json'), JSON.stringify(rest, null, 2))
  // Last, as it's what says the rest is all there.
  const made: Made = { commit, fromFolder, at: new Date().toISOString() }
  await writeFile(join(inside, 'made.json'), JSON.stringify(made, null, 2))
  await clear()
}

function runNode(args: string[], cwd: string, log: NodeJS.WritableStream): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, args, {
      cwd,
      env: { ...process.env, NODE_ENV: 'production', NO_COLOR: '1' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout.pipe(log, { end: false })
    child.stderr.pipe(log, { end: false })
    child.on('error', fail)
    child.on('close', (code) =>
      code === 0 ? done() : fail(new Error('It didn’t build. The version you have still works.')),
    )
  })
}

/** Windows won't move a folder while a program in it is running. */
const inUse = (e: unknown) =>
  ['EPERM', 'EBUSY', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Puts what's in .ready in place of what's installed, which is kept until the next time. */
async function swap(app: App, tell: Tell) {
  const [folder, ready, old] = [folderOf(app), readyOf(app), oldOf(app)]
  await mkdir(dirname(old), { recursive: true })
  for (let tries = 0; existsSync(folder); tries++) {
    await rm(old, { recursive: true, force: true, maxRetries: 5 })
    try {
      await rename(folder, old)
    } catch (e) {
      if (!inUse(e)) throw e
      // A moment's grace, as a virus scanner can hold on to a folder too.
      if (tries === 2) tell('waiting', `Ready. It goes in when you close ${app.name}.`)
      await pause(1500)
    }
  }
  for (let tries = 0; ; tries++) {
    try {
      return await rename(ready, folder)
    } catch (e) {
      if (inUse(e) && tries < 10) {
        await pause(1000)
        continue
      }
      if (existsSync(old)) await rename(old, folder)
      throw e
    }
  }
}

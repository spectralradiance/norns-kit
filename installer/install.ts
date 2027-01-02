import { spawn } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import { cp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { INSTALLED, SOURCES, type App } from './apps.ts'
import { copyPackages, git, linkPackages, removeCopy, unpack } from './folders.ts'
import { makeProgram } from './program.ts'
import { buildShared, nowShared, sharedBy, type Shared } from './shared.ts'
import { folderOf, isInstalled, madeFrom, pause, readyOf, swapIn, type Made } from './swap.ts'

/** 'ready' is built, and goes in when it can; 'waiting' is ready too, but the app is open. */
export type State = 'checking' | 'building' | 'ready' | 'waiting' | 'done' | 'current' | 'failed'
export type Tell = (state: State, message: string) => void

export const logOf = (app: App) => join(INSTALLED, '.logs', `${app.id}.log`)

/** The newest finished version: what's committed on main, pushed or not. */
const newest = (app: App): Promise<string | null> =>
  git(app.repo, 'rev-parse', '--verify', '--quiet', 'refs/heads/main').then(
    (commit) => commit,
    // Git says nothing when there's no such branch, and why when it's something else.
    (e: { stderr?: string }) => {
      if (e.stderr === '') return null
      throw e
    },
  )

/**
 * Builds the newest finished version of an app, unless that's what is installed. With `fromFolder`,
 * it's made from the app's folder as it stands. Resolves to whether there's one to put in.
 */
export async function prepare(app: App, tell: Tell, fromFolder = false): Promise<boolean> {
  tell('checking', 'Looking for a newer version…')
  const commit = await newest(app)
  const shared = await sharedBy(app)
  const isNewest = (made: Made | null) =>
    made !== null && made.commit === commit && (made.shared ?? '') === shared.version
  const now = isInstalled(app) ? await madeFrom(folderOf(app)) : null
  const ready = await madeFrom(readyOf(app))
  if (!fromFolder) {
    if (isNewest(now)) {
      // One that was built and then taken back.
      if (ready) await rm(readyOf(app), { recursive: true, force: true, maxRetries: 5 })
      tell('current', 'Up to date')
      return false
    }
    if (!commit) throw new Error('Nothing is committed on its main branch yet.')
    if (isNewest(ready) && !ready!.fromFolder) return true
  }
  tell('building', now ? 'Building the new version…' : 'Building…')
  await build(app, commit, shared, fromFolder)
  return true
}

/** Puts in what was prepared. An app that's open is changed once it's closed. */
export async function putIn(app: App, tell: Tell, had: boolean): Promise<void> {
  for (let tries = 0; !(await swapIn(app)); tries++) {
    // A moment's grace, as a virus scanner can hold on to a folder too.
    if (tries === 2) tell('waiting', `Ready. It goes in when you close ${app.name}.`)
    await pause(1500)
  }
  tell('done', had ? 'Updated' : 'Installed')
}

/** Brings an installed app up to the newest finished version, or installs it. */
export async function install(app: App, tell: Tell): Promise<void> {
  const had = isInstalled(app)
  if (await prepare(app, tell)) await putIn(app, tell, had)
}

/** Builds the app in a copy of its own, and leaves it in .ready. */
async function build(app: App, commit: string | null, shared: Shared, fromFolder: boolean) {
  const source = join(SOURCES, app.repo)
  const copy = join(INSTALLED, '.building', app.id)
  const kit = join(INSTALLED, '.building', `${app.id}-shared`)
  const work = join(copy, app.dir)
  const clear = () => Promise.all([removeCopy(copy), removeCopy(kit)])
  await clear()
  await mkdir(copy, { recursive: true })
  await mkdir(dirname(logOf(app)), { recursive: true })
  const log = createWriteStream(logOf(app))

  const packages = join(source, app.dir, 'node_modules')
  const needed = [packages, ...(app.uncommitted ?? []).map((path) => join(source, app.dir, path))]
  for (const path of needed)
    if (!existsSync(path)) throw new Error(`${path} is missing, and it can’t be built without it.`)
  if (fromFolder) {
    const files = (await git(app.repo, 'ls-files', '-co', '--exclude-standard', '-z')).split('\0')
    for (const file of files)
      if (file && existsSync(join(source, file))) await cp(join(source, file), join(copy, file))
    if (app.ownPackages) await copyPackages(packages, join(work, 'node_modules'), nowShared(shared))
    else await symlink(packages, join(work, 'node_modules'), 'junction')
  } else {
    await unpack(app.repo, commit!, copy)
    const made = await buildShared(shared, kit, (args, cwd) => runNode(args, cwd, log))
    if (app.ownPackages) await copyPackages(packages, join(work, 'node_modules'), made)
    else await linkPackages(packages, join(work, 'node_modules'), made)
  }
  for (const path of app.uncommitted ?? []) {
    await mkdir(dirname(join(work, path)), { recursive: true })
    await symlink(join(source, app.dir, path), join(work, path), 'junction')
  }
  for (const [name, text] of Object.entries(app.extra ?? {}))
    await writeFile(join(work, name), text)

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
    electron: join(packages, 'electron', 'dist'),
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
  const made: Made = { commit, shared: shared.version, fromFolder, at: new Date().toISOString() }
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

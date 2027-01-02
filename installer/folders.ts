import { execFile } from 'node:child_process'
import type { Dirent } from 'node:fs'
import { cp, lstat, mkdir, readdir, realpath, rm, symlink, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { SOURCES } from './apps.ts'

const run = promisify(execFile)

export async function git(repo: string, ...args: string[]): Promise<string> {
  const { stdout } = await run('git', ['-C', join(SOURCES, repo), ...args], {
    maxBuffer: 2 ** 26,
    windowsHide: true,
  })
  return stdout.trim()
}

/** What a repository's commit holds, or some folders of it, put in `to`. */
export async function unpack(repo: string, commit: string, to: string, ...paths: string[]) {
  await mkdir(to, { recursive: true })
  const packed = join(to, '.packed.tar')
  await git(repo, 'archive', '--format=tar', '-o', packed, commit, ...paths)
  const tar = join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'tar.exe')
  await run(tar, ['-xf', packed, '-C', to], { windowsHide: true })
  await rm(packed)
}

const list = (folder: string): Promise<Dirent[]> =>
  readdir(folder, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return []
    throw e
  })

async function unlinkAll(folder: string): Promise<void> {
  for (const entry of await list(folder)) {
    const path = join(folder, entry.name)
    if (entry.isSymbolicLink()) await unlink(path)
    else if (entry.isDirectory()) await unlinkAll(path)
  }
}

/** Removes a folder that has links in it, without touching what they lead to. */
export async function removeCopy(folder: string) {
  // First, and by itself, so that what does the removing never comes upon one.
  await unlinkAll(folder)
  await rm(folder, { recursive: true, force: true, maxRetries: 5 })
}

/** The installed packages in `from`, linked from `to`, but those named in `instead` from elsewhere. */
export async function linkPackages(from: string, to: string, instead: Map<string, string>) {
  const link = async (name: string) =>
    symlink(instead.get(name) ?? (await realpath(join(from, name))), join(to, name), 'junction')
  await mkdir(to, { recursive: true })
  for (const { name } of await list(from)) {
    // .bin, and what tools keep there for themselves.
    if (name.startsWith('.')) continue
    if (![...instead.keys()].some((other) => other.startsWith(`${name}/`))) await link(name)
    else {
      await mkdir(join(to, name))
      for (const inside of await list(join(from, name))) await link(`${name}/${inside.name}`)
    }
  }
}

/**
 * Copies the installed packages in `from`, but for Electron's program and links to the app's own
 * folders. Those in `shared` are linked, as they bring packages of their own.
 */
export async function copyPackages(from: string, to: string, shared: Map<string, string>) {
  const program = join(from, 'electron', 'dist')
  await cp(from, to, {
    recursive: true,
    filter: async (path) => path !== program && !(await lstat(path)).isSymbolicLink(),
  })
  for (const [name, folder] of shared) {
    await mkdir(dirname(join(to, name)), { recursive: true })
    await symlink(folder, join(to, name), 'junction')
  }
}

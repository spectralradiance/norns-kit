import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { INSTALLED, type App } from './apps.ts'

/** What an installed app was made from. */
export interface Made {
  /** The last commit there was; null before the first. */
  commit: string | null
  /** The packages from norns-kit in it; see shared.ts. */
  shared?: string
  /** It was made from the folder as it stood, with work that wasn't committed. */
  fromFolder: boolean
  at: string
}

export const folderOf = (app: App) => join(INSTALLED, app.name)
export const readyOf = (app: App) => join(INSTALLED, '.ready', app.name)
const oldOf = (app: App) => join(INSTALLED, '.previous', app.name)

export const isInstalled = (app: App) => existsSync(join(folderOf(app), `${app.name}.exe`))

export async function madeFrom(folder: string): Promise<Made | null> {
  try {
    return JSON.parse(await readFile(join(folder, 'resources', 'app', 'made.json'), 'utf8')) as Made
  } catch {
    return null
  }
}

/** Windows won't move a folder while a program in it is running. */
const inUse = (e: unknown) =>
  ['EPERM', 'EBUSY', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')
export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/**
 * Puts what's in .ready in place of what's installed, which is kept until the next time. Resolves
 * to false, having changed nothing, when the app is open.
 */
export async function swapIn(app: App): Promise<boolean> {
  const [folder, ready, old] = [folderOf(app), readyOf(app), oldOf(app)]
  await mkdir(dirname(old), { recursive: true })
  if (existsSync(folder)) {
    await rm(old, { recursive: true, force: true, maxRetries: 5 })
    try {
      await rename(folder, old)
    } catch (e) {
      if (inUse(e)) return false
      throw e
    }
  }
  for (let tries = 0; ; tries++) {
    try {
      await rename(ready, folder)
      return true
    } catch (e) {
      // A virus scanner can hold on to a new program for a moment.
      if (inUse(e) && tries < 10) {
        await pause(1000)
        continue
      }
      if (existsSync(old)) await rename(old, folder)
      throw e
    }
  }
}

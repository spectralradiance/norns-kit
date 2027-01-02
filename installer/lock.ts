import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { INSTALLED } from './apps.ts'
import { pause } from './swap.ts'

const LOCK = join(INSTALLED, '.lock')

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Does one thing at a time, of all that are building apps, as they'd share the same folders. */
export async function alone<T>(work: () => Promise<T>): Promise<T> {
  await mkdir(INSTALLED, { recursive: true })
  for (;;) {
    try {
      await writeFile(LOCK, String(process.pid), { flag: 'wx' })
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
    const holder = Number(await readFile(LOCK, 'utf8').catch(() => ''))
    // Left by one that was stopped.
    if (holder && !isRunning(holder)) await rm(LOCK, { force: true })
    else await pause(500)
  }
  try {
    return await work()
  } finally {
    await rm(LOCK, { force: true })
  }
}

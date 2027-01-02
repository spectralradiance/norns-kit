import { fork, type ChildProcess } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { INSTALLED, type App } from './apps.ts'
import { folderOf } from './swap.ts'

interface Running {
  child: ChildProcess
  /** When the version it's from was made. */
  made: number
}

/** How long one gets to finish what it's saving, before it's stopped. */
const FINISH_MS = 15_000

/**
 * Keeps going what installed apps do while they're closed, such as Urdr's sharing with a phone.
 * Each is a script in the app that's told the system's folders as JSON, and that ends when it's
 * told `stop` or this program has gone. Whether there's anything to do is for the script to settle,
 * and so is keeping out of the app's way while that's open.
 *
 * They run on this program rather than the app's own, whose folder couldn't be replaced with a new
 * version otherwise. They're begun again after that.
 */
export class Background {
  private readonly apps: App[]
  private readonly folders: string
  private readonly again: number
  private readonly running = new Map<string, Running>()
  /** When one that failed is tried again. */
  private readonly rest = new Map<string, number>()
  private timer: NodeJS.Timeout | undefined

  constructor(apps: App[], folders: Record<string, string>, againMs = 30_000) {
    this.apps = apps.filter((a) => a.background)
    this.folders = JSON.stringify(folders)
    this.again = againMs
  }

  watch(everyMs = 2000) {
    this.check()
    this.timer = setInterval(() => this.check(), everyMs)
  }

  stop() {
    clearInterval(this.timer)
    for (const { child } of this.running.values()) this.end(child)
  }

  private check() {
    for (const app of this.apps) {
      const inside = join(folderOf(app), 'resources', 'app')
      const script = join(inside, app.background!)
      // Versions from before it did anything in the background haven't got one.
      const made = existsSync(script)
        ? statSync(join(inside, 'made.json'), { throwIfNoEntry: false })?.mtimeMs
        : undefined
      const now = this.running.get(app.id)
      // The next look begins the new one, once this has gone.
      if (now && now.made !== made) this.end(now.child)
      if (now || made === undefined || Date.now() < (this.rest.get(app.id) ?? 0)) continue
      this.begin(app, script, made)
    }
  }

  private begin(app: App, script: string, made: number) {
    mkdirSync(join(INSTALLED, '.logs'), { recursive: true })
    const log = openSync(
      join(INSTALLED, '.logs', `${app.id}-background.log`),
      // What went wrong the last time is kept.
      this.rest.has(app.id) ? 'a' : 'w',
    )
    const child = fork(script, [this.folders], {
      cwd: INSTALLED,
      // Electron is then plain Node, with no window.
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      execArgv: [],
      stdio: ['ignore', log, log, 'ipc'],
    })
    closeSync(log)
    this.running.set(app.id, { child, made })
    let over = false
    const gone = (code: number | null) => {
      if (over) return
      over = true
      this.running.delete(app.id)
      if (code === 0) this.rest.delete(app.id)
      else this.rest.set(app.id, Date.now() + this.again)
    }
    child.on('error', () => gone(null))
    child.on('exit', gone)
  }

  private readonly ending = new WeakSet<ChildProcess>()
  private end(child: ChildProcess) {
    if (this.ending.has(child)) return
    this.ending.add(child)
    if (child.connected) child.send('stop')
    setTimeout(() => child.kill(), FINISH_MS).unref()
  }
}

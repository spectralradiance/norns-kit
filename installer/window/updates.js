import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { constants, setPriority } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { APPS, SOURCES } from '../apps.ts'
import { madeFrom, readyOf, swapIn } from '../swap.ts'

/** How long the folders are left to settle after something is committed, as more often follows. */
const SETTLE = Number(process.env.NORN_SETTLE ?? 20_000)

const REPOS = [...new Set(APPS.map((a) => a.repo)), 'norns-kit']
/** Changes when something is committed on any main branch. */
const mains = () =>
  REPOS.flatMap((repo) =>
    ['refs/heads/main', 'packed-refs'].map(
      (file) => statSync(join(SOURCES, repo, '.git', file), { throwIfNoEntry: false })?.mtimeMs,
    ),
  ).join()

/** Tries at putting one in before it counts as waiting. */
const GRACE = 5
const waiting = ({ id, name }) => ({
  id,
  state: 'waiting',
  message: `Ready. It goes in when you close ${name}.`,
})

/**
 * Builds new versions with installer/cli.ts, and puts each in once its app is closed.
 * `tell` hears how it goes, as { id, state, message }.
 */
export class Updates {
  /** The last that was said of each app. */
  news = new Map()
  #tell
  #child
  #checking
  /** Built, and waiting for their apps to be closed, with how often they've been tried. */
  #ready = new Map()

  constructor(tell) {
    this.#tell = tell
    void this.#putIn()
  }

  #say(news) {
    this.news.set(news.id, news)
    this.#tell(news)
  }

  /** Looks for new versions and builds them. Resolves to what went wrong, if not with an app. */
  check() {
    return (this.#checking ??= this.#build().finally(() => (this.#checking = undefined)))
  }

  #build() {
    return new Promise((done) => {
      const cli = join(import.meta.dirname, '..', 'cli.ts')
      const child = spawn('node', [cli, '--prepare'], { windowsHide: true })
      this.#child = child
      // So that what you're doing comes first.
      if (child.pid) setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL)
      let trouble = ''
      let said = false
      createInterface({ input: child.stdout }).on('line', (line) => {
        let news
        try {
          news = JSON.parse(line)
        } catch {
          return console.log(line)
        }
        said = true
        // It isn't touched while it's being built anew.
        if (news.state === 'building') this.#ready.delete(news.id)
        if (news.state === 'ready') {
          const tries = this.#ready.get(news.id) ?? 0
          this.#ready.set(news.id, tries)
          // Found again, by looking while its app is still open.
          if (tries > GRACE) return this.#say(waiting(APPS.find((a) => a.id === news.id)))
        }
        this.#say(news)
      })
      child.stderr.on('data', (text) => (trouble += text))
      child.on('error', (e) =>
        done(e.code === 'ENOENT' ? 'Node.js is needed to update, and isn’t installed.' : e.message),
      )
      child.on('close', (code) => {
        this.#child = undefined
        done(code !== 0 && !said ? `The update couldn’t start. ${trouble.slice(0, 400)}` : null)
      })
    })
  }

  /** Often, so that an app that's closed and opened again straight away is the new one. */
  async #putIn() {
    for (const [id, tries] of this.#ready) {
      const app = APPS.find((a) => a.id === id)
      try {
        if (!(await madeFrom(readyOf(app)))) this.#ready.delete(id)
        else if (await swapIn(app)) {
          this.#ready.delete(id)
          this.#say({ id, state: 'done', message: 'Updated' })
        } else {
          this.#ready.set(id, tries + 1)
          // A moment's grace, as a virus scanner can hold on to a folder too.
          if (tries === GRACE) this.#say(waiting(app))
        }
      } catch (e) {
        this.#ready.delete(id)
        this.#say({ id, state: 'failed', message: e.message })
      }
    }
    setTimeout(() => void this.#putIn(), 400)
  }

  /** Checks now and whenever something is committed. */
  watch() {
    let seen = mains()
    let due = Date.now() + SETTLE
    setInterval(() => {
      const now = mains()
      if (now !== seen) {
        seen = now
        due = Date.now() + SETTLE
      }
      if (due === undefined || Date.now() < due || this.#checking) return
      due = undefined
      void this.check()
    }, 2000)
  }

  /** What was being built is left, and begun again next time. */
  stop() {
    if (this.#child?.pid)
      spawn('taskkill', ['/pid', String(this.#child.pid), '/t', '/f'], { windowsHide: true })
  }
}

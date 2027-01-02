import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { APPS, INSTALLED, SOURCES, UPDATER } from './apps.ts'
import { install, isInstalled, type State } from './install.ts'
import { makeProgram } from './program.ts'

/**
 * `node installer/cli.ts` updates every installed app. With names (urdr, verdandi…) it installs or
 * updates those, and with --folder it makes them from their folders as they stand, with work that
 * isn't committed. --updater installs the window that does this with a click.
 *
 * It says how it's going in lines of JSON, for that window.
 */
const args = process.argv.slice(2)
const named = args.filter((a) => !a.startsWith('--'))
const unknown = named.filter((n) => !APPS.some((a) => a.id === n))
if (unknown.length > 0) throw new Error(`There’s no app called ${unknown.join(', ')}.`)

if (args.includes('--updater')) {
  const folder = join(INSTALLED, UPDATER)
  await rm(folder, { recursive: true, force: true })
  await makeProgram({
    electron: join(SOURCES, 'urdr-reader', 'node_modules', 'electron', 'dist'),
    folder,
    name: UPDATER,
    version: '1.0.0',
    icon: join(import.meta.dirname, 'window', 'icon.svg'),
  })
  // Only a way in: the window itself is the one in norns-kit, so it's never out of date.
  const inside = join(folder, 'resources', 'app')
  await mkdir(inside, { recursive: true })
  await writeFile(
    join(inside, 'package.json'),
    JSON.stringify({
      name: 'norn-apps-updater',
      version: '1.0.0',
      type: 'module',
      main: 'main.js',
    }),
  )
  const window = new URL('window/main.js', import.meta.url).href
  await writeFile(join(inside, 'main.js'), `await import(${JSON.stringify(window)})\n`)
  console.log(JSON.stringify({ id: 'updater', state: 'done', message: 'Installed' }))
}

const chosen = APPS.filter((a) => (named.length > 0 ? named.includes(a.id) : isInstalled(a)))
const updaterOnly = args.includes('--updater') && named.length === 0
/** One builds at a time, but one that waits to be closed holds up none of the others. */
let builder = Promise.resolve()
await Promise.all(
  (updaterOnly ? [] : chosen).map((app) => {
    const before = builder
    let free = () => {}
    builder = new Promise((done) => (free = done))
    const tell = (state: State, message: string) => {
      if (state === 'waiting') free()
      console.log(JSON.stringify({ id: app.id, state, message }))
    }
    return before
      .then(() => install(app, tell, args.includes('--folder')))
      .catch((e: unknown) => {
        process.exitCode = 1
        tell('failed', e instanceof Error ? e.message : String(e))
      })
      .finally(free)
  }),
)

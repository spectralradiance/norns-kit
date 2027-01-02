import { homedir } from 'node:os'
import { join } from 'node:path'

/** How one app is built from its folder, and what of that it runs on. */
export interface App {
  id: string
  /** What Windows calls it: its program, its shortcut and its folder. */
  name: string
  about: string
  /** Its repository's folder, beside norns-kit, and where in that its package is. */
  repo: string
  dir: string
  /** Run in order, by Node, from the packages installed in the app's folder. */
  build: string[][]
  /** What is installed, from its package's folder. */
  files: string[]
  icon: string
  /** Needed to build it, but not in Git. */
  uncommitted?: string[]
  /** Written beside its package before building. */
  extra?: Record<string, string>
  /** What it does while it's closed: a script among its files. See background.ts. */
  background?: string
  /** What the chat in Gjallarhorn looks things up in it with: a script among its files. See ask.ts. */
  assistant?: string
  /** Built with a copy of its packages, as its tools refuse links that lead out of its folder. */
  ownPackages?: boolean
  /** It tells Windows that it's called by its program's path, as its shortcut then has to. */
  namedByPath?: boolean
}

const VITE = ['node_modules/vite/bin/vite.js', 'build']
const DESKTOP = ['desktop/run.ts', '--build']

export const APPS: App[] = [
  {
    id: 'urdr',
    name: 'Urdr',
    about: 'Reading, listening and your library',
    repo: 'urdr-reader',
    dir: '.',
    build: [VITE, DESKTOP],
    files: ['dist', 'dist-desktop', 'desktop/icon.png', 'desktop/transcribe.py'],
    icon: 'desktop/icon.png',
    // The free books, which are made by a script.
    uncommitted: ['public/library'],
    background: 'dist-desktop/background.js',
    assistant: 'dist-desktop/assistant.js',
  },
  {
    id: 'verdandi',
    name: 'Verdandi',
    about: 'Writing',
    repo: 'verdandi-writer',
    dir: 'app',
    build: [
      ['node_modules/electron-vite/bin/electron-vite.js', 'build', '-c', 'installed.config.ts'],
    ],
    files: ['out', 'resources'],
    icon: 'resources/icon.png',
    assistant: 'out/main/assistant.js',
    extra: {
      // Everything goes in the one file, so the app doesn't need node_modules beside it.
      'installed.config.ts': `import config from './electron.vite.config.ts'
export default { ...config, main: { ...config.main, build: { ...config.main?.build, externalizeDeps: false } } }
`,
    },
  },
  {
    id: 'valkyrie',
    name: 'Valkyrie',
    about: 'Projects, tasks, hours and money',
    repo: 'valkyrie-projects',
    dir: '.',
    build: [VITE, DESKTOP],
    files: ['dist', 'dist-desktop', 'desktop/icon.png'],
    icon: 'desktop/icon.png',
    assistant: 'dist-desktop/assistant.js',
  },
  {
    id: 'fylgja',
    name: 'Fylgja',
    about: 'Self-care',
    repo: 'fylgja-care',
    dir: '.',
    build: [VITE, DESKTOP],
    files: ['dist', 'dist-desktop', 'desktop/icon.png'],
    icon: 'desktop/icon.png',
    namedByPath: true,
  },
  {
    id: 'skuldr',
    name: 'Skuldr',
    about: 'People, and publishing',
    repo: 'skuldr-social',
    dir: '.',
    build: [['node_modules/next/dist/bin/next', 'build', 'apps/web'], DESKTOP],
    files: ['dist-server', 'dist-desktop', 'desktop/icon.png'],
    icon: 'desktop/icon.png',
    assistant: 'dist-desktop/assistant.js',
    ownPackages: true,
  },
]

/** The program that updates them, named after the horn that's heard in all the worlds. */
export const UPDATER = 'Gjallarhorn'

/** The folder the apps' own folders are in. */
export const SOURCES = process.env.NORN_SOURCES ?? join(import.meta.dirname, '..', '..')
/** Where they're installed: not in AppData, parts of which Windows shows to one program only. */
export const INSTALLED = process.env.NORN_INSTALLED ?? join(homedir(), 'Norn apps')

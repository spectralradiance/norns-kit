import { existsSync } from 'node:fs'
import { readdir, readFile, realpath } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { SOURCES, type App } from './apps.ts'
import { git, linkPackages, unpack } from './folders.ts'

/**
 * The packages the apps take straight from norns-kit, which is beside them. An app is built with
 * what's committed of those too, as they may be in the middle of being changed.
 */
const KIT = 'norns-kit'
const SCOPE = '@norn-apps'

export interface Shared {
  /** norns-kit's commit, or null when the app uses nothing from there. */
  commit: string | null
  /** Folders in norns-kit/packages, each after those it uses itself. */
  packages: string[]
  /** Changes when any of them does. */
  version: string
}

interface About {
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

export async function sharedBy(app: App): Promise<Shared> {
  const scope = join(SOURCES, app.repo, app.dir, 'node_modules', SCOPE)
  const kit = join(SOURCES, KIT, 'packages')
  const direct: string[] = []
  if (existsSync(scope) && existsSync(kit)) {
    const home = await realpath(kit)
    for (const name of await readdir(scope)) {
      const real = await realpath(join(scope, name))
      if (dirname(real) === home) direct.push(basename(real))
    }
  }
  if (direct.length === 0) return { commit: null, packages: [], version: '' }

  const commit = await git(KIT, 'rev-parse', 'refs/heads/main')
  const packages: string[] = []
  const add = async (name: string) => {
    if (packages.includes(name)) return
    const text = await git(KIT, 'show', `${commit}:packages/${name}/package.json`).catch(() => {
      throw new Error(`It uses ${name} from norns-kit, which isn’t committed there yet.`)
    })
    const about = JSON.parse(text) as About
    for (const other of Object.keys({ ...about.dependencies, ...about.peerDependencies }))
      if (other.startsWith(`${SCOPE}/`)) await add(other.slice(SCOPE.length + 1))
    packages.push(name)
  }
  for (const name of direct.toSorted()) await add(name)
  const trees = await Promise.all(
    packages.map((name) => git(KIT, 'rev-parse', `${commit}:packages/${name}`)),
  )
  return { commit, packages, version: packages.map((name, i) => `${name}@${trees[i]}`).join(' ') }
}

/** Where they are in norns-kit, as they are now. */
export const nowShared = ({ packages }: Shared) =>
  new Map(packages.map((name) => [`${SCOPE}/${name}`, join(SOURCES, KIT, 'packages', name)]))

/** Builds them in `copy`. Resolves to where each is, by the name it's used by. */
export async function buildShared(
  { commit, packages }: Shared,
  copy: string,
  runNode: (args: string[], cwd: string) => Promise<void>,
): Promise<Map<string, string>> {
  const made = new Map(packages.map((name) => [`${SCOPE}/${name}`, join(copy, 'packages', name)]))
  if (!commit) return made
  await unpack(KIT, commit, copy, 'packages')
  const source = join(SOURCES, KIT)
  await linkPackages(join(source, 'node_modules'), join(copy, 'node_modules'), made)
  for (const name of packages) {
    const [folder, own] = [join(copy, 'packages', name), join('packages', name, 'node_modules')]
    if (existsSync(join(source, own)))
      await linkPackages(join(source, own), join(copy, own), new Map())
    const about = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8')) as About
    if (about.scripts?.build)
      await runNode(
        [join(source, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.json'],
        folder,
      )
  }
  return made
}

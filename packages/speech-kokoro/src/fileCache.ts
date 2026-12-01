// Kokoro's model files, kept in the Origin Private File System rather than Cache Storage.
// Chromium (Chrome, Edge, Electron) refuses Cache Storage entries much over 250 MB, and the
// full-precision model is 326 MB: Transformers.js only warns when it can't store it, so it
// was downloaded again every session. A file in OPFS has no such limit.

/** The parts of the Web Cache API that Transformers.js (as `env.customCache`) and this package use. */
export type ModelCache = {
  match(url: string): Promise<Response | undefined>
  put(url: string, response: Response): Promise<void>
  delete(url: string): Promise<boolean>
}

const FOLDER = 'kokoro-models'

/** The URL's host and path as folder names, so each file has a place of its own. */
function pathOf(url: string): string[] {
  const { host, pathname } = new URL(url)
  return [host, ...pathname.split('/').filter(Boolean).map(decodeURIComponent)]
}

type Directory = FileSystemDirectoryHandle

async function folder(
  root: Directory,
  names: string[],
  create: boolean,
): Promise<Directory | null> {
  let dir = root
  for (const name of names) {
    try {
      dir = await dir.getDirectoryHandle(name, { create })
    } catch {
      return null
    }
  }
  return dir
}

/**
 * A ModelCache on OPFS, or null where there's none (an old browser, or a sandbox without
 * storage). Works on the page and in workers. `root` is replaceable in tests.
 */
export async function opfsModelCache(root?: Directory): Promise<ModelCache | null> {
  let base: Directory | null
  try {
    const top = root ?? (await globalThis.navigator?.storage?.getDirectory?.())
    base = top ? await folder(top, [FOLDER], true) : null
  } catch {
    base = null
  }
  if (!base) return null
  const dir = base

  async function handle(url: string, create: boolean) {
    const names = pathOf(url)
    const parent = await folder(dir, names.slice(0, -1), create)
    if (!parent) return null
    try {
      return {
        parent,
        name: names.at(-1)!,
        file: await parent.getFileHandle(names.at(-1)!, { create }),
      }
    } catch {
      return null
    }
  }

  return {
    async match(url) {
      const found = await handle(url, false)
      if (!found) return undefined
      const file = await found.file.getFile()
      // An empty file is a write that never finished.
      if (file.size === 0) return undefined
      return new Response(file, {
        headers: {
          'content-length': String(file.size),
          'content-type': 'application/octet-stream',
        },
      })
    },

    async put(url, response) {
      const found = await handle(url, true)
      if (!found) throw new Error(`Can't store ${url}`)
      // The writable goes to a swap file: the file changes only when it's closed.
      const writable = await found.file.createWritable()
      try {
        if (response.body) await response.body.pipeTo(writable)
        else await writable.close()
      } catch (error) {
        await writable.abort().catch(() => {})
        throw error
      }
    },

    async delete(url) {
      const found = await handle(url, false)
      if (!found) return false
      await found.parent.removeEntry(found.name)
      return true
    },
  }
}

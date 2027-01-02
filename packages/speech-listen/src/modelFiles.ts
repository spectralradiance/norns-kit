// Speech models on disk, for the desktop apps' own side (Node). They're kept in one folder for all the
// Norn apps on a computer, so that each model is downloaded once.

import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'

import { KOKORO, type Model, only, SILERO, WHISPER_BASE, WHISPER_SMALL } from './models.ts'

/**
 * Where they are, as <maker>/<model>/<version>/<file>, so that apps which need different versions
 * don't get in each other's way. Only models go here, and never anything of the user's.
 */
export const sharedModels = () =>
  join(
    process.platform === 'win32'
      ? (process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'))
      : process.platform === 'darwin'
        ? join(homedir(), 'Library', 'Application Support')
        : (process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share')),
    'Norns',
    'speech-models',
  )

export interface ModelFile {
  /** As a page asks for it: <maker>/<model>/<file>. */
  name: string
  /** Where it is in the folder. */
  at: string
  url: string
  size: number
  hash: string
}

/**
 * The files for listening and speaking: all of them, or those for one device or some voices. With
 * `speaking` false, only the ones for listening.
 */
export function speechModels(
  want: { device?: Model['device']; voices?: readonly string[]; speaking?: boolean } = {},
) {
  const fits = (device?: Model['device']) => !want.device || !device || device === want.device
  return [SILERO, WHISPER_SMALL, WHISPER_BASE, KOKORO]
    .filter((m) => fits(m.device) && (m !== KOKORO || want.speaking !== false))
    .flatMap(({ model, version, files }) =>
      files
        .filter(([path]) => {
          const voice = /^voices\/(\w+)\.bin$/.exec(path)?.[1]
          if (voice) return !want.voices || want.voices.includes(voice)
          return fits(path === 'onnx/model.onnx' && model === KOKORO.model ? 'webgpu' : only[path])
        })
        .map(([path, size, hash]): ModelFile => ({
          name: `${model}/${path}`,
          at: `${model}/${version}/${path}`,
          url: `https://huggingface.co/${model}/resolve/${version}/${path}`,
          size,
          hash,
        })),
    )
}

export interface ModelsState {
  state: 'none' | 'getting' | 'ready'
  /** In bytes. */
  size: number
  done?: number
  problem?: string
}

/** Checks a file as it passes: SHA-256, or Git's SHA-1 of a file, by how long the fingerprint is. */
function checker({ size, hash }: ModelFile) {
  const made = createHash(hash.length === 40 ? 'sha1' : 'sha256')
  if (hash.length === 40) made.update(`blob ${size}\0`)
  return {
    add: (chunk: Uint8Array) => void made.update(chunk),
    right: () => made.digest('hex') === hash,
  }
}

export function modelFiles(files: readonly ModelFile[], folder = sharedModels()) {
  const at = (file: ModelFile) => join(folder, ...file.at.split('/'))
  const size = files.reduce((sum, file) => sum + file.size, 0)
  let getting: { stop: AbortController; done: number } | undefined
  let problem: string | undefined

  const has = (file: ModelFile) =>
    stat(at(file)).then(
      (found) => found.size === file.size,
      () => false,
    )

  /** Downloads a file, keeping it as it passes. Only a whole and right one gets its name. */
  async function* download(file: ModelFile, signal?: AbortSignal): AsyncGenerator<Uint8Array> {
    const response = await fetch(file.url, { signal })
    if (!response.ok || !response.body) throw new Error(`Hugging Face said ${response.status}.`)
    const part = `${at(file)}.${randomUUID()}.part`
    await mkdir(dirname(part), { recursive: true })
    const kept = await open(part, 'w')
    const check = checker(file)
    let whole = false
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        check.add(chunk)
        await kept.writeFile(chunk)
        yield chunk
      }
      if (!check.right()) throw new Error('A file wasn’t what it should be, so it was thrown away.')
      whole = true
    } finally {
      await kept.close()
      if (whole) {
        // Another app may have got it meanwhile, and be using it.
        await rename(part, at(file)).catch(async (error: unknown) => {
          await rm(part, { force: true })
          if (!(await has(file))) throw error
        })
      } else await rm(part, { force: true })
    }
  }

  return {
    async state(): Promise<ModelsState> {
      if (getting) return { state: 'getting', done: getting.done, size }
      const all = await Promise.all(files.map(has))
      return { state: all.every(Boolean) ? 'ready' : 'none', size, ...(problem && { problem }) }
    },
    /** Downloads what isn't there yet. */
    async get() {
      if (getting) return
      const stop = new AbortController()
      const mine = (getting = { stop, done: 0 })
      problem = undefined
      try {
        for (const file of files) {
          if (await has(file)) mine.done += file.size
          else for await (const chunk of download(file, stop.signal)) mine.done += chunk.length
        }
      } catch (error) {
        if (!stop.signal.aborted)
          problem = `The download didn’t finish. ${error instanceof Error ? error.message : String(error)}`
      } finally {
        getting = undefined
      }
    },
    stop: () => getting?.stop.abort(),
    /** Takes away only these files, as another app can have others here. */
    async remove() {
      getting?.stop.abort()
      problem = undefined
      for (const file of files) await rm(at(file), { force: true })
    },
    /**
     * A file, for a page that asks for it by name. With `fetching`, one that isn't there yet is
     * downloaded as it's handed over, so the page can show how far it is.
     */
    async respond(name: string, { fetching = false } = {}): Promise<Response> {
      const file = files.find((f) => f.name === name)
      const there = file && (await has(file))
      if (!file || (!there && !fetching)) return new Response('Not found', { status: 404 })
      const body = there
        ? createReadStream(at(file))
        : Readable.from(download(file), { objectMode: false })
      return new Response(Readable.toWeb(body) as unknown as ReadableStream, {
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(file.size),
          // It's on this disk already.
          'cache-control': 'no-store',
        },
      })
    },
  }
}

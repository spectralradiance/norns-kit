// What of Kokoro is downloaded, and downloading or deleting it, for a settings page. It works
// where the engine looks, keyed by Hugging Face URLs: the model in OPFS (see fileCache.ts), or
// Cache Storage where there's no OPFS, and the voices in Cache Storage, where kokoro-js keeps
// them. So it works on the page, without the worker, and the engine finds what it downloads.

import { KOKORO_MODEL } from './engine.ts'
import { type ModelCache, opfsModelCache } from './fileCache.ts'
import type { Device, Precision } from './protocol.ts'
import { KOKORO_VOICES } from './voices.ts'

/** Where Transformers.js keeps model files by default, and Kokoro's where there's no OPFS. */
export const MODEL_CACHE = 'transformers-cache'
/** Where kokoro-js keeps voices. It always loads them from Kokoro's own repository. */
export const VOICE_CACHE = 'kokoro-voices'

const HUB = 'https://huggingface.co'
const fileUrl = (model: string, file: string) => `${HUB}/${model}/resolve/main/${file}`
const voiceUrl = (id: string) => fileUrl(KOKORO_MODEL, `voices/${id}.bin`)

/** The files every variant of the model also needs. */
const SHARED_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json']

export type KokoroVariant = {
  precision: Extract<Precision, 'fp32' | 'q8'>
  /** The ONNX file in the model's repository. */
  file: string
  /** Roughly how much it downloads, before it has. */
  approxBytes: number
  /** The device the engine uses it on by default. */
  device: Device
}

/** The model as the engine loads it by default: full precision on the GPU, 8-bit on the CPU. */
export const KOKORO_VARIANTS: readonly KokoroVariant[] = [
  { precision: 'fp32', file: 'onnx/model.onnx', approxBytes: 326_000_000, device: 'webgpu' },
  { precision: 'q8', file: 'onnx/model_quantized.onnx', approxBytes: 92_400_000, device: 'wasm' },
]

/** Each voice is a small table of numbers. */
export const KOKORO_VOICE_BYTES = 522_240

export type KokoroFilesSnapshot = {
  /** False until the first look at the caches has finished. */
  checked: boolean
  /** Bytes stored for each variant of the model, or null where it isn't stored. */
  models: Readonly<Record<KokoroVariant['precision'], number | null>>
  /** Bytes stored for each downloaded voice, by id. */
  voices: Readonly<Record<string, number>>
  /** Downloads under way, by key ('model:fp32', 'voice:af_heart', 'voices' for several): the fraction done, if known. */
  downloading: Readonly<Record<string, number | null>>
  /** The last download or deletion that failed. */
  error: string | null
}

export type KokoroFiles = {
  subscribe(listener: () => void): () => void
  getSnapshot(): KokoroFilesSnapshot
  /** Looks at the caches again (after the engine has downloaded something itself, say). */
  refresh(): Promise<void>
  downloadModel(precision: KokoroVariant['precision']): Promise<void>
  /** Deletes a variant; the files it shares with the other go once neither is stored. */
  deleteModel(precision: KokoroVariant['precision']): Promise<void>
  downloadVoice(id: string): Promise<void>
  /** Downloads the voices not stored yet, together, under the key 'voices'. */
  downloadVoices(ids: readonly string[]): Promise<void>
  deleteVoice(id: string): Promise<void>
  /** Stops a download by its key; nothing of it is kept. */
  cancel(key: string): void
}

export type KokoroFilesOptions = {
  model?: string
  /** Replaceable in tests. */
  caches?: CacheStorage
  /** Replaceable in tests; null keeps the model in Cache Storage. */
  modelCache?: ModelCache | null
  fetch?: typeof fetch
}

const variant = (precision: KokoroVariant['precision']) =>
  KOKORO_VARIANTS.find((item) => item.precision === precision)!

async function sizeOf(response: Response | undefined): Promise<number | null> {
  if (!response) return null
  const length = Number(response.headers.get('content-length'))
  return length > 0 ? length : (await response.blob()).size
}

/** Asks the browser to keep what's downloaded through storage pressure; best effort. */
function persist() {
  void globalThis.navigator?.storage?.persist?.().catch(() => {})
}

/**
 * Kokoro's downloads as a store (subscribe/getSnapshot, for React's useSyncExternalStore).
 * Make one per app: downloads go on while no page shows them.
 */
export function kokoroFiles(options: KokoroFilesOptions = {}): KokoroFiles {
  const model = options.model ?? KOKORO_MODEL
  const storage = () => options.caches ?? globalThis.caches
  let modelCache: Promise<ModelCache | null> | null = null
  /** The model's store, as the worker picks it; the voices are always in Cache Storage. */
  async function open(cacheName: string): Promise<ModelCache> {
    if (cacheName === MODEL_CACHE) {
      modelCache ??=
        options.modelCache === undefined ? opfsModelCache() : Promise.resolve(options.modelCache)
      const files = await modelCache
      if (files) return files
    }
    return storage().open(cacheName)
  }
  const listeners = new Set<() => void>()
  /** Running downloads, by key, to cancel them. */
  const controllers = new Map<string, AbortController>()
  let snapshot: KokoroFilesSnapshot = {
    checked: false,
    models: { fp32: null, q8: null },
    voices: {},
    downloading: {},
    error: null,
  }

  const update = (change: Partial<KokoroFilesSnapshot>) => {
    snapshot = { ...snapshot, ...change }
    for (const listener of listeners) listener()
  }
  const setDownloading = (key: string, fraction: number | null | undefined) => {
    const downloading = { ...snapshot.downloading }
    if (fraction === undefined) delete downloading[key]
    else downloading[key] = fraction
    update({ downloading })
  }

  async function refresh() {
    const caches = storage()
    if (!caches) return update({ checked: true })
    const models = await open(MODEL_CACHE)
    if (await modelCache) {
      // Copies Transformers.js kept in Cache Storage before the model moved to OPFS.
      const old = await caches.open(MODEL_CACHE)
      for (const file of [...SHARED_FILES, ...KOKORO_VARIANTS.map((item) => item.file)])
        await old.delete(fileUrl(model, file))
    }
    const shared = await Promise.all(SHARED_FILES.map((file) => models.match(fileUrl(model, file))))
    const complete = shared.every(Boolean)
    const sizes: Record<string, number | null> = {}
    for (const item of KOKORO_VARIANTS) {
      const size = await sizeOf(await models.match(fileUrl(model, item.file)))
      sizes[item.precision] = complete ? size : null
    }
    const voiceCache = await caches.open(VOICE_CACHE)
    const voices: Record<string, number> = {}
    for (const voice of KOKORO_VOICES) {
      const size = await sizeOf(await voiceCache.match(voiceUrl(voice.id)))
      if (size !== null) voices[voice.id] = size
    }
    update({ checked: true, models: { fp32: sizes.fp32 ?? null, q8: sizes.q8 ?? null }, voices })
  }

  /** Downloads URLs into a cache, reporting progress under `key`; all or nothing. */
  async function download(key: string, cacheName: string, urls: string[]) {
    if (key in snapshot.downloading) return
    const controller = new AbortController()
    controllers.set(key, controller)
    const get = (url: string) =>
      (options.fetch ?? globalThis.fetch)(url, { signal: controller.signal })
    setDownloading(key, null)
    update({ error: null })
    persist()
    try {
      const cache = await open(cacheName)
      const missing: string[] = []
      for (const url of urls) if (!(await cache.match(url))) missing.push(url)
      const responses = await Promise.all(
        missing.map(async (url) => {
          const response = await get(url)
          if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`)
          return { url, response, total: Number(response.headers.get('content-length')) || 0 }
        }),
      )
      const total = responses.reduce((sum, item) => sum + item.total, 0)
      let loaded = 0
      const bodies = await Promise.all(
        responses.map(async ({ url, response }) => {
          const chunks: BlobPart[] = []
          const reader = response.body!.getReader()
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            chunks.push(value)
            loaded += value.byteLength
            setDownloading(key, total ? Math.min(loaded / total, 1) : null)
          }
          const type = response.headers.get('content-type') ?? 'application/octet-stream'
          return { url, body: new Blob(chunks, { type }) }
        }),
      )
      // Stored only once every file is in, so a cancelled download leaves nothing half there.
      for (const { url, body } of bodies) {
        await cache.put(
          url,
          new Response(body, {
            headers: { 'content-type': body.type, 'content-length': String(body.size) },
          }),
        )
      }
    } catch (error) {
      if (!controller.signal.aborted)
        update({ error: error instanceof Error ? error.message : String(error) })
    } finally {
      controllers.delete(key)
      setDownloading(key, undefined)
      await refresh()
    }
  }

  async function remove(cacheName: string, urls: string[]) {
    const cache = await open(cacheName)
    for (const url of urls) await cache.delete(url)
    await refresh()
  }

  const files: KokoroFiles = {
    subscribe(listener) {
      listeners.add(listener)
      if (!snapshot.checked) void refresh().catch(() => update({ checked: true }))
      return () => void listeners.delete(listener)
    },
    getSnapshot: () => snapshot,
    refresh,

    downloadModel: (precision) =>
      download(`model:${precision}`, MODEL_CACHE, [
        ...SHARED_FILES.map((file) => fileUrl(model, file)),
        fileUrl(model, variant(precision).file),
      ]),

    async deleteModel(precision) {
      const others = KOKORO_VARIANTS.filter(
        (item) => item.precision !== precision && snapshot.models[item.precision] !== null,
      )
      await remove(MODEL_CACHE, [
        fileUrl(model, variant(precision).file),
        ...(others.length ? [] : SHARED_FILES.map((file) => fileUrl(model, file))),
      ])
    },

    downloadVoice: (id) => download(`voice:${id}`, VOICE_CACHE, [voiceUrl(id)]),

    downloadVoices: (ids) =>
      download('voices', VOICE_CACHE, ids.filter((id) => !(id in snapshot.voices)).map(voiceUrl)),

    deleteVoice: (id) => remove(VOICE_CACHE, [voiceUrl(id)]),

    cancel: (key) => controllers.get(key)?.abort(),
  }
  return files
}

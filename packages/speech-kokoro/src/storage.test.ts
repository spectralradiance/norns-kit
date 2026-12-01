import { describe, expect, it } from 'vitest'

import { kokoroFiles, MODEL_CACHE, VOICE_CACHE } from './storage.ts'

const MODEL = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/'

/** Cache Storage in memory. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>()
  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map())
      const store = stores.get(name)!
      return {
        match: async (url: string) => store.get(url)?.clone(),
        put: async (url: string, response: Response) => void store.set(url, response),
        delete: async (url: string) => store.delete(url),
      }
    },
  } as unknown as CacheStorage
  const keys = (name: string) =>
    [...(stores.get(name)?.keys() ?? [])].map((url) => url.replace(MODEL, ''))
  return { caches, keys }
}

/** A promise and the function that settles it. */
function deferred() {
  let settle: (() => void) | undefined
  const promise = new Promise<void>((resolve) => {
    settle = resolve
  })
  return { promise, resolve: () => settle?.() }
}

/** A network that serves `size` bytes per file, in two chunks, and records what it was asked. */
function fakeFetch({ size = 10, hold = false } = {}) {
  const asked: string[] = []
  const { promise: held, resolve: release } = deferred()
  const fetch = (async (url: string, init?: RequestInit) => {
    asked.push(url.replace(MODEL, ''))
    const signal = init?.signal
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(new Uint8Array(size / 2))
        if (hold) await held
        if (signal?.aborted) return controller.error(new DOMException('Aborted', 'AbortError'))
        controller.enqueue(new Uint8Array(size / 2))
        controller.close()
      },
    })
    return new Response(body, { headers: { 'content-length': String(size) } })
  }) as typeof globalThis.fetch
  return { fetch, asked, release }
}

describe('kokoroFiles', () => {
  it('downloads a variant of the model with the files it needs, reporting progress', async () => {
    const { caches, keys } = fakeCaches()
    const net = fakeFetch({ hold: true })
    const files = kokoroFiles({ caches, fetch: net.fetch })
    const seen: (number | null)[] = []
    files.subscribe(() => {
      const fraction = files.getSnapshot().downloading['model:q8']
      if (fraction !== undefined) seen.push(fraction)
    })

    const done = files.downloadModel('q8')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(keys(MODEL_CACHE)).toEqual([]) // nothing stored until all of it is in
    net.release()
    await done

    expect(net.asked.toSorted()).toEqual(
      [
        'config.json',
        'onnx/model_quantized.onnx',
        'tokenizer.json',
        'tokenizer_config.json',
      ].toSorted(),
    )
    expect(seen).toContain(0.5)
    expect(files.getSnapshot().models).toEqual({ fp32: null, q8: 10 })
    expect(files.getSnapshot().downloading).toEqual({})
  })

  it('keeps the shared files until neither variant is stored', async () => {
    const { caches, keys } = fakeCaches()
    const files = kokoroFiles({ caches, fetch: fakeFetch().fetch })
    await files.downloadModel('q8')
    await files.downloadModel('fp32')

    await files.deleteModel('fp32')
    expect(files.getSnapshot().models).toEqual({ fp32: null, q8: 10 })
    expect(keys(MODEL_CACHE)).toContain('config.json')

    await files.deleteModel('q8')
    expect(keys(MODEL_CACHE)).toEqual([])
  })

  it('downloads, lists and deletes voices', async () => {
    const { caches } = fakeCaches()
    const net = fakeFetch()
    const files = kokoroFiles({ caches, fetch: net.fetch })
    await files.downloadVoice('af_heart')
    await files.downloadVoices(['af_heart', 'bf_emma'])
    expect(net.asked).toEqual(['voices/af_heart.bin', 'voices/bf_emma.bin'])
    expect(files.getSnapshot().voices).toEqual({ af_heart: 10, bf_emma: 10 })

    await files.deleteVoice('af_heart')
    expect(files.getSnapshot().voices).toEqual({ bf_emma: 10 })
  })

  it('keeps nothing of a cancelled download, and reports no error for it', async () => {
    const { caches, keys } = fakeCaches()
    const net = fakeFetch({ hold: true })
    const files = kokoroFiles({ caches, fetch: net.fetch })
    const done = files.downloadVoice('af_heart')
    await new Promise((resolve) => setTimeout(resolve, 0))
    files.cancel('voice:af_heart')
    net.release()
    await done
    expect(keys(VOICE_CACHE)).toEqual([])
    expect(files.getSnapshot().error).toBeNull()
    expect(files.getSnapshot().downloading).toEqual({})
  })

  it('reports a failed download', async () => {
    const { caches } = fakeCaches()
    const fetch = (async () => new Response('', { status: 503 })) as typeof globalThis.fetch
    const files = kokoroFiles({ caches, fetch })
    await files.downloadVoice('af_heart')
    expect(files.getSnapshot().error).toMatch(/503/)
    expect(files.getSnapshot().voices).toEqual({})
  })
})

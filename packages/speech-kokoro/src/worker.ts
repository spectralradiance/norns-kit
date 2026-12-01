// The Kokoro model, in a worker so making audio never stalls the page. Requests are handled
// one at a time, in order; the page asks for the next sentence while one is playing.

import { env } from '@huggingface/transformers'
import { KokoroTTS } from 'kokoro-js'

import { opfsModelCache } from './fileCache.ts'
import type { FromWorker, LoadOptions, ToWorker } from './protocol.ts'

type Request = Extract<ToWorker, { type: 'generate' }>

const post = (message: FromWorker, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer })

let model: Promise<KokoroTTS> | null = null
let queue: Request[] = []
let working = false

/** Keeps the model in OPFS where there is one: Cache Storage can't hold the 326 MB file. */
async function useFileCache() {
  const cache = await opfsModelCache()
  if (!cache) return
  env.customCache = cache
  env.useCustomCache = true
}

function load(options: LoadOptions): Promise<KokoroTTS> {
  if (model) return model
  if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = options.assets
  // Bytes per file, so progress covers the model and its voices as they download.
  const files = new Map<string, { loaded: number; total: number }>()
  model = useFileCache().then(() =>
    KokoroTTS.from_pretrained(options.model, {
      dtype: options.precision,
      device: options.device,
      progress_callback: (info) => {
        if (info.status !== 'progress') return
        files.set(info.file, { loaded: info.loaded, total: info.total })
        let loaded = 0
        let total = 0
        for (const file of files.values()) {
          loaded += file.loaded
          total += file.total
        }
        post({ type: 'progress', loaded, total })
      },
    }),
  )
  model.then(
    () => {
      post({ type: 'ready', device: options.device })
      void work()
    },
    (error: unknown) => {
      model = null
      queue = []
      post({
        type: 'error',
        id: null,
        message: String(error instanceof Error ? error.message : error),
      })
    },
  )
  return model
}

async function work() {
  if (working) return
  working = true
  try {
    // Requests wait in the queue until the model has loaded.
    while (queue.length) {
      if (!model) break
      const request = queue.shift()!
      try {
        const tts = await model
        const audio = await tts.generate(request.text, {
          voice: request.voice as never,
          speed: request.speed,
        })
        const samples = audio.audio as Float32Array<ArrayBuffer>
        post({ type: 'audio', id: request.id, samples, rate: audio.sampling_rate }, [
          samples.buffer,
        ])
      } catch (error) {
        post({
          type: 'error',
          id: request.id,
          message: String(error instanceof Error ? error.message : error),
        })
      }
    }
  } finally {
    working = false
  }
}

self.addEventListener('message', (event: MessageEvent<ToWorker>) => {
  const message = event.data
  if (message.type === 'load') void load(message.options).catch(() => {})
  else if (message.type === 'cancel') queue = []
  else {
    queue.push(message)
    void work()
  }
})

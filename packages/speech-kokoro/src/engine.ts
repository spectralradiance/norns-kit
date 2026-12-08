// A SpeechEngine for @norn-apps/speech that speaks with Kokoro, a small neural voice model
// that runs on this device: on the GPU through WebGPU where there is one, else on the CPU.
// The model is downloaded once, on first use, and the browser keeps it.

import type { SpeechEngine, Utterance, UtteranceEvents } from '@norn-apps/speech'

import type { Device, FromWorker, Precision, ToWorker } from './protocol.ts'
import { wordTimes } from './timing.ts'
import type { KokoroVoice } from './voices.ts'

export const KOKORO_MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX'

export type KokoroStatus =
  | { state: 'idle' }
  /** Downloading or starting the model; `fraction` is null until the sizes are known. */
  | { state: 'loading'; fraction: number | null }
  | { state: 'ready'; device: Device }
  | { state: 'error'; message: string }

export type KokoroEngineOptions = {
  /** Makes the worker: `new KokoroWorker()` from `import KokoroWorker from '@norn-apps/speech-kokoro/worker?worker'`. */
  createWorker: () => Worker
  /** The URL of the folder the Vite plugin serves the ONNX Runtime files from, ending in '/'. */
  assets: string
  /** 'auto' (the default) uses the GPU through WebGPU if there is one, else the CPU. */
  device?: Device | 'auto'
  /** By default full precision on the GPU and 8-bit on the CPU, as Kokoro's authors suggest. */
  precision?: Precision
  model?: string
  /** Told whenever the model's status changes: show download progress, the device, errors. */
  onStatus?: (status: KokoroStatus) => void
  /** Plays the audio; made on first use. Replaceable in tests. */
  createAudioContext?: () => AudioContext
}

export type KokoroEngine = SpeechEngine<KokoroVoice> & {
  /** Starts downloading and loading the model, if it isn't already. Speaking does this too. */
  load(): void
  status(): KokoroStatus
  /** Stops the worker and the audio. */
  dispose(): void
}

type Audio = { samples: Float32Array; rate: number }

const keyOf = ({ text, voice, rate }: Utterance<KokoroVoice>) => `${voice?.id}|${rate}|${text}`

/** Whether this device can run Kokoro on its GPU (WebGPU), which the engine prefers. */
export async function hasWebGpu(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
  if (!gpu) return false
  try {
    return Boolean(await gpu.requestAdapter())
  } catch {
    return false
  }
}

export function kokoroEngine(options: KokoroEngineOptions): KokoroEngine {
  let worker: Worker | null = null
  let status: KokoroStatus = { state: 'idle' }
  let audio: AudioContext | null = null
  let playing: AudioBufferSourceNode | null = null
  let nextId = 1
  /** Audio asked for and not yet used, by utterance: what's being said and what's prepared. */
  let pending = new Map<string, { id: number; result: Promise<Audio> }>()
  const waiting = new Map<
    number,
    { resolve: (audio: Audio) => void; reject: (error: Error) => void }
  >()
  /** Bumped by cancel, so audio that arrives for a cancelled utterance isn't played. */
  let run = 0

  const setStatus = (next: KokoroStatus) => {
    status = next
    options.onStatus?.(next)
  }

  const send = (message: ToWorker) => worker?.postMessage(message)

  function start(): Worker {
    if (worker && status.state !== 'error') return worker
    // After a failed load (offline, say), the next request tries again from scratch.
    worker?.terminate()
    worker = options.createWorker()
    worker.addEventListener('message', (event: MessageEvent<FromWorker>) => {
      const message = event.data
      if (message.type === 'progress') {
        setStatus({
          state: 'loading',
          fraction: message.total ? message.loaded / message.total : null,
        })
      } else if (message.type === 'ready') {
        setStatus({ state: 'ready', device: message.device })
      } else if (message.type === 'audio') {
        waiting.get(message.id)?.resolve({ samples: message.samples, rate: message.rate })
        waiting.delete(message.id)
      } else if (message.id === null) {
        setStatus({ state: 'error', message: message.message })
        for (const { reject } of waiting.values()) reject(new Error(message.message))
        waiting.clear()
      } else {
        waiting.get(message.id)?.reject(new Error(message.message))
        waiting.delete(message.id)
      }
    })
    setStatus({ state: 'loading', fraction: null })
    void (async () => {
      const wanted = options.device ?? 'auto'
      const device: Device = wanted === 'auto' ? ((await hasWebGpu()) ? 'webgpu' : 'wasm') : wanted
      const precision = options.precision ?? (device === 'webgpu' ? 'fp32' : 'q8')
      send({
        type: 'load',
        options: {
          model: options.model ?? KOKORO_MODEL,
          assets: options.assets,
          device,
          precision,
        },
      })
    })()
    return worker
  }

  /** The audio for an utterance, asking the worker for it unless it already has. */
  function request(utterance: Utterance<KokoroVoice>): Promise<Audio> {
    const key = keyOf(utterance)
    const known = pending.get(key)
    if (known) return known.result
    start()
    const id = nextId++
    const result = new Promise<Audio>((resolve, reject) => waiting.set(id, { resolve, reject }))
    result.catch(() => {})
    pending.set(key, { id, result })
    // The worker holds requests until the model is loaded.
    send({
      type: 'generate',
      id,
      text: utterance.text,
      voice: utterance.voice?.id ?? 'af_heart',
      speed: utterance.rate,
    })
    return result
  }

  /** Reports each word as the audio reaches it (by estimate: see timing.ts). */
  let following: ReturnType<typeof setTimeout> | undefined

  function follow(
    context: AudioContext,
    begun: number,
    utterance: Utterance<KokoroVoice>,
    { samples, rate }: Audio,
    word: (start: number, end: number) => void,
  ) {
    const times = wordTimes(utterance.text, samples, rate, utterance.lang)
    let next = 0
    const tick = () => {
      // The audio heard now: what the context is playing, less the time to reach the speakers.
      const heard = context.currentTime - begun - (context.outputLatency || 0)
      while (next < times.length && times[next].at <= heard + 0.02) {
        const { start, end } = times[next++]
        if (next === times.length || times[next].at > heard + 0.02) word(start, end)
      }
      if (next < times.length)
        following = setTimeout(tick, Math.max(10, (times[next].at - heard) * 1000))
    }
    tick()
  }

  function stopPlaying() {
    clearTimeout(following)
    following = undefined
    if (!playing) return
    playing.onended = null
    try {
      playing.stop()
    } catch {
      // Already stopped.
    }
    playing = null
  }

  return {
    load: () => void start(),
    status: () => status,

    speak(utterance, on: UtteranceEvents) {
      const mine = run
      const key = keyOf(utterance)
      request(utterance).then(
        (sound) => {
          const { samples, rate } = sound
          pending.delete(key)
          if (mine !== run) return
          audio ??= options.createAudioContext?.() ?? new AudioContext()
          void audio.resume()
          const buffer = audio.createBuffer(1, samples.length, rate)
          buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
          const source = audio.createBufferSource()
          source.buffer = buffer
          source.connect(audio.destination)
          source.onended = () => {
            if (playing !== source) return
            playing = null
            on.end()
          }
          stopPlaying()
          playing = source
          source.start()
          if (on.word) follow(audio, audio.currentTime, utterance, sound, on.word)
        },
        () => {
          pending.delete(key)
          if (mine === run) on.error('synthesis-failed')
        },
      )
    },

    prepare(utterance) {
      void request(utterance)
    },

    cancel() {
      run += 1
      stopPlaying()
      // Work already started still answers; nothing waits for it any more.
      pending = new Map()
      for (const { reject } of waiting.values()) reject(new Error('Cancelled'))
      waiting.clear()
      send({ type: 'cancel' })
    },

    dispose() {
      this.cancel()
      worker?.terminate()
      worker = null
      void audio?.close()
      audio = null
      setStatus({ state: 'idle' })
    },
  }
}

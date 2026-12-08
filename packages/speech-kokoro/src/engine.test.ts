import { describe, expect, it, vi } from 'vitest'

import { kokoroEngine, type KokoroStatus } from './engine.ts'
import type { FromWorker, ToWorker } from './protocol.ts'
import { KOKORO_VOICES } from './voices.ts'

/** A worker that records what it's sent and answers when the test says. */
function fakeWorker() {
  const sent: ToWorker[] = []
  const listeners: ((event: MessageEvent<FromWorker>) => void)[] = []
  const worker = {
    postMessage: (message: ToWorker) => void sent.push(message),
    addEventListener: (_type: string, listener: (event: MessageEvent<FromWorker>) => void) =>
      void listeners.push(listener),
    terminate: vi.fn(),
  } as unknown as Worker
  const reply = (message: FromWorker) => {
    for (const listener of listeners) listener({ data: message } as MessageEvent<FromWorker>)
  }
  return { worker, sent, reply, generated: () => sent.filter((m) => m.type === 'generate') }
}

/** Audio output that records what plays and lets the test end it. */
function fakeAudio() {
  const sources: { samples: number; stop: () => void; end: () => void; started: boolean }[] = []
  const context = {
    destination: {},
    resume: async () => {},
    close: async () => {},
    createBuffer: (_channels: number, length: number) => ({ length, copyToChannel: () => {} }),
    createBufferSource() {
      const source = {
        buffer: null as { length: number } | null,
        onended: null as (() => void) | null,
        connect: () => {},
        start() {
          entry.started = true
        },
        stop: vi.fn(),
      }
      const entry = {
        get samples() {
          return source.buffer?.length ?? 0
        },
        stop: source.stop,
        end: () => source.onended?.(),
        started: false,
      }
      sources.push(entry)
      return source
    },
  } as unknown as AudioContext
  return { context, sources }
}

const heart = KOKORO_VOICES.find((voice) => voice.id === 'af_heart')!
const say = (text: string) => ({ text, voice: heart, lang: heart.lang, rate: 1 })
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup() {
  const worker = fakeWorker()
  const audio = fakeAudio()
  const statuses: KokoroStatus[] = []
  const engine = kokoroEngine({
    createWorker: () => worker.worker,
    createAudioContext: () => audio.context,
    assets: 'app://kokoro-ort/',
    device: 'wasm',
    onStatus: (status) => statuses.push(status),
  })
  return { engine, worker, audio, statuses }
}

describe('kokoroEngine', () => {
  it('loads the model on first use, with the assets and precision for the device', async () => {
    const { engine, worker, statuses } = setup()
    engine.speak(say('Hello there.'), { end: () => {}, error: () => {} })
    await flush()
    expect(worker.generated()[0]).toEqual({
      type: 'generate',
      id: 1,
      text: 'Hello there.',
      voice: 'af_heart',
      speed: 1,
    })
    expect(worker.sent.find((m) => m.type === 'load')).toEqual({
      type: 'load',
      options: {
        model: 'onnx-community/Kokoro-82M-v1.0-ONNX',
        assets: 'app://kokoro-ort/',
        device: 'wasm',
        precision: 'q8',
      },
    })
    worker.reply({ type: 'progress', loaded: 25, total: 100 })
    worker.reply({ type: 'ready', device: 'wasm' })
    expect(statuses).toEqual([
      { state: 'loading', fraction: null },
      { state: 'loading', fraction: 0.25 },
      { state: 'ready', device: 'wasm' },
    ])
  })

  it('plays the audio, then reports the end', async () => {
    const { engine, worker, audio } = setup()
    const end = vi.fn()
    engine.speak(say('Hello there.'), { end, error: () => {} })
    worker.reply({ type: 'audio', id: 1, samples: new Float32Array(240), rate: 24000 })
    await flush()
    expect(audio.sources).toHaveLength(1)
    expect(audio.sources[0]).toMatchObject({ samples: 240, started: true })
    expect(end).not.toHaveBeenCalled()
    audio.sources[0].end()
    expect(end).toHaveBeenCalledOnce()
  })

  it('reports each word as the audio reaches it, until cancelled', async () => {
    vi.useFakeTimers()
    try {
      const { engine, worker, audio } = setup()
      let now = 0
      Object.defineProperty(audio.context, 'currentTime', { get: () => now })
      const said: string[] = []
      const text = 'One two, three.'
      engine.speak(say(text), {
        end: () => {},
        error: () => {},
        word: (start, end) => void said.push(text.slice(start, end)),
      })
      // Sound, a pause, sound: "One two" then "three".
      const samples = new Float32Array(24000)
      for (let i = 0; i < samples.length; i++)
        samples[i] = i < 12000 || i >= 16800 ? 0.3 * Math.sin(i / 5) : 0
      worker.reply({ type: 'audio', id: 1, samples, rate: 24000 })
      await vi.advanceTimersByTimeAsync(0)
      expect(said).toEqual(['One'])
      now = 0.35
      await vi.advanceTimersByTimeAsync(350)
      expect(said).toEqual(['One', 'two'])
      engine.cancel()
      now = 1
      await vi.advanceTimersByTimeAsync(1000)
      expect(said).toEqual(['One', 'two'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('uses prepared audio instead of asking again', async () => {
    const { engine, worker } = setup()
    engine.prepare!(say('Next one.'))
    engine.speak(say('Next one.'), { end: () => {}, error: () => {} })
    await flush()
    expect(worker.generated()).toHaveLength(1)
  })

  it('cancelling stops the sound and drops audio still coming', async () => {
    const { engine, worker, audio } = setup()
    const end = vi.fn()
    engine.speak(say('First.'), { end, error: () => {} })
    worker.reply({ type: 'audio', id: 1, samples: new Float32Array(10), rate: 24000 })
    await flush()
    engine.speak(say('Second.'), { end, error: () => {} })
    engine.cancel()
    expect(audio.sources[0].stop).toHaveBeenCalled()
    expect(worker.sent.at(-1)).toEqual({ type: 'cancel' })
    worker.reply({ type: 'audio', id: 2, samples: new Float32Array(10), rate: 24000 })
    await flush()
    expect(audio.sources).toHaveLength(1)
    audio.sources[0].end()
    expect(end).not.toHaveBeenCalled()
  })

  it('reports a failed sentence, and a failed load, then tries loading again', async () => {
    const { engine, worker, statuses } = setup()
    const error = vi.fn()
    engine.speak(say('Hello.'), { end: () => {}, error })
    worker.reply({ type: 'error', id: 1, message: 'bad input' })
    await flush()
    expect(error).toHaveBeenCalledWith('synthesis-failed')
    engine.speak(say('Again.'), { end: () => {}, error })
    worker.reply({ type: 'error', id: null, message: 'offline' })
    await flush()
    expect(error).toHaveBeenCalledTimes(2)
    expect(statuses.at(-1)).toEqual({ state: 'error', message: 'offline' })
    engine.speak(say('Once more.'), { end: () => {}, error })
    expect(worker.worker.terminate).toHaveBeenCalled()
    expect(statuses.at(-1)).toEqual({ state: 'loading', fraction: null })
  })
})

describe('KOKORO_VOICES', () => {
  it('has one default per language, and URIs that cannot clash with Web Speech voices', () => {
    expect(KOKORO_VOICES.filter((voice) => voice.default).map((voice) => voice.id)).toEqual([
      'af_heart',
      'bf_emma',
    ])
    expect(new Set(KOKORO_VOICES.map((voice) => voice.voiceURI)).size).toBe(KOKORO_VOICES.length)
    expect(KOKORO_VOICES.every((voice) => voice.voiceURI.startsWith('kokoro:'))).toBe(true)
  })
})

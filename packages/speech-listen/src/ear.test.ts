import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { createEar, type EarEvents } from './ear.ts'
import type { FromWorker, ToWorker } from './protocol.ts'

/** A worker that says what the test has it say. */
class FakeWorker extends EventTarget {
  sent: ToWorker[] = []
  ended = false
  postMessage(message: ToWorker) {
    this.sent.push(message)
  }
  terminate() {
    this.ended = true
  }
  say(data: FromWorker) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
}
const tuning = { startAt: 0.5, startMs: 180, endMs: 1000 }
let workers: FakeWorker[]
let stopped: number
let mic: { port: { onmessage?: (event: { data: Float32Array }) => void } }
let gpu: object | null
const on = () => ({
  progress: vi.fn<NonNullable<EarEvents['progress']>>(),
  ready: vi.fn<EarEvents['ready']>(),
  level: vi.fn<EarEvents['level']>(),
  speech: vi.fn<EarEvents['speech']>(),
  ended: vi.fn<EarEvents['ended']>(),
  text: vi.fn<EarEvents['text']>(),
  flushed: vi.fn<EarEvents['flushed']>(),
  error: vi.fn<EarEvents['error']>(),
})
const ear = (more = {}) =>
  createEar({
    createWorker() {
      workers.push(new FakeWorker())
      return workers.at(-1) as unknown as Worker
    },
    mic: '/mic.js',
    assets: '/ort/',
    ...more,
  })
const sent = (type: ToWorker['type']) => workers.at(-1)!.sent.filter((m) => m.type === type)

beforeEach(() => {
  workers = []
  stopped = 0
  gpu = {}
  mic = { port: {} }
  const track = { stop: () => (stopped += 1) }
  const stream = {
    getTracks: () => [track],
    getAudioTracks: () => [track],
    getVideoTracks: () => [track],
  }
  vi.stubGlobal('navigator', {
    language: 'nb-NO',
    gpu: { requestAdapter: () => Promise.resolve(gpu) },
    mediaDevices: {
      getUserMedia: () => Promise.resolve(stream),
      getDisplayMedia: () => Promise.resolve(stream),
    },
  })
  vi.stubGlobal(
    'MediaStream',
    class {
      getTracks = () => [track]
      getAudioTracks = () => [track]
    },
  )
  vi.stubGlobal(
    'AudioContext',
    class {
      audioWorklet = { addModule: () => Promise.resolve() }
      createMediaStreamSource = () => ({ connect: () => {} })
      close = () => Promise.resolve()
    },
  )
  vi.stubGlobal(
    'AudioWorkletNode',
    class {
      port = mic.port
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

it('loads for this device and language, and passes on sound once it is ready', async () => {
  const events = on()
  await ear().open(tuning, events)
  expect(sent('load')).toMatchObject([{ device: 'webgpu', language: 'nb', assets: '/ort/' }])
  mic.port.onmessage!({ data: new Float32Array(512).fill(0.1) })
  expect(sent('sound')).toEqual([])
  workers[0].say({ type: 'progress', fraction: 0.5 })
  workers[0].say({ type: 'ready' })
  mic.port.onmessage!({ data: new Float32Array(512).fill(0.1) })
  expect(sent('sound')).toHaveLength(1)
  expect(events.progress).toHaveBeenLastCalledWith(0.5)
  expect(events.level.mock.lastCall![0]).toBeCloseTo(0.8)
})

it('keeps what is said while the models start, when it is for notes', async () => {
  const events = on()
  await ear().open(tuning, events, { early: true })
  mic.port.onmessage!({ data: new Float32Array(512).fill(0.1) })
  // After the models, which the worker loads first.
  expect(workers[0].sent.map((m) => m.type)).toEqual(['load', 'reset', 'sound'])
  expect(events.level).toHaveBeenCalledOnce()
})

it('uses the processor without a graphics card, unless the app needs one', async () => {
  gpu = null
  await ear({ language: 'en' }).open(tuning, on())
  expect(sent('load')).toMatchObject([{ device: 'wasm', language: 'en' }])
  const events = on()
  await ear({ device: 'webgpu' }).open(tuning, events)
  expect(sent('load')).toEqual([])
  expect(events.error).toHaveBeenCalledWith(expect.stringContaining('graphics card'), true)
})

it('ignores what was heard before it was told to forget, and covers its ears', async () => {
  const events = on()
  const listening = ear()
  await listening.open(tuning, events)
  workers[0].say({ type: 'ready' })
  const session = () => (sent('reset').at(-1) as { session: number }).session
  const before = session()
  listening.setDeaf(true)
  workers[0].say({ type: 'heard', session: before, heard: { type: 'text', text: 'old' } })
  mic.port.onmessage!({ data: new Float32Array(512).fill(0.1) })
  expect([events.text.mock.calls, sent('sound')]).toEqual([[], []])
  listening.setDeaf(false)
  workers[0].say({ type: 'heard', session: session(), heard: { type: 'text', text: 'new' } })
  expect(events.text.mock.calls).toEqual([['new', 'microphone']])
})

it('turns the microphone off when closed, and writes down the rest when finished', async () => {
  const events = on()
  const listening = ear()
  await listening.open(tuning, events)
  workers[0].say({ type: 'ready' })
  listening.finish()
  expect([stopped, sent('flush').length]).toEqual([1, 1])
  const { session } = sent('reset').at(-1) as { session: number }
  workers[0].say({ type: 'heard', session, heard: { type: 'flushed' } })
  expect(events.flushed).toHaveBeenCalledOnce()
  await listening.open(tuning, events)
  listening.close()
  expect([stopped, workers.length]).toEqual([2, 1])
})

it('says in plain words why the microphone would not open', async () => {
  vi.stubGlobal('navigator', {
    mediaDevices: { getUserMedia: () => Promise.reject(new DOMException('', 'NotFoundError')) },
  })
  await expect(ear().open(tuning, on())).rejects.toThrow('No microphone was found')
})

it('hears the computer beside the microphone, keeps them apart, and lets go of the picture', async () => {
  const events = on()
  const listening = ear()
  await listening.open(tuning, events, { sources: ['microphone', 'computer'] })
  // Only the picture that came with the computer's sound.
  expect(stopped).toBe(1)
  workers[0].say({ type: 'ready' })
  const { session } = sent('reset').at(-1) as { session: number }
  const heard = (source: 'microphone' | 'computer', text: string) =>
    workers[0].say({ type: 'heard', session, source, heard: { type: 'text', text } })
  heard('computer', 'Hello')
  heard('microphone', 'Hi')
  expect(events.text.mock.calls).toEqual([
    ['Hello', 'computer'],
    ['Hi', 'microphone'],
  ])
  listening.finish()
  expect(stopped).toBe(3)
})

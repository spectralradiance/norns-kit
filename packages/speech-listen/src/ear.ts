// The microphone and the listening worker, as one thing that reports what it hears.

import { hasWebGpu } from '@norn-apps/speech-kokoro'

import { RATE, type TurnTuning } from './turnDetector.ts'
import type { Device, FromWorker, Source, ToWorker } from './protocol.ts'

export interface EarEvents {
  /** Downloading the models (the fraction done) or starting them (null). */
  progress?: (fraction: number | null) => void
  ready: () => void
  // `source` is the microphone if it isn't given.
  /** How loud it is, 0 to 1, about 30 times a second. */
  level: (level: number, source?: Source) => void
  speech: (source?: Source) => void
  ended: (source?: Source) => void
  text: (text: string, source?: Source) => void
  /** What's being said, as far as it's clear yet. Only with `live` in the tuning. */
  partial?: (text: string, source?: Source) => void
  /** What had been said when listening was finished has all been written down. */
  flushed: () => void
  error: (message: string, fatal: boolean) => void
}

export interface Opening {
  /** The microphone unless given. */
  sources?: readonly Source[]
  /**
   * Also hears what's said while the models are starting, and writes it down once they have: for taking
   * notes. In a conversation nobody is being listened to until then.
   */
  early?: boolean
}

/** What the voice conversation needs of an ear; the tests have one of their own. */
export interface Ear {
  /**
   * Opens the microphone, or the sources given, and loads the models. Rejects, in words for the user,
   * if it can't.
   */
  open(tuning: TurnTuning, on: EarEvents, how?: Opening): Promise<void>
  tune(tuning: TurnTuning): void
  /** Stops passing on sound, as while a voice the microphone would pick up is speaking; what was half heard is dropped. */
  setDeaf(deaf: boolean): void
  /** Closes the microphone, but writes down what has been said: 'flushed' follows. */
  finish(): void
  /** Closes the microphone and drops what was half heard. */
  close(): void
}

/** The models stay loaded this long after listening stops, then give back the graphics memory. */
const KEEP_MS = 5 * 60_000

/** Why the microphone couldn't be opened, in words for the user. */
function microphoneProblem(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError')
    return 'The microphone is blocked. In Windows, allow it under Settings → Privacy & security → Microphone, for desktop apps.'
  if (name === 'NotFoundError') return 'No microphone was found. Connect one and try again.'
  if (name === 'NotReadableError')
    return 'The microphone could not be opened. Another app may be using it.'
  return `The microphone could not be opened${error instanceof Error && error.message ? `: ${error.message}` : '.'}`
}

/**
 * What the computer is playing. The browser gives it only along with a picture of the screen, which
 * is let go of at once. A desktop app has to allow it, and can give a picture of its own page instead.
 */
async function computerSound(): Promise<MediaStream> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
  } catch (error) {
    throw new Error('The computer’s own sound couldn’t be listened to.', { cause: error })
  }
  for (const track of stream.getVideoTracks()) track.stop()
  const sound = stream.getAudioTracks()
  if (!sound.length) throw new Error('The computer’s own sound couldn’t be listened to.')
  return new MediaStream(sound)
}

async function microphoneSound(): Promise<MediaStream> {
  try {
    if (!navigator.mediaDevices) throw new DOMException('', 'NotFoundError')
    // Echo cancellation takes the app's own voice back out, so it can be interrupted while it speaks.
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
  } catch (error) {
    throw new Error(microphoneProblem(error), { cause: error })
  }
}

export interface EarOptions {
  /** Makes the worker, from `@norn-apps/speech-listen/worker`. */
  createWorker: () => Worker
  /** The URL of `@norn-apps/speech-listen/mic`. */
  mic: string
  /** The URL of the folder ONNX Runtime's files are served from, ending in '/'. */
  assets: string
  /** 'auto' (the default) uses the graphics card if it can, else a smaller model on the processor. */
  device?: Device | 'auto'
  /** What is spoken, as 'en'. By default the browser's own language. */
  language?: string
}

export function createEar({
  createWorker,
  mic: micUrl,
  assets,
  device = 'auto',
  language,
}: EarOptions): Ear {
  let worker: Worker | null = null
  let ready = false
  let events: EarEvents | null = null
  /** Lets go of each source that's open. */
  let releases: (() => void)[] = []
  let deaf = false
  let early = false
  let unload: ReturnType<typeof setTimeout> | undefined
  /** Goes up with each open and close, so an open still waiting for the microphone gives way. */
  let session = 0
  /** Goes up each time what was half heard is forgotten. */
  let heardIn = 0

  const send = (message: ToWorker, transfer: Transferable[] = []) =>
    worker?.postMessage(message, transfer)

  const drop = () => {
    worker?.terminate()
    worker = null
    ready = false
  }

  /** Forgets what was half heard; anything the worker still says about it is ignored. */
  const reset = () => {
    heardIn += 1
    send({ type: 'reset', session: heardIn })
  }

  const hear = (message: FromWorker) => {
    if (message.type === 'progress') events?.progress?.(message.fraction)
    else if (message.type === 'ready') {
      ready = true
      events?.ready()
    } else if (message.type === 'failed') {
      drop()
      events?.error(message.message, true)
    } else if (message.session === heardIn) {
      const { heard, source = 'microphone' } = message
      if (heard.type === 'text') events?.text(heard.text, source)
      else if (heard.type === 'partial') events?.partial?.(heard.text, source)
      else if (heard.type === 'error') events?.error(heard.message, false)
      else if (heard.type === 'flushed') events?.flushed()
      else events?.[heard.type](source)
    }
  }

  const closeMicrophone = () => {
    session += 1
    for (const release of releases.splice(0)) release()
    clearTimeout(unload)
    unload = setTimeout(drop, KEEP_MS)
  }

  async function load(tuning: TurnTuning) {
    if (worker) return
    const made = createWorker()
    worker = made
    made.addEventListener('message', (event: MessageEvent<FromWorker>) => {
      if (worker === made) hear(event.data)
    })
    made.addEventListener('error', (event) => {
      if (worker === made)
        hear({ type: 'failed', message: event.message || 'The listening worker stopped' })
    })
    const gpu = device !== 'wasm' && (await hasWebGpu())
    if (worker !== made) return
    if (device === 'webgpu' && !gpu) {
      hear({
        type: 'failed',
        message: 'Listening needs a graphics card that the app can use, and none was found.',
      })
      return
    }
    send({
      type: 'load',
      assets,
      device: gpu ? 'webgpu' : 'wasm',
      language: language ?? (navigator.language.split('-')[0] || 'en'),
      tuning,
    })
  }

  /** Passes on a source's sound for as long as this opening lasts. */
  async function listenTo(source: Source, mine: number) {
    const stream = await (source === 'microphone' ? microphoneSound() : computerSound())
    const context = new AudioContext({ sampleRate: RATE })
    const release = () => {
      for (const track of stream.getTracks()) track.stop()
      void context.close()
    }
    if (mine !== session) return release()
    releases.push(release)
    try {
      await context.audioWorklet.addModule(micUrl)
    } catch (error) {
      throw new Error(microphoneProblem(error), { cause: error })
    }
    if (mine !== session) return
    const mic = new AudioWorkletNode(context, 'norns-mic', { numberOfOutputs: 0 })
    mic.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (mine !== session || !(ready || early)) return
      events?.level(
        deaf
          ? 0
          : Math.min(
              1,
              Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length) * 8,
            ),
        source,
      )
      if (!deaf) send({ type: 'sound', source, samples: data }, [data.buffer])
    }
    context.createMediaStreamSource(stream).connect(mic)
    for (const track of stream.getAudioTracks()) {
      track.onended = () => {
        if (mine !== session) return
        const what = source === 'microphone' ? 'The microphone was' : 'The computer’s sound was'
        events?.error(`${what} disconnected.`, true)
      }
    }
  }

  return {
    async open(tuning, on, { sources = ['microphone'] as const, early: soon = false } = {}) {
      closeMicrophone()
      const mine = session
      clearTimeout(unload)
      events = on
      deaf = false
      early = soon
      try {
        // The computer's sound first, as it's only given just after a click.
        for (const source of sources.toSorted()) {
          await listenTo(source, mine)
          if (mine !== session) return
        }
      } catch (error) {
        // None, rather than half of what was asked for.
        if (mine === session) closeMicrophone()
        throw error
      }
      reset()
      if (worker && ready) {
        send({ type: 'tune', tuning })
        on.ready()
      } else {
        on.progress?.(null)
        await load(tuning)
        if (mine === session) reset()
      }
    },

    tune: (tuning) => send({ type: 'tune', tuning }),

    setDeaf(next) {
      if (next && !deaf) reset()
      deaf = next
    },

    finish() {
      closeMicrophone()
      if (ready) send({ type: 'flush' })
      else events?.flushed()
    },

    close() {
      closeMicrophone()
      events = null
      reset()
    },
  }
}

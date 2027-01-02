// Listening, in a worker so it never stalls the page: Silero notices when someone is talking,
// and Whisper writes down what they said. Both run on this computer, and the sound goes nowhere else.

import {
  AutoModel,
  type AutomaticSpeechRecognitionPipeline,
  env,
  pipeline,
  type PreTrainedModel,
  Tensor,
} from '@huggingface/transformers'
import { opfsModelCache } from '@norn-apps/speech-kokoro'

import { level, Raised } from './level.ts'
import { Live } from './live.ts'
import { FRAME, RATE, TurnDetector, type TurnTuning } from './turnDetector.ts'
import type { Device, FromWorker, Heard, Source, ToWorker } from './protocol.ts'

const VAD = 'onnx-community/silero-vad'

/**
 * The Whisper model for each device. `bytes` is about what it downloads, once. On a graphics card the
 * next size up (large-v3-turbo) took half as long again to write a sentence, and heard it no better.
 */
const WHISPER = {
  webgpu: {
    model: 'onnx-community/whisper-small',
    dtype: { encoder_model: 'fp16', decoder_model_merged: 'q4' },
    bytes: 413e6,
  },
  wasm: {
    model: 'onnx-community/whisper-base',
    dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' },
    bytes: 81e6,
  },
} as const satisfies Record<Device, unknown>

/** Whisper hears this much at a time; longer speech is done in overlapping parts. */
const WINDOW_SECONDS = 30

const post = (message: FromWorker) => self.postMessage(message)

let session = 0
const tell = (heard: Heard, source?: Source) => post({ type: 'heard', session, source, heard })

interface Models {
  vad: PreTrainedModel
  whisper: AutomaticSpeechRecognitionPipeline
}

let models: Models | null = null
let language = 'en'
let tuning: TurnTuning = { startAt: 0.5, startMs: 250, endMs: 1000 }

/**
 * Samples of the frame before that Silero has to be given along with each. Without them it still answers,
 * but takes a third of soft speech for silence.
 */
const BEFORE = 64

/** What's being heard from one source, apart from any other. */
interface Listening {
  detector: TurnDetector
  /** Silero's memory of the sound so far. */
  memory: Tensor
  /** The end of the frame before. */
  before: Float32Array
  raised: Raised
  /** What was said up to the last pause, written down before it was clear that the turn was over. */
  draft: string
  live: Live
}
const sources = new Map<Source, Listening>()

function listeningTo(source: Source): Listening {
  const known = sources.get(source)
  if (known) return known
  const made = {
    detector: new TurnDetector(tuning),
    memory: emptyMemory(),
    before: new Float32Array(BEFORE),
    raised: new Raised(),
    draft: '',
    live: new Live(),
  }
  sources.set(source, made)
  return made
}

function tune(next: TurnTuning) {
  tuning = next
  for (const { detector } of sources.values()) detector.tune(next)
}

function emptyMemory() {
  return new Tensor('float32', new Float32Array(2 * 1 * 128), [2, 1, 128])
}

async function load(message: Extract<ToWorker, { type: 'load' }>) {
  language = message.language
  tune(message.tuning)
  if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = message.assets
  // The browser's own cache can't hold files over about 250 MB.
  const cache = await opfsModelCache()
  if (cache) {
    env.customCache = cache
    env.useCustomCache = true
  }
  const { model, dtype, bytes } = WHISPER[message.device]
  const files = new Map<string, number>()
  const progress_callback = (info: { status: string; file?: string; loaded?: number }) => {
    if (info.status !== 'progress' || !info.file) return
    files.set(info.file, info.loaded ?? 0)
    const loaded = [...files.values()].reduce((sum, size) => sum + size, 0)
    post({ type: 'progress', fraction: loaded < bytes * 0.98 ? loaded / bytes : null })
  }
  // The detector is tiny, and quickest on the processor.
  const vad = await AutoModel.from_pretrained(VAD, {
    config: { model_type: 'custom' } as never,
    dtype: 'fp32',
    device: 'wasm',
  })
  const whisper = await (
    pipeline as (...args: unknown[]) => Promise<AutomaticSpeechRecognitionPipeline>
  )('automatic-speech-recognition', model, { device: message.device, dtype, progress_callback })
  // The first run prepares the graphics card, which takes longer than the run itself.
  await whisper(new Float32Array(RATE), { language, task: 'transcribe' } as never)
  models = { vad, whisper }
  post({ type: 'ready' })
}

async function write({ whisper }: Models, samples: Float32Array): Promise<string> {
  const long = samples.length > WINDOW_SECONDS * RATE
  const result = await whisper(level(samples), {
    language,
    task: 'transcribe',
    ...(long ? { chunk_length_s: WINDOW_SECONDS, stride_length_s: 5 } : {}),
  } as never)
  return [result]
    .flat()
    .map((part) => part.text)
    .join(' ')
}

async function hear(loaded: Models, samples: Float32Array, source: Source) {
  const to = listeningTo(source)
  for (let at = 0; at + FRAME <= samples.length; at += FRAME) {
    const frame = samples.slice(at, at + FRAME)
    const heard = new Float32Array(BEFORE + FRAME)
    heard.set(to.before)
    const louder = to.raised.next(frame)
    heard.set(tuning.soft ? louder : frame, BEFORE)
    to.before = heard.slice(-BEFORE)
    const { output, stateN } = (await loaded.vad({
      input: new Tensor('float32', heard, [1, heard.length]),
      sr: new Tensor('int64', [BigInt(RATE)], []),
      state: to.memory,
    })) as Record<string, Tensor>
    to.memory = stateN
    const event = to.detector.push(frame, output.data[0] as number)
    if (event?.type === 'start') {
      to.live = new Live()
      tell({ type: 'speech' }, source)
    } else if (event?.type === 'pause') {
      to.draft = await write(loaded, event.samples)
      to.live.paused(to.draft, event.samples.length)
      if (tuning.live) tell({ type: 'partial', text: to.draft }, source)
    } else if (event?.type === 'end') {
      tell({ type: 'ended' }, source)
      const text = event.paused ? to.draft : await write(loaded, event.samples)
      tell({ type: 'text', text }, source)
    }
  }
  // Not while more sound waits: noticing the end of a turn comes first.
  if (!tuning.live || waiting > 1) return
  const text = await to.live.next(
    (from) => to.detector.soFar(from),
    (said) => write(loaded, said),
  )
  if (text) tell({ type: 'partial', text }, source)
}

async function handle(message: ToWorker) {
  if (message.type === 'load') return load(message)
  if (message.type === 'tune') return tune(message.tuning)
  if (message.type === 'reset') {
    session = message.session
    sources.clear()
    return
  }
  if (message.type === 'sound')
    return models ? hear(models, message.samples, message.source) : undefined
  for (const [source, { detector }] of sources) {
    const rest = detector.flush()
    if (rest && models) tell({ type: 'text', text: await write(models, rest) }, source)
  }
  tell({ type: 'flushed' })
}

// One message at a time, in order: sound that comes while Whisper is writing waits its turn.
let queue = Promise.resolve()
let waiting = 0
self.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  waiting += 1
  queue = queue
    .then(() => handle(data))
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      if (data.type === 'load') post({ type: 'failed', message })
      else tell({ type: 'error', message })
    })
    .finally(() => {
      waiting -= 1
    })
})

// Messages between the page and the listening worker.

import type { TurnTuning } from './turnDetector.ts'

export type Device = 'webgpu' | 'wasm'

/** Where sound comes from: the microphone, or what the computer is playing, as the others on a call. */
export type Source = 'microphone' | 'computer'

export type ToWorker =
  /** Loads the models; `assets` is where ONNX Runtime's files are served. */
  | { type: 'load'; assets: string; device: Device; language: string; tuning: TurnTuning }
  /** Sound in whole frames. What comes before 'load' is dropped; after it, it waits for the models. */
  | { type: 'sound'; source: Source; samples: Float32Array }
  | { type: 'tune'; tuning: TurnTuning }
  /** Forgets a turn under way. What is heard from here on is answered with this `session`. */
  | { type: 'reset'; session: number }
  /** Writes down what has been said so far without waiting for a pause, then answers 'flushed'. */
  | { type: 'flush' }

/** What was heard, in the session it was heard in: an answer from one that is over is ignored. */
export type Heard =
  /** Someone has begun talking. */
  | { type: 'speech' }
  /** They have stopped; the words follow in 'text'. */
  | { type: 'ended' }
  /** What has been said so far of a turn that goes on, which may change yet. Only if `live`. */
  | { type: 'partial'; text: string }
  | { type: 'text'; text: string }
  | { type: 'flushed' }
  | { type: 'error'; message: string }

export type FromWorker =
  /** `fraction` is null while the models start up. */
  | { type: 'progress'; fraction: number | null }
  | { type: 'ready' }
  /** The models couldn't be loaded. */
  | { type: 'failed'; message: string }
  /** Each source has turns of its own; 'flushed' and 'error' are of no one source. */
  | { type: 'heard'; session: number; source?: Source; heard: Heard }

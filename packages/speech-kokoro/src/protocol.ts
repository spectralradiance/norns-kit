// Messages between the page and the Kokoro worker.

export type Device = 'webgpu' | 'wasm'
export type Precision = 'fp32' | 'fp16' | 'q8' | 'q4' | 'q4f16'

export type LoadOptions = {
  /** The Hugging Face model to download (once; the browser caches it). */
  model: string
  /** Where the ONNX Runtime files are served (see the Vite plugin). */
  assets: string
  device: Device
  precision: Precision
}

export type ToWorker =
  | { type: 'load'; options: LoadOptions }
  | { type: 'generate'; id: number; text: string; voice: string; speed: number }
  /** Drop every request not yet started (anything started still answers, and is ignored). */
  | { type: 'cancel' }

export type FromWorker =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; device: Device }
  | { type: 'audio'; id: number; samples: Float32Array; rate: number }
  | { type: 'error'; id: number | null; message: string }

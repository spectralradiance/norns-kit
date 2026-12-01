// A Vite plugin that serves the ONNX Runtime files Kokoro runs on from the app itself, at
// the version installed, rather than from a CDN (Transformers.js's default): the app keeps
// working offline, and a Content Security Policy needs no CDN in it.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

import type { Plugin } from 'vite'

/** The files ONNX Runtime loads for WebGPU and the CPU. */
export const ORT_FILES = [
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
] as const

/** Where the files are served, under the app's base: pass `new URL(KOKORO_ASSETS, document.baseURI).href` to the engine. */
export const KOKORO_ASSETS = 'kokoro-ort/'

function ortFolder(): string {
  // Resolved from kokoro-js, so it's the copy of Transformers.js that Kokoro runs on.
  const fromKokoro = createRequire(createRequire(import.meta.url).resolve('kokoro-js'))
  return dirname(fromKokoro.resolve('@huggingface/transformers'))
}

const TYPES: Record<string, string> = { mjs: 'text/javascript', wasm: 'application/wasm' }

export function kokoroAssets(): Plugin {
  let folder = ''
  return {
    name: 'norn-apps-kokoro-assets',
    configResolved() {
      folder = ortFolder()
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const name = request.url?.split('?')[0].split('/').pop() ?? ''
        if (
          !request.url?.includes(`/${KOKORO_ASSETS}`) ||
          !(ORT_FILES as readonly string[]).includes(name)
        )
          return next()
        response.setHeader('Content-Type', TYPES[name.split('.').pop()!])
        response.end(readFileSync(join(folder, name)))
      })
    },
    generateBundle() {
      for (const name of ORT_FILES) {
        this.emitFile({
          type: 'asset',
          fileName: `${KOKORO_ASSETS}${name}`,
          source: readFileSync(join(folder, name)),
        })
      }
    },
  }
}

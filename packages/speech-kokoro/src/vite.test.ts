import { expect, it } from 'vitest'

import { KOKORO_ASSETS, kokoroAssets, ORT_FILES } from './vite.ts'

it('emits the ONNX Runtime files of the Transformers.js that Kokoro uses', () => {
  const plugin = kokoroAssets() as unknown as {
    configResolved(): void
    generateBundle(this: { emitFile(file: { fileName: string; source: Uint8Array }): void }): void
  }
  plugin.configResolved()
  const emitted: { fileName: string; size: number }[] = []
  plugin.generateBundle.call({
    emitFile: (file) => void emitted.push({ fileName: file.fileName, size: file.source.length }),
  })
  expect(emitted.map((file) => file.fileName)).toEqual(
    ORT_FILES.map((name) => `${KOKORO_ASSETS}${name}`),
  )
  for (const file of emitted) expect(file.size).toBeGreaterThan(1000)
})

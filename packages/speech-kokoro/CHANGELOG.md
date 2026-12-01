# @norn-apps/speech-kokoro

## 0.1.0

### Minor Changes

- a18f24a: First release: Kokoro neural voices (American and British English) as an engine for
  `@norn-apps/speech`, made on the device in a worker, on the GPU through WebGPU where there is
  one, else on the CPU. A Vite plugin serves ONNX Runtime's files from the app instead of a CDN.

### Patch Changes

- Updated dependencies [a18f24a]
  - @norn-apps/speech@0.2.0

# @norn-apps/speech-kokoro

## 0.2.0

### Minor Changes

- bcff5c0: Keep the model in the Origin Private File System. Chromium (Chrome, Edge, Electron) refuses
  Cache Storage entries much over 250 MB, so the 326 MB full-precision model used on the GPU was
  never kept and downloaded again every session. The worker now stores model files in OPFS where
  there is one, and clears Kokoro's old entries from Cache Storage.

  Manage Kokoro's downloads from a settings page: `kokoroFiles()` lists, downloads (with progress),
  cancels and deletes the model's variants and the voices where the engine reads them.
  `hasWebGpu()` tells which variant the engine will use on this device.

- ffc38c7: Read-aloud can follow along a word at a time. Engines report each word as it starts through an
  optional `word(start, end)` on `UtteranceEvents`, and the Speaker passes it on as
  `onWord(segment, start, end)`. Web Speech uses the voice's word boundaries (Windows and macOS
  voices give them; Chrome's online Google voices don't). Kokoro gives audio only, so its engine
  estimates word times from the audio's pauses and each word's length (`wordTimes`). New helpers
  `wordRanges` and `wordAt` find words in an utterance.

### Patch Changes

- Updated dependencies [ffc38c7]
  - @norn-apps/speech@0.3.0

## 0.1.0

### Minor Changes

- a18f24a: First release: Kokoro neural voices (American and British English) as an engine for
  `@norn-apps/speech`, made on the device in a worker, on the GPU through WebGPU where there is
  one, else on the CPU. A Vite plugin serves ONNX Runtime's files from the app instead of a CDN.

### Patch Changes

- Updated dependencies [a18f24a]
  - @norn-apps/speech@0.2.0

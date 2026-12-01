---
'@norn-apps/speech-kokoro': minor
---

First release: Kokoro neural voices (American and British English) as an engine for
`@norn-apps/speech`, made on the device in a worker, on the GPU through WebGPU where there is
one, else on the CPU. A Vite plugin serves ONNX Runtime's files from the app instead of a CDN.

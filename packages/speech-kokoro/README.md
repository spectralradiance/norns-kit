# @norn-apps/speech-kokoro

Kokoro neural voices for [`@norn-apps/speech`](../speech): natural-sounding English voices
(American and British) made on the device, on the GPU through WebGPU where there is one, else on
the CPU. Nothing is sent anywhere; the model (about 80–330 MB, depending on precision) is
downloaded from Hugging Face on first use and kept by the browser.

```bash
npm install @norn-apps/speech @norn-apps/speech-kokoro
```

Kokoro is [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0), run with
[kokoro-js](https://www.npmjs.com/package/kokoro-js) and Transformers.js.

## Set up (Vite)

The model runs in a worker, and ONNX Runtime's files are served by the app itself rather than
from a CDN:

```ts
// vite.config.ts
import { kokoroAssets } from '@norn-apps/speech-kokoro/vite'

export default defineConfig({
  plugins: [kokoroAssets()],
  worker: { format: 'es' }, // the runtime loads part of itself on demand
})
```

A Content Security Policy needs `'wasm-unsafe-eval'` in `script-src`, and
`https://huggingface.co https://*.hf.co` in `connect-src` for the download.

## Use

```ts
import { Speaker } from '@norn-apps/speech'
import {
  KOKORO_ASSETS,
  kokoroEngine,
  KOKORO_VOICES,
  type KokoroVoice,
} from '@norn-apps/speech-kokoro'
import KokoroWorker from '@norn-apps/speech-kokoro/worker?worker'

const kokoro = kokoroEngine({
  createWorker: () => new KokoroWorker(),
  assets: new URL(KOKORO_ASSETS, document.baseURI).href,
  onStatus: (status) => console.log(status), // loading (with progress), ready, error
})

const speaker = new Speaker<Segment, KokoroVoice>({ engine: () => kokoro })
speaker.configure({ voice: KOKORO_VOICES[0] }) // Heart, US English
```

To offer Kokoro beside the browser's voices, give the Speaker an engine that passes each
utterance to Kokoro or to `webSpeechEngine()` by its voice (`isKokoroVoice(voice.voiceURI)`).
Kokoro voices have `voiceURI`, `default` and `localService` like Web Speech voices, so
`pickVoice` and `voicesFor` work on a list of both.

The engine makes the next sentence while one is playing (the Speaker asks it to), so there's
no pause between sentences once the model has loaded.

## Manage downloads

For a settings page, `kokoroFiles()` is a store (for React's `useSyncExternalStore`) of what's
downloaded: each variant of the model (full precision, used on the GPU, about 326 MB; 8-bit, used
on the CPU, about 92 MB) and each voice (about 0.5 MB). It downloads with progress, cancels and
deletes. It works on the browser's Cache Storage, where the engine looks, so the engine finds what
it downloaded. Make one per app, so a download goes on while no page shows it.

```ts
import { hasWebGpu, KOKORO_VARIANTS, kokoroFiles } from '@norn-apps/speech-kokoro'

const files = kokoroFiles()
files.subscribe(() => console.log(files.getSnapshot())) // models, voices, downloading, error
await files.downloadModel((await hasWebGpu()) ? 'fp32' : 'q8')
await files.downloadVoices(['af_heart', 'bf_emma'])
files.cancel('voices')
await files.deleteVoice('af_heart')
```

A Content Security Policy needs the same `connect-src` as the engine.

## License

GPL-3.0-or-later, with an additional permission for app store distribution; see
[LICENSE](LICENSE) and [LICENSE-EXCEPTION](LICENSE-EXCEPTION).

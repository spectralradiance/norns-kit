# @norn-apps/speech-listen

Listening for the Norn apps: it notices when someone starts and stops talking (Silero), and writes
down what they said (Whisper). Both run on the device, in a worker, and the sound is sent nowhere and
kept nowhere. What an app does with the words, such as dictating or holding a conversation, is its own.

It goes with [`@norn-apps/speech-kokoro`](../speech-kokoro), which speaks, and needs the same setup in
Vite (`kokoroAssets()`, and `worker: { format: 'es' }`).

```ts
import { createEar } from '@norn-apps/speech-listen'
import mic from '@norn-apps/speech-listen/mic?url&no-inline'
import ListenWorker from '@norn-apps/speech-listen/worker?worker'
import { KOKORO_ASSETS } from '@norn-apps/speech-kokoro'

const ear = createEar({
  createWorker: () => new ListenWorker(),
  mic,
  assets: new URL(KOKORO_ASSETS, document.baseURI).href,
})

// Quiet of `endMs` ends what someone is saying.
await ear.open({ startAt: 0.5, startMs: 180, endMs: 1100 }, {
  ready: () => {},
  level: (level) => {}, // how loud it is, 0 to 1
  speech: () => {}, // someone began to talk
  ended: () => {}, // they stopped; the words follow
  text: (words) => console.log(words),
  flushed: () => {},
  error: (message, fatal) => console.error(message),
})
ear.finish() // turns the microphone off, and writes down what was being said
ear.close() // turns it off at once
```

- `device` is `'auto'`: Whisper small on the graphics card (about 413 MB, downloaded once from Hugging
  Face) or Whisper base on the processor (about 81 MB). `'webgpu'` refuses to go without the card.
- `open` takes `{ sources, early }` after the events. The sources are `'microphone'`, which is the usual
  one, and `'computer'` for what it's playing, as the others on a call. Each has turns of its own, and
  events say whose they are. A desktop app has to allow the second (in Electron,
  `setDisplayMediaRequestHandler` with `audio: 'loopback'`). With `early`, what's said while the models
  start is written down too, as notes want. `longMs` in the tuning hands over someone's words as they go
  on talking.
- `tune` changes how sure it has to be, such as while the app itself is speaking. `setDeaf` stops it
  listening while a voice speaks that echo cancellation can't take out.
- `cleanTranscript` takes out what Whisper makes up in silence; `isEcho` tells the app's own voice from
  someone talking; `onlyStops` knows a bare "stop"; `insertDictation` puts words in a text.

A Content Security Policy needs what `speech-kokoro` does.

## Models in one place

A desktop app can keep the models in a folder that all the Norn apps on a computer share, rather than
each in its browser's storage: `%LOCALAPPDATA%\Norns\speech-models` on Windows. Its own side (Node) has
them, at one version and checked against known fingerprints:

```ts
import { modelFiles, speechModels } from '@norn-apps/speech-listen/models'

const models = modelFiles(speechModels()) // or ({ device: 'webgpu', speaking: false })
await models.get() // downloads what isn't there; `state()` says how far it is
// In the app's protocol handler. With `fetching`, one that isn't there is downloaded as it's served.
return models.respond('onnx-community/silero-vad/onnx/model.onnx', { fetching: true })
```

And its workers ask there, for speaking as well as listening:

```ts
import { modelsFrom } from '@norn-apps/speech-listen/local'
import '@norn-apps/speech-listen/worker' // or '@norn-apps/speech-kokoro/worker'

modelsFrom('my-app://models/')
```

Vite needs `resolve.dedupe: ['@huggingface/transformers']` for that, and
`worker.plugins: () => [keepSpeaking()]`, from `@norn-apps/speech-listen/vite`.

## License

GPL-3.0-or-later, with an additional permission for app store distribution; see
[LICENSE](LICENSE) and [LICENSE-EXCEPTION](LICENSE-EXCEPTION).

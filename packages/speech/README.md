# @norn-apps/speech

Read-aloud for the Norn apps (Urdr Reader and Verdandi Writer): text split into sentence-sized
pieces, a speaker that says them one at a time over the Web Speech API, and voice choice. No
framework and no DOM walking: each app decides what text to say and how to highlight it.

```bash
npm install @norn-apps/speech
```

## Sentences

```ts
import { sentenceRanges } from '@norn-apps/speech'

sentenceRanges('Yes. No. I said that the tide was turning, and it was.', 'en')
// [[0, 54]]: very short sentences join the next, long ones (over 280 characters) split at a
// comma, semicolon or colon, else a space
```

Ranges are `[start, end)` offsets into the string you pass, so they map straight back onto
whatever you showed: a DOM block's `textContent` in Urdr, Markdown with its marks blanked to
spaces in Verdandi. Line breaks count as spaces. `Intl.Segmenter` does the splitting where
there is one, with a punctuation fallback.

## Speaker

```ts
import { Speaker } from '@norn-apps/speech'

type Segment = { block: number; start: number; end: number; text: string }

// One speech engine per browser, so one Speaker per app.
export const speaker = new Speaker<Segment>()

speaker.setEvents({ onSegment: (segment) => highlight(segment), onEnd: () => nextChapter() })
speaker.configure({ voice, rate: 1.2, lang: 'en' })
speaker.load(segments)
speaker.play(speaker.findIndex((s) => s.block >= 3))
speaker.skip(1)
speaker.stop() // pause: play() picks up at the same segment
```

A segment is anything with a `text` to say; the rest is yours. "Pause" stops and remembers
rather than calling `speechSynthesis.pause()`, which is unreliable on Android and with some
voices. `onSegment` fires when a segment starts and when `skip` moves while paused.

`subscribe` and `getSnapshot` make it an external store, so React reads
`{ playing, index, length, error }` with `useSyncExternalStore(speaker.subscribe, speaker.getSnapshot)`.

Pass `new Speaker({ engine })` to speak through something other than the browser: a fake in
tests, or local neural voices with [`@norn-apps/speech-kokoro`](../speech-kokoro). An engine
has its own voice type (`new Speaker<Segment, KokoroVoice>`), anything with a `lang`; see
`SpeechEngine`. While a segment is spoken the Speaker passes the next to the engine's
optional `prepare`, so an engine that makes audio first can start on it.

## Voices

```ts
import { loadVoices, pickVoice, voicesFor } from '@norn-apps/speech'

const voices = await loadVoices() // waits for Chrome's late voice list
const voice = pickVoice(voices, { lang: 'en-GB', preferred: savedVoiceURI })
const choices = voicesFor(voices, 'en-GB') // every English voice, for a picker
```

`pickVoice` takes the preferred voice if it's installed, else the language's default, else a
local voice for it, else any voice for it, else the browser's default. The language defaults to
`navigator.language`.

## License

GPL-3.0-or-later, with an additional permission for app store distribution; see
[LICENSE](LICENSE) and [LICENSE-EXCEPTION](LICENSE-EXCEPTION).

# @norn-apps/speech

## 0.3.0

### Minor Changes

- ffc38c7: Read-aloud can follow along a word at a time. Engines report each word as it starts through an
  optional `word(start, end)` on `UtteranceEvents`, and the Speaker passes it on as
  `onWord(segment, start, end)`. Web Speech uses the voice's word boundaries (Windows and macOS
  voices give them; Chrome's online Google voices don't). Kokoro gives audio only, so its engine
  estimates word times from the audio's pauses and each word's length (`wordTimes`). New helpers
  `wordRanges` and `wordAt` find words in an utterance.

## 0.2.0

### Minor Changes

- a18f24a: The Speaker takes any voice type with a `lang`, given an engine for it
  (`new Speaker<Segment, KokoroVoice>({ engine })`), and passes the next segment to the engine's
  optional `prepare` while one is spoken, so an engine that makes audio first has no gap.
  Web Speech remains the default, so existing code is unchanged.

### Patch Changes

- `loadVoices` waits for a voice list that has voices in it: Chromium can announce a change
  while the list is still empty.

## 0.1.0

### Minor Changes

- 6f24768: First release: read-aloud code shared by Urdr Reader and Verdandi Writer, which each carried a
  copy. `sentenceRanges` splits text into sentence-sized pieces for speech; `Speaker` speaks a
  list of segments one at a time over the Web Speech API (generic over the segment, so each app
  keeps its own offsets); `loadVoices`, `pickVoice` and `voicesFor` choose a voice.

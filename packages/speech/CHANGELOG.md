# @norn-apps/speech

## 0.1.0

### Minor Changes

- 6f24768: First release: read-aloud code shared by Urdr Reader and Verdandi Writer, which each carried a
  copy. `sentenceRanges` splits text into sentence-sized pieces for speech; `Speaker` speaks a
  list of segments one at a time over the Web Speech API (generic over the segment, so each app
  keeps its own offsets); `loadVoices`, `pickVoice` and `voicesFor` choose a voice.

---
'@norn-apps/speech': minor
'@norn-apps/speech-kokoro': minor
---

Read-aloud can follow along a word at a time. Engines report each word as it starts through an
optional `word(start, end)` on `UtteranceEvents`, and the Speaker passes it on as
`onWord(segment, start, end)`. Web Speech uses the voice's word boundaries (Windows and macOS
voices give them; Chrome's online Google voices don't). Kokoro gives audio only, so its engine
estimates word times from the audio's pauses and each word's length (`wordTimes`). New helpers
`wordRanges` and `wordAt` find words in an utterance.

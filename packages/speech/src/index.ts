export { MAX_CHARS, MIN_CHARS, sentenceRanges, splitLong } from './sentences.ts'
export {
  speechSupported,
  webSpeechEngine,
  type SpeechEngine,
  type Utterance,
  type UtteranceEvents,
  type VoiceLike,
} from './engine.ts'
export {
  Speaker,
  type SpeakerEvents,
  type SpeakerOptions,
  type SpeakerSettings,
  type SpeakerState,
} from './speaker.ts'
export { loadVoices, pickVoice, voicesFor } from './voices.ts'
export { wordAt, wordRanges } from './words.ts'

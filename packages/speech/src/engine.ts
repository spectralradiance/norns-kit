// What the Speaker talks through. The default is the browser's Web Speech API; others, such
// as a local neural voice (@norn-apps/speech-kokoro) or a fake in tests, have their own
// voice type: anything with a language.

import { wordAt } from './words.ts'

/** What a voice needs for the Speaker: its BCP 47 language. */
export type VoiceLike = { lang: string }

export type Utterance<V extends VoiceLike = SpeechSynthesisVoice> = {
  text: string
  voice: V | null
  /** BCP 47 language; empty for the engine's default. */
  lang: string
  rate: number
}

export type UtteranceEvents = {
  end: () => void
  /** The Web Speech error code, such as 'interrupted', 'canceled' or 'synthesis-failed'. */
  error: (code: string) => void
  /**
   * A word is starting: its [start, end) in the utterance's text. Engines call it where they
   * can tell (Web Speech voices that report boundaries; a neural voice by estimate).
   */
  word?: (start: number, end: number) => void
}

export interface SpeechEngine<V extends VoiceLike = SpeechSynthesisVoice> {
  speak(utterance: Utterance<V>, on: UtteranceEvents): void
  /** Stop speaking and drop anything queued or prepared. */
  cancel(): void
  /**
   * The utterance likely to be spoken next, while one is being spoken: an engine that has to
   * make its audio first (a neural voice) can start on it now, so there is no gap.
   */
  prepare?(utterance: Utterance<V>): void
}

/** Whether this browser has the Web Speech API's speech synthesis. */
export const speechSupported = () =>
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  'SpeechSynthesisUtterance' in window

/** The browser's speech synthesis, or null where there is none (Node, some web views). */
export function webSpeechEngine(): SpeechEngine | null {
  if (!speechSupported()) return null
  return {
    speak({ text, voice, lang, rate }, on) {
      const utterance = new SpeechSynthesisUtterance(text)
      if (voice) utterance.voice = voice
      utterance.lang = lang
      utterance.rate = rate
      utterance.addEventListener('end', () => on.end())
      utterance.addEventListener('error', (event) => on.error(event.error))
      // Many voices say where each word starts (Windows and macOS ones do; Chrome's online
      // Google voices don't). charLength is missing in some browsers, so find the word's end.
      utterance.addEventListener('boundary', (event) => {
        if (event.name !== 'word' || !on.word) return
        const [start, end] = event.charLength
          ? [event.charIndex, event.charIndex + event.charLength]
          : wordAt(text, event.charIndex)
        if (end > start) on.word(start, end)
      })
      speechSynthesis.speak(utterance)
    },
    cancel: () => speechSynthesis.cancel(),
  }
}

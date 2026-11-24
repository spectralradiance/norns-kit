// What the Speaker talks through. The default is the browser's Web Speech API; tests (and a
// future native engine, on a platform whose web view has no speech) can pass their own.

export type Utterance = {
  text: string
  voice: SpeechSynthesisVoice | null
  /** BCP 47 language; empty for the engine's default. */
  lang: string
  rate: number
}

export type UtteranceEvents = {
  end: () => void
  /** The Web Speech error code, such as 'interrupted', 'canceled' or 'synthesis-failed'. */
  error: (code: string) => void
}

export interface SpeechEngine {
  speak(utterance: Utterance, on: UtteranceEvents): void
  /** Stop speaking and drop anything queued. */
  cancel(): void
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
      speechSynthesis.speak(utterance)
    },
    cancel: () => speechSynthesis.cancel(),
  }
}

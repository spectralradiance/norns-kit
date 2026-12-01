import { speechSupported } from './engine.ts'

/** How long to wait for a browser that loads its voice list lazily (Chrome). */
const VOICES_TIMEOUT = 1500

/**
 * Installed voices, waiting for the list when the browser loads it lazily (Chrome). Takes no
 * arguments, so it can be passed straight to things like React Query's `queryFn`.
 */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!speechSupported()) return Promise.resolve([])
  const now = speechSynthesis.getVoices()
  if (now.length) return Promise.resolve(now)
  return new Promise((resolve) => {
    // Chromium can announce a change before the list has any voices in it, so wait for one
    // that does, or the timeout. Apps can listen for 'voiceschanged' to pick up later ones.
    const changed = () => {
      const voices = speechSynthesis.getVoices()
      if (!voices.length) return
      speechSynthesis.removeEventListener('voiceschanged', changed)
      resolve(voices)
    }
    speechSynthesis.addEventListener('voiceschanged', changed)
    setTimeout(() => {
      speechSynthesis.removeEventListener('voiceschanged', changed)
      resolve(speechSynthesis.getVoices())
    }, VOICES_TIMEOUT)
  })
}

type PickableVoice = Pick<SpeechSynthesisVoice, 'voiceURI' | 'lang' | 'default' | 'localService'>

const baseLanguage = (lang: string | undefined) =>
  (lang || (typeof navigator !== 'undefined' ? navigator.language : '') || 'en')
    .split('-')[0]
    .toLowerCase()

/** The voices for a language (by its base, so `en` matches `en-GB`); default: the browser's. */
export function voicesFor<V extends PickableVoice>(voices: V[], lang?: string): V[] {
  const base = baseLanguage(lang)
  return voices.filter((voice) => voice.lang.toLowerCase().startsWith(base))
}

/** The best voice: the user's pick, else the language's default, else a local one, else any. */
export function pickVoice<V extends PickableVoice>(
  voices: V[],
  { lang, preferred }: { lang?: string; preferred?: string | null } = {},
): V | null {
  const chosen = preferred ? voices.find((voice) => voice.voiceURI === preferred) : undefined
  if (chosen) return chosen
  const matching = voicesFor(voices, lang)
  return (
    matching.find((voice) => voice.default) ??
    matching.find((voice) => voice.localService) ??
    matching[0] ??
    voices.find((voice) => voice.default) ??
    null
  )
}

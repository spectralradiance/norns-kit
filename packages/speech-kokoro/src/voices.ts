// Kokoro's voices: American and British English. The grades are the model authors' own
// (A is best); the better ones are listed first.

export type KokoroVoice = {
  /** Kokoro's id for the voice, such as 'af_heart'. */
  id: string
  /** Shown in voice menus. */
  name: string
  /** BCP 47 language. */
  lang: 'en-US' | 'en-GB'
  gender: 'female' | 'male'
  /** The model authors' grade, A to F. */
  grade: string
  /** Unique among all of an app's voices, Web Speech ones included. */
  voiceURI: string
  /** The voice to use when none is chosen, for its language. */
  default: boolean
  /** Always true: Kokoro runs on this device. */
  localService: true
}

type Entry = [id: string, name: string, grade: string]

const VOICES: Record<'en-US' | 'en-GB', Entry[]> = {
  'en-US': [
    ['af_heart', 'Heart', 'A'],
    ['af_bella', 'Bella', 'A-'],
    ['af_nicole', 'Nicole', 'B-'],
    ['af_aoede', 'Aoede', 'C+'],
    ['af_kore', 'Kore', 'C+'],
    ['af_sarah', 'Sarah', 'C+'],
    ['am_fenrir', 'Fenrir', 'C+'],
    ['am_michael', 'Michael', 'C+'],
    ['am_puck', 'Puck', 'C+'],
    ['af_alloy', 'Alloy', 'C'],
    ['af_nova', 'Nova', 'C'],
    ['af_sky', 'Sky', 'C-'],
    ['af_jessica', 'Jessica', 'D'],
    ['af_river', 'River', 'D'],
    ['am_echo', 'Echo', 'D'],
    ['am_eric', 'Eric', 'D'],
    ['am_liam', 'Liam', 'D'],
    ['am_onyx', 'Onyx', 'D'],
    ['am_santa', 'Santa', 'D-'],
    ['am_adam', 'Adam', 'F+'],
  ],
  'en-GB': [
    ['bf_emma', 'Emma', 'B-'],
    ['bf_isabella', 'Isabella', 'C'],
    ['bm_fable', 'Fable', 'C'],
    ['bm_george', 'George', 'C'],
    ['bm_lewis', 'Lewis', 'D+'],
    ['bf_alice', 'Alice', 'D'],
    ['bf_lily', 'Lily', 'D'],
    ['bm_daniel', 'Daniel', 'D'],
  ],
}

const REGION = { 'en-US': 'US', 'en-GB': 'UK' } as const

/** Every Kokoro voice, best first within each language. */
export const KOKORO_VOICES: readonly KokoroVoice[] = (['en-US', 'en-GB'] as const).flatMap((lang) =>
  VOICES[lang].map(([id, name, grade], index): KokoroVoice => {
    const gender = id[1] === 'f' ? 'female' : 'male'
    return {
      id,
      name: `${name} (Kokoro, ${REGION[lang]} ${gender})`,
      lang,
      gender,
      grade,
      voiceURI: `kokoro:${id}`,
      default: index === 0,
      localService: true,
    }
  }),
)

/** Whether a voice URI names a Kokoro voice. */
export const isKokoroVoice = (voiceURI: string | null | undefined) =>
  Boolean(voiceURI?.startsWith('kokoro:'))

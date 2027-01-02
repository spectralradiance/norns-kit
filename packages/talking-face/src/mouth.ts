// What a mouth looks like while it makes a sound, told from the sound alone. So it works for any
// voice in any language, and needs to know nothing of the words.

export interface Mouth {
  /** 0 is closed, 1 as far open as it goes. */
  open: number
  /** -1 is round, as in "who"; 1 is spread, as in "see". */
  wide: number
  /** How much the teeth are together and showing, as in "s" and "f". */
  teeth: number
}

export const CLOSED: Mouth = { open: 0, wide: 0, teeth: 0 }

const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n))

/**
 * The mouth for a moment of sound: its spectrum in decibels, as an AnalyserNode gives it, and how
 * loud this voice gets, in the same measure as `loudness`.
 */
export function mouthFor(spectrum: Float32Array, rate: number, loudest: number): Mouth {
  const width = rate / 2 / spectrum.length
  const power = (from: number, to: number) => {
    let sum = 0
    const end = Math.min(spectrum.length, Math.ceil(to / width))
    for (let i = Math.floor(from / width); i < end; i++) sum += 10 ** (spectrum[i] / 10)
    return sum
  }
  const voiced = power(100, 3500)
  const hiss = power(4000, 11_000)
  const all = voiced + hiss
  // Within about 30 dB of its loudest, a voice is saying something.
  const loud = clamp(1 + (10 * Math.log10(all + 1e-12) - loudest) / 30)
  if (loud === 0) return { ...CLOSED }

  // An open mouth moves the first resonance up, from about 300 Hz to 800; spread lips and a tongue
  // in front move the second up, from about 800 Hz to 2,300.
  const openness = power(500, 1100) / (power(150, 1100) + 1e-12)
  const front = power(1700, 3200)
  const back = power(600, 1300)
  const teeth = clamp((hiss / (all + 1e-12) - 0.25) * 2)
  return {
    open: clamp(loud ** 1.5 * (0.35 + 0.9 * openness) * (1 - 0.75 * teeth)),
    // Higher sounds are fainter in every voice, by about this much.
    wide: clamp(Math.log10((front * 12 + 1e-12) / (back + 1e-12)) * 0.9, -1, 1) * loud,
    teeth: teeth * loud,
  }
}

/** How loud a moment of sound is, in decibels. */
export function loudness(spectrum: Float32Array): number {
  let sum = 0
  for (const level of spectrum) sum += 10 ** (level / 10)
  return 10 * Math.log10(sum + 1e-12)
}

/** Lips are quick to open and a little slower to close. `seconds` is the time since `from`. */
export function toward(from: Mouth, to: Mouth, seconds: number): Mouth {
  const go = (a: number, b: number, time: number) => b + (a - b) * Math.exp(-seconds / time)
  return {
    open: go(from.open, to.open, to.open > from.open ? 0.025 : 0.055),
    wide: go(from.wide, to.wide, 0.07),
    teeth: go(from.teeth, to.teeth, 0.035),
  }
}

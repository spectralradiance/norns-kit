// Brings quiet speech up toward the level of loud speech. Whisper skips words that are much softer
// than those around them, and the voice detector takes them for silence.

import { RATE } from './turnDetector.ts'

/** Ten milliseconds. */
const STEP = RATE / 100
/** Most that anything is raised, about 24 dB. */
const MOST = 16
/** How much of the difference is made up: what was soft still is, a little. */
const EVEN = 0.8

const loudnessOf = (samples: Float32Array) => {
  let sum = 0
  for (const value of samples) sum += value * value
  return Math.sqrt(sum / (samples.length || 1))
}

/** What someone said, with its quiet parts raised, and the room's own sound left where it is. */
export function level(samples: Float32Array): Float32Array<ArrayBuffer> {
  const many = Math.ceil(samples.length / STEP)
  const made = Float32Array.from(samples)
  if (many < 20) return made
  const loud = Float32Array.from({ length: many }, (_, i) =>
    loudnessOf(samples.subarray(i * STEP, (i + 1) * STEP)),
  )
  const sorted = loud.toSorted()
  const top = sorted[Math.floor(many * 0.95)]
  // The room, when nobody speaks. Nothing is raised as if it were softer than twice that.
  const floor = Math.max(sorted[Math.floor(many * 0.05)] * 2, 1e-5)
  const near = (i: number, each: (value: number) => void, from: Float32Array, far: number) => {
    for (let j = Math.max(0, i - far); j <= Math.min(many - 1, i + far); j++) each(from[j])
  }
  // By the loudest within a fifth of a second, so that a word's own shape stays.
  const gains = loud.map((_, i) => {
    let most = floor
    near(i, (value) => (most = Math.max(most, value)), loud, 20)
    return Math.min(MOST, Math.max(1, (top / most) ** EVEN))
  })
  const smooth = gains.map((_, i) => {
    let [sum, count] = [0, 0]
    near(i, (value) => ((sum += value), count++), gains, 8)
    return sum / count
  })
  let peak = 0
  for (let i = 0; i < made.length; i++) {
    const at = Math.max(0, i / STEP - 0.5)
    const k = Math.min(many - 1, Math.floor(at))
    const next = smooth[Math.min(many - 1, k + 1)]
    made[i] *= smooth[k] + (next - smooth[k]) * (at - k)
    peak = Math.max(peak, Math.abs(made[i]))
  }
  if (peak > 0) for (let i = 0; i < made.length; i++) made[i] *= 0.9 / peak
  return made
}

/** For the detector, which hears each frame as it comes: as loud as if they spoke up. */
export class Raised {
  private lately = 0
  /** How loud it has to be, and isn't raised above. */
  private static readonly WANTED = 0.06

  next(frame: Float32Array): Float32Array<ArrayBuffer> {
    // Louder at once, and softer again within about a second.
    this.lately = Math.max(loudnessOf(frame), this.lately * 0.95)
    const gain = Math.min(MOST, Math.max(1, Raised.WANTED / (this.lately || 1)))
    return Float32Array.from(frame, (value) => Math.max(-1, Math.min(1, value * gain)))
  }
}

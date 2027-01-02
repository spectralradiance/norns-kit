// The angel isn't one person. It passes slowly between three looks, and everything about each of
// them wanders a little meanwhile, so that it's never quite the same twice.

/** From its hair down, as hue, saturation and lightness on a dark page. */
type Color = [hue: number, saturation: number, lightness: number]

export interface Look {
  /** How wide its face is. */
  width: number
  /** How large its eyes are. */
  eyes: number
  /** How narrow its chin is, from 0 to 1. */
  chin: number
  /** How far down its fringe and its hair come. */
  fringe: number
  slant: number
  length: number
  /** A longer lock on one side, from 0 to 1. */
  lock: number
  /** Hair far down past its shoulders, from 0 to 1. */
  long: number
  /** How far one half of it is dead, from 0 to 1. */
  dead: number
  /** How jagged its hair is cut. */
  points: number
  colors: [Color, Color, Color, Color]
  /** Its eyes. */
  light: Color
  /** How much light streams down it, and how fast. */
  streams: number
  speed: number
  /** How solid it is, from 0 to 1. */
  solid: number
  echo: number
  wires: number
  /** How much circles it, and how much drifts by. */
  circling: number
  drifting: number
  /** Of all that floats. */
  size: number
  /** How much it sways and is pulled about. */
  sway: number
  /** How often symbols are runes, kana, digits and signs. */
  symbols: [number, number, number, number]
}

/** Those it passes between by itself, in the order they come, and then those it has to be asked for. */
export const LOOKS = ['code', 'shell', 'signal', 'hel'] as const
const COMING = 3
export type LookName = (typeof LOOKS)[number]

export const looks: Record<LookName, Look> = {
  // Blue, smooth and bright, with light pouring down it.
  code: {
    width: 1,
    eyes: 1,
    chin: 0.5,
    fringe: 0.78,
    slant: 0.26,
    length: 0.16,
    lock: 0,
    points: 0,
    long: 0,
    dead: 0,
    light: [180, 75, 78],
    colors: [
      [246, 95, 84],
      [228, 98, 76],
      [212, 98, 69],
      [188, 95, 66],
    ],
    streams: 1,
    speed: 1.25,
    solid: 0.94,
    echo: 0.12,
    wires: 0.25,
    circling: 1,
    drifting: 0.6,
    size: 0.9,
    sway: 0.6,
    symbols: [1, 0.3, 2, 2],
  },
  // Violet over sea green, with hair cut in points, and partly not there.
  shell: {
    width: 0.96,
    eyes: 0.9,
    chin: 1,
    fringe: 0.64,
    slant: 0.04,
    length: -0.16,
    lock: 0,
    points: 1,
    long: 0,
    dead: 0,
    light: [180, 75, 78],
    colors: [
      [286, 72, 72],
      [262, 68, 74],
      [196, 65, 66],
      [150, 75, 62],
    ],
    streams: 0.55,
    speed: 0.8,
    solid: 0.78,
    echo: 0.2,
    wires: 0.4,
    circling: 0.5,
    drifting: 0.9,
    size: 1,
    sway: 1,
    symbols: [0.4, 2, 3, 0.4],
  },
  // Rose and amber among wires, with one long lock, as if badly tuned in.
  signal: {
    width: 1.03,
    eyes: 1.16,
    chin: 0.3,
    fringe: 0.72,
    slant: 0.34,
    length: -0.24,
    lock: 1,
    points: 0.5,
    long: 0,
    dead: 0,
    light: [180, 75, 78],
    colors: [
      [388, 78, 74],
      [344, 85, 80],
      [312, 65, 74],
      [248, 75, 74],
    ],
    streams: 0.3,
    speed: 0.55,
    solid: 0.84,
    echo: 0.26,
    wires: 1,
    circling: 0.3,
    drifting: 1,
    size: 1.2,
    sway: 1.5,
    symbols: [2, 2, 0.5, 1],
  },
  // Frost and violet, with hair to her waist. One side of her lives and the other doesn't.
  hel: {
    width: 1.09,
    eyes: 0.94,
    chin: 0.85,
    fringe: 0.88,
    slant: 0,
    length: 0.1,
    lock: 0,
    points: 0,
    long: 1,
    dead: 1,
    light: [44, 95, 74],
    colors: [
      [204, 30, 90],
      [212, 48, 78],
      [238, 52, 72],
      [268, 50, 62],
    ],
    streams: 0.22,
    speed: 0.35,
    solid: 0.86,
    echo: 0.3,
    wires: 0,
    circling: 0.9,
    drifting: 0.8,
    size: 1.3,
    sway: 0.5,
    symbols: [5, 0, 0, 0.6],
  },
}

/** Seconds for each, of which the last part is spent becoming the next. */
export const EACH = 32
const BECOMING = 16

/** Every number in one look moved towards the same one in another. */
function between<T>(a: T, b: T, by: number, wander: () => number): T {
  if (typeof a === 'number') return ((a + ((b as number) - a) * by) * wander()) as T
  const made = (Array.isArray(a) ? [] : {}) as T
  for (const key in a) made[key] = between(a[key], b[key], by, wander)
  return made
}

const gently = (by: number) => by * by * (3 - 2 * by)

/** One look on its way to another, wandering. `by` goes from 0 to 1. */
export function passing(from: Look, to: Look, by: number, time: number): Look {
  let n = 0
  return between(from, to, gently(Math.min(1, Math.max(0, by))), () => {
    n++
    return 1 + 0.045 * Math.sin(time * (0.13 + (n % 7) * 0.031) + n * 2.4)
  })
}

/** What it looks like at a moment, when it passes from each to the next. */
export function lookAt(at: number): Look {
  // A page's first picture can be from just before whatever asked for it.
  const time = Math.max(0, at)
  const turn = Math.floor(time / EACH)
  const [from, to] = [turn, turn + 1].map((n) => looks[LOOKS[n % COMING]])
  return passing(from, to, (time - turn * EACH - (EACH - BECOMING)) / BECOMING, time)
}

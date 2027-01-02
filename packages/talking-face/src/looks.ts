// The angel isn't one person. It passes slowly between three looks, and everything about each of
// them wanders a little meanwhile, so that it's never quite the same twice.
import type { Person } from './shapes/people.ts'

/** How often what floats is a rune, kana, a digit, a sign, or a letter of some alphabet. */
type Symbols = [number, number, number, number, number]

/** From its hair down, as hue, saturation and lightness on a dark page. */
export type Color = [hue: number, saturation: number, lightness: number]

/** What's around it, each from 0 to 1. See world.ts. */
export interface Scenery {
  hall: number
  moon: number
  aurora: number
  eclipse: number
  rays: number
  print: number
  net: number
  rings: number
  snowing: number
  city: number
  pines: number
  trees: number
  circuits: number
  gears: number
  wheels: number
  wings: number
  echoes: number
  shadow: number
  smoke: number
  halo: number
  mist: number
  snow: number
  leaves: number
  breath: number
  chain: number
  rain: number
  coil: number
  sea: number
}
const NOWHERE: Scenery = {
  hall: 0,
  moon: 0,
  aurora: 0,
  eclipse: 0,
  rays: 0,
  print: 0,
  net: 0,
  rings: 0,
  snowing: 0,
  city: 0,
  pines: 0,
  trees: 0,
  circuits: 0,
  gears: 0,
  wheels: 0,
  wings: 0,
  echoes: 0,
  shadow: 0,
  smoke: 0,
  halo: 0,
  mist: 0,
  snow: 0,
  leaves: 0,
  breath: 0,
  chain: 0,
  rain: 0,
  coil: 0,
  sea: 0,
}

export interface Look {
  /** Whose bones its head has, and how much of each. */
  bones: Record<Person, number>
  scenery: Scenery
  /** Of what's around it. */
  tints: [Color, Color, Color]
  /** Lit hard from one side, from 0 to 1. */
  hard: number
  /** How dark its hair is, from 0 to 1, or how light, below 0. */
  dark: number
  /** Lines that glow on its skin, seams in it, and a star on its forehead, from 0 to 1. */
  traces: number
  seams: number
  star: number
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
  symbols: Symbols
}

const NOBODY = {
  angel: 0,
  hel: 0,
  code: 0,
  shell: 0,
  signal: 0,
  rei: 0,
  motoko: 0,
  lain: 0,
  human: 0,
}

/** Those it passes between by itself, in the order they come, and then those it has to be asked for. */
export const LOOKS = ['code', 'shell', 'signal', 'hel', 'rei', 'motoko', 'lain'] as const
const COMING = 3
export type LookName = (typeof LOOKS)[number]

export const looks: Record<LookName, Look> = {
  // Blue, smooth and bright, with light pouring down it.
  code: {
    bones: { ...NOBODY, code: 1 },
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
    symbols: [0, 0, 1, 3, 0],
    scenery: { ...NOWHERE, rays: 1, net: 0.85 },
    tints: [
      [46, 100, 78],
      [190, 95, 70],
      [310, 90, 78],
    ],
    hard: 0,
    dark: 0,
    traces: 1,
    seams: 0,
    star: 0,
  },
  // Violet over sea green, with hair cut in points, and partly not there.
  shell: {
    bones: { ...NOBODY, shell: 1 },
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
    symbols: [0, 2, 3, 0.4, 0],
    scenery: { ...NOWHERE, eclipse: 1, shadow: 1, smoke: 1, city: 1 },
    tints: [
      [282, 90, 84],
      [262, 60, 66],
      [250, 38, 54],
    ],
    hard: 0.8,
    dark: 0.8,
    traces: 0,
    seams: 1,
    star: 0,
  },
  // Rose and amber among wires, with one long lock, as if badly tuned in.
  signal: {
    bones: { ...NOBODY, signal: 1 },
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
    symbols: [0, 3, 0, 1, 0],
    scenery: { ...NOWHERE, rings: 1, echoes: 1, snowing: 1 },
    tints: [
      [345, 90, 80],
      [28, 85, 72],
      [262, 70, 76],
    ],
    hard: 0.15,
    dark: 0.35,
    traces: 0,
    seams: 0,
    star: 0,
  },
  // Frost and violet, with hair to her waist. One side of her lives and the other doesn't.
  hel: {
    bones: { ...NOBODY, hel: 1 },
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
    symbols: [1, 0, 0, 0, 0],
    scenery: { ...NOWHERE, hall: 1, trees: 1, mist: 1, snow: 0.9 },
    tints: [
      [212, 35, 84],
      [138, 48, 62],
      [246, 32, 62],
    ],
    hard: 0.35,
    dark: 0.3,
    traces: 0,
    seams: 0,
    star: 0,
  },
  // Rei Ayanami: pale blue and white, with red eyes, under a great moon over an orange sea.
  rei: {
    bones: { ...NOBODY, code: 1 },
    width: 0.96,
    eyes: 1.05,
    chin: 0.9,
    fringe: 0.62,
    slant: 0.02,
    length: 0,
    lock: 0,
    points: 0.6,
    long: 0,
    dead: 0,
    light: [354, 92, 62],
    colors: [
      [200, 70, 80],
      [206, 52, 84],
      [214, 36, 86],
      [210, 44, 76],
    ],
    streams: 0.25,
    speed: 0.35,
    solid: 0.94,
    echo: 0.1,
    wires: 0,
    circling: 0.3,
    drifting: 0.5,
    size: 1,
    sway: 0.4,
    symbols: [0, 2, 2, 0.5, 0],
    scenery: { ...NOWHERE, moon: 1, sea: 1, mist: 0.6 },
    tints: [
      [210, 40, 86],
      [200, 60, 70],
      [22, 92, 60],
    ],
    hard: 0.3,
    dark: -1.1,
    traces: 0,
    seams: 0,
    star: 0,
  },
  // Motoko Kusanagi: violet, in the rain over a city, with the seams of a made body.
  motoko: {
    bones: { ...NOBODY, shell: 1 },
    width: 0.98,
    eyes: 0.95,
    chin: 0.7,
    fringe: 0.6,
    slant: 0.12,
    length: -0.02,
    lock: 0,
    points: 0.9,
    long: 0,
    dead: 0,
    light: [338, 88, 68],
    colors: [
      [276, 62, 66],
      [300, 34, 78],
      [322, 30, 80],
      [186, 60, 62],
    ],
    streams: 0.45,
    speed: 0.8,
    solid: 0.86,
    echo: 0.2,
    wires: 0.35,
    circling: 0.5,
    drifting: 0.6,
    size: 1,
    sway: 0.8,
    symbols: [0, 2, 3, 0.4, 0],
    scenery: { ...NOWHERE, city: 1, rain: 0.9, circuits: 0.8, smoke: 0.6 },
    tints: [
      [186, 85, 64],
      [282, 70, 70],
      [326, 70, 66],
    ],
    hard: 0.6,
    dark: -0.9,
    traces: 0,
    seams: 0.65,
    star: 0,
  },
  // Lain Iwakura: brown and pale, at night among wires and screens.
  lain: {
    bones: { ...NOBODY, signal: 1 },
    width: 1.02,
    eyes: 1.2,
    chin: 0.5,
    fringe: 0.7,
    slant: 0.1,
    length: -0.1,
    lock: 0.7,
    points: 0.3,
    long: 0,
    dead: 0,
    light: [27, 66, 56],
    colors: [
      [24, 46, 56],
      [24, 40, 78],
      [20, 34, 80],
      [262, 46, 70],
    ],
    streams: 0.3,
    speed: 0.5,
    solid: 0.86,
    echo: 0.26,
    wires: 1,
    circling: 0.3,
    drifting: 1,
    size: 1.1,
    sway: 1.3,
    symbols: [0, 3, 0, 1, 0],
    scenery: { ...NOWHERE, rings: 0.8, echoes: 1, snowing: 0.8, net: 0.7, city: 0.5 },
    tints: [
      [262, 60, 72],
      [150, 62, 62],
      [22, 70, 68],
    ],
    hard: 0.2,
    dark: -0.7,
    traces: 0,
    seams: 0,
    star: 0,
  },
}

/** Their hair and skin, for those who are known by them. */
export const own: Partial<Record<LookName, { hair: Color; skin: Color; lips: Color }>> = {
  rei: { hair: [200, 58, 84], skin: [216, 34, 90], lips: [352, 34, 66] },
  motoko: { hair: [270, 62, 70], skin: [338, 32, 82], lips: [342, 52, 50] },
  lain: { hair: [20, 42, 43], skin: [26, 44, 82], lips: [8, 42, 60] },
}

/** What they have in common, whose heads are their own. */
const plain = {
  bones: { ...NOBODY, human: 1 },
  width: 1,
  eyes: 1,
  chin: 0,
  fringe: 0.7,
  slant: 0,
  length: 0,
  lock: 0,
  long: 0,
  dead: 0,
  points: 0,
  streams: 0,
  speed: 0.5,
  echo: 0,
  wires: 0,
  dark: 0,
  traces: 0,
  seams: 0,
  star: 0,
}

/** Those who aren't an angel. */
export const others: Record<'wolf' | 'serpent' | 'robot' | 'human', Look> = {
  // Silver and slate under a moon, with amber eyes.
  wolf: {
    ...plain,
    colors: [
      [210, 30, 88],
      [214, 26, 78],
      [220, 26, 66],
      [228, 30, 52],
    ],
    light: [40, 100, 64],
    solid: 0.95,
    circling: 0,
    drifting: 0.35,
    size: 1.2,
    sway: 0.15,
    symbols: [1, 0, 0, 0, 0],
    scenery: { ...NOWHERE, moon: 0.9, aurora: 0.85, pines: 1, snow: 0.6, breath: 1, chain: 1 },
    tints: [
      [212, 35, 84],
      [158, 70, 66],
      [222, 40, 56],
    ],
    hard: 0.3,
  },
  // Sea green and deep blue, with eyes like lamps under water.
  serpent: {
    ...plain,
    colors: [
      [96, 62, 76],
      [142, 58, 64],
      [172, 66, 54],
      [202, 66, 48],
    ],
    light: [66, 100, 66],
    solid: 0.96,
    circling: 0,
    drifting: 0.4,
    size: 1.2,
    sway: 0.55,
    symbols: [1, 0, 0, 0, 0],
    scenery: { ...NOWHERE, coil: 0.95, sea: 1, rain: 0.9 },
    tints: [
      [86, 48, 82],
      [162, 52, 54],
      [204, 58, 60],
    ],
    hard: 0.3,
  },
  // Brass, copper, and the green it goes with age.
  robot: {
    ...plain,
    colors: [
      [42, 80, 76],
      [32, 76, 66],
      [22, 66, 60],
      [168, 38, 54],
    ],
    light: [150, 95, 70],
    solid: 1,
    streams: 0.12,
    circling: 0.4,
    drifting: 0.7,
    size: 0.9,
    sway: 0.1,
    symbols: [0, 0, 5, 2, 0],
    scenery: { ...NOWHERE, gears: 0.9, circuits: 1 },
    tints: [
      [36, 80, 66],
      [150, 55, 56],
      [20, 62, 58],
    ],
    hard: 0.2,
  },
  // Warm, by evening light.
  human: {
    ...plain,
    colors: [
      [24, 52, 66],
      [26, 78, 82],
      [16, 72, 76],
      [350, 46, 62],
    ],
    light: [196, 70, 74],
    solid: 0.97,
    circling: 0.5,
    drifting: 1,
    size: 1.1,
    sway: 0.2,
    symbols: [0, 0, 0, 0, 1],
    scenery: { ...NOWHERE, print: 1, leaves: 1 },
    tints: [
      [22, 62, 68],
      [350, 85, 76],
      [42, 85, 66],
    ],
    hard: 0.15,
    dark: 0.2,
  },
}

/** Whichever of its looks the angel has now, it has wings, and some of what's around that one. */
const winged = (look: Look): Look => ({
  ...look,
  // Its own face, with something of each.
  bones: between(look.bones, { ...NOBODY, angel: 1 }, 0.72, () => 1),
  scenery: {
    ...NOWHERE,
    wings: 1,
    halo: 1,
    wheels: 0.9,
    rays: look.scenery.rays * 0.5,
    shadow: look.scenery.shadow * 0.6,
    rings: look.scenery.rings * 0.5,
  },
  star: 1,
  traces: 0,
  long: 0.8,
  // Gold over its own colours.
  tints: [[48, 90, 82], look.tints[1], look.tints[2]],
})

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
  const [from, to] = [turn, turn + 1].map((n) => winged(looks[LOOKS[n % COMING]]))
  return passing(from, to, (time - turn * EACH - (EACH - BECOMING)) / BECOMING, time)
}

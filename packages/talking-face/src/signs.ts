// Signs that come up among the characters, drawn stroke by stroke in bright colour, and go again:
// mostly when something is said with force, and otherwise seldom. Each has signs of its own.

export type Stroke = readonly [x0: number, y0: number, x1: number, y1: number]
const ring = (x: number, y: number, r: number, from = 0, to = 1, sides = 14): Stroke[] =>
  Array.from(
    { length: Math.ceil(sides * (to - from)) },
    (_, i, { length } = { length: Math.ceil(sides * (to - from)) }) => {
      const [a, b] = [i, i + 1].map((n) => (from + ((to - from) * n) / length) * Math.PI * 2)
      return [x + r * Math.cos(a), y + r * Math.sin(a), x + r * Math.cos(b), y + r * Math.sin(b)]
    },
  )
const path = (...at: number[]): Stroke[] =>
  Array.from({ length: at.length / 2 - 1 }, (_, i) => [
    at[i * 2],
    at[i * 2 + 1],
    at[i * 2 + 2],
    at[i * 2 + 3],
  ])

// From -1 to 1 each way. The runes are the old ones, as they were cut: only straight strokes.
const SIGNS = {
  hagalaz: [...path(-0.5, -1, -0.5, 1), ...path(0.5, -1, 0.5, 1), ...path(-0.5, 0.3, 0.5, -0.3)],
  isa: path(0, -1, 0, 1),
  nauthiz: [...path(0, -1, 0, 1), ...path(-0.45, 0.3, 0.45, -0.3)],
  berkano: path(-0.4, -1, -0.4, 1, 0.45, 0.5, -0.4, 0, 0.45, -0.5, -0.4, -1),
  dagaz: path(-0.7, -0.8, -0.7, 0.8, 0.7, -0.8, 0.7, 0.8, -0.7, -0.8),
  uruz: path(-0.5, -1, -0.5, 1, 0.5, 0.4, 0.5, -1),
  thurisaz: [...path(-0.3, -1, -0.3, 1), ...path(-0.3, 0.5, 0.45, 0, -0.3, -0.5)],
  fehu: [...path(-0.4, -1, -0.4, 1), ...path(-0.4, 0.1, 0.5, 0.75), ...path(-0.4, -0.35, 0.5, 0.3)],
  raidho: path(-0.45, -1, -0.45, 1, 0.45, 0.55, -0.45, 0.05, 0.5, -1),
  laguz: path(-0.25, -1, -0.25, 1, 0.45, 0.4),
  ingwaz: path(0, 0.8, 0.6, 0, 0, -0.8, -0.6, 0, 0, 0.8),
  jera: [...path(0.05, 0.8, -0.55, 0.3, 0.05, -0.2), ...path(-0.05, 0.2, 0.55, -0.3, -0.05, -0.8)],
  // A snake with its tail in its mouth.
  round: [...ring(0, 0, 0.8, 0.06, 1), ...path(0.8, 0.05, 0.55, 0.25), ...path(0.8, 0.05, 1, 0.3)],
  star: [
    ...path(0, 1, 0.16, 0.16, 1, 0, 0.16, -0.16, 0, -1, -0.16, -0.16, -1, 0, -0.16, 0.16, 0, 1),
  ],
  sun: [
    ...ring(0, 0, 0.75),
    ...ring(0, 0, 0.14, 0, 1, 6),
    ...path(0, 0.75, 0, 1.05),
    ...path(0, -0.75, 0, -1.05),
  ],
  seal: [
    ...ring(0, 0, 0.9),
    ...path(0, 0.9, 0.78, -0.45, -0.78, -0.45, 0, 0.9),
    ...ring(0, -0.02, 0.2, 0, 1, 8),
  ],
  key: [
    ...ring(0, 0.6, 0.35, 0, 1, 10),
    ...path(0, 0.25, 0, -1, 0.35, -1),
    ...path(0, -0.65, 0.3, -0.65),
  ],
  branch: [
    ...path(0, -1, 0, 1),
    ...path(-0.5, 0.7, 0, 0.3, 0.5, 0.7),
    ...path(-0.6, 0.1, 0, -0.3, 0.6, 0.1),
    ...ring(0, -0.8, 0.16, 0, 1, 6),
  ],
  prism: [
    ...path(-0.8, -0.6, 0, 0.8, 0.8, -0.6, -0.8, -0.6),
    ...path(-1.1, 0.2, -0.3, 0),
    ...path(0.35, 0.1, 1.1, 0.3),
    ...path(0.4, 0, 1.1, 0),
  ],
  eclipse: [...ring(0, 0, 0.8), ...ring(0.28, 0, 0.62, 0.15, 0.85)],
  blade: path(0, 1, 0.35, 0, 0, -1, -0.35, 0, 0, 1),
  veil: [...path(-0.9, 0, 0, 0.5, 0.9, 0, 0, -0.5, -0.9, 0), ...path(0, 0.28, 0, -0.28)],
  waves: [
    ...ring(-0.7, 0, 0.5, -0.14, 0.14, 24),
    ...ring(-0.7, 0, 0.95, -0.14, 0.14, 24),
    ...ring(-0.7, 0, 1.4, -0.14, 0.14, 24),
    ...ring(-0.7, 0, 0.1, 0, 1, 5),
  ],
  tone: path(-1, 0, -0.6, 0.5, -0.2, -0.8, 0.2, 0.9, 0.6, -0.5, 1, 0),
  gate: [
    ...path(-1, 0, -0.5, 0),
    ...path(-0.5, -0.6, -0.5, 0.6, 0.5, 0, -0.5, -0.6),
    ...path(0.5, 0.6, 0.5, -0.6),
    ...path(0.5, 0, 1, 0),
  ],
  cog: [
    ...ring(0, 0, 0.55, 0, 1, 10),
    ...[0, 1, 2, 3, 4, 5].flatMap((i) =>
      path(
        0.55 * Math.cos(i * 1.047),
        0.55 * Math.sin(i * 1.047),
        0.95 * Math.cos(i * 1.047),
        0.95 * Math.sin(i * 1.047),
      ),
    ),
  ],
  cell: [
    ...path(-1, 0, -0.2, 0),
    ...path(-0.2, -0.7, -0.2, 0.7),
    ...path(0.1, -0.35, 0.1, 0.35),
    ...path(0.1, 0, 1, 0),
  ],
  spiral: Array.from({ length: 22 }, (_, i): Stroke => {
    const [a, b] = [i, i + 1].map((n) => [n * 0.5, 0.1 + n * 0.04] as const)
    return [
      a[1] * Math.cos(a[0]),
      a[1] * Math.sin(a[0]),
      b[1] * Math.cos(b[0]),
      b[1] * Math.sin(b[0]),
    ]
  }),
  hand: [
    ...ring(0, -0.35, 0.45, 0.5, 1, 12),
    ...path(-0.45, -0.35, -0.5, 0.45),
    ...path(-0.18, -0.1, -0.2, 0.85),
    ...path(0.1, -0.1, 0.12, 0.9),
    ...path(0.36, -0.1, 0.42, 0.6),
    ...path(0.45, -0.4, 0.9, 0.05),
  ],
  hearth: [
    ...path(-0.8, -0.8, -0.8, 0.1, 0, 0.9, 0.8, 0.1, 0.8, -0.8, -0.8, -0.8),
    ...path(0, -0.8, -0.2, -0.3, 0, 0.15, 0.2, -0.3, 0, -0.8),
  ],
} satisfies Record<string, Stroke[]>
type Sign = keyof typeof SIGNS

export const ITS: Record<string, readonly Sign[]> = {
  angel: ['star', 'sun', 'seal', 'key', 'branch'],
  code: ['prism', 'sun', 'star', 'key'],
  shell: ['eclipse', 'blade', 'veil', 'seal'],
  signal: ['waves', 'tone', 'spiral', 'veil'],
  rei: ['eclipse', 'seal', 'cell', 'star'],
  motoko: ['gate', 'blade', 'cell', 'eclipse'],
  lain: ['waves', 'tone', 'spiral', 'gate'],
  hel: ['hagalaz', 'isa', 'nauthiz', 'berkano', 'dagaz'],
  wolf: ['uruz', 'thurisaz', 'fehu', 'raidho'],
  serpent: ['laguz', 'ingwaz', 'jera', 'round'],
  robot: ['gate', 'cog', 'cell', 'waves'],
  human: ['spiral', 'hand', 'hearth', 'branch'],
}

/** Runes and signs are white, silver or gold, whoever is there: hue, saturation, lightness. */
export const METALS = [
  [210, 12, 97],
  [214, 11, 76],
  [45, 88, 62],
] as const

export interface Shown {
  strokes: readonly Stroke[]
  /** In a head's own measure, as in `world.ts`. */
  x: number
  y: number
  size: number
  since: number
  lasts: number
  /** On its skin, where it turns with the head. */
  on: boolean
  /** Which of the metals. */
  tint: number
}

const chance = (n: number, what: number) => {
  const by = Math.sin(n * 78.233 + what * 37.719) * 43758.5453
  return by - Math.floor(by)
}
/** Seconds to come and to go, so that none of them flashes. */
const COMES = 0.9
const GOES = 1.4
/** Seconds between two, at the least, when it's said with force, and otherwise about. */
const SOON = 1.6
const SELDOM = 22

/** Brings signs and takes them away. */
export function createSigns() {
  let shown: Shown[] = []
  let n = 0
  let last = -99
  let next = 6
  let strong = false
  return {
    /** Those there are now. `force` is how strongly it speaks, and `much` how many come, 0 to 1. */
    at(time: number, who: string, force: number, much: number): readonly Shown[] {
      shown = shown.filter((one) => time < one.since + one.lasts && time >= one.since)
      const now = force > 0.45 && !strong
      // Until it has been calm again, it's the same word.
      strong = force > (strong ? 0.25 : 0.45)
      const due = now ? time - last > SOON / Math.max(0.3, much) : time > next
      if (!due || much <= 0 || shown.length > 1) return shown
      n++
      last = time
      next = time + (SELDOM * (0.6 + chance(n, 1))) / Math.max(0.3, much)
      const its = ITS[who] ?? ITS.angel
      const on = chance(n, 2) < 0.35
      const side = n % 2 ? 1 : -1
      // On its brow or a cheek, or in the air beside it.
      const [x, y] = on
        ? chance(n, 3) < 0.5 && who !== 'angel' && who !== 'robot'
          ? [0, 0.42]
          : [side * 0.34, -0.2]
        : [side * (0.95 + 0.45 * chance(n, 3)), -0.35 + 1.1 * chance(n, 4)]
      shown.push({
        strokes: SIGNS[its[Math.floor(chance(n, 5) * its.length)]],
        x,
        y,
        size: on ? 0.14 : 0.16 + 0.1 * chance(n, 6) + 0.08 * force,
        since: time,
        lasts: 3.6 + 1.6 * chance(n, 7),
        on,
        tint: Math.floor(chance(n, 8) * 3),
      })
      return shown
    },
  }
}

/** How strong it is now, and how much of it is drawn, both from 0 to 1. */
export function how({ since, lasts }: Shown, time: number) {
  const at = time - since
  const ease = (by: number) => {
    const t = Math.min(1, Math.max(0, by))
    return t * t * (3 - 2 * t)
  }
  return { strength: Math.min(ease(at / COMES), ease((lasts - at) / GOES)), drawn: ease(at / 1.5) }
}

/** How strong it is at a point, in the sign's own measure: 1 on a stroke. `thick` is half as wide. */
export function inked(
  strokes: readonly Stroke[],
  drawn: number,
  x: number,
  y: number,
  thick: number,
) {
  let best = 9
  const many = drawn * strokes.length
  for (let i = 0; i < many; i++) {
    const [x0, y0, x1, y1] = strokes[i]
    const part = Math.min(1, many - i)
    const [bx, by] = [(x1 - x0) * part, (y1 - y0) * part]
    const t = Math.min(1, Math.max(0, ((x - x0) * bx + (y - y0) * by) / (bx * bx + by * by || 1)))
    best = Math.min(best, Math.hypot(x - x0 - bx * t, y - y0 - by * t))
  }
  return Math.max(0, Math.min(1, 1.6 - (1.1 * best) / thick))
}

// The heads of those who were first drawn by hand: large eyes, a small nose, a sharp chin, and hair
// in a few large locks. Their faces share one mesh, and each has hair and things of her own.
import { CatmullRomCurve3, Vector3 } from 'three'
import type { Move, Solid } from './clay.ts'
import { drawn } from './drawn.data.ts'
import { bytes, numbers } from './unpack.ts'

export const DRAWN = ['rei', 'motoko', 'lain'] as const
export type Drawn = (typeof DRAWN)[number]
export const isDrawn = (who: string | undefined): who is Drawn =>
  (DRAWN as readonly (string | undefined)[]).includes(who)

const [SKIN, EYE, HAIR, BONE, FUR, MARK] = [1, 2, 6, 7, 8, 9]

export function faceOf(who: Drawn): Solid & { eye: Vector3 } {
  const part = Float32Array.from(bytes(drawn.parts))
  const position = numbers(new Int16Array(bytes(drawn.faces[who]).buffer), 8192)
  const low = new Vector3(9, 9, 9)
  const high = low.clone().negate()
  part.forEach((made, i) => {
    if (made !== EYE || position[i * 3] < 0) return
    const p = new Vector3().fromArray(position, i * 3)
    low.min(p)
    high.max(p)
  })
  const moves: Partial<Record<Move, Float32Array>> = {}
  for (const [name, text] of Object.entries(drawn.moves))
    moves[name as Move] = numbers(new Int16Array(bytes(text).buffer), 32768)
  return {
    position,
    part,
    corners: [...new Uint16Array(bytes(drawn.corners).buffer)],
    same: position,
    moves,
    eye: low.add(high).multiplyScalar(0.5),
  }
}

/** The skull hair lies on: its middle, and how far it reaches each way. */
const MIDDLE = new Vector3(0, 0.34, -0.02)
const SIZE = new Vector3(0.68, 0.7, 0.76)
/** A place on it, by how far round from the front, how high, and how far off it. */
function on(round: number, high: number, off: number) {
  const up = (high - MIDDLE.y) / (SIZE.y * off)
  const flat = up > 0 ? Math.sqrt(Math.max(0, 1 - up * up)) : 1
  return new Vector3(
    Math.sin(round) * SIZE.x * flat * off,
    high,
    Math.cos(round) * SIZE.z * flat * off + MIDDLE.z,
  )
}

interface Lock {
  /** How far round its root is and its tip, and how low that hangs. */
  from: number
  to: number
  low: number
  wide: number
  /** How far off it stands, halfway and at its tip. */
  off?: number
  tip?: number
  /** How thick it is, for its width. */
  thick?: number
}
/** The same at both sides, or nearly: hair never is. */
const both = (locks: readonly Lock[], by = 0.03): Lock[] =>
  locks.flatMap((lock, i) => [
    lock,
    { ...lock, from: -lock.from, to: -lock.to + by * (i % 2 ? 1 : -1), low: lock.low + by },
  ])

interface Cut {
  /** Where all of it begins. */
  crown: readonly [round: number, high: number]
  off: number
  locks: readonly Lock[]
  /** How low the hair is that lies close under the locks, at the front, the sides and the back. */
  under: readonly [front: number, side: number, back: number]
}

const CUTS: Record<Drawn, Cut> = {
  // Light and feathered: one long lock between her eyes, and the sides curve in over her cheeks.
  rei: {
    crown: [0, 1],
    off: 1.13,
    under: [0.5, -0.3, -0.5],
    locks: [
      { from: 0.02, to: -0.03, low: -0.06, wide: 0.25, off: 1.15, tip: 1.06 },
      { from: -0.18, to: -0.27, low: 0.09, wide: 0.25, off: 1.13, tip: 1.04 },
      { from: 0.2, to: 0.24, low: 0.1, wide: 0.24, off: 1.14, tip: 1.05 },
      { from: -0.4, to: -0.55, low: 0.13, wide: 0.27, off: 1.14, tip: 1.05 },
      { from: 0.4, to: 0.5, low: 0.15, wide: 0.27, off: 1.13, tip: 1.05 },
      { from: -0.62, to: -0.8, low: 0.0, wide: 0.26, off: 1.16, tip: 1.06 },
      { from: 0.62, to: 0.78, low: 0.03, wide: 0.26, off: 1.16, tip: 1.06 },
      ...both([
        { from: 1.02, to: 0.74, low: -0.4, wide: 0.3, off: 1.24, tip: 0.84 },
        { from: 1.15, to: 0.92, low: -0.55, wide: 0.36, off: 1.3, tip: 0.84 },
        { from: 1.4, to: 1.18, low: -0.62, wide: 0.42, off: 1.32, tip: 0.9 },
        { from: 1.75, to: 1.6, low: -0.58, wide: 0.44, off: 1.3, tip: 1.0 },
        { from: 2.1, to: 2.0, low: -0.66, wide: 0.44, off: 1.26, tip: 1.0 },
        { from: 2.5, to: 2.45, low: -0.62, wide: 0.44, off: 1.22, tip: 1.04 },
        { from: 2.9, to: 2.85, low: -0.7, wide: 0.44, off: 1.2, tip: 1.02 },
      ]),
      // What never lies flat.
      { from: 0.3, to: 0.7, low: 1.13, wide: 0.05, off: 1.3, tip: 1.3 },
    ],
  },
  // Thick and heavy, from a parting at her left: swept over her brow, and in points to her jaw.
  motoko: {
    crown: [0.5, 0.99],
    off: 1.16,
    under: [0.56, -0.25, -0.55],
    locks: [
      { from: 0.22, to: -0.12, low: 0.16, wide: 0.27, off: 1.2, tip: 1.06 },
      { from: 0.12, to: -0.42, low: 0.05, wide: 0.32, off: 1.22, tip: 1.08 },
      { from: -0.08, to: -0.68, low: -0.1, wide: 0.34, off: 1.24, tip: 1.08 },
      { from: 0.34, to: 0.34, low: 0.24, wide: 0.22, off: 1.2, tip: 1.08 },
      { from: 0.46, to: 0.66, low: 0.04, wide: 0.3, off: 1.23, tip: 1.08 },
      ...both([
        { from: 0.8, to: 0.88, low: -0.5, wide: 0.34, off: 1.3, tip: 1.0 },
        { from: 1.05, to: 1.0, low: -0.72, wide: 0.42, off: 1.36, tip: 0.98 },
        { from: 1.38, to: 1.28, low: -0.6, wide: 0.46, off: 1.36, tip: 1.1 },
        { from: 1.75, to: 1.72, low: -0.56, wide: 0.48, off: 1.32, tip: 1.16 },
        { from: 2.15, to: 2.15, low: -0.66, wide: 0.5, off: 1.28, tip: 1.14 },
        { from: 2.55, to: 2.55, low: -0.72, wide: 0.5, off: 1.24, tip: 1.1 },
        { from: 2.95, to: 2.95, low: -0.76, wide: 0.5, off: 1.2, tip: 1.06 },
      ]),
    ],
  },
  // Plain, short and close, with an uneven fringe, and the one long lock she ties.
  lain: {
    crown: [0.1, 1],
    off: 1.09,
    under: [0.52, -0.1, -0.35],
    locks: [
      { from: -0.06, to: -0.08, low: 0.27, wide: 0.23, off: 1.11, tip: 1.06 },
      { from: 0.12, to: 0.14, low: 0.31, wide: 0.22, off: 1.1, tip: 1.06 },
      { from: -0.25, to: -0.3, low: 0.24, wide: 0.24, off: 1.11, tip: 1.06 },
      { from: 0.32, to: 0.36, low: 0.25, wide: 0.24, off: 1.11, tip: 1.06 },
      { from: -0.46, to: -0.54, low: 0.28, wide: 0.24, off: 1.11, tip: 1.06 },
      { from: 0.54, to: 0.6, low: 0.28, wide: 0.24, off: 1.11, tip: 1.06 },
      { from: -0.68, to: -0.78, low: 0.14, wide: 0.24, off: 1.12, tip: 1.06 },
      { from: 0.74, to: 0.8, low: 0.2, wide: 0.22, off: 1.12, tip: 1.06 },
      { from: -0.95, to: -0.92, low: -0.34, wide: 0.3, off: 1.17, tip: 0.98 },
      ...both([
        { from: 1.2, to: 1.16, low: -0.3, wide: 0.34, off: 1.19, tip: 1.02 },
        { from: 1.5, to: 1.46, low: -0.36, wide: 0.38, off: 1.2, tip: 1.04 },
        { from: 1.9, to: 1.86, low: -0.4, wide: 0.4, off: 1.18, tip: 1.02 },
        { from: 2.3, to: 2.28, low: -0.46, wide: 0.42, off: 1.16, tip: 0.98 },
        { from: 2.75, to: 2.72, low: -0.5, wide: 0.42, off: 1.14, tip: 0.95 },
      ]),
      // Above the clip, and below it, where it spreads.
      { from: 0.92, to: 0.95, low: -0.2, wide: 0.2, off: 1.2, tip: 1.2, thick: 0.6 },
      { from: 0.9, to: 0.86, low: -0.98, wide: 0.22, off: 1.2, tip: 1.14, thick: 0.6 },
      { from: 0.96, to: 1.0, low: -0.92, wide: 0.2, off: 1.22, tip: 1.2, thick: 0.6 },
    ],
  },
}

export function hairOf(who: Drawn): Solid {
  const cut = CUTS[who]
  const position: number[] = []
  const root: number[] = []
  const along: number[] = []
  /** How far across its lock each point is, for a line to be drawn at its sides. */
  const same: number[] = []
  const corners: number[] = []
  const put = (p: Vector3, from: Vector3, t: number, aside = 0) => {
    same.push(aside, 0, 0)
    position.push(...p.toArray())
    root.push(...from.toArray())
    along.push(t)
    return along.length - 1
  }
  // Close to her head, so that nothing shows between the locks.
  const [across, down] = [36, 14]
  const first = along.length
  for (let i = 0; i <= across; i++) {
    const round = (i / across) * Math.PI * 2 - Math.PI
    const far = Math.abs(round)
    const [front, side, back] = cut.under
    const ease = (a: number, b: number, t: number) => a + (b - a) * t * t * (3 - 2 * t)
    const low =
      far < 0.7
        ? front
        : far < 1.25
          ? ease(front, side, (far - 0.7) / 0.55)
          : ease(side, back, (far - 1.25) / 1.9)
    for (let n = 0; n <= down; n++) {
      const t = n / down
      const top = MIDDLE.y + SIZE.y * 1.04
      const p = on(round, low + (top - low) * (1 - t) ** 1.6, 1.04)
      put(p, p, 0)
      if (!i || !n) continue
      const a = first + i * (down + 1) + n
      const b = a - down - 1
      corners.push(a - 1, b - 1, a, b - 1, b, a)
    }
  }
  for (const lock of cut.locks) {
    const { off = cut.off, tip = off, thick = 0.34 } = lock
    const top = MIDDLE.y + SIZE.y * cut.off * 0.985
    const at = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      // Down over the skull first, and then straight.
      const round = lock.from + (lock.to - lock.from) * t ** 1.4
      const high =
        top + (lock.low - top) * (0.35 * t * t + 0.65 * (1 - Math.cos((t * Math.PI) / 2)))
      const out =
        t < 0.6
          ? cut.off + (off - cut.off) * (t / 0.6)
          : off + (tip - off) * ((t - 0.6) / 0.4) ** 1.5
      return on(round, high, out)
    })
    const begin = on(cut.crown[0], cut.crown[1] + 0.04, cut.off)
    at[0].lerp(begin, 0.6)
    const curve = new CatmullRomCurve3(at, false, 'centripetal')
    const steps = 12
    const start = along.length
    for (let n = 0; n <= steps; n++) {
      const t = n / steps
      const p = curve.getPoint(t)
      const way = curve.getTangent(t)
      const out = p
        .clone()
        .sub(MIDDLE)
        .setY(Math.max(0, p.y - MIDDLE.y))
        .divide(SIZE)
        .normalize()
      const away = out.addScaledVector(way, -out.dot(way)).normalize()
      const side = way.clone().cross(away).normalize()
      // Narrow where it begins, widest past the middle, and then a point.
      const wide =
        (lock.wide / 2) *
        (t < 0.55
          ? 0.45 + 0.55 * Math.sin((t / 0.55) * 1.571)
          : Math.sqrt(Math.max(0, 1 - ((t - 0.55) / 0.45) ** 1.7)))
      for (const [a, b] of [
        [1, -0.3],
        [0.55, 0.75],
        [0, 1],
        [-0.55, 0.75],
        [-1, -0.3],
        [0, -0.4],
      ])
        put(
          p
            .clone()
            .addScaledVector(side, a * wide)
            .addScaledVector(away, b * wide * thick),
          at[0],
          Math.max(0.001, t),
          a,
        )
      if (!n) continue
      for (let k = 0; k < 6; k++) {
        const [a, b] = [start + n * 6 + k, start + n * 6 + ((k + 1) % 6)]
        corners.push(a - 6, b - 6, a, b - 6, b, a)
      }
    }
  }
  return {
    position: Float32Array.from(position),
    part: new Float32Array(along.length).fill(HAIR),
    corners,
    same: Float32Array.from(same),
    root: Float32Array.from(root),
    along: Float32Array.from(along),
    moves: {},
  }
}

/** Her neck and shoulders, and what's round her neck. */
export function bustOf(who: Drawn): Solid {
  // How high, how far across and how far through, and what it's made of.
  const rings: (readonly [number, number, number, number])[] = [
    [-0.3, 0.2, 0.2, SKIN],
    [-0.75, 0.21, 0.2, SKIN],
    ...(who === 'rei'
      ? ([
          [-0.76, 0.3, 0.28, BONE],
          [-1.02, 0.31, 0.3, BONE],
          [-1.03, 0.33, 0.32, MARK],
          [-1.08, 0.34, 0.33, MARK],
          [-1.1, 0.5, 0.36, BONE],
          [-1.25, 1.0, 0.44, BONE],
          [-1.6, 1.22, 0.5, BONE],
        ] as const)
      : who === 'motoko'
        ? ([
            [-0.95, 0.24, 0.22, SKIN],
            [-0.96, 0.33, 0.3, FUR],
            [-1.12, 0.46, 0.34, FUR],
            [-1.28, 1.05, 0.44, FUR],
            [-1.6, 1.25, 0.5, FUR],
          ] as const)
        : ([
            [-0.95, 0.26, 0.22, SKIN],
            [-1.05, 0.5, 0.3, SKIN],
            [-1.1, 0.56, 0.35, BONE],
            [-1.24, 0.9, 0.42, BONE],
            [-1.6, 1.08, 0.48, BONE],
          ] as const)),
  ]
  const position: number[] = []
  const part: number[] = []
  const corners: number[] = []
  const around = 28
  rings.forEach(([high, wide, thick, made], n) => {
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2
      position.push(Math.sin(a) * wide, high, Math.cos(a) * thick + 0.02)
      part.push(made)
      if (!i || !n) continue
      const b = part.length - 1
      const c = b - around - 1
      corners.push(c - 1, b - 1, b, c - 1, b, c)
    }
  })
  return {
    position: Float32Array.from(position),
    part: Float32Array.from(part),
    corners,
    moves: {},
  }
}

/** Boxes, each between two points, as wide and as thick as it says. */
function bars(
  all: readonly (readonly [
    from: Vector3,
    to: Vector3,
    wide: number,
    thick: number,
    part: number,
  ])[],
): Solid {
  const position: number[] = []
  const part: number[] = []
  const corners: number[] = []
  for (const [from, to, wide, thick, made] of all) {
    const way = to.clone().sub(from).normalize()
    const middle = from.clone().add(to).divideScalar(2)
    const out = middle.clone().sub(MIDDLE).setY(0).normalize()
    out.addScaledVector(way, -out.dot(way)).normalize()
    const side = way.clone().cross(out)
    const first = part.length
    for (const end of [from, to])
      for (const [a, b] of [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ]) {
        position.push(
          ...end
            .clone()
            .addScaledVector(side, (a * wide) / 2)
            .addScaledVector(out, (b * thick) / 2)
            .toArray(),
        )
        part.push(made)
      }
    for (const [a, b, c, d] of [
      [0, 1, 2, 3],
      [7, 6, 5, 4],
      [0, 4, 5, 1],
      [1, 5, 6, 2],
      [2, 6, 7, 3],
      [3, 7, 4, 0],
    ])
      corners.push(first + a, first + b, first + c, first + a, first + c, first + d)
  }
  return {
    position: Float32Array.from(position),
    part: Float32Array.from(part),
    corners,
    moves: {},
  }
}

/** What each of them wears in her hair. */
export const WORN: Partial<Record<Drawn, () => Solid>> = {
  // The two clips that listen to her, each a pale wedge with a dark slit.
  rei: () =>
    bars(
      [-1, 1].flatMap((side) => [
        [on(side * 0.62, 0.86, 1.2), on(side * 0.84, 0.56, 1.27), 0.13, 0.09, BONE] as const,
        [on(side * 0.66, 0.79, 1.27), on(side * 0.79, 0.62, 1.33), 0.035, 0.05, MARK] as const,
      ]),
    ),
  // Two bars, crossed.
  lain: () => {
    const [x, y, z] = on(0.93, -0.16, 1.32).toArray()
    return bars(
      [-1, 1].map(
        (way) =>
          [
            new Vector3(x - 0.085, y + 0.11 * way, z + 0.06),
            new Vector3(x + 0.085, y - 0.11 * way, z - 0.06),
            0.05,
            0.05,
            MARK,
          ] as const,
      ),
    )
  },
}

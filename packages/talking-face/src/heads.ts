// The heads, as solid shapes: how far any point is from the surface, and what is painted there.
// x is to the right, y up and z towards whoever is looking, with a head about 2 tall around 0.

import { type Look, looks } from './looks.ts'
import type { Mouth } from './mouth.ts'

export const HEADS = ['angel', 'human', 'wolf', 'serpent', 'robot'] as const
export type Kind = (typeof HEADS)[number]

export interface Pose extends Mouth {
  /** Turned to the side, up and over, in radians. */
  yaw: number
  pitch: number
  roll: number
  /** 1 is open, 0 shut. */
  eyes: number
  /** Where it looks, from -1 to 1. */
  lookX: number
  lookY: number
  /** How strongly it says something, for which it leans in, and how near one of its eyes is looked
   * at, both from 0 to 1. Only solid heads do that. */
  force?: number
  near?: number
  look?: Look
}

/** What a point of a head is made of. */
export const Part = {
  none: 0,
  skin: 1,
  eye: 2,
  dark: 3,
  teeth: 4,
  edge: 5,
  hair: 6,
  bone: 7,
  fur: 8,
  mark: 9,
} as const

export interface Head {
  /** How it holds itself: turned a little to one side. */
  yaw: number
  pitch: number
  distance(x: number, y: number, z: number, pose: Pose): number
  paint(x: number, y: number, z: number, pose: Pose): number
}

const { abs, floor, max, min, sqrt } = Math
/** Math.hypot is several times slower. */
const hypot = (x: number, y: number) => sqrt(x * x + y * y)
const clamp = (n: number, low = 0, high = 1) => min(high, max(low, n))

/** One shape joined to another with a rounded seam, `k` wide. */
function join(a: number, b: number, k: number) {
  const h = max(k - abs(a - b), 0) / k
  return min(a, b) - h * h * k * 0.25
}
const carve = (from: number, what: number, k: number) => -join(-from, what, k)

const ball = (x: number, y: number, z: number, r: number) => sqrt(x * x + y * y + z * z) - r

function egg(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  const a = hypot3(x / rx, y / ry, z / rz)
  const b = hypot3(x / (rx * rx), y / (ry * ry), z / (rz * rz))
  return b < 1e-6 ? -min(rx, ry, rz) : (a * (a - 1)) / b
}
const hypot3 = (x: number, y: number, z: number) => sqrt(x * x + y * y + z * z)

/** A rod from a to b, thinner or thicker at its end. */
function rod(
  x: number,
  y: number,
  z: number,
  ax: number,
  ay: number,
  az: number,
  bx0: number,
  by0: number,
  bz0: number,
  ra: number,
  rb: number,
) {
  // Worked out tens of thousands of times for each picture, so without any arrays.
  const bx = bx0 - ax
  const by = by0 - ay
  const bz = bz0 - az
  const px = x - ax
  const py = y - ay
  const pz = z - az
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz))
  return hypot3(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t)
}

function box(x: number, y: number, z: number, rx: number, ry: number, rz: number, round: number) {
  const qx = abs(x) - rx + round
  const qy = abs(y) - ry + round
  const qz = abs(z) - rz + round
  return hypot3(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - round
}

/** How far into an oval a point is: under 1 is inside. */
const oval = (x: number, y: number, rx: number, ry: number) => hypot(x / rx, y / ry)

type Line = readonly [x0: number, y0: number, x1: number, y1: number]
/** How far a point of a face is from the nearest of these. */
function off(x: number, y: number, lines: readonly Line[]) {
  let best = 9
  for (const [x0, y0, x1, y1] of lines) {
    const [bx, by] = [x1 - x0, y1 - y0]
    const t = clamp(((x - x0) * bx + (y - y0) * by) / (bx * bx + by * by))
    best = min(best, hypot(x - x0 - bx * t, y - y0 - by * t))
  }
  return best
}
/** Light laid in its skin, as in a circuit, and what's at the ends. */
const TRACES: Line[] = [
  [0.42, -0.1, 0.35, -0.17],
  [0.35, -0.17, 0.35, -0.27],
  [0.1, 0.27, 0.1, 0.4],
  [0.1, 0.4, 0.24, 0.52],
]
const ENDS = [
  [0.35, -0.27],
  [0.1, 0.27],
] as const
/** Where its plates meet. */
const SEAMS: Line[] = [
  [0.5, 0, 0.37, -0.3],
  [0.37, -0.3, 0.15, -0.53],
  [0.15, -0.53, 0.15, -0.7],
  [0.07, -0.1, 0.2, -0.16],
  [0.2, -0.16, 0.42, -0.12],
  [0, 0.26, 0, 0.7],
]

/** Short hair, in tufts, over its ears. */
function tousled(x: number, y: number, z: number) {
  if (y < -0.1) return 0.1 - y
  const tuft = 0.035 * Math.sin(x * 17 + y * 5) * Math.sin(z * 13 + x * 6)
  let d = egg(x, y - 0.38, z + 0.17, 0.69, 0.66, 0.74) + tuft
  d = join(d, egg(x + 0.14, y - 0.86, z - 0.28, 0.36, 0.16, 0.26) + tuft * 1.5, 0.1)
  return carve(d, egg(x, y + 0.12, z - 0.72, 0.5, 0.66 - x * 0.12, 0.66), 0.04)
}

const human: Head = {
  yaw: -0.22,
  pitch: 0.02,
  distance(x, y, z, pose) {
    const a = abs(x)
    // The jaw goes down with everything under the lips.
    const low = clamp((-0.4 - y) / 0.2)
    const j = y + low * pose.open * 0.13
    let d = egg(x, y - 0.28, z + 0.12, 0.62, 0.66, 0.72)
    d = join(d, egg(x, j + 0.24, z - 0.06, 0.46, 0.6, 0.5), 0.16)
    d = join(d, ball(x, j + 0.72, z - 0.3, 0.15), 0.2)
    d = join(d, ball(a - 0.33, y + 0.1, z - 0.32, 0.15), 0.16)
    d = join(d, rod(a, y, z, 0.08, 0.2, 0.56, 0.38, 0.22, 0.42, 0.06, 0.05), 0.08)
    d = carve(d, ball(a - 0.23, y - 0.06, z - 0.66, 0.13), 0.12)
    d = join(d, ball(a - 0.23, y - 0.06, z - 0.42, 0.125), 0.02)
    d = join(d, rod(x, y, z, 0, 0.14, 0.55, 0, -0.14, 0.74, 0.045, 0.07), 0.07)
    d = join(d, ball(a - 0.075, y + 0.17, z - 0.64, 0.05), 0.05)
    d = join(d, egg(x, y + 0.42, z - 0.5, 0.2, 0.13 + pose.open * 0.05, 0.12), 0.08)
    d = join(d, egg(a - 0.63, y - 0.02, z + 0.1, 0.07, 0.18, 0.12), 0.03)
    d = join(d, rod(x, y, z, 0, -0.6, -0.2, 0, -1.5, -0.35, 0.3, 0.34), 0.12)
    return min(d, tousled(x, y, z))
  },
  paint(x, y, z, pose) {
    if (tousled(x, y, z) < 0.016)
      return Math.sin(x * 46 + y * 9 + Math.sin(z * 9) * 2) > 0.3 ? Part.edge : Part.hair
    if (z < 0.2) return Part.skin
    const a = abs(x)
    const high = 0.014 + 0.085 * pose.eyes
    const eye = oval(a - 0.23, y - 0.06, 0.125, high)
    if (eye < 1) {
      const iris = hypot(
        x - (x < 0 ? -0.23 : 0.23) - pose.lookX * 0.05,
        y - 0.06 - pose.lookY * 0.03,
      )
      if (pose.eyes < 0.3) return Part.dark
      return iris < 0.022 ? Part.dark : iris < 0.066 ? Part.eye : Part.teeth
    }
    if (eye < 1.35 && y > 0.06) return Part.dark
    // Brows, and the lines that come of smiling.
    const brow = y - 0.235 + (a - 0.22) ** 2 * 2.2
    if (abs(brow) < 0.026 && a > 0.09 && a < 0.38) return Part.dark
    if (eye < 1.9 && eye > 1.68 && y < 0.05) return Part.edge
    if (off(a, y, SMILES) < 0.011) return Part.edge
    const wide = 0.17 + pose.wide * (pose.wide > 0 ? 0.05 : 0.09)
    const tall = 0.012 + pose.open * 0.15 + pose.teeth * 0.03
    const mouthY = y + 0.42 + pose.open * 0.05
    const mouth = oval(x, mouthY, wide, tall)
    if (mouth < 1) {
      const shows = pose.teeth > 0.25 || (pose.open > 0.25 && mouthY > tall * 0.35)
      return shows ? Part.teeth : Part.dark
    }
    if (oval(x, mouthY, wide + 0.05, tall + 0.055) < 1) return Part.edge
    // Stubble.
    const low = y < -0.3 - a * 0.1 + clamp(a - 0.3) * 1.6 && y > -0.95
    return low && Math.sin(x * 97 + y * 31) * Math.sin(y * 83 - x * 41) > 0.1 ? Part.fur : Part.skin
  },
}
const SMILES: Line[] = [
  [0.15, -0.2, 0.25, -0.36],
  [0.25, -0.36, 0.25, -0.46],
  [0.4, 0.05, 0.47, 0.1],
  [0.4, 0.02, 0.48, 0.02],
  [0.03, 0.43, 0.2, 0.45],
]

/** Neither man nor woman: wide cheekbones, large eyes, a small chin, and hair cut level with it. */
const angel: Head = {
  yaw: -0.26,
  pitch: 0.04,
  distance(x, y, z, pose) {
    const look = pose.look ?? looks.code
    const hair = y < -1.3 && look.long < 0.02 ? -1.15 - y : hairOf(x, y, z, look)
    x /= look.width
    const a = abs(x)
    const low = clamp((-0.46 - y) / 0.18)
    const j = y + low * pose.open * 0.11
    let d = egg(x, y - 0.24, z + 0.1, 0.62, 0.6, 0.64)
    d = join(d, egg(x, j + 0.16, z - 0.07, 0.52, 0.55, 0.48), 0.14)
    // From wide cheekbones in to a small chin.
    d = join(
      d,
      rod(
        a,
        j,
        z,
        0.44,
        -0.28,
        0.08,
        0.13 - look.chin * 0.1,
        -0.68 - look.chin * 0.04,
        0.4,
        0.08,
        0.08,
      ),
      0.14,
    )
    d = join(d, rod(a, y, z, 0.31, -0.09, 0.41, 0.48, 0.02, 0.18, 0.09, 0.07), 0.08)
    d = carve(d, ball(a - 0.225, y - 0.05, z - 0.64, 0.125), 0.1)
    if (look.dead > 0.02 && x > -0.1) {
      // Hollow where its cheek and its eye were.
      const gone = (1 - look.dead) * 0.3
      d = carve(d, ball(x - 0.35, y + 0.3, z - 0.5, 0.19) + gone, 0.07)
      d = carve(d, ball(x - 0.23, y - 0.05, z - 0.62, 0.2) + gone, 0.05)
    }
    d = join(d, ball(a - 0.23, y - 0.05, z - 0.4, 0.13), 0.02)
    d = join(d, rod(x, y, z, 0, 0.15, 0.53, 0, -0.17, 0.7, 0.035, 0.045), 0.05)
    d = join(d, ball(a - 0.05, y + 0.19, z - 0.61, 0.035), 0.04)
    d = join(d, egg(x, y + 0.43, z - 0.48, 0.15, 0.1 + pose.open * 0.05, 0.1), 0.07)
    d = join(d, rod(x, y, z, 0, -0.55, -0.2, 0, -1.5, -0.3, 0.21, 0.25), 0.1)
    d = min(d, hair)
    return look.dead > 0.02 ? min(d, crownOf(x, y, z) + (1 - look.dead) * 0.3) : d
  },
  paint(x, y, z, pose) {
    const look = pose.look ?? looks.code
    if (look.dead > 0.5 && crownOf(x, y, z) < 0.016) return Part.bone
    if (hairOf(x, y, z, look) < 0.016) {
      // What her lock is tied with.
      if (look.lock > 0.5 && x > 0.42 && z > 0.2 && abs(y + 0.3) < 0.03) return Part.mark
      // Strands, falling from its parting, which is in the middle of long hair.
      const from = x + 0.16 * (1 - look.long)
      const strand = Math.sin(Math.atan2(from, y > 0.55 ? 0.5 : 1.05 - y) * 34 + z * 5)
      return strand > 0.35 ? Part.edge : Part.hair
    }
    if (z < 0.2) return Part.skin
    const a = abs(x)
    const [ex, ey] = [a - 0.23, y - 0.05]
    if (x > 0.02 && look.dead > 0.5) {
      // Bone: a light far back in the eye, the hole of its nose, and teeth past the end of its lips.
      if (hypot(ex - pose.lookX * 0.03, ey) < 0.045 * (0.4 + 0.6 * pose.eyes)) return Part.eye
      if (oval(ex, ey, 0.155, 0.15) < 1) return Part.dark
      if (y < -0.04 && y > -0.2 && x < 0.035 + (-0.04 - y) * 0.35) return Part.dark
      const jaws = y + 0.43 + pose.open * 0.045
      const apart = 0.008 + pose.open * 0.1
      if (x < 0.37 && abs(jaws) < apart + 0.075) {
        if (abs(jaws) < apart || Math.sin(x * 68) < -0.55) return Part.dark
        return Part.teeth
      }
      if (abs(x - 0.03 - 0.012 * Math.sin(y * 31)) < 0.014) return Part.dark
      return Part.bone
    }
    const eye = oval(ex, ey - ex * 0.16, 0.135 * look.eyes, 0.01 + 0.068 * look.eyes * pose.eyes)
    if (eye < 1) {
      if (pose.eyes < 0.3) return Part.dark
      const iris = hypot(x - (x < 0 ? -0.23 : 0.23) - pose.lookX * 0.04, ey - pose.lookY * 0.025)
      // Hel's living eye isn't like the other.
      const its = look.dead > 0.5 ? Part.mark : Part.eye
      return iris < 0.02 ? Part.dark : iris < 0.07 * look.eyes ? its : Part.teeth
    }
    if (eye < 1.25 && ey > 0) return Part.dark
    if (look.star > 0.05 && abs(x) / 0.04 + abs(y - 0.37) / 0.085 < look.star) return Part.mark
    if (look.traces > 0.05) {
      for (const [px, py] of ENDS) if (hypot(a - px, y - py) < 0.026 * look.traces) return Part.mark
      if (off(a, y, TRACES) < 0.0125 * look.traces) return Part.mark
    }
    if (look.seams > 0.05) {
      if (hypot(a - 0.1, y + 0.9) < 0.04 * look.seams) return Part.mark
      if (off(a, y, SEAMS) < 0.0125 * look.seams) return Part.dark
    }
    // Fine brows, higher in the middle, which look kind.
    if (abs(ey - 0.19 + ex * 0.16 + ex * ex * 1.5) < 0.017 && abs(ex) < 0.12) return Part.edge
    const wide = 0.14 + pose.wide * (pose.wide > 0 ? 0.045 : 0.06)
    const tall = 0.021 + pose.open * 0.125 + pose.teeth * 0.025
    const mouthY = y + 0.43 + pose.open * 0.045
    if (oval(x, mouthY, wide, tall) < 1) {
      const shows = pose.teeth > 0.25 || (pose.open > 0.3 && mouthY > tall * 0.4)
      return shows ? Part.teeth : Part.dark
    }
    return oval(x, mouthY, wide + 0.03, tall + 0.04) < 1 ? Part.edge : Part.skin
  },
}

/** A thin band, with points that rise from it. */
function crownOf(x: number, y: number, z: number) {
  const a = abs(x)
  // Out of reach of most of it.
  if (y < 0.3) return 0.34 - y
  const band = hypot(hypot(x, z + 0.1) - 0.7, y - 0.6) - 0.03
  const middle = rod(a, y, z, 0, 0.6, 0.6, 0, 1.03, 0.52, 0.042, 0.008)
  const next = rod(a, y, z, 0.3, 0.6, 0.53, 0.35, 0.95, 0.47, 0.036, 0.008)
  const last = rod(a, y, z, 0.55, 0.6, 0.33, 0.65, 0.88, 0.29, 0.032, 0.008)
  return min(band, middle, next, last)
}

/** Full on top, and down past its cheeks to its chin, where it turns in. */
function hairOf(x: number, y: number, z: number, look: Look) {
  const a = abs(x)
  // Cut in points, lower down.
  const cut = look.points * 0.1 * Math.sin(x * 21 + z * 11)
  const s = y + clamp(0.1 - y) * (cut + look.length)
  let d = egg(x, y - 0.3, z + 0.12, 0.73, 0.7, 0.72)
  d = join(d, rod(a, s, z * 0.8, 0.6, 0.2, 0, 0.63, -0.42, 0.06, 0.16, 0.13), 0.12)
  d = join(d, rod(a, s, z * 0.8, 0.63, -0.42, 0.06, 0.5, -0.62, 0.14, 0.13, 0.04), 0.06)
  // Not over its face. Its fringe is longer on one side.
  const fringe = look.fringe - x * look.slant + cut * 0.8
  const face = egg(x + 0.03, y + 0.24, z - 0.66, 0.52, max(0.5, fringe), 0.72)
  d = carve(d, face, 0.03)
  // It grows from nothing, so that it can come and go.
  const lock = rod(x, y, z, 0.5, 0.25, 0.36, 0.5, -1, 0.4, 0.14, 0.07)
  d = join(d, lock + (1 - look.lock) * 0.16, 0.04)
  if (look.long < 0.02) return d
  const long = rod(a, y, z * 0.8, 0.6, 0, 0.02, 0.66, -1.5, 0.16, 0.17, 0.2)
  return join(d, long + (1 - look.long) * 0.24, 0.08)
}

const SCARS: Line[] = [
  [-0.34, 0.36, -0.2, 0.0],
  [-0.27, 0.34, -0.14, 0.04],
]
/** Tufts at the edge of its fur. */
const shaggy = (y: number, z: number) =>
  0.03 * Math.sin(y * 31 + z * 7) + 0.018 * Math.sin(y * 53 - z * 11)

const wolf: Head = {
  yaw: 0.5,
  pitch: 0.06,
  distance(x, y, z, pose) {
    const a = abs(x)
    const drop = pose.open * 0.4
    let d = egg(x, y - 0.14, z + 0.12, 0.54, 0.46, 0.54)
    // The fur at its cheeks, and its brow.
    const fur = shaggy(y + a, z)
    d = join(d, rod(a, y, z, 0.3, 0, -0.1, 0.6, -0.46, -0.22, 0.26, 0.07) + fur, 0.14)
    d = join(d, rod(a, y, z, 0.1, 0.24, 0.34, 0.34, 0.26, 0.22, 0.1, 0.07), 0.1)
    d = join(d, rod(x, y, z, 0, 0.02, 0.3, 0, -0.14, 0.86, 0.24, 0.13), 0.12)
    d = join(d, rod(a, y, z, 0.1, -0.12, 0.45, 0.06, -0.2, 0.84, 0.13, 0.09), 0.05)
    d = join(d, rod(x, y, z, 0, -0.28, 0.2, 0, -0.33 - drop, 0.74 - drop * 0.25, 0.16, 0.085), 0.03)
    d = join(d, egg(x, y + 0.08, z - 0.98, 0.1, 0.075, 0.07), 0.02)
    // Flat ears, hollow in front.
    const ear = rod(a, y, z * 1.7, 0.33, 0.42, -0.12, 0.5, 1.02, -0.2, 0.21, 0.015)
    const hollow = rod(a, y, z * 1.7, 0.34, 0.5, 0.1, 0.48, 0.92, -0.08, 0.13, 0.01)
    d = join(d, carve(ear * 0.7, hollow * 0.7, 0.03), 0.07)
    return join(d, rod(x, y, z, 0, -0.3, -0.35, 0, -1.5, -0.45, 0.42, 0.64) + fur, 0.16)
  },
  paint(x, y, z, pose) {
    const a = abs(x)
    if (z > 0.88 && y > -0.17 && a < 0.12) return y > -0.05 ? Part.skin : Part.dark
    if (z > 0.1 && y > 0) {
      // Almonds, with the outer corner higher.
      const [ex, ey] = [a - 0.25, y - 0.13]
      const eye = oval(
        ex * 0.94 + ey * 0.34,
        ey * 0.94 - ex * 0.34,
        0.115,
        0.01 + 0.062 * pose.eyes,
      )
      if (eye < 1) return pose.eyes < 0.3 ? Part.dark : Part.eye
      if (eye < 1.5) return Part.dark
    }
    if (z > 0.2 && pose.open + pose.teeth > 0.06) {
      const gap = pose.open * 0.4 * clamp((z - 0.2) / 0.6)
      const from = -0.27 - 0.06 * clamp((z - 0.3) / 0.5)
      if (y < from && y > from - gap - 0.015) {
        // Fangs, near the end of its muzzle.
        const low = y < from - gap + 0.05 && pose.open > 0.4
        const fang = z > 0.45 && a > 0.05 && (low || y > from - 0.07)
        return fang || (pose.teeth > 0.3 && y > from - 0.05) ? Part.teeth : Part.dark
      }
    }
    if (z > 0.5 && y < -0.24 && y > -0.28) return Part.edge
    // An old scar, across one brow.
    if (z > 0.1 && off(x, y, SCARS) < 0.014) return Part.dark
    if (z > 0.55) return y > -0.02 && a < 0.05 ? Part.fur : Part.skin
    // Fur, which lies away from its nose, in locks of different lengths.
    const out = Math.atan2(y + 0.2, a + 0.05)
    const far = hypot(a, y + 0.1)
    const lies =
      Math.sin(out * 21 + Math.sin(far * 9 + z * 4) * 2.4) + 0.7 * Math.sin(far * 34 + out * 9)
    return lies > 0.35 ? Part.fur : lies < -1.35 ? Part.edge : Part.skin
  },
}

/** Long and flat, with a crest of spines, and a neck as thick as its head that rises out of the sea. */
const serpent: Head = {
  yaw: 0.56,
  pitch: 0.02,
  distance(x, y, z, pose) {
    const a = abs(x)
    const drop = pose.open * 0.42
    let d = egg(x, y - 0.2, z + 0.1, 0.5, 0.36, 0.58)
    // Heavy jaws, and a ridge over each eye.
    d = join(d, egg(a - 0.3, y + 0.02, z + 0.06, 0.26, 0.27, 0.4), 0.14)
    d = join(d, rod(a, y, z, 0.14, 0.36, 0.5, 0.44, 0.44, -0.1, 0.07, 0.1), 0.09)
    d = join(d, rod(x, y, z, 0, 0.12, 0.35, 0, -0.01, 0.98, 0.29, 0.17), 0.14)
    d = join(d, rod(a, y, z, 0.17, 0.06, 0.4, 0.1, -0.03, 0.98, 0.14, 0.1), 0.06)
    const jaw = rod(x, y, z, 0, -0.2, 0.05, 0, -0.22 - drop, 0.9 - drop * 0.3, 0.24, 0.12)
    d = join(d, jaw, 0.03)
    // Horns swept back, and smaller spines under them.
    d = join(d, rod(a, y, z, 0.34, 0.42, -0.1, 0.68, 0.98, -0.5, 0.1, 0.012), 0.05)
    d = join(d, rod(a, y, z, 0.48, 0.16, -0.1, 0.86, 0.38, -0.4, 0.08, 0.01), 0.05)
    d = join(d, rod(a, y, z, 0.48, -0.08, -0.1, 0.8, -0.14, -0.34, 0.07, 0.01), 0.05)
    d = join(d, rod(x, y, z, 0, 0.5, 0.15, 0, 0.86, -0.25, 0.07, 0.012), 0.06)
    return join(d, rod(x, y, z, 0, 0, -0.35, 0.05, -1.5, -0.3, 0.42, 0.56), 0.16)
  },
  paint(x, y, z, pose) {
    const a = abs(x)
    if (z > 0.1 && y > 0.08) {
      const [ex, ey] = [a - 0.29, y - 0.24]
      const eye = oval(ex * 0.9 + ey * 0.43, ey * 0.9 - ex * 0.43, 0.14, 0.01 + 0.085 * pose.eyes)
      // A slit, which is wider when it's listening to what's said than when it speaks.
      if (eye < 1 && pose.eyes > 0.3)
        return abs(ex - pose.lookX * 0.03) < 0.016 && eye < 0.9 ? Part.dark : Part.eye
      if (eye < 1.45) return Part.dark
    }
    if (z > 0.88 && hypot(a - 0.075, y - 0.05) < 0.032) return Part.dark
    if (z > 0.05) {
      const gap = pose.open * 0.42 * clamp((z - 0.05) / 0.8)
      const from = -0.13 - 0.03 * clamp(z)
      if (y < from && y > from - gap - 0.02) {
        if (pose.open + pose.teeth < 0.06) return Part.dark
        // Two long fangs, a row of small teeth, and its tongue.
        if (z > 0.6 && a > 0.06 && a < 0.14 && y > from - 0.16) return Part.teeth
        if (y > from - 0.04 && Math.sin(z * 60) > 0.1) return Part.teeth
        if (a < 0.05 && y < from - gap * 0.45) return Part.mark
        return Part.dark
      }
    }
    // Plates across its throat, and scales everywhere else, smaller towards its nose.
    if (y < -0.45 && a < 0.27 && z > -0.1)
      return y * 13 - floor(y * 13) < 0.25 ? Part.dark : Part.skin
    const close = 20 + 9 * clamp(z)
    const [u, v] = [
      (Math.atan2(x, z + 0.6) * 0.75 + y * 0.5) * close,
      (y * 0.9 - a * 0.25 + z * 0.35) * close,
    ]
    const scale = abs(Math.sin(u + v * 0.5)) * abs(Math.sin(u - v * 0.5))
    return scale < 0.13 ? Part.edge : scale < 0.42 ? Part.fur : Part.skin
  },
}

const BARS = 7
const RIVETS = [
  [0.52, 0.64],
  [0.52, 0.0],
  [0.52, -0.3],
  [0.27, 0.64],
  [0.38, -0.44],
] as const
const PLATES: Line[] = [
  [0, 0.5, 0.45, 0.5],
  [0, 0.5, 0, 0.72],
  [0, -0.02, 0, -0.36],
  [0.42, 0.0, 0.3, -0.2],
  [0.3, -0.2, 0.3, -0.36],
  [0.07, -0.13, 0.2, -0.13],
  [0.07, -0.19, 0.2, -0.19],
  [0.07, -0.25, 0.2, -0.25],
]
const robot: Head = {
  yaw: -0.3,
  pitch: 0.04,
  distance(x, y, z, pose) {
    const a = abs(x)
    let d = box(x, y - 0.16, z, 0.6, 0.56, 0.52, 0.14)
    d = max(d, -box(x, y - 0.24, z - 0.56, 0.49, 0.17, 0.14, 0.05))
    d = min(d, box(x, y + 0.6 + pose.open * 0.09, z - 0.03, 0.44, 0.2, 0.46, 0.07))
    // The neck, and what's at its ears.
    d = min(d, max(hypot(x, z + 0.05) - 0.24 + 0.02 * Math.sin(y * 45), abs(y + 1.1) - 0.45))
    d = min(d, max(hypot(y - 0.2, z) - 0.19, abs(a - 0.66) - 0.07))
    d = min(d, rod(a, y, z, 0.7, 0.2, 0, 0.74, 0.92, -0.05, 0.022, 0.016))
    return min(d, ball(a - 0.74, y - 0.95, z + 0.05, 0.05))
  },
  paint(x, y, z, pose) {
    const a = abs(x)
    if (y > 0.88 && a > 0.66) return Part.eye
    if (z > 0.36 && a < 0.47 && abs(y - 0.24) < 0.155) {
      const tall = 0.012 + 0.085 * pose.eyes
      const eye = max(
        abs(x - (x < 0 ? -0.23 : 0.23) - pose.lookX * 0.06) / 0.12,
        abs(y - 0.24 - pose.lookY * 0.04) / tall,
      )
      return eye < 1 ? Part.eye : Part.dark
    }
    const middle = -0.57 - pose.open * 0.09
    if (z > 0.4 && a < 0.36 && abs(y - middle) < 0.14) {
      // A row of lights: tall in the middle when the mouth is round, and even when it's spread.
      const at = ((x + 0.36) / 0.72) * BARS
      const side = abs(Math.floor(at) - (BARS - 1) / 2) / (BARS / 2)
      const fall = clamp(1 - side * (0.75 - pose.wide * 0.7))
      const tall = 0.012 + 0.13 * max(pose.open * 1.1, pose.teeth * 0.4) * fall
      return at % 1 < 0.62 && abs(y - middle) < tall ? Part.eye : Part.dark
    }
    if (z > 0.3) {
      // Rivets, plates, a grille at each side of its jaw, and a dent.
      for (const [px, py] of RIVETS) if (hypot(a - px, y - py) < 0.024) return Part.mark
      if (off(a, y, PLATES) < 0.011) return Part.dark
      if (hypot((x + 0.33) * 0.8 - (y - 0.55) * 0.5, y - 0.55) < 0.07) return Part.edge
      if (a > 0.38 && y < -0.48 && y > -0.68)
        return y * 24 - floor(y * 24) < 0.5 ? Part.dark : Part.edge
    } else {
      // Fins, and the coil of its neck.
      if (y > -0.3 && y < 0.6 && z < 0.1 && z > -0.35 && abs(y - 0.2) > 0.2)
        return z * 15 - floor(z * 15) < 0.4 ? Part.dark : Part.skin
      if (y < -0.72) return Math.sin(y * 45) > 0 ? Part.edge : Part.skin
    }
    return Part.skin
  },
}

export const heads: Record<Kind, Head> = { angel, human, wolf, serpent, robot }

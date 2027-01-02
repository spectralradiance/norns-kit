// The heads, as solid shapes: how far any point is from the surface, and what is painted there.
// x is to the right, y up and z towards whoever is looking, with a head about 2 tall around 0.

import { type Look, looks } from './looks.ts'
import type { Mouth } from './mouth.ts'

export const HEADS = ['angel', 'human', 'wolf', 'robot'] as const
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
  /** For the angel, which has more than one. */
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
} as const

export interface Head {
  /** How it holds itself: turned a little to one side. */
  yaw: number
  pitch: number
  /** How many lines of characters it needs, if that isn't 46. */
  lines?: number
  /** Made of light: it's seen through, brightest at its edges, in colours of its own. */
  glows?: boolean
  distance(x: number, y: number, z: number, pose: Pose): number
  paint(x: number, y: number, z: number, pose: Pose): number
}

const { abs, max, min, sqrt } = Math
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
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  ra: number,
  rb: number,
) {
  // Worked out tens of thousands of times for each picture, so without making arrays.
  const bx = b[0] - a[0]
  const by = b[1] - a[1]
  const bz = b[2] - a[2]
  const px = x - a[0]
  const py = y - a[1]
  const pz = z - a[2]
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
    d = join(d, rod(a, y, z, [0.08, 0.2, 0.56], [0.38, 0.22, 0.42], 0.06, 0.05), 0.08)
    d = carve(d, ball(a - 0.23, y - 0.06, z - 0.66, 0.13), 0.12)
    d = join(d, ball(a - 0.23, y - 0.06, z - 0.42, 0.125), 0.02)
    d = join(d, rod(x, y, z, [0, 0.14, 0.55], [0, -0.14, 0.74], 0.045, 0.07), 0.07)
    d = join(d, ball(a - 0.075, y + 0.17, z - 0.64, 0.05), 0.05)
    d = join(d, egg(x, y + 0.42, z - 0.5, 0.2, 0.13 + pose.open * 0.05, 0.12), 0.08)
    d = join(d, egg(a - 0.63, y - 0.02, z + 0.1, 0.07, 0.18, 0.12), 0.03)
    return join(d, rod(x, y, z, [0, -0.6, -0.2], [0, -1.5, -0.35], 0.3, 0.34), 0.12)
  },
  paint(x, y, z, pose) {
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
      return iris < 0.066 ? Part.eye : Part.teeth
    }
    if (eye < 1.35 && y > 0.06) return Part.dark
    const wide = 0.17 + pose.wide * (pose.wide > 0 ? 0.05 : 0.09)
    const tall = 0.012 + pose.open * 0.15 + pose.teeth * 0.03
    const mouthY = y + 0.42 + pose.open * 0.05
    const mouth = oval(x, mouthY, wide, tall)
    if (mouth < 1) {
      const shows = pose.teeth > 0.25 || (pose.open > 0.25 && mouthY > tall * 0.35)
      return shows ? Part.teeth : Part.dark
    }
    return oval(x, mouthY, wide + 0.05, tall + 0.055) < 1 ? Part.edge : Part.skin
  },
}

/** Neither man nor woman: wide cheekbones, large eyes, a small chin, and hair cut level with it. */
const angel: Head = {
  yaw: -0.26,
  pitch: 0.04,
  glows: true,
  lines: 58,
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
        [0.44, -0.28, 0.08],
        [0.13 - look.chin * 0.1, -0.68 - look.chin * 0.04, 0.4],
        0.08,
        0.08,
      ),
      0.14,
    )
    d = join(d, rod(a, y, z, [0.31, -0.09, 0.41], [0.48, 0.02, 0.18], 0.09, 0.07), 0.08)
    d = carve(d, ball(a - 0.225, y - 0.05, z - 0.64, 0.125), 0.1)
    if (look.dead > 0.02 && x > -0.1) {
      // Hollow where its cheek and its eye were.
      const gone = (1 - look.dead) * 0.3
      d = carve(d, ball(x - 0.35, y + 0.3, z - 0.5, 0.19) + gone, 0.07)
      d = carve(d, ball(x - 0.23, y - 0.05, z - 0.62, 0.2) + gone, 0.05)
    }
    d = join(d, ball(a - 0.23, y - 0.05, z - 0.4, 0.13), 0.02)
    d = join(d, rod(x, y, z, [0, 0.15, 0.53], [0, -0.17, 0.7], 0.035, 0.045), 0.05)
    d = join(d, ball(a - 0.05, y + 0.19, z - 0.61, 0.035), 0.04)
    d = join(d, egg(x, y + 0.43, z - 0.48, 0.15, 0.1 + pose.open * 0.05, 0.1), 0.07)
    d = join(d, rod(x, y, z, [0, -0.55, -0.2], [0, -1.5, -0.3], 0.21, 0.25), 0.1)
    d = min(d, hair)
    return look.dead > 0.02 ? min(d, crownOf(x, y, z) + (1 - look.dead) * 0.3) : d
  },
  paint(x, y, z, pose) {
    const look = pose.look ?? looks.code
    if (look.dead > 0.5 && crownOf(x, y, z) < 0.016) return Part.bone
    if (hairOf(x, y, z, look) < 0.016) {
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
      return iris < 0.07 * look.eyes ? Part.eye : Part.teeth
    }
    if (eye < 1.25 && ey > 0) return Part.dark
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
  const middle = rod(a, y, z, [0, 0.6, 0.6], [0, 1.03, 0.52], 0.042, 0.008)
  const next = rod(a, y, z, [0.3, 0.6, 0.53], [0.35, 0.95, 0.47], 0.036, 0.008)
  const last = rod(a, y, z, [0.55, 0.6, 0.33], [0.65, 0.88, 0.29], 0.032, 0.008)
  return min(band, middle, next, last)
}

/** Full on top, and down past its cheeks to its chin, where it turns in. */
function hairOf(x: number, y: number, z: number, look: Look) {
  const a = abs(x)
  // Cut in points, lower down.
  const cut = look.points * 0.1 * Math.sin(x * 21 + z * 11)
  const s = y + clamp(0.1 - y) * (cut + look.length)
  let d = egg(x, y - 0.3, z + 0.12, 0.73, 0.7, 0.72)
  d = join(d, rod(a, s, z * 0.8, [0.6, 0.2, 0], [0.63, -0.42, 0.06], 0.16, 0.13), 0.12)
  d = join(d, rod(a, s, z * 0.8, [0.63, -0.42, 0.06], [0.5, -0.62, 0.14], 0.13, 0.04), 0.06)
  // Not over its face. Its fringe is longer on one side.
  const fringe = look.fringe - x * look.slant + cut * 0.8
  const face = egg(x + 0.03, y + 0.24, z - 0.66, 0.52, max(0.5, fringe), 0.72)
  d = carve(d, face, 0.03)
  // It grows from nothing, so that it can come and go.
  const lock = rod(x, y, z, [0.5, 0.25, 0.36], [0.5, -1, 0.4], 0.14, 0.07)
  d = join(d, lock + (1 - look.lock) * 0.16, 0.04)
  if (look.long < 0.02) return d
  const long = rod(a, y, z * 0.8, [0.6, 0, 0.02], [0.66, -1.5, 0.16], 0.17, 0.2)
  return join(d, long + (1 - look.long) * 0.24, 0.08)
}

const wolf: Head = {
  yaw: 0.5,
  pitch: 0.06,
  distance(x, y, z, pose) {
    const a = abs(x)
    const drop = pose.open * 0.4
    let d = egg(x, y - 0.14, z + 0.12, 0.54, 0.46, 0.54)
    // The fur at its cheeks, and its brow.
    d = join(d, rod(a, y, z, [0.3, 0, -0.1], [0.56, -0.42, -0.22], 0.26, 0.06), 0.14)
    d = join(d, rod(a, y, z, [0.1, 0.24, 0.34], [0.34, 0.26, 0.22], 0.1, 0.07), 0.1)
    d = join(d, rod(x, y, z, [0, 0.02, 0.3], [0, -0.14, 0.86], 0.24, 0.13), 0.12)
    d = join(d, rod(a, y, z, [0.1, -0.12, 0.45], [0.06, -0.2, 0.84], 0.13, 0.09), 0.05)
    d = join(
      d,
      rod(x, y, z, [0, -0.28, 0.2], [0, -0.33 - drop, 0.74 - drop * 0.25], 0.16, 0.085),
      0.03,
    )
    d = join(d, egg(x, y + 0.08, z - 0.98, 0.1, 0.075, 0.07), 0.02)
    // Flat ears, hollow in front.
    const ear = rod(a, y, z * 1.7, [0.33, 0.42, -0.12], [0.5, 1.02, -0.2], 0.21, 0.015)
    const hollow = rod(a, y, z * 1.7, [0.34, 0.5, 0.1], [0.48, 0.92, -0.08], 0.13, 0.01)
    d = join(d, carve(ear * 0.7, hollow * 0.7, 0.03), 0.07)
    return join(d, rod(x, y, z, [0, -0.3, -0.35], [0, -1.5, -0.45], 0.42, 0.62), 0.16)
  },
  paint(x, y, z, pose) {
    const a = abs(x)
    if (z > 0.9 && y > -0.17) return y > -0.1 ? Part.skin : Part.dark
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
    return z > 0.5 && y < -0.24 && y > -0.28 ? Part.edge : Part.skin
  },
}

const BARS = 7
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
    d = min(d, rod(a, y, z, [0.7, 0.2, 0], [0.74, 0.92, -0.05], 0.022, 0.016))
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
    return Part.skin
  },
}

export const heads: Record<Kind, Head> = { angel, human, wolf, robot }

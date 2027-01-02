// Hair, lock by lock. Each grows from the head, falls, and goes round whatever is in its way.
import { Vector3 } from 'three'
import type { Solid } from './clay.ts'
import type { Person } from './people.ts'

interface Cut {
  /** How many locks, how wide each is, and how long, which not all of them are. */
  many: number
  wide: number
  long: number
  uneven: number
  /** Where it's parted, from the middle. */
  parting: number
  /** How much it keeps the way it grows, from 0 to 1, and how far it stands off. */
  stiff: number
  off: number
  /** How wide its waves are, and how many. */
  wave: number
  waves: number
  /** How far down it falls over the brow, for those that do. */
  fringe?: number
  /** It turns in at its ends. */
  inward?: number
  /** Combed up and back. */
  back?: number
  /** One that's much longer, at one side. */
  lock?: boolean
}

const CUTS: Record<Person, Cut> = {
  // To the waist, smooth, from a parting in the middle.
  angel: {
    many: 260,
    wide: 0.13,
    long: 2.3,
    uneven: 0.15,
    parting: 0,
    stiff: 0.62,
    off: 0.08,
    wave: 0.02,
    waves: 2,
  },
  // Thin, in strings of all lengths.
  hel: {
    many: 130,
    wide: 0.06,
    long: 2.3,
    uneven: 0.6,
    parting: 0.06,
    stiff: 0.55,
    off: 0.03,
    wave: 0.035,
    waves: 4,
  },
  // Cut level with the chin, where it turns in, and straight over the brow.
  code: {
    many: 300,
    wide: 0.15,
    long: 1.22,
    uneven: 0.04,
    parting: 0,
    stiff: 0.6,
    off: 0.11,
    wave: 0,
    waves: 1,
    fringe: 0.33,
    inward: 0.5,
  },
  // Short, and cut in points.
  shell: {
    many: 190,
    wide: 0.15,
    long: 0.98,
    uneven: 0.45,
    parting: -0.16,
    stiff: 0.72,
    off: 0.14,
    wave: 0.02,
    waves: 1,
    fringe: 0.2,
  },
  // Curls, and one long lock.
  signal: {
    many: 300,
    wide: 0.085,
    long: 0.85,
    uneven: 0.3,
    parting: 0.1,
    stiff: 0.9,
    off: 0.16,
    wave: 0.07,
    waves: 4.5,
    lock: true,
  },
  // Short and ruffled.
  human: {
    many: 320,
    wide: 0.08,
    long: 0.42,
    uneven: 0.5,
    parting: -0.22,
    stiff: 0.86,
    off: 0.08,
    wave: 0.015,
    waves: 2,
    back: 0.7,
  },
}

const MIDDLE = new Vector3(0, 0.26, -0.1)
const SIZE = new Vector3(0.625, 0.7, 0.79)
const chance = (i: number, what: number) => {
  const n = Math.sin(i * 127.1 + what * 311.7) * 43758.5453
  return n - Math.floor(n)
}
/** How low hair grows, by how far round it is from the front. */
function line(round: number) {
  const at = [
    [0, 0.6],
    [0.5, 0.56],
    [0.95, 0.38],
    [1.35, 0.0],
    [1.75, -0.02],
    [2.2, -0.45],
    [3.15, -0.55],
  ]
  const i = at.findIndex(([a]) => a > round)
  if (i < 1) return at[i ? at.length - 1 : 0][1]
  const [[a, low], [b, high]] = [at[i - 1], at[i]]
  return low + ((high - low) * (round - a)) / (b - a)
}

/** Flat locks along these lines, which end in a point. */
export function ribbons(
  lines: { path: Vector3[]; wide: number; out: (p: Vector3) => Vector3 }[],
  part: number,
): Solid {
  const position: number[] = []
  const root: number[] = []
  const along: number[] = []
  const corners: number[] = []
  for (const { path, wide, out } of lines) {
    const first = position.length / 3
    path.forEach((p, n) => {
      const t = n / (path.length - 1)
      const way = path[Math.min(n + 1, path.length - 1)]
        .clone()
        .sub(path[Math.max(n - 1, 0)])
        .normalize()
      const away = out(p).addScaledVector(way, -out(p).dot(way)).normalize()
      const side = way.clone().cross(away).normalize()
      const w =
        (wide / 2) * (0.55 + 0.45 * Math.sin(Math.min(1, t * 2.5) * 1.57)) * (1 - t ** 3) + 0.002
      for (const [a, b] of [
        [1, 0],
        [0.45, 0.42],
        [-0.45, 0.42],
        [-1, 0],
        [0, -0.25],
      ]) {
        const q = p
          .clone()
          .addScaledVector(side, a * w)
          .addScaledVector(away, b * w)
        position.push(q.x, q.y, q.z)
        root.push(path[0].x, path[0].y, path[0].z)
        along.push(t)
      }
      if (!n) return
      for (let k = 0; k < 5; k++) {
        const [a, b] = [first + n * 5 + k, first + n * 5 + ((k + 1) % 5)]
        corners.push(a - 5, b - 5, a, b - 5, b, a)
      }
    })
  }
  return {
    position: Float32Array.from(position),
    part: new Float32Array(along.length).fill(part),
    corners,
    root: Float32Array.from(root),
    along: Float32Array.from(along),
    moves: {},
  }
}

export function hairOf(who: Person, part: number): Solid {
  const cut = CUTS[who]
  const out = (p: Vector3) =>
    new Vector3(
      (p.x - MIDDLE.x) / SIZE.x ** 2,
      p.y > MIDDLE.y ? (p.y - MIDDLE.y) / SIZE.y ** 2 : 0,
      (p.z - MIDDLE.z) / SIZE.z ** 2,
    ).normalize()
  const lines: Parameters<typeof ribbons>[0] = []
  for (let i = 0, tried = 0; i < cut.many && tried < cut.many * 4; tried++) {
    // Evenly over a ball, of which only some is scalp.
    const y = 1 - (2 * (tried + 0.5)) / (cut.many * 1.55)
    if (y < -0.6) break
    const turn = tried * 2.39996
    const flat = Math.sqrt(Math.max(0, 1 - y * y))
    const d = new Vector3(Math.sin(turn) * flat, y, Math.cos(turn) * flat)
    const round = Math.atan2(Math.abs(d.x), d.z)
    if (y < line(round)) continue
    i++
    const layer = chance(i, 1)
    const p = d.clone().multiply(SIZE).multiplyScalar(1.01).add(MIDDLE)
    const side = p.x < cut.parting ? -1 : 1
    const fringe = cut.fringe !== undefined && d.z > 0.35 && Math.abs(p.x) < 0.42
    const length = cut.long * (1 - cut.uneven * chance(i, 2)) * (fringe ? 0.9 : 1)
    const way = fringe
      ? new Vector3(d.x * 0.3 + 0.12 * side, 0, 1)
      : cut.back
        ? new Vector3(
            side * 0.5 + (chance(i, 3) - 0.5),
            0.5,
            -cut.back + (chance(i, 4) - 0.5) * 0.7,
          )
        : new Vector3(side * 1.1, 0, d.z * (d.z > 0 ? 0.25 : 1.2))
    way.addScaledVector(out(p), -way.dot(out(p)) + cut.off * 3).normalize()
    const path = [p.clone()]
    const steps = Math.max(5, Math.min(18, Math.round(length * 9) + (cut.waves > 4 ? 8 : 0)))
    const step = length / steps
    const at = p.clone()
    for (let n = 1; n <= steps; n++) {
      const t = n / steps
      way
        .multiplyScalar(cut.stiff)
        .add(new Vector3(0, -(1 - cut.stiff), 0))
        .normalize()
      if (cut.inward && t > 0.72)
        way.addScaledVector(out(at), -cut.inward * (t - 0.72) * 2.5).normalize()
      at.addScaledVector(way, step)
      if (fringe && at.y < cut.fringe! + 0.12 * cut.uneven * chance(i, 5)) break
      // Not through the head.
      const off = at.clone().sub(MIDDLE).divide(SIZE)
      const least = 1.02 + cut.off * (0.3 + layer) * Math.min(1, t * 4)
      if (at.y > MIDDLE.y) {
        if (off.length() < least) at.copy(off.setLength(least).multiply(SIZE).add(MIDDLE))
      } else {
        // Below its widest, it hangs straight down, in towards the neck for the long.
        const flatly = Math.hypot(off.x, off.z)
        const narrow =
          least * (1 - 0.1 * Math.min(1, (MIDDLE.y - at.y) * 0.8) * (cut.inward ? 0.5 : 1))
        if (flatly < narrow) {
          at.x = MIDDLE.x + (off.x / flatly) * narrow * SIZE.x
          at.z = MIDDLE.z + (off.z / flatly) * narrow * SIZE.z
        }
      }
      // Nor over the face, unless it's meant to be.
      if (!fringe && at.y < 0.72 && at.z > 0) {
        const open = Math.min(0.53, (0.9 - at.y) * 1.1)
        if (Math.abs(at.x) < open) at.x = side * open
      }
      const shake = cut.wave * Math.min(1, t * 2)
      const turns = (t * length * cut.waves + chance(i, 6)) * Math.PI * 2
      path.push(
        at
          .clone()
          .addScaledVector(out(at), Math.cos(turns) * shake + shake)
          .add(new Vector3(Math.sin(turns) * shake * 0.8, 0, -Math.sin(turns) * shake * 0.5)),
      )
    }
    if (path.length > 2) lines.push({ path, wide: cut.wide * (0.75 + 0.5 * chance(i, 7)), out })
  }
  if (cut.lock) {
    // Three strands, plaited, over one shoulder.
    for (let k = 0; k < 3; k++) {
      const path = Array.from({ length: 26 }, (_, n) => {
        const t = n / 25
        const a = t * 22 + (k * Math.PI * 2) / 3
        return new Vector3(
          0.66 + 0.05 * Math.sin(a) + 0.04 * t,
          0.25 - t * 1.7,
          0.16 + t * 0.3 + 0.04 * Math.sin(a * 2),
        )
      })
      lines.push({ path, wide: 0.13, out: () => new Vector3(0.5, 0, 1).normalize() })
    }
  }
  return ribbons(lines, part)
}

// Those who aren't people: Fenrir, Jörmungandr and the robot.
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Matrix4,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { Part } from '../heads.ts'
import { Clay, over, type Point, type Ring, type Solid } from './clay.ts'
import { bytes, numbers } from './unpack.ts'
import { wolf } from './wolf.data.ts'

const UP = new Vector3(0, 1, 0)
const at = (x: number, y: number, z: number, turn: Point = [0, 0, 0], size: Point = [1, 1, 1]) =>
  new Matrix4().compose(
    new Vector3(x, y, z),
    new Quaternion().setFromEuler(new Euler(...turn)),
    new Vector3(...size),
  )
/** A spike from one point to another. */
function spike(from: Point, to: Point, thick: number, sides = 7): [BufferGeometry, Matrix4] {
  const [a, b] = [new Vector3(...from), new Vector3(...to)]
  const way = b.clone().sub(a)
  const turn = new Quaternion().setFromUnitVectors(UP, way.clone().normalize())
  const shape = new ConeGeometry(thick, way.length(), sides, 1)
  return [shape, new Matrix4().compose(a.add(b).multiplyScalar(0.5), turn, new Vector3(1, 1, 1))]
}
function skin(rings: readonly Ring[], sides?: number, square?: number) {
  const { position, corners } = over(rings, sides, square)
  const shape = new BufferGeometry()
  shape.setAttribute('position', new BufferAttribute(position, 3))
  shape.setIndex(corners)
  return shape
}
const chance = (i: number, what: number) => {
  const n = Math.sin(i * 91.7 + what * 47.3) * 24634.63
  return n - Math.floor(n)
}

/** A tame wolf made into Fenrir: a longer muzzle, heavy brows, fangs, and a mane that stands up. */
export function fenrir(): Solid {
  const clay = new Clay()
  const position = numbers(new Int16Array(bytes(wolf.first).buffer), 8192)
  const part = bytes(wolf.parts)
  for (let i = 0; i < position.length; i += 3) {
    let [x, y, z] = [position[i], position[i + 1], position[i + 2]]
    const a = Math.abs(x)
    const made = part[i / 3]
    if (made === Part.skin || made === Part.fur) {
      // Brows that come down and forward over its eyes.
      const brow = Math.max(
        0,
        1 - Math.hypot((a - 0.24) / 0.24, (y - 0.34) / 0.16, (z - 0.35) / 0.3) ** 2,
      )
      z += brow * 0.13
      y -= brow * 0.07 * (1 - a)
      // The corners of its mouth, which were a smile.
      const smile = Math.max(
        0,
        1 - Math.hypot((a - 0.34) / 0.16, (y + 0.24) / 0.14, (z - 0.25) / 0.25) ** 2,
      )
      y -= smile * 0.07
      if (y > 0.6) [x, y] = [x * (1 + (y - 0.6) * 0.35), 0.6 + (y - 0.6) * 1.12]
    }
    if (made === Part.teeth) {
      const fang = a > 0.11 && a < 0.17 && z > 0.72
      const upper = y > -0.42 - (z > 0.75 ? 0.02 : 0)
      const middle = upper ? -0.36 : -0.53
      if (fang) y = middle + (y - middle) * 2.3 - (upper ? 0.05 : -0.05)
      else y = middle + (y - middle) * 1.25
    }
    if (z > 0.36) z = 0.36 + (z - 0.36) * 1.16
    position.set([x, y, z], i)
  }
  clay.points(
    position,
    part,
    new Uint16Array(bytes(wolf.corners).buffer),
    numbers(bytes(wolf.jaw), 255),
  )
  // Its mane: round the face, and down the neck.
  for (let i = 0; i < 190; i++) {
    const row = Math.floor(chance(i, 1) * 4)
    const turn = -2.75 + chance(i, 2) * 5.5
    const [s, c] = [Math.sin(turn), Math.cos(turn)]
    // None between its ears.
    if (c > 0.55 && row < 2) continue
    const wide = 0.5 + row * 0.07
    const from: Point = [s * wide, -0.12 + c * (0.5 + row * 0.1) - row * 0.16, 0.08 - row * 0.24]
    const long = 0.26 + 0.2 * chance(i, 3) + row * 0.05
    const to: Point = [
      from[0] + s * long * 0.62,
      from[1] + c * long * 0.45 - long * 0.5,
      from[2] - long * 0.42,
    ]
    const [shape, where] = spike(from, to, 0.075 + 0.03 * chance(i, 4), 5)
    clay.add(shape, Part.fur, 0, where)
  }
  for (const [x, y, z, long] of [
    [0.34, 0.5, 0.2, 0.2],
    [0.42, 0.3, 0.12, 0.24],
    [0.2, 0.55, 0.22, 0.2],
  ])
    clay.both(
      ...withPart(spike([x, y, z], [x + long * 0.4, y + long * 0.5, z - long], 0.07, 5), Part.fur),
    )
  return { ...clay.done({ hinge: [0, -0.25, 0.01], by: 0.62 }), creased: true }
}
const withPart = (
  [shape, where]: [BufferGeometry, Matrix4],
  part: number,
  jaw = 0,
): [BufferGeometry, number, number, Matrix4] => [shape, part, jaw, where]

/** Horns swept back, fins with skin between their spines, and a neck that rises from the sea. */
export function jormungandr(): Solid {
  const clay = new Clay()
  clay.add(
    skin(
      [
        [[0, 0.05, 1.13], 0.02, 0.02, 0.02],
        [[0, 0.05, 1.11], 0.12, 0.07, 0.07],
        [[0, 0.06, 1.0], 0.19, 0.12, 0.1],
        [[0, 0.07, 0.84], 0.21, 0.12, 0.1],
        [[0, 0.09, 0.62], 0.23, 0.14, 0.11],
        [[0, 0.13, 0.42], 0.31, 0.2, 0.15],
        [[0, 0.17, 0.2], 0.43, 0.27, 0.19],
        [[0, 0.18, -0.03], 0.53, 0.3, 0.26],
        [[0, 0.14, -0.27], 0.52, 0.31, 0.36],
        [[0, 0.02, -0.47], 0.44, 0.34, 0.42],
        [[0, -0.28, -0.6], 0.41, 0.36, 0.4],
        [[0, -0.7, -0.56], 0.45, 0.36, 0.42],
        [[0, -1.15, -0.42], 0.52, 0.38, 0.46],
        [[0, -1.8, -0.3], 0.6, 0.4, 0.5],
      ],
      28,
      0.86,
    ),
    Part.skin,
  )
  clay.add(
    skin(
      [
        [[0, -0.08, 1.06], 0.02, 0.01, 0.02],
        [[0, -0.08, 1.04], 0.11, 0.02, 0.07],
        [[0, -0.08, 0.92], 0.17, 0.025, 0.11],
        [[0, -0.08, 0.6], 0.21, 0.025, 0.13],
        [[0, -0.08, 0.3], 0.34, 0.03, 0.18],
        [[0, -0.1, 0.02], 0.47, 0.05, 0.24],
        [[0, -0.1, -0.2], 0.44, 0.05, 0.2],
      ],
      24,
      0.86,
    ),
    Part.skin,
    1,
  )
  // Ridges over its eyes, and nostrils that stand out.
  clay.both(
    new SphereGeometry(1, 14, 10),
    Part.skin,
    0,
    at(0.33, 0.4, 0.28, [0.28, -0.25, -0.35], [0.13, 0.06, 0.3]),
  )
  clay.both(
    new SphereGeometry(1, 10, 8),
    Part.skin,
    0,
    at(0.1, 0.14, 1.02, [0, 0, 0], [0.065, 0.055, 0.08]),
  )
  clay.both(new SphereGeometry(0.135, 20, 14), Part.eye, 0, at(0.335, 0.27, 0.34))
  const horn = (points: Point[], thick: number) =>
    skin(
      points.map((p, i): Ring => {
        const r = thick * (1 - i / (points.length - 1)) ** 0.8 + 0.004
        return [p, r, r, r]
      }),
      9,
    )
  clay.both(
    horn(
      [
        [0.33, 0.36, -0.1],
        [0.42, 0.58, -0.25],
        [0.56, 0.8, -0.38],
        [0.66, 1.02, -0.42],
        [0.68, 1.16, -0.36],
      ],
      0.11,
    ),
    Part.bone,
  )
  clay.both(
    horn(
      [
        [0.2, 0.42, -0.2],
        [0.24, 0.6, -0.42],
        [0.3, 0.72, -0.64],
      ],
      0.075,
    ),
    Part.bone,
  )
  clay.both(
    horn(
      [
        [0.3, 0.3, 0.34],
        [0.4, 0.46, 0.22],
        [0.5, 0.6, 0.05],
      ],
      0.05,
    ),
    Part.bone,
  )
  // A fin at each side: spines, and skin between them that's cut in between.
  const spines: Point[] = [
    [0.9, 0.56, -0.5],
    [1.02, 0.28, -0.55],
    [1.0, -0.02, -0.55],
    [0.9, -0.3, -0.5],
  ]
  const base: Point[] = spines.map((_, i) => [
    0.46 - Math.abs(i - 1.5) * 0.02,
    0.28 - i * 0.14,
    -0.16,
  ])
  const web: number[] = []
  spines.forEach((tip, i) => {
    clay.both(...withPart(spike(base[i], tip, 0.035, 6), Part.bone))
    const [next, below] = [spines[i + 1], base[i + 1]]
    if (!next) return
    const middle: Point = [0, 1, 2].map(
      (k) => ((tip[k] + next[k]) / 2) * 0.72 + ((base[i][k] + below[k]) / 2) * 0.28,
    ) as unknown as Point
    for (const three of [
      [base[i], tip, middle],
      [base[i], middle, below],
      [below, middle, next],
    ])
      web.push(...three.flat())
  })
  const fin = new BufferGeometry()
  fin.setAttribute('position', new BufferAttribute(Float32Array.from(web), 3))
  clay.both(fin, Part.edge)
  // A crest, from its brow down its neck.
  for (let i = 0; i < 9; i++) {
    const t = i / 8
    const [y, z] = [0.46 - t * t * 1.5, 0.12 - Math.sin(t * 2.2) * 0.95 - t * 0.1]
    const long = 0.2 + 0.2 * Math.sin(t * 3)
    clay.add(
      ...withPart(
        spike([0, y, z], [0, y + long * (1 - t * 0.7), z - long * (0.5 + t * 0.5)], 0.05, 6),
        Part.bone,
      ),
    )
  }
  // Teeth, smaller towards the back, two long fangs, and a tongue in two.
  for (let i = 0; i < 9; i++) {
    const z = 1.02 - i * 0.095
    const wide = 0.12 + Math.min(1, i / 2) * 0.05 + Math.max(0, i - 4) * 0.03
    const long = i === 1 ? 0.25 : 0.085 - i * 0.004
    clay.both(
      ...withPart(
        spike(
          [wide, -0.02, z],
          [wide * 0.96, -0.02 - long, z - long * 0.2],
          i === 1 ? 0.034 : 0.022,
          5,
        ),
        Part.teeth,
      ),
    )
    clay.both(
      ...withPart(
        spike([wide * 0.9, -0.08, z - 0.04], [wide * 0.88, -0.01, z - 0.05], 0.02, 5),
        Part.teeth,
        1,
      ),
    )
  }
  clay.add(
    horn(
      [
        [0, -0.05, 0.3],
        [0, -0.03, 0.7],
        [0, -0.02, 0.95],
      ],
      0.05,
    ),
    Part.mark,
    0.8,
  )
  clay.both(
    horn(
      [
        [0, -0.02, 0.9],
        [0.03, 0, 1.08],
        [0.09, 0.03, 1.22],
      ],
      0.026,
    ),
    Part.mark,
    0.8,
  )
  return clay.done({ hinge: [0, -0.06, -0.12], by: 0.5 })
}

/** Brass plates, rivets, a glass it looks through, and pistons that move its jaw. */
export function automaton(): Solid {
  const clay = new Clay()
  const box = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 3, r)
  clay.add(box(1.2, 1.06, 1.04, 0.16), Part.skin, 0, at(0, 0.19, 0))
  // A brow plate, and a ridge over the top.
  clay.add(box(1.1, 0.2, 0.2, 0.05), Part.skin, 0, at(0, 0.5, 0.48, [-0.18, 0, 0]))
  clay.add(box(0.16, 0.14, 1.06, 0.05), Part.skin, 0, at(0, 0.74, 0.02))
  // What it looks through, in a frame.
  clay.add(new BoxGeometry(0.94, 0.33, 0.06), Part.dark, 0, at(0, 0.24, 0.51))
  clay.add(box(1.06, 0.07, 0.14, 0.03), Part.skin, 0, at(0, 0.05, 0.53))
  clay.both(box(0.07, 0.4, 0.14, 0.03), Part.skin, 0, at(0.5, 0.24, 0.53))
  // Cheek plates, and a nose with vents.
  clay.both(box(0.36, 0.32, 0.12, 0.05), Part.skin, 0, at(0.34, -0.16, 0.5, [0.06, 0.16, 0.05]))
  clay.add(box(0.16, 0.24, 0.14, 0.04), Part.skin, 0, at(0, -0.14, 0.54, [0.14, 0, 0]))
  // Its jaw.
  clay.add(box(0.92, 0.42, 0.9, 0.1), Part.skin, 1, at(0, -0.62, 0.05))
  clay.add(new BoxGeometry(0.72, 0.25, 0.05), Part.dark, 1, at(0, -0.6, 0.5))
  for (const y of [-0.43, -0.76]) clay.add(box(0.8, 0.06, 0.1, 0.02), Part.skin, 1, at(0, y, 0.5))
  clay.add(box(0.8, 0.14, 0.8, 0.02), Part.dark, 0, at(0, -0.38, 0))
  const rod = new CylinderGeometry(0.035, 0.035, 0.5, 10)
  clay.both(rod, Part.bone, 0, at(0.53, -0.42, 0.28))
  clay.both(new CylinderGeometry(0.06, 0.06, 0.22, 12), Part.skin, 1, at(0.53, -0.62, 0.28))
  // Dials at its ears, with what it listens with.
  const round = (r: number, h: number) => new CylinderGeometry(r, r * 1.08, h, 22)
  clay.both(round(0.24, 0.1), Part.skin, 0, at(0.63, 0.2, 0, [0, 0, -Math.PI / 2]))
  clay.both(round(0.16, 0.14), Part.edge, 0, at(0.68, 0.2, 0, [0, 0, -Math.PI / 2]))
  clay.both(
    new TorusGeometry(0.2, 0.025, 8, 24),
    Part.bone,
    0,
    at(0.69, 0.2, 0, [0, Math.PI / 2, 0]),
  )
  clay.both(
    new CylinderGeometry(0.016, 0.026, 0.72, 8),
    Part.bone,
    0,
    at(0.75, 0.56, -0.04, [0, 0, -0.06]),
  )
  clay.both(new SphereGeometry(0.055, 12, 10), Part.eye, 0, at(0.775, 0.94, -0.04))
  // Rivets.
  for (const [x, y, z] of [
    [0.48, 0.52, 0.58],
    [0.3, 0.53, 0.58],
    [0.1, 0.53, 0.58],
    [0.47, -0.05, 0.53],
    [0.47, -0.27, 0.52],
    [0.22, -0.27, 0.56],
    [0.22, -0.05, 0.57],
  ])
    clay.both(new SphereGeometry(0.026, 8, 6), Part.mark, 0, at(x, y, z))
  clay.both(new SphereGeometry(0.026, 8, 6), Part.mark, 1, at(0.42, -0.76, 0.48))
  clay.both(new SphereGeometry(0.026, 8, 6), Part.mark, 1, at(0.42, -0.45, 0.48))
  // Its neck, and the plate it stands on.
  clay.add(new CylinderGeometry(0.2, 0.2, 0.7, 20), Part.edge, 0, at(0, -1.0, -0.05))
  for (let i = 0; i < 5; i++)
    clay.add(
      new TorusGeometry(0.25, 0.045, 8, 26),
      Part.skin,
      0,
      at(0, -0.88 - i * 0.1, -0.05, [Math.PI / 2, 0, 0]),
    )
  clay.both(
    new CylinderGeometry(0.03, 0.03, 0.7, 8),
    Part.bone,
    0,
    at(0.32, -1.05, 0.1, [0, 0, 0.15]),
  )
  clay.add(box(1.5, 0.3, 0.9, 0.12), Part.skin, 0, at(0, -1.45, -0.05))
  return clay.done({ down: 0.15 })
}

/** A band with points that rise from it, of bone. */
export function crown(): Solid {
  const clay = new Clay()
  clay.add(
    new TorusGeometry(0.72, 0.055, 8, 52),
    Part.bone,
    0,
    at(0, 0.56, -0.08, [Math.PI / 2 + 0.1, 0, 0], [1, 1.13, 1]),
  )
  for (let i = -5; i <= 5; i++) {
    const a = i * 0.36
    const long = (i % 2 ? 0.3 : 0.52) * (1 - 0.045 * Math.abs(i))
    const [x, z] = [Math.sin(a) * 0.74, Math.cos(a) * 0.82 - 0.08]
    clay.add(
      ...withPart(
        spike([x, 0.54 - z * 0.08, z], [x * 1.16, 0.6 + long, z * 1.06], 0.085, 6),
        Part.bone,
      ),
    )
  }
  return clay.done({ down: 0 })
}

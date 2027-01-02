import { type BufferGeometry, Matrix4, Vector3 } from 'three'

export type Point = readonly [x: number, y: number, z: number]

/** A solid, as the graphics card wants it: a number or three for each of its points. */
export interface Solid {
  position: Float32Array
  /** What each is made of: see `Part`. */
  part: Float32Array
  corners: number[]
  /** Where each is on the face all human faces come from, so that lips are painted on lips. */
  same?: Float32Array
  /** It has creases, to be shaded as such. */
  creased?: boolean
  /** Where the lock of hair it's in begins, and how far along that it is, from 0 to 1. */
  root?: Float32Array
  along?: Float32Array
  /** How far each goes as it opens its mouth, blinks and so on. */
  moves: Partial<Record<Move, Float32Array>>
}
export type Move = 'open' | 'wide' | 'round' | 'shut' | 'smile' | 'brows'

/** How a jaw goes down: round a hinge, or straight. */
export type Jaw = { hinge: Point; by: number } | { down: number }

/** Shapes put together one by one into a solid. */
export class Clay {
  #position: number[] = []
  #part: number[] = []
  #jaw: number[] = []
  #corners: number[] = []

  /** `jaw` is how far it goes with the jaw, from 0 to 1. */
  add(shape: BufferGeometry, part: number, jaw = 0, at = new Matrix4()) {
    const points = shape.getAttribute('position')
    const first = this.#part.length
    const one = new Vector3()
    for (let i = 0; i < points.count; i++) {
      one.fromBufferAttribute(points, i).applyMatrix4(at)
      this.#position.push(one.x, one.y, one.z)
      this.#part.push(part)
      this.#jaw.push(jaw)
    }
    const index = shape.getIndex()
    const turned = at.determinant() < 0
    for (let i = 0; i < (index?.count ?? points.count); i += 3) {
      const [a, b, c] = [i, i + 1, i + 2].map((k) => first + (index ? index.getX(k) : k))
      this.#corners.push(a, turned ? c : b, turned ? b : c)
    }
  }

  /** The same on both sides. */
  both(shape: BufferGeometry, part: number, jaw = 0, at = new Matrix4()) {
    this.add(shape, part, jaw, at)
    this.add(shape, part, jaw, new Matrix4().makeScale(-1, 1, 1).multiply(at))
  }

  points(
    position: ArrayLike<number>,
    part: ArrayLike<number>,
    corners: ArrayLike<number>,
    jaw: ArrayLike<number>,
  ) {
    const first = this.#part.length
    for (let i = 0; i < part.length; i++) {
      this.#position.push(position[i * 3], position[i * 3 + 1], position[i * 3 + 2])
      this.#part.push(part[i])
      this.#jaw.push(jaw[i])
    }
    for (let i = 0; i < corners.length; i++) this.#corners.push(first + corners[i])
  }

  done(jaw: Jaw): Solid {
    const position = Float32Array.from(this.#position)
    const open = new Float32Array(position.length)
    this.#jaw.forEach((much, i) => {
      if (!much) return
      const [y, z] = [position[i * 3 + 1], position[i * 3 + 2]]
      if ('down' in jaw) {
        open[i * 3 + 1] = -jaw.down * much
        return
      }
      const [py, pz] = [y - jaw.hinge[1], z - jaw.hinge[2]]
      const [c, s] = [Math.cos(jaw.by), Math.sin(jaw.by)]
      open[i * 3 + 1] = (py * c - pz * s - py) * much
      open[i * 3 + 2] = (pz * c + py * s - pz) * much
    })
    return {
      position,
      part: Float32Array.from(this.#part),
      corners: this.#corners,
      moves: { open },
    }
  }
}

/** One of the rings a body is drawn through: where, and how far it goes to its sides, up and down. */
export type Ring = readonly [at: Point, wide: number, up: number, down: number]

/** A skin over rings, one after another. `square` is how flat its sides are. */
export function over(
  rings: readonly Ring[],
  sides = 20,
  square = 1,
): Omit<Solid, 'part' | 'moves'> {
  const position: number[] = []
  const corners: number[] = []
  const at = rings.map(([p]) => new Vector3(...p))
  rings.forEach(([, wide, up, down], i) => {
    const way = at[Math.min(i + 1, at.length - 1)]
      .clone()
      .sub(at[Math.max(i - 1, 0)])
      .normalize()
    const rise = new Vector3(1, 0, 0).cross(way).normalize()
    // Up is up, or back where it goes down.
    if (rise.y - rise.z * 0.4 < 0) rise.negate()
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2
      const [c, s] = [Math.cos(a), Math.sin(a)].map((n) => Math.sign(n) * Math.abs(n) ** square)
      const high = s * (s > 0 ? up : down)
      const p = at[i]
      position.push(p.x + c * wide, p.y + rise.y * high, p.z + rise.z * high)
    }
  })
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < sides; k++) {
      const [a, b] = [i * sides + k, i * sides + ((k + 1) % sides)]
      corners.push(a, b, a + sides, b, b + sides, a + sides)
    }
  return { position: Float32Array.from(position), corners }
}

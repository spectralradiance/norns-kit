// The heads as real solids, drawn by the graphics card at the size of the characters. What comes of
// it is the same as of `look` in `light.ts`: how light each character is, and what part it is.
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  NearestFilter,
  NoBlending,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { Part, type Kind, type Pose } from './heads.ts'
import type { Picture } from './light.ts'
import { looks } from './looks.ts'
import { automaton, crown, fenrir, jormungandr } from './shapes/beasts.ts'
import type { Move, Solid } from './shapes/clay.ts'
import { bustOf, type Drawn, faceOf, hairOf as drawnHairOf, isDrawn, WORN } from './shapes/drawn.ts'
import { hairOf } from './shapes/hair.ts'
import { FRAGMENT, VERTEX } from './shapes/paint.ts'
import { type Folk, folk, PEOPLE, type Person } from './shapes/people.ts'
import { SPAN } from './world.ts'

const AWAY = 5.5
const NEAR = 3
/** How many points across and down each character is made from. */
export const FINE = 3
const LIKE = { wolf: 1, serpent: 2, robot: 3 } as const
/** What each beast's eyes are at, and how large it is, for its ears and horns to fit. */
const BEASTS = {
  wolf: { make: fenrir, eye: new Vector3(0.262, 0.14, 0.4), size: 0.86, down: 0.06 },
  serpent: { make: jormungandr, eye: new Vector3(0.335, 0.27, 0.34), size: 0.92, down: 0 },
  robot: { make: automaton, eye: new Vector3(0.23, 0.24, 0.53), size: 1, down: 0 },
}
/** What's told to the shader with each picture. */
const NUMBERS =
  'kind lips eyes open teeth wide near hard dark star traces seams dead stubble time grown'.split(
    ' ',
  )
/** Seconds for hair to go, and for other hair to come. */
const GROWS = 0.9

/** How far each point lies in a fold, or stands out. */
function folds({ position, part, corners }: Solid, normal: ArrayLike<number>) {
  let round = position
  for (let time = 0; time < 4; time++) {
    const next = new Float32Array(position.length)
    const many = new Float32Array(part.length)
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i]
      for (const b of [
        corners[i - (i % 3) + ((i + 1) % 3)],
        corners[i - (i % 3) + ((i + 2) % 3)],
      ]) {
        many[a]++
        for (let j = 0; j < 3; j++) next[a * 3 + j] += round[b * 3 + j]
      }
    }
    for (let i = 0; i < next.length; i++) {
      const n = many[Math.floor(i / 3)]
      next[i] = n ? next[i] / n : round[i]
    }
    round = next
  }
  return part.map((made, i) => {
    if (made !== Part.skin) return 0
    let sum = 0
    for (let j = 0; j < 3; j++) sum += (round[i * 3 + j] - position[i * 3 + j]) * normal[i * 3 + j]
    return sum
  })
}

function shapeOf(solid: Solid) {
  const shape = new BufferGeometry()
  const { position, part, same, root, along } = solid
  const put = (name: string, of: Float32Array, size: number) =>
    shape.setAttribute(name, new BufferAttribute(of, size))
  put('position', position.slice(), 3)
  put('rest', position.slice(), 3)
  put('same', same ?? position, 3)
  put('part', part, 1)
  put('root', root ?? new Float32Array(position.length), 3)
  put('along', along ?? new Float32Array(part.length), 1)
  shape.setIndex(solid.corners)
  shape.computeVertexNormals()
  put(
    'deep',
    !solid.creased
      ? new Float32Array(part.length)
      : folds(solid, shape.getAttribute('normal').array),
    1,
  )
  return shape
}

/** One renderer for every face on a page, of which a browser allows only some. */
let shared: WebGLRenderer | undefined
let people: Folk | undefined

export interface Solids {
  /** False if it can't be drawn. */
  look(into: Picture, kind: Kind, pose: Pose, tall: number, time: number, name?: string): boolean
  remove(): void
}

/** Throws where there's no graphics card to draw with. */
export function createSolids(): Solids {
  shared ??= new WebGLRenderer({ antialias: false, powerPreference: 'low-power' })
  const gl = shared
  gl.setClearColor(0, 0)
  const paint = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: DoubleSide,
    blending: NoBlending,
    uniforms: {
      gaze: { value: new Vector2() },
      eye: { value: new Vector3() },
      one: { value: new Vector3() },
      away: { value: AWAY },
      sway: { value: 0.03 },
      ...Object.fromEntries(NUMBERS.map((name) => [name, { value: 0 }])),
    },
  })
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  camera.position.z = AWAY
  camera.updateMatrixWorld()
  const all = new Group()
  all.rotation.order = 'ZXY'
  scene.add(all)
  const mesh = (solid: Solid) => {
    const made = new Mesh(shapeOf(solid), paint)
    made.frustumCulled = false
    all.add(made)
    return made
  }
  const bodies = new Map<string, { solid: Solid; mesh: Mesh<BufferGeometry> }>()
  const body = (name: string, make: () => Solid) => {
    let made = bodies.get(name)
    if (!made) {
      const solid = make()
      made = { solid, mesh: mesh(solid) }
      bodies.set(name, made)
    }
    return made
  }
  let target: WebGLRenderTarget | undefined
  let seen = new Uint8Array()
  let worn: Person | Drawn | undefined
  let grown = 1
  let last = 0
  let faceWas = ''

  /** Where its eye is, before it turns. */
  const eye = new Vector3()
  const middles = new Map<Person, Vector3>()
  const middle = (who: Person) => {
    let found = middles.get(who)
    if (!found) {
      const [face, part] = [people!.faces[who], people!.solid.part]
      const low = new Vector3(9, 9, 9)
      const high = low.clone().negate()
      part.forEach((made, i) => {
        if (made !== Part.eye || face[i * 3] < 0) return
        const p = new Vector3().fromArray(face, i * 3)
        low.min(p)
        high.max(p)
      })
      found = low.add(high).multiplyScalar(0.5)
      middles.set(who, found)
    }
    return found
  }

  function drawn(who: Drawn, pose: Pose) {
    const made = body(`drawn-${who}`, () => faceOf(who))
    const { eye: middle, position, part } = made.solid as ReturnType<typeof faceOf>
    move(made, {
      open: Math.min(1, pose.open) * 1.1,
      wide: Math.max(0, pose.wide) * 0.5,
      round: Math.max(0, -pose.wide) * 0.7,
      shut: Math.min(1, Math.max(0, 1 - pose.eyes * (who === 'lain' ? 1.05 : 1))),
      smile: { rei: 0, motoko: 0.25, lain: 0.1 }[who],
      brows: (pose.force ?? 0) * 0.6,
    })
    made.mesh.visible = true
    body(`drawn-hair-${who}`, () => drawnHairOf(who)).mesh.visible = true
    body(`bust-${who}`, () => bustOf(who)).mesh.visible = true
    const on = WORN[who]
    if (on) body(`worn-${who}`, on).mesh.visible = grown > 0.6
    all.scale.setScalar(0.92)
    all.position.y = -0.04
    eye.copy(middle)
    const { uniforms } = paint
    uniforms.kind.value = 4
    // How large her irises are, and where her lips meet and how wide they are.
    const reach = new Vector3(0, 0, { rei: 0.085, motoko: 0.13, lain: 0.08 }[who])
    part.forEach((what, i) => {
      if (what !== Part.eye || position[i * 3] < 0) return
      reach.x = Math.max(reach.x, Math.abs(position[i * 3] - middle.x))
      reach.y = Math.max(reach.y, Math.abs(position[i * 3 + 1] - middle.y))
    })
    uniforms.one.value.copy(reach)
    uniforms.lips.value = { rei: -0.355, motoko: -0.385, lain: -0.32 }[who]
  }

  function person(kind: Kind, pose: Pose, seconds: number, name: string | undefined) {
    const next = isDrawn(name) ? name : undefined
    if (next || isDrawn(worn)) {
      // One goes, hair first, before the other comes.
      worn ??= next
      grown = Math.min(1, Math.max(0, grown + ((worn === next ? 1 : -1) * seconds) / GROWS))
      if (grown === 0) worn = next
      if (isDrawn(worn)) return drawn(worn, pose)
      if (next) grown = Math.max(grown, 0.001)
    }
    people ??= folk()
    const { faces, gone, solid } = people
    const look = pose.look ?? looks.code
    const sum = PEOPLE.reduce((so, one) => so + look.bones[one], 0) || 1
    const who = PEOPLE.toSorted((a, b) => look.bones[b] - look.bones[a])[0]
    const made = body('people', () => solid)
    const shape = made.mesh.geometry
    const rest = shape.getAttribute('rest') as BufferAttribute
    const key =
      PEOPLE.map((one) => (look.bones[one] / sum).toFixed(3)).join() + look.dead.toFixed(2)
    eye.set(0, 0, 0)
    for (const one of PEOPLE) eye.addScaledVector(middle(one), look.bones[one] / sum)
    // Worked out only when it's becoming someone else.
    if (key !== faceWas) {
      faceWas = key
      const to = rest.array as Float32Array
      to.fill(0)
      for (const one of PEOPLE) {
        const by = look.bones[one] / sum
        if (by < 0.0005) continue
        const from = faces[one]
        for (let i = 0; i < to.length; i++) to[i] += from[i] * by
      }
      for (let i = 0; i < to.length; i++) to[i] += gone[i] * look.dead
      rest.needsUpdate = true
    }
    move(made, {
      open: Math.min(1, pose.open) * 1.05,
      wide: Math.max(0, pose.wide),
      round: Math.max(0, -pose.wide),
      // A little more open than they are at rest.
      shut: 1 - pose.eyes * 1.4,
      smile: 0.22 * (1 - look.dead),
      brows: pose.open * 0.25 + (pose.force ?? 0) * 0.5,
    })
    // Hair goes before other hair comes.
    if (!worn || isDrawn(worn)) worn = who
    if (!next) grown = Math.min(1, Math.max(0, grown + ((worn === who ? 1 : -1) * seconds) / GROWS))
    if (grown === 0) worn = who
    const its = worn
    const hair = body(`hair-${its}`, () => hairOf(its, Part.hair))
    hair.mesh.visible = true
    if (look.dead > 0.05) {
      const on = body('crown', crown)
      on.mesh.visible = true
      on.mesh.scale.setScalar(0.5 + 0.5 * Math.min(1, look.dead))
    }
    made.mesh.visible = true
    all.scale.setScalar(1 - 0.12 * Math.min(1, look.dead))
    all.position.y = -0.1 * Math.min(1, look.dead)
    const { uniforms } = paint
    uniforms.kind.value = 0
    uniforms.stubble.value = kind === 'human' ? 1 : 0
    uniforms.one.value.copy(middle('angel'))
  }

  function move(
    { solid, mesh: { geometry } }: { solid: Solid; mesh: Mesh<BufferGeometry> },
    by: Partial<Record<Move, number>>,
  ) {
    const position = geometry.getAttribute('position') as BufferAttribute
    const to = position.array as Float32Array
    to.set(geometry.getAttribute('rest').array)
    for (const name in by) {
      const [much, way] = [by[name as Move]!, solid.moves[name as Move]]
      if (way && Math.abs(much) > 0.001) for (let i = 0; i < to.length; i++) to[i] += way[i] * much
    }
    position.needsUpdate = true
    geometry.computeVertexNormals()
  }

  return {
    look(into, kind, pose, tall, time, name) {
      if (gl.getContext().isContextLost()) return false
      const seconds = Math.min(0.2, Math.max(0, time - last))
      last = time
      for (const { mesh: one } of bodies.values()) one.visible = false
      const look = pose.look ?? looks.code
      const { uniforms } = paint
      if (kind === 'angel' || kind === 'human') person(kind, pose, seconds, name)
      else {
        const its = BEASTS[kind]
        const made = body(kind, its.make)
        made.mesh.visible = true
        move(made, { open: Math.min(1, pose.open) })
        uniforms.kind.value = LIKE[kind]
        eye.copy(its.eye)
        all.scale.setScalar(its.size)
        all.position.y = -its.down
      }
      const near = pose.near ?? 0
      uniforms.gaze.value.set(pose.lookX, pose.lookY)
      uniforms.eye.value.copy(eye)
      uniforms.grown.value = grown * grown * (3 - 2 * grown)
      for (const name of ['eyes', 'open', 'teeth', 'wide'] as const)
        uniforms[name].value = pose[name]
      for (const name of ['hard', 'dark', 'star', 'traces', 'seams', 'dead'] as const)
        uniforms[name].value = look[name]
      uniforms.near.value = near
      uniforms.time.value = time
      all.rotation.set(pose.pitch, pose.yaw, pose.roll)

      // What's looked at: all of it, or nearer by, one eye.
      const { columns, rows } = into
      const size = Math.min(rows * tall, columns) / 2
      const by = (SPAN * NEAR) / AWAY / size
      const close = (1 + 0.14 * (pose.force ?? 0)) * (1 + 2.1 * near)
      all.updateMatrixWorld()
      const side = pose.yaw > 0 ? -1 : 1
      const at = new Vector3(eye.x * side, eye.y, eye.z).applyMatrix4(all.matrixWorld)
      const scaled = (near * NEAR) / (AWAY - at.z)
      const [x, y] = [at.x * scaled, at.y * scaled]
      const [wide, high] = [((columns / 2) * by) / close, ((rows / 2) * tall * by) / close]
      camera.projectionMatrix.makePerspective(
        x - wide,
        x + wide,
        y + high,
        y - high,
        NEAR,
        9,
        camera.coordinateSystem,
      )
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      const [w, h] = [columns * FINE, rows * FINE]
      if (target?.width !== w || target.height !== h) {
        target?.dispose()
        target = new WebGLRenderTarget(w, h, { minFilter: NearestFilter, magFilter: NearestFilter })
        seen = new Uint8Array(w * h * 4)
      }
      gl.setRenderTarget(target)
      gl.clear()
      gl.render(scene, camera)
      gl.readRenderTargetPixels(target, 0, 0, w, h, seen)
      gather(into, seen)
      return true
    },
    remove() {
      for (const { mesh: one } of bodies.values()) one.geometry.dispose()
      paint.dispose()
      target?.dispose()
    },
  }
}

/** Small things that make a face count for more, so that they aren't lost. */
const COUNTS = new Float32Array(16).fill(1)
COUNTS[Part.none] = 0.45
COUNTS[Part.eye] = 2.4
COUNTS[Part.dark] = 1.4
COUNTS[Part.mark] = 2

/** Several points to a character: what most of it is, and how light it is on the whole. */
export function gather(into: Picture, seen: Uint8Array) {
  const { columns, rows, part, light, round, down } = into
  const [w, h] = [columns * FINE, rows * FINE]
  const many = new Float32Array(16)
  for (let row = 0, i = 0; row < rows; row++)
    for (let column = 0; column < columns; column++, i++) {
      many.fill(0)
      let [best, sum, n, at] = [0, 0, 0, 0]
      for (let y = 0; y < FINE; y++)
        for (let x = 0; x < FINE; x++) {
          const k = ((h - 1 - row * FINE - y) * w + column * FINE + x) * 4
          const made = Math.round((seen[k + 1] / 255) * 16)
          many[made] += COUNTS[made]
          if (many[made] > many[best]) best = made
          if (!made) continue
          sum += seen[k]
          n++
          at = k
        }
      part[i] = best
      light[i] = best ? sum / n / 255 : 0
      round[i] = (seen[at + 2] / 255 - 0.5) * 6.2832
      down[i] = (seen[at + 3] / 255 - 0.5) * 4
    }
}

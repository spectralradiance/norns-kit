// Makes `src/shapes/people.data.ts` and `src/shapes/wolf.data.ts`: the heads, each from its own bones.
//
//   node scripts/shapes.mjs <makehuman> <wolf.FBX>
//
// The first is a copy of https://github.com/makehumancommunity/makehuman, whose base mesh and shapes
// are CC0. The second is `dog2.FBX` from https://opengameart.org/content/3d-wolf by NewDLC, also CC0.
import { readFileSync, writeFileSync } from 'node:fs'

const [people, animal] = process.argv.slice(2)
const data = `${people}/makehuman/data/`
const out = new URL('../src/shapes/', import.meta.url)

/** Numbers as bytes, as text. */
const packed = (numbers, Kind, by) =>
  Buffer.from(Kind.from(numbers, (n) => Math.round(n * by)).buffer).toString('base64')
function write(name, what, shape) {
  const lines = Object.entries(shape).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`)
  const text = `// Made by scripts/shapes.mjs, from ${what}. Both are CC0.\n/* oxlint-disable */\n// prettier-ignore\nexport const ${name} = {\n${lines.join('\n')}\n}\n`
  writeFileSync(new URL(`${name}.data.ts`, out), text)
  console.log(name, Math.round(text.length / 1000), 'KB')
}

// People.
const points = []
const sides = []
let group = ''
for (const line of readFileSync(`${data}3dobjs/base.obj`, 'utf8').split('\n')) {
  const [what, ...rest] = line.trim().split(/\s+/)
  if (what === 'v') points.push(rest.slice(0, 3).map(Number))
  else if (what === 'g') group = rest[0]
  else if (what === 'f') sides.push([group, rest.map((x) => parseInt(x) - 1)])
}
const TARGETS = new Map()
function add(to, name, by) {
  if (!TARGETS.has(name))
    TARGETS.set(
      name,
      readFileSync(`${data}targets/${name}.target`, 'utf8')
        .split('\n')
        .filter((line) => line && line[0] !== '#')
        .map((line) => line.trim().split(/\s+/).map(Number)),
    )
  for (const [i, ...by3] of TARGETS.get(name)) by3.forEach((n, j) => (to[i][j] += n * by))
}
const both = (name, by) => ({ [name.replace('*', 'l')]: by, [name.replace('*', 'r')]: by })
const race = (from, sex, age, by = 1) => ({ [`macrodetails/${from}-${sex}-${age}`]: by })

// Each from its own bones: how old, how wide, which nose, which mouth, how its eyes lie.
const WHO = {
  // Neither man nor woman: long, pale and still, heavy-lidded, high cheekbones, a small full mouth.
  angel: {
    ...race('caucasian', 'female', 'young', 0.6),
    ...race('caucasian', 'male', 'young', 0.4),
    'head/head-oval': 0.25,
    ...both('eyes/*-eye-scale-incr', 0.9),
    ...both('eyes/*-eye-trans-out', 0.35),
    ...both('cheek/*-cheek-bones-incr', 0.9),
    ...both('cheek/*-cheek-volume-decr', 0.5),
    'nose/nose-scale-horiz-decr': 0.5,
    'nose/nose-scale-vert-incr': 0.3,
    'mouth/mouth-scale-horiz-decr': 0.3,
    'mouth/mouth-lowerlip-volume-incr': 0.5,
    'mouth/mouth-upperlip-volume-incr': 0.5,
    'chin/chin-width-decr': 0.6,
  },
  // The crone: gaunt, a hooked nose, sunken cheeks, thin lips, a strong chin.
  hel: {
    ...race('caucasian', 'female', 'old'),
    'head/head-age-incr': 0.7,
    'head/head-rectangular': 0.4,
    ...both('cheek/*-cheek-bones-incr', 1),
    ...both('cheek/*-cheek-volume-decr', 1),
    ...both('cheek/*-cheek-inner-decr', 0.6),
    'nose/nose-hump-incr': 0.8,
    'nose/nose-point-down': 0.7,
    'nose/nose-scale-depth-incr': 0.5,
    'mouth/mouth-upperlip-volume-decr': 0.6,
    'mouth/mouth-angles-down': 0.4,
    'chin/chin-prominent-incr': 0.7,
    'chin/chin-width-decr': 0.3,
    ...both('eyes/*-eye-push1-in', 0.5),
  },
  // The maiden of light: round and young, large wide-set eyes, a short upturned nose.
  code: {
    ...race('asian', 'female', 'young', 0.55),
    ...race('caucasian', 'female', 'young', 0.45),
    'head/head-round': 0.7,
    'head/head-age-decr': 0.8,
    ...both('eyes/*-eye-scale-incr', 1),
    ...both('eyes/*-eye-height2-incr', 0.8),
    'nose/nose-scale-vert-decr': 0.6,
    'nose/nose-point-up': 0.6,
    'nose/nose-scale-horiz-decr': 0.3,
    ...both('cheek/*-cheek-volume-incr', 0.6),
    'mouth/mouth-angles-up': 0.5,
    'chin/chin-height-decr': 0.4,
  },
  // The shadow, the mother: square and strong, level eyes, a broad jaw.
  shell: {
    ...race('asian', 'female', 'young', 0.7),
    ...race('asian', 'male', 'young', 0.3),
    'head/head-square': 0.5,
    'chin/chin-width-incr': 0.3,
    ...both('cheek/*-cheek-bones-incr', 0.6),
    ...both('eyes/*-eye-height2-decr', 0.5),
    ...both('eyes/*-eye-corner2-up', 0.7),
    'nose/nose-scale-horiz-decr': 0.3,
    'mouth/mouth-scale-horiz-incr': 0.3,
    'mouth/mouth-lowerlip-volume-incr': 0.4,
  },
  // The voice: broad, calm and warm, a full mouth, a wide nose.
  signal: {
    ...race('african', 'female', 'young', 0.85),
    ...race('african', 'female', 'old', 0.15),
    'head/head-diamond': 0.5,
    ...both('eyes/*-eye-scale-incr', 0.5),
    ...both('eyes/*-eye-corner2-up', 0.4),
    'mouth/mouth-scale-horiz-incr': 0.4,
    'mouth/mouth-upperlip-volume-incr': 0.6,
    'mouth/mouth-lowerlip-volume-incr': 0.6,
  },
  // A person one knows: middle-aged, lined, a crooked smile, large ears.
  human: {
    ...race('caucasian', 'male', 'young', 0.35),
    ...race('caucasian', 'male', 'old', 0.4),
    ...race('asian', 'male', 'young', 0.25),
    'head/head-rectangular': 0.3,
    'nose/nose-scale-horiz-incr': 0.4,
    'nose/nose-volume-incr': 0.4,
    ...both('ears/*-ear-wing-incr', 0.7),
    ...both('ears/*-ear-scale-incr', 0.4),
    'mouth/mouth-laugh-lines-in': 0.8,
    'mouth/mouth-angles-up': 0.4,
    ...both('eyes/*-eye-bag-incr', 0.5),
  },
}

const UNIT = 'expression/units/caucasian/'
/** What a face does, which all of them share. */
const MOVES = {
  open: { [`${UNIT}mouth-open`]: 1 },
  wide: { [`${UNIT}mouth-retraction`]: 0.7, [`${UNIT}mouth-corner-puller`]: 0.5 },
  round: { [`${UNIT}mouth-pursing`]: 0.9 },
  shut: { [`${UNIT}eye-left-closure`]: 1, [`${UNIT}eye-right-closure`]: 1 },
  smile: { [`${UNIT}mouth-corner-puller`]: 0.6 },
  brows: { [`${UNIT}eyebrows-left-inner-up`]: 0.8, [`${UNIT}eyebrows-right-inner-up`]: 0.8 },
}
/** As in `Part`, and the last for its tongue. */
const PARTS = { body: 1, 'helper-tongue': 10 }
for (const side of ['l', 'r']) {
  PARTS[`helper-${side}-eye`] = 2
  PARTS[`helper-${side}-eyelashes-1`] = PARTS[`helper-${side}-eyelashes-2`] = 3
}
PARTS['helper-upper-teeth'] = PARTS['helper-lower-teeth'] = 4
const NECK = 5.1
const used = new Map()
const corners = []
for (const [name, side] of sides) {
  if (!PARTS[name] || (name === 'body' && !side.every((i) => points[i][1] > NECK))) continue
  for (const i of side) if (!used.has(i)) used.set(i, used.size)
  const [a, b, c, d] = side.map((i) => used.get(i))
  corners.push(a, b, c)
  if (d !== undefined) corners.push(a, c, d)
}
const ids = [...used.keys()]
const part = new Map()
for (const [name, side] of sides) if (PARTS[name]) for (const i of side) part.set(i, PARTS[name])
const parts = ids.map((i) => part.get(i))
// The expressions aren't the same on both sides, and lips that part askew look wrong.
const place = (p) => p.map((n) => Math.round(n * 500) || 0).join()
const where = new Map(ids.map((i, n) => [place(points[i]), n]))
const across = ids.map((i) => where.get(place([-points[i][0], points[i][1], points[i][2]])))
if (across.some((n) => n === undefined)) throw new Error('The mesh is not the same on both sides.')

const faces = {}
for (const [name, from] of Object.entries(WHO)) {
  const all = points.map((p) => [...p])
  for (const key in from) add(all, key, from[key])
  const p = ids.map((i) => all[i])
  const middle = (j) => {
    const eyes = p.filter((_, n) => parts[n] === 2).map((q) => q[j])
    return eyes.reduce((a, b) => a + b, 0) / eyes.length
  }
  const [ey, ez] = [middle(1), middle(2)]
  const skin = p.filter((_, n) => parts[n] === 1)
  const top = Math.max(...skin.map((q) => q[1]))
  const front = skin.filter((q) => q[2] > ez + 0.2 && Math.abs(q[0]) < 0.1 && q[1] < ey)
  // All as large, from the top to the chin.
  const size = 1.68 / (top - Math.min(...front.map((q) => q[1])))
  faces[name] = p.flatMap(([x, y, z]) => [x * size, (y - ey) * size + 0.06, (z - ez) * size + 0.45])
}
const [first, ...others] = Object.keys(faces)
const moves = {}
for (const [name, from] of Object.entries(MOVES)) {
  const all = points.map(() => [0, 0, 0])
  for (const key in from) add(all, key, from[key])
  const p = ids.map((i) => all[i])
  moves[name] = packed(
    p.flatMap(([x, y, z], n) => {
      const [x2, y2, z2] = p[across[n]]
      return [(x - x2) / 2, (y + y2) / 2, (z + z2) / 2].map((by) => by * 0.84)
    }),
    Int8Array,
    250,
  )
}
write('people', "MakeHuman's base mesh and shapes", {
  points: ids.length,
  parts: packed(parts, Uint8Array, 1),
  corners: packed(corners, Uint16Array, 1),
  first: packed(faces[first], Int16Array, 8192),
  // How each of the others is unlike the first.
  others: Object.fromEntries(
    others.map((name) => [
      name,
      packed(
        faces[name].map((n, i) => n - faces[first][i]),
        Int16Array,
        8192,
      ),
    ]),
  ),
  moves,
})
console.log(ids.length, 'points', corners.length / 3, 'sides')
if (!animal) process.exit()

// The wolf, of whom only the head and neck are used.
globalThis.document ??= {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }),
}
globalThis.window ??= globalThis
const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js')
const bytes = readFileSync(animal)
const wolf = new FBXLoader().parse(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
  '',
)
let mesh
wolf.traverse((one) => one.isSkinnedMesh && (mesh = one))
wolf.updateMatrixWorld(true)
mesh.skeleton.update()
const { Vector3 } = await import('three')
const { position, skinIndex, skinWeight } = mesh.geometry.attributes
const bones = mesh.skeleton.bones.map((bone) => bone.name)
const weight = (i, name) =>
  [0, 1, 2, 3].reduce(
    (sum, k) =>
      sum + (bones[skinIndex.getComponent(i, k)] === name ? skinWeight.getComponent(i, k) : 0),
    0,
  )
const SIZE = 0.045
const seen = new Map()
const kept = []
const index = []
for (let i = 0; i < position.count; i += 3) {
  const three = [0, 1, 2].map((k) => {
    // As it stands.
    const at = mesh.getVertexPosition(i + k, new Vector3()).applyMatrix4(mesh.matrixWorld)
    const [x, y, z] = at.toArray()
    return { p: [x * SIZE, (y - 104.5) * SIZE + 0.14, (z - 58.7) * SIZE + 0.25], i: i + k }
  })
  if (!three.every(({ p }) => p[1] > -1.75 && p[2] > -1.35)) continue
  for (const { p, i: at } of three) {
    const key = p.map((n) => n.toFixed(4)).join()
    if (!seen.has(key)) {
      seen.set(key, kept.length)
      const eye = weight(at, 'b_LeftEye') + weight(at, 'b_RightEye') > 0.5
      kept.push({ p, jaw: weight(at, 'b_Jaw'), eye })
    }
    index.push(seen.get(key))
  }
}
// Its teeth are small pieces of twelve points each, and its tufts of fur somewhat larger ones.
const of = kept.map((_, i) => i)
const top = (i) => (of[i] === i ? i : (of[i] = top(of[i])))
for (let i = 0; i < index.length; i += 3)
  for (const k of [1, 2]) of[top(index[i])] = top(index[i + k])
const many = new Map()
kept.forEach((_, i) => many.set(top(i), (many.get(top(i)) ?? 0) + 1))
const partOf = (i) => {
  const n = many.get(top(i))
  return kept[i].eye ? 2 : n === 12 ? 4 : n < 100 ? 8 : 1
}
write('wolf', '"3d wolf" by NewDLC on OpenGameArt', {
  points: kept.length,
  parts: packed(
    kept.map((_, i) => partOf(i)),
    Uint8Array,
    1,
  ),
  corners: packed(index, Uint16Array, 1),
  first: packed(
    kept.flatMap(({ p }) => p),
    Int16Array,
    8192,
  ),
  jaw: packed(
    kept.map(({ jaw }) => jaw),
    Uint8Array,
    255,
  ),
})
console.log(
  kept.length,
  'points',
  index.length / 3,
  'sides',
  kept.filter((k) => k.eye).length,
  'of eyes',
  kept.filter((k) => k.jaw > 0.5).length,
  'of its jaw',
)

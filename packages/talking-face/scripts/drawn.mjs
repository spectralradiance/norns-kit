// Makes `src/shapes/drawn.data.ts`: the heads of those who were first drawn by hand.
//
//   node scripts/drawn.mjs <folder with AvatarSample_D.vrm and AvatarSample_F.vrm>
//
// Both are early samples of VRoid Studio, by the VRoid Project, and are CC0:
// https://opengameart.org/content/vroid-studio-cc0-models. Only their faces are used.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

const folder = process.argv[2]
const file = (name) =>
  `${folder}/${readdirSync(folder, { recursive: true }).find((f) => String(f).endsWith(`${name}.vrm`))}`
const KINDS = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }

function read(path) {
  const all = readFileSync(path)
  const long = all.readUInt32LE(12)
  const json = JSON.parse(all.subarray(20, 20 + long))
  const from = (view, more = 0) => all.byteOffset + 28 + long + (view.byteOffset ?? 0) + more
  const get = (i) => {
    const a = json.accessors[i]
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type]
    const Kind = KINDS[a.componentType]
    const out = new Kind(a.count * size)
    const take = (K, at, n) => new K(all.buffer.slice(at, at + n * K.BYTES_PER_ELEMENT))
    if (a.bufferView !== undefined) {
      const view = json.bufferViews[a.bufferView]
      const step = view.byteStride ?? size * Kind.BYTES_PER_ELEMENT
      for (let k = 0; k < a.count; k++)
        out.set(take(Kind, from(view, (a.byteOffset ?? 0) + k * step), size), k * size)
    }
    return out
  }
  const head = [0, 0, 0]
  const walk = (i, at) => {
    const node = json.nodes[i]
    const here = at.map((n, k) => n + (node.translation ?? [0, 0, 0])[k])
    if (/J_Bip_C_Head$/.test(node.name)) head.splice(0, 3, ...here)
    for (const child of node.children ?? []) walk(child, here)
  }
  for (const i of json.scenes[0].nodes) walk(i, [0, 0, 0])
  const { primitives, extras } = json.meshes.find((m) => /^Face/.test(m.name))
  const names = extras?.targetNames ?? primitives[0].extras.targetNames
  const picture = (material) => {
    const { index } = json.materials[material].pbrMetallicRoughness.baseColorTexture ?? {}
    if (index === undefined) return
    const view = json.bufferViews[json.images[json.textures[index].source].bufferView]
    return png(Buffer.from(all.buffer, from(view), view.byteLength))
  }
  return {
    head,
    at: get(primitives[0].attributes.POSITION),
    uv: get(primitives[0].attributes.TEXCOORD_0),
    pieces: primitives.map((p) => ({
      name: json.materials[p.material].name,
      corners: [...get(p.indices)],
      picture: () => picture(p.material),
    })),
    move: (name) => get(primitives[0].targets[names.findIndex((n) => n.endsWith(name))].POSITION),
  }
}

/** How solid a picture is at a point. */
function png(data) {
  const [wide, high, depth, color] = [
    data.readUInt32BE(16),
    data.readUInt32BE(20),
    data[24],
    data[25],
  ]
  if (depth !== 8 || color !== 6) return () => 1
  const parts = []
  for (let i = 8; i < data.length;) {
    const n = data.readUInt32BE(i)
    if (data.toString('latin1', i + 4, i + 8) === 'IDAT')
      parts.push(data.subarray(i + 8, i + 8 + n))
    i += n + 12
  }
  const raw = inflateSync(Buffer.concat(parts))
  const line = wide * 4
  const out = Buffer.alloc(line * high)
  for (let y = 0; y < high; y++)
    for (let x = 0; x < line; x++) {
      const left = x > 3 ? out[y * line + x - 4] : 0
      const up = y ? out[(y - 1) * line + x] : 0
      const both = x > 3 && y ? out[(y - 1) * line + x - 4] : 0
      const [a, b, c] = [left, up, both].map((n) => Math.abs(left + up - both - n))
      const near = a <= b && a <= c ? left : b <= c ? up : both
      const by = [0, left, up, (left + up) >> 1, near][raw[y * (line + 1)]]
      out[y * line + x] = raw[y * (line + 1) + 1 + x] + by
    }
  return (u, v) => {
    const [x, y] = [Math.floor((u - Math.floor(u)) * wide), Math.floor((v - Math.floor(v)) * high)]
    return out[(y * wide + x) * 4 + 3] / 255
  }
}

const SIZE = 7
const one = read(file('AvatarSample_D'))
const other = read(file('AvatarSample_F'))
/** As large as the other heads, and facing the same way. */
const placed = ({ at, head }) =>
  Array.from({ length: at.length / 3 }, (_, i) => [
    -(at[i * 3] - head[0]) * SIZE,
    (at[i * 3 + 1] - head[1] - 0.06) * SIZE + 0.06,
    -(at[i * 3 + 2] - head[2]) * SIZE,
  ])
const points = { one: placed(one), other: placed(other) }
const uv = Array.from({ length: one.uv.length / 2 }, (_, i) => [one.uv[i * 2], one.uv[i * 2 + 1]])
const MOVES = {
  open: [['MTH_A', 1]],
  wide: [['MTH_I', 0.9]],
  round: [
    ['MTH_O', 0.45],
    ['MTH_U', 0.4],
  ],
  shut: [['EYE_Close', 1]],
  smile: [['MTH_Fun', 0.8]],
  brows: [['BRW_Surprised', 0.7]],
}
const moves = Object.fromEntries(
  Object.entries(MOVES).map(([name, from]) => {
    const all = from.map(([what, by]) => [one.move(what), by])
    return [
      name,
      points.one.map((_, i) =>
        [-1, 1, -1].map(
          (way, k) => way * SIZE * all.reduce((so, [move, by]) => so + move[i * 3 + k] * by, 0),
        ),
      ),
    ]
  }),
)

// What each is made of, in the numbers of `Part`. Lids and brows are painted on sheets that are
// clear elsewhere, so the sheets are cut finely along what's painted.
const PARTS = [
  [/EyeWhite/, 4],
  [/Eyeline/, 3],
  [/Eyelash/, 3],
  [/Brow/, 5],
  [/EyeIris/, 2],
  [/_Face_/, 1],
]
const parts = new Map()
const corners = []
const middles = new Map()
const middleOf = (a, b) => {
  const key = a < b ? `${a},${b}` : `${b},${a}`
  if (!middles.has(key)) {
    middles.set(key, points.one.length)
    const half = (list) => list.push(list[a].map((n, k) => (n + list[b][k]) / 2))
    for (const list of [points.one, points.other, uv, ...Object.values(moves)]) half(list)
  }
  return middles.get(key)
}
const use = (i, part) => {
  // A point is made of one thing only.
  const key = `${i},${part}`
  if (!parts.has(key)) parts.set(key, parts.size)
  return parts.get(key)
}
for (const { name, corners: from, picture } of one.pieces) {
  let part = PARTS.find(([what]) => what.test(name))?.[1]
  let list = Array.from({ length: from.length / 3 }, (_, i) => from.slice(i * 3, i * 3 + 3))
  if (/FaceMouth/.test(name)) {
    // Its teeth, its tongue, and the hollow they're in.
    const first = Math.min(...list.flat())
    const joined = new Map()
    const root = (i) => (joined.has(i) && joined.get(i) !== i ? root(joined.get(i)) : i)
    for (const [a, b, c] of list) {
      joined.set(root(b), root(a))
      joined.set(root(c), root(a))
    }
    const groups = Map.groupBy(list, ([a]) => root(a))
    const sizes = [...groups.values()].toSorted((a, b) => b.length - a.length)
    console.log(
      'mouth',
      first,
      sizes.map((g) => g.length),
    )
    for (const group of sizes) {
      const its = group.length < 10 || group.length > 110 ? 10 : group.length > 60 ? 3 : 4
      for (const side of group) corners.push(...side.map((i) => use(i, its === 10 ? 5 : its)))
    }
    continue
  }
  if (!part) continue
  if (part === 3 || part === 5) {
    const solid = picture()
    for (let time = 0; time < 2; time++)
      list = list.flatMap(([a, b, c]) => {
        const [x, y, z] = [middleOf(a, b), middleOf(b, c), middleOf(c, a)]
        return [
          [a, x, z],
          [x, b, y],
          [z, y, c],
          [x, y, z],
        ]
      })
    list = list.filter((side) => {
      const [u, v] = [0, 1].map((k) => side.reduce((so, i) => so + uv[i][k], 0) / 3)
      return solid(u, v) > 0.45
    })
  }
  for (const side of list) corners.push(...side.map((i) => use(i, part)))
}
const ids = [...parts.keys()].map((key) => key.split(',').map(Number))

const ease = (t) => t * t * (3 - 2 * t)
const near = (n, from, to) => ease(Math.min(1, Math.max(0, (n - from) / (to - from))))
/** Where the eyes' middles are. */
const EYE = [0.3, 0.06]
/** Each from a mix of the two: how its eyes lie, how long and sharp its face is. */
const WHO = {
  // Long and sharp, with level eyes that aren't large.
  rei: {
    other: 0.55,
    eye: [0.98, 0.84],
    tilt: 0.03,
    out: -0.005,
    jaw: 0.84,
    long: 1.06,
    mouth: 0.8,
    chin: 0.04,
  },
  // Grown: narrower eyes that turn up, a longer face, a firm jaw.
  motoko: {
    other: 1,
    eye: [1.06, 0.72],
    tilt: 0.13,
    out: 0.005,
    jaw: 0.95,
    long: 1.15,
    mouth: 1.3,
    chin: 0.02,
  },
  // Round and short, with wide eyes, far apart.
  lain: {
    other: 0,
    eye: [1.16, 1.12],
    tilt: -0.05,
    out: 0.025,
    jaw: 1,
    long: 0.95,
    mouth: 0.72,
    chin: -0.02,
  },
}
const shaped =
  (its) =>
  ([i]) => {
    let [x, y, z] = points.one[i].map((n, k) => n + (points.other[i][k] - n) * its.other)
    const side = Math.sign(x) || 1
    let [ex, ey] = [Math.abs(x) - EYE[0], y - EYE[1]]
    const much = 1 - near(Math.hypot(ex / 1.15, ey), 0.17, 0.34)
    const front = near(z, 0.2, 0.4) * much
    const [wx, wy] = [1 + (its.eye[0] - 1) * front, 1 + (its.eye[1] - 1) * front]
    ey = ey * wy + ex * its.tilt * front
    ex = ex * wx + its.out * front
    x = side * (EYE[0] + ex)
    y = EYE[1] + ey
    const low = near(-y, 0.05, 0.6)
    x *= 1 + (its.jaw - 1) * low
    if (y < -0.05) y = -0.05 + (y + 0.05) * its.long
    const lips =
      Math.max(0, 1 - Math.hypot(x / 0.24, (y + 0.05 - -0.3 * its.long) / 0.14)) * near(z, 0.3, 0.5)
    x *= 1 + (its.mouth - 1) * Math.min(1, lips * 2)
    const chin =
      Math.max(0, 1 - Math.hypot(x / 0.2, (y + 0.52 * its.long) / 0.16)) * near(z, 0.2, 0.45)
    return [x, y - chin * its.chin, z]
  }
const packed = (list, Kind, by) =>
  Buffer.from(Kind.from(list, (n) => Math.round(n * by)).buffer).toString('base64')
const data = {
  parts: packed(
    ids.map(([, part]) => part),
    Uint8Array,
    1,
  ),
  corners: packed(corners, Uint16Array, 1),
  faces: Object.fromEntries(
    Object.entries(WHO).map(([who, its]) => [
      who,
      packed(ids.flatMap(shaped(its)), Int16Array, 8192),
    ]),
  ),
  moves: Object.fromEntries(
    Object.entries(moves).map(([name, by]) => [
      name,
      packed(
        ids.flatMap(([i]) => by[i]),
        Int16Array,
        32768,
      ),
    ]),
  ),
}
for (const who in WHO) {
  const all = ids.map(shaped(WHO[who]))
  const of = (part, k) => all.filter((p, i) => ids[i][1] === part && p[0] > 0).map((p) => p[k])
  const range = (part, k) =>
    [Math.min(...of(part, k)), Math.max(...of(part, k))].map((n) => n.toFixed(3))
  console.log(who, 'eye', range(2, 0), range(2, 1), 'skin', range(1, 0), range(1, 1), range(1, 2))
}
const text = Object.entries(data).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`)
writeFileSync(
  new URL('../src/shapes/drawn.data.ts', import.meta.url),
  `// Made by scripts/drawn.mjs, from sample faces by the VRoid Project, which are CC0.\n/* oxlint-disable */\n// prettier-ignore\nexport const drawn = {\n${text.join('\n')}\n}\n`,
)
console.log(
  ids.length,
  'points',
  corners.length / 3,
  'sides',
  Math.round(text.join().length / 1000),
  'KB',
)

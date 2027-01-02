import { type Head, Part, type Pose } from './heads.ts'

/** A picture of a head, a character each: how light it is, and what part of it that is. */
export interface Picture {
  columns: number
  rows: number
  light: Float32Array
  part: Uint8Array
  /** For light to run down it: how far round the head each character is, and how far down. */
  round: Float32Array
  down: Float32Array
}

export const picture = (columns: number, rows: number): Picture => ({
  columns,
  rows,
  light: new Float32Array(columns * rows),
  part: new Uint8Array(columns * rows),
  round: new Float32Array(columns * rows),
  down: new Float32Array(columns * rows),
})

/** How much of the space is seen: a head, with a little around it. */
const SPAN = 1.16
const AWAY = 5.5
/** Nothing of a head is nearer or farther than this from its middle. */
const REACH = 1.45
const FAR = AWAY + REACH
/** Close enough: a character is five times as wide. */
const STEP = 0.008
/** How many characters go together at first. */
const WIDE = 4
const HIGH = 2

/** Where the light comes from: in front, above and to the left. */
const [LX, LY, LZ] = [-0.42, 0.56, 0.714]
/** A fainter one, from below and to the right, so that the shaded side has a shape too. */
const [FX, FY, FZ] = [0.64, -0.5, 0.58]

/** Looks at the head, a ray for each character. `tall` is a character's height for its width. */
export function look(into: Picture, head: Head, pose: Pose, tall: number): void {
  const { columns, rows, light, part } = into
  const size = Math.min(rows * tall, columns) / 2
  const [cy, sy] = [Math.cos(pose.yaw), Math.sin(pose.yaw)]
  const [cp, sp] = [Math.cos(pose.pitch), Math.sin(pose.pitch)]
  const [cr, sr] = [Math.cos(pose.roll), Math.sin(pose.roll)]
  // The head stays where it is, and whoever looks goes round it, which is the same.
  const turned = (x: number, y: number, z: number): [number, number, number] => {
    const [x1, y1] = [cr * x + sr * y, cr * y - sr * x]
    const [y2, z2] = [cp * y1 + sp * z, cp * z - sp * y1]
    return [cy * x1 - sy * z2, y2, sy * x1 + cy * z2]
  }
  const [ox, oy, oz] = turned(0, 0, AWAY)
  const [lx, ly, lz] = turned(LX, LY, LZ)
  const [fx, fy, fz] = turned(FX, FY, FZ)
  const shade = head.glows
    ? (lit: number, fill: number, rim: number) =>
        0.26 + 0.7 * lit ** 1.7 + 0.22 * fill ** 1.5 + 0.65 * rim
    : (lit: number, fill: number, rim: number) =>
        0.08 + 0.78 * lit ** 1.35 + 0.24 * fill ** 2 + 0.3 * rim

  // Darker where it frames bone.
  const hair = 1.1 - 0.5 * (pose.look?.dead ?? 0)
  const across = (column: number) => ((column - columns / 2) / size) * SPAN
  const up = (row: number) => ((rows / 2 - row) * tall * SPAN) / size
  // First a few at a time, as far as all of them can go without touching it: most of the way.
  const near = new Float32Array(Math.ceil(columns / WIDE) * Math.ceil(rows / HIGH)).fill(FAR)
  const reach = Math.hypot(WIDE / 2, (HIGH / 2) * tall) * (SPAN / size) * 1.25
  for (let row = 0, i = 0; row < rows; row += HIGH)
    for (let column = 0; column < columns; column += WIDE, i++) {
      const u = across(column + WIDE / 2)
      const v = up(row + HIGH / 2)
      if (Math.abs(u) > SPAN + reach) continue
      const long = Math.sqrt(u * u + v * v + AWAY * AWAY)
      const [dx, dy, dz] = turned(u / long, v / long, -AWAY / long)
      let t = AWAY - REACH
      while (t < FAR) {
        const d = head.distance(ox + dx * t, oy + dy * t, oz + dz * t, pose) * 0.92 - reach
        if (d < STEP) break
        t += d
      }
      near[i] = t
    }

  for (let row = 0, i = 0; row < rows; row++)
    for (let column = 0; column < columns; column++, i++) {
      part[i] = Part.none
      light[i] = 0
      let t = near[Math.floor(row / HIGH) * Math.ceil(columns / WIDE) + Math.floor(column / WIDE)]
      if (t >= FAR) continue
      const u = across(column + 0.5)
      const v = up(row + 0.5)
      if (Math.abs(u) > SPAN) continue
      const long = Math.sqrt(u * u + v * v + AWAY * AWAY)
      const [dx, dy, dz] = turned(u / long, v / long, -AWAY / long)
      let d = 1
      for (let n = 0; n < 40; n++) {
        d = head.distance(ox + dx * t, oy + dy * t, oz + dz * t, pose)
        if (d < STEP || t > FAR) break
        t += d * 0.92
      }
      if (d > STEP * 3) continue
      const [x, y, z] = [ox + dx * t, oy + dy * t, oz + dz * t]
      const made = head.paint(x, y, z, pose)
      part[i] = made
      into.round[i] = Math.atan2(x, z + 0.35)
      into.down[i] = -y
      if (made === Part.eye || made === Part.teeth || made === Part.dark) {
        light[i] = made === Part.dark ? 0.04 : head.glows ? 0.8 : 1
        continue
      }
      // Which way the surface faces, from how the distance changes around it.
      const e = 0.012
      const nx = head.distance(x + e, y, z, pose) - d
      const ny = head.distance(x, y + e, z, pose) - d
      const nz = head.distance(x, y, z + e, pose) - d
      const n = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
      const lit = Math.max(0, (nx * lx + ny * ly + nz * lz) / n)
      const fill = Math.max(0, (nx * fx + ny * fy + nz * fz) / n)
      const facing = Math.max(0, -(nx * dx + ny * dy + nz * dz) / n)
      const rim = (1 - facing) ** 3
      light[i] = Math.min(
        1,
        shade(lit, fill, rim) * (made === Part.edge ? 0.4 : made === Part.hair ? hair : 1) +
          (made === Part.hair ? hair * 0.11 : made === Part.bone ? 0.34 : 0),
      )
    }
}

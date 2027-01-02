// Where each of them is: an eclipse, a hall, a moon over pines… all of it drawn in characters too,
// on the same grid as the face. Distances are those of the head, which is about 2 tall around 0,
// with x to the right and y up.

import { chance } from './glitch.ts'
import type { Scenery } from './looks.ts'

/** How much of the space is seen: a head, with a little around it. */
export const SPAN = 1.16
/** How long what was said and seen is remembered, in seconds, for echoes and shadows. */
export const REMEMBERS = 2.6

export interface Moment {
  time: number
  yaw: number
  /** How open its mouth was, so many seconds ago. */
  said(ago: number): number
  /** The parts of its picture as they were. */
  seen(ago: number): Uint8Array | undefined
  /** It's working something out. */
  thinking: boolean
}

/** Something drawn in characters: how strong each is, in which of three colours, and which it is. */
export interface Layer {
  columns: number
  rows: number
  strength: Float32Array
  tint: Uint8Array
  char: string[]
  /** Where each column and row is. */
  xs: Float32Array
  ys: Float32Array
}

/** Where the first character is and how far it is to the next, when that isn't just around a head. */
export interface Place {
  x: number
  y: number
  across: number
  down: number
}

export function layer(columns: number, rows: number, tall: number, place?: Place): Layer {
  const unit = SPAN / (Math.min(rows * tall, columns) / 2)
  const { x, y, across, down } = place ?? {
    x: (0.5 - columns / 2) * unit,
    y: (rows / 2 - 0.5) * tall * unit,
    across: unit,
    down: tall * unit,
  }
  return {
    columns,
    rows,
    strength: new Float32Array(columns * rows),
    tint: new Uint8Array(columns * rows),
    char: Array.from({ length: columns * rows }, () => ' '),
    xs: Float32Array.from({ length: columns }, (_, i) => x + i * across),
    ys: Float32Array.from({ length: rows }, (_, i) => y - i * down),
  }
}

/** How far it goes to each side. */
function edges({ xs, ys }: Layer) {
  const [left, right, top, bottom] = [xs[0], xs.at(-1)!, ys[0], ys.at(-1)!]
  return { left, right, top, bottom, wide: right - left, high: top - bottom }
}
/** For as many things in a large place as in a small one, for its size. */
const filling = (many: number, on: Layer) => {
  const { wide, high } = edges(on)
  return Math.round(many * min(3, max(1, (wide * high) / 9)))
}

const { abs, sin, cos, exp, floor, hypot, max, min, PI, atan2 } = Math
const clamp = (n: number) => min(1, max(0, n))
const soft = (n: number) => {
  const t = clamp(n)
  return t * t * (3 - 2 * t)
}

/** From 0 to 1, smoothly over a distance of about 1. */
function noise(x: number, y: number, which = 0): number {
  const [cx, cy] = [floor(x), floor(y)]
  const [u, v] = [soft(x - cx), soft(y - cy)]
  const a = chance(cx, cy, which)
  const b = chance(cx + 1, cy, which)
  const c = chance(cx, cy + 1, which)
  const d = chance(cx + 1, cy + 1, which)
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v
}

/** Characters from faint to strong, each with a texture of its own. */
const LIGHT = ' .·:+*x#'
const FEATHER = ' .,~=/%#'
const SMOKE = ' .,-~=%▒'
const WAVE = ' .·-~=≡#'
const STONE = " .':;oO0"
const WIND = " .':|¦!|"
const METAL = ' .:-+=%#'
const SKIN = " .'~-=≈#"

let tinted = 0
/** A character of its own for this place, if it isn't to be one from the ramp. */
let drawn = ''
/** Fills a part of it from how strong it is at each place. `tinted` can be set there too. */
function field(
  on: Layer,
  ramp: string,
  at: (x: number, y: number, column: number, row: number) => number,
  [left, right, bottom, top] = [-99, 99, -99, 99],
) {
  const { columns, rows, xs, ys, strength, tint, char } = on
  for (let row = 0; row < rows; row++) {
    const y = ys[row]
    if (y < bottom || y > top) continue
    for (let column = 0, i = row * columns; column < columns; column++, i++) {
      const x = xs[column]
      if (x < left || x > right) continue
      drawn = ''
      const s = at(x, y, column, row)
      if (s <= strength[i] || s < 0.06) continue
      strength[i] = min(1, s)
      tint[i] = tinted
      char[i] = drawn || ramp[min(ramp.length - 1, 1 + floor(min(1, s) * (ramp.length - 1)))]
    }
  }
}

function plot(on: Layer, x: number, y: number, char: string, tint: number, s: number) {
  const { columns, rows, xs, ys } = on
  const column = Math.round((x - xs[0]) / (xs[1] - xs[0]))
  const row = Math.round((y - ys[0]) / (ys[1] - ys[0]))
  if (column < 0 || column >= columns || row < 0 || row >= rows) return
  const i = row * columns + column
  if (s < on.strength[i]) return
  on.strength[i] = min(1, s)
  on.tint[i] = tint
  on.char[i] = char
}

const SLOPES = '-/|\\'
function line(
  on: Layer,
  [x0, y0, x1, y1]: readonly [number, number, number, number],
  tint: number,
  s: number,
  char?: string,
) {
  const step = abs(on.xs[1] - on.xs[0])
  const many = max(1, Math.ceil(max(abs(x1 - x0) / step, abs(y1 - y0) / (step * 1.7))))
  const way = (Math.round(atan2(y1 - y0, x1 - x0) / (PI / 4)) + 8) % 4
  for (let i = 0; i <= many; i++)
    plot(on, x0 + ((x1 - x0) * i) / many, y0 + ((y1 - y0) * i) / many, char ?? SLOPES[way], tint, s)
}

/** What's drawn behind it, and the little that's in front. */
type Draws = (behind: Layer, front: Layer, now: Moment, much: number) => void

/** Three rows of feathers to each side, which stir. */
const wings: Draws = (behind, _, { time, yaw }, much) => {
  const lengths = [0.85, 1.4, 2]
  const many = [11, 10, 9]
  const flap = 0.07 * sin(time * 0.45)
  // They open as wide as there's room for.
  const open = min(2.4, max(1, (edges(behind).right - 0.3) / 2.1))
  field(behind, FEATHER, (x, y) => {
    const side = x + yaw * 0.25
    const px = (abs(side) - 0.3) / open
    const py = (y + 0.8) / open
    const far = hypot(px, py)
    if (px < 0 || far < 0.2 || far > 2.1) return 0
    const turn = atan2(py, px) - flap * far
    const along = (turn + 0.3) / 1.65
    if (along < 0 || along > 1) return 0
    const reach = 0.5 + 0.5 * sin(along * PI * 0.8 + 0.35)
    for (let row = 0; row < 3; row++) {
      const place = along * many[row] + row * 0.5
      const across = place - floor(place) - 0.5
      const long = lengths[row] * reach * (1 - 0.8 * across * across)
      if (far > long) continue
      tinted = row
      const tip = far / long
      if (abs(across) * far < 0.018) {
        // Its shaft, along which it lies.
        drawn = along > 0.78 ? '|' : along < 0.3 ? '-' : side < 0 ? '\\' : '/'
        return much * (0.55 + 0.4 * tip)
      }
      // Dark between two of them, and bright at the very tip.
      if (abs(across) > 0.5 - 0.02 / far) return 0
      const barbs = 0.08 * sin(far * 46 + abs(across) * 24)
      return (
        much * (0.1 + 0.16 * (1 - abs(across) * 2) + barbs + (tip > 0.9 ? 0.5 : 0.22 * tip ** 3))
      )
    }
    return 0
  })
}

const halo: Draws = (behind, front, { time, yaw }, much) => {
  for (let i = 0; i < 200; i++) {
    const a = (i / 200) * PI * 2
    const x = cos(a) * 0.66 - yaw * 0.3
    const y = 0.93 + sin(a) * 0.13 + cos(a) * 0.05
    const runs = 0.5 + 0.5 * sin(a * 3 - time * 0.9)
    plot(sin(a) > 0 ? behind : front, x, y, runs > 0.7 ? '#' : '=', 0, much * (0.6 + 0.4 * runs))
  }
}

/** Great thin wheels that turn within each other, with lights on their rims. */
const wheels: Draws = (behind, _, { time, yaw }, much) => {
  for (let w = 0; w < 3; w++) {
    const tilt = 0.5 - w * 0.52 + time * 0.03
    const narrow = 0.25 + 0.7 * abs(sin(time * 0.06 + w * 1.1))
    const size = (1.2 + w * 0.2) * max(1, min(2, edges(behind).right / 2))
    for (let i = 0; i < 420; i++) {
      const a = (i / 420) * PI * 2
      const [x, y] = [cos(a) * size, sin(a) * size * narrow]
      const light = (i + floor(time * (5 - w))) % 35 === 0
      plot(
        behind,
        x * cos(tilt) - y * sin(tilt) - yaw * 0.4,
        x * sin(tilt) + y * cos(tilt) + 0.1,
        light ? 'O' : '·',
        w,
        much * (light ? 0.95 : 0.34),
      )
    }
  }
}

/** A sun behind it: rays that turn against each other, and rings where its light is split. */
const rays: Draws = (behind, _, { time, yaw, said }, much) => {
  const loud = 0.8 + 0.25 * said(0.1)
  field(behind, LIGHT, (x, y) => {
    const [dx, dy] = [x + yaw * 0.3, y - 0.15]
    const far = hypot(dx, dy)
    const a = atan2(dy, dx)
    const wide = (0.5 + 0.5 * sin(a * 7 + time * 0.11)) ** 3
    const fine = (0.5 + 0.5 * sin(a * 31 - time * 0.17)) ** 5
    const long = 0.55 + 0.45 * sin(a * 3 + time * 0.07)
    let s = (0.55 * wide + 0.65 * fine * long) * exp(-max(0, far - 0.75) * 1.05)
    tinted = far < 1.1 ? 0 : 1
    for (let ring = 0; ring < 3; ring++) {
      const off = (far - 1.28 - ring * 0.065) / 0.028
      const arc = exp(-off * off) * (0.45 + 0.3 * sin(a * 2 + time * 0.2 + ring))
      if (arc > s) [s, tinted] = [arc, ring]
    }
    return s * much * loud
  })
}

/** Lines of light between points that drift, as in a net. */
const net: Draws = (behind, _, { time, yaw }, much) => {
  const { left, bottom, wide, high } = edges(behind)
  const many = filling(34, behind)
  const at = (i: number): [number, number] => [
    left + chance(i, 1, 41) * wide + 0.09 * sin(time * 0.2 + i) - yaw * 0.5,
    bottom + chance(i, 2, 41) * high + 0.07 * cos(time * 0.17 + i * 2),
  ]
  for (let i = 0; i < many; i++) {
    const [x, y] = at(i)
    for (let j = i + 1; j < many; j++) {
      const [u, v] = at(j)
      const far = hypot(x - u, y - v)
      if (far < 0.62) line(behind, [x, y, u, v], 1, much * 0.34 * soft((0.62 - far) * 5), '·')
    }
    plot(behind, x, y, i % 3 ? '+' : 'O', i % 3, much * 0.8)
  }
}

/** The sun gone behind it: only the edge is left. */
const eclipse: Draws = (behind, _, { time, yaw }, much) => {
  field(behind, SMOKE, (x, y) => {
    const [dx, dy] = [x + yaw * 0.35, y - 0.1]
    const out = hypot(dx, dy) - 1.03
    if (out < -0.03) return 0
    const a = atan2(dy, dx)
    tinted = out < 0.1 ? 0 : 1
    const bead = 0.35 * exp(-((1 - cos(a - 2.2 - time * 0.04)) * 14))
    if (out < 0.025) return much * (0.62 + bead)
    const streak = noise(a * 5 + 40, time * 0.13) * 0.55 + noise(a * 17 + 90, time * 0.2, 2) * 0.45
    return much * (exp(-out * 2.5) * streak ** 1.5 * 1.15 + bead * exp(-out * 5))
  })
}

/** Its shadow, which does what it did a moment before. */
const shadow: Draws = (behind, _, { time, seen }, much) => {
  const { columns, rows } = behind
  for (const [ago, aside, s] of [
    [0.5, 0.07, 0.5],
    [1.2, 0.13, 0.34],
  ]) {
    const was = seen(ago)
    if (was?.length !== columns * rows) continue
    const by = Math.round(aside * columns)
    tinted = 2
    field(behind, SMOKE, (x, y, column, row) => {
      const from = column - by
      if (from < 0 || !was[max(0, row - 1) * columns + from]) return 0
      return much * s * (0.55 + 0.45 * noise(x * 6 - time * 0.4, y * 5 - time * 0.2, 4))
    })
  }
}

/** It comes apart on its dark side, and that drifts away. */
const smoke: Draws = (behind, front, { time }, much) => {
  const at = (x: number, y: number) => {
    const bend = noise(x * 2 - time * 0.16, y * 2 + time * 0.1, 5)
    const n = noise(x * 2.6 - time * 0.3 + bend * 2, y * 4.5 - time * 0.12 + bend * 2.5, 6)
    return clamp(n - 0.4) * 1.15 * exp(-((x - 1) ** 2) / 0.5)
  }
  tinted = 2
  field(behind, SMOKE, (x, y) => much * at(x, y), [0.3, 99, -99, 99])
  field(front, SMOKE, (x, y) => much * 0.8 * (at(x, y) - 0.2), [0.42, 1.3, -99, 99])
}

/** Towers, far below, with people still up. */
const city: Draws = (behind, _, { time, yaw }, much) => {
  for (const [back, tint, wide, high] of [
    [0.3, 2, 9, 0.75],
    [0.6, 1, 6, 0.48],
  ])
    field(
      behind,
      METAL,
      (x, y, column, row) => {
        const at = (x + yaw * back) * wide
        const which = floor(at)
        const top = -1.16 + high * (0.25 + 0.75 * chance(which, tint, 51))
        if (y > top || at - which < 0.1) return 0
        tinted = tint
        const lit = chance(column, row, 52) > 0.82 && row % 2 === 0
        if (!lit) return much * (y > top - 0.045 ? 0.4 : 0.15)
        tinted = 0
        return much * (0.45 + 0.2 * sin(time * 0.3 + chance(row, column, 53) * 40))
      },
      [-99, 99, -99, -0.35],
    )
}

/** Its own voice, spreading from its mouth and growing faint. */
const rings: Draws = (behind, front, { time, yaw, said }, much) => {
  const speed = 0.85
  field(behind, WAVE, (x, y) => {
    const far = hypot(x - yaw * 0.5, (y + 0.3) * 1.05)
    const loud = said(far / speed)
    const wave = (0.5 + 0.5 * cos(21 * (far - speed * time))) ** 3
    tinted = floor(far * 1.7) % 3
    return much * wave * (0.16 + 1.5 * loud) * exp(-far * 0.42)
  })
  // And as a line, as it's seen on an instrument.
  const low = max(-1.25, edges(behind).bottom + 0.23)
  for (const [column, x] of behind.xs.entries()) {
    const loud = said(abs(x) / 1.1)
    const y = low + sin(x * 34 + time * 3) * loud * 0.24 * (0.5 + chance(column, 1, 61))
    plot(front, x, y, loud > 0.1 ? '≡' : '-', 0, much * (0.3 + 0.6 * loud) * exp(-abs(x) * 0.5))
  }
}

/** It was here, and here: only its outline is left. */
const echoes: Draws = (behind, _, { seen }, much) => {
  const { columns, rows } = behind
  ;[0.35, 0.75, 1.2, 1.7].forEach((ago, n) => {
    const was = seen(ago)
    if (was?.length !== columns * rows) return
    for (const side of [-1, 1])
      for (let row = 1; row < rows; row++)
        for (let column = 1; column < columns; column++) {
          const from = row * columns + column
          const there = !!was[from]
          if (there === !!was[from - 1] && there === !!was[from - columns]) continue
          plot(
            behind,
            behind.xs[column] + side * 0.21 * (n + 1),
            behind.ys[row],
            there === !!was[from - 1] ? '-' : ':',
            n % 3,
            much * (0.52 - n * 0.11),
          )
        }
  })
}

/** What's heard between stations. */
const snowing: Draws = (behind, _, { time }, much) => {
  const beat = floor(time * 5)
  tinted = 2
  field(behind, WAVE, (_x, y, column, row) => {
    const band = 0.5 + 0.5 * sin(y * 5 + time * 0.5)
    const hit = chance(column, row, beat)
    return hit < 0.035 * band ? much * (0.25 + hit * 8) : 0
  })
}

interface Branch {
  from: [number, number]
  to: [number, number]
  deep: number
}
/** A tree, the same one each time. */
function tree(x: number, lean: number, seed: number): Branch[] {
  const all: Branch[] = []
  const grow = (px: number, py: number, turn: number, long: number, deep: number, n: number) => {
    const bent = turn + (chance(n, deep, seed) - 0.5) * 0.35
    const [qx, qy] = [px + cos(bent) * long, py + sin(bent) * long]
    all.push({ from: [px, py], to: [qx, qy], deep })
    if (deep > 6) return
    for (const side of [-1, 1]) {
      const way = 0.3 + 0.38 * chance(n, side + 3, seed)
      // Some end sooner.
      if (deep > 2 && chance(n, side + 8, seed) < 0.16) continue
      grow(
        qx,
        qy,
        bent + side * way,
        long * (0.72 + 0.14 * chance(n, 5, seed)),
        deep + 1,
        n * 2 + (side > 0 ? 1 : 0),
      )
    }
  }
  grow(x, -1.3, PI / 2 + lean, 0.52, 0, 1)
  return all
}
const LIVING = [tree(-1.12, 0.12, 71), tree(-2, -0.1, 75)].flat()
const BARE = [tree(1.12, -0.12, 78), tree(2, 0.1, 74)].flat()

/** To one side a tree in leaf, and to the other one that's bare and hung with ice. */
const trees: Draws = (behind, _, { time, yaw }, much) => {
  const ground = edges(behind).bottom
  for (const [all, alive] of [
    [LIVING, true],
    [BARE, false],
  ] as const)
    for (const [i, { from, to, deep }] of all.entries()) {
      const sway = (y: number) => sin(time * 0.5 + y * 1.5) * 0.012 * deep - yaw * 0.25
      const [x0, y0, x1, y1] = [from[0] + sway(from[1]), from[1], to[0] + sway(to[1]), to[1]]
      const s = much * (0.72 - deep * 0.055)
      // Its trunk goes down to wherever the ground is.
      if (!deep && y0 > ground) line(behind, [x0, ground, x0, y0], 0, s)
      line(behind, [x0, y0, x1, y1], 0, s)
      // Thicker, lower down.
      if (deep < 2) line(behind, [x0 + 0.03, y0, x1 + 0.02, y1], 0, s * 0.8)
      if (deep < 4) continue
      if (alive) {
        const stirs = sin(time * 0.8 + i) * 0.01
        plot(behind, x1 + stirs, y1, '%', 1, much * 0.85)
        plot(behind, x1 + 0.03, y1 + 0.02, chance(i, 1, 9) < 0.5 ? '*' : '&', 1, much * 0.6)
        plot(behind, x1 - 0.03, y1 - 0.02, ',', 1, much * 0.55)
      } else if (chance(i, 2, 9) < 0.4) {
        const long = 1 + floor(chance(i, 3, 9) * 3)
        for (let n = 0; n < long; n++)
          plot(behind, x1, y1 - 0.035 * (n + 1), n ? "'" : '|', 2, much * 0.7)
      }
    }
}

/** The pillars of a hall, one behind another. */
const hall: Draws = (behind, _, { yaw }, much) => {
  const many = max(4, Math.ceil(edges(behind).right / 0.52))
  for (let n = 0; n < many; n++)
    for (const side of [-1, 1]) {
      const x = side * (0.5 + n * 0.5) * 1.05 - yaw * 0.12
      const wide = 0.05 + min(n, 5) * 0.024
      const s = much * (0.15 + 0.05 * min(n, 3))
      tinted = 2
      field(
        behind,
        WIND,
        (px, y) => {
          const off = (px - x) / wide
          const head = y > 1 - 0.07 * min(n, 4) ? 1.7 : 1
          if (abs(off) > head) return 0
          return s * (head > 1 ? 1.5 : 0.75 + 0.6 * abs(sin(off * 5)))
        },
        [x - wide * 2, x + wide * 2, -99, 99],
      )
    }
}

const mist: Draws = (behind, front, { time }, much) => {
  const at = (x: number, y: number, which: number) =>
    clamp((-0.35 - y) / 0.8) *
    (noise(x * 1.5 + time * 0.1 * (which ? -1 : 1), y * 4 + time * 0.04, 31 + which) * 0.7 +
      noise(x * 4 - time * 0.13, y * 9, 33 + which) * 0.3)
  tinted = 2
  field(behind, SMOKE, (x, y) => much * at(x, y, 0) * 1.05, [-99, 99, -99, -0.35])
  field(front, SMOKE, (x, y) => much * (at(x, y, 1) - 0.2) * 0.85, [-99, 99, -99, -0.6])
}

/** Snow, near and far. */
const snow: Draws = (behind, front, { time, yaw }, much) => {
  const { left, top, wide, high } = edges(behind)
  for (let i = 0; i < filling(130, behind); i++) {
    const near = i % 4 === 0
    const at = time * (near ? 0.07 : 0.035) * (0.7 + 0.6 * chance(i, 1, 81)) + chance(i, 2, 81)
    const turn = floor(at)
    const down = at - turn
    const x =
      left +
      chance(i, 3, turn) * wide +
      sin(time * 0.5 + i) * 0.07 +
      down * 0.25 +
      yaw * (near ? 0.4 : -0.2)
    const char = near ? '*' : i % 3 ? '.' : '+'
    // Not over its face.
    const s = near && abs(x) < 0.5 ? 0.25 : near ? 0.85 : 0.5
    plot(near ? front : behind, x, top - down * high, char, 0, much * s)
  }
}

const moon: Draws = (behind, _, { yaw }, much) => {
  const [mx, my] = [-0.42 - yaw * 0.25, 0.26]
  field(behind, STONE, (x, y) => {
    const [dx, dy] = [(x - mx) / 0.98, (y - my) / 0.98]
    const far = hypot(dx, dy)
    tinted = 0
    if (far > 1) return much * 0.34 * exp(-(far - 1) * 4.5)
    let s = 0.52 + 0.34 * noise(dx * 2.6 + 9, dy * 2.6, 91) + 0.16 * noise(dx * 9, dy * 9, 92)
    for (let i = 0; i < 9; i++) {
      // Craters, lit from the left.
      const [cx, cy] = [(chance(i, 1, 93) - 0.5) * 1.6, (chance(i, 2, 93) - 0.5) * 1.6]
      const off = hypot(dx - cx, dy - cy) / (0.06 + 0.13 * chance(i, 3, 93))
      if (off < 1) s -= 0.16
      else if (off < 1.3) s += 0.2 * (dx > cx ? 1 : -0.3)
    }
    return much * s * (0.55 + 0.45 * Math.sqrt(1 - far * far)) + (far > 0.975 ? 0.25 * much : 0)
  })
}

/** Curtains of light, high up. */
const aurora: Draws = (behind, _, { time }, much) => {
  for (let n = 0; n < 2; n++)
    field(
      behind,
      WIND,
      (x, y) => {
        const foot =
          0.42 +
          n * 0.3 +
          0.2 * sin(x * 1.5 + time * 0.09 + n * 2) +
          0.07 * sin(x * 4 - time * 0.13)
        const up = y - foot
        const fold = noise(x * 7 + sin(y * 2 + time * 0.2), time * 0.16, 95 + n)
        tinted = up > 0.3 ? 2 : 1
        return much * (up < 0 ? exp(up * 16) : exp(-up * 2.1)) * (0.15 + 0.85 * fold)
      },
      [-99, 99, 0, 99],
    )
}

/** Pines on two ridges. */
const pines: Draws = (behind, _, { yaw }, much) => {
  for (const [back, every, high, ground, s] of [
    [0.15, 0.13, 0.42, -0.72, 0.24],
    [0.45, 0.24, 0.72, -0.98, 0.5],
  ])
    field(
      behind,
      " .'^^AAM",
      (x, y) => {
        tinted = 2
        const at = (x + yaw * back) / every
        const hill = ground + 0.1 * noise(at * 0.35, 1, 97)
        if (y < hill) return much * s * 0.8
        let best = 0
        for (let i = floor(at) - 1; i <= floor(at) + 1; i++) {
          const top = hill + high * (0.45 + 0.55 * chance(i, 1, floor(every * 100)))
          const from = top - y
          if (from < 0) continue
          // Wider down to the end of each bough, and in again.
          const wide = from * 0.13 + ((from * 11) % 1) * 0.045
          const off = abs(at - i - 0.5 - 0.3 * chance(i, 2, 98)) * every
          if (off < wide) best = max(best, s * (off > wide - 0.03 ? 1.25 : 0.8))
        }
        return much * best
      },
      [-99, 99, -99, 0],
    )
}

/** Its breath, which is seen in the cold, and is its voice as well. */
const breath: Draws = (_, front, { time, yaw, said }, much) => {
  const from = [sin(yaw) * 1.02, -0.22]
  tinted = 0
  for (let n = 1; n < 22; n++) {
    const ago = n * 0.11
    const rest = 0.45 * max(0, sin((time - ago) * 1.15)) ** 3
    const s = max(said(ago) * 1.3, rest) * (1 - ago / 2.5)
    if (s < 0.05) continue
    const [x, y] = [from[0] + 0.05 + ago * 0.34, from[1] + ago * ago * 0.08]
    const wide = 0.05 + ago * 0.11
    field(
      front,
      SMOKE,
      (px, py) => {
        const off = hypot(px - x, py - y) / wide
        if (off > 1) return 0
        return much * s * (1 - off * off) * (0.25 + 0.75 * noise(px * 9 - time, py * 12, 99))
      },
      [x - wide, x + wide, y - wide, y + wide],
    )
  }
}

/** What once held it, broken. */
const chain: Draws = (_, front, { time, yaw }, much) => {
  const links = (x: number, y: number, i: number) => {
    const tint = 0
    const s = much * (0.8 + 0.2 * sin(i * 0.7 - time))
    if (i % 2) {
      plot(front, x - 0.02, y, '(', tint, s)
      plot(front, x + 0.02, y, ')', tint, s)
    } else plot(front, x, y, '=', tint, s)
  }
  for (let i = 0; i < 34; i++) {
    const a = PI + (i / 33) * PI
    links(cos(a) * 0.72 - yaw * 0.25, -0.72 + sin(a) * 0.24, i)
  }
  // Its end hangs loose.
  for (let i = 0; i < 9; i++)
    links(
      0.72 - yaw * 0.25 + sin(time * 0.9 - i * 0.16) * 0.012 * i + i * 0.012,
      -0.74 - i * 0.05,
      i,
    )
}

const GEARS = [
  [-1.5, 0.42, 0.56, 1],
  [-1.14, -0.56, 0.42, -1],
  [-2.25, -0.33, 0.52, -1],
  [1.5, -0.42, 0.6, 1],
  [1.28, 0.58, 0.36, -1],
  [2.2, 0.32, 0.42, -1],
] as const
/** Gears that drive each other, faster when it's thinking. */
const gears: Draws = (behind, _, { time, yaw }, much) => {
  const { left, right, bottom, top } = edges(behind)
  // The same again further out and further down, where there's room.
  const all = [-1, 0, 1].flatMap((across) =>
    [-2, -1, 0, 1].flatMap((up) =>
      GEARS.map(([x, y, size, way]) => [x + across * 4.9, y + up * 1.95, size, way] as const),
    ),
  )
  all.forEach(([gx, gy, size, way], n) => {
    const x0 = gx - yaw * 0.3
    if (x0 + size < left || x0 - size > right || gy + size < bottom || gy - size > top) return
    const teeth = Math.round(size * 30)
    const turn = (way * time * 0.16) / size
    field(
      behind,
      METAL,
      (x, y) => {
        const far = hypot(x - x0, y - gy) / size
        if (far > 1.05) return 0
        const a = atan2(y - gy, x - x0) + turn
        if (far > 0.9 && sin(a * teeth) < 0) return 0
        tinted = n % 3
        if (far > 0.74) return much * (far > 0.94 || far < 0.79 ? 0.62 : 0.36)
        if (far < 0.24) return far < 0.1 ? 0 : much * 0.6
        const spokes = abs(sin(a * (n % 2 ? 2 : 2.5)))
        return spokes < 0.16 ? much * 0.48 : 0
      },
      [x0 - size * 1.05, x0 + size * 1.05, gy - size * 1.05, gy + size * 1.05],
    )
  })
}

/** Wires laid square, from its head outwards, with something passing along them. */
const TRACES = Array.from({ length: 50 }, (_, i) => {
  const side = i % 2 ? 1 : -1
  const of = (what: number) => chance(i, what, 111)
  const y = 1.05 - (i / 17) * 2.1 + (i > 41 ? 5.8 : 0)
  // Nothing starts inside its head.
  const from = y > 1.1 || y < -1.1 ? 0.06 : 0.45
  const points: [number, number][] = [[side * from, y]]
  let [x, v] = [from, y]
  for (let n = 0; n < 8; n++) {
    x += 0.25 + 0.45 * of(n)
    points.push([side * x, v])
    v += (of(n + 11) - 0.5) * 0.4
    points.push([side * x, v])
  }
  return points
})
const circuits: Draws = (behind, _, { time, thinking }, much) => {
  for (const [i, points] of TRACES.entries()) {
    const at = (time * (thinking ? 0.75 : 0.35) + chance(i, 9, 111) * 8) % 8
    for (let n = 1; n < points.length; n++) {
      const [[x0, y0], [x1, y1]] = [points[n - 1], points[n]]
      line(behind, [x0, y0, x1, y1], 1, much * 0.32)
      plot(behind, x1, y1, '+', 1, much * 0.45)
      const on = at - (n - 1) / 2
      if (on < 0 || on > 0.5) continue
      for (let tail = 0; tail < 4; tail++) {
        const t = max(0, on * 2 - tail * 0.07)
        plot(
          behind,
          x0 + (x1 - x0) * t,
          y0 + (y1 - y0) * t,
          tail ? '=' : '@',
          0,
          much * (1 - tail * 0.16),
        )
      }
    }
    const [x, y] = points.at(-1)!
    plot(behind, x, y, 'O', 2, much * 0.8)
  }
}

/** A fingerprint as large as a room, with a heart beating through it. */
const print: Draws = (behind, _, { time, yaw }, much) => {
  const beat = time % 1.15
  field(behind, SKIN, (x, y) => {
    const [dx, dy] = [x + yaw * 0.4, y - 0.05]
    const a = atan2(dy, dx)
    const far =
      hypot(dx * 0.92, dy * 1.05 + 0.13 * dx * dx) +
      0.07 * sin(a * 2 + 0.6) +
      0.12 * noise(dx * 1.6 + 7, dy * 1.6, 121)
    const ridge = (0.5 + 0.5 * cos(far * 42)) ** 1.6
    // Ridges end and begin.
    const broken = noise(a * 9, far * 6.5, 122) > 0.2 ? 1 : 0.15
    // Two knocks, one after the other, that spread.
    const first = (far - 0.55 - beat * 1.9) / 0.13
    const then = (far - 0.55 - (beat - 0.26) * 1.9) / 0.1
    const knock = (exp(-first * first) + 0.6 * exp(-then * then)) * exp(-beat * 0.9)
    tinted = knock > 0.25 ? 1 : far > 1.5 ? 2 : 0
    return much * ridge * broken * (0.36 * exp(-max(0, far - 1) * 0.55) + 0.55 * knock)
  })
}

/** Leaves, coming down. */
const leaves: Draws = (behind, front, { time }, much) => {
  const { left, top, wide, high } = edges(behind)
  for (let i = 0; i < filling(26, behind); i++) {
    const at = time * 0.05 * (0.7 + 0.6 * chance(i, 1, 131)) + chance(i, 2, 131)
    const turn = floor(at)
    const down = at - turn
    const swing = time * 1.1 + i
    const x = left + chance(i, 3, turn) * wide + sin(swing) * 0.13
    const near = i % 3 === 0
    const char = ')/~\\('[floor((0.5 + 0.49 * cos(swing)) * 5)]
    plot(near && abs(x) > 0.6 ? front : behind, x, top - down * high, char, 2, much * 0.9)
  }
}

/** The serpent that lies around the whole world, with its tail in its mouth. It creeps along. */
const coil: Draws = (behind, _, { time, yaw }, much) => {
  const around = edges(behind)
  const wide = max(1, around.wide / 2 - 0.24)
  const high = around.high / 2 - 0.23
  const [cx, cy] = [(around.left + around.right) / 2, (around.top + around.bottom) / 2]
  // Larger, where it goes round more.
  const large = min(1.9, max(1, high / 0.93))
  /** Where its mouth is, and its tail ends. */
  const mouth = 2.25
  field(behind, ' .:-=oO#', (x, y) => {
    const [px, py] = [x - cx + yaw * 0.12, y - cy]
    const a = atan2(py / high, px / wide)
    // How far off the middle of its body, near enough.
    const far = (hypot(px / wide, py / high) - 1) * (abs(cos(a)) * wide + abs(sin(a)) * high)
    const along = (((a - mouth) % (PI * 2)) + PI * 2) % (PI * 2)
    const stirs = 0.02 * sin(along * 5 - time * 0.7)
    const head = exp(-((along - 0.13) ** 2) / 0.012)
    const thick = large * (0.045 + 0.125 * soft((PI * 2 - along) / 2.4) + 0.075 * head)
    const off = (far - stirs) / thick
    if (abs(off) > 1) return 0
    tinted = along < 0.26 ? 0 : 1
    if (along < 0.26) return much * (0.6 + 0.3 * off)
    // Its scales, in rows that cross, and its belly on the inside.
    const at = along * 27 - time * 0.55
    if (off < -0.55) {
      tinted = 2
      return much * (at * 0.8 - floor(at * 0.8) < 0.22 ? 0.2 : 0.62)
    }
    const scale = abs(sin(at * PI * 0.5 + off * 4.2)) * abs(sin(at * PI * 0.5 - off * 4.2))
    return much * (0.16 + 0.75 * Math.sqrt(1 - off * off) * (0.3 + 0.7 * scale))
  })
  const a = mouth + 0.15
  plot(behind, cx + cos(a) * (wide + 0.07) - yaw * 0.12, cy + sin(a) * (high + 0.07), '@', 0, much)
}

/** The sea, in four rows of waves, and what the wind takes off them. */
const sea: Draws = (behind, front, { time, yaw, said }, much) => {
  const { bottom } = edges(behind)
  const many = max(4, Math.ceil((-0.55 - bottom) / 0.17))
  for (let n = 0; n < many; n++) {
    const top = (x: number) =>
      -0.52 -
      n * 0.17 +
      (0.05 + 0.014 * min(n, 6)) *
        (sin(
          x * (4.4 - min(n, 5) * 0.5) + time * (0.5 + min(n, 5) * 0.16) * (n % 2 ? -1 : 1) + n * 2,
        ) +
          0.5 * sin(x * 9.5 - time * 0.8 + n)) *
        (1 + 0.6 * said(0.2))
    // Worked out once for each column, and only where this wave is.
    const aside = yaw * (0.1 + min(n, 5) * 0.16)
    const tops = behind.xs.map((x) => top(x + aside))
    const [lowest, highest] = [tops.reduce((a, t) => min(a, t)), tops.reduce((a, t) => max(a, t))]
    field(
      n === 3 ? front : behind,
      ' .-~~≈=#',
      (x, y, column) => {
        const from = tops[column] - y
        if (from < 0 || from > 0.3) return 0
        tinted = from < 0.035 ? 0 : 2
        if (from < 0.035) return much * (n > 3 ? 0.5 : 0.45 + n * 0.14)
        const lines = 0.5 + 0.5 * sin(from * 80 + x * 5 + time)
        return much * (0.14 + 0.07 * min(n, 3) + 0.3 * lines * (1 - from / 0.3))
      },
      [-99, 99, lowest - 0.3, min(highest, -0.3)],
    )
  }
}

/** Rain, driven by the wind. */
const rain: Draws = (behind, front, { time }, much) => {
  const { left, top, wide, high } = edges(behind)
  for (let i = 0; i < filling(90, behind); i++) {
    const at = time * (0.45 + 0.25 * chance(i, 1, 141)) + chance(i, 2, 141)
    const turn = floor(at)
    const down = at - turn
    const x = left + chance(i, 3, turn) * (wide + 0.7) - down * 0.7
    const near = i % 6 === 0 && abs(x) > 0.6
    for (let n = 0; n < (near ? 3 : 2); n++)
      plot(
        near ? front : behind,
        x + n * 0.02,
        top - down * high + n * 0.036,
        '/',
        2,
        much * (near ? 0.6 : 0.4),
      )
  }
}

/** From the furthest to the nearest. */
const DRAWS: Record<keyof Scenery, Draws> = {
  hall,
  moon,
  aurora,
  eclipse,
  rays,
  print,
  net,
  rings,
  snowing,
  city,
  pines,
  trees,
  circuits,
  gears,
  wheels,
  wings,
  rain,
  coil,
  sea,
  echoes,
  shadow,
  smoke,
  halo,
  mist,
  snow,
  leaves,
  breath,
  chain,
}

/** Draws it all anew. What's behind leaves room for the face, which is in `view`. */
export function surroundings(
  behind: Layer,
  front: Layer,
  scenery: Scenery,
  now: Moment,
  { columns, part }: { columns: number; part: Uint8Array },
): void {
  for (const one of [behind, front]) {
    one.strength.fill(0)
    one.char.fill(' ')
  }
  for (const name of Object.keys(DRAWS) as (keyof Scenery)[])
    if (scenery[name] > 0.02) DRAWS[name](behind, front, now, scenery[name])
  for (let i = 0; i < part.length; i++)
    if (part[i] || part[i - 1] || part[i + 1] || part[i - columns]) behind.strength[i] = 0
}

/** In how many strengths it's drawn. */
export const STEPS = 4
/** As lines of characters, for each colour and each strength. */
export function linesOf({ columns, rows, strength, tint, char }: Layer): string[][][] {
  const made = Array.from({ length: 3 }, () =>
    Array.from({ length: STEPS }, () => Array.from({ length: rows }, () => '')),
  )
  for (let row = 0; row < rows; row++) {
    // Each line is as long as it has to be, and most have nothing in them.
    for (let column = 0, i = row * columns; column < columns; column++, i++) {
      if (strength[i] < 0.06) continue
      const lines = made[tint[i]][min(STEPS - 1, floor(strength[i] * STEPS))]
      lines[row] = lines[row].padEnd(column) + char[i]
    }
  }
  return made
}

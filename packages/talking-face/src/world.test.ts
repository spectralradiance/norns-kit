import { expect, test } from 'vitest'
import { type Kind, heads } from './heads.ts'
import { look, picture } from './light.ts'
import { lookAt, type Look, looks, others } from './looks.ts'
import { CLOSED } from './mouth.ts'
import { layer, linesOf, type Moment, surroundings } from './world.ts'

const ALL: [string, Kind, Look][] = [
  ['the angel', 'angel', lookAt(4)],
  ...Object.entries(looks).map(([name, its]): [string, Kind, Look] => [name, 'angel', its]),
  ...Object.entries(others).map(([name, its]): [string, Kind, Look] => [name, name as Kind, its]),
]
const [columns, rows] = [110, 40]

function at(kind: Kind, its: Look, more: Partial<Moment> = {}) {
  const view = picture(columns, rows)
  const { yaw } = heads[kind]
  const pose = { ...CLOSED, yaw, pitch: 0, roll: 0, eyes: 1, lookX: 0, lookY: 0, look: its }
  look(view, heads[kind], pose, 1.7)
  const behind = layer(columns, rows, 1.7)
  const front = layer(columns, rows, 1.7)
  const moment = { time: 20, yaw, said: () => 0, seen: () => view.part, thinking: false, ...more }
  surroundings(behind, front, its.scenery, moment, view)
  return { view, behind, front }
}
const sum = (all: Float32Array) => all.reduce((a, b) => a + b, 0) / all.length

test.each(ALL)('%s is somewhere, and leaves room for the face', (_, kind, its) => {
  const { view, behind, front } = at(kind, its)
  expect(behind.strength.every((s) => s >= 0 && s <= 1)).toBe(true)
  expect(front.strength.every((s) => s >= 0 && s <= 1)).toBe(true)
  expect(sum(behind.strength)).toBeGreaterThan(0.01)
  expect(behind.strength.every((s, i) => !s || !view.part[i])).toBe(true)
  // Little is over the face.
  const over = front.strength.filter((s, i) => s > 0.3 && view.part[i])
  expect(over.length).toBeLessThan(view.part.filter(Boolean).length * 0.2)
})

test('no two are in the same place', () => {
  const drawn = ALL.map(([, kind, its]) => at(kind, its).behind.char.join(''))
  expect(new Set(drawn).size).toBe(ALL.length)
})

test.each(ALL)('%s never flashes, whatever it says', (_, kind, its) => {
  let was: number | undefined
  for (let time = 20; time < 24; time += 1 / 13) {
    const said = (ago: number) => Math.max(0, Math.sin((time - ago) * 9))
    const { behind, front } = at(kind, its, { time, said })
    const bright = sum(behind.strength) + sum(front.strength)
    if (was !== undefined) expect(Math.abs(bright - was)).toBeLessThan(0.02)
    was = bright
  }
})

test('the sound of its voice spreads from it', () => {
  const quiet = sum(at('angel', looks.signal).behind.strength)
  const loud = sum(at('angel', looks.signal, { said: () => 0.8 }).behind.strength)
  expect(loud).toBeGreaterThan(quiet * 1.3)
})

test('each place is in one line, with its own character', () => {
  const on = layer(6, 2, 1.7)
  on.strength.set([0.9, 0, 0.1], 7)
  on.tint[9] = 2
  on.char[7] = '#'
  on.char[9] = '.'
  const lines = linesOf(on)
  expect(lines[0][3][1]).toBe(' #')
  expect(lines[2][0][1]).toBe('   .')
  expect(lines.flat(2).join('').trim()).toHaveLength(5)
})

test.each(ALL)('%s fills a large place, to its edges', (_, kind, its) => {
  const { yaw } = heads[kind]
  const part = new Uint8Array(170 * 100)
  // Three times as wide as a head's own, and with most of it below.
  const place = { x: -4.2, y: 1.6, across: 0.05, down: 0.05 }
  const behind = layer(170, 100, 1.7, place)
  const front = layer(170, 100, 1.7, place)
  const moment = { time: 20, yaw, said: () => 0.3, seen: () => part, thinking: false }
  surroundings(behind, front, its.scenery, moment, { columns: 170, part })
  const there = (from: number, to: number) => {
    let n = 0
    for (let row = 0; row < 100; row++)
      for (let column = from; column < to; column++) if (behind.strength[row * 170 + column]) n++
    return n
  }
  expect(there(0, 30)).toBeGreaterThan(40)
  expect(there(140, 170)).toBeGreaterThan(40)
})

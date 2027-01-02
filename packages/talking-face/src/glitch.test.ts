import { expect, test } from 'vitest'
import { disturb } from './glitch.ts'
import { HEADS, heads, Part, type Pose } from './heads.ts'
import { look, picture } from './light.ts'
import { CLOSED } from './mouth.ts'

const seen = (kind: (typeof HEADS)[number], more: Partial<Pose> = {}) => {
  const head = heads[kind]
  const into = picture(60, 36)
  const pose = { ...CLOSED, yaw: head.yaw, pitch: head.pitch, roll: 0, eyes: 1, lookX: 0, lookY: 0 }
  look(into, head, { ...pose, ...more }, 1.7)
  return into
}
const count = (part: Uint8Array, ...which: number[]) =>
  part.reduce((n, p) => n + (which.includes(p) ? 1 : 0), 0)
const inside = [Part.dark, Part.teeth, Part.eye]
const still = { time: 3, glitch: 0, lightInk: true, thinking: false }

test.each(HEADS)('%s has a face that opens its mouth and shuts its eyes', (kind) => {
  const shut = seen(kind)
  expect(shut.light.every((l) => l >= 0 && l <= 1)).toBe(true)
  expect(count(shut.part, Part.skin)).toBeGreaterThan(300)
  expect(count(shut.part, Part.none)).toBeGreaterThan(300)
  // Its eyes.
  expect(count(shut.part, Part.eye)).toBeGreaterThan(count(seen(kind, { eyes: 0 }).part, Part.eye))
  // The robot's mouth is lights, and the others' is a way in.
  const which = kind === 'robot' ? [Part.eye] : inside
  expect(count(seen(kind, { open: 1 }).part, ...which)).toBeGreaterThan(
    count(shut.part, ...which) + 5,
  )
})

test('without a glitch nothing moves or strays, whenever it is', () => {
  const head = seen('wolf')
  const made = disturb(head, still)
  expect(made.strays).toEqual([])
  expect(made.slip.every((by) => by === 0)).toBe(true)
  expect(disturb(head, { ...still, time: 80.3, thinking: true })).toEqual(made)
})

test('a glitch moves rows aside now and then, and for a moment', () => {
  const head = seen('human')
  const times = Array.from({ length: 600 }, (_, i) => i / 20)
  const slipped = times.filter((time) =>
    disturb(head, { ...still, time, glitch: 1 }).slip.some((by) => by !== 0),
  )
  expect(slipped.length).toBeGreaterThan(10)
  expect(slipped.length).toBeLessThan(150)
})

test('each place has one character at most, and every line is as long', () => {
  const made = disturb(seen('robot'), { ...still, glitch: 1 })
  for (const [row, eyes] of made.accent.entries()) {
    const lines = [eyes, ...made.ink.map((layer) => layer[row])]
    expect(new Set(lines.map((line) => line.length))).toEqual(new Set([60]))
    for (let i = 0; i < 60; i++)
      expect(lines.filter((line) => line[i] !== ' ').length).toBeLessThan(2)
  }
})

test('dark ink is thickest where the head is darkest', () => {
  const head = seen('human')
  const strongest = (lightInk: boolean) => disturb(head, { ...still, lightInk }).ink[3].join('')
  const lit = (ink: string) => {
    const at = [...ink].flatMap((char, i) => (char === ' ' ? [] : [head.light[i]]))
    return at.reduce((a, b) => a + b, 0) / at.length
  }
  expect(lit(strongest(true))).toBeGreaterThan(0.7)
  expect(lit(strongest(false))).toBeLessThan(0.3)
})

test('light runs down the angel, and stays still with its clock', () => {
  const head = seen('angel')
  const at = (flow: number) => disturb(head, { ...still, flow })
  expect(at(1)).toEqual(at(1))
  expect(at(1).ink).not.toEqual(at(1.5).ink)
  const first = at(1).strays.length
  expect(first).toBeGreaterThan(0)
  expect(first).toBeLessThan(60)
})

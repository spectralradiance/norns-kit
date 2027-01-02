import { expect, test } from 'vitest'
import { floating } from './depth.ts'
import { EACH, lookAt, LOOKS, looks } from './looks.ts'

test('each look comes in turn, and then the first again', () => {
  const nearest = (time: number) => {
    const now = lookAt(time)
    const far = (name: (typeof LOOKS)[number]) =>
      Math.abs(now.lock - looks[name].lock) +
      Math.abs(now.points - looks[name].points) +
      Math.abs(now.dead - looks[name].dead)
    return LOOKS.toSorted((a, b) => far(a) - far(b))[0]
  }
  expect([0, 1, 2, 3].map((turn) => nearest(turn * EACH + 5))).toEqual([
    'code',
    'shell',
    'signal',
    'code',
  ])
})

test('it has a look from before it began', () => {
  expect(lookAt(-0.01)).toEqual(lookAt(0))
})

test('it changes all the time, and never with a jump', () => {
  let was = lookAt(0)
  for (let time = 0.04; time < EACH * 5; time += 0.04) {
    const now = lookAt(time)
    expect(now).not.toEqual(was)
    for (const key of [
      'width',
      'eyes',
      'fringe',
      'lock',
      'points',
      'dead',
      'long',
      'solid',
      'echo',
    ] as const)
      expect(Math.abs(now[key] - was[key])).toBeLessThan(0.01)
    now.colors.forEach(([hue], i) => expect(Math.abs(hue - was.colors[i][0])).toBeLessThan(2.5))
    was = now
  }
})

test('what floats is behind and in front, never solid, and fades in and out', () => {
  let was = floating(0, 1.9, 0.2, looks.code)
  expect(was.some(({ z }) => z < 0) && was.some(({ z }) => z > 0)).toBe(true)
  for (let time = 0.04; time < 60; time += 0.04) {
    const now = floating(time, 1.9, 0.2, looks.code)
    const all = now.map(({ opacity }) => opacity)
    expect(Math.min(...all)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...all)).toBeLessThan(0.9)
    // Going round, it's fainter behind the head than in front, and passes to that at its side.
    const steps = all.map((opacity, i) => (i % 3 ? Math.abs(opacity - was[i].opacity) : 0))
    expect(Math.max(...steps)).toBeLessThan(0.06)
    was = now
  }
})

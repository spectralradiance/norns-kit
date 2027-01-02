import { expect, test } from 'vitest'
import { createSigns, how, inked, ITS } from './signs.ts'

const TIMES = Array.from({ length: 1200 }, (_, i) => i / 10)

test('signs come with what is said with force, and otherwise seldom', () => {
  const count = (force: (time: number) => number, much = 0.8) => {
    const signs = createSigns()
    const since = new Set<number>()
    for (const time of TIMES)
      for (const one of signs.at(time, 'hel', force(time), much)) since.add(one.since)
    return since.size
  }
  const calm = count(() => 0)
  expect(calm).toBeGreaterThan(1)
  expect(calm).toBeLessThan(12)
  expect(count((time) => (time % 6 < 0.5 ? 0.9 : 0))).toBeGreaterThan(calm * 1.5)
  // One word held for long is still one word.
  expect(count(() => 0.9)).toBeLessThan(12)
  expect(count(() => 0.9, 0)).toBe(0)
})

test.each(Object.keys(ITS))('the signs of %s come and go without a flash', (who) => {
  const signs = createSigns()
  let was = new Map<number, number>()
  for (let time = 0; time < 90; time += 0.05) {
    const now = new Map<number, number>()
    for (const one of signs.at(time, who, time % 5 < 0.4 ? 1 : 0, 0.8)) {
      const { strength } = how(one, time)
      expect(Math.abs(strength - (was.get(one.since) ?? 0))).toBeLessThan(0.1)
      now.set(one.since, strength)
      expect(one.strokes.flat().every((n) => Math.abs(n) < 1.35)).toBe(true)
    }
    expect(now.size).toBeLessThan(3)
    for (const [since, strength] of was) if (!now.has(since)) expect(strength).toBeLessThan(0.1)
    was = now
  }
})

test('a sign is drawn stroke by stroke', () => {
  const line = [[0, -1, 0, 1]] as const
  expect(inked(line, 1, 0, 0.9, 0.1)).toBe(1)
  expect(inked(line, 0.5, 0, 0.9, 0.1)).toBe(0)
  expect(inked(line, 1, 0.5, 0, 0.1)).toBe(0)
})

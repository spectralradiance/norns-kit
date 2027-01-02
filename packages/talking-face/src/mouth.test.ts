import { expect, test } from 'vitest'
import { CLOSED, loudness, mouthFor, toward } from './mouth.ts'

const RATE = 24_000
/** A sound with these resonances, each in Hz and decibels. */
function sound(...peaks: [hz: number, level: number][]) {
  return new Float32Array(512).map((_, i) => {
    const hz = (i * RATE) / 1024
    return Math.max(-120, ...peaks.map(([at, level]) => level - Math.abs(hz - at) / 12))
  })
}
const shape = (...peaks: [number, number][]) => {
  const spectrum = sound(...peaks)
  return mouthFor(spectrum, RATE, loudness(spectrum))
}
// Where the resonances of these vowels are in most voices.
const ah = shape([750, -25], [1150, -28])
const ee = shape([290, -25], [2300, -42])
const oo = shape([310, -25], [850, -38])
const ess = shape([6500, -35])

test('"ah" opens the mouth widest', () => {
  expect(ah.open).toBeGreaterThan(ee.open + 0.2)
  expect(ah.open).toBeGreaterThan(oo.open + 0.2)
})
test('"ee" spreads the lips and "oo" rounds them', () => {
  expect(ee.wide).toBeGreaterThan(0.3)
  expect(oo.wide).toBeLessThan(-0.1)
})
test('"s" shows the teeth, with the mouth almost shut', () => {
  expect(ess.teeth).toBeGreaterThan(0.8)
  expect(ess.open).toBeLessThan(0.3)
  expect([ah.teeth, ee.teeth, oo.teeth]).toEqual([0, 0, 0])
})
test('what is far quieter than the voice leaves the mouth shut', () => {
  expect(mouthFor(sound([750, -80]), RATE, -20)).toEqual(CLOSED)
  expect(mouthFor(new Float32Array(512).fill(-Infinity), RATE, -45)).toEqual(CLOSED)
})
test('the lips open faster than they close, and get there', () => {
  const opening = toward(CLOSED, ah, 0.03).open / ah.open
  const closing = 1 - toward(ah, CLOSED, 0.03).open / ah.open
  expect(opening).toBeGreaterThan(closing)
  expect(toward(CLOSED, ah, 1).open).toBeCloseTo(ah.open)
})

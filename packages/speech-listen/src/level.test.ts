import { expect, it } from 'vitest'
import { level } from './level.ts'
import { RATE } from './turnDetector.ts'

const tone = (seconds: number, loud: number) =>
  Float32Array.from({ length: seconds * RATE }, (_, i) => loud * Math.sin(i * 0.1))
const join = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((part) => [...part]))
const loudest = (samples: Float32Array) => samples.reduce((a, b) => Math.max(a, Math.abs(b)), 0)

it('raises words that are said softly, and not the silence between', () => {
  const made = level(join(tone(1, 0.3), tone(1, 0.0005), tone(1, 0.02), tone(1, 0.0005)))
  const at = (second: number) =>
    loudest(made.subarray((second + 0.4) * RATE, (second + 0.6) * RATE))
  expect(at(2) / at(0)).toBeGreaterThan(0.4)
  expect(at(1) / at(0)).toBeLessThan(0.05)
})

it('leaves next to nothing, and silence, as they are', () => {
  expect(level(new Float32Array(0))).toHaveLength(0)
  expect(loudest(level(new Float32Array(RATE)))).toBe(0)
})

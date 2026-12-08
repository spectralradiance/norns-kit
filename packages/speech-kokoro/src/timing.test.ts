import { describe, expect, it } from 'vitest'

import { wordTimes } from './timing.ts'

const RATE = 24000

/** Audio made of quiet and sound: [seconds, loud?] in turn. */
function audio(...parts: [number, boolean][]): Float32Array {
  const out: number[] = []
  for (const [seconds, loud] of parts)
    for (let i = 0; i < seconds * RATE; i++) out.push(loud ? 0.3 * Math.sin(i / 5) : 0)
  return Float32Array.from(out)
}

const at = (text: string, samples: Float32Array) =>
  Object.fromEntries(
    wordTimes(text, samples, RATE, 'en').map((w) => [text.slice(w.start, w.end), w.at]),
  )

describe('wordTimes', () => {
  it('matches phrases to the sound between pauses', () => {
    const times = at(
      'One two, three four.',
      audio([0.1, false], [0.6, true], [0.25, false], [0.6, true], [0.1, false]),
    )
    expect(times.One).toBeCloseTo(0.1, 1)
    expect(times.three).toBeCloseTo(0.95, 1)
    // Within a phrase, by how long each word is to say.
    expect(times.two).toBeGreaterThan(0.3)
    expect(times.two).toBeLessThan(0.5)
    expect(times.four).toBeGreaterThan(times.three)
  })

  it('spreads the words over the sound when the pauses do not match the text', () => {
    const times = at('One two, three four.', audio([0.1, false], [1.2, true], [0.1, false]))
    expect(times.One).toBeCloseTo(0.1, 1)
    expect(Object.values(times)).toEqual([...Object.values(times)].sort((a, b) => a - b))
    expect(times.four).toBeLessThan(1.3)
  })

  it('pins a break to the pause near where it should be, not the longest one', () => {
    // A short pause at the comma, then a long one later that no punctuation explains.
    const times = at(
      'One two, three four five six seven eight.',
      audio([0.1, false], [0.5, true], [0.12, false], [1.0, true], [0.4, false], [0.9, true]),
    )
    expect(times.three).toBeCloseTo(0.72, 1)
    expect(times.eight).toBeGreaterThan(times.seven)
  })

  it('gives short capital words time to spell out', () => {
    const times = at('The HTML page.', audio([1, true]))
    expect(times.page - times.HTML).toBeGreaterThan(times.HTML - times.The)
  })

  it('is empty without words or sound', () => {
    expect(wordTimes('…', audio([0.5, true]), RATE)).toEqual([])
    expect(wordTimes('Hello.', new Float32Array(), RATE)).toEqual([])
  })
})

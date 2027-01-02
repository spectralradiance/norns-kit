import { expect, it } from 'vitest'
import { Live } from './live.ts'
import { RATE } from './turnDetector.ts'

/** Someone who says a word each second, written down as it was said. */
const listener = () => {
  let clock = 0
  const live = new Live(() => clock)
  const looks: number[] = []
  return {
    live,
    looks,
    at(seconds: number) {
      clock = seconds * 1000
      return live.next(
        (from) => new Float32Array(seconds * RATE - from),
        (said) => {
          looks.push(said.length / RATE)
          const last = Math.round(seconds)
          const words = Math.round(said.length / RATE)
          return Promise.resolve(
            Array.from({ length: words }, (_, i) => ` w${last - words + i + 1}`).join(''),
          )
        },
      )
    },
  }
}
const upTo = (n: number) => Array.from({ length: n }, (_, i) => `w${i + 1}`).join(' ')

it('gives the words so far, when there are more of them', async () => {
  const { at } = listener()
  expect(await at(1)).toBe('w1')
  expect(await at(1.2)).toBe(undefined)
  expect(await at(3)).toBe(upTo(3))
})

it('doesn’t do all of a long turn again each time, and loses none of it', async () => {
  const { at, live, looks } = listener()
  for (let s = 1; s <= 10; s++) await at(s)
  live.paused(upTo(10), 10 * RATE)
  for (let s = 11; s <= 70; s++) expect(await at(s)).toBe(upTo(s))
  expect(Math.max(...looks)).toBeLessThan(27)
})

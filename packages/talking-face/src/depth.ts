// What floats around a face made of light: faint symbols far behind it, and bright ones in front,
// hardly larger than what it's made of itself, so that they belong together; some going round its head from one to the other.

import { chance } from './glitch.ts'
import type { Look } from './looks.ts'

export interface Floating {
  symbol: string
  /** From the middle of the face, where 1 is half the picture's height. y goes down. */
  x: number
  y: number
  /** Below 0 is behind the face. */
  z: number
  /** For a character of the face. */
  size: number
  opacity: number
  /** Which of the colours it has. */
  tint: number
  /** A rune, which is always of metal. See `METALS`. */
  rune: boolean
}

/** Runes, kana, signs of circuits and sums, plain shapes, and letters. */
export const SYMBOLS = [
  [...'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛒᛖᛗᛚᛜᛞ'],
  [...'アイウエオカキクケコサシスセソタナニヌネハヒフホマミムメモヤユラリルレロワン'],
  [...'0123456789'],
  [...'∴∵∞≈≠∂∑√∫◇○△□◎⌁+×'],
  [...'aghqßøðþæñçéжщюяλωξψאבשעمنهयकमあ한글字人'],
]
export const TINTS = 5
/** Sizes are kept to these, since a font takes a while to change. */
export const SIZES = [1, 1.2, 1.4]
const MANY = 150

const soft = (n: number) => {
  const t = Math.min(1, Math.max(0, n))
  return t * t * (3 - 2 * t)
}

/**
 * All of them at a moment, `aspect` being the picture's width for its height. They move aside as the
 * head turns by `yaw`, those in front one way and those behind the other, which is what gives depth.
 */
export function floating(time: number, aspect: number, yaw: number, look: Look): Floating[] {
  const all: Floating[] = []
  const sum = look.symbols.reduce((a, b) => a + b)
  const symbol = (i: number, turn: number) => {
    let at = chance(i, turn, 6) * sum
    let which = 0
    while (which < SYMBOLS.length - 1 && at > look.symbols[which]) at -= look.symbols[which++]
    const kind = SYMBOLS[which]
    return { symbol: kind[Math.floor(chance(i, turn, 5) * kind.length)], rune: which === 0 }
  }
  for (let i = 0; i < MANY; i++) {
    const of = (what: number) => chance(i, what, 23)
    let x: number
    let y: number
    let z: number
    let there = 1
    if (i % 3 === 0) {
      // Round the head, at a tilt.
      const angle = of(1) * Math.PI * 2 + time * (0.12 + 0.2 * of(2)) * (of(3) < 0.3 ? -1 : 1)
      const far = 0.95 + 0.6 * of(4)
      x = Math.sin(angle) * far
      z = Math.cos(angle) * far
      y = (of(5) - 0.5) * 1.5 + Math.sin(angle + 1) * 0.16
    } else {
      // Up, or down, or along a wave, and then again somewhere else.
      const lasts = 9 + 14 * of(1)
      const at = time / lasts + of(2)
      const turn = Math.floor(at)
      const life = at - turn
      const from = (what: number) => chance(i, what, turn + 31)
      z = i % 3 === 1 ? -0.5 - 1.3 * from(1) : 0.3 + 1.1 * from(1)
      x = (from(2) - 0.5) * 2 * aspect
      y = (from(3) - 0.5) * 1.5
      const way = from(4)
      if (way < 0.45) y += (0.5 - life) * 0.9
      else if (way < 0.65) y += (life - 0.5) * 1.3
      else {
        x += (life - 0.5) * 0.9
        y += Math.sin(life * 9 + i) * 0.09
      }
      there = soft(life * 5) * soft((1 - life) * 5)
    }
    x += yaw * z * 0.35
    // Fainter at the picture's edges, and over the face, which they mustn't hide.
    const edge = soft((aspect - Math.abs(x)) * 4) * soft((1 - Math.abs(y)) * 5)
    const over = z > 0 ? 0.25 + 0.75 * soft(Math.hypot(x, y) * 1.6 - 0.5) : 1
    const near = z > 0 ? 0.45 + 0.4 * of(6) : 0.2 + 0.26 * of(6)
    const step = of(7) < 0.7 ? 0 : of(7) < 0.92 ? 1 : 2
    all.push({
      ...symbol(i, Math.floor(time / 2.6 + of(8))),
      x,
      y,
      z,
      size: SIZES[step],
      opacity: near * there * edge * over * (i % 3 ? look.drifting : look.circling),
      tint: Math.floor(of(9) * TINTS),
    })
  }
  return all
}

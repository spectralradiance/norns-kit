// People's heads: one mesh, and where each of its points is for each of them. So one can become
// another, and all of them speak and blink the same way.
import { people } from './people.data.ts'
import { bytes, numbers } from './unpack.ts'
import type { Move, Solid } from './clay.ts'

export type Person = 'angel' | 'hel' | 'code' | 'shell' | 'signal' | 'human'
export const PEOPLE: readonly Person[] = ['angel', 'hel', 'code', 'shell', 'signal', 'human']

export interface Folk {
  faces: Record<Person, Float32Array>
  solid: Solid
  /** Her cheek and the eye above it, where they are gone. */
  gone: Float32Array
}

export function folk(): Folk {
  const first = numbers(new Int16Array(bytes(people.first).buffer), 8192)
  const faces = { angel: first } as Record<Person, Float32Array>
  for (const [name, text] of Object.entries(people.others)) {
    const by = numbers(new Int16Array(bytes(text).buffer), 8192)
    faces[name as Person] = by.map((n, i) => n + first[i])
  }
  const part = Float32Array.from(bytes(people.parts))
  const moves: Partial<Record<Move, Float32Array>> = {}
  for (const [name, text] of Object.entries(people.moves))
    moves[name as Move] = numbers(new Int8Array(bytes(text).buffer), 250)
  const gone = new Float32Array(first.length)
  const hers = faces.hel
  // Half of her is alive, and young: another face, with its eye where hers is.
  const eyeOf = (face: Float32Array) => {
    const sum = [0, 0, 0, 0]
    for (let i = 0; i < face.length; i += 3)
      if (part[i / 3] === 2 && face[i] < 0) {
        for (const n of [0, 1, 2]) sum[n] += face[i + n]
        sum[3]++
      }
    return sum.slice(0, 3).map((n) => n / sum[3])
  }
  const young = first.map((n, i) => n * 0.35 + faces.code[i] * 0.65)
  const [from, to] = [eyeOf(young), eyeOf(hers)]
  for (let i = 0; i < hers.length; i += 3) {
    const t = Math.min(1, Math.max(0, 0.5 - hers[i] / 0.14))
    const much = t * t * (3 - 2 * t)
    for (const n of [0, 1, 2])
      hers[i + n] += (young[i + n] + (to[n] - from[n]) * (n ? 1 : much) - hers[i + n]) * much
  }
  const hollow = (at: number[], size: number, deep: number) => {
    for (let i = 0; i < hers.length; i += 3) {
      if (part[i / 3] !== 1 || hers[i] < 0) continue
      const far = Math.hypot(hers[i] - at[0], hers[i + 1] - at[1], hers[i + 2] - at[2]) / size
      if (far >= 1) continue
      const by = deep * (1 - far * far) ** 2
      gone[i] -= by * 0.45
      gone[i + 2] -= by
    }
  }
  hollow([0.36, -0.27, 0.42], 0.26, 0.16)
  hollow([0.25, 0.06, 0.52], 0.2, 0.14)
  return {
    faces,
    solid: {
      position: first,
      part,
      corners: [...new Uint16Array(bytes(people.corners).buffer)],
      same: first,
      creased: true,
      moves,
    },
    gone,
  }
}

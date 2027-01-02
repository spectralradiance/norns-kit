import { expect, test } from 'vitest'
import { Part } from './heads.ts'
import { picture } from './light.ts'
import { automaton, crown, fenrir, jormungandr } from './shapes/beasts.ts'
import type { Solid } from './shapes/clay.ts'
import { bustOf, DRAWN, faceOf, hairOf as drawnHairOf, WORN } from './shapes/drawn.ts'
import { hairOf } from './shapes/hair.ts'
import { folk, PEOPLE } from './shapes/people.ts'
import { gather } from './solid.ts'

const sound = ({ position, part, corners }: Solid) => {
  expect(position.every((n) => Number.isFinite(n) && Math.abs(n) < 3)).toBe(true)
  expect(position).toHaveLength(part.length * 3)
  expect(corners.length % 3).toBe(0)
  expect(corners.every((i) => i >= 0 && i < part.length)).toBe(true)
}

test.each([
  ['Fenrir', fenrir],
  ['Jörmungandr', jormungandr],
  ['the robot', automaton],
])('%s is whole, and its jaw goes down', (_, make) => {
  const solid = make()
  sound(solid)
  const ys = [...solid.moves.open!].filter((_, i) => i % 3 === 1)
  expect(Math.min(...ys)).toBeLessThan(-0.1)
  expect(Math.max(...ys)).toBeLessThan(0.2)
  // Most of it stays where it is.
  expect(ys.filter((y) => y === 0).length).toBeGreaterThan(ys.length / 3)
  expect(solid.part).toContain(Part.eye === 2 && make === automaton ? Part.dark : Part.eye)
})

test('people are unlike each other, and all of them have the same mesh', () => {
  const { faces, solid } = folk()
  sound(solid)
  for (const a of PEOPLE)
    for (const b of PEOPLE) {
      if (a === b) continue
      let far = 0
      faces[a].forEach((n, i) => (far = Math.max(far, Math.abs(n - faces[b][i]))))
      expect(far).toBeGreaterThan(0.06)
    }
  // An open mouth is the same on both sides.
  let [left, right] = [0, 0]
  solid.part.forEach((_, i) => {
    const [x, by] = [faces.angel[i * 3], solid.moves.open![i * 3 + 1]]
    if (x > 0.001) left += by
    if (x < -0.001) right += by
  })
  expect(left).toBeLessThan(-5)
  expect(Math.abs(left - right)).toBeLessThan(0.5)
})

test('hair is different for each, and keeps off the face', () => {
  const all = PEOPLE.map((who) => {
    const hair = hairOf(who, Part.hair)
    sound(hair)
    let over = 0
    hair.part.forEach((_, i) => {
      const [x, y, z] = hair.position.subarray(i * 3, i * 3 + 3)
      if (z > 0.3 && Math.abs(x) < 0.3 && y < 0.12 && y > -0.7) over++
    })
    expect(over / hair.part.length).toBeLessThan(0.01)
    return hair.part.length
  })
  expect(new Set(all).size).toBe(PEOPLE.length)
  sound(crown())
})

test('small things are not lost among what is around them', () => {
  const into = picture(2, 1)
  const seen = new Uint8Array(6 * 3 * 4)
  const put = (x: number, y: number, made: number) =>
    seen.set([204, Math.round((made / 16) * 255), 128, 128], (y * 6 + x) * 4)
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) put(x, y, x < 2 ? Part.skin : Part.eye)
  for (let y = 0; y < 2; y++) put(2, y, Part.eye)
  gather(into, seen)
  expect(into.part[0]).toBe(Part.eye)
  expect(into.light[0]).toBeCloseTo(0.8)
  expect(into.part[1]).toBe(Part.none)
  expect(into.light[1]).toBe(0)
})

test('those who were first drawn have large eyes, faces of their own, and hair that leaves them free', () => {
  const faces = DRAWN.map(faceOf)
  for (const [n, who] of DRAWN.entries()) {
    const face = faces[n]
    for (const solid of [face, drawnHairOf(who), bustOf(who), WORN[who]?.()])
      if (solid) sound(solid)
    const eye = [...face.part.keys()].filter((i) => face.part[i] === Part.eye)
    const xs = eye.map((i) => face.position[i * 3]).filter((x) => x > 0)
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.2)
    // Between the eyes and the chin there's no hair.
    const hair = drawnHairOf(who).position
    for (let i = 0; i < hair.length; i += 3)
      if (hair[i + 2] > 0.4 && Math.abs(hair[i]) < 0.25) expect(hair[i + 1]).toBeGreaterThan(-0.1)
    for (const other of faces.slice(0, n)) expect(face.position).not.toEqual(other.position)
  }
})

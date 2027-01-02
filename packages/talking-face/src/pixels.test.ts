import { expect, it } from 'vitest'
import { Part } from './heads.ts'
import { picture } from './light.ts'
import { looks } from './looks.ts'
import { rgbOf, shadeAt, shadesOf, squares } from './pixels.ts'

const colours = (made: Uint8ClampedArray) =>
  new Set(
    Array.from({ length: made.length / 4 }, (_, i) => made.slice(i * 4, i * 4 + 4).join()).filter(
      (c) => !c.endsWith(',0'),
    ),
  )
const at = { look: looks.signal, flow: 0, time: 0, ghosts: [], person: true }

it('knows its colours', () => {
  expect(rgbOf([0, 100, 50])).toEqual([255, 0, 0])
  expect(rgbOf([240, 100, 50])).toEqual([0, 0, 255])
  expect(rgbOf([-120, 100, 50])).toEqual([0, 0, 255])
})

it('has few shades, each lighter than the one before', () => {
  const light = shadesOf([20, 60, 60]).map(([r, g, b]) => r * 0.3 + g * 0.59 + b * 0.11)
  expect(light).toEqual(light.toSorted((a, b) => a - b))
  expect([shadeAt(-1, 0, 0), shadeAt(2, 3, 3)]).toEqual([0, 4])
})

it('draws a head in few colours, with a line round it and nothing elsewhere', () => {
  const view = picture(20, 20)
  for (let row = 5; row < 12; row++)
    for (let column = 5; column < 12; column++) {
      view.part[row * 20 + column] = Part.skin
      view.light[row * 20 + column] = (column - 5) / 7
    }
  const made = squares(view, { slip: new Float32Array(20) }, at)
  expect(colours(made).size).toBeLessThan(22)
  const solid = (row: number, column: number) => made[(row * 20 + column) * 4 + 3]
  expect([solid(8, 8), solid(8, 4), solid(4, 8), solid(8, 3), solid(0, 0)]).toEqual([
    255, 255, 255, 0, 0,
  ])
})

it('moves a row that slips aside by whole squares, and not round to the other side', () => {
  const view = picture(12, 12)
  view.part[5 * 12 + 5] = Part.skin
  view.part[5 * 12 + 11] = Part.skin
  const slip = new Float32Array(12)
  slip[5] = 2.3
  const made = squares(view, { slip }, at)
  expect(made[(5 * 12 + 7) * 4 + 3]).toBe(255)
  expect(made[(6 * 12 + 0) * 4 + 3]).toBe(0)
})

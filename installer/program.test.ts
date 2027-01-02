import { Data } from 'resedit'
import { expect, it } from 'vitest'
import { iconFile } from './program.ts'

it('makes an icon with a picture for each size', async () => {
  const square =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>'
  const { icons } = Data.IconFile.from(await iconFile(Buffer.from(square)))
  expect(icons.map((i) => i.width || 256)).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256])
})

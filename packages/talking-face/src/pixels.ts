import type { Frame } from './glitch.ts'
import { Part } from './heads.ts'
import type { Picture } from './light.ts'
import type { Color, Look } from './looks.ts'
import type { Floating } from './depth.ts'

/** How many squares high it is by default. */
export const SQUARES = 72
const SHADES = 5
/** How light each shade is of its colour, and how far its hue leans to that of a shadow. */
const DEPTHS = [0.2, 0.42, 0.68, 0.92, 1.18]
const LEANS = [0.3, 0.18, 0.06, 0, -0.04]
const SHADOW = 262
/** The order in which a pattern of four by four fills up, from 0 to 1. */
export const PATTERN = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (n) => (n + 0.5) / 16,
)

type Rgb = readonly [number, number, number]
export function rgbOf([hue, saturation, lightness]: Color | readonly number[]): Rgb {
  const [s, l] = [Math.min(100, saturation) / 100, Math.min(97, Math.max(0, lightness)) / 100]
  const of = (n: number) => {
    const k = (((n + hue / 30) % 12) + 12) % 12
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return [of(0), of(8), of(4)]
}

/** A colour from its darkest shade to its lightest. */
export function shadesOf([hue, saturation, lightness]: readonly number[], by = 1): Rgb[] {
  const aside = ((SHADOW - hue + 540) % 360) - 180
  return DEPTHS.map((depth, i) =>
    rgbOf([hue + aside * LEANS[i], saturation * 0.9, lightness * depth * by]),
  )
}

/** Which shade a square has. Between two, they alternate in a pattern. */
export const shadeAt = (light: number, column: number, row: number) => {
  const at = Math.max(0, Math.min(1, light)) * (SHADES - 1)
  return Math.min(
    SHADES - 1,
    Math.floor(at + 0.5 + (PATTERN[(row & 3) * 4 + (column & 3)] - 0.5) * 0.42),
  )
}

/** The head in squares, each of them four numbers: red, green, blue and how solid it is. */
export function squares(
  { columns, rows, part, light, round, down }: Picture,
  { slip }: Pick<Frame, 'slip'>,
  {
    look,
    known,
    flow,
    thinking,
    time,
    ghosts,
    person,
  }: {
    look: Look
    /** Their own hair and skin, for those who have them. */
    known?: { hair: Color; skin: Color; lips: Color }
    flow: number
    thinking?: boolean
    time: number
    ghosts: readonly Rgb[]
    person: boolean
  },
): Uint8ClampedArray<ArrayBuffer> {
  const into = new Uint8ClampedArray(columns * rows * 4)
  const put = (column: number, row: number, [r, g, b]: Rgb, solid = 255) => {
    if (column < 0 || column >= columns) return
    const i = (row * columns + column) * 4
    into[i] = r
    into[i + 1] = g
    into[i + 2] = b
    into[i + 3] = solid
  }
  const hue = look.colors[0][0]
  const own = look.colors.map((color) => shadesOf(known?.skin ?? color))
  const hair = look.colors.map((color) =>
    known ? shadesOf(known.hair, 0.94) : shadesOf(color, 0.72 - 0.25 * look.dark),
  )
  const living = [
    [256, 36, 74],
    [238, 38, 68],
    [222, 36, 60],
    [258, 38, 50],
  ].map((color) => shadesOf(color))
  const bone = shadesOf([hue, 16, 84])
  const teeth = shadesOf([48, 14, 84])
  const eye = shadesOf([look.light[0], look.light[1], Math.max(62, look.light[2])])
  const lips = shadesOf(
    known?.lips ??
      (look.dead > 0.5 ? [318, 46, 40] : [look.tints[1][0] < 130 ? 348 : look.tints[1][0], 52, 50]),
  )
  const mark = shadesOf([look.tints[0][0], 92, 68])
  const line = rgbOf([hue, 42, 9])
  const sweep = (time * 0.55) % 1.3
  const isIn = (column: number, row: number) =>
    column >= 0 && column < columns && row >= 0 && row < rows && part[row * columns + column] > 0

  for (let row = 0; row < rows; row++) {
    const aside = Math.round(slip[row])
    // It comes apart towards the bottom, instead of being cut off.
    const fading = Math.max(0, (row / rows - 0.84) / 0.16)
    const swept = thinking && Math.abs(row / rows - sweep) < 0.07 ? 0.16 : 0
    const colors = Math.max(0, (row / rows - 0.1) / 0.85) * (look.colors.length - 1)
    if (aside)
      for (const [side, ghost] of ghosts.entries())
        for (let column = 0; column < columns; column++)
          if (part[row * columns + column] && PATTERN[(row & 3) * 4 + (column & 3)] > fading)
            put(column + aside + (side ? 2 : -2), row, ghost, 150)
    for (let column = 0; column < columns; column++) {
      const i = row * columns + column
      const pattern = PATTERN[(row & 3) * 4 + (column & 3)]
      if (pattern < fading) continue
      const made = part[i]
      if (!made) {
        if (
          isIn(column - 1, row) ||
          isIn(column + 1, row) ||
          isIn(column, row - 1) ||
          isIn(column, row + 1)
        )
          put(column + aside, row, line)
        continue
      }
      // Light runs down it here and there.
      const lane = Math.sin(Math.floor(round[i] * 9) * 12.9) * 43
      const runs = Math.max(0, Math.sin(down[i] * 5 + flow * 1.6 + lane) - 0.72) * look.streams
      const shade = shadeAt(light[i] + runs * 0.5 + swept, column, row)
      const color = Math.min(
        look.colors.length - 1,
        Math.floor(colors + 0.5 + (pattern - 0.5) * 0.5),
      )
      const lives = look.dead > 0.5 && (made === Part.skin || made === Part.edge)
      if (made === Part.dark) put(column + aside, row, line)
      else if (made === Part.eye) put(column + aside, row, eye[Math.max(3, shade)])
      else if (made === Part.mark) put(column + aside, row, mark[Math.max(3, shade)])
      else if (made === Part.teeth) put(column + aside, row, teeth[Math.max(2, shade)])
      else if (made === Part.bone) put(column + aside, row, bone[shade])
      // Its brows are darker and its lips aren't: they'd look like a moustache.
      else if (made === Part.edge && person && down[i] > 0.1)
        put(column + aside, row, lips[Math.min(4, shade + 2)])
      else if (made === Part.hair) put(column + aside, row, hair[color][shade])
      else {
        const from = lives ? living[color] : own[color]
        put(column + aside, row, from[made === Part.edge ? Math.max(0, shade - 1) : shade])
      }
    }
  }
  return into
}

/** Shows something small, a square to each of its points, without blurring it. */
export function enlarge(
  on: CanvasRenderingContext2D,
  small: OffscreenCanvas,
  wide: number,
  high: number,
) {
  on.save()
  on.imageSmoothingEnabled = false
  on.drawImage(small, 0, 0, wide, high)
  on.restore()
}

/** What `linesOf` has written, with a square for each character. */
export function blocks(
  all: readonly (readonly (readonly string[])[])[],
  columns: number,
  rows: number,
  tints: readonly string[],
) {
  const small = new OffscreenCanvas(columns, rows)
  const on = small.getContext('2d')!
  for (const [tint, steps] of all.entries()) {
    on.fillStyle = tints[tint]
    for (const [step, lines] of steps.entries()) {
      on.globalAlpha = (step + 0.7) / (steps.length + 0.2)
      for (const [row, text] of lines.entries())
        for (const run of text.matchAll(/\S+/g)) on.fillRect(run.index, row, run[0].length, 1)
    }
  }
  return small
}

/** What floats about it, as squares that keep to the same grid. */
export function specks(
  on: CanvasRenderingContext2D,
  which: readonly Floating[],
  {
    wide,
    high,
    cell,
    aside,
    tints,
    metals,
  }: {
    wide: number
    high: number
    cell: number
    aside: number
    tints: readonly string[]
    metals: readonly string[]
  },
) {
  for (const { x, y, size, opacity, tint, rune } of which) {
    if (opacity < 0.05) continue
    const [left, top] = [wide / 2 + (x * high) / 2 - aside, ((y + 1) * high) / 2]
    const across = Math.max(1, Math.round(size * 0.8)) * cell
    on.globalAlpha = opacity
    on.fillStyle = rune ? metals[tint % 3] : tints[tint]
    on.fillRect(
      Math.round(left / cell) * cell + aside,
      Math.round(top / cell) * cell,
      across,
      across,
    )
  }
  on.globalAlpha = 1
}

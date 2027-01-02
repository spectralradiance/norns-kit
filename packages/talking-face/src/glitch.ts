import { Part } from './heads.ts'
import type { Picture } from './light.ts'

/** What to draw: lines of characters, in layers of their own colour and strength. */
export interface Frame {
  /** From faintest to strongest, a line for each row. */
  ink: string[][]
  /** The eyes and other lights. */
  accent: string[]
  /** Lines that glow on its skin. */
  marks: string[]
  /** How many characters to the side each row has slipped. */
  slip: Float32Array
  /** Runes where other characters were, and loose ones around the head. */
  strays: { row: number; column: number; rune: string; strength: number }[]
}

const RAMP = ' .:-=+*#%@'
/** As light as those, in turn, for a face made of more than one alphabet. */
const MIXED = [' ', ".·'", ':;¦', '-~¬', '=≡»', '+×÷', '*¤§', '#¥$', '%&8', '@▒0']
export const LAYERS = 4
// Without those that the far right took for its own signs.
const RUNES = [...'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛒᛖᛗᛚᛜᛞ']

/** A number from 0 to 1 that is the same each time for the same place and moment. */
export function chance(a: number, b: number, c: number): number {
  let h = Math.imul(a + 0x9e37, 0x85ebca6b) ^ Math.imul(b + 0x79b9, 0xc2b2ae35)
  h = Math.imul(h ^ (h >>> 15) ^ Math.imul(c + 1, 0x27d4eb2f), 0x165667b1)
  h ^= h >>> 13
  return ((Math.imul(h, 0x9e3779b1) ^ (h >>> 16)) >>> 0) / 2 ** 32
}

export interface Disturbance {
  /** In seconds. */
  time: number
  /** 0 is perfectly still, 1 breaks up a lot. */
  glitch: number
  /** Ink is lighter than the page, as on a dark one. */
  lightInk: boolean
  /** It's working something out, which shows as runes running down it. */
  thinking: boolean
  /** Streams of light run down it, and this is how long they have, in seconds. */
  flow?: number
  /** How many there are, from 0 to 1, and how much it sways. */
  /** 1 as the voice skips, and less just after. */
  jolt?: number
  streams?: number
  sway?: number
}

export function disturb(
  { columns, rows, light, part, round, down }: Picture,
  { time, glitch, lightInk, thinking, flow, jolt = 0, streams = 1, sway = 1 }: Disturbance,
): Frame {
  const ink = Array.from({ length: LAYERS }, () => [] as string[])
  const accent: string[] = []
  const marks: string[] = []
  const slip = new Float32Array(rows)
  const strays: Frame['strays'] = []
  // It changes a few times a second and never flashes: what changes is where things are.
  const beat = Math.floor(time * 9)
  const slow = Math.floor(time * 2.5)

  // Now and then, for a moment, some bands of it slip aside.
  const spell = Math.floor(time / 1.7)
  const since = time - spell * 1.7
  const starts = chance(spell, 1, 7)
  if (chance(spell, 2, 7) < glitch * 0.8 && since > starts && since < starts + 0.28)
    for (let band = 0; band < 3; band++) {
      const from = Math.floor(chance(spell, band, beat) * rows)
      const by = (chance(beat, band, spell) - 0.5) * 12 * glitch
      for (let row = from; row < Math.min(rows, from + 2 + band); row++) slip[row] = by
    }

  // Made of light, it's never quite steady: it sways, and at times a ripple or a shear goes through.
  if (flow !== undefined && glitch) {
    const turn = Math.floor(time / 4.3)
    const into = (time / 4.3 - turn) * 4.3
    const swell = Math.sin(Math.min(1, into / 2.2) * Math.PI) ** 2 * glitch * sway
    const which = chance(turn, 3, 17)
    for (let row = 0; row < rows; row++) {
      const y = row / rows
      slip[row] += Math.sin(y * 5 - time * 1.1) * 0.5 * glitch * sway
      if (which < 0.35) slip[row] += Math.sin(y * 34 - time * 7) * 1.5 * swell
      else if (which < 0.55) slip[row] += (y - 0.5) * 7 * swell
      else if (which < 0.75) {
        // As a picture that's badly tuned in: a band of it is pulled aside, and the band climbs.
        const off = (y - 1.1 + (into / 2.2) * 1.2) / 0.07
        slip[row] += 5 * Math.exp(-off * off) * (into < 2.2 ? glitch * sway : 0)
      }
    }
  }

  // As the voice skips, a third of its rows jump, and settle again.
  if (jolt && glitch)
    for (let row = 0; row < rows; row++) {
      const band = Math.floor(row / 3)
      if (chance(band, 9, spell) < 0.4)
        slip[row] += (chance(band, 10, spell) - 0.5) * 16 * jolt * (0.4 + 0.6 * glitch)
    }

  const sweep = (time * 0.55) % 1.3
  for (let row = 0; row < rows; row++) {
    const lines = Array.from({ length: LAYERS }, () => '')
    let eyes = ''
    let glowing = ''
    // The neck comes apart towards the bottom, instead of being cut off.
    const fading = Math.max(0, (row / rows - 0.84) / 0.16)
    const swept = thinking && Math.abs(row / rows - sweep) < 0.07
    for (let column = 0; column < columns; column++) {
      const i = row * columns + column
      const made = part[i]
      let layer = -1
      let char = ' '
      if (made === Part.none) {
        // Loose ones, near its edges.
        const near =
          part[Math.max(row * columns, i - 3)] || part[Math.min((row + 1) * columns - 1, i + 3)]
        if (glitch && chance(column, row, slow) < (near ? 0.05 : 0.002) * glitch)
          strays.push({ row, column, rune: runeAt(column, row, slow), strength: 0.35 })
      } else if (chance(column, row, glitch ? slow : 0) < fading) {
        // Gone.
      } else if (made === Part.eye) {
        eyes += '@'
        glowing += ' '
        for (let l = 0; l < LAYERS; l++) lines[l] += ' '
        continue
      } else if (made === Part.mark) {
        eyes += ' '
        glowing += '#'
        for (let l = 0; l < LAYERS; l++) lines[l] += ' '
        continue
      } else if (
        (made === Part.skin || made === Part.fur || made === Part.hair || made === Part.bone) &&
        chance(row, column, beat) < (swept ? 0.45 : 0.012 * glitch) * (glitch ? 1 : 0)
      ) {
        strays.push({ row, column, rune: runeAt(column, row, beat), strength: 0.9 })
      } else {
        let lit = light[i]
        if (flow !== undefined && made !== Part.dark && made !== Part.teeth) {
          const [bright, first] = stream(round[i], down[i], flow, streams)
          if (first && made !== Part.edge) {
            strays.push({ row, column, rune: runeAt(column, row, slow), strength: 1 })
            lit = 0
          } else lit = Math.min(1, lit * 0.82 + bright * 0.6)
        }
        const level = lightInk ? lit : 1 - lit * 0.9
        // A little unevenness, so that flat places aren't all one character.
        const grain = (chance(column, row, 3) - 0.5) * 0.09
        const low = made === Part.dark ? 0 : 1
        const step = Math.round(Math.min(1, Math.max(0, level + grain)) * (RAMP.length - 1))
        char = RAMP[Math.max(low, step)]
        if (flow !== undefined && chance(column, row, 13) < 0.45) {
          const like = MIXED[Math.max(low, step)]
          // Each changes in its own time.
          const turn = Math.floor(flow * 0.5 + chance(column, row, 14))
          char = like[Math.floor(chance(column, row, turn) * like.length)]
        }
        layer = Math.min(LAYERS - 1, Math.floor(level * LAYERS))
      }
      eyes += ' '
      glowing += ' '
      for (let l = 0; l < LAYERS; l++) lines[l] += l === layer ? char : ' '
    }
    for (let l = 0; l < LAYERS; l++) ink[l].push(lines[l])
    accent.push(eyes)
    marks.push(glowing)
  }
  return { ink, accent, marks, slip, strays }
}

/** How many streams there are for each radian round the head. */
const STREAMS = 13
/** How bright a stream is at a place, and whether that's where it has got to. */
function stream(
  round: number,
  down: number,
  time: number,
  many: number,
): [bright: number, first: boolean] {
  const at = (round + 4) * STREAMS
  const which = Math.floor(at)
  // Each comes and goes by degrees as there are more of them or fewer.
  const there = Math.min(1, (many * 0.7 - chance(which, 5, 11)) * 6)
  if (there <= 0 || at - which > 0.6) return [0, false]
  const long = 1.1 + chance(which, 6, 11)
  const along =
    (time * (0.22 + 0.3 * chance(which, 7, 11)) + chance(which, 8, 11) * 9 - down) / long
  const behind = along - Math.floor(along)
  return [there * Math.max(0, 1 - behind * 1.9) ** 1.6, there > 0.5 && behind < 0.022]
}

const runeAt = (a: number, b: number, c: number) =>
  RUNES[Math.floor(chance(b, c, a) * RUNES.length)]

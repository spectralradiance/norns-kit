/**
 * Notes of a meeting, or of anything else that's talked through: what was said, as it was written
 * down on the user's computer, what the user wrote, and what a model made of it. An app keeps these
 * however it keeps its own records.
 */

/** Where words came from: the microphone, or what the computer was playing, as the others on a call. */
export type Source = 'microphone' | 'computer'

/** What someone said, up to a pause. */
export interface Heard {
  /** When they began, as an ISO date and time. */
  at: string
  text: string
  /** Unset when everyone was in the room, so that it can't be told whose words they are. */
  source?: Source
}

export interface Asked {
  id: string
  at: string
  question: string
  answer: string
  /** The model that answered. */
  by?: string
}

export interface Notes {
  /** What to have to hand, made from the app's records beforehand. Markdown, as the next two. */
  brief: string
  /** What the user wrote. Nothing else writes in it. */
  mine: string
  summary: string
  heard: Heard[]
  /** How many of `heard` the summary has taken in. */
  summed: number
  /**
   * The summary has what `heard` doesn't, as the user changed it, or removed what was said. It's then
   * only added to, and never made again from the start.
   */
  settled?: boolean
  asked: Asked[]
}

export const blankNotes = (): Notes => ({
  brief: '',
  mine: '',
  summary: '',
  heard: [],
  summed: 0,
  asked: [],
})

const BOX = /^\s*[-*+]\s+\[ \]\s+(.+?)\s*$/
/** The boxes that aren't ticked in some Markdown, such as what's to be done after a meeting. */
export const toDos = (markdown: string): string[] => [
  ...new Set(
    markdown
      .split('\n')
      .flatMap((line) => BOX.exec(line)?.[1] ?? [])
      .map((text) => text.replace(/\*\*|__|`/g, '')),
  ),
]

const two = (n: number) => String(n).padStart(2, '0')
export const timeOf = (at: string) => {
  const d = new Date(at)
  return `${two(d.getHours())}:${two(d.getMinutes())}`
}
const WHO: Record<Source, string> = { microphone: 'Me', computer: 'Others' }

/** What was said, as the user would give it to a model to read: who and when, where that's news. */
export function asScript(heard: readonly Heard[]): string {
  const lines: string[] = []
  let last: string | undefined
  for (const { at, text, source } of heard) {
    const who = source ? `${WHO[source]}: ` : ''
    const head = `[${timeOf(at)}] ${who}`
    if (head === last) lines[lines.length - 1] += ` ${text}`
    else lines.push(head + text)
    last = head
  }
  return lines.join('\n')
}

/** Cut where a line ends, into parts of about so many letters. */
export function inParts(heard: readonly Heard[], letters: number): Heard[][] {
  const parts: Heard[][] = []
  let size = Infinity
  for (const line of heard) {
    if (size + line.text.length > letters) {
      parts.push([])
      size = 0
    }
    parts.at(-1)!.push(line)
    size += line.text.length + 10
  }
  return parts
}

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])

/**
 * What of it to give a model with a question, when it won't all fit: the latest, and around what has
 * the question's rarer words. In order, with a mark where some is left out.
 */
export function scriptFor(question: string, heard: readonly Heard[], room: number): string {
  const whole = asScript(heard)
  if (whole.length <= room) return whole
  const words = heard.map((h) => wordsOf(h.text))
  const rarity = [...wordsOf(question)].map(
    (w) => [w, Math.log(heard.length / (1 + words.filter((said) => said.has(w)).length))] as const,
  )
  const score = words.map((said) =>
    rarity.reduce((sum, [w, rare]) => sum + (said.has(w) ? Math.max(0, rare) : 0), 0),
  )
  const taken = new Set<number>()
  let left = room
  const take = (i: number) => {
    if (i < 0 || i >= heard.length || taken.has(i)) return true
    // With room for the time, who it was, and a mark before it.
    left -= heard[i].text.length + 24
    if (left < 0) return false
    taken.add(i)
    return true
  }
  let latest = heard.length
  while (left > (room * 2) / 3 && take(latest - 1)) latest -= 1
  const best = score.map((s, i) => [s, i] as const).filter(([s]) => s > 0)
  for (const [, i] of best.toSorted((a, b) => b[0] - a[0]))
    if (![i, i + 1, i - 1, i + 2].every(take)) break
  const runs: Heard[][] = []
  for (const i of [...taken].toSorted((a, b) => a - b))
    if (taken.has(i - 1)) runs.at(-1)!.push(heard[i])
    else runs.push([heard[i]])
  return (taken.has(0) ? '' : '…\n') + runs.map(asScript).join('\n…\n')
}

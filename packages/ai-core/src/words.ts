/** Words that say little of what's looked for, unless there's nothing else. */
const SMALL = new Set(
  'a about all an and any are at by did do for from have how i in is it me my of on or that the their them there this to was were what when where which who why with'.split(
    ' ',
  ),
)
const AROUND = 140

const foldOne = (c: string) => c.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
const fold = (text: string) => foldOne(text)

/** “rivers” and “stories” find “river” and “story”, and the other way round. */
function patternOf(word: string): RegExp {
  const stem = word
    .replace(/(?<=\p{L}{2})ies$/u, '')
    .replace(/(?<=\p{L}(?:ch|sh|x|ss|z))es$/u, '')
    .replace(/(?<=\p{L}{2}[^su])s$/u, '')
  // The beginning of a longer word will do, but “art” isn't meant to find “article”.
  const end = stem.length > 4 ? '' : "(?:s|es|y|ies|’s|'s)?(?![\\p{L}\\p{N}])"
  return new RegExp(`(?<![\\p{L}\\p{N}])${stem}${end}`, 'u')
}

const wordsOf = (words: string) => {
  const all = [...new Set(fold(words).match(/[\p{L}\p{N}]+/gu) ?? [])]
  const telling = all.filter((w) => !SMALL.has(w))
  return (telling.length ? telling : all).map(patternOf)
}

/** What's around the first of the words in a text, on one line. */
function around(text: string, patterns: readonly RegExp[]): string | undefined {
  // Where each folded letter was, as an accent or a ligature can change how many there are.
  const places: number[] = []
  let folded = ''
  let at = 0
  for (const c of text) {
    const now = foldOne(c)
    for (let i = 0; i < now.length; i++) places.push(at)
    folded += now
    at += c.length
  }
  const found = patterns.map((p) => folded.search(p)).filter((i) => i >= 0)
  if (!found.length) return undefined
  const middle = places[Math.min(...found)]!
  const from = Math.max(0, middle - AROUND)
  const to = Math.min(text.length, middle + AROUND)
  const piece = text.slice(from, to).replace(/\s+/g, ' ').trim()
  return `${from > 0 ? '…' : ''}${piece}${to < text.length ? '…' : ''}`
}

export interface Found<T> {
  thing: T
  /** Whether every word is in it, and not only some. */
  every: boolean
  /** What's around the first one found, unless it's only in the name. */
  excerpt?: string
}

/**
 * What has the words in it: first what has them all, then what has the most. `partsOf` gives a
 * thing's name and then its other texts; a word in the name counts for more.
 */
export function findByWords<T>(
  things: readonly T[],
  partsOf: (thing: T) => readonly (string | undefined)[],
  words: string,
): Found<T>[] {
  const patterns = wordsOf(words)
  if (!patterns.length) return []
  return things
    .flatMap((thing) => {
      const [name = '', ...rest] = partsOf(thing)
      const [title, body] = [fold(name), fold(rest.filter(Boolean).join('\n'))]
      const inName = patterns.filter((p) => p.test(title)).length
      const had = patterns.filter((p) => p.test(title) || p.test(body)).length
      if (!had) return []
      const excerpt = rest.reduce<string | undefined>(
        (found, part) => found ?? (part ? around(part, patterns) : undefined),
        undefined,
      )
      const every = had === patterns.length
      return [{ score: had * 10 + inName, found: { thing, every, ...(excerpt && { excerpt }) } }]
    })
    .toSorted((a, b) => b.score - a.score)
    .map(({ found }) => found)
}

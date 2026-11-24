// Where speech pauses: text split into sentence-sized pieces. Each app decides what text to
// split (Urdr a page's blocks, Verdandi a section's Markdown with its marks blanked out) and
// maps the ranges back onto what it shows; this only finds the ranges.

/** Long pieces are split further: some voices stop partway through long utterances. */
export const MAX_CHARS = 280
/** Very short sentences ("Yes." "I.") are joined to the next so speech doesn't stutter. */
export const MIN_CHARS = 24

/**
 * Sentence ranges [start, end) in `text`, sized for speech. Together they cover the text
 * except for whitespace-only stretches, so offsets map straight back onto it.
 */
export function sentenceRanges(text: string, lang?: string): [number, number][] {
  // Line breaks in HTML source and Markdown are often just wrapping, but the segmenter ends
  // a sentence at each one. Same length, so offsets still match `text`.
  const flat = text.replace(/\s/g, ' ')
  const raw: [number, number][] = []
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(lang || undefined, { granularity: 'sentence' })
    for (const piece of segmenter.segment(flat))
      raw.push([piece.index, piece.index + piece.segment.length])
  } else {
    const pattern = /[^.!?…]+[.!?…]+["'”’)\]]*\s*|[^.!?…]+$/g
    for (let match = pattern.exec(flat); match; match = pattern.exec(flat))
      raw.push([match.index, match.index + match[0].length])
  }

  // Join short sentences forward (a short last one backward), then split long ones at a
  // comma, semicolon or colon, else a space.
  const short = ([start, end]: [number, number]) => text.slice(start, end).trim().length < MIN_CHARS
  const joined: [number, number][] = []
  for (const range of raw) {
    const last = joined.at(-1)
    if (last && short(last)) last[1] = range[1]
    else joined.push([range[0], range[1]])
  }
  const tail = joined.at(-1)
  if (joined.length > 1 && tail && short(tail)) joined.splice(-2, 2, [joined.at(-2)![0], tail[1]])
  return joined
    .flatMap(([start, end]) => splitLong(text, start, end))
    .filter(([start, end]) => /\S/.test(text.slice(start, end)))
}

/** [start, end) cut into pieces of at most MAX_CHARS, at a clause break if there's a good one. */
export function splitLong(text: string, start: number, end: number): [number, number][] {
  const out: [number, number][] = []
  let from = start
  while (end - from > MAX_CHARS) {
    const window = text.slice(from, from + MAX_CHARS)
    const cut =
      Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': ')) + 2
    const at = cut > MAX_CHARS / 3 ? cut : window.lastIndexOf(' ') + 1 || MAX_CHARS
    out.push([from, from + at])
    from += at
  }
  out.push([from, end])
  return out
}

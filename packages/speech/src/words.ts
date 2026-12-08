// Words within an utterance, as offsets into its text: what an engine reports as it speaks,
// so an app can follow along a word at a time.

/** [start, end) of each word in `text`, in order: letters and digits, not spaces or punctuation. */
export function wordRanges(text: string, lang?: string): [number, number][] {
  const out: [number, number][] = []
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter(lang || undefined, { granularity: 'word' })
    for (const { segment, index, isWordLike } of segmenter.segment(text))
      if (isWordLike) out.push([index, index + segment.length])
    return out
  }
  for (const match of text.matchAll(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu))
    out.push([match.index, match.index + match[0].length])
  return out
}

/**
 * The word that starts at or after `index`: [start, end). For an engine that reports where a
 * word starts but not how long it is.
 */
export function wordAt(text: string, index: number): [number, number] {
  let start = Math.max(0, index)
  while (start < text.length && /\s/.test(text[start])) start += 1
  let end = start
  while (end < text.length && !/\s/.test(text[end])) end += 1
  // Leave off punctuation at either side: "(word)," is "word".
  while (end > start && /[^\p{L}\p{N}]/u.test(text[end - 1])) end -= 1
  while (start < end && /[^\p{L}\p{N}]/u.test(text[start])) start += 1
  return [start, end]
}

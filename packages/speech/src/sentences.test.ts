import { describe, expect, it, vi } from 'vitest'
import { sentenceRanges, splitLong } from './sentences.ts'

const pieces = (text: string) => sentenceRanges(text, 'en').map(([s, e]) => text.slice(s, e))

describe('sentenceRanges', () => {
  it('splits sentences and covers the text without gaps', () => {
    const text =
      'It was a bright cold day in April, and the clocks were striking. Winston Smith hurried home through the glass doors.'
    const ranges = sentenceRanges(text, 'en')
    expect(ranges).toHaveLength(2)
    expect(ranges[0][0]).toBe(0)
    expect(ranges.at(-1)?.[1]).toBe(text.length)
    for (let i = 1; i < ranges.length; i++) expect(ranges[i][0]).toBe(ranges[i - 1][1])
  })

  it('joins very short sentences to the next', () =>
    expect(pieces('Yes. No. I said that the tide was turning, and it was.')).toHaveLength(1))

  it('splits long sentences at a comma or a space', () => {
    const long = Array.from({ length: 40 }, (_, i) => `clause number ${i}`).join(', ') + '.'
    const parts = pieces(long)
    expect(parts.length).toBeGreaterThan(1)
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(280)
    expect(parts.join('')).toBe(long)
  })

  it('treats line breaks inside a paragraph as spaces', () =>
    expect(
      pieces('rendered into English prose for the use of those who cannot read the\noriginal'),
    ).toHaveLength(1))

  it('folds a short last sentence into the one before', () =>
    expect(pieces('The ship sailed out of the harbour at dawn. Then rain.')).toHaveLength(1))

  it('ignores whitespace-only text', () => expect(sentenceRanges('  \n ', 'en')).toEqual([]))
})

describe('splitLong', () => {
  it('leaves short ranges alone', () => expect(splitLong('hello there', 0, 11)).toEqual([[0, 11]]))

  it('cuts a run without spaces at the limit', () => {
    const text = 'x'.repeat(600)
    expect(splitLong(text, 0, 600)).toEqual([
      [0, 280],
      [280, 560],
      [560, 600],
    ])
  })
})

it('falls back to punctuation where there is no Intl.Segmenter', () => {
  vi.stubGlobal('Intl', {})
  try {
    const text = 'The ship sailed out of the harbour at dawn. The gulls followed it far out to sea!'
    expect(sentenceRanges(text).map(([s, e]) => text.slice(s, e).trim())).toEqual([
      'The ship sailed out of the harbour at dawn.',
      'The gulls followed it far out to sea!',
    ])
  } finally {
    vi.unstubAllGlobals()
  }
})

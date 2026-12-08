import { describe, expect, it } from 'vitest'
import { wordAt, wordRanges } from './words.ts'

const words = (text: string) => wordRanges(text, 'en').map(([s, e]) => text.slice(s, e))

describe('wordRanges', () => {
  it('finds words, leaving out spaces and punctuation', () => {
    expect(words('Hello, world — it’s 1958.')).toEqual(['Hello', 'world', 'it’s', '1958'])
  })

  it('gives offsets into the text', () => {
    expect(wordRanges('  two words', 'en')).toEqual([
      [2, 5],
      [6, 11],
    ])
  })

  it('is empty for text with no words', () => {
    expect(wordRanges(' … — ', 'en')).toEqual([])
  })
})

describe('wordAt', () => {
  const text = 'Say "hello," then (go).'

  it('runs to the next space, without punctuation around it', () => {
    expect(text.slice(...wordAt(text, 4))).toBe('hello')
    expect(text.slice(...wordAt(text, 18))).toBe('go')
  })

  it('skips spaces before the word', () => {
    expect(text.slice(...wordAt(text, 3))).toBe('hello')
  })

  it('is empty at the end of the text', () => {
    const [start, end] = wordAt(text, text.length)
    expect(end - start).toBe(0)
  })
})

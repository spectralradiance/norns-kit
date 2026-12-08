// When each word of a Kokoro sentence is said, estimated from the text and the audio: the
// model gives audio only, no timings. Each word gets time by how long it is to say. Kokoro
// usually pauses at punctuation, so where the audio has a pause near the time a punctuation
// break should come, the break is pinned to it, and the words between pinned breaks share the
// sound between them. Pauses with no break near them (and breaks with no pause) are left out.

import { wordRanges } from '@norn-apps/speech'

export type WordTime = {
  /** [start, end) of the word in the utterance's text. */
  start: number
  end: number
  /** When the word starts, in seconds from the start of the audio. */
  at: number
}

/** Shortest quiet that counts as a pause, in seconds. */
const MIN_PAUSE = 0.08
const FRAME = 0.01
/** What leaving a punctuation break unpinned costs, in seconds of mismatch. */
const UNPINNED = 0.5

/** Roughly how long a word takes to say. */
function weight(word: string): number {
  // Short all-capital words are read as letters: "CSS", "HTML".
  if (/^\p{Lu}{2,5}s?$/u.test(word)) return 1 + 2.5 * word.length
  let w = 1.5
  for (const ch of word) w += /\p{N}/u.test(ch) ? 2.5 : /\p{L}/u.test(ch) ? 1 : 0
  return w
}

/** The pause punctuation between two words is worth, in the same units as a word. */
function gapWeight(between: string): number {
  if (/[.!?…:;]/.test(between)) return 5
  if (/[,—–()"“”]/.test(between)) return 3
  return 0
}

/** Loudness per 10 ms frame. */
function frames(samples: Float32Array, rate: number): number[] {
  const size = Math.max(1, Math.round(rate * FRAME))
  const out: number[] = []
  for (let i = 0; i < samples.length; i += size) {
    let sum = 0
    const end = Math.min(samples.length, i + size)
    for (let j = i; j < end; j++) sum += samples[j] * samples[j]
    out.push(Math.sqrt(sum / (end - i)))
  }
  return out
}

/** Quiet stretches [from, to) in frames, between `first` and `last`. */
function pausesIn(loud: boolean[], first: number, last: number): [number, number][] {
  const out: [number, number][] = []
  for (let i = first; i <= last; i++) {
    if (loud[i]) continue
    let j = i
    while (j <= last && !loud[j]) j++
    if ((j - i) * FRAME >= MIN_PAUSE) out.push([i, j])
    i = j
  }
  return out
}

/**
 * Which pause each break is pinned to (or -1), keeping their order: each pin costs how far the
 * pause is from where the break was expected, less a little for a longer (surer) pause.
 */
function pin(expected: number[], pauses: [number, number][]): number[] {
  const m = expected.length
  const n = pauses.length
  const cost = (i: number, j: number) => {
    const [from, to] = pauses[j]
    const length = (to - from) * FRAME
    return Math.abs((from + to) / 2 - expected[i]) * FRAME - 0.5 * Math.min(length, 0.5)
  }
  // best[i][j]: least cost for the first i breaks using the first j pauses.
  const best = Array.from({ length: m + 1 }, () => Array.from({ length: n + 1 }, () => Infinity))
  for (let j = 0; j <= n; j++) best[0][j] = 0
  for (let i = 1; i <= m; i++) {
    best[i][0] = best[i - 1][0] + UNPINNED
    for (let j = 1; j <= n; j++)
      best[i][j] = Math.min(
        best[i][j - 1],
        best[i - 1][j] + UNPINNED,
        best[i - 1][j - 1] + cost(i - 1, j - 1),
      )
  }
  const out = Array.from({ length: m }, () => -1)
  for (let i = m, j = n; i > 0;) {
    if (j > 0 && best[i][j] === best[i][j - 1]) j--
    else if (best[i][j] === best[i - 1][j] + UNPINNED) i--
    else {
      out[--i] = --j
    }
  }
  return out
}

export function wordTimes(
  text: string,
  samples: Float32Array,
  rate: number,
  lang?: string,
): WordTime[] {
  const words = wordRanges(text, lang)
  if (words.length === 0 || samples.length === 0) return []

  const level = frames(samples, rate)
  const peak = Math.max(...level)
  const loud = level.map((l) => l > Math.max(0.003, peak * 0.04))
  let first = loud.indexOf(true)
  let last = loud.lastIndexOf(true)
  if (first < 0) [first, last] = [0, level.length - 1]

  // Each word's weight, and the weight of the pause after it.
  const weights = words.map(([start, end]) => weight(text.slice(start, end)))
  const gaps = words.map(([, end], i) =>
    i + 1 < words.length ? gapWeight(text.slice(end, words[i + 1][0])) : 0,
  )
  const total = weights.reduce((a, b) => a + b, 0) + gaps.reduce((a, b) => a + b, 0)
  const span = last + 1 - first

  // Where each punctuation break should fall if the sound were spread evenly by weight.
  const breaks: number[] = []
  const expected: number[] = []
  let sum = 0
  words.forEach((_, i) => {
    sum += weights[i]
    if (gaps[i] > 0) {
      breaks.push(i)
      expected.push(first + (span * (sum + gaps[i] / 2)) / total)
    }
    sum += gaps[i]
  })
  const pauses = pausesIn(loud, first, last)
  const pinned = pin(expected, pauses)

  // Stretches of words between pinned breaks, each with the frames it has.
  const stretches: { from: number; to: number; start: number; end: number }[] = []
  let from = 0
  let start = first
  breaks.forEach((word, b) => {
    if (pinned[b] < 0) return
    const [quietFrom, quietTo] = pauses[pinned[b]]
    stretches.push({ from, to: word, start, end: quietFrom })
    from = word + 1
    start = quietTo
  })
  stretches.push({ from, to: words.length - 1, start, end: last + 1 })

  const out: WordTime[] = []
  for (const s of stretches) {
    let units = 0
    for (let i = s.from; i <= s.to; i++) units += weights[i] + (i < s.to ? gaps[i] : 0)
    let at = 0
    for (let i = s.from; i <= s.to; i++) {
      out.push({
        start: words[i][0],
        end: words[i][1],
        at: (s.start + ((s.end - s.start) * at) / units) * FRAME,
      })
      at += weights[i] + gaps[i]
    }
  }
  return out
}

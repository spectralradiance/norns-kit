import { describe, expect, it, vi } from 'vitest'
import type { SpeechEngine, Utterance, UtteranceEvents } from './engine.ts'
import { Speaker } from './speaker.ts'

type Seg = { id: number; text: string }

/** An engine that speaks nothing and lets the test finish or fail each utterance. */
function fakeEngine() {
  const spoken: { utterance: Utterance; on: UtteranceEvents }[] = []
  const engine: SpeechEngine = {
    speak: (utterance, on) => void spoken.push({ utterance, on }),
    cancel: vi.fn(),
  }
  return { engine, spoken, last: () => spoken.at(-1)! }
}

const segs = (n: number): Seg[] =>
  Array.from({ length: n }, (_, id) => ({ id, text: `Line ${id}` }))

function setup(n = 3) {
  const fake = fakeEngine()
  const speaker = new Speaker<Seg>({ engine: () => fake.engine })
  const onSegment = vi.fn<(s: Seg) => void>()
  const onEnd = vi.fn()
  speaker.setEvents({ onSegment, onEnd })
  speaker.load(segs(n))
  return { ...fake, speaker, onSegment, onEnd }
}

describe('Speaker', () => {
  it('speaks every segment in order, then ends', () => {
    const { speaker, spoken, last, onSegment, onEnd } = setup()
    speaker.play()
    last().on.end()
    last().on.end()
    expect(speaker.getSnapshot().playing).toBe(true)
    last().on.end()
    expect(spoken.map((s) => s.utterance.text)).toEqual(['Line 0', 'Line 1', 'Line 2'])
    expect(onSegment.mock.calls.map(([s]) => s.id)).toEqual([0, 1, 2])
    expect(onEnd).toHaveBeenCalledOnce()
    expect(speaker.getSnapshot()).toEqual({ playing: false, index: 2, length: 3, error: null })
  })

  it('pauses by stopping and resumes at the same segment', () => {
    const { speaker, spoken, last } = setup()
    speaker.play(1)
    const cancelled = last()
    speaker.stop()
    cancelled.on.end() // A cancelled utterance's late callback is ignored.
    expect(speaker.getSnapshot()).toMatchObject({ playing: false, index: 1 })
    speaker.play()
    expect(spoken.map((s) => s.utterance.text)).toEqual(['Line 1', 'Line 1'])
  })

  it('skips while playing by restarting, and while paused by moving', () => {
    const { speaker, last, onSegment } = setup(5)
    speaker.skip(2)
    expect(speaker.getSnapshot()).toMatchObject({ playing: false, index: 2 })
    expect(onSegment).toHaveBeenLastCalledWith({ id: 2, text: 'Line 2' })
    speaker.play()
    speaker.skip(10)
    expect(last().utterance.text).toBe('Line 4')
    speaker.skip(-10)
    expect(last().utterance.text).toBe('Line 0')
  })

  it('applies settings to the next segment, or now with restart', () => {
    const { speaker, spoken, last } = setup()
    speaker.configure({ rate: 1.5, lang: 'fr' })
    speaker.play()
    expect(last().utterance).toMatchObject({ rate: 1.5, lang: 'fr', voice: null })
    speaker.configure({ rate: 2 })
    expect(spoken).toHaveLength(1)
    const voice = { lang: 'en-GB' } as SpeechSynthesisVoice
    speaker.configure({ voice }, { restart: true })
    expect(spoken).toHaveLength(2)
    expect(last().utterance).toMatchObject({ rate: 2, lang: 'en-GB', voice })
  })

  it('reports errors other than its own cancelling', () => {
    const { speaker, last } = setup()
    speaker.play()
    last().on.error('interrupted')
    expect(speaker.getSnapshot()).toMatchObject({ playing: true, error: null })
    last().on.error('synthesis-failed')
    expect(speaker.getSnapshot()).toMatchObject({
      playing: false,
      error: 'Speech stopped (synthesis-failed)',
    })
  })

  it('loads at an index, clamped, and finds segments', () => {
    const { speaker } = setup()
    speaker.load(segs(4), 9)
    expect(speaker.getSnapshot()).toMatchObject({ index: 3, length: 4 })
    expect(speaker.segment()?.id).toBe(3)
    expect(speaker.findIndex((s) => s.id >= 2)).toBe(2)
    expect(speaker.findIndex(() => false)).toBe(0)
  })

  it('only notifies subscribers when its state changes', () => {
    const { speaker } = setup()
    const listener = vi.fn()
    speaker.subscribe(listener)
    const before = speaker.getSnapshot()
    speaker.stop()
    expect(listener).not.toHaveBeenCalled()
    expect(speaker.getSnapshot()).toBe(before)
    speaker.play()
    expect(listener).toHaveBeenCalledOnce()
  })

  it('does nothing without an engine or segments', () => {
    const none = new Speaker<Seg>({ engine: () => null })
    none.load(segs(2))
    none.play()
    expect(none.getSnapshot().playing).toBe(false)
    const { speaker, spoken } = setup(0)
    speaker.play()
    speaker.skip(1)
    expect(spoken).toHaveLength(0)
    expect(speaker.getSnapshot()).toMatchObject({ playing: false, index: 0, length: 0 })
  })

  it('asks the engine to prepare the next segment while one is spoken', () => {
    const { speaker, engine, last } = setup()
    const prepared: string[] = []
    engine.prepare = (utterance) => void prepared.push(utterance.text)
    speaker.play()
    expect(prepared).toEqual(['Line 1'])
    last().on.end()
    last().on.end()
    expect(prepared).toEqual(['Line 1', 'Line 2'])
  })

  it('passes on the words the engine reports, for the segment being spoken', () => {
    const { speaker, spoken, last } = setup()
    const onWord = vi.fn<(s: Seg, start: number, end: number) => void>()
    speaker.setEvents({ onWord })
    speaker.play()
    last().on.word?.(5, 6)
    expect(onWord).toHaveBeenLastCalledWith({ id: 0, text: 'Line 0' }, 5, 6)
    // A late word from an utterance that's no longer current is dropped.
    const first = spoken[0].on
    last().on.end()
    first.word?.(0, 4)
    speaker.stop()
    last().on.word?.(0, 4)
    expect(onWord).toHaveBeenCalledOnce()
  })

  it('takes any voice type with a language, given an engine for it', () => {
    type Neural = { id: string; lang: string }
    const spoken: Utterance<Neural>[] = []
    const speaker = new Speaker<Seg, Neural>({
      engine: () => ({ speak: (utterance) => void spoken.push(utterance), cancel: () => {} }),
    })
    speaker.configure({ voice: { id: 'af_heart', lang: 'en-US' }, rate: 1.25 })
    speaker.load(segs(1))
    speaker.play()
    expect(spoken[0]).toEqual({
      text: 'Line 0',
      voice: { id: 'af_heart', lang: 'en-US' },
      lang: 'en-US',
      rate: 1.25,
    })
  })
})

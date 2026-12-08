// A thin, predictable layer over speech synthesis. It speaks one segment at a time, so
// "pause" is really stop-and-remember: speechSynthesis.pause() is unreliable on Android and
// with some voices, and restarting a sentence is better than losing it.
//
// A segment is whatever the app needs to find the words again (a block and offsets, a
// section row and offsets) plus the `text` to say. There's one speech engine per browser, so
// an app makes one Speaker and shares it.

import { webSpeechEngine, type SpeechEngine, type Utterance, type VoiceLike } from './engine.ts'

export type SpeakerEvents<S> = {
  /** The current segment changed: one started being spoken, or a skip moved to it while paused. */
  onSegment?: (segment: S) => void
  /**
   * A word of the current segment is starting: [start, end) in the segment's `text`. Only
   * where the engine can tell; an app should still mark the segment from onSegment.
   */
  onWord?: (segment: S, start: number, end: number) => void
  /** The last segment finished. */
  onEnd?: () => void
}

export type SpeakerSettings<V extends VoiceLike = SpeechSynthesisVoice> = {
  voice: V | null
  rate: number
  /** Language to ask for when no voice is set (a voice brings its own). */
  lang?: string
}

export type SpeakerState = {
  playing: boolean
  index: number
  length: number
  error: string | null
}

export type SpeakerOptions<V extends VoiceLike = SpeechSynthesisVoice> = {
  /**
   * Where speech goes, looked up when speaking starts: by default the browser's Web Speech.
   * Required for any other voice type.
   */
  engine?: () => SpeechEngine<V> | null
}

const clamp = (value: number, length: number) =>
  Math.min(Math.max(0, value), Math.max(0, length - 1))

export class Speaker<S extends { text: string }, V extends VoiceLike = SpeechSynthesisVoice> {
  private segments: S[] = []
  private index = 0
  /** Bumped on every start and stop, so callbacks from cancelled utterances are ignored. */
  private run = 0
  private playing = false
  private error: string | null = null
  private events: SpeakerEvents<S> = {}
  private settings: SpeakerSettings<V> = { voice: null, rate: 1 }
  private readonly engine: () => SpeechEngine<V> | null

  constructor({ engine }: SpeakerOptions<V> = {}) {
    // Without an engine the voice type is the browser's, so Web Speech fits it.
    this.engine = engine ?? (webSpeechEngine as unknown as () => SpeechEngine<V> | null)
  }

  // A tiny external store, so React reads state with useSyncExternalStore.
  private listeners = new Set<() => void>()
  private snapshot: SpeakerState = { playing: false, index: 0, length: 0, error: null }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  getSnapshot = () => this.snapshot
  private changed() {
    const { playing, index, error } = this
    const length = this.segments.length
    const previous = this.snapshot
    if (
      previous.playing === playing &&
      previous.index === index &&
      previous.length === length &&
      previous.error === error
    )
      return
    this.snapshot = { playing, index, length, error }
    for (const listener of this.listeners) listener()
  }

  get length() {
    return this.segments.length
  }

  /** The segment at `i`; by default the one being said, or about to be. */
  segment(i = this.index): S | undefined {
    return this.segments[i]
  }

  /** Index of the first segment that matches, or 0 if none does. */
  findIndex(predicate: (segment: S) => boolean): number {
    const i = this.segments.findIndex(predicate)
    return i < 0 ? 0 : i
  }

  setEvents(events: SpeakerEvents<S>) {
    this.events = events
  }

  /** Voice, speed and language for the next segment; `restart` applies them now. */
  configure(settings: Partial<SpeakerSettings<V>>, { restart = false } = {}) {
    this.settings = { ...this.settings, ...settings }
    if (restart && this.playing) this.play(this.index)
  }

  /** New segments to say (stopping first), positioned at `index`. */
  load(segments: S[], index = 0) {
    this.stop()
    this.segments = segments
    this.index = clamp(index, segments.length)
    this.changed()
  }

  play(from = this.index) {
    const engine = this.engine()
    if (!engine || this.segments.length === 0) return
    this.index = clamp(from, this.segments.length)
    this.playing = true
    this.error = null
    const run = ++this.run
    engine.cancel()
    this.speak(engine, run)
  }

  stop() {
    this.run += 1
    this.playing = false
    this.engine()?.cancel()
    this.changed()
  }

  /** Move by segments while playing or paused. */
  skip(delta: number) {
    if (this.segments.length === 0) return
    const next = clamp(this.index + delta, this.segments.length)
    if (this.playing) this.play(next)
    else {
      this.index = next
      this.changed()
      this.events.onSegment?.(this.segments[next])
    }
  }

  private utterance(segment: S): Utterance<V> {
    const { voice, rate, lang } = this.settings
    return { text: segment.text, voice, lang: voice?.lang ?? lang ?? '', rate }
  }

  private speak(engine: SpeechEngine<V>, run: number) {
    const segment = this.segments[this.index]
    if (!segment) return
    this.changed()
    this.events.onSegment?.(segment)
    engine.speak(this.utterance(segment), {
      end: () => {
        if (run !== this.run) return
        if (this.index + 1 < this.segments.length) {
          this.index += 1
          this.speak(engine, run)
        } else {
          this.playing = false
          this.changed()
          this.events.onEnd?.()
        }
      },
      word: (start, end) => {
        if (run === this.run && this.segments[this.index] === segment)
          this.events.onWord?.(segment, start, end)
      },
      error: (code) => {
        if (run !== this.run || code === 'interrupted' || code === 'canceled') return
        this.playing = false
        this.error = `Speech stopped (${code})`
        this.changed()
      },
    })
    const next = this.segments[this.index + 1]
    if (next) engine.prepare?.(this.utterance(next))
  }
}

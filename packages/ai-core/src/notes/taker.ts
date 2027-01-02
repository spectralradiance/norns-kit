import type { Asked, Heard, Notes, Source } from './notes.ts'

/** What it needs of an ear: `createEar` from `@norn-apps/speech-listen` makes one. */
export interface Listener {
  open(
    tuning: { startAt: number; startMs: number; endMs: number; longMs?: number },
    on: {
      progress?: (fraction: number | null) => void
      ready: () => void
      level: (level: number, source?: Source) => void
      speech: (source?: Source) => void
      ended: (source?: Source) => void
      text: (text: string, source?: Source) => void
      flushed: () => void
      error: (message: string, fatal: boolean) => void
    },
    how: { sources: readonly Source[]; early: boolean },
  ): Promise<void>
  finish(): void
  close(): void
}

interface Work {
  signal: AbortSignal
  onText: (text: string) => void
}

export interface TakerOptions {
  ear: Listener
  /** Where the app keeps the notes, by an id of its own. */
  read: (id: string) => Notes | undefined
  write: (id: string, patch: Partial<Notes>) => void
  /**
   * Has a model bring the summary up to date, or make it again from the start when it's `whole`. Gives
   * nothing when there's no model for it. `sumUp` in `/models` does the work.
   */
  sumUp: (
    id: string,
    how: { whole: boolean; signal: AbortSignal },
  ) => Promise<Pick<Notes, 'summary' | 'summed'> | undefined>
  /** Has a model answer a question during it: see `askAbout`. */
  answer: (id: string, question: string, work: Work) => Promise<Pick<Asked, 'answer' | 'by'>>
  /** Has a model say what to have to hand beforehand: see `prepare`. */
  prepare: (id: string, work: Work) => Promise<string>
  /** Takes out what nobody said. `cleanTranscript` from speech-listen does. */
  clean?: (text: string) => string
  /** Whether what the microphone heard is what the computer was playing. `isEcho` from speech-listen. */
  isEcho?: (heard: string, played: string) => boolean
  /** Told when it begins and stops listening, such as to keep the computer from going to sleep. */
  onListening?: (on: boolean) => void
  now?: () => number
}

export interface Taking {
  /** What's being listened to, or was last. */
  id?: string
  phase: 'off' | 'starting' | 'listening' | 'finishing'
  sources: readonly Source[]
  /** While the speech models load: how far, or null when that isn't known. */
  loading?: number | null
  /** Who's talking now. */
  talking: readonly Source[]
  /** When it began to listen. */
  since?: number
  /** Whose summary is being written. */
  summing?: string
  answering?: { id: string; question: string; text: string }
  preparing?: { id: string; text: string }
  problem?: { id: string; about: 'listening' | 'summary' | 'answer' | 'brief'; text: string }
}

/** Words are wanted soon after they're said, so a pause is a short one. */
const TUNING = { startAt: 0.5, startMs: 200, endMs: 900, longMs: 20_000 }
const TICK = 2000
/** The summary is brought up to date once this much more has been said, but not more often than this. */
const ENOUGH_LETTERS = 350
const SUMMARY_EVERY = 20_000
/** Or after this, however little. */
const SUMMARY_AT_LATEST = 75_000
/** After it couldn't be. */
const SUMMARY_AGAIN = 60_000
/** With nobody talking for this long, it stops by itself, as it was likely forgotten. */
const QUIET = 15 * 60_000
/** An echo is heard within about this long of what it's an echo of. */
const ECHO = 40_000
/** For the last words to be written down. */
const LAST_WORDS = 30_000

const said = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * Takes notes while people talk: writes down what it hears as it comes, keeps a summary up to date,
 * and has questions answered meanwhile. It's the page's side of it, with nothing to do with how a page
 * is drawn, and it goes on whatever page is open. One thing is listened to at a time.
 */
export class NoteTaker {
  state: Taking = { phase: 'off', sources: [], talking: [] }
  /** Called with how loud each source is, many times a second, so it's kept out of the state. */
  onLevel: (level: number, source: Source) => void = () => {}
  private readonly options: TakerOptions
  private readonly listeners = new Set<() => void>()
  private ticking: ReturnType<typeof setInterval> | undefined
  /** When each source's turn began. */
  private began: Partial<Record<Source, number>> = {}
  private lastHeard = 0
  private nextSummary = 0
  /** How many lines the summary being written has been given: none goes in among them. */
  private given = 0
  private stopSumming: AbortController | undefined
  private stopAnswering: AbortController | undefined
  private stopPreparing: AbortController | undefined
  /** How many questions the summary is waiting for. */
  private held = 0
  private owed: { id: string; whole: boolean } | undefined
  private flushed: () => void = () => {}

  constructor(options: TakerOptions) {
    this.options = options
  }
  subscribe = (f: () => void) => {
    this.listeners.add(f)
    return () => void this.listeners.delete(f)
  }
  snapshot = () => this.state
  private set(patch: Partial<Taking>) {
    this.state = { ...this.state, ...patch }
    for (const f of this.listeners) f()
  }
  private now = () => this.options.now?.() ?? Date.now()
  private clear(about: NonNullable<Taking['problem']>['about']) {
    if (this.state.problem?.about === about) this.set({ problem: undefined })
  }

  /** Call it from a click: the computer's sound is only given just after one. */
  async start(id: string, sources: readonly Source[] = ['microphone']) {
    if (this.state.phase !== 'off') {
      const { id: other } = this.state
      if (!other || other === id || this.state.phase === 'finishing') return
      await this.finish(LAST_WORDS)
      if (this.options.read(other)?.heard.length) void this.sumUp(other, true)
    }
    this.began = {}
    this.set({ id, sources, phase: 'starting', loading: null, talking: [], problem: undefined })
    const mine = () => this.state.id === id && this.state.phase !== 'off'
    try {
      await this.options.ear.open(
        TUNING,
        {
          progress: (loading) => mine() && this.set({ loading }),
          ready: () => mine() && this.state.phase === 'starting' && this.ready(),
          level: (level, source = 'microphone') => this.onLevel(level, source),
          speech: (source = 'microphone') => {
            this.began[source] = this.now()
            this.lastHeard = this.now()
            if (mine()) this.set({ talking: [...new Set([...this.state.talking, source])] })
          },
          ended: (source = 'microphone') =>
            mine() && this.set({ talking: this.state.talking.filter((s) => s !== source) }),
          text: (text, source = 'microphone') => mine() && this.hear(id, text, source),
          flushed: () => this.flushed(),
          error: (text, fatal) => {
            if (!mine()) return
            this.set({ problem: { id, about: 'listening', text } })
            if (fatal) void this.stop()
          },
        },
        // What's said in the seconds that the models take to start is part of it.
        { sources, early: true },
      )
    } catch (e) {
      if (!mine()) return
      this.off()
      this.set({ problem: { id, about: 'listening', text: said(e) } })
    }
  }

  private ready() {
    const now = this.now()
    this.lastHeard = now
    this.nextSummary = now + SUMMARY_EVERY
    this.set({ phase: 'listening', loading: undefined, since: now })
    this.options.onListening?.(true)
    this.ticking = setInterval(() => this.tick(), TICK)
  }

  private off() {
    clearInterval(this.ticking)
    if (this.state.since !== undefined) this.options.onListening?.(false)
    this.set({ phase: 'off', talking: [], loading: undefined, since: undefined })
  }

  private hear(id: string, text: string, source: Source) {
    const { read, write, clean = (t) => t.trim(), isEcho = () => false } = this.options
    const notes = read(id)
    // It was deleted meanwhile.
    if (!notes) return void this.drop()
    const began = this.began[source] ?? this.now()
    const words = clean(text)
    if (!words) return
    this.lastHeard = this.now()
    const both = this.state.sources.includes('computer')
    const line: Heard = {
      at: new Date(began).toISOString(),
      text: words,
      ...(both ? { source } : {}),
    }
    let { heard } = notes
    const settled = this.state.summing === id ? Math.max(notes.summed, this.given) : notes.summed
    // Without headphones, the microphone hears the others too, and either can be written down first.
    const near = (h: Heard, other: Source) =>
      h.source === other && Math.abs(Date.parse(h.at) - began) < ECHO
    if (both && source === 'microphone') {
      const played = heard.filter((h) => near(h, 'computer')).map((h) => h.text)
      if (isEcho(words, played.join(' '))) return
    }
    if (both && source === 'computer')
      heard = heard.filter(
        (h, i) => i < settled || !near(h, 'microphone') || !isEcho(h.text, words),
      )
    // Long words finish after short ones that began later.
    const at = heard.findLastIndex((h, i) => i < settled || h.at <= line.at) + 1
    write(id, { heard: heard.toSpliced(at, 0, line) })
  }

  private tick() {
    const { id, phase, summing } = this.state
    const notes = id && this.options.read(id)
    if (!id || phase !== 'listening') return
    if (!notes) return void this.drop()
    const now = this.now()
    if (now - this.lastHeard > QUIET) {
      void this.stop()
      const text = 'It stopped listening, as nobody had said anything for 15 minutes.'
      return this.set({ problem: { id, about: 'listening', text } })
    }
    if (summing || this.held || now < this.nextSummary) return
    const fresh = notes.heard.slice(notes.summed)
    const letters = fresh.reduce((sum, h) => sum + h.text.length, 0)
    const waited = now - this.nextSummary > SUMMARY_AT_LATEST - SUMMARY_EVERY
    if (letters >= ENOUGH_LETTERS || (letters && waited)) void this.sumUp(id, false)
  }

  /** Stops, keeping everything up to the last word, and then has the summary gone over. */
  async stop() {
    const { id, phase } = this.state
    if (!id || phase === 'off' || phase === 'finishing') return
    await this.finish(LAST_WORDS)
    const notes = this.options.read(id)
    if (notes?.heard.length) await this.sumUp(id, true)
  }

  /** For when the app is closing: only the last words are waited for, and not for long. */
  async leave(patience = 4000) {
    this.stopSumming?.abort()
    this.stopAnswering?.abort()
    this.stopPreparing?.abort()
    if (this.state.phase === 'off') return
    await this.finish(patience)
  }

  private async finish(patience: number) {
    const starting = this.state.phase === 'starting'
    this.set({ phase: 'finishing', talking: [] })
    if (starting) this.options.ear.close()
    else {
      let late: ReturnType<typeof setTimeout> | undefined
      await new Promise<void>((done) => {
        this.flushed = done
        late = setTimeout(done, patience)
        this.options.ear.finish()
      })
      clearTimeout(late)
      this.flushed = () => {}
    }
    this.off()
  }

  /** Stops at once, as there's nowhere to write any more. */
  private drop() {
    this.options.ear.close()
    this.off()
  }

  /**
   * Brings the summary up to date, or goes over it all again. A question being answered goes first, as
   * a model on the computer does one thing at a time.
   */
  async sumUp(id: string, whole = true) {
    if (this.held) return void (this.owed = { id, whole })
    this.stopSumming?.abort()
    const stop = (this.stopSumming = new AbortController())
    const notes = this.options.read(id)
    const before = notes?.summary
    this.given = notes?.heard.length ?? 0
    this.set({ summing: id })
    this.clear('summary')
    let wait = SUMMARY_EVERY
    try {
      const made = await this.options.sumUp(id, { whole, signal: stop.signal })
      const now = this.options.read(id)
      // What the user wrote in it meanwhile isn't written over.
      if (made && now && now.summary === before && !stop.signal.aborted)
        this.options.write(id, { summary: made.summary, summed: made.summed })
    } catch (e) {
      if (stop.signal.aborted) return
      wait = SUMMARY_AGAIN
      this.set({ problem: { id, about: 'summary', text: said(e) } })
    } finally {
      if (this.stopSumming === stop) {
        this.stopSumming = undefined
        this.nextSummary = this.now() + wait
        this.set({ summing: undefined })
      }
    }
  }

  async ask(id: string, question: string) {
    if (this.state.answering || !question.trim()) return
    const stop = (this.stopAnswering = new AbortController())
    this.held += 1
    if (this.state.summing) {
      // One that was going over it all still has to, once this is answered.
      this.owed ??= { id: this.state.summing, whole: this.state.phase !== 'listening' }
      this.stopSumming?.abort()
    }
    this.clear('answer')
    let text = ''
    this.set({ answering: { id, question, text } })
    const at = new Date(this.now()).toISOString()
    const keep = (answer: Pick<Asked, 'answer' | 'by'>) => {
      const notes = this.options.read(id)
      if (!notes || !answer.answer.trim()) return
      const asked: Asked = { id: crypto.randomUUID(), at, question, ...answer }
      this.options.write(id, { asked: [...notes.asked, asked] })
    }
    try {
      const onText = (more: string) => {
        text += more
        this.set({ answering: { id, question, text } })
      }
      keep(await this.options.answer(id, question, { signal: stop.signal, onText }))
    } catch (e) {
      // As far as it came, if the user stopped it.
      if (stop.signal.aborted) keep({ answer: text })
      else this.set({ problem: { id, about: 'answer', text: said(e) } })
    } finally {
      this.set({ answering: undefined })
      this.held -= 1
      const { owed } = this
      this.owed = undefined
      if (owed) void this.sumUp(owed.id, owed.whole)
    }
  }
  stopAnswer = () => this.stopAnswering?.abort()

  /** Has the brief written. One that's there is kept until the new one is whole. */
  async prepare(id: string) {
    if (this.state.preparing) return
    const stop = (this.stopPreparing = new AbortController())
    this.clear('brief')
    let text = ''
    this.set({ preparing: { id, text } })
    try {
      const onText = (more: string) => {
        text += more
        this.set({ preparing: { id, text } })
      }
      const brief = await this.options.prepare(id, { signal: stop.signal, onText })
      if (brief.trim() && this.options.read(id)) this.options.write(id, { brief: brief.trim() })
    } catch (e) {
      if (!stop.signal.aborted) this.set({ problem: { id, about: 'brief', text: said(e) } })
    } finally {
      this.set({ preparing: undefined })
    }
  }
  stopPrepare = () => this.stopPreparing?.abort()
}

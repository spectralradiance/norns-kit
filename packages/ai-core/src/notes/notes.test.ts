import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { askAbout, prepare, sumUp } from '../models/index.ts'
import type { Question, Reply } from '../models/types.ts'
import { asScript, blankNotes, type Heard, type Notes, scriptFor, toDos } from './notes.ts'
import { type Listener, NoteTaker, type TakerOptions } from './taker.ts'

const line = (minute: number, text: string, source?: Heard['source']): Heard => ({
  at: new Date(2027, 0, 4, 10, minute).toISOString(),
  text,
  ...(source ? { source } : {}),
})

it('writes out what was said, with who and when only where that changes', () => {
  const heard = [line(1, 'Hello.', 'computer'), line(1, 'Shall we?', 'computer')]
  expect(asScript([...heard, line(1, 'Yes.', 'microphone'), line(2, 'Right.')])).toBe(
    '[10:01] Others: Hello. Shall we?\n[10:01] Me: Yes.\n[10:02] Right.',
  )
})

it('finds what’s to be done, once each', () => {
  const summary = '## To do\n- [ ] **Ana** sends the map\n- [x] Done\n- [ ] Ana sends the map\n- No'
  expect(toDos(summary)).toEqual(['Ana sends the map'])
})

it('gives the latest and what a question is about, when it won’t all fit', () => {
  const heard = Array.from({ length: 200 }, (_, i) => line(i % 60, `Something said, number ${i}.`))
  heard[40] = line(40, 'The printer wants the lantern drawings by Friday.')
  const script = scriptFor('When are the drawings due?', heard, 2000)
  expect(script.length).toBeLessThanOrEqual(2100)
  expect(script).toMatch(/^…\n/)
  expect(script).toContain('lantern drawings by Friday')
  expect(script).toContain('number 199.')
  expect(script).not.toContain('number 100.')
  expect(scriptFor('Anything?', heard.slice(0, 3), 2000)).not.toContain('…')
})

const choice = { id: 'm', provider: 'ollama', model: 'm', name: 'M' } as const
const occasion = { what: 'a meeting', facts: 'With Ana' }
/** A model that gives these in turn, and keeps what it was asked. */
function model(...answers: string[]) {
  const asked: Question[] = []
  const ask = (question: Question): Promise<Reply> => {
    asked.push(structuredClone({ ...question, onText: undefined, signal: undefined }) as never)
    const text = answers.shift() ?? ''
    question.onText(text)
    return Promise.resolve({
      message: { role: 'assistant', text },
      stop: 'end',
      usage: { input: 2, output: 1 },
    })
  }
  const said = (n: number) => (asked[n].messages.at(-1) as { text: string }).text
  return { asked, ask, said }
}

it('adds what’s new to a summary, or makes it again from everything', async () => {
  const notes: Notes = {
    ...blankNotes(),
    heard: [line(1, 'Old words.'), line(2, 'New words.')],
    summed: 1,
    summary: '## Points\n- Old',
  }
  const m = model('```markdown\n## Points\n- Old\n- New\n```', 'Here it is:\n\n## Points\n- All')
  const added = await sumUp({ choice, ask: m.ask, notes, occasion })
  expect(added).toMatchObject({ summary: '## Points\n- Old\n- New', summed: 2 })
  expect(m.said(0)).toContain('- Old')
  expect(m.said(0)).not.toContain('Old words.')
  expect((await sumUp({ choice, ask: m.ask, notes, occasion, whole: true })).summary).toBe(
    '## Points\n- All',
  )
  expect(m.said(1)).toContain('Old words.')
  expect(m.said(1)).not.toContain('- Old\n')
  // What the user changed in it is never made again.
  await sumUp({ choice, ask: m.ask, notes: { ...notes, settled: true }, occasion, whole: true })
  expect(m.said(2)).toContain('- Old')
})

it('never has “I” be the user when one microphone heard everyone', async () => {
  const told = async (source?: 'microphone') => {
    const m = model('## Points\n- x')
    const heard = [{ ...line(1, 'I will send it.'), ...(source ? { source } : {}) }]
    await sumUp({ choice, ask: m.ask, notes: { ...blankNotes(), heard }, occasion })
    return JSON.stringify(m.asked)
  }
  expect(await told()).toContain('“I” may be anybody')
  expect(await told('microphone')).toContain('“Me” in what’s been said is the user')
})

it('takes a long one in parts, each going into the last', async () => {
  const heard = Array.from({ length: 60 }, (_, i) => line(i, `${i} ${'word '.repeat(100)}`))
  const m = model('## Points\n- One', '## Points\n- Two', '## Points\n- Three')
  const made = await sumUp({ choice, ask: m.ask, notes: { ...blankNotes(), heard }, occasion })
  expect(m.asked).toHaveLength(3)
  expect(m.said(2)).toContain('- Two')
  expect(made).toEqual({
    summary: '## Points\n- Three',
    summed: 60,
    usage: { input: 6, output: 3 },
  })
})

it('answers from the notes, with what was asked before, and says so in the history', async () => {
  const notes: Notes = {
    ...blankNotes(),
    mine: 'Ask about paper',
    heard: [line(1, 'The paper is cream.', 'computer')],
    asked: [{ id: '1', at: '', question: 'Who’s here?', answer: 'Ana.' }],
  }
  const m = model('Cream.')
  const keep = vi.fn<() => Promise<void>>(() => Promise.resolve())
  const more = { app: 'a', question: 'What colour?', keep, onText: () => {} }
  expect(await askAbout({ choice, ask: m.ask, notes, occasion, ...more })).toBe('Cream.')
  expect(m.asked[0].system).toMatch(
    /With Ana[\s\S]*Ask about paper[\s\S]*Others: The paper is cream/,
  )
  expect(m.asked[0].messages).toHaveLength(3)
  expect(keep).toHaveBeenCalledOnce()
})

it('prepares from what the app found', async () => {
  const m = model('Sure!\n## To ask\n- The date')
  const more = { found: '- A task', onText: () => {} }
  const { brief } = await prepare({ choice, ask: m.ask, notes: blankNotes(), occasion, ...more })
  expect(brief).toBe('## To ask\n- The date')
  expect(m.said(0)).toContain('- A task')
})

/** An ear that hears what the test says. */
class Ear implements Listener {
  on!: Parameters<Listener['open']>[1]
  closed = 0
  fail?: Error
  async open(_: unknown, on: Ear['on']) {
    if (this.fail) throw this.fail
    this.on = on
    on.ready()
  }
  finish() {
    this.say('The last words.')
    this.on.flushed()
  }
  close() {
    this.closed += 1
  }
  say(text: string, source: Heard['source'] = 'microphone') {
    this.on.speech(source)
    this.on.ended(source)
    this.on.text(text, source)
  }
}
let ear: Ear
let notes: Record<string, Notes>
const sums = vi.fn<TakerOptions['sumUp']>()
const answers = vi.fn<TakerOptions['answer']>()
const taker = (more: Partial<TakerOptions> = {}) =>
  new NoteTaker({
    ear,
    read: (id) => notes[id],
    write: (id, patch) => void (notes[id] = { ...notes[id], ...patch }),
    sumUp: sums,
    answer: answers,
    prepare: () => Promise.resolve('## To ask\n- This'),
    isEcho: (heard, played) => played.includes(heard),
    ...more,
  })
const words = (id = 'a') => notes[id].heard.map((h) => h.text)

beforeEach(() => {
  vi.useFakeTimers()
  ear = new Ear()
  notes = { a: blankNotes(), b: blankNotes() }
  sums
    .mockReset()
    .mockImplementation((id) =>
      Promise.resolve({ summary: `of ${notes[id].heard.length}`, summed: notes[id].heard.length }),
    )
  answers.mockReset().mockResolvedValue({ answer: 'Yes.', by: 'M' })
})
afterEach(() => vi.useRealTimers())

it('writes down what it hears, sums it up as it goes, and goes over it all at the end', async () => {
  const awake = vi.fn<(on: boolean) => void>()
  const t = taker({ onListening: awake })
  await t.start('a')
  expect(t.state).toMatchObject({ phase: 'listening', id: 'a' })
  ear.say(' A little. ')
  await vi.advanceTimersByTimeAsync(30_000)
  expect(sums).not.toHaveBeenCalled()
  ear.say('word '.repeat(80))
  await vi.advanceTimersByTimeAsync(2000)
  expect(sums.mock.lastCall).toMatchObject(['a', { whole: false }])
  expect(notes.a).toMatchObject({ summary: 'of 2', summed: 2 })
  // However little there is, it isn't left out for long.
  ear.say('Just this.')
  await vi.advanceTimersByTimeAsync(80_000)
  expect(notes.a.summed).toBe(3)
  await t.stop()
  expect(words()).toEqual(['A little.', 'word '.repeat(80).trim(), 'Just this.', 'The last words.'])
  expect(sums.mock.lastCall).toMatchObject(['a', { whole: true }])
  expect(t.state).toMatchObject({ phase: 'off', summing: undefined })
  expect(awake.mock.calls).toEqual([[true], [false]])
})

it('keeps the two sides of a call apart, and leaves out the echo of one in the other', async () => {
  const t = taker()
  await t.start('a', ['microphone', 'computer'])
  ear.say('The map is late', 'computer')
  ear.say('map is late')
  ear.say('the fog')
  ear.say('because of the fog', 'computer')
  ear.say('I see')
  expect(notes.a.heard.map((h) => [h.source, h.text])).toEqual([
    ['computer', 'The map is late'],
    ['computer', 'because of the fog'],
    ['microphone', 'I see'],
  ])
})

it('puts what began earlier before what was written down first', async () => {
  const t = taker()
  await t.start('a', ['microphone', 'computer'])
  ear.on.speech('computer')
  vi.advanceTimersByTime(1000)
  ear.say('Mm.')
  ear.on.text('A long thought.', 'computer')
  expect(words()).toEqual(['A long thought.', 'Mm.'])
})

it('answers a question before going on with the summary', async () => {
  const t = taker()
  await t.start('a')
  let signal: AbortSignal | undefined
  sums.mockImplementationOnce((_, how) => {
    signal = how.signal
    return new Promise((_done, no) =>
      how.signal.addEventListener('abort', () => no(new Error('x'))),
    )
  })
  ear.say('word '.repeat(80))
  await vi.advanceTimersByTimeAsync(22_000)
  expect(t.state.summing).toBe('a')
  await t.ask('a', 'Is it?')
  await vi.advanceTimersByTimeAsync(0)
  expect(signal?.aborted).toBe(true)
  expect(notes.a.asked).toMatchObject([{ question: 'Is it?', answer: 'Yes.', by: 'M' }])
  expect(sums).toHaveBeenCalledTimes(2)
  expect([notes.a.summary, t.state.problem]).toEqual(['of 1', undefined])
})

it('says what went wrong, and goes on listening', async () => {
  const t = taker()
  await t.start('a')
  sums.mockRejectedValueOnce(new Error('Ollama isn’t running.'))
  answers.mockRejectedValueOnce(new Error('No.'))
  ear.say('word '.repeat(80))
  await vi.advanceTimersByTimeAsync(22_000)
  expect(t.state.problem).toMatchObject({ about: 'summary', text: 'Ollama isn’t running.' })
  await vi.advanceTimersByTimeAsync(64_000)
  expect([t.state.problem, notes.a.summary]).toEqual([undefined, 'of 1'])
  await t.ask('a', 'Is it?')
  expect(t.state).toMatchObject({ phase: 'listening', problem: { about: 'answer' } })
  expect(notes.a.asked).toEqual([])
})

it('doesn’t write over a summary that was changed meanwhile', async () => {
  const t = taker()
  notes.a.heard = [line(1, 'Words.')]
  const going = t.sumUp('a')
  notes.a = { ...notes.a, summary: 'The user’s', settled: true }
  await going
  expect(notes.a.summary).toBe('The user’s')
})

it('stops for quiet, for another, when deleted, and when the app closes', async () => {
  const t = taker()
  await t.start('a')
  await t.start('b')
  expect([words('a'), t.state.id]).toEqual([['The last words.'], 'b'])
  await vi.advanceTimersByTimeAsync(16 * 60_000)
  expect(t.state).toMatchObject({ phase: 'off', problem: { id: 'b', about: 'listening' } })
  sums.mockClear()
  await t.start('b')
  await t.leave()
  expect([t.state.phase, sums.mock.calls.length]).toEqual(['off', 0])
  expect(words('b')).toHaveLength(2)
  await t.start('a')
  delete notes.a
  ear.say('Anyone?')
  expect([t.state.phase, ear.closed]).toEqual(['off', 1])
  ear.fail = new Error('The microphone is blocked.')
  await t.start('b')
  expect(t.state).toMatchObject({ phase: 'off', problem: { text: 'The microphone is blocked.' } })
})

it('writes the brief once it’s whole', async () => {
  const t = taker()
  await t.prepare('a')
  expect([notes.a.brief, t.state.preparing]).toEqual(['## To ask\n- This', undefined])
})

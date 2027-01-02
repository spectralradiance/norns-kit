import { expect, it, vi } from 'vitest'
import { blankNotes, type NoteAsk, notesFrom } from '../notes/index.ts'
import { noteRuns } from './noteRuns.ts'
import { sumUp } from './notes.ts'

const joined = (...[work, onError]: Parameters<typeof noteRuns>) => {
  const runs = noteRuns(work, onError)
  const model = notesFrom((what, body) => {
    if (what === 'run') return Promise.resolve(runs.run(body as NoteAsk))
    runs.stop((body as { run: string }).run)
    return Promise.resolve(new Response())
  })
  return { runs, model }
}
const work = (stop = new AbortController()) => ({ signal: stop.signal, onText: vi.fn() })

it('tells the page what comes, as it comes', async () => {
  const { model } = joined((asked, _, tell) => {
    tell({ type: 'text', text: 'Yes' })
    tell({ type: 'answer', answer: `${asked.question} Yes.`, by: 'a model' })
    return Promise.resolve()
  })
  const w = work()
  expect(await model.answer('n', 'Really?', w)).toMatchObject({ answer: 'Really? Yes.' })
  expect(w.onText).toHaveBeenCalledWith('Yes')
  await expect(model.prepare('n', work())).rejects.toThrow('Nothing came of it.')
})

it('tells what went wrong, to the page and the app', async () => {
  const wrong = vi.fn()
  const { model } = joined(() => Promise.reject(new Error('No model.')), wrong)
  await expect(model.prepare('n', work())).rejects.toThrow('No model.')
  expect(wrong).toHaveBeenCalledOnce()
})

it('stops one from the page, and all of them from the app', async () => {
  const stopped: string[] = []
  const { model, runs } = joined(
    (asked, signal) =>
      new Promise((_, no) =>
        signal.addEventListener('abort', () => {
          stopped.push(asked.id)
          no(new Error('Stopped.'))
        }),
      ),
  )
  const stop = new AbortController()
  const one = model.prepare('one', work(stop)).catch(String)
  const two = model.prepare('two', work()).catch(String)
  await new Promise((r) => setTimeout(r, 20))
  stop.abort()
  await one
  expect(stopped).toEqual(['one'])
  await runs.stopAll()
  expect(await two).toContain('Stopped.')
  expect(stopped).toEqual(['one', 'two'])
})

it('takes out a dash too many, and not a checkbox', async () => {
  const { summary } = await sumUp({
    choice: { id: 'm', provider: 'ollama', model: 'm', name: 'M' },
    notes: {
      ...blankNotes(),
      heard: [{ at: '2027-01-04T10:00:00.000Z', text: 'We meet on the eighteenth.' }],
    },
    occasion: { what: 'a talk', facts: '' },
    whole: true,
    ask: () =>
      Promise.resolve({
        message: { role: 'assistant', text: '## To do\n- [ ] Call\n- - Meet again' },
        stop: 'end',
        usage: {},
      }),
  })
  expect(summary).toBe('## To do\n- [ ] Call\n- Meet again')
})

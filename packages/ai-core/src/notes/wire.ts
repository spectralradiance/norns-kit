import type { NoteTaker, TakerOptions } from './taker.ts'

/** What the page asks the app's desktop part for. `run` is for stopping it. */
export interface NoteAsk {
  run: string
  /** Of the notes, as the app knows them. */
  id: string
  do: 'sum-up' | 'ask' | 'prepare'
  /** To sum up everything again. */
  whole?: boolean
  question?: string
}
/** What comes of it, a line of JSON each. */
export type NoteSaid =
  | { type: 'text'; text: string }
  | { type: 'summary'; summary: string; summed: number }
  | { type: 'answer'; answer: string; by: string }
  | { type: 'brief'; brief: string }
  | { type: 'problem'; text: string }

/** Hears an answer as it comes, a line of JSON at a time. */
export async function eachLine<T>(response: Response, hear: (line: T) => void) {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    const { done, value = '' } = await reader.read()
    const lines = (rest + value).split('\n')
    rest = lines.pop()!
    for (const line of lines) hear(JSON.parse(line) as T)
    if (done) return
  }
}

/**
 * What a `NoteTaker` needs of a model, when the model is reached in the app's desktop part: `noteRuns` in
 * `/models` is the other end. `post` sends the body there, and rejects if it's refused. What the user has
 * changed should be written down first, as it's read there.
 */
export function notesFrom(
  post: (what: 'run' | 'stop', body: object) => Promise<Response>,
): Required<Pick<TakerOptions, 'sumUp' | 'answer' | 'prepare'>> {
  async function run<T extends NoteSaid['type']>(
    wanted: T,
    asked: Omit<NoteAsk, 'run'>,
    { signal, onText }: { signal: AbortSignal; onText?: (text: string) => void },
  ) {
    const id = crypto.randomUUID()
    const stop = () => void post('stop', { run: id }).catch(() => {})
    signal.addEventListener('abort', stop, { once: true })
    let got: NoteSaid | undefined
    try {
      await eachLine<NoteSaid>(await post('run', { ...asked, run: id }), (said) => {
        if (said.type === 'problem') throw new Error(said.text)
        if (said.type === 'text') onText?.(said.text)
        else got = said
      })
    } finally {
      signal.removeEventListener('abort', stop)
    }
    if (got?.type !== wanted) throw new Error('Nothing came of it.')
    return got as Extract<NoteSaid, { type: T }>
  }
  return {
    sumUp: (id, { whole, signal }) => run('summary', { id, do: 'sum-up', whole }, { signal }),
    answer: (id, question, work) => run('answer', { id, do: 'ask', question }, work),
    prepare: async (id, work) => (await run('brief', { id, do: 'prepare' }, work)).brief,
  }
}

/** Whether it's doing anything that locking or closing would cut short. */
export const isBusy = ({ state }: Pick<NoteTaker, 'state'>) =>
  state.phase !== 'off' || !!(state.summing || state.answering || state.preparing)

import type { NoteAsk, NoteSaid } from '../notes/wire.ts'

/**
 * The desktop end of `notesFrom`: does what's asked about some notes, and tells of it as it comes. What
 * goes wrong is told to the page, and to `onError` if that's given: it can have the user's words in it.
 */
export function noteRuns(
  work: (asked: NoteAsk, signal: AbortSignal, tell: (said: NoteSaid) => void) => Promise<void>,
  onError: (error: unknown) => void = () => {},
) {
  const going = new Map<string, { stop: AbortController; done: Promise<void> }>()
  return {
    run(asked: NoteAsk): Response {
      const stop = new AbortController()
      const encoder = new TextEncoder()
      let listening = true
      const stream = new ReadableStream<Uint8Array>({
        // Nobody would keep what came of it.
        cancel: () => {
          listening = false
          stop.abort()
        },
        start(to) {
          const tell = (said: NoteSaid) => {
            if (listening) to.enqueue(encoder.encode(JSON.stringify(said) + '\n'))
          }
          const done = Promise.resolve()
            .then(() => work(asked, stop.signal, tell))
            .catch((e: unknown) => {
              onError(e)
              tell({ type: 'problem', text: e instanceof Error ? e.message : String(e) })
            })
            .then(() => {
              going.delete(asked.run)
              if (listening) to.close()
            })
          going.set(asked.run, { stop, done })
        },
      })
      return new Response(stream, { headers: { 'content-type': 'application/x-ndjson' } })
    },
    stop: (run: string) => going.get(run)?.stop.abort(),
    /** Resolves once nothing is being done any more. */
    async stopAll() {
      const all = [...going.values()]
      for (const { stop } of all) stop.abort()
      await Promise.all(all.map(({ done }) => done))
    },
  }
}

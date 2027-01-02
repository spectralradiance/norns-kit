import type { HistoryEntry } from '../entries.ts'
import { runTool, type Tool } from '../tools.ts'
import { askModel } from './ask.ts'
import { type Message, type ModelChoice, ModelError, type ToolResult, type Usage } from './types.ts'

/** What's going on, as it goes. */
export type Happening =
  | { type: 'text'; text: string }
  /** A tool is being used. */
  | { type: 'using'; name: string }
  /** A message is whole, and has been added to the conversation. */
  | { type: 'message'; message: Message }

export interface Conversation {
  app: string
  choice: ModelChoice
  key?: string
  system: string
  tools: readonly Tool[]
  /** Ends with what the user said. What comes of it is added. */
  messages: Message[]
  /** Puts an entry in the AI history: one for each tool used, and one for the answer. */
  keep: (entry: HistoryEntry) => Promise<unknown>
  on: (happening: Happening) => void
  signal?: AbortSignal
  ask?: typeof askModel
}

/** More than any answer should need, in case a model goes round in circles. */
const MOST_STEPS = 30

const firstWords = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > 80 ? `${line.slice(0, 79)}…` : line
}

/**
 * Has a model answer, letting it use the tools until it's done. However it ends, the conversation
 * is left so that it can go on: what was said before a stop or an error stays, and every call has a
 * result.
 */
export async function converse(conversation: Conversation): Promise<void> {
  const { app, choice, key, system, tools, messages, keep, on, signal } = conversation
  const { ask = askModel } = conversation
  const at = new Date().toISOString()
  const asked = messages.findLast((m) => m.role === 'user')
  const usage: Required<Usage> = { input: 0, output: 0 }
  let answeredBy: string | undefined
  let error: string | undefined
  const add = (message: Message) => {
    messages.push(message)
    on({ type: 'message', message })
  }

  try {
    for (let step = 0; ; step++) {
      if (step === MOST_STEPS)
        throw new ModelError(
          'request',
          `It stopped after ${MOST_STEPS} steps. Ask it to go on if it wasn’t done.`,
        )
      let soFar = ''
      const reply = await ask({
        choice,
        key,
        system,
        tools,
        messages,
        signal,
        onText: (text) => {
          soFar += text
          on({ type: 'text', text })
        },
      }).catch((e: unknown) => {
        // An answer that was declined is taken back; otherwise the words that came are kept.
        if (soFar.trim() && !(e instanceof ModelError && e.problem === 'refused'))
          add({ role: 'assistant', text: soFar })
        throw e
      })
      usage.input += reply.usage.input ?? 0
      usage.output += reply.usage.output ?? 0
      answeredBy = reply.answeredBy ?? answeredBy
      const { calls } = reply.message
      if (reply.message.text || calls) add(reply.message)
      if (reply.stop === 'length')
        throw new ModelError('too-long', 'The answer ran out of room. Ask it to go on.')
      if (!calls) return

      const results: ToolResult[] = []
      for (const { id, name, input } of calls) {
        if (signal?.aborted) {
          const content = 'The user stopped this before it was done.'
          results.push({ id, name, content, isError: true, summary: 'Stopped' })
          continue
        }
        on({ type: 'using', name })
        const { content, isError, entry } = await runTool(tools, name, input, {
          app,
          by: choice.name,
        })
        // What was done was done, so a history that can't be written to doesn't undo the answer.
        await keep({ ...entry, model: choice.model }).catch((e: unknown) => console.error(e))
        const { summary, changes } = entry
        const more = changes ? { changes, entry: entry.id } : {}
        results.push({ id, name, content, isError, summary, ...more })
      }
      add({ role: 'tools', results })
      if (signal?.aborted) throw new ModelError('stopped', 'Stopped.')
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
    throw e
  } finally {
    const entry: HistoryEntry = {
      id: crypto.randomUUID(),
      at,
      app,
      by: choice.name,
      did: 'chat',
      summary: `Was asked “${firstWords(asked?.role === 'user' ? asked.text : '')}”`,
      model: answeredBy ?? choice.model,
      usage,
      ...(error ? { error } : {}),
    }
    await keep(entry).catch((e: unknown) => console.error(e))
  }
}

import { createHash } from 'node:crypto'
import type { Tool } from '../tools.ts'
import { type Message, ModelError, type ModelChoice, PROVIDERS, sentTo } from './types.ts'

/** The user's words, with the app's note after them. */
export const said = ({ text, note }: Extract<Message, { role: 'user' }>) =>
  note ? `${text}\n\n(${note})` : text

export const setupOf = (system: string, tools: readonly Tool[]) =>
  createHash('sha256')
    .update(JSON.stringify([system, tools.map((t) => [t.name, t.description, t.input])]))
    .digest('hex')
    .slice(0, 16)

export const whoRuns = (choice: Pick<ModelChoice, 'provider' | 'model' | 'baseUrl'>) =>
  choice.provider === 'ollama' ? 'Ollama' : (sentTo(choice) ?? PROVIDERS[choice.provider])

/** An error a provider answered with, by its HTTP status. */
export function problemOf(
  who: string,
  status: number | undefined,
  detail: string,
  cause?: unknown,
) {
  const [problem, text]: [ConstructorParameters<typeof ModelError>[0], string] =
    status === 401 || status === 403
      ? ['key', `${who} didn’t accept the key.`]
      : status === 429
        ? ['limit', `${who} says to wait: too much was asked at once, or the account has run out.`]
        : status === 413 || /too long|context.{0,12}(length|window|size)/i.test(detail)
          ? ['too-long', 'This conversation is longer than the model can take. Start a new one.']
          : status === undefined || status >= 500
            ? ['unavailable', `${who} can’t be reached just now.`]
            : ['request', `${who} couldn’t take this.`]
  return new ModelError(
    problem,
    detail && problem !== 'too-long' ? `${text} (${detail})` : text,
    cause,
  )
}

export const stopped = (cause?: unknown) => new ModelError('stopped', 'Stopped.', cause)

/** Asks over HTTP, and gives the answer once it's known to be one. */
export async function request(
  who: string,
  url: string,
  init: RequestInit,
  refusal = problemOf,
): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (e) {
    if (init.signal?.aborted) throw stopped(e)
    throw problemOf(who, undefined, '', e)
  }
  if (response.ok) return response
  const text = await response.text().catch(() => '')
  throw refusal(who, response.status, errorText(text))
}

/** What's said in an error's body, which every host puts somewhere else. */
export function errorText(body: string) {
  try {
    const parsed = JSON.parse(body) as unknown
    const { error, message } = ((Array.isArray(parsed) ? parsed[0] : parsed) ?? {}) as {
      error?: string | { message?: string }
      message?: string
    }
    return (typeof error === 'string' ? error : error?.message) ?? message ?? ''
  } catch {
    return body.trim().startsWith('<') ? '' : body.trim().slice(0, 300)
  }
}

/** The lines of an answer, as they come. */
export async function* linesOf(who: string, response: Response, signal?: AbortSignal) {
  const decoder = new TextDecoder()
  let rest = ''
  try {
    for await (const chunk of response.body ?? []) {
      const lines = (rest + decoder.decode(chunk as Uint8Array, { stream: true })).split(/\r?\n/)
      rest = lines.pop()!
      yield* lines
    }
  } catch (e) {
    if (signal?.aborted) throw stopped(e)
    throw problemOf(who, undefined, 'the connection was lost', e)
  }
  if (rest) yield rest
}

/** A call's input, which some models get wrong; left as text, it's refused by `runTool`. */
export function inputOf(text: string): unknown {
  try {
    return JSON.parse(text || '{}') as unknown
  } catch {
    return text
  }
}

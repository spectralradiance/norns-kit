import { createHash } from 'node:crypto'
import { request as overHttp } from 'node:http'
import { request as overHttps } from 'node:https'
import { Readable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import {
  type Message,
  ModelError,
  type ModelChoice,
  PROVIDERS,
  sentTo,
  type ToolSpec,
} from './types.ts'

/** The user's words, with the app's note after them. */
export const said = ({ text, note }: Extract<Message, { role: 'user' }>) =>
  note ? `${text}\n\n(${note})` : text

export const setupOf = (system: string, tools: readonly ToolSpec[]) =>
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
          : status === undefined || status >= 500 || status === 408 || status === 409
            ? ['unavailable', `${who} can’t be reached just now.`]
            : ['request', `${who} couldn’t take this.`]
  return new ModelError(
    problem,
    detail && problem !== 'too-long' ? `${text} (${detail})` : text,
    cause,
  )
}

export const stopped = (cause?: unknown) => new ModelError('stopped', 'Stopped.', cause)

interface Asking {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  signal?: AbortSignal
}

/** Long enough to load a large model and read a long text on a slow computer. */
const PATIENCE = 10 * 60_000

/** Like `fetch`, which gives up on a host that says nothing for five minutes. */
const patiently = (url: string, { body, ...init }: Asking) =>
  new Promise<Response>((resolve, reject) => {
    const asking = (url.startsWith('https:') ? overHttps : overHttp)(url, init, (answer) =>
      resolve(
        new Response(Readable.toWeb(answer) as ReadableStream, { status: answer.statusCode }),
      ),
    )
    asking.setTimeout(PATIENCE, () => asking.destroy(new Error('It took too long.')))
    asking.on('error', reject)
    asking.end(body)
  })

/** Asks over HTTP, and gives the answer once it's known to be one. */
export async function request(
  who: string,
  url: string,
  init: Asking,
  refusal = problemOf,
): Promise<Response> {
  let response: Response
  try {
    response = await patiently(url, init)
  } catch (e) {
    if (init.signal?.aborted) throw stopped(e)
    throw problemOf(who, undefined, '', e)
  }
  if (response.ok) return response
  const text = await response.text().catch(() => '')
  throw refusal(who, response.status, errorText(text))
}

/** Tries twice more, a moment apart, when a host is busy or can't be reached. */
export async function again<T>(ask: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  for (let pause = 500; ; pause *= 2) {
    try {
      return await ask()
    } catch (e) {
      const passing =
        e instanceof ModelError && (e.problem === 'unavailable' || e.problem === 'limit')
      if (!passing || pause > 1000) throw e
      await wait(pause, undefined, { signal }).catch((x: unknown) => {
        throw stopped(x)
      })
    }
  }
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

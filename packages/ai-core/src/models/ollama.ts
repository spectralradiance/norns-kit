import { inputOf, linesOf, problemOf, request, said } from './shared.ts'
import { type Message, ModelError, type Question, type Reply } from './types.ts'

/**
 * Models on this computer, run by Ollama (https://ollama.com). Its own API is used, and not the one
 * like OpenAI's, to set how much of the conversation is held: by default that's little, and the
 * start of anything longer is dropped without a word.
 */
const ADDRESS = 'http://127.0.0.1:11434'
const WHO = 'Ollama'
const LEAST = 8192
/** Left for the answer. */
const ROOM = 4096
/** Fewer than in plain English, as records are full of ids. */
const LETTERS_PER_TOKEN = 3
const MOST_LETTERS_PER_TOKEN = 6

const addressOf = (baseUrl?: string) => (baseUrl ?? ADDRESS).replace(/\/+$/, '')

function refusal(who: string, status: number | undefined, detail: string) {
  if (status === 404)
    return new ModelError(
      'unavailable',
      'Ollama doesn’t have this model. It needs to be downloaded first.',
    )
  if (/does not support tools/.test(detail))
    return new ModelError('unavailable', 'This model can’t use tools, so it can’t do this.')
  return problemOf(who, status, detail)
}
const notThere = (e: unknown, address: string) =>
  e instanceof ModelError && e.problem === 'unavailable' && e.cause
    ? new ModelError('unavailable', `Ollama isn’t running at ${address}.`, e)
    : e

/** A power of two, so that the model isn't loaded again each time the conversation grows. */
export const windowFor = (letters: number, most = Infinity) =>
  Math.min(most, Math.max(LEAST, 2 ** Math.ceil(Math.log2(letters / LETTERS_PER_TOKEN + ROOM))))

export function toOllama(messages: readonly Message[]) {
  return messages.flatMap((m): object[] => {
    if (m.role === 'user') return [{ role: 'user', content: said(m) }]
    if (m.role === 'tools')
      return m.results.map((r) => ({ role: 'tool', tool_name: r.name, content: r.content }))
    return [
      {
        role: 'assistant',
        content: m.text,
        ...(m.calls
          ? { tool_calls: m.calls.map((c) => ({ function: { name: c.name, arguments: c.input } })) }
          : {}),
      },
    ]
  })
}

async function mostFor(address: string, model: string, signal?: AbortSignal) {
  const response = await request(
    WHO,
    `${address}/api/show`,
    { method: 'POST', body: JSON.stringify({ model }), signal },
    refusal,
  )
  const { model_info: info = {} } = (await response.json()) as { model_info?: object }
  const found = Object.entries(info).find(([k]) => k.endsWith('.context_length'))
  return found ? Number(found[1]) : undefined
}

export async function askOllama(question: Question): Promise<Reply> {
  const { choice, system, tools, messages, maxTokens = 2 * ROOM, onText, signal } = question
  const address = addressOf(choice.baseUrl)
  const sent = {
    messages: [...(system ? [{ role: 'system', content: system }] : []), ...toOllama(messages)],
    ...(tools.length
      ? {
          tools: tools.map((t) => ({
            type: 'function',
            function: { name: t.name, description: t.description, parameters: t.input },
          })),
        }
      : {}),
  }
  // In bytes, as letters outside the Latin alphabet are two or three, and about a token each.
  const letters = Buffer.byteLength(JSON.stringify(sent))
  let response: Response
  try {
    const most = await mostFor(address, choice.model, signal)
    // Far too long, by any count. Closer to the limit, Ollama counts for itself and says.
    if (most && letters / MOST_LETTERS_PER_TOKEN > most) throw problemOf(WHO, 413, '')
    response = await request(
      WHO,
      `${address}/api/chat`,
      {
        method: 'POST',
        signal,
        body: JSON.stringify({
          model: choice.model,
          ...sent,
          stream: true,
          // Answers are wanted soon, and these models think for minutes.
          think: choice.think ?? false,
          // Better an error than a conversation without its beginning.
          truncate: false,
          options: {
            ...choice.sampling,
            num_ctx:
              choice.contextSize ??
              Math.min(
                most ?? Infinity,
                Math.max(choice.contextAtLeast ?? 0, windowFor(letters, most)),
              ),
            num_predict: maxTokens,
          },
        }),
      },
      refusal,
    )
  } catch (e) {
    throw notThere(e, address)
  }

  let text = ''
  let reason = ''
  let usage: Reply['usage'] = {}
  const calls: { name: string; input: unknown }[] = []
  for await (const line of linesOf(WHO, response, signal)) {
    if (!line.trim()) continue
    const chunk = JSON.parse(line) as {
      message?: {
        content?: string
        tool_calls?: { function?: { name?: string; arguments?: unknown } }[]
      }
      done?: boolean
      done_reason?: string
      prompt_eval_count?: number
      eval_count?: number
      error?: string
    }
    if (chunk.error) throw refusal(WHO, 500, chunk.error)
    if (chunk.message?.content) {
      text += chunk.message.content
      onText(chunk.message.content)
    }
    for (const { function: f } of chunk.message?.tool_calls ?? [])
      calls.push({
        name: f?.name ?? '',
        input: typeof f?.arguments === 'string' ? inputOf(f.arguments) : (f?.arguments ?? {}),
      })
    if (chunk.done) {
      reason = chunk.done_reason ?? ''
      usage = { input: chunk.prompt_eval_count, output: chunk.eval_count }
    }
  }
  const ran = reason === 'length' ? [] : calls
  return {
    message: {
      role: 'assistant',
      text,
      ...(ran.length
        ? { calls: ran.map((c) => ({ id: `call_${crypto.randomUUID()}`, ...c })) }
        : {}),
    },
    stop: ran.length ? 'tools' : reason === 'length' ? 'length' : 'end',
    usage,
  }
}

/** Those that can use tools, where Ollama says. */
export async function ollamaModels(baseUrl?: string) {
  try {
    const response = await request(WHO, `${addressOf(baseUrl)}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    })
    const { models = [] } = (await response.json()) as {
      models?: { model: string; capabilities?: string[] }[]
    }
    return models
      .filter((m) => m.capabilities?.includes('tools') ?? true)
      .map(({ model }) => ({ model, name: model }))
  } catch (e) {
    if (e instanceof ModelError && e.problem === 'stopped')
      throw new ModelError('unavailable', 'Ollama isn’t answering.', e)
    throw notThere(e, addressOf(baseUrl))
  }
}

import { again, inputOf, linesOf, problemOf, request, said, setupOf, whoRuns } from './shared.ts'
import { type Message, type ModelChoice, ModelError, type Question, type Reply } from './types.ts'

/**
 * OpenAI's Chat Completions, which Google and most hosts of open models answer to as well. The
 * model's name is whatever the host calls it.
 */
const ADDRESS = {
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
}

/** A call as the host gave it. Google's carry a signature, which it wants back. */
interface Call {
  index?: number
  id?: string
  type?: 'function'
  function?: { name?: string; arguments?: string }
  [more: string]: unknown
}
interface Chunk {
  choices?: {
    delta?: { content?: string | null; reasoning_content?: string; tool_calls?: Call[] }
    finish_reason?: string | null
  }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null
  error?: { message?: string; code?: unknown }
}

type Where = Pick<ModelChoice, 'provider' | 'baseUrl'>
const addressOf = ({ provider, baseUrl }: Where) => {
  const address = baseUrl ?? ADDRESS[provider as keyof typeof ADDRESS]
  if (!address) throw new ModelError('request', 'This model’s host has no address.')
  return address.replace(/\/+$/, '')
}
const headers = (where: Where, key: string | undefined) => {
  if (!key && where.provider !== 'compatible')
    throw new ModelError('key', `There’s no key for ${whoRuns({ ...where, model: '' })} yet.`)
  return {
    'content-type': 'application/json',
    ...(key ? { authorization: `Bearer ${key}` } : {}),
  }
}

export function toOpenAI(messages: readonly Message[], choice: ModelChoice) {
  return messages.flatMap((m): object[] => {
    if (m.role === 'user') return [{ role: 'user', content: said(m) }]
    if (m.role === 'tools')
      return m.results.map((r) => ({ role: 'tool', tool_call_id: r.id, content: r.content }))
    const mine = m.own?.provider === choice.provider && m.own.model === choice.model
    const calls = m.calls?.map((c) => ({
      id: c.id,
      type: 'function',
      function: { name: c.name, arguments: JSON.stringify(c.input) },
    }))
    return [
      {
        role: 'assistant',
        content: m.text || null,
        ...(calls ? { tool_calls: calls } : {}),
        ...(mine ? (m.own!.content as object) : {}),
      },
    ]
  })
}

export async function askOpenAI(question: Question): Promise<Reply> {
  const { choice, key, system, tools, messages, maxTokens, onText, signal } = question
  const who = whoRuns(choice)
  const asking = {
    method: 'POST' as const,
    headers: headers(choice, key),
    signal,
    body: JSON.stringify({
      model: choice.model,
      messages: [
        ...(system ? [{ role: 'system', content: system }] : []),
        ...toOpenAI(messages, choice),
      ],
      // An empty list is refused.
      ...(tools.length
        ? {
            tools: tools.map((t) => ({
              type: 'function',
              function: { name: t.name, description: t.description, parameters: t.input },
            })),
          }
        : {}),
      // OpenAI's own newer models only know the first of these, and most other hosts the second.
      ...(maxTokens
        ? { [choice.provider === 'openai' ? 'max_completion_tokens' : 'max_tokens']: maxTokens }
        : {}),
      stream: true,
      stream_options: { include_usage: true },
    }),
  }
  const response = await again(
    () => request(who, `${addressOf(choice)}/chat/completions`, asking),
    signal,
  )

  let text = ''
  let reasoning = ''
  let reason = ''
  let usage: Reply['usage'] = {}
  const calls: Call[] = []
  for await (const line of linesOf(who, response, signal)) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (!data || data === '[DONE]') continue
    const chunk = JSON.parse(data) as Chunk
    if (chunk.error) throw problemOf(who, undefined, chunk.error.message ?? '')
    if (chunk.usage)
      usage = { input: chunk.usage.prompt_tokens, output: chunk.usage.completion_tokens }
    const { delta, finish_reason } = chunk.choices?.[0] ?? {}
    if (finish_reason) reason = finish_reason
    if (delta?.content) {
      text += delta.content
      onText(delta.content)
    }
    reasoning += delta?.reasoning_content ?? ''
    for (const part of delta?.tool_calls ?? []) {
      // A call comes in parts. They share an index, though not every host counts them, so a new id
      // is a new call too.
      const { index = 0, function: f, ...more } = part
      let call = calls.findLast((c) => c.index === index)
      if (!call || (part.id && call.id && part.id !== call.id))
        calls.push((call = { index, function: { name: '', arguments: '' } }))
      Object.assign(call, Object.fromEntries(Object.entries(more).filter(([, v]) => v)))
      call.function!.name += f?.name ?? ''
      call.function!.arguments += f?.arguments ?? ''
    }
  }
  if (!reason && !text && !calls.length) throw problemOf(who, undefined, 'nothing came back')
  if (reason === 'content_filter') throw new ModelError('refused', `${who} held back this answer.`)

  const ran = reason === 'length' ? [] : calls
  const own = ran.map((c) => {
    const { index: _, ...call } = c
    return { ...call, type: 'function', id: c.id || `call_${crypto.randomUUID()}` }
  })
  // One that can't be read is answered with an error. Some hosts would refuse to have it back.
  const back = own.map((c) => {
    const readable = typeof inputOf(c.function!.arguments!) !== 'string'
    return readable ? c : { ...c, function: { ...c.function, arguments: '{}' } }
  })
  return {
    message: {
      role: 'assistant',
      text,
      ...(own.length
        ? {
            calls: own.map((c) => ({
              id: c.id,
              name: c.function!.name!,
              input: inputOf(c.function!.arguments!),
            })),
            own: {
              provider: choice.provider,
              model: choice.model,
              setup: setupOf(system, tools),
              // Some models that reason want that back too while they use tools.
              content: { tool_calls: back, ...(reasoning ? { reasoning_content: reasoning } : {}) },
            },
          }
        : {}),
    },
    stop: own.length ? 'tools' : reason === 'length' ? 'length' : 'end',
    usage,
  }
}

export async function openAIModels(where: Where, key: string | undefined) {
  const response = await request(whoRuns({ ...where, model: '' }), `${addressOf(where)}/models`, {
    headers: headers(where, key),
  })
  const { data = [] } = (await response.json()) as { data?: { id: string }[] }
  return data
    .map(({ id }) => ({ model: id, name: id.replace(/^models\//, '') }))
    .toSorted((a, b) => a.name.localeCompare(b.name))
}

import Anthropic, { APIConnectionError, APIError, APIUserAbortError } from '@anthropic-ai/sdk'
import { problemOf, said, setupOf, stopped } from './shared.ts'
import { type Message, ModelError, type Question, type Reply } from './types.ts'

type Block = Anthropic.Beta.Messages.BetaContentBlock
type Sent = Anthropic.Beta.Messages.BetaMessageParam

const WHO = 'Anthropic'
/** Models whose refusals Anthropic can pass to another Claude model, which it recommends. */
const CAN_FALL_BACK = /^claude-(fable-5-[12]|opus-5(-[56])?|sonnet-5-[56])$/
const FALL_BACK = 'server-side-fallback-2026-07-01'
const thinking = (b: Block) => b.type === 'thinking' || b.type === 'redacted_thinking'

const clientFor = (key: string | undefined, baseURL?: string) => {
  if (!key) throw new ModelError('key', 'There’s no key for Anthropic yet.')
  // Only the user's own choices here, and nothing from the computer's environment.
  return new Anthropic({
    apiKey: key,
    authToken: null,
    baseURL: baseURL ?? 'https://api.anthropic.com',
  })
}

function asProblem(e: unknown, signal?: AbortSignal) {
  if (e instanceof ModelError) return e
  if (signal?.aborted || e instanceof APIUserAbortError) return stopped(e)
  if (e instanceof APIConnectionError) return problemOf(WHO, undefined, '', e)
  if (e instanceof APIError) {
    const body = e.error as { error?: { message?: string } } | undefined
    return problemOf(WHO, e.status as number | undefined, body?.error?.message ?? e.message, e)
  }
  return problemOf(WHO, undefined, e instanceof Error ? e.message : String(e), e)
}

/** Where the model that answered took over, if another declined partway. */
const takenOver = (content: Block[]) => content.findLastIndex((b) => b.type === 'fallback')

/**
 * A turn as it can be sent back. What a model that declined had begun isn't taken back, and nor is
 * a call that was never run.
 */
const keepable = (content: Block[], ran: boolean) => {
  const from = takenOver(content)
  return content.filter(
    (b, i) =>
      !(i < from && (thinking(b) || b.type === 'tool_use')) && (ran || b.type !== 'tool_use'),
  )
}

/**
 * The conversation as Claude takes it. Its own turns go back exactly as they came, its thinking
 * included, as it checks that nothing before that has changed. So when the app's instructions or
 * tools have, such as in a new version, the thinking up to there is left out.
 */
export function toClaude(messages: readonly Message[], setup: string): Sent[] {
  const changed = messages.findLastIndex(
    (m) => m.role === 'assistant' && m.own?.provider === 'anthropic' && m.own.setup !== setup,
  )
  return messages.flatMap((m, i): Sent[] => {
    if (m.role === 'user') return [{ role: 'user', content: said(m) }]
    if (m.role === 'tools')
      return [
        {
          role: 'user',
          content: m.results.map((r) => ({
            type: 'tool_result',
            tool_use_id: r.id,
            content: r.content,
            is_error: r.isError,
          })),
        },
      ]
    const own = m.own?.provider === 'anthropic' ? (m.own.content as Block[]) : undefined
    const content = own
      ? i <= changed
        ? own.filter((b) => !thinking(b))
        : own
      : [
          ...(m.text ? [{ type: 'text' as const, text: m.text }] : []),
          ...(m.calls ?? []).map((c) => ({
            type: 'tool_use' as const,
            id: c.id,
            name: c.name,
            input: c.input,
          })),
        ]
    return content.length
      ? [{ role: 'assistant', content: content as Extract<Sent, { role: 'assistant' }>['content'] }]
      : []
  })
}

export async function askClaude(question: Question): Promise<Reply> {
  const {
    choice,
    key,
    system,
    tools,
    messages,
    maxTokens = 32_000,
    once,
    onText,
    signal,
  } = question
  const client = clientFor(key, choice.baseUrl)
  const setup = setupOf(system, tools)
  let final: Anthropic.Beta.Messages.BetaMessage
  try {
    // Thinking isn't mentioned: current models do as much as is needed, and some take no setting.
    const stream = client.beta.messages.stream(
      {
        model: choice.model,
        max_tokens: maxTokens,
        ...(system ? { system } : {}),
        messages: toClaude(messages, setup),
        // What's the same as last time is read again at a tenth of the price or less.
        ...(once ? {} : { cache_control: { type: 'ephemeral' as const } }),
        // Inputs are short, so they're left to be checked before they're sent (no eager streaming).
        ...(tools.length
          ? {
              tools: tools.map((t) => ({
                name: t.name,
                description: t.description,
                input_schema: t.input as unknown as Anthropic.Beta.Messages.BetaTool.InputSchema,
              })),
            }
          : {}),
        ...(choice.effort
          ? { output_config: { effort: choice.effort as 'low' | 'medium' | 'high' } }
          : {}),
        ...(CAN_FALL_BACK.test(choice.model) && choice.fallbacks !== false
          ? { betas: [FALL_BACK], fallbacks: 'default' as const }
          : {}),
      },
      { signal },
    )
    stream.on('text', onText)
    final = await stream.finalMessage()
  } catch (e) {
    throw asProblem(e, signal)
  }
  const { content, stop_reason: reason, usage } = final
  if (reason === 'refusal')
    throw new ModelError(
      'refused',
      'Claude declined to answer that. You could put it another way, or start a new chat.',
    )
  if (reason === 'model_context_window_exceeded') throw problemOf(WHO, 413, '')
  const ran = reason === 'tool_use'
  const own = keepable(content, ran)
  const calls = own.flatMap((b) =>
    b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : [],
  )
  return {
    message: {
      role: 'assistant',
      text: own.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''),
      ...(calls.length ? { calls } : {}),
      own: { provider: 'anthropic', model: choice.model, setup, content: own },
    },
    stop: calls.length ? 'tools' : reason === 'max_tokens' ? 'length' : 'end',
    usage: {
      input:
        usage.input_tokens +
        (usage.cache_read_input_tokens ?? 0) +
        (usage.cache_creation_input_tokens ?? 0),
      output: usage.output_tokens,
    },
    ...(final.model === choice.model ? {} : { answeredBy: final.model }),
  }
}

export async function claudeModels(key: string | undefined, baseUrl?: string) {
  const client = clientFor(key, baseUrl)
  try {
    const found = []
    for await (const m of client.models.list({ limit: 100 })) {
      const effort = m.capabilities?.effort
      const efforts = (['low', 'medium', 'high', 'xhigh', 'max'] as const).filter(
        (level) => effort?.supported && effort[level]?.supported,
      )
      found.push({
        model: m.id,
        name: m.display_name,
        ...(efforts.length ? { efforts, effort: 'medium' } : {}),
      })
    }
    return found
  } catch (e) {
    throw asProblem(e)
  }
}

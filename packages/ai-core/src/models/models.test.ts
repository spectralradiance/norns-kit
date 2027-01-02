import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type { HistoryEntry } from '../entries.ts'
import type { Tool } from '../tools.ts'
import { askInOrder, askModel, converse, findModels, type Happening, type Trying } from './index.ts'
import { windowFor } from './ollama.ts'
import { keyName, type Message, type ModelChoice, ModelError, sentTo } from './types.ts'

/** A host that gives these answers in turn, and remembers what it was sent. */
interface Asked {
  url: string
  headers: IncomingMessage['headers']
  body: any
}
type Answer = string | { status: number; body: unknown } | 'hang'
const servers: Server[] = []
async function host(...answers: Answer[]) {
  const asked: Asked[] = []
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += String(chunk)
    asked.push({ url: req.url!, headers: req.headers, body: JSON.parse(text || '{}') })
    const answer = answers.shift() ?? { status: 500, body: {} }
    if (answer === 'hang') return void res.write('\n')
    const [status, body] =
      typeof answer === 'string' ? [200, answer] : [answer.status, JSON.stringify(answer.body)]
    const type = typeof answer !== 'string' ? 'application/json' : 'text/event-stream'
    res.writeHead(status, { 'content-type': type, 'x-should-retry': 'false' }).end(body)
  })
  servers.push(server)
  await new Promise<void>((up) => server.listen(0, '127.0.0.1', up))
  return { asked, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
}
afterEach(() => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections()
    s.close()
  }
})

const sse = (...data: object[]) =>
  data
    .map((d) => `${'type' in d ? `event: ${String(d.type)}\n` : ''}data: ${JSON.stringify(d)}\n\n`)
    .join('')
const claude = (stop_reason: string, blocks: any[], model = 'claude-opus-5-6') =>
  sse(
    {
      type: 'message_start',
      message: {
        id: 'msg',
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 90 },
      },
    },
    ...blocks.flatMap((b, index) => [
      {
        type: 'content_block_start',
        index,
        content_block:
          b.type === 'text'
            ? { ...b, text: '' }
            : b.type === 'tool_use'
              ? { ...b, input: {} }
              : b.type === 'thinking'
                ? { ...b, signature: '' }
                : b,
      },
      ...(b.type === 'text'
        ? [{ type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } }]
        : b.type === 'tool_use'
          ? [
              {
                type: 'content_block_delta',
                index,
                delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) },
              },
            ]
          : b.type === 'thinking'
            ? [
                {
                  type: 'content_block_delta',
                  index,
                  delta: { type: 'signature_delta', signature: b.signature },
                },
              ]
            : []),
      { type: 'content_block_stop', index },
    ]),
    { type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 20 } },
    { type: 'message_stop' },
  )
const thought = (signature: string) => ({ type: 'thinking', thinking: '', signature })
const words = (text: string) => ({ type: 'text', text })
const use = (id: string, input: object) => ({ type: 'tool_use', id, name: 'add', input })

const openai = (finish_reason: string | null, ...deltas: object[]) =>
  sse(
    ...deltas.map((delta) => ({ choices: [{ delta, finish_reason: null }] })),
    { choices: [{ delta: {}, finish_reason }] },
    { choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } },
  ) + 'data: [DONE]\n\n'
const lines = (...data: object[]) => data.map((d) => JSON.stringify(d) + '\n').join('')

const choiceOf = (provider: ModelChoice['provider'], baseUrl: string): ModelChoice => ({
  id: 'c',
  provider,
  model: provider === 'anthropic' ? 'claude-opus-5-6' : 'some-model',
  name: 'A model',
  baseUrl,
})

function talk(choice: ModelChoice, messages: Message[] = [{ role: 'user', text: 'Add milk' }]) {
  const added: unknown[] = []
  const add: Tool = {
    name: 'add',
    description: 'Adds a thing.',
    input: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    run: async ({ name }) => {
      added.push(name)
      return {
        content: `Added ${name}`,
        summary: `Added “${name}”`,
        changes: [{ path: 'a', before: null, after: name }],
      }
    },
  }
  const history: HistoryEntry[] = []
  const seen: Happening[] = []
  const go = (more: Partial<Parameters<typeof converse>[0]> = {}) =>
    converse({
      app: 'test',
      choice,
      key: 'k',
      system: 'Be plain.',
      tools: [add],
      messages,
      keep: async (e) => history.push(e),
      on: (h) => seen.push(h),
      ...more,
    })
  return { added, history, messages, seen, go }
}
const problem = (p: Promise<unknown>) =>
  p.then(
    () => 'none',
    (e: unknown) => (e instanceof ModelError ? e.problem : e),
  )

describe('Claude', () => {
  it('uses a tool, and gets its own turn back just as it was', async () => {
    const turn = [thought('s1'), words('One moment. '), use('t1', { name: 'milk' })]
    const { asked, baseUrl } = await host(
      claude('tool_use', turn),
      claude('end_turn', [words('Done.')]),
    )
    const t = talk({ ...choiceOf('anthropic', baseUrl), effort: 'low' })
    await t.go()

    expect(t.added).toEqual(['milk'])
    expect(t.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tools', 'assistant'])
    expect(t.seen.flatMap((h) => (h.type === 'text' ? [h.text] : []))).toEqual([
      'One moment. ',
      'Done.',
    ])
    const [first, second] = asked
    expect(first.body).toMatchObject({
      model: 'claude-opus-5-6',
      output_config: { effort: 'low' },
      fallbacks: 'default',
      stream: true,
    })
    expect(first.headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01')
    expect(second.body.messages.slice(0, 1)).toEqual(first.body.messages)
    expect(second.body.messages[1]).toEqual({ role: 'assistant', content: turn })
    expect(second.body.messages[2].content).toEqual([
      { type: 'tool_result', tool_use_id: 't1', content: 'Added milk', is_error: false },
    ])
    expect(t.history).toMatchObject([
      { did: 'add', by: 'A model', model: 'claude-opus-5-6', summary: 'Added “milk”' },
      { did: 'chat', summary: 'Was asked “Add milk”', usage: { input: 200, output: 40 } },
    ])
  })

  it('leaves out old thinking once the instructions have changed', async () => {
    const answer = claude('end_turn', [thought('s1'), words('Hello')])
    const { asked, baseUrl } = await host(answer, answer, answer)
    const t = talk(choiceOf('anthropic', baseUrl))
    await t.go()
    t.messages.push({ role: 'user', text: 'And now?', note: 'Today is Friday.' })
    await t.go()
    expect(asked[1].body.messages[1].content).toEqual([thought('s1'), words('Hello')])
    expect(asked[1].body.messages[2].content).toBe('And now?\n\n(Today is Friday.)')
    t.messages.push({ role: 'user', text: 'Again' })
    await t.go({ system: 'Be brief.' })
    expect(asked[2].body.messages[1].content).toEqual([words('Hello')])
    expect(asked[2].body.messages[3].content).toEqual([words('Hello')])
  })

  it('doesn’t run or keep what a model that declined had begun', async () => {
    const over = { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } }
    const { baseUrl } = await host(
      claude('tool_use', [
        thought('s1'),
        words('So: '),
        use('t1', { name: 'no' }),
        over,
        thought('s2'),
        use('t2', { name: 'yes' }),
      ]),
      claude('end_turn', [words('Done.')], 'claude-opus-5-5'),
    )
    const t = talk(choiceOf('anthropic', baseUrl))
    await t.go()
    expect(t.added).toEqual(['yes'])
    expect(t.messages[1]).toMatchObject({
      own: { content: [words('So: '), over, thought('s2'), use('t2', { name: 'yes' })] },
    })
    expect(t.history.at(-1)).toMatchObject({ model: 'claude-opus-5-5' })
  })

  it('runs nothing from a turn that was cut short', async () => {
    const { baseUrl } = await host(
      claude('max_tokens', [words('I will'), use('t1', { name: 'mi' })]),
    )
    const t = talk(choiceOf('anthropic', baseUrl))
    expect(await problem(t.go())).toBe('too-long')
    expect(t.added).toEqual([])
    expect(t.messages[1]).toMatchObject({ text: 'I will', own: { content: [words('I will')] } })
  })

  it('says what went wrong', async () => {
    const error = (message: string) => ({ type: 'error', error: { type: 'x', message } })
    const { baseUrl } = await host(
      { status: 401, body: error('bad key') },
      { status: 400, body: error('prompt is too long: 9 tokens') },
      claude('refusal', [words('Well')]),
    )
    const t = talk(choiceOf('anthropic', baseUrl))
    expect(await problem(t.go())).toBe('key')
    expect(await problem(t.go())).toBe('too-long')
    expect(await problem(t.go())).toBe('refused')
    expect(t.messages).toHaveLength(1)
    expect(await problem(t.go({ key: undefined }))).toBe('key')
    expect(t.history.every((e) => e.error)).toBe(true)
  })

  it('lists the models there are, with how much thought each can give', async () => {
    const effort = { supported: true, low: { supported: true }, medium: { supported: true } }
    const { baseUrl } = await host({
      status: 200,
      body: {
        data: [
          { id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6', capabilities: { effort } },
          { id: 'claude-old', display_name: 'Claude Old', capabilities: null },
        ],
        has_more: false,
      },
    })
    expect(await findModels({ provider: 'anthropic', baseUrl }, 'k')).toEqual([
      {
        model: 'claude-opus-5-6',
        name: 'Claude Opus 5.6',
        efforts: ['low', 'medium'],
        effort: 'medium',
      },
      { model: 'claude-old', name: 'Claude Old' },
    ])
  })
})

describe('hosts like OpenAI', () => {
  it('puts calls together from their parts, and gives back what came with them', async () => {
    const sign = { google: { thought_signature: 'sig' } }
    const call = (index: number, id: string, args: string, more = {}) => ({
      tool_calls: [
        { index, id, type: 'function', function: { name: 'add', arguments: args }, ...more },
      ],
    })
    const part = (index: number, args: string) => ({
      tool_calls: [{ index, function: { arguments: args } }],
    })
    const { asked, baseUrl } = await host(
      openai(
        'tool_calls',
        { reasoning_content: 'hm' },
        call(0, 'a', '{"na', { extra_content: sign }),
        part(0, 'me":"milk"}'),
        // A host that doesn't count its calls.
        call(0, 'b', '{"name":"tea"}'),
        call(1, 'c', '{"name":'),
      ),
      openai('stop', { content: 'Do' }, { content: 'ne.' }),
    )
    const t = talk(choiceOf('gemini', baseUrl))
    await t.go()
    expect(t.added).toEqual(['milk', 'tea'])
    expect(asked[0].headers.authorization).toBe('Bearer k')
    const [system, user, mine, ...results] = asked[1].body.messages
    expect([system, user]).toEqual(asked[0].body.messages)
    expect(mine).toMatchObject({ role: 'assistant', content: null, reasoning_content: 'hm' })
    expect(mine.tool_calls[0]).toEqual({
      id: 'a',
      type: 'function',
      function: { name: 'add', arguments: '{"name":"milk"}' },
      extra_content: sign,
    })
    // What couldn't be read isn't sent back as it was: some hosts would refuse it.
    expect(mine.tool_calls[2].function.arguments).toBe('{}')
    expect(results.map((r: any) => [r.tool_call_id, r.content])).toEqual([
      ['a', 'Added milk'],
      ['b', 'Added tea'],
      ['c', 'The input isn’t an object.'],
    ])
    expect(t.messages.at(-1)).toEqual({ role: 'assistant', text: 'Done.' })
    expect(t.history.at(-1)).toMatchObject({ usage: { input: 14, output: 6 } })
  })

  it('takes up a conversation another model began', async () => {
    const { asked, baseUrl } = await host(openai('stop', { content: 'Yes' }))
    const own = { provider: 'anthropic' as const, model: 'm', setup: '', content: [thought('x')] }
    await talk(choiceOf('compatible', baseUrl), [
      { role: 'user', text: 'Hi' },
      { role: 'assistant', text: 'Hello', own },
      { role: 'user', text: 'Still there?' },
    ]).go({ key: undefined })
    expect(asked[0].body.messages[2]).toEqual({ role: 'assistant', content: 'Hello' })
    expect(asked[0].headers.authorization).toBeUndefined()
  })
})

describe('Ollama', () => {
  const show = { status: 200, body: { model_info: { 'qwen3.context_length': 40960 } } }

  it('uses a tool, with room for the whole conversation', async () => {
    const { asked, baseUrl } = await host(
      show,
      lines(
        { message: { tool_calls: [{ function: { name: 'add', arguments: { name: 'milk' } } }] } },
        { message: { content: '' }, done: true, done_reason: 'stop', eval_count: 4 },
      ),
      show,
      lines({ message: { content: 'Done.' } }, { done: true, done_reason: 'stop' }),
    )
    const t = talk(choiceOf('ollama', baseUrl))
    await t.go()
    expect(t.added).toEqual(['milk'])
    expect(asked[1].body).toMatchObject({ options: { num_ctx: 8192 }, truncate: false })
    expect(asked[3].body.messages.slice(-2)).toEqual([
      {
        role: 'assistant',
        content: '',
        tool_calls: [{ function: { name: 'add', arguments: { name: 'milk' } } }],
      },
      { role: 'tool', tool_name: 'add', content: 'Added milk' },
    ])
  })

  it('says when it isn’t running, or a model can’t do this', async () => {
    const gone = talk(choiceOf('ollama', 'http://127.0.0.1:9'))
    await expect(gone.go()).rejects.toThrow('isn’t running')
    const { baseUrl } = await host(
      { status: 404, body: { error: 'not found' } },
      show,
      { status: 400, body: { error: 'x does not support tools' } },
      show,
    )
    const t = talk(choiceOf('ollama', baseUrl))
    await expect(t.go()).rejects.toThrow('downloaded first')
    await expect(t.go()).rejects.toThrow('can’t use tools')
    t.messages.push({ role: 'user', text: 'x'.repeat(300_000) })
    expect(await problem(t.go())).toBe('too-long')
  })

  it('grows the window by doubling, up to what the model has', () => {
    expect([windowFor(10), windowFor(30_000), windowFor(900_000, 40_960)]).toEqual([
      8192, 16384, 40960,
    ])
  })
})

describe('what an app can ask for', () => {
  const plain = (more: object = {}) => ({
    system: '',
    tools: [],
    messages: [{ role: 'user' as const, text: 'Hi' }],
    onText: () => {},
    ...more,
  })

  it('sends nothing empty, and keeps to the length asked for', async () => {
    const { asked, baseUrl } = await host(
      claude('end_turn', [words('Hi')]),
      openai('stop', { content: 'Hi' }),
      openai('stop', { content: 'Hi' }),
      { status: 200, body: {} },
      lines({ message: { content: 'Hi' } }, { done: true }),
    )
    const go = (provider: ModelChoice['provider'], more: Partial<ModelChoice> = {}) =>
      askModel({
        ...plain({ maxTokens: 16, once: true }),
        choice: { ...choiceOf(provider, baseUrl), ...more },
        key: 'k',
      })
    await go('anthropic', { fallbacks: false })
    await go('openai')
    await go('compatible')
    await go('ollama', { think: true, contextSize: 4096 })
    const [a, b, c, , d] = asked.map((r) => r.body)
    expect(a).toMatchObject({ max_tokens: 16 })
    for (const unsent of ['system', 'tools', 'cache_control', 'fallbacks'])
      expect(a).not.toHaveProperty(unsent)
    expect(b).toMatchObject({ max_completion_tokens: 16 })
    expect(c).toMatchObject({ max_tokens: 16 })
    for (const body of [b, c, d]) {
      expect(body.tools).toBeUndefined()
      expect(body.messages).toEqual([{ role: 'user', content: 'Hi' }])
    }
    expect(d).toMatchObject({ think: true, options: { num_ctx: 4096, num_predict: 16 } })
  })

  it('has a model on the computer hold as much for something short as for what will follow', async () => {
    const done = { status: 200, body: { done: true, done_reason: 'stop' } }
    const most = { status: 200, body: { model_info: { 'm.context_length': 40_960 } } }
    const { asked, baseUrl } = await host(most, done, most, done)
    const go = (contextAtLeast: number) =>
      askModel(plain({ choice: { ...choiceOf('ollama', baseUrl), contextAtLeast } }) as never)
    await go(16_384)
    await go(100_000)
    expect(asked.flatMap((a) => a.body.options?.num_ctx ?? [])).toEqual([16_384, 40_960])
  })

  it('tries a busy host again', async () => {
    const busy = { status: 503, body: {} }
    const { asked, baseUrl } = await host(busy, busy, openai('stop', { content: 'Hi' }))
    const choice = choiceOf('compatible', baseUrl)
    expect((await askModel({ ...plain(), choice })).message.text).toBe('Hi')
    expect(asked).toHaveLength(3)
    const refused = await host({ status: 400, body: {} })
    const wrong = choiceOf('compatible', refused.baseUrl)
    expect(await problem(askModel({ ...plain(), choice: wrong }))).toBe('request')
    expect(refused.asked).toHaveLength(1)
  })

  const option = (name: string, missing?: string) => ({
    choice: { ...choiceOf('openai', ''), name },
    missing,
  })
  /** Asks in order, where each model named does as it says. */
  async function inOrder(
    does: Record<string, string>,
    options: ReturnType<typeof option>[],
    signal?: AbortSignal,
  ) {
    const on: string[] = []
    let said = ''
    const end = await askInOrder(
      plain({ onText: (t: string) => (said += t), signal }),
      options,
      (t: Trying) =>
        on.push(
          `${t.type} ${t.option.choice.name}${t.type === 'start' && t.instead ? ' instead' : ''}`,
        ),
      async ({ choice, onText }) => {
        const what = does[choice.name]
        if (what === 'bug') throw new TypeError('oh')
        if (what.startsWith('half ')) onText('half')
        if (what !== 'well')
          throw new ModelError(what.replace('half ', '') as 'key', `It was ${what}.`)
        onText('Well')
        return { message: { role: 'assistant', text: 'Well' }, stop: 'end', usage: {} }
      },
    ).then(
      () => 'done',
      (e: unknown) => (e as ModelError).message,
    )
    return { on, said, end }
  }

  it('goes on to the next model when one can’t answer', async () => {
    const all = [option('A', 'no key'), option('B'), option('C'), option('D')]
    for (const why of ['key', 'limit', 'unavailable', 'refused'])
      expect(await inOrder({ B: why, C: 'well' }, all)).toEqual({
        on: ['start B instead', 'failed B', 'start C instead'],
        said: 'Well',
        end: 'done',
      })
    expect((await inOrder({ A: 'well' }, [option('A'), option('B')])).on).toEqual(['start A'])
  })

  it('doesn’t when it would be the same again, or one has begun to speak', async () => {
    const two = [option('A'), option('B')]
    expect(await inOrder({ A: 'too-long' }, two)).toMatchObject({
      on: ['start A'],
      end: 'It was too-long.',
    })
    expect(await inOrder({ A: 'request' }, two)).toMatchObject({ on: ['start A'] })
    expect(await inOrder({ A: 'bug' }, two)).toMatchObject({
      on: ['start A'],
      end: 'A failed: TypeError: oh',
    })
    expect(await inOrder({ A: 'half unavailable' }, two)).toMatchObject({
      on: ['start A'],
      said: 'half',
    })
    expect(await inOrder({ A: 'unavailable' }, two, AbortSignal.abort())).toMatchObject({
      on: ['start A'],
    })
  })

  it('says why, when none can', async () => {
    expect((await inOrder({}, [])).end).toBe('No model is set up for this.')
    expect((await inOrder({ B: 'limit' }, [option('A', 'no key'), option('B')])).end).toBe(
      'No model could do this. A: no key; B: It was limit.',
    )
    expect((await inOrder({ A: 'limit' }, [option('A')])).end).toBe('It was limit.')
  })
})

describe('a conversation', () => {
  const calls = [{ id: '1', name: 'add', input: { name: 'milk' } }]
  const wants = {
    message: { role: 'assistant' as const, text: '', calls },
    stop: 'tools' as const,
    usage: {},
  }
  const choice = choiceOf('openai', '')

  it('can be stopped while the model is answering', async () => {
    const { baseUrl } = await host('hang')
    const stop = new AbortController()
    const t = talk(choiceOf('compatible', baseUrl))
    setTimeout(() => stop.abort(), 100)
    expect(await problem(t.go({ signal: stop.signal }))).toBe('stopped')
  })

  it('keeps the words that came before an error, and can go on', async () => {
    const t = talk(choice)
    const ask = async ({ onText }: { onText: (s: string) => void }) => {
      onText('I was go')
      throw new ModelError('unavailable', 'Gone')
    }
    expect(await problem(t.go({ ask }))).toBe('unavailable')
    expect(t.messages.at(-1)).toEqual({ role: 'assistant', text: 'I was go' })
  })

  it('answers every call, even those it was stopped before', async () => {
    const t = talk(choice)
    const stop = new AbortController()
    const ask = async () => {
      stop.abort()
      return wants
    }
    expect(await problem(t.go({ ask, signal: stop.signal }))).toBe('stopped')
    expect(t.added).toEqual([])
    expect(t.messages.at(-1)).toMatchObject({
      role: 'tools',
      results: [{ id: '1', isError: true }],
    })
  })

  it('doesn’t go round for ever', async () => {
    const t = talk(choice)
    expect(await problem(t.go({ ask: async () => wants }))).toBe('request')
    expect(t.added).toHaveLength(30)
  })
})

it('knows who a model’s words go to, and whose key is whose', () => {
  const at = (provider: ModelChoice['provider'], baseUrl?: string, model = 'm') =>
    sentTo({ provider, baseUrl, model })
  expect(at('anthropic')).toBe('Anthropic')
  expect(at('ollama')).toBeUndefined()
  expect(at('ollama', undefined, 'big:120b-cloud')).toBe('Ollama')
  expect(at('ollama', 'http://192.168.1.5:11434')).toBe('192.168.1.5:11434')
  expect(at('compatible', 'http://localhost:1234/v1')).toBeUndefined()
  expect(at('compatible', 'https://host.example/v1')).toBe('host.example')
  expect(keyName({ provider: 'compatible', baseUrl: 'https://a.example/v1' })).not.toBe(
    keyName({ provider: 'compatible', baseUrl: 'https://b.example/v1' }),
  )
})

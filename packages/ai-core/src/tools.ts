import type { Change, HistoryEntry } from './entries.ts'

/** The part of JSON Schema that tools' inputs are described in, which every model takes. */
export interface Schema {
  type: 'object'
  properties: Record<
    string,
    {
      type: 'string' | 'number' | 'integer' | 'boolean'
      description?: string
      enum?: readonly string[]
      minimum?: number
      maximum?: number
    }
  >
  required?: readonly string[]
}
export type Input = Record<string, string | number | boolean | undefined>

export interface Outcome {
  /** What the assistant reads. */
  content: string
  /** One line for people, for the history. */
  summary: string
  changes?: Change[]
}

/**
 * Something an assistant can do in an app. It's the same tool whether Claude asks for it from
 * outside or a model does in the app's own chat.
 */
export interface Tool {
  name: string
  description: string
  input: Schema
  /** The app it works in, when that isn't the one the chat is in. */
  app?: string
  /** Whether it changes anything, so the assistant can ask first. */
  changes?: boolean
  /** An error thrown here is told to the assistant in its own words. */
  run: (input: Input) => Promise<Outcome>
}

/** What's wrong with an input, if anything, said so that a model can put it right. */
export function checkInput(schema: Schema, input: unknown): string | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    return 'The input isn’t an object.'
  const given = input as Record<string, unknown>
  const missing = schema.required?.filter((k) => given[k] === undefined) ?? []
  if (missing.length) return `Missing: ${missing.join(', ')}.`
  for (const [key, value] of Object.entries(given)) {
    if (!Object.hasOwn(schema.properties, key))
      return `There’s no “${key}” here. What there is: ${Object.keys(schema.properties).join(', ')}.`
    const wanted = schema.properties[key]
    if (value === undefined) continue
    const right = wanted.type === 'integer' ? Number.isInteger(value) : typeof value === wanted.type
    if (!right) return `“${key}” should be of type ${wanted.type}.`
    if (wanted.enum && !wanted.enum.includes(value as string))
      return `“${key}” should be one of: ${wanted.enum.join(', ')}.`
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return `“${key}” should be a number.`
      if (wanted.minimum !== undefined && value < wanted.minimum)
        return `“${key}” should be at least ${wanted.minimum}.`
      if (wanted.maximum !== undefined && value > wanted.maximum)
        return `“${key}” should be at most ${wanted.maximum}.`
    }
  }
  return undefined
}

/** Runs a tool and says what happened, both to the assistant and for the history. */
export async function runTool(
  tools: readonly Tool[],
  name: string,
  input: unknown,
  who: { app: string; by: string },
): Promise<{ content: string; isError: boolean; entry: HistoryEntry }> {
  const tool = tools.find((t) => t.name === name)
  const entry: HistoryEntry = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    ...who,
    ...(tool?.app ? { app: tool.app } : {}),
    did: name,
    summary: '',
    input,
  }
  const failed = (error: string) => ({
    content: error,
    isError: true,
    entry: { ...entry, summary: `${name} didn’t work`, error },
  })
  if (!tool) return failed(`There’s no tool called ${name}.`)
  const wrong = checkInput(tool.input, input)
  if (wrong) return failed(wrong)
  try {
    const { content, summary, changes } = await tool.run(input as Input)
    return {
      content,
      isError: false,
      entry: { ...entry, summary, ...(changes?.length ? { changes } : {}) },
    }
  } catch (e) {
    return failed(e instanceof Error ? e.message : String(e))
  }
}

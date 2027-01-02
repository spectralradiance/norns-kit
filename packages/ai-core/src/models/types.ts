import type { Change } from '../entries.ts'
import type { Tool } from '../tools.ts'

/** Who runs a model. `compatible` is any host with an API like OpenAI's, which needs an address. */
export const PROVIDERS = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  gemini: 'Google',
  compatible: 'Another host',
  ollama: 'Ollama',
} as const
export type Provider = keyof typeof PROVIDERS

/** A model the user has chosen to have. */
export interface ModelChoice {
  id: string
  provider: Provider
  /** The model, as its provider names it. */
  model: string
  /** The model, as people know it. */
  name: string
  /** The provider's address, where it isn't the usual one. */
  baseUrl?: string
  /** How much thought it gives, of the levels it has. */
  effort?: string
  efforts?: string[]
  /** For Ollama: whether a model that can think first does. It's slower, so it's off unless chosen. */
  think?: boolean
  /** For Ollama: how many tokens it holds. Unset, that's made to fit what's asked. */
  contextSize?: number
  /**
   * For Ollama, when that's unset: held even for something short, so that the model isn't loaded again
   * when something long follows it.
   */
  contextAtLeast?: number
  /** For Ollama: how it chooses its words, as `repeat_penalty`, where its own way isn't wanted. */
  sampling?: Record<string, number>
  /** For Claude: `false` keeps Anthropic from passing what a model declines to another Claude model. */
  fallbacks?: boolean
}

/** What a model is told of a tool. */
export type ToolSpec = Pick<Tool, 'name' | 'description' | 'input'>

export interface ToolCall {
  id: string
  name: string
  input: unknown
}
export interface ToolResult {
  /** The call it answers. */
  id: string
  name: string
  content: string
  isError: boolean
  /** One line for people. */
  summary: string
  changes?: Change[]
  /** Its entry in the AI history. */
  entry?: string
}

/**
 * A conversation is a list of these. It's only ever added to: some models check that what came
 * before their own words is as it was.
 */
export type Message =
  /** `note` is from the app, such as the date, and goes to the model after the text. */
  | { role: 'user'; text: string; note?: string }
  | {
      role: 'assistant'
      text: string
      calls?: ToolCall[]
      /** The turn as its provider gave it, to be given back to it unchanged. */
      own?: Own
    }
  | { role: 'tools'; results: ToolResult[] }

export interface Own {
  provider: Provider
  model: string
  /** Stands for the instructions and tools it was said under. */
  setup: string
  content: unknown
}

export interface Usage {
  input?: number
  output?: number
}
export interface Reply {
  message: Extract<Message, { role: 'assistant' }>
  /** `tools` when it waits for what its calls bring; `length` when it ran out of room. */
  stop: 'end' | 'tools' | 'length'
  usage: Usage
  /** Another model than was asked, if one answered. */
  answeredBy?: string
}

export interface Question {
  choice: ModelChoice
  key?: string
  system: string
  tools: readonly ToolSpec[]
  messages: readonly Message[]
  /** The longest the answer may be, in tokens. Unset, there's ample room. */
  maxTokens?: number
  /** Nothing will follow on from it, so it isn't kept ready to go on from, which costs more. */
  once?: boolean
  onText: (text: string) => void
  signal?: AbortSignal
}

export type Problem =
  'key' | 'limit' | 'too-long' | 'unavailable' | 'refused' | 'request' | 'stopped'

/** What went wrong, in words for the user. */
export class ModelError extends Error {
  readonly problem: Problem
  constructor(problem: Problem, message: string, cause?: unknown) {
    super(message, { cause })
    this.name = 'ModelError'
    this.problem = problem
  }
}

const isHere = (address: string) => {
  try {
    const { hostname } = new URL(address)
    return ['localhost', '127.0.0.1', '[::1]'].includes(hostname) || hostname.endsWith('.localhost')
  } catch {
    return false
  }
}
const hostOf = (address = '') => {
  try {
    return new URL(address).host
  } catch {
    return address
  }
}

/** Who else gets to read what this model is told; nobody, when it runs on this computer. */
export function sentTo(choice: Pick<ModelChoice, 'provider' | 'model' | 'baseUrl'>) {
  const { provider, model, baseUrl } = choice
  if (provider === 'ollama') {
    // Ollama also passes some models on to its own servers.
    if (/[:-]cloud$/.test(model)) return 'Ollama'
    return !baseUrl || isHere(baseUrl) ? undefined : hostOf(baseUrl)
  }
  if (provider === 'compatible') return isHere(baseUrl ?? '') ? undefined : hostOf(baseUrl)
  return PROVIDERS[provider]
}

/** What a key is kept under. A host's is its own, so a new address never gets an old one's key. */
export const keyName = ({ provider, baseUrl }: Pick<ModelChoice, 'provider' | 'baseUrl'>) =>
  provider === 'compatible' ? `compatible ${hostOf(baseUrl)}` : provider

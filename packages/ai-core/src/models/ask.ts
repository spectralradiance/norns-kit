import { askClaude, claudeModels } from './claude.ts'
import { askOllama, ollamaModels } from './ollama.ts'
import { askOpenAI, openAIModels } from './openai.ts'
import type { ModelChoice, Question, Reply } from './types.ts'

/** Asks a model for its next turn. Everything that can go wrong comes as a `ModelError`. */
export const askModel = (question: Question): Promise<Reply> =>
  question.choice.provider === 'anthropic'
    ? askClaude(question)
    : question.choice.provider === 'ollama'
      ? askOllama(question)
      : askOpenAI(question)

/** The models there are to choose from. */
export const findModels = (
  where: Pick<ModelChoice, 'provider' | 'baseUrl'>,
  key?: string,
): Promise<Omit<ModelChoice, 'id' | 'provider' | 'baseUrl'>[]> =>
  where.provider === 'anthropic'
    ? claudeModels(key, where.baseUrl)
    : where.provider === 'ollama'
      ? ollamaModels(where.baseUrl)
      : openAIModels(where, key)

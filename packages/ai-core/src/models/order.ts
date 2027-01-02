import { askModel } from './ask.ts'
import { type ModelChoice, ModelError, type Problem, type Question, type Reply } from './types.ts'

export interface Option {
  choice: ModelChoice
  key?: string
  /** Why it can't be used now, if it can't, such as `no key`. */
  missing?: string
}

/** What's going on, as it goes. */
export type Trying =
  | {
      type: 'start'
      option: Option
      /** Whether others were to go before it. */
      instead: boolean
      /** Those, and why they didn't. */
      skipped: string[]
    }
  /** It failed before saying anything, so the next has its turn. */
  | { type: 'failed'; option: Option; error: ModelError }

/** Another model may do better with these. With the rest, it would be the same again. */
const TRY_NEXT: readonly Problem[] = ['key', 'limit', 'unavailable', 'refused']

/**
 * Asks the first model that can answer, in the order the user has put them in for a task. Once one
 * has begun to speak, no other takes over.
 */
export async function askInOrder(
  question: Omit<Question, 'choice' | 'key'>,
  options: readonly Option[],
  on: (trying: Trying) => void = () => {},
  ask: typeof askModel = askModel,
): Promise<Reply> {
  const skipped: string[] = []
  for (const option of options) {
    const { choice, key, missing } = option
    if (missing) {
      skipped.push(`${choice.name}: ${missing}`)
      continue
    }
    on({ type: 'start', option, instead: option !== options[0], skipped: [...skipped] })
    let spoke = false
    const onText = (text: string) => {
      spoke = true
      question.onText(text)
    }
    try {
      return await ask({ ...question, onText, choice, key })
    } catch (e) {
      const error =
        e instanceof ModelError ? e : new ModelError('request', `${choice.name} failed: ${e}`, e)
      if (spoke || question.signal?.aborted || !TRY_NEXT.includes(error.problem)) throw error
      skipped.push(`${choice.name}: ${error.message}`)
      // With nobody after it, its own words say it best.
      if (options.length === 1) throw error
      on({ type: 'failed', option, error })
    }
  }
  throw new ModelError(
    'unavailable',
    skipped.length
      ? `No model could do this. ${skipped.join('; ')}`
      : 'No model is set up for this.',
  )
}

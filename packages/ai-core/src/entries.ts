/** One thing changed in an app's own files. `null` is for a thing that isn't there. */
export interface Change {
  /** What was changed, as the app names it, such as `tasks/1234.json`. */
  path: string
  before: unknown
  after: unknown
}

/** One thing an assistant did, in whichever app. */
export interface HistoryEntry {
  id: string
  /** When, as an ISO date and time. */
  at: string
  /** The app it was done in, such as `valkyrie`. */
  app: string
  /** Who did it: the assistant's name as it gives it, or `you` for an undo. */
  by: string
  /** The tool used, or the task a model was given. */
  did: string
  /** One line for people, such as `Added “Call the printer”`. */
  summary: string
  input?: unknown
  changes?: Change[]
  /** Why it didn't work, if it didn't. */
  error?: string
  /** The entry this one took back. */
  undoes?: string
  /** For a model's own runs. */
  model?: string
  usage?: { input?: number; output?: number }
}

const keys = (o: Record<string, unknown>) => Object.keys(o).filter((k) => o[k] !== undefined)

/** The same value, whatever order its fields are in. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const [x, y] = [a, b] as Record<string, unknown>[]
  return keys(x).length === keys(y).length && keys(x).every((k) => same(x[k], y[k]))
}

/**
 * Whether an entry can still be taken back: everything it changed is as it left it, so putting the
 * old version back loses nothing done since.
 */
export const canUndo = (entry: HistoryEntry, now: (path: string) => unknown) =>
  !!entry.changes?.length && entry.changes.every((c) => same(c.after, now(c.path) ?? null))

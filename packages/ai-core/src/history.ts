import { appendFile, mkdir, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { HistoryEntry } from './entries.ts'

const MONTH = /^\d{4}-\d{2}\.jsonl$/

/**
 * What assistants did, from every Norn app, in one folder of the user's: a file a month, a line an
 * entry. Each is added in a single write to the end, so several apps can share the folder.
 */
export class History {
  readonly folder: string
  constructor(folder: string) {
    this.folder = folder
  }

  async add(entry: HistoryEntry) {
    await mkdir(this.folder, { recursive: true })
    await appendFile(
      join(this.folder, `${entry.at.slice(0, 7)}.jsonl`),
      JSON.stringify(entry) + '\n',
    )
  }

  /** The latest, newest first. A line that can't be read is passed over. */
  async latest(limit = 200): Promise<HistoryEntry[]> {
    let names: string[]
    try {
      names = await readdir(this.folder)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw e
    }
    const found: HistoryEntry[] = []
    for (const name of names
      .filter((n) => MONTH.test(n))
      .toSorted()
      .toReversed()) {
      const lines = (await readFile(join(this.folder, name), 'utf8')).split('\n')
      for (const line of lines.toReversed()) {
        if (!line.trim()) continue
        try {
          found.push(JSON.parse(line) as HistoryEntry)
        } catch {
          continue
        }
        if (found.length === limit) return found
      }
    }
    return found
  }
}

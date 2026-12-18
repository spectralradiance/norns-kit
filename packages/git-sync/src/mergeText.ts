import { diff3Merge } from 'node-diff3'

import type { Merge, MergeOutput } from './sync.ts'

/** Lines both sides changed differently; the merged file kept one side's. */
export interface TextConflict {
  /** Why the merge had to choose: both edited the same lines, or one side deleted the file. */
  kind: 'edit' | 'delete'
  /** The 1-based line in the merged file where the kept lines start. */
  line: number
  /** The lines this device had there, which the merged file keeps. */
  ours: string
  /** The repository's lines there, which the merged file leaves out. */
  theirs: string
}

/** Splits text into lines that keep their line endings, so joining them gives the text back. */
const linesOf = (text: string) => (text === '' ? [] : text.split(/(?<=\n)/))

/**
 * A three-way merge of text, line by line, for files people edit in more than one place
 * (Markdown notes, say). Lines changed on one side only are taken from that side; where both
 * sides changed the same lines differently, this device's lines are kept and the other side's
 * are reported, so the app can keep them somewhere the user will find them.
 *
 * A file deleted on one side and edited on the other is kept with the edits, since deleting
 * someone's writing is the one choice that can't be undone. Files added on both sides merge
 * against an empty base, so identical additions agree and different ones conflict.
 */
export function mergeText(
  base: string | null,
  ours: string | null,
  theirs: string | null,
): MergeOutput<TextConflict> {
  if (ours === theirs) return { content: ours }
  if (ours === null || theirs === null) {
    const kept = (ours ?? theirs)!
    // Deleted on one side, unchanged on the other: the deletion stands.
    if (kept === base) return { content: null }
    return {
      content: kept,
      conflicts: [{ kind: 'delete', line: 1, ours: ours ?? '', theirs: theirs ?? '' }],
    }
  }

  const regions = diff3Merge(linesOf(ours), linesOf(base ?? ''), linesOf(theirs), {
    excludeFalseConflicts: true,
  })
  const out: string[] = []
  const conflicts: TextConflict[] = []
  let line = 1
  for (const region of regions) {
    if (region.ok) {
      out.push(...region.ok)
      line += region.ok.length
    } else if (region.conflict) {
      const { a, b } = region.conflict
      conflicts.push({ kind: 'edit', line, ours: a.join(''), theirs: b.join('') })
      out.push(...a)
      line += a.length
    }
  }
  return conflicts.length ? { content: out.join(''), conflicts } : { content: out.join('') }
}

/** `mergeText` as a `sync` merge, for apps whose files are all plain text. */
export const textMerge: Merge<TextConflict> = ({ base, ours, theirs }) =>
  mergeText(base, ours, theirs)

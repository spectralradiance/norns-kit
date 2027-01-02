import { syntaxTree } from '@codemirror/language'
import {
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type Line,
  type StateCommand,
  type Transaction,
} from '@codemirror/state'
import type { KeyBinding } from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'

const MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark'])

/** The mark that ends what the cursor is at the end of, as at `**bold|**`, or null. */
function endMark(state: EditorState, position: number): SyntaxNode | null {
  const node = syntaxTree(state).resolveInner(position, 1)
  const ends = MARKS.has(node.name) && node.from === position && node.parent?.to === node.to
  return ends && node.parent?.name !== 'FencedCode' ? node : null
}

/**
 * Wraps each selection in `marker` (e.g. ** for bold), or unwraps it when the
 * marker already surrounds the selection. With an empty selection the markers
 * are inserted and the cursor is placed between them; at the end of
 * text already in them, it moves on past them.
 */
export function toggleWrap(marker: string): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false
    const size = marker.length
    dispatch(
      state.update(
        state.changeByRange((range) => {
          const before = state.sliceDoc(range.from - size, range.from)
          const after = state.sliceDoc(range.to, range.to + size)
          if (before === marker && after === marker) {
            return {
              changes: [
                { from: range.from - size, to: range.from },
                { from: range.to, to: range.to + size },
              ],
              range: EditorSelection.range(range.from - size, range.to - size),
            }
          }
          const end = range.empty ? endMark(state, range.head) : null
          if (end && state.sliceDoc(end.from, end.to) === marker)
            return { range: EditorSelection.cursor(end.to) }
          return {
            changes: [
              { from: range.from, insert: marker },
              { from: range.to, insert: marker },
            ],
            range: EditorSelection.range(range.from + size, range.to + size),
          }
        }),
        { scrollIntoView: true, userEvent: 'input' },
      ),
    )
    return true
  }
}

/** Moves the cursor from the end of bold or other marked text to after its marks, so that what follows is plain. */
export const leaveMarks: StateCommand = ({ state, dispatch }) => {
  const { main, ranges } = state.selection
  if (state.readOnly || ranges.length > 1 || !main.empty) return false
  let at = main.head
  for (let end = endMark(state, at); end; end = endMark(state, at)) at = end.to
  if (at === main.head) return false
  dispatch(state.update({ selection: { anchor: at }, userEvent: 'select' }))
  return true
}

const HEADING = /^(\s*)#{1,6}(?:\s+|$)/
const ITEM = /^(\s*)(?:(?:([-*+])|\d+[.)])\s+(?:(\[[ xX]\])\s+)?)?/

/** The selected lines; those with nothing in them are left out when there are others. */
function selectedLines(state: EditorState): Line[] {
  const lines = new Map<number, Line>()
  for (const { from, to } of state.selection.ranges) {
    for (let at = from; at <= to;) {
      const line = state.doc.lineAt(at)
      lines.set(line.number, line)
      at = line.to + 1
    }
  }
  const all = [...lines.values()].sort((a, b) => a.number - b.number)
  const filled = all.filter((line) => line.text.trim() !== '')
  return filled.length ? filled : all
}

/** Makes `changes`, with the cursor after anything put in where it is. */
function change(
  state: EditorState,
  dispatch: (transaction: Transaction) => void,
  changes: ChangeSpec[],
) {
  const set = state.changes(changes)
  dispatch(
    state.update({
      changes: set,
      selection: state.selection.map(set, 1),
      scrollIntoView: true,
      userEvent: 'input',
    }),
  )
  return true
}

/** Makes the selected lines headings of a level, or plain text again (0, or the level they all have). */
export function setHeading(level: number): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false
    const lines = selectedLines(state)
    const mark = level ? `${'#'.repeat(level)} ` : ''
    const already = lines.every((line) => line.text.trimStart().startsWith(mark))
    return change(
      state,
      dispatch,
      lines.map((line) => {
        const found = HEADING.exec(line.text)
        return {
          from: line.from,
          to: line.from + (found?.[0].length ?? 0),
          insert: already ? '' : mark,
        }
      }),
    )
  }
}

export type ListKind = 'bullet' | 'number' | 'task'

/** Makes the selected lines a list of a kind, or takes them out of it when they all are one. */
export function toggleList(kind: ListKind): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false
    const lines = selectedLines(state).map((line) => {
      const [all, indent, bullet, box] = ITEM.exec(line.text)!
      const own: ListKind | null =
        all.length === indent.length ? null : box ? 'task' : bullet ? 'bullet' : 'number'
      return { line, own, indent, start: line.from + indent.length, end: line.from + all.length }
    })
    const already = lines.every(({ own }) => own === kind)
    /** The last number used at each depth. */
    const numbers = new Map<number, number>()
    return change(
      state,
      dispatch,
      lines.map(({ line, indent, start, end }) => {
        for (const depth of numbers.keys()) if (depth > indent.length) numbers.delete(depth)
        const number = (numbers.get(indent.length) ?? 0) + 1
        numbers.set(indent.length, number)
        const heading = HEADING.exec(line.text)
        const mark = kind === 'bullet' ? '- ' : kind === 'task' ? '- [ ] ' : `${number}. `
        return {
          from: start,
          to: heading ? line.from + heading[0].length : end,
          insert: already ? '' : mark,
        }
      }),
    )
  }
}

/** The keys Google Docs uses, and Ctrl+` for code. */
export const formattingKeys: readonly KeyBinding[] = [
  { key: 'Mod-b', run: toggleWrap('**') },
  { key: 'Mod-i', run: toggleWrap('*') },
  { key: 'Mod-`', run: toggleWrap('`') },
  { key: 'Alt-Shift-5', run: toggleWrap('~~') },
  ...[0, 1, 2, 3, 4, 5, 6].map((level) => ({ key: `Mod-Alt-${level}`, run: setHeading(level) })),
  { key: 'Mod-Shift-7', run: toggleList('number') },
  { key: 'Mod-Shift-8', run: toggleList('bullet') },
  { key: 'Mod-Shift-9', run: toggleList('task') },
]

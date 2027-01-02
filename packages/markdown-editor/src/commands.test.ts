import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState, type StateCommand } from '@codemirror/state'
import { describe, expect, it } from 'vitest'

import { leaveMarks, setHeading, toggleList, toggleWrap } from './commands.ts'
import { minimalChange } from './minimalChange.ts'

/** The text after a command on all of it, or on the line with `|`, which is the cursor. */
function run(command: StateCommand, source: string): string {
  const at = source.indexOf('|')
  const doc = source.replace('|', '')
  let state = EditorState.create({
    doc,
    selection: at < 0 ? { anchor: 0, head: doc.length } : { anchor: at },
  })
  command({
    state,
    dispatch: (transaction) => {
      state = transaction.state
    },
  })
  const head = state.selection.main.head
  return at < 0 ? state.doc.toString() : `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}`
}

describe('setHeading', () => {
  it('makes a heading, changes its level, and makes it text again', () => {
    expect(run(setHeading(2), 'a|b')).toBe('## a|b')
    expect(run(setHeading(1), '### a|b')).toBe('# a|b')
    expect(run(setHeading(2), '## a|b')).toBe('a|b')
    expect(run(setHeading(0), '## a|b')).toBe('a|b')
    expect(run(setHeading(0), 'a|b')).toBe('a|b')
    expect(run(setHeading(1), '|')).toBe('# |')
  })

  it('does not take a deeper heading for the same', () => {
    expect(run(setHeading(1), '## a|')).toBe('# a|')
  })
})

describe('toggleList', () => {
  it('makes each line an item, numbered in order, and back', () => {
    expect(run(toggleList('bullet'), 'a\n\nb')).toBe('- a\n\n- b')
    expect(run(toggleList('number'), 'a\nb\nc')).toBe('1. a\n2. b\n3. c')
    expect(run(toggleList('number'), '1. a\n2. b')).toBe('a\nb')
    expect(run(toggleList('task'), 'a|')).toBe('- [ ] a|')
    expect(run(toggleList('task'), '- [x] a|')).toBe('a|')
    expect(run(toggleList('bullet'), '|')).toBe('- |')
  })

  it('changes one kind into another, keeping what is nested', () => {
    expect(run(toggleList('task'), '- a\n  - b')).toBe('- [ ] a\n  - [ ] b')
    expect(run(toggleList('bullet'), '- [x] a\n1. b')).toBe('- a\n- b')
    expect(run(toggleList('number'), '- a\n  - b\n  - c\n- d\n  - e')).toBe(
      '1. a\n  1. b\n  2. c\n2. d\n  1. e',
    )
  })

  it('makes a heading an item, not both', () => {
    expect(run(toggleList('bullet'), '## a|')).toBe('- a|')
  })
})

describe('at the end of marked text', () => {
  const at = (source: string, command: StateCommand) => {
    const doc = source.replace('|', '')
    let state = EditorState.create({
      doc,
      selection: { anchor: source.indexOf('|') },
      extensions: [markdown({ base: markdownLanguage })],
    })
    ensureSyntaxTree(state, doc.length, 5000)
    const ran = command({
      state,
      dispatch: (transaction) => {
        state = transaction.state
      },
    })
    const head = state.selection.main.head
    return ran ? `${state.sliceDoc(0, head)}|${state.sliceDoc(head)}` : null
  }

  it('the same key again ends it', () => {
    expect(at('a **b|** c', toggleWrap('**'))).toBe('a **b**| c')
    expect(at('a `b|`', toggleWrap('`'))).toBe('a `b`|')
    // Another kind starts inside it.
    expect(at('a **b |**', toggleWrap('`'))).toBe('a **b `|`**')
    expect(at('a |**b**', toggleWrap('*'))).toBe('a *|***b**')
  })

  it('leaves every mark that ends there, and only there', () => {
    expect(at('a **b *c|***', leaveMarks)).toBe('a **b *c***|')
    expect(at('a ~~b|~~', leaveMarks)).toBe('a ~~b~~|')
    expect(at('a **b|c**', leaveMarks)).toBeNull()
    expect(at('a |**b**', leaveMarks)).toBeNull()
    expect(at('```\na\n|```', leaveMarks)).toBeNull()
  })
})

describe('minimalChange', () => {
  it('is only what differs', () => {
    expect(minimalChange('one two', 'one big two')).toEqual({ from: 4, to: 4, insert: 'big ' })
    expect(minimalChange('aaa', 'aa')).toEqual({ from: 2, to: 3, insert: '' })
    expect(minimalChange('same', 'same')).toEqual({ from: 4, to: 4, insert: '' })
  })
})

describe('toggleWrap', () => {
  function apply(doc: string, from: number, to: number, marker: string): string {
    let state = EditorState.create({ doc, selection: EditorSelection.single(from, to) })
    toggleWrap(marker)({
      state,
      dispatch: (transaction) => {
        state = transaction.state
      },
    })
    return `${state.doc}|${state.sliceDoc(state.selection.main.from, state.selection.main.to)}`
  }

  it('wraps and unwraps the selection', () => {
    expect(apply('make bold', 5, 9, '**')).toBe('make **bold**|bold')
    expect(apply('make **bold**', 7, 11, '**')).toBe('make bold|bold')
    expect(apply('ab', 1, 1, '*')).toBe('a**b|')
  })
})

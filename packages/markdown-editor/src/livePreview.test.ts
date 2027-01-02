import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState, type Extension } from '@codemirror/state'
import { describe, expect, it } from 'vitest'

import { buildLiveDecorations, imageSources, spoken, tableCollapses } from './livePreview.ts'
import { parseTable, splitRow } from './tableWidget.ts'

function stateFor(doc: string, cursor?: number): EditorState {
  const state = EditorState.create({
    doc,
    selection: cursor === undefined ? undefined : { anchor: cursor },
    extensions: [
      markdown({ base: markdownLanguage }),
      imageSources.of((target) => [`app:${target}`]),
    ],
  })
  ensureSyntaxTree(state, state.doc.length, 5000)
  return state
}

interface Rendered {
  hidden: string[]
  widgets: string[]
  marks: string[]
  lines: string[]
}

/** Summarizes decorations as readable strings; `cursor` is where the (focused) cursor sits. */
function render(doc: string, cursor?: number): Rendered {
  const state = stateFor(doc, cursor)
  const active = cursor === undefined ? [] : [{ from: cursor, to: cursor }]
  const result: Rendered = { hidden: [], widgets: [], marks: [], lines: [] }
  buildLiveDecorations(state, active).between(0, doc.length, (from, to, value) => {
    const spec = value.spec as {
      widget?: object
      class?: string
      attributes?: Record<string, string>
    }
    const text = doc.slice(from, to)
    if (spec.widget) result.widgets.push(`${spec.widget.constructor.name}:${text}`)
    else if (from === to)
      result.lines.push(`${state.doc.lineAt(from).number}:${spec.class ?? spec.attributes?.style}`)
    else if (spec.class)
      result.marks.push(
        `${spec.class}:${text}${spec.attributes?.['data-href'] ? `→${spec.attributes['data-href']}` : ''}`,
      )
    else result.hidden.push(text)
  })
  return result
}

describe('headings', () => {
  it('hide the # marker unless the cursor is on the heading line', () => {
    expect(render('# Title\n\ntext', 12)).toMatchObject({
      hidden: ['# '],
      lines: ['1:cm-md-heading cm-md-h1'],
    })
    expect(render('# Title\n\ntext', 3).hidden).toEqual([])
  })

  it('hide closing hashes too', () => {
    expect(render('## Title ##\n\nx', 14).hidden).toEqual(['## ', ' ##'])
  })

  it('treat an unfocused editor as having no cursor', () => {
    expect(render('# Title').hidden).toEqual(['# '])
  })
})

describe('inline marks', () => {
  const doc = 'some **bold** and *em* and `code` and ~~gone~~'

  it('hide markers of spans the cursor is not in', () => {
    const { hidden, marks } = render(doc, 0)
    expect(hidden).toEqual(['**', '**', '*', '*', '`', '`', '~~', '~~'])
    expect(marks).toEqual([
      'cm-md-strong:**bold**',
      'cm-md-em:*em*',
      'cm-md-code:`code`',
      'cm-md-strike:~~gone~~',
    ])
  })

  it('reveal only the span under the cursor', () => {
    expect(render(doc, 8).hidden).toEqual(['*', '*', '`', '`', '~~', '~~'])
  })

  it('hide escape backslashes', () => {
    expect(render('a \\* b', 0).hidden).toEqual(['\\'])
  })
})

describe('links', () => {
  it('show only the link text, carrying the target for ctrl+click', () => {
    const { hidden, marks } = render('see [the site](https://example.org "t") now', 0)
    expect(hidden).toEqual(['[', '](https://example.org "t")'])
    expect(marks).toContain('cm-md-link:the site→https://example.org')
  })

  it('show the source with the URL dimmed when the cursor is inside', () => {
    const { hidden, marks } = render('see [site](https://example.org) now', 6)
    expect(hidden).toEqual([])
    expect(marks).toContain('cm-md-url:https://example.org')
  })

  it('leave bare [brackets] alone', () => {
    expect(render('a [note] here', 0)).toMatchObject({ hidden: [], marks: [] })
  })

  it('style bare URLs as links', () => {
    expect(render('go to https://example.org today', 0).marks).toEqual([
      'cm-md-link:https://example.org→https://example.org',
    ])
  })
})

describe('lists and tasks', () => {
  it('render bullets, also on the line being edited', () => {
    expect(render('- one\n- two', 9)).toMatchObject({
      widgets: ['ListPrefixWidget:- ', 'ListPrefixWidget:- '],
      marks: [],
    })
    // A marker still being typed shows as it is.
    expect(render('- one\n-', 7)).toMatchObject({
      widgets: ['ListPrefixWidget:- '],
      marks: ['cm-md-list-prefix:-', 'cm-md-listmark:-'],
    })
  })

  it('keep ordered list numbers', () => {
    expect(render('1. one', undefined).widgets).toEqual(['ListPrefixWidget:1. '])
    expect(render('1. one', 3).widgets).toEqual(['ListPrefixWidget:1. '])
  })

  it('render task markers as checkboxes and strike done items', () => {
    const { hidden, widgets, marks } = render('- [x] done\n- [ ] todo')
    expect(hidden).toEqual([' ', ' '])
    expect(widgets).toEqual([
      'ListPrefixWidget:- ',
      'CheckboxWidget:[x]',
      'ListPrefixWidget:- ',
      'CheckboxWidget:[ ]',
    ])
    expect(marks).toEqual(['cm-md-task-done:done'])
    expect(render('- [x] done', 8).widgets).toEqual(['ListPrefixWidget:- ', 'CheckboxWidget:[x]'])
    // A new task has its checkbox before it has text.
    expect(render('- [ ] ', 6).widgets).toEqual(['ListPrefixWidget:- ', 'CheckboxWidget:[ ]'])
  })

  it('hang wrapped and continued lines at the item text, nested items further in', () => {
    const doc = '- one\n  more of one\n  - nested\n\n10. ten'
    const { lines, hidden } = render(doc)
    expect(lines).toEqual([
      '1:padding-left: 1.30em; text-indent: -1.30em',
      '2:padding-left: 1.30em',
      '3:padding-left: 2.60em; text-indent: -2.60em',
      '5:padding-left: 2.10em; text-indent: -2.10em',
    ])
    expect(hidden).toEqual(['  '])
    // Also while that line is edited.
    expect(render(doc, 10).hidden).toEqual(['  '])
  })

  it('leave lists inside quotes as they are', () => {
    expect(render('> - quoted item').lines).toEqual(['1:cm-md-blockquote'])
  })
})

describe('blocks', () => {
  it('hide quote markers and style quoted lines', () => {
    const { hidden, lines } = render('> quoted\n> more\n\nafter', 20)
    expect(hidden).toEqual(['> ', '> '])
    expect(lines).toEqual(['1:cm-md-blockquote', '2:cm-md-blockquote'])
  })

  it('collapse code fences to a language label outside the block', () => {
    const doc = '```js\nlet a = 1\n```\n\nafter'
    const outside = render(doc, doc.length)
    expect(outside.widgets).toEqual(['FenceLabelWidget:```js'])
    expect(outside.hidden).toEqual(['```'])
    const inside = render(doc, 8)
    expect(inside.widgets).toEqual([])
    expect(inside.hidden).toEqual([])
  })

  it('draw horizontal rules', () => {
    expect(render('a\n\n---\n\nb', 0).widgets).toEqual(['RuleWidget:---'])
  })

  it('render images from paths relative to the document', () => {
    const doc = '![moon](img/moon.png)\n\nx'
    const { widgets } = render(doc, doc.length)
    expect(widgets).toEqual(['ImageWidget:![moon](img/moon.png)'])
  })
})

describe('images', () => {
  const sources = (doc: string, extensions: Extension) => {
    const state = EditorState.create({
      doc,
      extensions: [markdown({ base: markdownLanguage }), extensions],
    })
    ensureSyntaxTree(state, doc.length, 5000)
    const found: unknown[] = []
    buildLiveDecorations(state, []).between(0, doc.length, (_from, _to, value) => {
      const widget = (
        value.spec as { widget?: { src?: string; alt?: string; fallbacks?: readonly string[] } }
      ).widget
      if (widget?.fallbacks) found.push([widget.src, widget.alt, ...widget.fallbacks])
    })
    return found
  }
  const doc = '![moon](moon.png) ![[map.png|The map]] `![[code.png]]`'

  it('are where the app says, with other places to look', () => {
    const images = imageSources.of((target, form) =>
      form === 'embed' ? [`a/${target}`, `b/${target}`] : [target],
    )
    expect(sources(doc, images)).toEqual([
      ['moon.png', 'moon'],
      ['a/map.png', 'The map', 'b/map.png'],
    ])
  })

  it('are left as they are written where the app has not said', () => {
    expect(sources(doc, [])).toEqual([])
  })
})

describe('tables', () => {
  const table = '| Name | Era |\n| :--- | ---: |\n| `a|b` | 1 |\n| x \\| y | 2 |'

  it('collapse to a widget only when the selection is outside', () => {
    const doc = `${table}\n\nafter`
    const outside = stateFor(doc, doc.length)
    ensureSyntaxTree(outside, doc.length, 5000)
    expect(tableCollapses(outside, { from: 0, to: table.length })).toBe(true)
    expect(tableCollapses(stateFor(doc, 3), { from: 0, to: table.length })).toBe(false)
  })

  it('are drawn while read aloud, until the cursor is moved', () => {
    const at = (untouched: boolean) =>
      EditorState.create({
        doc: table,
        selection: { anchor: 3 },
        extensions: [
          markdown({ base: markdownLanguage }),
          spoken.of({ from: 2, to: 6, untouched }),
        ],
      })
    expect(tableCollapses(at(true), { from: 0, to: table.length })).toBe(true)
    expect(tableCollapses(at(false), { from: 0, to: table.length })).toBe(false)
  })

  it('parse cells, alignment, escaped pipes and pipes inside code', () => {
    expect(parseTable(table)).toEqual({
      header: ['Name', 'Era'],
      alignments: ['left', 'right'],
      rows: [
        ['`a|b`', '1'],
        ['x | y', '2'],
      ],
    })
    expect(splitRow('no | outer | pipes')).toEqual(['no', 'outer', 'pipes'])
  })
})

import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'

// An app gives its colours and fonts as CSS variables on the editor or above it; see the README.
// Without them it's drawn in shades of the text's own colour.
const shade = (percent: number) => `color-mix(in srgb, currentColor ${percent}%, transparent)`
const value = (name: string, otherwise: string) => `var(--md-${name}, ${otherwise})`

const accent = value('accent', 'currentColor')
const muted = value('muted', shade(65))
const border = value('border', shade(20))
const surface = value('surface', shade(6))
const mark = value('mark', muted)
const quoteBar = value('quote-bar', border)
const bad = value('bad', 'currentColor')
const mono = value('font-mono', 'ui-monospace, monospace')
const ui = value('font-ui', 'inherit')
const code = (name: string) => value(`code-${name}`, 'currentColor')

const highlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '650' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.link, color: accent },
  { tag: tags.url, color: muted },
  { tag: tags.monospace, fontFamily: mono },
  { tag: tags.quote, color: muted },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.labelName], color: mark },
  // Code inside fenced blocks
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: code('keyword') },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: code('string') },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: code('number') },
  { tag: [tags.comment, tags.meta], color: muted, fontStyle: 'italic' },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: code('function'),
  },
  { tag: [tags.typeName, tags.className, tags.tagName], color: code('type') },
  { tag: [tags.propertyName, tags.attributeName], color: code('property') },
])

const look = EditorView.theme({
  '.cm-md-heading': { fontWeight: '650', lineHeight: '1.3' },
  '.cm-md-h1': { fontSize: value('h1', '2em'), padding: '0.6em 0 0.25em !important' },
  '.cm-md-h2': {
    fontSize: value('h2', '1.55em'),
    padding: '0.55em 0 0.2em !important',
    borderBottom: `1px solid ${border}`,
  },
  '.cm-md-h3': { fontSize: value('h3', '1.3em'), padding: '0.5em 0 0.15em !important' },
  '.cm-md-h4': { fontSize: value('h4', '1.12em'), padding: '0.4em 0 0.1em !important' },
  '.cm-md-h5, .cm-md-h6': { fontSize: '1em', padding: '0.3em 0 0 !important', color: muted },
  '.cm-md-setext-mark': { fontSize: '0.8em', color: mark },

  '.cm-md-strong': { fontWeight: '700' },
  '.cm-md-em': { fontStyle: 'italic' },
  '.cm-md-strike': { textDecoration: 'line-through', color: muted },
  '.cm-md-code': {
    fontFamily: mono,
    fontSize: '0.88em',
    backgroundColor: surface,
    borderRadius: '3px',
    padding: '0.1em 0.3em',
  },
  '.cm-md-link': { color: accent, textDecoration: 'underline', textUnderlineOffset: '2px' },
  '.cm-md-url, .cm-md-image-source, .cm-md-html': {
    color: mark,
    fontFamily: mono,
    fontSize: '0.88em',
  },
  '.cm-md-listmark': { color: muted },
  '.cm-md-list-prefix': {
    display: 'inline-block',
    textIndent: '0',
    whiteSpace: 'pre',
    verticalAlign: 'top',
  },
  '.cm-md-bullet': { display: 'inline-block', width: '1.1em', color: muted },
  '.cm-md-checkbox': {
    fontSize: 'inherit',
    width: '1.05em',
    margin: '0 0.45em 0 0',
    verticalAlign: 'middle',
    cursor: 'pointer',
    accentColor: accent,
  },
  '.cm-md-task-done': { color: muted, textDecoration: 'line-through' },

  '.cm-md-blockquote': {
    borderLeft: `3px solid ${quoteBar}`,
    paddingLeft: '1em !important',
    color: muted,
    fontStyle: 'italic',
  },

  '.cm-md-hr-line': { padding: '0.6em 0 !important' },
  '.cm-md-hr': {
    display: 'inline-block',
    width: '100%',
    borderTop: `1px solid ${border}`,
    verticalAlign: 'middle',
  },

  '.cm-md-codeblock': {
    fontFamily: mono,
    fontSize: '0.86em',
    lineHeight: '1.55',
    backgroundColor: surface,
    padding: '0 1em !important',
  },
  '.cm-md-codeblock-begin': {
    borderTopLeftRadius: '5px',
    borderTopRightRadius: '5px',
    paddingTop: '0.4em !important',
  },
  '.cm-md-codeblock-end': {
    borderBottomLeftRadius: '5px',
    borderBottomRightRadius: '5px',
    paddingBottom: '0.4em !important',
  },
  '.cm-md-fence': { fontSize: '0.72em', lineHeight: '1.4', color: muted, textAlign: 'right' },
  '.cm-md-fence-label': { fontFamily: ui, letterSpacing: '0.04em' },

  '.cm-md-image-wrap': { display: 'inline-block', maxWidth: '100%' },
  '.cm-md-image': {
    display: 'block',
    maxWidth: '100%',
    maxHeight: '70vh',
    margin: '0.5em 0',
    borderRadius: '4px',
  },
  '.cm-md-image-broken': { color: bad, fontFamily: ui, fontSize: '0.85em' },

  '.cm-md-table-source': { fontFamily: mono, fontSize: '0.86em' },
  // A table may run wider than the text: up to twice the column, as far as the editor allows, centered on the column.
  // 100% is the column; 100cqw is the scroller (the container set below), less a margin of 16px each side.
  '.cm-scroller': { containerType: 'inline-size' },
  '.cm-md-table-wrap': {
    '--table-width': 'max(100%, min(200%, 100cqw - 32px))',
    display: 'flex',
    justifyContent: 'safe center',
    boxSizing: 'border-box',
    width: 'var(--table-width)',
    marginTop: '0.5em',
    marginBottom: '0.5em',
    marginLeft: 'calc((100% - var(--table-width)) / 2)',
    overflowX: 'auto',
    cursor: 'text',
  },
  '.cm-md-table': {
    borderCollapse: 'collapse',
    fontSize: '0.95em',
    lineHeight: '1.5',
    flex: '0 1 auto',
  },
  '.cm-md-table th, .cm-md-table td': { border: `1px solid ${border}`, padding: '0.3em 0.75em' },
  '.cm-md-table .cm-md-cell-nowrap': { whiteSpace: 'nowrap' },
  '.cm-md-table th': { backgroundColor: surface, fontWeight: '650' },
  '.cm-md-table code': { fontFamily: mono, fontSize: '0.9em' },
})

export const markdownTheme: Extension = [look, syntaxHighlighting(highlight)]

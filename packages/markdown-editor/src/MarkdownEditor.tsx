import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { Annotation, Compartment, EditorState, Prec, Transaction } from '@codemirror/state'
import {
  drawSelection,
  dropCursor,
  EditorView,
  keymap,
  placeholder as placeholderText,
} from '@codemirror/view'
import {
  type Ref,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { formattingKeys, leaveMarks } from './commands.ts'
import { type ImageSources, imageSources, livePreview } from './livePreview.ts'
import { minimalChange } from './minimalChange.ts'
import { markdownTheme } from './theme.ts'

/** Marks text set from outside, which is no edit to report or undo. */
const fromOutside = Annotation.define<boolean>()

/** As tall as its text, or its frame, and in the page's own type. */
const inPage = EditorView.theme({
  // These fill a frame that's a flex column, and do nothing in any other.
  '&': { flex: '1 0 auto', backgroundColor: 'transparent', color: 'inherit' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    flex: '1 0 auto',
    fontFamily: 'inherit',
    lineHeight: 'inherit',
    overflow: 'visible',
  },
  '.cm-content': {
    alignSelf: 'stretch',
    padding: '0',
    minHeight: '1.6em',
    caretColor: 'var(--md-accent, currentColor)',
  },
  '.cm-line': { padding: '0' },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--md-accent, currentColor)',
    borderLeftWidth: '2px',
  },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
    {
      backgroundColor: 'var(--md-selection, color-mix(in srgb, currentColor 18%, transparent))',
    },
  // As wide as the text, and starting where it does.
  '.cm-md-table-wrap': { '--table-width': '100%', justifyContent: 'flex-start' },
  '.cm-placeholder': {
    color: 'var(--md-muted, color-mix(in srgb, currentColor 65%, transparent))',
  },
})

/** Where the text can't be edited, a plain click follows a link. */
const openLinks = EditorView.domEventHandlers({
  click(event) {
    const link = event.target instanceof Element && event.target.closest<HTMLElement>('[data-href]')
    const href = link ? link.dataset.href : undefined
    if (event.ctrlKey || event.metaKey || !href || !/^https?:\/\//i.test(href)) return false
    window.open(href, '_blank', 'noopener')
    return true
  },
})

/** What an app can have the editor do, by its `ref`. */
export interface MarkdownEditorHandle {
  /** Puts the cursor after the last of the text, and brings it into view. */
  focusEnd: () => void
}

export interface MarkdownEditorProps {
  ref?: Ref<MarkdownEditorHandle>
  /** The Markdown. When it's changed elsewhere, only what differs is, and the cursor stays. */
  value: string
  onChange: (value: string) => void
  /** What it's called, for screen readers. */
  label: string
  /** What's said where there's no text yet. */
  placeholder?: string
  /** Read and selectable, but not changed. */
  readOnly?: boolean
  /** Starts with the cursor in it. */
  autoFocus?: boolean
  /** Where images are. Without it they're left as they're written. Fixed when the editor is made. */
  images?: ImageSources
  className?: string
}

/** Markdown edited as it reads, as tall as its text. */
export function MarkdownEditor({
  ref,
  value,
  onChange,
  label,
  placeholder = '',
  readOnly = false,
  autoFocus = false,
  images,
  className,
}: MarkdownEditorProps) {
  const container = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  /** The text last reported or received: only another one is news. */
  const known = useRef(value)
  const [setting] = useState(() => new Compartment())
  const changed = useEffectEvent((text: string) => {
    known.current = text
    onChange(text)
  })
  const settings = () => [
    EditorState.readOnly.of(readOnly),
    EditorView.editable.of(!readOnly),
    readOnly ? openLinks : [],
    EditorView.contentAttributes.of({
      'aria-label': label,
      ...(readOnly && { tabindex: '0', 'aria-readonly': 'true' }),
    }),
    placeholder ? placeholderText(placeholder) : [],
  ]
  const create = useEffectEvent((parent: HTMLElement) => {
    known.current = value
    return new EditorView({
      parent,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          drawSelection(),
          dropCursor(),
          EditorView.lineWrapping,
          markdown({ base: markdownLanguage }),
          images ? imageSources.of(images) : [],
          // Enter at the end of bold text ends it, then does what it does.
          Prec.highest(keymap.of([{ key: 'Enter', run: (editor) => leaveMarks(editor) && false }])),
          livePreview,
          inPage,
          markdownTheme,
          EditorView.contentAttributes.of({
            spellcheck: 'true',
            autocorrect: 'on',
            autocapitalize: 'on',
          }),
          setting.of(settings()),
          // Tab is only for lists: elsewhere it goes on to the next control.
          keymap.of([...formattingKeys, ...defaultKeymap, ...historyKeymap]),
          EditorView.updateListener.of((update) => {
            if (
              update.docChanged &&
              !update.transactions.some((each) => each.annotation(fromOutside))
            ) {
              changed(update.state.doc.toString())
            }
          }),
        ],
      }),
    })
  })
  const focusFirst = useEffectEvent((editor: EditorView) => {
    if (autoFocus) editor.focus()
  })

  useLayoutEffect(() => {
    if (!container.current) return
    const editor = create(container.current)
    view.current = editor
    focusFirst(editor)
    // The space around the text is part of the field, as it is in any other.
    const frame = container.current
    const press = (event: MouseEvent) => {
      if (event.target !== frame || event.button !== 0 || editor.state.readOnly) return
      event.preventDefault()
      const at = editor.posAtCoords({ x: event.clientX, y: event.clientY }, false)
      editor.dispatch({ selection: { anchor: at } })
      editor.focus()
    }
    frame.addEventListener('mousedown', press)
    return () => {
      frame.removeEventListener('mousedown', press)
      editor.destroy()
      view.current = null
    }
  }, [])

  useImperativeHandle(ref, () => ({
    focusEnd() {
      const editor = view.current
      if (!editor) return
      editor.focus()
      editor.dispatch({ selection: { anchor: editor.state.doc.length }, scrollIntoView: true })
    },
  }))

  useLayoutEffect(() => {
    const editor = view.current
    if (!editor || value === known.current) return
    known.current = value
    const current = editor.state.doc.toString()
    if (current === value) return
    editor.dispatch({
      changes: minimalChange(current, value),
      annotations: [fromOutside.of(true), Transaction.addToHistory.of(false)],
    })
  }, [value])

  const reconfigure = useEffectEvent((editor: EditorView) =>
    editor.dispatch({ effects: setting.reconfigure(settings()) }),
  )
  useLayoutEffect(() => {
    if (view.current) reconfigure(view.current)
  }, [readOnly, label, placeholder])

  return <div ref={container} className={className} />
}

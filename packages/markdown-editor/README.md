# @norn-apps/markdown-editor

Markdown edited as it reads, from Verdandi. Headings, lists, checkboxes, quotes, tables and code are
drawn in place, and their marks show only where the cursor is. The text stays plain Markdown.

```tsx
import { MarkdownEditor } from '@norn-apps/markdown-editor'

<MarkdownEditor label="Notes" value={notes} onChange={setNotes} placeholder="Nothing yet." className="notes" />
```

It is as tall as its text and takes the page's font, size and colour, so the page frames it. When
`value` is changed from elsewhere, only what differs is, and the cursor stays. With `readOnly` it can
be read and selected.

To fill a panel, make it a flex column at least as tall: `flex flex-col min-h-full` in Tailwind, inside
what scrolls. A click anywhere in it then goes to the text. `ref` has `focusEnd()`, which puts the cursor
after the last of the text, for when the app has just added some.

An app that links to this folder, rather than installing from npm, must keep to one copy of React, or the
editor fails as soon as it's shown, though only in a build: `resolve: { dedupe: ['react'] }` in its Vite
config.

## Keys

As in Google Docs: Ctrl+B, Ctrl+I, Alt+Shift+5 (struck out), Ctrl+Alt+1 to 6 (headings) and 0 (plain),
Ctrl+Shift+7, 8 and 9 (numbers, bullets, checklist). Ctrl and the backtick key is code. Tab and Shift+Tab move a list item
in and out; anywhere else Tab goes on to the next control. Ctrl+click follows a link.

## Colours and sizes

CSS variables, on the editor or above it. Each has a default made from the text's own colour.

| Variable | For |
| --- | --- |
| `--md-accent` | Links, checkboxes, the cursor |
| `--md-muted`, `--md-mark` | Quieter text; Markdown's marks |
| `--md-border`, `--md-quote-bar`, `--md-surface` | Lines; the bar beside a quote; behind code |
| `--md-selection`, `--md-bad` | Selected text; an image that isn't found |
| `--md-font-mono`, `--md-font-ui` | Code; labels |
| `--md-h1` to `--md-h4` | Sizes of headings |
| `--md-code-keyword`, `-string`, `-number`, `-function`, `-type`, `-property` | Code in a language |

## Images

They're left as they're written unless the app says where they are, in the order to try:

```tsx
<MarkdownEditor … images={(target, form) => [urlFor(target)]} />
```

`form` is `image` for `![](target)` and `embed` for `![[target]]`.

## In a CodeMirror editor of the app's own

`livePreview`, `markdownTheme`, `formattingKeys` and the commands are CodeMirror extensions, for an app
that needs more than the component (Verdandi does). `spoken` tells it what's being read aloud, so that a
table being read is drawn and its cell marked. If the app links to this folder rather than installing
from npm, CodeMirror must still be one copy:

```ts
import { oneCopy } from '@norn-apps/markdown-editor/vite'

export default defineConfig({ resolve: { dedupe: [...oneCopy] } })
```

and in its `tsconfig.json`, `"paths": { "@codemirror/*": ["./node_modules/@codemirror/*"], "@lezer/*": ["./node_modules/@lezer/*"] }`.

`@norn-apps/markdown-editor/tables` finds the tables and cells in a text, with no CodeMirror.

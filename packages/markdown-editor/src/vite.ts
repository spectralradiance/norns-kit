/**
 * For Vite's `resolve.dedupe` in an app that uses CodeMirror itself and links to this package's
 * folder. CodeMirror only works as one copy, and a linked package finds its own beside it.
 */
export const oneCopy = [
  '@codemirror/commands',
  '@codemirror/lang-markdown',
  '@codemirror/language',
  '@codemirror/state',
  '@codemirror/view',
  '@lezer/common',
  '@lezer/highlight',
]

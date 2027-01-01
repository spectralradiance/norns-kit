# @norn-apps/ai-core

What the Norn apps share for AI, so that each app only has to say what an assistant can do in it.

- **Tools.** A `Tool` has a name, a description, an input and a function. It's the same tool whether
  Claude asks for it from outside or a model does in the app's own chat.
- **One history.** What assistants did in every app goes in one folder of the user's, a file a month
  (`2027-01.jsonl`) and a line an entry. An entry keeps what each thing was before and after, so it
  can be undone.
- **Claude.** `serveTools` offers an app's tools over the Model Context Protocol, to Claude Code,
  Claude Desktop or any other assistant that speaks it. It uses the program's own input and output,
  and opens no port.

```ts
import { type Tool } from '@norn-apps/ai-core'
import { History, serveTools } from '@norn-apps/ai-core/node'

const tools: Tool[] = [
  {
    name: 'find_tasks',
    description: 'Finds tasks by their words.',
    input: { type: 'object', properties: { words: { type: 'string' } } },
    run: async ({ words }) => ({ content: '…', summary: `Looked for “${words}”` }),
  },
]
const history = new History(folder)
await serveTools({
  app: 'fylgja',
  version: '1.0.0',
  instructions: 'The user’s tasks and projects.',
  tools,
  keep: (entry) => history.add(entry),
})
```

`runTool` checks an input and runs a tool, for an app's own chat. `canUndo` says whether everything
an entry changed is still as it left it.

Still to come: the models themselves (Claude, others, and ones on the device), with each app's
choice of them, in place of Verdandi's Python server.

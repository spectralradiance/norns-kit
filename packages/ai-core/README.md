# @norn-apps/ai-core

What the Norn apps share for AI, so that each app only has to say what an assistant can do in it.

- **Tools.** A `Tool` has a name, a description, an input and a function. It's the same tool whether
  Claude asks for it from outside or a model does in the app's own chat.
- **One history.** What assistants did in every app goes in one folder of the user's, a file a month
  (`2027-01.jsonl`) and a line an entry. An entry keeps what each thing was before and after, so it
  can be undone.
- **Models.** `converse` has a model answer, using the tools until it's done: Claude, OpenAI's,
  Google's, those of any host with an API like OpenAI's, or ones on the computer with Ollama. It tells
  the app each word and each thing done as it comes. `findModels` lists what there is to choose from.
- **Keys and chats.** `Keys` keeps the user's keys, encrypted by the system, and `Chats` keeps their
  conversations, a file each.
- **Notes of what's said.** `NoteTaker` listens, keeps the words, has a summary kept up to date, and
  takes questions, for a meeting or anything else. The app says where the notes are kept and which model
  is used, if any.
- **Claude, from outside.** `serveTools` offers an app's tools over the Model Context Protocol, to Claude Code,
  Claude Desktop or any other assistant that speaks it. It uses the program's own input and output,
  and opens no port.
- **An app's tools, from another app.** `useTools` starts a program that offers tools that way, and
  gives them as if they were the app's own. Gjallarhorn's chat looks things up in the others with it.
- **Finding by words.** `findByWords` ranks records by the words in them, whatever their accents and
  endings, for a `search` tool.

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
  app: 'valkyrie',
  version: '1.0.0',
  instructions: 'The user’s tasks and projects.',
  tools,
  keep: (entry) => history.add(entry),
})
```

An app's own chat uses the same tools and history:

```ts
import { converse } from '@norn-apps/ai-core/models'

const messages = [{ role: 'user', text: 'What’s open for the garden?' }]
await converse({
  app: 'valkyrie',
  choice: { id: '1', provider: 'ollama', model: 'qwen3:14b', name: 'Qwen 3' },
  system: 'You’re the assistant in Valkyrie.',
  tools,
  messages, // what comes of it is added here
  keep: (entry) => history.add(entry),
  on: (happening) => show(happening),
})
```

What goes wrong comes as a `ModelError`, in words for the user. However it ends, the conversation can
go on. Messages are only ever added to, since Claude checks that what came before its own words is as
it was. `sentTo` says who gets what a model reads, if anyone does. One model is never used in place of
another the user chose, except that Anthropic may pass what a newer Claude model declines to another
Claude model.

Taking notes has a part in the page, and a part where the model is:

```ts
// In the page. `ear` is from `createEar` in @norn-apps/speech-listen.
import { NoteTaker } from '@norn-apps/ai-core/notes'

const taker = new NoteTaker({
  ear,
  read: (id) => store.get(id), // a record with the fields of `Notes`; `blankNotes()` makes them
  write: (id, patch) => store.update(id, patch),
  sumUp: (id, { whole, signal }) => desktop.sumUp(id, whole, signal), // undefined for no summary
  answer: (id, question, work) => desktop.ask(id, question, work),
  prepare: (id, work) => desktop.prepare(id, work),
})
await taker.start(id, ['microphone', 'computer']) // from a click
await taker.ask(id, 'What did they say about the cover?')
await taker.stop() // `leave()` when the app is closing

// In the desktop part
import { askAbout, prepare, sumUp } from '@norn-apps/ai-core/models'

const about = { what: 'a meeting', facts: 'Name: Spring catalog\nThe others: Ana' }
const { summary, summed } = await sumUp({ choice, key, notes, occasion: about, whole })
```

`notesFrom` and `noteRuns` carry these between the two parts, so an app needn't write that itself: the page
spreads `notesFrom(post)` into the `NoteTaker`, and the desktop part answers with `noteRuns(work)`, which
can also stop everything, such as before locking.

`sumUp` and `prepare` take another `layout` for what isn't a meeting. Long talks are taken in parts, and what the user
changed in a summary is kept. None of it writes to the history except `askAbout`, through its `keep`, so an
app that keeps nothing there can leave that out.

`.` and `./notes` are for an app's page; `./models` and `./node` are for its desktop part, where the keys stay.
`runTool` checks an input and runs a tool. `canUndo` says whether everything an entry changed is still
as it left it.

For a single task, `askInOrder` asks the first model that can answer, in the order the user has put
them in. It goes on to the next when one has no key, is busy, can't be reached or declines, but not
once it has begun to speak, and it tells the app each time. `askModel` asks just one.

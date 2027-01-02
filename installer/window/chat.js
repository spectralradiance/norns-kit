/* global updater */
import { drawMarkdown } from './markdown.js'

const $ = (id) => document.getElementById(id)
const log = $('log')
const composer = $('composer')
const box = $('message')
let settings
/** The chat that's open, or that will be made by what's asked first. */
let chat = { messages: [], links: [], web: [] }
let answering = false
/** What has come of the answer so far. */
let coming = ''
let doing = ''
let problems = []
let following = true
/** Set while nothing has come for some time. */
let waiting
let slow = false
function heard(more = answering) {
  clearTimeout(waiting)
  slow = false
  if (more)
    waiting = setTimeout(() => {
      slow = true
      draw()
    }, 20_000)
}

function make(tag, props = {}, ...children) {
  const made = Object.assign(document.createElement(tag), props)
  made.append(...children)
  return made
}
/** Asks the desktop part. What went wrong comes back as words for the user. */
export async function call(what, given) {
  const { value, problem } = await updater.ask(what, given)
  if (problem) throw new Error(problem)
  return value
}

/** An answer's link: to a thing in an app, or to an address that was in what it read. */
function linkTo(href, words) {
  const at = Number(/^link:(\d+)$/.exec(href)?.[1])
  const app = chat.links[at - 1]
  const web = !at && chat.web.includes(href)
  if (!app && !web) return undefined
  const link = make('a', { href: '#', title: app ? `Open in ${app}` : href }, ...words)
  link.addEventListener('click', (event) => {
    event.preventDefault()
    const going = app
      ? call('follow', { id: chat.id, link: at })
      : call('openWeb', { id: chat.id, url: href })
    going.catch(fail)
  })
  return link
}

function drawMessage(message) {
  if (message.role === 'user') return make('div', { className: 'asked', textContent: message.text })
  if (message.role === 'assistant')
    return message.text
      ? make('div', { className: 'answer' }, ...drawMarkdown(message.text, linkTo))
      : ''
  return make(
    'ul',
    { className: 'deeds' },
    ...message.results.map(({ summary, problem }) =>
      make('li', { textContent: summary, title: problem ?? '' }),
    ),
  )
}

const SLOW =
  'Still waiting for the model. If another app is using it, this is answered when that’s done.'
const EXAMPLES = [
  'What did I finish reading lately?',
  'Where did I leave off writing?',
  'What’s next in my projects, and what have I read that could help?',
]
function welcome() {
  const ready = settings.apps.filter((a) => a.open && a.state === 'ready').map((a) => a.name)
  const older = settings.apps.filter((a) => a.state === 'older').map((a) => a.name)
  const said = [make('h2', { textContent: 'Ask across your apps' })]
  if (!settings.models.length)
    said.push(
      make('p', {
        textContent:
          'First choose a model: one on this computer with Ollama, or one from a company, with a key of yours.',
      }),
      button('Choose a model', () => show('settings')),
    )
  else if (ready.length)
    said.push(
      make('p', {
        textContent: `It looks things up in ${listed(ready)}, open or not, and changes nothing.`,
      }),
      make(
        'div',
        { className: 'examples' },
        ...EXAMPLES.map((text) => button(text, () => say(text))),
      ),
    )
  if (older.length)
    said.push(
      make('p', {
        className: 'quiet',
        textContent: `${listed(older)} can be asked once ${older.length > 1 ? 'they’ve' : 'it has'} been updated.`,
      }),
    )
  return make('div', { className: 'welcome' }, ...said)
}

const listed = (names) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
function button(text, onClick, more = {}) {
  const made = make('button', { type: 'button', textContent: text, ...more })
  made.addEventListener('click', onClick)
  return made
}

function draw() {
  const drawn = chat.messages.map(drawMessage)
  if (coming) drawn.push(make('div', { className: 'answer' }, ...drawMarkdown(coming, linkTo)))
  else if (answering)
    drawn.push(
      make('p', {
        className: 'doing',
        role: 'status',
        textContent: slow ? SLOW : doing || 'Thinking…',
      }),
    )
  for (const text of problems)
    drawn.push(make('p', { className: 'problem', role: 'alert', textContent: text }))
  const last = chat.messages.at(-1)?.role
  if (!answering && problems.length && last && last !== 'assistant')
    drawn.push(button('Try again', () => say()))
  log.replaceChildren(...(drawn.length ? drawn : [welcome()]))
  $('chat-title').textContent = chat.title ?? ''
  $('send').hidden = answering
  $('stop').hidden = !answering
  if (following) log.scrollTop = log.scrollHeight
}
let due = false
/** A few times a second, however fast the words come. Not by frames, which stop when it's covered. */
function drawSoon() {
  if (due) return
  due = true
  setTimeout(() => {
    due = false
    draw()
  }, 60)
}
log.addEventListener('scroll', () => {
  following = log.scrollHeight - log.scrollTop - log.clientHeight < 40
})

const fail = (e) => {
  problems.push(e.message)
  draw()
}

async function say(text) {
  if (answering) return
  answering = following = true
  coming = doing = ''
  problems = []
  if (text) chat.messages.push({ role: 'user', text })
  heard()
  draw()
  try {
    const { id, title } = await call('say', { id: chat.id, text })
    Object.assign(chat, { id, title })
    draw()
  } catch (e) {
    answering = false
    heard()
    // What was asked is given back, to be asked again.
    if (text) {
      chat.messages.pop()
      box.value = text
    }
    fail(e)
  }
}

updater.onSaid((said) => {
  if (chat.id && said.chat !== chat.id) return
  if (said.type === 'text') coming += said.text
  else if (said.type === 'using') doing = said.text
  else if (said.type === 'problem') problems.push(said.text)
  else if (said.type === 'message') {
    chat.messages.push(said.message)
    Object.assign(chat, { links: said.links, web: said.web })
    coming = ''
  } else if (said.type === 'end') {
    answering = false
    coming = doing = ''
  }
  heard()
  drawSoon()
})

composer.addEventListener('submit', (event) => {
  event.preventDefault()
  const text = box.value.trim()
  if (!text || answering || !settings.models.length) return
  box.value = ''
  void say(text)
})
box.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  composer.requestSubmit()
})
$('stop').addEventListener('click', () => void call('stop', { id: chat.id }))

function begin() {
  chat = { messages: [], links: [], web: [] }
  answering = false
  coming = doing = ''
  problems = []
  show('ask')
  draw()
  box.focus()
}
$('new').addEventListener('click', begin)

async function open(id) {
  const { answering: still, ...found } = await call('open', { id })
  chat = found
  answering = still
  coming = doing = ''
  problems = []
  following = true
  show('ask')
  draw()
}

const day = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
async function drawEarlier() {
  const all = await call('earlier')
  $('earlier').replaceChildren(
    make('h2', { textContent: 'Earlier chats' }),
    all.length
      ? make(
          'ul',
          {},
          ...all.map(({ id, title, updated }) => {
            const remove = button('Delete', async () => {
              await call('remove', { id }).catch(fail)
              if (chat.id === id) chat = { messages: [], links: [], web: [] }
              draw()
              await drawEarlier()
            })
            remove.setAttribute('aria-label', `Delete the chat ${title}`)
            return make(
              'li',
              {},
              button(title || 'Untitled', () => void open(id).catch(fail), { className: 'line' }),
              make('span', { className: 'quiet', textContent: day(updated) }),
              remove,
            )
          }),
        )
      : make('p', { className: 'quiet', textContent: 'Your chats will be listed here.' }),
  )
}

/** What's under the message box: what it can see, and who gets it. */
function drawSeen() {
  const model = settings.models.find((m) => m.id === settings.use)
  const asked = settings.apps.filter((a) => a.open && a.state !== 'missing').map((a) => a.name)
  const change = button('Change', () => show('settings'), { className: 'link' })
  $('seen').replaceChildren(
    ...(model
      ? [
          asked.length
            ? `${model.name} can look in ${listed(asked)}. `
            : `${model.name} can’t look in any app. `,
          model.sentTo
            ? `What it reads is sent to ${model.sentTo}. `
            : 'Nothing leaves this computer. ',
        ]
      : ['No model is chosen. ']),
    change,
  )
}

function use(now) {
  settings = now
  drawSeen()
  draw()
  drawSettings()
}

const STATES = {
  missing: 'Not installed',
  older: 'Needs its next update first',
}
function drawSettings() {
  const problem = make('p', { className: 'problem', role: 'alert' })
  const trying = (promise) => promise.then(use).catch((e) => (problem.textContent = e.message))
  const tick = (type, checked, onChange, ...words) => {
    const input = make('input', { type, checked })
    input.addEventListener('change', () => onChange(input.checked))
    return make('label', {}, input, make('span', {}, ...words))
  }
  const quiet = (text) => make('small', { textContent: text })
  const apps = settings.apps.map(({ id, name, state, ...app }) =>
    make(
      'li',
      {},
      tick(
        'checkbox',
        app.open,
        (on) => trying(call('letIn', { app: id, open: on })),
        name,
        quiet(STATES[state] ?? ''),
      ),
    ),
  )
  const models = settings.models.map(({ id, name, by, sentTo }) => {
    const choose = tick(
      'radio',
      id === settings.use,
      () => trying(call('use', { model: id })),
      name,
      quiet(
        sentTo
          ? `${by}. What it reads is sent to ${sentTo}.`
          : 'On this computer. Nothing leaves it.',
      ),
    )
    const remove = button('Remove', () => trying(call('removeModel', { id })))
    remove.setAttribute('aria-label', `Remove ${name}`)
    return make('li', {}, choose, ...(settings.models.length > 1 ? [remove] : []))
  })
  const keys = settings.keys.map((name) =>
    make(
      'li',
      {},
      make('span', { textContent: settings.providers[name] ?? name.replace(/^compatible /, '') }),
      button('Forget', () => trying(call('forgetKey', { name }))),
    ),
  )
  $('settings').replaceChildren(
    make('h2', { textContent: 'What it can look in' }),
    make('p', {
      className: 'quiet',
      textContent:
        'What Valkyrie keeps back from AI, such as money and meetings, is kept back here too; that’s chosen in Valkyrie. Documents that seem to have a password or card number in them are left out. Skuldr’s private contacts can be looked up, but not their email addresses. Fylgja is private, and can’t be asked.',
    }),
    make('ul', {}, ...apps),
    make('h2', { textContent: 'Model' }),
    make('ul', {}, ...models),
    adding(problem),
    problem,
    ...(keys.length
      ? [
          make('h2', { textContent: 'Your keys' }),
          make('p', {
            className: 'quiet',
            textContent: 'Encrypted, and kept only on this computer.',
          }),
          make('ul', {}, ...keys),
        ]
      : []),
  )
}

/** Where a model is, the key it needs, and then which one. */
function adding(problem) {
  const where = make(
    'select',
    {},
    ...Object.entries(settings.providers).map(([value, name]) =>
      make('option', {
        value,
        textContent: value === 'ollama' ? 'On this computer, with Ollama' : name,
      }),
    ),
  )
  where.value = 'ollama'
  const address = make('input', { type: 'url', placeholder: 'https://…/v1' })
  const key = make('input', { type: 'password', autocomplete: 'off' })
  const has = make('small')
  const choices = make('div', { className: 'choices' })
  const field = (text, input, ...more) =>
    make('label', { className: 'field' }, make('span', { textContent: text }), input, ...more)
  const fields = [field('Its address', address), field('Your key', key, has)]
  const fit = () => {
    fields[0].hidden = where.value !== 'compatible'
    fields[1].hidden = where.value === 'ollama'
    has.textContent = settings.keys.includes(where.value)
      ? 'One is kept already. Leave this empty to use it.'
      : ''
    choices.replaceChildren()
  }
  where.addEventListener('change', fit)
  const form = make(
    'form',
    {},
    field('From', where),
    ...fields,
    make('button', { textContent: 'Show its models' }),
    choices,
  )
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    problem.textContent = ''
    choices.replaceChildren(make('p', { className: 'quiet', textContent: 'Looking…' }))
    try {
      const baseUrl = where.value === 'compatible' ? address.value.trim() : undefined
      const found = await call('find', { provider: where.value, baseUrl, key: key.value })
      key.value = ''
      choices.replaceChildren(
        ...(found.length
          ? found.map((m) =>
              button(m.name, () =>
                call('addModel', m)
                  .then(use)
                  .catch((e) => (problem.textContent = e.message)),
              ),
            )
          : [make('p', { className: 'quiet', textContent: 'It has none that can do this.' })]),
      )
    } catch (e) {
      choices.replaceChildren()
      problem.textContent = e.message
    }
  })
  fit()
  return make(
    'details',
    { open: !settings.models.length },
    make('summary', { textContent: 'Add a model' }),
    form,
  )
}

let show = () => {}
/** Resolves to what's to be done when one of its pages is shown. Throws when there's no chat to be had. */
export async function startChat(showView) {
  settings = await call('settings')
  show = showView
  use(settings)
  return async (view) => {
    if (view === 'earlier') await drawEarlier()
    if (view === 'settings' || view === 'ask') use(await call('settings'))
    if (view === 'ask') box.focus()
  }
}

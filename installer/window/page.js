/* global updater */
import { startChat } from './chat.js'

const list = document.querySelector('#list')
const summary = document.querySelector('#summary')
const again = document.querySelector('#again')
const rows = new Map()
let looking = false

function button(text, onClick) {
  const made = document.createElement('button')
  made.textContent = text
  made.addEventListener('click', onClick)
  return made
}

function addRow({ id, name, about, icon, news }) {
  const row = document.createElement('li')
  const picture = Object.assign(document.createElement('img'), { src: icon, alt: '' })
  const words = Object.assign(document.createElement('div'), { className: 'words' })
  const title = Object.assign(document.createElement('div'), {
    className: 'name',
    textContent: name,
  })
  const state = Object.assign(document.createElement('div'), {
    className: 'state',
    textContent: about,
  })
  words.append(title, state)
  const details = button('Details', () => updater.details(id))
  details.hidden = true
  const open = button('Open', () => updater.open(id))
  open.setAttribute('aria-label', `Open ${name}`)
  row.append(picture, words, details, open)
  list.append(row)
  rows.set(id, { row, state, details })
  // Still so from before this window was opened.
  if (news?.state === 'waiting') show(news)
}

function sum() {
  const states = [...rows.values()].map((r) => r.row.dataset.state)
  const count = (...which) => states.filter((s) => which.includes(s)).length
  const failed = count('failed')
  if (failed > 0) return 'Some couldn’t be updated. The versions you have still work.'
  if (count('waiting') > 0) return 'Close the apps that are waiting, and they’ll be updated.'
  if (count('ready') > 0) return 'Putting in the new versions…'
  if (count('done') > 0) return 'Everything is up to date now.'
  return 'Everything was already up to date.'
}

function show({ id, state, message }) {
  const found = rows.get(id)
  if (!found) return
  found.row.dataset.state = state
  found.state.textContent = message
  found.details.hidden = state !== 'failed'
  if (state === 'building') summary.textContent = 'Updating. You can keep using your apps.'
  // An app can be closed long after the rest is done.
  if (!looking) summary.textContent = sum()
}
updater.onNews(show)

async function update() {
  again.disabled = looking = true
  summary.textContent = 'Looking for newer versions…'
  const problem = await updater.update()
  summary.textContent = problem ?? sum()
  again.disabled = looking = false
}

again.addEventListener('click', update)

/** The pages of the window, and the buttons in the bar that lead to them. */
const views = [...document.querySelectorAll('main > section')].map((v) => v.id)
let opened = async () => {}
function showPage(view) {
  const to = views.includes(view) ? view : 'apps'
  document.body.dataset.view = to
  for (const id of views) document.getElementById(id).hidden = id !== to
  for (const tab of document.querySelectorAll('[data-view]'))
    tab.setAttribute('aria-current', tab.dataset.view === to ? 'page' : 'false')
  void opened(to)
}
document.addEventListener('click', ({ target }) => {
  const view = target.closest('[data-view]')?.dataset.view
  if (view) showPage(view)
})
updater.onShow(showPage)
try {
  opened = await startChat(showPage)
  for (const part of document.querySelectorAll('[data-chat]')) part.hidden = false
  showPage(location.hash.slice(1) || 'ask')
} catch (e) {
  // The updates go on without it.
  console.error(e)
}

const { apps, background } = await updater.apps()
document.querySelector('#how').hidden = !background
apps.forEach(addRow)
if (apps.length > 0) await update()
else summary.textContent = 'None of the Norn apps is installed.'

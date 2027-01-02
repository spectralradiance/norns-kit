import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  safeStorage,
  shell,
} from 'electron'
import { APPS, INSTALLED, UPDATER } from '../apps.ts'
import { Background } from '../background.ts'
import { Updates } from './updates.js'

/**
 * Updates the Norn apps, and has the chat that looks things up in them. With --background, as it's begun when you sign in, it has no window until
 * it's opened again: it builds what's newly committed and puts it in when its app is closed, and it
 * keeps going what apps do while they're closed.
 * --quit ends that. With --shortcuts it only puts what's installed in the Start menu, and itself
 * among what Windows starts.
 *
 * Electron is ready only once this file has run to its end, so nothing here waits for it on the way.
 */
app.setName(UPDATER)
app.setPath('userData', join(INSTALLED, '.window'))
// Its shortcut says the same, without which Windows shows no notifications.
app.setAppUserModelId(process.execPath)
app.disableHardwareAcceleration()

const background = process.argv.includes('--background')
const programOf = (name) => join(INSTALLED, name, `${name}.exe`)
const installed = () => APPS.filter((a) => existsSync(programOf(a.name)))

function addShortcuts() {
  const menu =
    process.env.NORN_SHORTCUTS ??
    join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')
  const updater = { name: UPDATER, about: 'Keeps the Norn apps up to date' }
  const all = [
    ...installed(),
    { ...updater, namedByPath: true },
    { ...updater, folder: 'Startup', args: '--background' },
  ]
  for (const { name, about, namedByPath, folder = '', args } of all) {
    const target = programOf(name)
    if (!existsSync(target)) continue
    const made = shell.writeShortcutLink(join(menu, folder, `${name}.lnk`), {
      target,
      args,
      cwd: join(INSTALLED, name),
      description: about,
      ...(namedByPath && { appUserModelId: target }),
    })
    console.log(`${made ? 'Added' : 'Could not add'} ${join(folder, name)}`)
    if (!made) process.exitCode = 1
  }
}

let window
const named = (id) => APPS.find((a) => a.id === id)

/** Says once that an app has a new version, until that's in. */
const told = new Map()
function notify({ id, state }) {
  if (state === 'done') {
    told.get(id)?.close()
    told.delete(id)
  }
  if (state !== 'waiting' || told.has(id) || window?.isFocused()) return
  const note = new Notification({
    title: `A new version of ${named(id).name} is ready`,
    body: 'Close it and open it again when it suits you.',
    icon: join(INSTALLED, named(id).name, 'icon.ico'),
    silent: true,
  })
  told.set(id, note)
  note.on('click', () => open('apps'))
  note.show()
}

if (process.argv.includes('--shortcuts')) {
  void app.whenReady().then(() => {
    addShortcuts()
    app.exit(process.exitCode)
  })
} else if (app.requestSingleInstanceLock() && !process.argv.includes('--quit')) {
  const updates = new Updates((news) => {
    window?.webContents.send('news', news)
    notify(news)
  })
  app.on('second-instance', (_, argv) => {
    if (argv.includes('--quit')) app.quit()
    else if (!argv.includes('--background')) open()
  })
  app.on('window-all-closed', () => background || app.quit())
  app.on('will-quit', () => {
    updates.stop()
    void asking?.then((a) => a.stopAll()).catch(() => {})
  })

  ipcMain.handle('apps', () => ({
    background,
    apps: installed().map(({ id, name, about }) => ({
      id,
      name,
      about,
      news: updates.news.get(id),
      icon: nativeImage
        .createFromPath(join(INSTALLED, name, 'icon.ico'))
        .resize({ width: 80, height: 80, quality: 'best' })
        .toDataURL(),
    })),
  }))
  ipcMain.handle('update', () => updates.check())
  ipcMain.handle('open', (_, id) => named(id) && shell.openPath(programOf(named(id).name)))
  ipcMain.handle(
    'details',
    (_, id) => named(id) && shell.openPath(join(INSTALLED, '.logs', `${id}.log`)),
  )

  ipcMain.handle('ask', async (_, what, given) => {
    try {
      if (!ASKS.has(what)) throw new Error('That can’t be asked.')
      const chat = await (asking ??= startAsking())
      if (what === 'follow') return { value: follow(await chat.follow(given)) }
      if (what === 'openWeb') {
        const url = await chat.address(given)
        if (url) await shell.openExternal(url)
        return {}
      }
      return { value: await chat[what](given) }
    } catch (e) {
      return { problem: e.message }
    }
  })

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    nativeTheme.on('updated', () => window?.setTitleBarOverlay(buttons()))
    if (!background) return open()
    updates.watch()
    const closed = new Background(APPS, systemFolders())
    closed.watch()
    app.on('will-quit', () => closed.stop())
  })
} else app.quit()

/** What the page can have done by ask.ts. */
const ASKS = new Set(
  'settings use letIn find addModel removeModel forgetKey earlier open remove stop say follow openWeb'.split(
    ' ',
  ),
)
let asking
/** Only once it's wanted, so that whatever may be wrong with it, the updates go on. */
async function startAsking() {
  const { Asking } = await import('../ask.ts')
  return new Asking({
    folder: process.env.NORN_RECORDS ?? join(app.getPath('documents'), 'Norns'),
    own: app.getPath('userData'),
    folders: systemFolders(),
    cipher: safeStorage,
    remove: (path) => shell.trashItem(path),
    tell: (said) => window?.webContents.send('said', said),
  })
}

const systemFolders = () => ({
  appData: app.getPath('appData'),
  documents: app.getPath('documents'),
  music: app.getPath('music'),
})

/** Opens an app on what a link leads to, or shows that in it if it's open already. */
function follow(to) {
  const program = to && programOf(to.app.name)
  if (!program || !existsSync(program)) throw new Error('That isn’t there any more.')
  spawn(program, [`--show=${to.show}`], {
    cwd: join(INSTALLED, to.app.name),
    detached: true,
    stdio: 'ignore',
  })
    .on('error', (e) => console.error(e))
    .unref()
}

const colours = () =>
  nativeTheme.shouldUseDarkColors
    ? { page: '#1b1c20', symbols: '#e6e2da' }
    : { page: '#faf7f0', symbols: '#26241f' }
/** The system's buttons, in the page's own bar. */
const buttons = () => ({ color: '#00000000', symbolColor: colours().symbols, height: 43 })

function open(view) {
  if (window) {
    if (window.isMinimized()) window.restore()
    if (view) window.webContents.send('show', view)
    return window.focus()
  }
  window = new BrowserWindow({
    width: 760,
    height: 780,
    minWidth: 420,
    minHeight: 420,
    title: UPDATER,
    backgroundColor: colours().page,
    show: false,
    // No title bar: the page's own bar moves the window.
    titleBarStyle: 'hidden',
    titleBarOverlay: buttons(),
    webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true },
  })
  window.on('closed', () => (window = undefined))
  window.once('ready-to-show', () => window?.show())
  // It only ever shows its own page.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  void window.loadFile(join(import.meta.dirname, 'index.html'), { hash: view ?? 'ask' })
}

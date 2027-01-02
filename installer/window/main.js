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
  shell,
} from 'electron'
import { APPS, INSTALLED, UPDATER } from '../apps.ts'
import { Background } from '../background.ts'
import { Updates } from './updates.js'

/**
 * Updates the Norn apps. With --background, as it's begun when you sign in, it has no window until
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
  const updater = { name: UPDATER, about: 'Builds and puts in the newest versions' }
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
  note.on('click', open)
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
  app.on('will-quit', () => updates.stop())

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

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    if (!background) return open()
    updates.watch()
    const closed = new Background(APPS, {
      appData: app.getPath('appData'),
      documents: app.getPath('documents'),
      music: app.getPath('music'),
    })
    closed.watch()
    app.on('will-quit', () => closed.stop())
  })
} else app.quit()

function open() {
  if (window) {
    if (window.isMinimized()) window.restore()
    return window.focus()
  }
  window = new BrowserWindow({
    width: 560,
    height: 520,
    useContentSize: true,
    title: UPDATER,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1b1c20' : '#faf7f0',
    show: false,
    webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true },
  })
  window.on('closed', () => (window = undefined))
  window.once('ready-to-show', () => window?.show())
  void window.loadFile(join(import.meta.dirname, 'index.html'))
}

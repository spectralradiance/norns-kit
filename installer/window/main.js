import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app, BrowserWindow, ipcMain, Menu, nativeImage, nativeTheme, shell } from 'electron'
import { APPS, INSTALLED, UPDATER } from '../apps.ts'

/**
 * The window that updates the Norn apps. It runs installer/cli.ts with Node, and shows what that
 * says. With --shortcuts it only puts what's installed in the Start menu.
 *
 * Electron is ready only once this file has run to its end, so nothing here waits for it on the way.
 */
app.setName(UPDATER)
app.setPath('userData', join(INSTALLED, '.window'))

const programOf = (name) => join(INSTALLED, name, `${name}.exe`)
const installed = () => APPS.filter((a) => existsSync(programOf(a.name)))

function addShortcuts() {
  const menu =
    process.env.NORN_SHORTCUTS ??
    join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')
  const all = [...installed(), { name: UPDATER, about: 'Builds and puts in the newest versions' }]
  for (const { name, about, namedByPath } of all) {
    const target = programOf(name)
    if (!existsSync(target)) continue
    const made = shell.writeShortcutLink(join(menu, `${name}.lnk`), {
      target,
      cwd: join(INSTALLED, name),
      description: about,
      ...(namedByPath && { appUserModelId: target }),
    })
    console.log(`${made ? 'Added' : 'Could not add'} ${name}`)
    if (!made) process.exitCode = 1
  }
}

let window
let child

/** Resolves to what went wrong, if it was something other than an app's own trouble. */
function update() {
  return new Promise((done) => {
    child = spawn('node', [join(import.meta.dirname, '..', 'cli.ts')], { windowsHide: true })
    let trouble = ''
    let said = false
    createInterface({ input: child.stdout }).on('line', (line) => {
      try {
        window?.webContents.send('news', JSON.parse(line))
        said = true
      } catch {
        console.log(line)
      }
    })
    child.stderr.on('data', (text) => (trouble += text))
    child.on('error', (e) =>
      done(e.code === 'ENOENT' ? 'Node.js is needed to update, and isn’t installed.' : e.message),
    )
    child.on('close', (code) => {
      child = undefined
      done(code !== 0 && !said ? `The update couldn’t start. ${trouble.slice(0, 400)}` : null)
    })
  })
}

if (process.argv.includes('--shortcuts')) {
  void app.whenReady().then(() => {
    addShortcuts()
    app.exit(process.exitCode)
  })
} else if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  // What was being built is left, and begun again next time.
  app.on(
    'will-quit',
    () =>
      child?.pid &&
      spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }),
  )

  ipcMain.handle('apps', () =>
    installed().map(({ id, name, about }) => ({
      id,
      name,
      about,
      icon: nativeImage
        .createFromPath(join(INSTALLED, name, 'icon.ico'))
        .resize({ width: 80, height: 80, quality: 'best' })
        .toDataURL(),
    })),
  )
  ipcMain.handle('update', () => (child ? null : update()))
  const named = (id) => APPS.find((a) => a.id === id)
  ipcMain.handle('open', (_, id) => named(id) && shell.openPath(programOf(named(id).name)))
  ipcMain.handle(
    'details',
    (_, id) => named(id) && shell.openPath(join(INSTALLED, '.logs', `${id}.log`)),
  )

  void app.whenReady().then(open)
} else app.quit()

function open() {
  Menu.setApplicationMenu(null)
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

import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, protocol, shell } from 'electron'
import { join } from 'path'
import { createReadStream, existsSync, statSync } from 'fs'
import { Readable } from 'stream'
import type { ConvertRequest, DownloadRequest, Settings, SplitRequest } from '@shared/types'
import { categoryOf, extOf } from '@shared/formats'
import { resolveTheme } from '@shared/themes'
import { engineStatus, installYtdlp } from './binaries'
import { startConvert, targetsFor } from './convert'
import { getInfo, retryDownload, startDownload } from './downloader'
import { accountsState, clearImported, importCookies, signIn, signOut } from './accounts'
import { addJob, cancelAll, cancelJob, clearFinished, listJobs, loadHistory, removeJob, stopJob } from './jobs'
import { probe, splitMedia } from './media'
import { getSettings, setSettings } from './settings'

protocol.registerSchemesAsPrivileged([
  { scheme: 'omnimedia', privileges: { stream: true, supportFetchAPI: true, bypassCSP: false, standard: true, secure: true } }
])

const MIME: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', ogv: 'video/ogg',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg'
}

/** Serve local media to the preview player, with HTTP range support so seeking works. */
function registerMediaProtocol(): void {
  protocol.handle('omnimedia', (request) => {
    const file = decodeURIComponent(new URL(request.url).pathname.slice(1))
    const cat = categoryOf(file)
    if ((cat !== 'video' && cat !== 'audio') || !existsSync(file)) return new Response('Not found', { status: 404 })
    const size = statSync(file).size
    const type = MIME[extOf(file)] ?? 'application/octet-stream'
    const m = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') ?? '')
    if (!m) {
      return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
        headers: { 'content-type': type, 'content-length': String(size), 'accept-ranges': 'bytes' }
      })
    }
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
    return new Response(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
      status: 206,
      headers: {
        'content-type': type,
        'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${size}`,
        'accept-ranges': 'bytes'
      }
    })
  })
}

let win: BrowserWindow | null = null

function createWindow(): void {
  win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 940,
    minHeight: 620,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: `rgb(${resolveTheme(getSettings().theme, nativeTheme.shouldUseDarkColors).colors.bg.replace(/ /g, ',')})`,
    title: 'OmniFetch',
    icon: join(__dirname, '../../build/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  win.once('ready-to-show', () => win?.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

function registerIpc(): void {
  const h = ipcMain.handle.bind(ipcMain)
  h('settings:get', () => getSettings())
  h('settings:set', (_e, patch: Partial<Settings>) => {
    const s = setSettings(patch)
    nativeTheme.themeSource = nativeSource(s.theme)
    return s
  })
  h('dialog:files', async (_e, opts?: { multiple?: boolean; media?: boolean }) => {
    const r = await dialog.showOpenDialog(win!, {
      properties: opts?.multiple === false ? ['openFile'] : ['openFile', 'multiSelections'],
      filters: opts?.media
        ? [
            { name: 'Video & audio', extensions: ['mp4', 'mkv', 'webm', 'mov', 'avi', 'flv', 'wmv', 'mpg', 'mpeg', 'm4v', '3gp', 'ts', 'ogv', 'mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus', 'wma', 'aiff', 'ac3', 'mka'] },
            { name: 'All files', extensions: ['*'] }
          ]
        : undefined
    })
    return r.canceled ? [] : r.filePaths
  })
  h('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  })
  ipcMain.on('shell:open', (_e, p: string) => void shell.openPath(p))
  ipcMain.on('shell:reveal', (_e, p: string) => (existsSync(p) ? shell.showItemInFolder(p) : void shell.openPath(join(p, '..'))))
  ipcMain.on('shell:external', (_e, url: string) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
  })
  ipcMain.on('app:version', (e) => (e.returnValue = app.getVersion()))
  h('clipboard:read', () => clipboard.readText())

  h('engine:status', () => engineStatus())
  h('engine:installYtdlp', async () => {
    await installYtdlp()
    return engineStatus()
  })

  h('dl:info', (_e, url: string) => getInfo(url))
  h('dl:start', (_e, req: DownloadRequest) => startDownload(req))
  h('media:probe', (_e, p: string) => probe(p))
  h('media:split', (_e, req: SplitRequest) =>
    addJob({ kind: 'split', title: req.input.split(/[\\/]/).pop() ?? 'Media', subtitle: splitLabel(req) }, (ctx) => splitMedia(req, ctx))
  )
  h('convert:targets', (_e, paths: string[]) => paths.map(targetsFor))
  h('convert:start', (_e, req: ConvertRequest) => startConvert(req))

  h('jobs:list', () => listJobs())
  ipcMain.on('jobs:cancel', (_e, id: string) => cancelJob(id))
  ipcMain.on('jobs:remove', (_e, id: string) => removeJob(id))
  ipcMain.on('jobs:clear', () => clearFinished())
  ipcMain.on('jobs:stop', (_e, id: string) => stopJob(id))
  h('accounts:list', () => accountsState())
  h('accounts:signIn', (_e, id: string) => signIn(id, win))
  h('accounts:signOut', (_e, id: string) => signOut(id))
  h('accounts:import', (_e, text: string) => importCookies(text))
  h('accounts:clearImported', () => clearImported())
  ipcMain.on('jobs:retry', (_e, id: string) => {
    if (retryDownload(id)) removeJob(id)
  })
}

/** Window chrome (title bar, menus) follows whether the chosen theme is dark. */
function nativeSource(theme: string): 'system' | 'dark' | 'light' {
  if (theme === 'system') return 'system'
  return resolveTheme(theme, true).dark ? 'dark' : 'light'
}

function splitLabel(req: SplitRequest): string {
  const how = req.precise ? 'precise' : 'fast'
  if (req.mode === 'parts') return `Split into ${req.parts} parts · ${how}`
  if (req.mode === 'duration') return `Split every ${req.every}s · ${how}`
  if (req.mode === 'chapters') return `Split by chapters · ${how}`
  const n = req.segments?.length ?? 0
  return `${n > 1 ? `${n} segments${req.join ? ' joined' : ''}` : 'Trim'} · ${how}`
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
  app.whenReady().then(() => {
    nativeTheme.themeSource = nativeSource(getSettings().theme)
    loadHistory()
    registerMediaProtocol()
    registerIpc()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
  app.on('window-all-closed', () => {
    cancelAll()
    if (process.platform !== 'darwin') app.quit()
  })
  app.on('before-quit', () => cancelAll())
}

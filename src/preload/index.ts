import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api, Job } from '@shared/types'

const inv = ipcRenderer.invoke.bind(ipcRenderer)

const api: Api = {
  settings: { get: () => inv('settings:get'), set: (p) => inv('settings:set', p) },
  dialog: { pickFiles: (o) => inv('dialog:files', o), pickFolder: () => inv('dialog:folder') },
  shell: {
    open: (p) => ipcRenderer.send('shell:open', p),
    reveal: (p) => ipcRenderer.send('shell:reveal', p),
    external: (u) => ipcRenderer.send('shell:external', u)
  },
  engine: { status: () => inv('engine:status'), installYtdlp: () => inv('engine:installYtdlp') },
  dl: { info: (u) => inv('dl:info', u), start: (r) => inv('dl:start', r) },
  media: { probe: (p) => inv('media:probe', p), split: (r) => inv('media:split', r) },
  convert: { targets: (p) => inv('convert:targets', p), start: (r) => inv('convert:start', r) },
  jobs: {
    list: () => inv('jobs:list'),
    cancel: (id) => ipcRenderer.send('jobs:cancel', id),
    remove: (id) => ipcRenderer.send('jobs:remove', id),
    clearFinished: () => ipcRenderer.send('jobs:clear'),
    retry: (id) => ipcRenderer.send('jobs:retry', id),
    stop: (id) => ipcRenderer.send('jobs:stop', id),
    onUpdate: (cb) => {
      const fn = (_e: unknown, jobs: Job[]) => cb(jobs)
      ipcRenderer.on('jobs:update', fn)
      return () => ipcRenderer.removeListener('jobs:update', fn)
    }
  },
  accounts: {
    list: () => inv('accounts:list'),
    signIn: (id) => inv('accounts:signIn', id),
    signOut: (id) => inv('accounts:signOut', id),
    importCookies: (text) => inv('accounts:import', text),
    clearImported: () => inv('accounts:clearImported')
  },
  util: {
    pathForFile: (f) => webUtils.getPathForFile(f),
    clipboard: () => inv('clipboard:read'),
    mediaUrl: (p) => 'omnimedia://local/' + encodeURIComponent(p),
    platform: process.platform,
    version: ipcRenderer.sendSync('app:version')
  }
}

contextBridge.exposeInMainWorld('api', api)

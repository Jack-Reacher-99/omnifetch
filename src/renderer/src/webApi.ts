// The browser implementation of window.api: the server downloads, the browser saves.
import type { AccountsState, Api, DownloadRequest, Job, Settings } from '@shared/types'
import { DEFAULT_OPTIONS } from '@shared/ytdlp'
import { SITES } from '@shared/accounts'

const APPS_ONLY = 'This works in the OmniFetch apps for Windows, Mac, Linux and Android.'

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin'
  })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${r.status})`)
  return data as T
}

const store = {
  get<T>(key: string, fallback: T): T {
    try {
      const v = localStorage.getItem(key)
      return v ? (JSON.parse(v) as T) : fallback
    } catch {
      return fallback
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      /* private mode */
    }
  }
}

/** Ask the browser to save a finished file (to its Downloads folder). */
function save(url: string, name?: string) {
  const a = document.createElement('a')
  a.href = `${url}?dl=1`
  if (name) a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export function createWebApi(): Api {
  const saved = store.get<Partial<Settings>>('settings', {})
  let settings: Settings = {
    outputDir: 'Your browser’s Downloads folder',
    theme: 'graphite',
    reduceMotion: false,
    openActivity: false,
    concurrency: 3,
    filenameTemplate: '',
    rateLimit: '',
    proxy: '',
    cookiesFromBrowser: '',
    cookiesFile: '',
    fragments: 4,
    retries: 10,
    forceIpv4: false,
    restrictFilenames: false,
    skipDownloaded: false,
    extraArgs: '',
    autoUpdateEngine: false,
    engineUpdatedAt: 0,
    notify: false,
    clipboardWatch: false,
    allowAdult: false,
    customSites: [],
    autoSave: true,
    libreOfficePath: '',
    ...saved,
    downloadOptions: { ...DEFAULT_OPTIONS, ...saved.downloadOptions }
  }

  let jobs: Job[] = []
  const listeners = new Set<(jobs: Job[]) => void>()
  // Save files as soon as their downloads finish, once each.
  const savedJobs = new Set<string>(store.get<string[]>('saved', []))
  let first = true
  const events = new EventSource('/api/events')
  events.onmessage = (e) => {
    const next = JSON.parse(e.data) as Job[]
    for (const j of next) {
      if (j.status !== 'done' || savedJobs.has(j.id)) continue
      savedJobs.add(j.id)
      // Jobs that were already finished when the page opened are not saved again.
      if (!first && settings.autoSave) j.outputs.forEach((u, i) => save(u, j.outputNames?.[i]))
    }
    store.set('saved', [...savedJobs].slice(-300))
    first = false
    jobs = next
    listeners.forEach((cb) => cb(jobs))
  }

  const noAccounts = async (): Promise<AccountsState> => ({ sites: SITES.map((s) => ({ id: s.id, name: s.name, signedIn: false })), imported: false })
  const appsOnly = async (): Promise<never> => Promise.reject(new Error(APPS_ONLY))

  const api: Api = {
    settings: {
      get: async () => settings,
      set: async (patch) => {
        settings = { ...settings, ...patch }
        store.set('settings', settings)
        return settings
      }
    },
    dialog: { pickFiles: async () => [], pickFolder: async () => null },
    shell: {
      open: (url) => void window.open(url, '_blank', 'noopener'),
      reveal: (url) => {
        const j = jobs.find((x) => x.outputs.includes(url))
        save(url, j?.outputNames?.[j.outputs.indexOf(url)])
      },
      external: (url) => void window.open(url, '_blank', 'noopener')
    },
    engine: {
      status: async () => {
        try {
          return await call('GET', '/api/status')
        } catch {
          return { ytdlp: null, ffmpeg: null, ffprobe: false, libreoffice: null }
        }
      },
      installYtdlp: appsOnly
    },
    dl: {
      info: (url) => call('POST', '/api/info', { url }),
      start: async (req: DownloadRequest) => (await call<{ id: string }>('POST', '/api/jobs', req)).id
    },
    media: { probe: appsOnly, split: appsOnly },
    convert: { targets: async () => [], start: appsOnly },
    jobs: {
      list: async () => jobs,
      cancel: (id) => void call('POST', `/api/jobs/${id}/cancel`).catch(() => {}),
      stop: (id) => void call('POST', `/api/jobs/${id}/stop`).catch(() => {}),
      retry: (id) => void call('POST', `/api/jobs/${id}/retry`).catch(() => {}),
      remove: (id) => void call('DELETE', `/api/jobs/${id}`).catch(() => {}),
      clearFinished: () => void call('POST', '/api/jobs/clear').catch(() => {}),
      onUpdate: (cb) => {
        listeners.add(cb)
        return () => listeners.delete(cb)
      }
    },
    accounts: { list: noAccounts, signIn: appsOnly, signOut: noAccounts, importCookies: appsOnly, clearImported: noAccounts },
    util: {
      pathForFile: () => '',
      clipboard: async () => {
        try {
          return await navigator.clipboard.readText()
        } catch {
          return ''
        }
      },
      mediaUrl: (url) => url,
      platform: 'web',
      version: __APP_VERSION__
    }
  }
  return api
}

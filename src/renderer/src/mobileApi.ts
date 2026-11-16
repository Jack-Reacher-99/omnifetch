// The Android implementation of window.api. The desktop app gets the same interface
// from Electron's preload script; here it is backed by the native OmniFetch plugin.
import { Capacitor, registerPlugin, PluginListenerHandle } from '@capacitor/core'
import type { Api, DownloadRequest, EngineStatus, Job, Settings } from '@shared/types'
import { DEFAULT_OPTIONS, baseArgs, buildDownloadArgs, downloadLabel, infoArgs, lastError, parseInfo, parseLine } from '@shared/ytdlp'

interface Output { name: string; uri: string; mime: string }

interface Native {
  status(): Promise<{ version: string }>
  update(): Promise<{ version: string }>
  run(o: { args: string[] }): Promise<{ out: string }>
  download(o: { id: string; args: string[] }): Promise<{ outputs: Output[] }>
  cancel(o: { id: string }): Promise<void>
  open(o: { uri: string }): Promise<void>
  openDownloads(): Promise<void>
  clipboard(): Promise<{ text: string }>
  addListener(event: 'line', cb: (e: { id: string; line: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'sharedText', cb: (e: { text: string }) => void): Promise<PluginListenerHandle>
}

// Tests can supply a stand-in for the native side before the app starts.
const native = (window as unknown as { __omnifetchNative?: Native }).__omnifetchNative ?? registerPlugin<Native>('OmniFetch')
const SAVE_DIR = 'Downloads/OmniFetch'
const UNSUPPORTED = 'This feature is available in the desktop app'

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
      /* storage full or unavailable */
    }
  }
}

const defaults: Settings = {
  outputDir: SAVE_DIR,
  theme: 'graphite',
  reduceMotion: false,
  openActivity: false,
  concurrency: 2,
  filenameTemplate: '%(title).120B [%(id)s]',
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
  autoUpdateEngine: true,
  engineUpdatedAt: 0,
  notify: false,
  clipboardWatch: false,
  libreOfficePath: '',
  downloadOptions: DEFAULT_OPTIONS
}

export function createMobileApi(): Api {
  const saved = store.get<Partial<Settings>>('settings', {})
  let settings: Settings = { ...defaults, ...saved, downloadOptions: { ...DEFAULT_OPTIONS, ...saved.downloadOptions }, outputDir: SAVE_DIR }
  // Anything still marked active belongs to a previous run of the app and can no longer finish.
  const jobs: Job[] = store.get<Job[]>('jobs', []).map((j) =>
    j.status === 'running' || j.status === 'queued' ? { ...j, status: 'canceled' as const, retryable: false } : { ...j, retryable: false }
  )
  const pending = new Map<string, DownloadRequest>()
  const requests = new Map<string, DownloadRequest>()
  const listeners = new Set<(jobs: Job[]) => void>()
  let running = 0

  const emit = () => {
    const snapshot = jobs.map((j) => ({ ...j }))
    listeners.forEach((cb) => cb(snapshot))
  }
  const persist = () => store.set('jobs', jobs.filter((j) => j.status !== 'running' && j.status !== 'queued').slice(-200))
  const common = () => baseArgs(settings)

  void native.addListener('line', ({ id, line }) => {
    const job = jobs.find((j) => j.id === id)
    if (!job || job.status !== 'running') return
    const ev = parseLine(line)
    if (ev?.type === 'progress') {
      job.stage = 'Downloading'
      job.progress = ev.fraction >= 0 ? Math.round(ev.fraction * 1000) / 10 : -1
      job.speed = ev.speed
      job.eta = ev.eta
    } else if (ev?.type === 'processing') {
      job.stage = 'Processing'
      job.speed = job.eta = undefined
    } else return
    emit()
  })

  function pump() {
    while (running < settings.concurrency) {
      const job = jobs.find((j) => j.status === 'queued' && pending.has(j.id))
      if (!job) return
      void start(job, pending.get(job.id)!)
    }
  }

  async function start(job: Job, req: DownloadRequest) {
    running++
    pending.delete(job.id)
    job.status = 'running'
    job.progress = -1
    job.stage = 'Starting'
    emit()
    try {
      const { args } = buildDownloadArgs(req, settings, { common: common(), dir: '__DIR__', canConvert: false, archive: '__DATA__/downloaded.txt' })
      const { outputs } = await native.download({ id: job.id, args })
      job.outputs = outputs.map((o) => o.uri)
      job.outputNames = outputs.map((o) => o.name)
      job.status = 'done'
      job.progress = 100
    } catch (e) {
      const err = e as { code?: string; message?: string }
      if (err.code === 'CANCELED') job.status = 'canceled'
      else {
        job.status = 'error'
        job.error = lastError(String(err.message ?? e), 'Download failed')
      }
    } finally {
      running--
      job.finishedAt = Date.now()
      job.speed = job.eta = job.stage = undefined
      persist()
      emit()
      pump()
    }
  }

  const status = async (): Promise<EngineStatus> => {
    try {
      const { version } = await native.status()
      return { ytdlp: { path: 'bundled', version }, ffmpeg: 'bundled', ffprobe: true, libreoffice: null }
    } catch {
      return { ytdlp: null, ffmpeg: null, ffprobe: false, libreoffice: null }
    }
  }

  const api: Api = {
    settings: {
      get: async () => settings,
      set: async (patch) => {
        settings = { ...settings, ...patch, outputDir: SAVE_DIR }
        settings.fragments = Math.min(16, Math.max(1, Math.round(Number(settings.fragments) || 4)))
        settings.concurrency = Math.min(4, Math.max(1, Math.round(Number(settings.concurrency) || 2)))
        store.set('settings', settings)
        pump()
        return settings
      }
    },
    dialog: { pickFiles: async () => [], pickFolder: async () => null },
    shell: {
      open: (uri) => void native.open({ uri }).catch(() => {}),
      reveal: () => void native.openDownloads().catch(() => {}),
      external: (url) => void window.open(url, '_blank')
    },
    engine: {
      status,
      installYtdlp: async () => {
        await native.update()
        return status()
      }
    },
    dl: {
      info: async (url) => {
        try {
          const { out } = await native.run({ args: [...common(), ...infoArgs(url)] })
          return parseInfo(JSON.parse(out), url.trim())
        } catch (e) {
          throw new Error(lastError(String((e as Error).message ?? e), 'Could not read this link'))
        }
      },
      start: async (req) => {
        // Fails early with a clear message when the format is not available on Android.
        buildDownloadArgs(req, settings, { common: [], dir: '', canConvert: false })
        const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
        jobs.push({
          id,
          kind: 'download',
          title: req.title || req.url,
          subtitle: downloadLabel(req),
          thumbnail: req.thumbnail,
          status: 'queued',
          progress: 0,
          outputs: [],
          retryable: true,
          createdAt: Date.now()
        })
        pending.set(id, req)
        requests.set(id, req)
        emit()
        pump()
        return id
      }
    },
    media: {
      probe: async () => Promise.reject(new Error(UNSUPPORTED)),
      split: async () => Promise.reject(new Error(UNSUPPORTED))
    },
    convert: { targets: async () => [], start: async () => Promise.reject(new Error(UNSUPPORTED)) },
    jobs: {
      list: async () => jobs.map((j) => ({ ...j })),
      cancel: (id) => {
        const job = jobs.find((j) => j.id === id)
        if (!job) return
        if (job.status === 'queued') {
          pending.delete(id)
          job.status = 'canceled'
          job.finishedAt = Date.now()
          persist()
          emit()
        } else if (job.status === 'running') void native.cancel({ id })
      },
      remove: (id) => {
        const i = jobs.findIndex((j) => j.id === id && j.status !== 'running' && j.status !== 'queued')
        if (i < 0) return
        jobs.splice(i, 1)
        persist()
        emit()
      },
      clearFinished: () => {
        for (let i = jobs.length - 1; i >= 0; i--) if (jobs[i].status !== 'running' && jobs[i].status !== 'queued') jobs.splice(i, 1)
        persist()
        emit()
      },
      retry: (id) => {
        const req = requests.get(id)
        const i = jobs.findIndex((j) => j.id === id && (j.status === 'error' || j.status === 'canceled'))
        if (!req || i < 0) return
        requests.delete(id)
        jobs.splice(i, 1)
        void api.dl.start(req)
      },
      onUpdate: (cb) => {
        listeners.add(cb)
        return () => listeners.delete(cb)
      }
    },
    util: {
      pathForFile: () => '',
      clipboard: async () => (await native.clipboard()).text,
      // The WebView cannot read content:// links directly; Capacitor serves them over its local address.
      mediaUrl: (uri) => Capacitor.convertFileSrc(uri),
      platform: 'android',
      version: __APP_VERSION__
    }
  }
  return api
}

/** Calls `cb` with text another app shared to OmniFetch (for example a video link). */
export function onSharedText(cb: (text: string) => void): void {
  void native.addListener('sharedText', ({ text }) => cb(text))
}

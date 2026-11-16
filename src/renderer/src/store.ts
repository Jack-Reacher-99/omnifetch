import { create } from 'zustand'
import type { Api, EngineStatus, Job, Settings } from '@shared/types'
import { categoryOf } from '@shared/formats'
import { isUrl } from '@shared/ytdlp'
import { resolveTheme } from '@shared/themes'

declare global {
  interface Window {
    api: Api
  }
}

/** True inside the Android app, where only downloading is available. */
export const isMobile = () => window.api.util.platform === 'android'

export type Page = 'download' | 'split' | 'convert' | 'activity' | 'settings'

interface Toast {
  id: number
  kind: 'ok' | 'bad' | 'info'
  text: string
}

export interface Playing {
  title: string
  /** file path (desktop) or content link (Android) */
  path: string
  name: string
  audio: boolean
}

interface State {
  page: Page
  jobs: Job[]
  settings: Settings | null
  engine: EngineStatus | null
  toasts: Toast[]
  /** Text another app shared to OmniFetch (Android). */
  shared: string | null
  /** A link noticed on the clipboard that has not been offered yet. */
  clip: string | null
  playing: Playing | null
  go(page: Page): void
  init(): Promise<void>
  saveSettings(patch: Partial<Settings>): Promise<void>
  refreshEngine(): Promise<void>
  toast(text: string, kind?: Toast['kind']): void
  /** Play a finished job inside the app, or hand it to the system when it is not audio/video. */
  play(job: Job, index?: number): void
}

let toastId = 0
let lastClip = ''
const DAY = 86_400_000

export const useStore = create<State>((set, get) => ({
  page: 'download',
  jobs: [],
  settings: null,
  engine: null,
  toasts: [],
  shared: null,
  clip: null,
  playing: null,
  go: (page) => set({ page }),
  async init() {
    window.api.jobs.onUpdate((jobs) => {
      announce(get().jobs, jobs, get)
      set({ jobs })
    })
    const [settings, jobs] = await Promise.all([window.api.settings.get(), window.api.jobs.list()])
    set({ settings, jobs })
    applyTheme(settings.theme, settings.reduceMotion)
    await get().refreshEngine()
    void keepEngineFresh(get)
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      const s = get().settings
      if (s) applyTheme(s.theme, s.reduceMotion)
    })
    if (!isMobile()) {
      const check = () => void checkClipboard(get, set)
      window.addEventListener('focus', check)
      check()
    }
  },
  async saveSettings(patch) {
    const settings = await window.api.settings.set(patch)
    set({ settings })
    applyTheme(settings.theme, settings.reduceMotion)
  },
  async refreshEngine() {
    set({ engine: await window.api.engine.status() })
  },
  toast(text, kind = 'info') {
    const id = ++toastId
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'bad' ? 7000 : 3500)
  },
  play(job, index = 0) {
    const path = job.outputs[index]
    if (!path) return
    const name = job.outputNames?.[index] ?? path.split(/[\\/]/).pop() ?? job.title
    const cat = categoryOf(name)
    if (cat === 'video' || cat === 'audio') set({ playing: { title: job.title, path, name, audio: cat === 'audio' } })
    else window.api.shell.open(path)
  }
}))

type Get = () => State

/** Tell the user when something finishes while they are looking elsewhere. */
function announce(before: Job[], after: Job[], get: Get): void {
  const old = new Map(before.map((j) => [j.id, j.status]))
  for (const j of after) {
    const was = old.get(j.id)
    if (!was || was === j.status || (was !== 'running' && was !== 'queued')) continue
    if (j.status !== 'done' && j.status !== 'error') continue
    const ok = j.status === 'done'
    if (get().page !== 'activity') get().toast(ok ? `Finished: ${j.title}` : `Failed: ${j.title}`, ok ? 'ok' : 'bad')
    if (get().settings?.notify && !isMobile() && !document.hasFocus() && 'Notification' in window) {
      try {
        new Notification(ok ? 'Download finished' : 'Download failed', { body: j.title, silent: !ok })
      } catch {
        /* notifications unavailable */
      }
    }
  }
}

/** Sites change often, so the download engine is refreshed in the background every few days. */
async function keepEngineFresh(get: Get): Promise<void> {
  const s = get().settings
  if (!s?.autoUpdateEngine || !get().engine?.ytdlp || Date.now() - s.engineUpdatedAt < 3 * DAY) return
  if (get().jobs.some((j) => j.status === 'running')) return
  try {
    await window.api.engine.installYtdlp()
    await get().saveSettings({ engineUpdatedAt: Date.now() })
    await get().refreshEngine()
  } catch {
    /* offline or blocked: try again next launch */
  }
}

async function checkClipboard(get: Get, set: (p: Partial<State>) => void): Promise<void> {
  if (!get().settings?.clipboardWatch) return
  try {
    const text = (await window.api.util.clipboard()).trim()
    if (text && text !== lastClip && isUrl(text) && text.length < 2000) set({ clip: text })
    lastClip = text
  } catch {
    /* clipboard unavailable */
  }
}

export function applyTheme(choice: string, reduceMotion = false): void {
  const theme = resolveTheme(choice, matchMedia('(prefers-color-scheme: dark)').matches)
  const root = document.documentElement
  for (const [k, v] of Object.entries(theme.colors)) root.style.setProperty(`--${k}`, v)
  root.classList.toggle('dark', theme.dark)
  root.classList.toggle('calm', reduceMotion)
  root.dataset.theme = theme.id
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', `rgb(${theme.colors.bg.replace(/ /g, ',')})`)
}

/** Strip Electron's "Error invoking remote method ..." wrapper from IPC errors. */
export function errText(e: unknown): string {
  const m = String((e as Error)?.message ?? e)
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

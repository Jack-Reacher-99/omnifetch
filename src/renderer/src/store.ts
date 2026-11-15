import { create } from 'zustand'
import type { Api, EngineStatus, Job, Settings } from '@shared/types'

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

interface State {
  page: Page
  jobs: Job[]
  settings: Settings | null
  engine: EngineStatus | null
  toasts: Toast[]
  /** Text another app shared to OmniFetch (Android). */
  shared: string | null
  go(page: Page): void
  init(): Promise<void>
  saveSettings(patch: Partial<Settings>): Promise<void>
  refreshEngine(): Promise<void>
  toast(text: string, kind?: Toast['kind']): void
}

let toastId = 0

export const useStore = create<State>((set, get) => ({
  page: 'download',
  jobs: [],
  settings: null,
  engine: null,
  toasts: [],
  shared: null,
  go: (page) => set({ page }),
  async init() {
    window.api.jobs.onUpdate((jobs) => set({ jobs }))
    const [settings, jobs] = await Promise.all([window.api.settings.get(), window.api.jobs.list()])
    set({ settings, jobs })
    applyTheme(settings.theme)
    void get().refreshEngine()
  },
  async saveSettings(patch) {
    const settings = await window.api.settings.set(patch)
    set({ settings })
    applyTheme(settings.theme)
  },
  async refreshEngine() {
    set({ engine: await window.api.engine.status() })
  },
  toast(text, kind = 'info') {
    const id = ++toastId
    set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'bad' ? 7000 : 3500)
  }
}))

function applyTheme(theme: Settings['theme']): void {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
}

/** Strip Electron's "Error invoking remote method ..." wrapper from IPC errors. */
export function errText(e: unknown): string {
  const m = String((e as Error)?.message ?? e)
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

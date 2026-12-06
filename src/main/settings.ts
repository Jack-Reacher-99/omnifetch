import { app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import type { Settings } from '@shared/types'
import { DEFAULT_OPTIONS } from '@shared/ytdlp'

let cache: Settings | null = null
const file = () => join(app.getPath('userData'), 'settings.json')

function defaults(): Settings {
  return {
    outputDir: join(app.getPath('downloads'), 'OmniFetch'),
    theme: 'graphite',
    reduceMotion: false,
    openActivity: false,
    concurrency: 3,
    filenameTemplate: '%(title).150B [%(id)s]',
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
    allowAdult: false,
    customSites: [],
    autoSave: false,
    engineUpdatedAt: 0,
    notify: true,
    clipboardWatch: true,
    libreOfficePath: '',
    downloadOptions: DEFAULT_OPTIONS
  }
}

export function getSettings(): Settings {
  if (cache) return cache
  let saved: Partial<Settings> = {}
  try {
    saved = JSON.parse(readFileSync(file(), 'utf8'))
  } catch {
    /* first run */
  }
  cache = { ...defaults(), ...saved, downloadOptions: { ...DEFAULT_OPTIONS, ...saved.downloadOptions } }
  return cache
}

export function setSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch }
  next.fragments = Math.min(16, Math.max(1, Math.round(Number(next.fragments) || 4)))
  next.concurrency = Math.min(8, Math.max(1, Math.round(Number(next.concurrency) || 3)))
  cache = next
  writeFileSync(file(), JSON.stringify(next, null, 2))
  return next
}

/** Resolve (and create) the folder outputs go to. */
export function outputDir(override?: string): string {
  const dir = override || getSettings().outputDir
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

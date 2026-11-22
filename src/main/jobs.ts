import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import { randomUUID } from 'crypto'
import { readFileSync, writeFile } from 'fs'
import type { Job, JobKind } from '@shared/types'
import { CanceledError } from './exec'
import { getSettings } from './settings'

export interface JobContext {
  signal: AbortSignal
  /** Register what to do when the user asks to stop a live recording and keep it. */
  onStop(handler: () => void): void
  /** Whether the user asked to stop and keep. */
  stopping(): boolean
  update(patch: Partial<Pick<Job, 'progress' | 'stage' | 'speed' | 'eta' | 'title' | 'subtitle' | 'thumbnail'>>): void
}

type Runner = (ctx: JobContext) => Promise<string[]>

interface Entry {
  job: Job
  runner?: Runner
  abort: AbortController
  onStop?: () => void
}

const entries: Entry[] = []
let running = 0
let timer: NodeJS.Timeout | null = null
const historyFile = () => join(app.getPath('userData'), 'history.json')

export function loadHistory(): void {
  try {
    const saved: Job[] = JSON.parse(readFileSync(historyFile(), 'utf8'))
    // Requests are kept in memory only, so jobs from an earlier session cannot be retried.
    for (const job of saved) entries.push({ job: { ...job, retryable: false }, abort: new AbortController() })
  } catch {
    /* no history yet */
  }
}

function persist(): void {
  const finished = entries
    .map((e) => e.job)
    .filter((j) => j.status === 'done' || j.status === 'error' || j.status === 'canceled')
    .slice(-300)
  writeFile(historyFile(), JSON.stringify(finished), () => {})
}

export function listJobs(): Job[] {
  return entries.map((e) => e.job)
}

function broadcast(now = false): void {
  const send = () => {
    timer = null
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('jobs:update', listJobs())
  }
  if (now) {
    if (timer) clearTimeout(timer)
    send()
  } else if (!timer) timer = setTimeout(send, 150)
}

export function addJob(
  init: { kind: JobKind; title: string; subtitle?: string; thumbnail?: string; retryable?: boolean; url?: string; live?: boolean },
  runner: Runner
): string {
  const job: Job = {
    id: randomUUID(),
    status: 'queued',
    progress: 0,
    outputs: [],
    createdAt: Date.now(),
    ...init
  }
  entries.push({ job, runner, abort: new AbortController() })
  broadcast(true)
  pump()
  return job.id
}

function pump(): void {
  const limit = getSettings().concurrency
  while (running < limit) {
    const next = entries.find((e) => e.job.status === 'queued' && e.runner)
    if (!next) return
    start(next)
  }
}

function start(entry: Entry): void {
  const { job } = entry
  running++
  job.status = 'running'
  job.startedAt = Date.now()
  broadcast(true)
  const ctx: JobContext = {
    signal: entry.abort.signal,
    onStop(handler) {
      entry.onStop = handler
    },
    stopping: () => !!job.stopping,
    update(patch) {
      if (job.status !== 'running') return
      Object.assign(job, patch)
      broadcast()
    }
  }
  entry.runner!(ctx)
    .then((outputs) => {
      job.outputs = outputs
      job.status = 'done'
      job.progress = 100
    })
    .catch((err) => {
      if (err instanceof CanceledError || entry.abort.signal.aborted) job.status = 'canceled'
      else {
        job.status = 'error'
        job.error = String(err?.message ?? err).slice(0, 600)
      }
    })
    .finally(() => {
      running--
      job.finishedAt = Date.now()
      job.speed = job.eta = job.stage = undefined
      job.stopping = undefined
      entry.runner = undefined
      entry.onStop = undefined
      persist()
      broadcast(true)
      pump()
    })
}

export function cancelJob(id: string): void {
  const e = entries.find((x) => x.job.id === id)
  if (!e) return
  if (e.job.status === 'queued') {
    e.job.status = 'canceled'
    e.job.finishedAt = Date.now()
    e.runner = undefined
    persist()
    broadcast(true)
  } else if (e.job.status === 'running') e.abort.abort()
}

/** Stop a live recording early and keep what was recorded. */
export function stopJob(id: string): void {
  const e = entries.find((x) => x.job.id === id)
  if (!e || e.job.status !== 'running' || !e.onStop || e.job.stopping) return
  e.job.stopping = true
  e.job.stage = 'Stopping and saving'
  broadcast(true)
  e.onStop()
}

export function removeJob(id: string): void {
  const i = entries.findIndex((x) => x.job.id === id)
  if (i < 0) return
  const s = entries[i].job.status
  if (s === 'running' || s === 'queued') return
  entries.splice(i, 1)
  persist()
  broadcast(true)
}

export function clearFinished(): void {
  for (let i = entries.length - 1; i >= 0; i--) {
    const s = entries[i].job.status
    if (s !== 'running' && s !== 'queued') entries.splice(i, 1)
  }
  persist()
  broadcast(true)
}

export function cancelAll(): void {
  for (const e of entries) if (e.job.status === 'running') e.abort.abort()
}

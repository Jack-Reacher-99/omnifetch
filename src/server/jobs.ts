// The web service's download queue: each visitor sees only their own jobs,
// files are kept for a limited time, and every job has size and time limits.
import { randomUUID } from 'node:crypto'
import type { ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { DownloadRequest, Job, Settings } from '@shared/types'
import { fmtBytes } from '@shared/formats'
import { baseArgs, buildDownloadArgs, downloadLabel, lastError, parseLine } from '@shared/ytdlp'
import { CanceledError, interrupt, run } from '../main/exec'
import { HttpError, publicError } from './guard'

export interface ServerConfig {
  dataDir: string
  ytdlp: string
  ffmpegDir?: string
  cookiesFile?: string
  proxy: string
  forceIpv4: boolean
  concurrency: number
  perVisitor: number
  maxFileSize: string
  liveMinutes: number
  jobMinutes: number
  keepMinutes: number
}

interface Entry {
  job: Job
  client: string
  req: DownloadRequest
  dir: string
  files: { path: string; name: string }[]
  abort: AbortController
  child?: ChildProcess
}

/** Server-side yt-dlp settings. Visitors cannot change these. */
const settingsFor = (c: ServerConfig) => ({
  filenameTemplate: '%(title).120B [%(id)s]',
  rateLimit: '',
  proxy: c.proxy,
  fragments: 4,
  retries: 10,
  forceIpv4: c.forceIpv4,
  restrictFilenames: false,
  skipDownloaded: false,
  extraArgs: ''
}) satisfies Partial<Settings>

export class JobQueue {
  private entries: Entry[] = []
  private running = 0
  private listeners = new Set<(client: string) => void>()

  constructor(private c: ServerConfig) {
    const root = join(c.dataDir, 'jobs')
    rmSync(root, { recursive: true, force: true })
    mkdirSync(root, { recursive: true })
    setInterval(() => this.sweep(), 60_000).unref()
  }

  /** Options every yt-dlp call on this server shares. */
  common(): string[] {
    const a = baseArgs(settingsFor(this.c))
    if (this.c.ffmpegDir) a.push('--ffmpeg-location', this.c.ffmpegDir)
    if (this.c.cookiesFile && existsSync(this.c.cookiesFile)) a.push('--cookies', this.c.cookiesFile)
    a.push('--js-runtimes', `node:${process.execPath}`, '--no-cache-dir')
    return a
  }

  onChange(fn: (client: string) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private changed(client: string) {
    for (const fn of this.listeners) fn(client)
  }

  list(client: string): Job[] {
    return this.entries.filter((e) => e.client === client).map((e) => e.job)
  }

  private find(client: string, id: string): Entry {
    const e = this.entries.find((x) => x.client === client && x.job.id === id)
    if (!e) throw new HttpError(404, 'Not found')
    return e
  }

  add(client: string, req: DownloadRequest): string {
    const active = this.entries.filter((e) => e.client === client && (e.job.status === 'queued' || e.job.status === 'running')).length
    if (active >= this.c.perVisitor) throw new HttpError(429, `You already have ${active} downloads waiting. Let some finish first.`)
    const live = req.live === 'live' || req.live === 'upcoming'
    const id = randomUUID()
    const job: Job = {
      id,
      kind: 'download',
      title: req.title || req.url,
      subtitle: (live ? 'Live · ' : '') + downloadLabel(req),
      thumbnail: req.thumbnail,
      status: 'queued',
      progress: 0,
      outputs: [],
      retryable: true,
      url: req.url,
      live,
      createdAt: Date.now()
    }
    this.entries.push({ job, client, req, dir: join(this.c.dataDir, 'jobs', id), files: [], abort: new AbortController() })
    this.changed(client)
    this.pump()
    return id
  }

  private pump() {
    while (this.running < this.c.concurrency) {
      const next = this.entries.find((e) => e.job.status === 'queued')
      if (!next) return
      void this.start(next)
    }
  }

  private update(e: Entry, patch: Partial<Job>) {
    if (e.job.status !== 'running') return
    Object.assign(e.job, patch)
    this.changed(e.client)
  }

  private async start(e: Entry) {
    this.running++
    const { job } = e
    job.status = 'running'
    job.startedAt = Date.now()
    job.progress = -1
    job.stage = job.live ? 'Connecting to the stream' : 'Starting'
    this.changed(e.client)
    mkdirSync(join(e.dir, 'tmp'), { recursive: true })
    // Every job has a time limit; live recordings are stopped and saved at theirs.
    const limit = setTimeout(
      () => (job.live ? this.stop(e.client, job.id) : e.abort.abort()),
      (job.live ? this.c.liveMinutes : this.c.jobMinutes) * 60_000
    )
    let meter: NodeJS.Timeout | null = null
    try {
      const { args } = buildDownloadArgs(e.req, settingsFor(this.c), {
        common: [...this.common(), '-P', `temp:${join(e.dir, 'tmp')}`, '--max-filesize', this.c.maxFileSize],
        dir: e.dir,
        canConvert: false
      })
      const paths: string[] = []
      if (job.live) {
        meter = setInterval(() => {
          const size = dirSize(e.dir)
          if (size > 0 && !job.stopping) this.update(e, { stage: `Recording · ${fmtBytes(size)}` })
        }, 2000)
      }
      const r = await run(this.c.ytdlp, args, {
        signal: e.abort.signal,
        onSpawn: (c) => (e.child = c),
        onLine: (line) => {
          const ev = parseLine(line)
          if (ev?.type === 'file') paths.push(ev.path)
          if (job.stopping) return
          if (ev?.type === 'progress' && !job.live) {
            if (ev.fraction < 0) this.update(e, { stage: `Downloading · ${fmtBytes(ev.bytes)}`, progress: -1, speed: ev.speed })
            else this.update(e, { stage: 'Downloading', progress: Math.round(ev.fraction * 1000) / 10, speed: ev.speed, eta: ev.eta })
          } else if (ev?.type === 'wait') this.update(e, { stage: ev.text })
          else if (ev?.type === 'processing') this.update(e, { stage: 'Processing', speed: undefined, eta: undefined })
          else if (/File is larger than max-filesize/i.test(line)) this.update(e, { stage: 'Too large' })
        }
      })
      let files = paths.filter((p) => p.startsWith(e.dir) && existsSync(p))
      if (!files.length && job.stopping) files = await this.salvage(e)
      if (!files.length) {
        if (job.stage === 'Too large') throw new Error(`This file is larger than the ${this.c.maxFileSize}B limit of the web version. Use the OmniFetch app for big downloads.`)
        throw new Error(r.code !== 0 ? publicError(lastError(r.stderr, 'Download failed'), this.c.dataDir) : 'Nothing was downloaded from this link')
      }
      e.files = files.map((p) => ({ path: p, name: basename(p) }))
      job.outputs = e.files.map((_, n) => `/api/files/${job.id}/${n}`)
      job.outputNames = e.files.map((f) => f.name)
      job.status = 'done'
      job.progress = 100
    } catch (err) {
      if (err instanceof CanceledError || e.abort.signal.aborted) job.status = 'canceled'
      else {
        job.status = 'error'
        job.error = String((err as Error)?.message ?? err).slice(0, 600)
      }
    } finally {
      clearTimeout(limit)
      if (meter) clearInterval(meter)
      rmSync(join(e.dir, 'tmp'), { recursive: true, force: true })
      if (job.status !== 'done') rmSync(e.dir, { recursive: true, force: true })
      this.running--
      job.finishedAt = Date.now()
      job.speed = job.eta = job.stage = undefined
      job.stopping = undefined
      e.child = undefined
      this.changed(e.client)
      this.pump()
    }
  }

  /** A recording that was cut off: keep the largest partial file, as MPEG-TS when that is what it holds. */
  private async salvage(e: Entry): Promise<string[]> {
    const parts = listFiles(e.dir).filter((f) => !/\.ytdl$|\.part-Frag\d+/i.test(f) && statSync(f).size > 4096)
    const best = parts.sort((a, b) => statSync(b).size - statSync(a).size)[0]
    if (!best) return []
    const head = readFileSync(best).subarray(0, 189)
    const ts = head[0] === 0x47 && head[188] === 0x47
    const out = join(e.dir, `${basename(best).replace(/\.part$/, '').replace(/\.[^.]+$/, '')}${ts ? '.ts' : '.mp4'}`)
    const ffmpeg = this.c.ffmpegDir ? join(this.c.ffmpegDir, 'ffmpeg') : 'ffmpeg'
    const mp4 = out.replace(/\.ts$/, '.mp4')
    try {
      const r = await run(ffmpeg, ['-y', '-v', 'error', '-fflags', '+genpts+discardcorrupt', '-i', best, '-c', 'copy', '-movflags', '+faststart', mp4])
      if (r.code === 0 && existsSync(mp4) && statSync(mp4).size > 0) return [mp4]
    } catch {
      /* no ffmpeg: keep the raw file */
    }
    return [best]
  }

  cancel(client: string, id: string) {
    const e = this.find(client, id)
    if (e.job.status === 'queued') {
      e.job.status = 'canceled'
      e.job.finishedAt = Date.now()
      this.changed(client)
    } else if (e.job.status === 'running') e.abort.abort()
  }

  stop(client: string, id: string) {
    const e = this.find(client, id)
    if (e.job.status !== 'running' || !e.job.live || e.job.stopping || !e.child) return
    e.job.stopping = true
    e.job.stage = 'Stopping and saving'
    this.changed(client)
    interrupt(e.child)
  }

  retry(client: string, id: string): string {
    const e = this.find(client, id)
    if (e.job.status !== 'error' && e.job.status !== 'canceled') throw new HttpError(409, 'Only failed or canceled downloads can be retried')
    this.remove(client, id)
    return this.add(client, e.req)
  }

  remove(client: string, id: string) {
    const e = this.find(client, id)
    if (e.job.status === 'running' || e.job.status === 'queued') return
    rmSync(e.dir, { recursive: true, force: true })
    this.entries = this.entries.filter((x) => x !== e)
    this.changed(client)
  }

  clearFinished(client: string) {
    for (const e of this.entries.filter((x) => x.client === client && x.job.status !== 'running' && x.job.status !== 'queued')) this.remove(client, e.job.id)
  }

  file(client: string, id: string, n: number): { path: string; name: string } {
    const e = this.find(client, id)
    const f = e.files[n]
    if (e.job.status !== 'done' || !f || !existsSync(f.path)) throw new HttpError(404, 'This file is no longer available')
    return f
  }

  /** Finished downloads are deleted after a while to keep the server's disk free. */
  private sweep() {
    const cutoff = Date.now() - this.c.keepMinutes * 60_000
    for (const e of [...this.entries]) {
      if (e.job.finishedAt && e.job.finishedAt < cutoff) {
        rmSync(e.dir, { recursive: true, force: true })
        this.entries = this.entries.filter((x) => x !== e)
        this.changed(e.client)
      }
    }
  }

  stats() {
    return { running: this.running, queued: this.entries.filter((e) => e.job.status === 'queued').length }
  }
}

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? listFiles(p) : [p]
  })
}

function dirSize(dir: string): number {
  try {
    return listFiles(dir).reduce((n, f) => n + statSync(f).size, 0)
  } catch {
    return 0
  }
}

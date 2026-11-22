import { app } from 'electron'
import type { ChildProcess } from 'child_process'
import { dirname, join } from 'path'
import { mkdirSync, mkdtempSync, readdirSync, rmdirSync, rmSync, statSync } from 'fs'
import type { DownloadRequest, MediaInfo } from '@shared/types'
import { extOf, fmtBytes } from '@shared/formats'
import { assertUrl, baseArgs, buildDownloadArgs, downloadLabel, infoArgs, parseInfo, parseLine } from '@shared/ytdlp'
import { ffmpegPath, requireYtdlp } from './binaries'
import { interrupt, lastError, run } from './exec'
import { addJob, JobContext } from './jobs'
import { baseOf, convertMedia, ffmpeg, probe, remuxOrConvert, uniquePath } from './media'
import { getSettings, outputDir } from './settings'
import { cookieFile } from './accounts'

/**
 * Run `fn` with the options every yt-dlp call shares: network settings, where
 * ffmpeg lives, and the user's sign-ins as a temporary cookies file.
 */
async function withEngine<T>(fn: (common: string[]) => Promise<T>): Promise<T> {
  const s = getSettings()
  const a = baseArgs(s)
  const ff = ffmpegPath()
  if (ff) a.push('--ffmpeg-location', dirname(ff))
  const cookies = await cookieFile()
  if (cookies.path) a.push('--cookies', cookies.path)
  if (s.cookiesFromBrowser) a.push('--cookies-from-browser', s.cookiesFromBrowser)
  // Some sites (notably YouTube) need a JavaScript runtime. Electron can act as Node.
  a.push('--js-runtimes', `node:${process.execPath}`)
  try {
    return await fn(a)
  } finally {
    await cookies.done()
  }
}

const ytdlpEnv = () => ({ ...process.env, ELECTRON_RUN_AS_NODE: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' })

export async function getInfo(rawUrl: string): Promise<MediaInfo> {
  const url = rawUrl.trim()
  return withEngine(async (common) => {
    const r = await run(requireYtdlp(), [...common, ...infoArgs(url)], { env: ytdlpEnv() })
    if (r.code !== 0) throw new Error(lastError(r.stderr, 'Could not read this link'))
    return parseInfo(JSON.parse(r.stdout), url)
  })
}

function listFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...listFiles(p))
    else out.push(p)
  }
  return out
}

/**
 * A recording that was cut off leaves raw stream files behind. Turn the
 * largest picture and sound streams into one playable file.
 */
async function salvage(tmp: string, req: DownloadRequest, dir: string, ctx: JobContext): Promise<string[]> {
  const candidates = listFiles(tmp).filter(
    (f) => !/\.(ytdl|json|vtt|srt|ass|jpe?g|png|webp|description|txt)$/i.test(f) && !/\.part-Frag\d+/i.test(f) && statSync(f).size > 4096
  )
  const probed = (await Promise.all(candidates.map((f) => probe(f).catch(() => null)))).filter((p) => p && p.duration > 0.5)
  if (!probed.length) throw new Error('The stream was stopped before anything was recorded')
  const bySize = [...probed].sort((a, b) => b!.size - a!.size)
  const video = bySize.find((p) => p!.video)
  const audio = bySize.find((p) => p!.audio && !p!.video) ?? (video?.audio ? undefined : bySize.find((p) => p!.audio))
  const name = `${(req.title || baseOf(probed[0]!.path)).replace(/\.(mp4|mkv|webm|ts|part)$/gi, '')} (recording)`
  // Fresh signal: the job's own one was used to stop the recording.
  const own: JobContext = { ...ctx, signal: new AbortController().signal }
  ctx.update({ stage: 'Saving the recording', progress: -1 })

  if (req.mode === 'audio' || !video) {
    const src = (audio ?? video)!.path
    return [await convertMedia(src, req.mode === 'audio' ? req.format : 'm4a', { audioBitrate: req.audioBitrate || undefined }, own, dir)]
  }
  const inputs = ['-fflags', '+genpts+discardcorrupt', '-i', video.path]
  const maps = ['-map', '0:v:0', '-map', video.audio ? '0:a:0?' : '1:a:0?']
  if (audio && !video.audio) inputs.push('-fflags', '+genpts+discardcorrupt', '-i', audio.path)
  // Keep the streams as they are; fall back to MKV, which accepts any codec.
  for (const ext of [...new Set([['mp4', 'mkv', 'webm'].includes(req.format) ? req.format : 'mp4', 'mkv'])]) {
    const out = uniquePath(dir, name, ext)
    try {
      await ffmpeg([...inputs, ...maps, '-c', 'copy', ...(ext === 'mp4' ? ['-movflags', '+faststart'] : []), out], own)
      return [out]
    } catch {
      rmSync(out, { force: true })
    }
  }
  throw new Error('The recording could not be saved')
}

async function runDownload(req: DownloadRequest, ctx: JobContext): Promise<string[]> {
  const dir = outputDir(req.outputDir)
  // Work files go to a private folder per job, so a stopped or canceled job leaves nothing behind.
  const tmpRoot = join(dir, '.omnifetch-tmp')
  mkdirSync(tmpRoot, { recursive: true })
  const tmp = mkdtempSync(join(tmpRoot, 'job-'))
  const live = req.live === 'live' || req.live === 'upcoming'
  let child: ChildProcess | null = null
  let forced = false
  ctx.onStop(() => {
    if (child) forced = interrupt(child)
  })

  try {
    return await withEngine(async (common) => {
      const { args, needsConvert } = buildDownloadArgs(req, getSettings(), {
        common: [...common, '-P', `temp:${tmp}`],
        dir,
        canConvert: true,
        archive: join(app.getPath('userData'), 'downloaded.txt')
      })
      const files: string[] = []
      const top = needsConvert ? 70 : 100
      let skipped = false
      ctx.update({ stage: live ? 'Connecting to the stream' : 'Starting', progress: -1 })
      // While recording, the downloader reports little progress, so watch the recording grow instead.
      let lastSize = 0
      const meter = live
        ? setInterval(() => {
            if (ctx.stopping()) return
            let size = 0
            try {
              for (const f of listFiles(tmp)) size += statSync(f).size
            } catch {
              return
            }
            if (size > 0 && size !== lastSize) {
              ctx.update({ stage: `Recording · ${fmtBytes(size)}`, progress: -1, speed: lastSize ? `${fmtBytes((size - lastSize) / 2)}/s` : undefined, eta: undefined })
              lastSize = size
            }
          }, 2000)
        : null

      const r = await run(requireYtdlp(), args, {
        signal: ctx.signal,
        env: ytdlpEnv(),
        onSpawn: (c) => {
          child = c
          c.once('close', () => meter && clearInterval(meter))
        },
        onLine: (line) => {
          const ev = parseLine(line)
          if (ctx.stopping()) {
            if (ev?.type === 'file') files.push(ev.path)
            return
          }
          if (ev?.type === 'progress') {
            if (live) return
            if (ev.fraction < 0) ctx.update({ stage: `${live ? 'Recording' : 'Downloading'} · ${fmtBytes(ev.bytes)}${ev.time ? ` · ${ev.time}` : ''}`, progress: -1, speed: ev.speed, eta: undefined })
            else ctx.update({ stage: 'Downloading', progress: Math.round(ev.fraction * top * 10) / 10, speed: ev.speed, eta: ev.eta })
          } else if (ev?.type === 'wait') ctx.update({ stage: ev.text, progress: -1, speed: undefined, eta: undefined })
          else if (ev?.type === 'processing') ctx.update({ stage: 'Processing', speed: undefined, eta: undefined })
          else if (ev?.type === 'file') files.push(ev.path)
          else if (/has already been recorded in the archive/.test(line)) skipped = true
        }
      })
      // Stopped early: on macOS and Linux yt-dlp finishes the file itself; otherwise rescue the pieces.
      if (ctx.stopping() && (forced || !files.length)) return salvage(tmp, req, dir, ctx)
      if (r.code !== 0 && !files.length) throw new Error(lastError(r.stderr, 'Download failed'))
      if (!files.length) {
        if (skipped) throw new Error('Already downloaded earlier. Turn off “Skip files I already downloaded” in Settings to get it again.')
        throw new Error('Nothing was downloaded from this link')
      }

      // Audio formats yt-dlp wrote itself are final. Video may still be in another container
      // (single-file sources are not merged), and some formats only our own ffmpeg step can write.
      if (req.mode === 'audio' && !needsConvert) return files
      const isMedia = (f: string) => !['srt', 'vtt', 'ass', 'lrc', 'jpg', 'png', 'webp', 'json', 'description'].includes(extOf(f))
      const outputs: string[] = []
      const own: JobContext = { ...ctx, signal: ctx.stopping() ? new AbortController().signal : ctx.signal }
      for (let i = 0; i < files.length; i++) {
        const f = files[i]
        if (extOf(f) === req.format || !isMedia(f)) {
          outputs.push(f)
          continue
        }
        const from = needsConvert ? 70 : 99
        const range: [number, number] = [from + ((100 - from) * i) / files.length, from + ((100 - from) * (i + 1)) / files.length]
        const out =
          req.mode === 'audio'
            ? await convertMedia(f, req.format, { audioBitrate: req.audioBitrate || undefined }, own, dirname(f), range)
            : await remuxOrConvert(f, req.format, own, dirname(f), range)
        rmSync(f, { force: true })
        outputs.push(out)
      }
      return outputs
    })
  } finally {
    rmSync(tmp, { recursive: true, force: true })
    try {
      rmdirSync(tmpRoot)
    } catch {
      /* other jobs are still using it */
    }
  }
}

/** Requests of finished downloads, kept so a failed one can be tried again. */
const requests = new Map<string, DownloadRequest>()

export function startDownload(req: DownloadRequest): string {
  assertUrl(req.url)
  requireYtdlp()
  const live = req.live === 'live' || req.live === 'upcoming'
  const id = addJob(
    { kind: 'download', title: req.title || req.url, subtitle: live ? `Live · ${downloadLabel(req)}` : downloadLabel(req), thumbnail: req.thumbnail, retryable: true, url: req.url, live },
    (ctx) => runDownload(req, ctx)
  )
  requests.set(id, req)
  return id
}

/** Queue a failed or canceled download again. Returns the new job id, or null if it is unknown. */
export function retryDownload(id: string): string | null {
  const req = requests.get(id)
  if (!req) return null
  requests.delete(id)
  return startDownload(req)
}

import { app } from 'electron'
import { dirname, join } from 'path'
import { existsSync, rmSync } from 'fs'
import type { DownloadRequest, MediaInfo } from '@shared/types'
import { extOf } from '@shared/formats'
import { assertUrl, baseArgs, buildDownloadArgs, downloadLabel, infoArgs, parseInfo, parseLine } from '@shared/ytdlp'
import { ffmpegPath, requireYtdlp } from './binaries'
import { lastError, run } from './exec'
import { addJob, JobContext } from './jobs'
import { convertMedia, remuxOrConvert } from './media'
import { getSettings, outputDir } from './settings'

/** Options every yt-dlp call shares: network settings, sign-in cookies and where ffmpeg lives. */
function commonArgs(): string[] {
  const s = getSettings()
  const a = baseArgs(s)
  const ff = ffmpegPath()
  if (ff) a.push('--ffmpeg-location', dirname(ff))
  if (s.cookiesFile && existsSync(s.cookiesFile)) a.push('--cookies', s.cookiesFile)
  else if (s.cookiesFromBrowser) a.push('--cookies-from-browser', s.cookiesFromBrowser)
  // Some sites (notably YouTube) need a JavaScript runtime. Electron can act as Node.
  a.push('--js-runtimes', `node:${process.execPath}`)
  return a
}

const ytdlpEnv = () => ({ ...process.env, ELECTRON_RUN_AS_NODE: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' })

export async function getInfo(rawUrl: string): Promise<MediaInfo> {
  const url = rawUrl.trim()
  const r = await run(requireYtdlp(), [...commonArgs(), ...infoArgs(url)], { env: ytdlpEnv() })
  if (r.code !== 0) throw new Error(lastError(r.stderr, 'Could not read this link'))
  return parseInfo(JSON.parse(r.stdout), url)
}

async function runDownload(req: DownloadRequest, ctx: JobContext): Promise<string[]> {
  const dir = outputDir(req.outputDir)
  const { args, needsConvert } = buildDownloadArgs(req, getSettings(), {
    common: commonArgs(),
    dir,
    canConvert: true,
    archive: join(app.getPath('userData'), 'downloaded.txt')
  })
  const files: string[] = []
  const top = needsConvert ? 70 : 100
  let skipped = false
  ctx.update({ stage: 'Starting', progress: -1 })

  const r = await run(requireYtdlp(), args, {
    signal: ctx.signal,
    env: ytdlpEnv(),
    onLine: (line) => {
      const ev = parseLine(line)
      if (ev?.type === 'progress') {
        ctx.update({
          stage: 'Downloading',
          progress: ev.fraction >= 0 ? Math.round(ev.fraction * top * 10) / 10 : -1,
          speed: ev.speed,
          eta: ev.eta
        })
      } else if (ev?.type === 'processing') ctx.update({ stage: 'Processing', speed: undefined, eta: undefined })
      else if (ev?.type === 'file') files.push(ev.path)
      else if (/has already been recorded in the archive/.test(line)) skipped = true
    }
  })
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
        ? await convertMedia(f, req.format, { audioBitrate: req.audioBitrate || undefined }, ctx, dirname(f), range)
        : await remuxOrConvert(f, req.format, ctx, dirname(f), range)
    rmSync(f, { force: true })
    outputs.push(out)
  }
  return outputs
}

/** Requests of finished downloads, kept so a failed one can be tried again. */
const requests = new Map<string, DownloadRequest>()

export function startDownload(req: DownloadRequest): string {
  assertUrl(req.url)
  requireYtdlp()
  const id = addJob(
    { kind: 'download', title: req.title || req.url, subtitle: downloadLabel(req), thumbnail: req.thumbnail, retryable: true },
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

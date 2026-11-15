import { dirname } from 'path'
import { rmSync } from 'fs'
import type { DownloadRequest, MediaEntry, MediaInfo } from '@shared/types'
import { extOf } from '@shared/formats'
import { ffmpegPath, requireYtdlp } from './binaries'
import { lastError, run } from './exec'
import { addJob, JobContext } from './jobs'
import { convertMedia, remuxOrConvert } from './media'
import { getSettings, outputDir } from './settings'

function assertUrl(url: string): string {
  const u = url.trim()
  if (!/^https?:\/\/\S+$/i.test(u)) throw new Error('Enter a valid link starting with http:// or https://')
  return u
}

/** Options every yt-dlp call shares: network settings and where ffmpeg lives. */
function commonArgs(): string[] {
  const s = getSettings()
  const a = ['--color', 'never', '--socket-timeout', '30', '--no-mtime']
  const ff = ffmpegPath()
  if (ff) a.push('--ffmpeg-location', dirname(ff))
  if (s.proxy.trim()) a.push('--proxy', s.proxy.trim())
  if (s.cookiesFromBrowser) a.push('--cookies-from-browser', s.cookiesFromBrowser)
  // Some sites (notably YouTube) need a JavaScript runtime. Electron can act as Node.
  a.push('--js-runtimes', `node:${process.execPath}`)
  return a
}

const ytdlpEnv = () => ({ ...process.env, ELECTRON_RUN_AS_NODE: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' })

const thumbOf = (j: Record<string, any>): string | undefined =>
  j.thumbnail ?? (Array.isArray(j.thumbnails) && j.thumbnails.length ? j.thumbnails[j.thumbnails.length - 1].url : undefined)

export async function getInfo(rawUrl: string): Promise<MediaInfo> {
  const url = assertUrl(rawUrl)
  const r = await run(requireYtdlp(), [...commonArgs(), '-J', '--flat-playlist', '--no-playlist', '--no-warnings', url], {
    env: ytdlpEnv()
  })
  if (r.code !== 0) throw new Error(lastError(r.stderr, 'Could not read this link'))
  const j = JSON.parse(r.stdout)

  if (j._type === 'playlist') {
    const entries: MediaEntry[] = (j.entries ?? [])
      .filter((e: any) => e && (e.url || e.webpage_url))
      .map((e: any, i: number) => ({
        id: String(e.id ?? i),
        title: e.title ?? `Item ${i + 1}`,
        url: e.webpage_url ?? e.url,
        duration: e.duration ?? undefined,
        thumbnail: thumbOf(e),
        uploader: e.uploader ?? e.channel ?? undefined
      }))
    return {
      url,
      kind: 'playlist',
      title: j.title ?? 'Playlist',
      thumbnail: thumbOf(j) ?? entries[0]?.thumbnail,
      uploader: j.uploader ?? j.channel ?? undefined,
      site: j.extractor_key ?? j.extractor,
      heights: [],
      hasVideo: true,
      subtitles: [],
      entries
    }
  }

  const formats: any[] = j.formats ?? []
  const heights = [...new Set(formats.filter((f) => f.vcodec && f.vcodec !== 'none' && f.height).map((f) => f.height as number))].sort(
    (a, b) => b - a
  )
  // Direct file links report no codec details; only call it audio when the site says so.
  const audioOnly = formats.length ? formats.every((f) => f.vcodec === 'none') : j.vcodec === 'none'
  const hasVideo = heights.length > 0 || !audioOnly
  return {
    url: j.webpage_url ?? url,
    kind: 'single',
    title: j.title ?? 'Untitled',
    thumbnail: thumbOf(j),
    duration: j.duration ?? undefined,
    uploader: j.uploader ?? j.channel ?? undefined,
    site: j.extractor_key ?? j.extractor,
    heights,
    hasVideo,
    subtitles: [...new Set([...Object.keys(j.subtitles ?? {}), ...Object.keys(j.automatic_captions ?? {})])].slice(0, 200),
    entries: undefined
  }
}

/** Audio formats yt-dlp can produce itself (value = its --audio-format name). */
const YT_AUDIO: Record<string, string> = { mp3: 'mp3', m4a: 'm4a', opus: 'opus', ogg: 'vorbis', flac: 'flac', wav: 'wav', aac: 'aac', alac: 'alac' }
/** Containers yt-dlp can merge straight into. */
const YT_MERGE: Record<string, string> = { mp4: 'mp4', mkv: 'mkv', webm: 'webm/mkv' }
const THUMB_OK = ['mp3', 'm4a', 'opus', 'flac', 'mp4', 'mkv', 'mov', 'm4v', 'alac']
const SUBS_OK = ['mp4', 'mkv', 'webm', 'mov', 'm4v']

function buildArgs(req: DownloadRequest, dir: string): { args: string[]; needsConvert: boolean } {
  const s = getSettings()
  const tpl = (s.filenameTemplate.trim() || '%(title).150B [%(id)s]') + '.%(ext)s'
  const args = [
    ...commonArgs(),
    '--newline',
    '--progress',
    '--no-simulate',
    '--progress-template',
    'download:OFP|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s',
    '--progress-template',
    'postprocess:OFS|%(progress.postprocessor)s',
    '--print',
    'after_move:OFF|%(filepath)s',
    '-P',
    dir,
    '-o',
    req.playlist ? `%(playlist_title,title).100B/%(playlist_index|0)02d - ${tpl}` : tpl,
    req.playlist ? '--yes-playlist' : '--no-playlist'
  ]
  if (s.rateLimit.trim()) args.push('-r', s.rateLimit.trim())
  if (s.embedMetadata) args.push('--embed-metadata')
  if (s.sponsorBlock) args.push('--sponsorblock-remove', 'sponsor')

  let needsConvert = false
  if (req.mode === 'audio') {
    args.push('-f', 'ba/b', '-x')
    const native = YT_AUDIO[req.format]
    if (native) {
      args.push('--audio-format', native, '--audio-quality', req.audioBitrate ? `${req.audioBitrate}K` : '0')
    } else needsConvert = true
  } else {
    const sort: string[] = []
    if (req.quality) sort.push(`res:${req.quality}`)
    if (['mp4', 'mov', 'm4v'].includes(req.format)) sort.push('ext:mp4:m4a')
    if (req.format === 'webm') sort.push('ext:webm:webm')
    args.push('-f', 'bv*+ba/b')
    if (sort.length) args.push('-S', sort.join(','))
    args.push('--merge-output-format', YT_MERGE[req.format] ?? 'mkv')
    needsConvert = !YT_MERGE[req.format]
    if (req.subtitles !== 'none') {
      const langs = req.subtitleLangs.trim() || 'en.*'
      args.push('--sub-langs', langs, '--write-auto-subs')
      if (req.subtitles === 'embed' && SUBS_OK.includes(req.format) && !needsConvert) args.push('--embed-subs')
      else args.push('--write-subs', '--convert-subs', 'srt')
    }
  }
  if (s.embedThumbnail && THUMB_OK.includes(req.format) && !needsConvert) args.push('--embed-thumbnail')

  if (req.start !== undefined || req.end !== undefined) {
    const a = Math.max(0, req.start ?? 0)
    const b = req.end !== undefined && req.end > a ? String(req.end) : 'inf'
    args.push('--download-sections', `*${a}-${b}`, '--force-keyframes-at-cuts')
  }
  args.push(assertUrl(req.url))
  return { args, needsConvert }
}

const num = (v: string) => (v && v !== 'NA' && v !== 'None' ? Number(v) : NaN)

function fmtSpeed(bps: number): string | undefined {
  if (!isFinite(bps) || bps <= 0) return undefined
  return bps >= 1048576 ? `${(bps / 1048576).toFixed(1)} MB/s` : `${Math.max(1, Math.round(bps / 1024))} KB/s`
}

function fmtEta(sec: number): string | undefined {
  if (!isFinite(sec) || sec < 0) return undefined
  const m = Math.floor(sec / 60)
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : m > 0 ? `${m}m ${Math.round(sec % 60)}s` : `${Math.round(sec)}s`
}

async function runDownload(req: DownloadRequest, ctx: JobContext): Promise<string[]> {
  const dir = outputDir(req.outputDir)
  const { args, needsConvert } = buildArgs(req, dir)
  const files: string[] = []
  const top = needsConvert ? 70 : 100
  ctx.update({ stage: 'Starting', progress: -1 })

  const r = await run(requireYtdlp(), args, {
    signal: ctx.signal,
    env: ytdlpEnv(),
    onLine: (line) => {
      if (line.startsWith('OFP|')) {
        const [, done, total, est, speed, eta] = line.split('|')
        const t = num(total) || num(est)
        ctx.update({
          stage: 'Downloading',
          progress: t > 0 ? Math.min(top, Math.round((num(done) / t) * top * 10) / 10) : -1,
          speed: fmtSpeed(num(speed)),
          eta: fmtEta(num(eta))
        })
      } else if (line.startsWith('OFS|')) {
        ctx.update({ stage: 'Processing', speed: undefined, eta: undefined })
      } else if (line.startsWith('OFF|')) {
        files.push(line.slice(4).trim())
      }
    }
  })
  if (r.code !== 0 && !files.length) throw new Error(lastError(r.stderr, 'Download failed'))
  if (!files.length) throw new Error('Nothing was downloaded from this link')

  // Audio formats yt-dlp wrote itself are final. Video may still be in another container
  // (single-file sources are not merged), and some formats only our own ffmpeg step can write.
  if (req.mode === 'audio' && !needsConvert) return files
  const isMedia = (f: string) => !['srt', 'vtt', 'ass', 'lrc', 'jpg', 'png', 'webp', 'json'].includes(extOf(f))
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

export function startDownload(req: DownloadRequest): string {
  assertUrl(req.url)
  requireYtdlp()
  const label = req.mode === 'audio' ? `Audio · ${req.format.toUpperCase()}` : `Video · ${req.format.toUpperCase()}${req.quality ? ` · ${req.quality}p` : ''}`
  return addJob({ kind: 'download', title: req.title || req.url, subtitle: label, thumbnail: req.thumbnail }, (ctx) =>
    runDownload(req, ctx)
  )
}

// yt-dlp command building and output parsing shared by the desktop and Android apps.
import type { DownloadRequest, MediaEntry, MediaInfo, Settings } from './types'

export function assertUrl(url: string): string {
  const u = url.trim()
  if (!/^https?:\/\/\S+$/i.test(u)) throw new Error('Enter a valid link starting with http:// or https://')
  return u
}

/** Arguments for reading a link's details as JSON. */
export const infoArgs = (url: string) => ['-J', '--flat-playlist', '--no-playlist', '--no-warnings', assertUrl(url)]

const thumbOf = (j: Record<string, any>): string | undefined =>
  j.thumbnail ?? (Array.isArray(j.thumbnails) && j.thumbnails.length ? j.thumbnails[j.thumbnails.length - 1].url : undefined)

/** Turn `yt-dlp -J` output into what the interface shows. */
export function parseInfo(j: Record<string, any>, url: string): MediaInfo {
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
  return {
    url: j.webpage_url ?? url,
    kind: 'single',
    title: j.title ?? 'Untitled',
    thumbnail: thumbOf(j),
    duration: j.duration ?? undefined,
    uploader: j.uploader ?? j.channel ?? undefined,
    site: j.extractor_key ?? j.extractor,
    heights,
    hasVideo: heights.length > 0 || !audioOnly,
    subtitles: [...new Set([...Object.keys(j.subtitles ?? {}), ...Object.keys(j.automatic_captions ?? {})])].slice(0, 200)
  }
}

/** Audio formats yt-dlp can produce itself (value = its --audio-format name). */
const YT_AUDIO: Record<string, string> = { mp3: 'mp3', m4a: 'm4a', opus: 'opus', ogg: 'vorbis', flac: 'flac', wav: 'wav', aac: 'aac', alac: 'alac' }
/** Containers yt-dlp can merge straight into. */
const YT_MERGE: Record<string, string> = { mp4: 'mp4', mkv: 'mkv', webm: 'webm/mkv' }
const THUMB_OK = ['mp3', 'm4a', 'opus', 'flac', 'mp4', 'mkv', 'mov', 'm4v', 'alac']
const SUBS_OK = ['mp4', 'mkv', 'webm', 'mov', 'm4v']

/** Formats available where there is no separate conversion step (Android). */
export const NATIVE_VIDEO_FORMATS = Object.keys(YT_MERGE)
export const NATIVE_AUDIO_FORMATS = Object.keys(YT_AUDIO)

export interface BuildEnv {
  /** Arguments every call shares (network, ffmpeg location, ...). */
  common: string[]
  /** Folder yt-dlp writes into. */
  dir: string
  /** Whether the app can convert the result itself afterwards (desktop). */
  canConvert: boolean
}

export function buildDownloadArgs(
  req: DownloadRequest,
  s: Pick<Settings, 'filenameTemplate' | 'rateLimit' | 'embedMetadata' | 'embedThumbnail' | 'sponsorBlock'>,
  env: BuildEnv
): { args: string[]; needsConvert: boolean } {
  const tpl = (s.filenameTemplate.trim() || '%(title).150B [%(id)s]') + '.%(ext)s'
  const args = [
    ...env.common,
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
    env.dir,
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
    if (native) args.push('--audio-format', native, '--audio-quality', req.audioBitrate ? `${req.audioBitrate}K` : '0')
    else if (env.canConvert) needsConvert = true
    else throw new Error(`${req.format.toUpperCase()} audio is not available on this device`)
  } else {
    const merge = YT_MERGE[req.format]
    if (!merge && !env.canConvert) throw new Error(`${req.format.toUpperCase()} video is not available on this device`)
    const sort: string[] = []
    if (req.quality) sort.push(`res:${req.quality}`)
    if (['mp4', 'mov', 'm4v'].includes(req.format)) sort.push('ext:mp4:m4a')
    if (req.format === 'webm') sort.push('ext:webm:webm')
    args.push('-f', 'bv*+ba/b')
    if (sort.length) args.push('-S', sort.join(','))
    args.push('--merge-output-format', merge ?? 'mkv')
    needsConvert = !merge
    // Without our own conversion step, let yt-dlp change the container of single-file sources.
    if (!env.canConvert && req.format !== 'webm') args.push('--remux-video', req.format)
    if (req.subtitles !== 'none') {
      args.push('--sub-langs', req.subtitleLangs.trim() || 'en.*', '--write-auto-subs')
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

export type YtLine =
  | { type: 'progress'; fraction: number; speed?: string; eta?: string }
  | { type: 'processing' }
  | { type: 'file'; path: string }

/** Understand one line of yt-dlp output produced with the templates above. */
export function parseLine(line: string): YtLine | null {
  if (line.startsWith('OFP|')) {
    const [, done, total, est, speed, eta] = line.split('|')
    const t = num(total) || num(est)
    return { type: 'progress', fraction: t > 0 ? Math.min(1, num(done) / t) : -1, speed: fmtSpeed(num(speed)), eta: fmtEta(num(eta)) }
  }
  if (line.startsWith('OFS|')) return { type: 'processing' }
  if (line.startsWith('OFF|')) return { type: 'file', path: line.slice(4).trim() }
  return null
}

/** Last meaningful line of a tool's error output, for user-facing messages. */
export function lastError(stderr: string, fallback = 'Unknown error'): string {
  const lines = stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const err = [...lines].reverse().find((l) => /error/i.test(l))
  return (err ?? lines[lines.length - 1] ?? fallback).replace(/^ERROR:\s*/i, '').slice(0, 500)
}

export function downloadLabel(req: DownloadRequest): string {
  return req.mode === 'audio'
    ? `Audio · ${req.format.toUpperCase()}`
    : `Video · ${req.format.toUpperCase()}${req.quality ? ` · ${req.quality}p` : ''}`
}

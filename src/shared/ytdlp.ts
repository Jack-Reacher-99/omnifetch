// yt-dlp command building and output parsing shared by the desktop and Android apps.
import type { DownloadOptions, DownloadRequest, LiveState, MediaEntry, MediaInfo, Settings } from './types'

export function assertUrl(url: string): string {
  const u = url.trim()
  if (!/^https?:\/\/\S+$/i.test(u)) throw new Error('Enter a valid link starting with http:// or https://')
  return u
}

export const isUrl = (text: string) => /^https?:\/\/\S+$/i.test(text.trim())

/** Arguments for reading a link's details as JSON. Plain words are treated as a YouTube search. */
export function infoArgs(input: string): string[] {
  const t = input.trim()
  if (!t) throw new Error('Paste a link or type something to search for')
  return ['-J', '--flat-playlist', '--no-playlist', '--no-warnings', isUrl(t) ? t : `ytsearch15:${t.replace(/^[-:]+/, '')}`]
}

const LIVE: Record<string, LiveState> = { is_live: 'live', is_upcoming: 'upcoming', was_live: 'was_live', post_live: 'post_live' }
const liveOf = (j: Record<string, any>): LiveState | undefined => LIVE[j.live_status] ?? (j.is_live ? 'live' : j.was_live ? 'was_live' : undefined)
const ageOf = (j: Record<string, any>): number | undefined => (typeof j.age_limit === 'number' && j.age_limit > 0 ? j.age_limit : undefined)

/** Short description of a stream's live state, for badges. */
export function liveLabel(live: LiveState | undefined, startsAt?: number): string | null {
  if (live === 'live') return 'Live now'
  if (live === 'upcoming') {
    if (!startsAt) return 'Upcoming'
    const min = Math.round((startsAt - Date.now()) / 60000)
    if (min <= 0) return 'Starting soon'
    return min < 60 ? `Starts in ${min} min` : min < 2880 ? `Starts in ${Math.round(min / 60)} h` : `Starts in ${Math.round(min / 1440)} days`
  }
  if (live === 'post_live') return 'Just ended · replay'
  if (live === 'was_live') return 'Replay'
  return null
}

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
        uploader: e.uploader ?? e.channel ?? undefined,
        live: liveOf(e),
        ageLimit: ageOf(e)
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
      entries,
      search: /search/i.test(String(j.extractor ?? '')) || String(j.id ?? '').startsWith('ytsearch') || !isUrl(url)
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
    subtitles: [...new Set([...Object.keys(j.subtitles ?? {}), ...Object.keys(j.automatic_captions ?? {})])].slice(0, 200),
    live: liveOf(j),
    startsAt: typeof j.release_timestamp === 'number' ? j.release_timestamp * 1000 : undefined,
    ageLimit: ageOf(j)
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

export const SPONSOR_CATEGORIES = [
  { id: 'sponsor', label: 'Sponsors' },
  { id: 'selfpromo', label: 'Self-promotion' },
  { id: 'interaction', label: 'Subscribe reminders' },
  { id: 'intro', label: 'Intros' },
  { id: 'outro', label: 'Outros & credits' },
  { id: 'preview', label: 'Previews & recaps' },
  { id: 'music_offtopic', label: 'Non-music parts' },
  { id: 'filler', label: 'Filler' }
]

export const DEFAULT_OPTIONS: DownloadOptions = {
  mode: 'video',
  videoFormat: 'mp4',
  audioFormat: 'mp3',
  quality: 0,
  fps: 0,
  vcodec: 'h264',
  audioBitrate: 0,
  subtitles: 'none',
  subtitleLangs: 'en.*',
  autoSubs: true,
  subFormat: 'srt',
  embedMetadata: true,
  embedThumbnail: false,
  saveThumbnail: false,
  embedChapters: true,
  splitChapters: false,
  saveDescription: false,
  sponsorBlock: 'off',
  sponsorCategories: ['sponsor'],
  playlistFolder: true,
  numbering: true,
  liveFromStart: false,
  waitForLive: true
}

/** Split a command-line style string into arguments, honouring quotes. */
export function splitArgs(text: string): string[] {
  const out: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  for (let m = re.exec(text); m; m = re.exec(text)) out.push(m[1] ?? m[2] ?? m[3])
  return out
}

type NetSettings = Pick<Settings, 'rateLimit' | 'proxy' | 'fragments' | 'retries' | 'forceIpv4' | 'restrictFilenames'>

/** Arguments every yt-dlp call shares: output style and network behaviour. */
export function baseArgs(s: NetSettings): string[] {
  const a = ['--color', 'never', '--socket-timeout', '30', '--no-mtime']
  if (s.proxy.trim()) a.push('--proxy', s.proxy.trim())
  if (s.forceIpv4) a.push('-4')
  return a
}

export interface BuildEnv {
  /** Arguments every call shares (network, ffmpeg location, ...). */
  common: string[]
  /** Folder yt-dlp writes into. */
  dir: string
  /** Whether the app can convert the result itself afterwards (desktop). */
  canConvert: boolean
  /** File that remembers finished downloads, when that setting is on. */
  archive?: string
}

const safeName = (s: string) => s.replace(/[<>:"/\\|?*\x00-\x1f%]/g, '_').replace(/^\.+/, '').trim().slice(0, 100) || 'Playlist'
const VCODEC = { h264: 'h264', h265: 'h265', vp9: 'vp9', av1: 'av01' }

export function buildDownloadArgs(
  req: DownloadRequest,
  s: Pick<Settings, 'filenameTemplate' | 'extraArgs' | 'skipDownloaded'> & NetSettings,
  env: BuildEnv
): { args: string[]; needsConvert: boolean } {
  const isLive = req.live === 'live' || req.live === 'upcoming'
  // Each recording of a live stream gets its own file, stamped with when it started.
  const tpl = (s.filenameTemplate.trim() || '%(title).150B [%(id)s]') + (isLive ? ' (rec %(epoch>%Y-%m-%d %H-%M-%S)s)' : '') + '.%(ext)s'
  let out = tpl
  if (req.playlist) out = `%(playlist_title,title).100B/${req.numbering ? '%(playlist_index|0)02d - ' : ''}${tpl}`
  else {
    if (req.numbering && req.index) out = `${String(req.index).padStart(2, '0')} - ${out}`
    if (req.subfolder) out = `${safeName(req.subfolder)}/${out}`
  }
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
    out,
    req.playlist ? '--yes-playlist' : '--no-playlist',
    '-N',
    String(Math.min(16, Math.max(1, Math.round(s.fragments) || 1))),
    '--retries',
    String(Math.min(50, Math.max(0, Math.round(s.retries) || 0)))
  ]
  if (s.rateLimit.trim()) args.push('-r', s.rateLimit.trim())
  if (s.restrictFilenames) args.push('--restrict-filenames')
  if (s.skipDownloaded && env.archive) args.push('--download-archive', env.archive)
  if (req.embedMetadata) args.push('--embed-metadata')
  if (req.embedChapters) args.push('--embed-chapters')
  if (req.splitChapters) args.push('--split-chapters')
  if (req.saveThumbnail) args.push('--write-thumbnail', '--convert-thumbnails', 'jpg')
  if (req.saveDescription) args.push('--write-description')
  const live = req.live === 'live' || req.live === 'upcoming'
  // A stream that has only just ended is still served as live fragments.
  if (req.liveFromStart || req.live === 'post_live') args.push('--live-from-start')
  if (req.waitForLive) args.push('--wait-for-video', '15-120')
  // Live recordings are written as MPEG-TS, which stays playable if the recording is stopped early.
  if (live) args.push('--hls-use-mpegts')
  if (req.sponsorBlock !== 'off' && req.sponsorCategories.length) {
    args.push(req.sponsorBlock === 'remove' ? '--sponsorblock-remove' : '--sponsorblock-mark', req.sponsorCategories.join(','))
  }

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
    // A chosen codec ranks above resolution: that is what makes the file play in ordinary players.
    // (YouTube's highest resolutions exist only in AV1/VP9, which many built-in players cannot open.)
    const codec = req.format === 'webm' || req.vcodec === 'auto' ? null : VCODEC[req.vcodec]
    if (codec) sort.push(`vcodec:${codec}`)
    if (req.quality) sort.push(`res:${req.quality}`)
    if (req.fps) sort.push(`fps:${req.fps}`)
    if (codec === 'h264' || codec === 'h265') sort.push('acodec:aac')
    if (['mp4', 'mov', 'm4v'].includes(req.format)) sort.push('ext:mp4:m4a')
    if (req.format === 'webm') sort.push('ext:webm:webm')
    // While recording live, prefer one stream that already carries sound and picture: it is a
    // single file however the recording ends. From the start, sites only offer separate streams.
    args.push('-f', live && !req.liveFromStart ? 'b/bv*+ba' : 'bv*+ba/b')
    if (sort.length) args.push('-S', sort.join(','))
    args.push('--merge-output-format', merge ?? 'mkv')
    needsConvert = !merge
    // Without our own conversion step, let yt-dlp change the container of single-file sources.
    if (!env.canConvert && req.format !== 'webm') args.push('--remux-video', req.format)
    if (req.subtitles !== 'none') {
      args.push('--sub-langs', req.subtitleLangs.trim() || 'en.*')
      if (req.autoSubs) args.push('--write-auto-subs')
      if (req.subtitles === 'embed' && SUBS_OK.includes(req.format) && !needsConvert) args.push('--embed-subs')
      else args.push('--write-subs', '--convert-subs', req.subFormat)
    }
  }
  if (req.embedThumbnail && THUMB_OK.includes(req.format) && !needsConvert) args.push('--embed-thumbnail')

  if (!live && (req.start !== undefined || req.end !== undefined)) {
    const a = Math.max(0, req.start ?? 0)
    const b = req.end !== undefined && req.end > a ? String(req.end) : 'inf'
    args.push('--download-sections', `*${a}-${b}`, '--force-keyframes-at-cuts')
  }
  args.push(...splitArgs(s.extraArgs), assertUrl(req.url))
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
  | { type: 'progress'; fraction: number; bytes: number; speed?: string; eta?: string; time?: string }
  | { type: 'wait'; text: string }
  | { type: 'processing' }
  | { type: 'file'; path: string }

/** Understand one line of yt-dlp output produced with the templates above. */
export function parseLine(line: string): YtLine | null {
  if (line.startsWith('OFP|')) {
    const [, done, total, est, speed, eta] = line.split('|')
    const t = num(total) || num(est)
    return { type: 'progress', fraction: t > 0 ? Math.min(1, num(done) / t) : -1, bytes: num(done) || 0, speed: fmtSpeed(num(speed)), eta: fmtEta(num(eta)) }
  }
  // Live streams are recorded by ffmpeg, which reports its own progress lines.
  const ff = /size=\s*(\d+)\s*(k|K|M)i?B.*?time=\s*(\d+:\d\d:\d\d)/.exec(line)
  if (ff) {
    const bytes = Number(ff[1]) * (ff[2] === 'M' ? 1048576 : 1024)
    const sp = /bitrate=\s*([\d.]+)kbits\/s/.exec(line)
    return { type: 'progress', fraction: -1, bytes, time: ff[3], speed: sp ? fmtSpeed((Number(sp[1]) * 1000) / 8) : undefined }
  }
  if (line.startsWith('OFS|')) return { type: 'processing' }
  if (line.startsWith('[wait]')) {
    const t = /(\d+:\d\d:\d\d)/.exec(line)
    return { type: 'wait', text: t ? `Waiting for the stream · ${t[1]}` : 'Waiting for the stream to start' }
  }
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

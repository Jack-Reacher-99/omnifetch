// Protections for a public download service: which links may be fetched,
// what a request may ask for, and how often a visitor may ask.
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { DownloadRequest } from '@shared/types'
import { AUDIO_BITRATES, QUALITIES } from '@shared/formats'
import { NATIVE_AUDIO_FORMATS, NATIVE_VIDEO_FORMATS, SPONSOR_CATEGORIES, isUrl } from '@shared/ytdlp'

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}

export const ALLOW_PRIVATE = process.env['ALLOW_PRIVATE_URLS'] === '1'

function v4Private(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number)
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19))
  )
}

/** Addresses inside the server's own network must never be fetched on a visitor's behalf. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) return v4Private(ip)
  const v = ip.toLowerCase()
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v)
  if (mapped) return v4Private(mapped[1])
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('ff')
}

/** Reject links that point at the server itself or its private network. Search words pass. */
export async function checkTarget(input: string): Promise<void> {
  const text = input.trim()
  if (text.length > 2000) throw new HttpError(400, 'That link is too long')
  // Anything that looks like a link with another scheme is refused rather than searched for.
  if (!isUrl(text)) {
    if (/^[a-z][a-z0-9+.-]*:\S/i.test(text) && !/\s/.test(text)) throw new HttpError(400, 'Only http:// and https:// links are supported')
    return
  }
  let u: URL
  try {
    u = new URL(text)
  } catch {
    throw new HttpError(400, 'That link is not valid')
  }
  if (ALLOW_PRIVATE) return
  if (u.username || u.password) throw new HttpError(400, 'Links with a user name or password are not supported')
  if (u.port && u.port !== '80' && u.port !== '443') throw new HttpError(400, 'Links to unusual ports are not supported')
  let addrs: { address: string }[]
  try {
    addrs = isIP(u.hostname.replace(/^\[|\]$/g, '')) ? [{ address: u.hostname.replace(/^\[|\]$/g, '') }] : await lookup(u.hostname, { all: true })
  } catch {
    throw new HttpError(400, 'That website could not be found')
  }
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new HttpError(400, 'That address cannot be used')
}

const pick = <T>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback)
const bool = (v: unknown) => v === true
const num = (v: unknown, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined)

/**
 * Build a download request from what a visitor sent, keeping only the choices
 * the web service supports. Anything that could change where files go, how
 * the server connects or which programs run is ignored.
 */
export function sanitizeRequest(body: unknown): DownloadRequest {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const url = typeof b.url === 'string' ? b.url.trim() : ''
  if (!isUrl(url) || url.length > 2000) throw new HttpError(400, 'Enter a valid link starting with http:// or https://')
  const mode = pick(b.mode, ['video', 'audio'] as const, 'video')
  const formats = mode === 'video' ? NATIVE_VIDEO_FORMATS : NATIVE_AUDIO_FORMATS
  const langs = typeof b.subtitleLangs === 'string' && /^[\w.*,-]{0,60}$/.test(b.subtitleLangs) ? b.subtitleLangs : 'en.*'
  const thumb = typeof b.thumbnail === 'string' && /^https?:\/\/\S+$/.test(b.thumbnail) && b.thumbnail.length < 2000 ? b.thumbnail : undefined
  return {
    url,
    title: typeof b.title === 'string' ? b.title.slice(0, 300) : undefined,
    thumbnail: thumb,
    mode,
    format: pick(b.format, formats, formats[0]),
    quality: pick(b.quality, QUALITIES.map((q) => q.value), 0),
    fps: pick(b.fps, [0, 24, 30, 60], 0),
    vcodec: pick(b.vcodec, ['auto', 'h264', 'h265', 'vp9', 'av1'] as const, 'h264'),
    audioBitrate: pick(b.audioBitrate, AUDIO_BITRATES.map((x) => x.value), 0),
    subtitles: pick(b.subtitles, ['none', 'embed', 'file'] as const, 'none'),
    subtitleLangs: langs,
    autoSubs: bool(b.autoSubs),
    subFormat: pick(b.subFormat, ['srt', 'vtt', 'ass'] as const, 'srt'),
    embedMetadata: bool(b.embedMetadata),
    embedThumbnail: bool(b.embedThumbnail),
    saveThumbnail: bool(b.saveThumbnail),
    embedChapters: bool(b.embedChapters),
    splitChapters: bool(b.splitChapters),
    saveDescription: bool(b.saveDescription),
    sponsorBlock: pick(b.sponsorBlock, ['off', 'remove', 'mark'] as const, 'off'),
    sponsorCategories: Array.isArray(b.sponsorCategories) ? b.sponsorCategories.filter((c): c is string => SPONSOR_CATEGORIES.some((s) => s.id === c)) : [],
    playlistFolder: false,
    numbering: bool(b.numbering),
    index: num(b.index, 100000),
    liveFromStart: bool(b.liveFromStart),
    waitForLive: bool(b.waitForLive),
    live: pick(b.live, ['live', 'upcoming', 'was_live', 'post_live', undefined] as const, undefined),
    start: num(b.start, 86400),
    end: num(b.end, 86400),
    playlist: false
  }
}

/** A simple per-visitor allowance: `limit` requests per `windowMs`. */
export class RateLimiter {
  private hits = new Map<string, number[]>()
  constructor(
    private limit: number,
    private windowMs: number
  ) {
    setInterval(() => {
      const now = Date.now()
      for (const [k, v] of this.hits) if (!v.some((t) => now - t < this.windowMs)) this.hits.delete(k)
    }, windowMs).unref()
  }
  take(key: string): void {
    const now = Date.now()
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs)
    if (recent.length >= this.limit) throw new HttpError(429, 'Too many requests. Please wait a minute and try again.')
    recent.push(now)
    this.hits.set(key, recent)
  }
}

/** Engine errors shown to visitors, without internal details such as server paths or proxies. */
export function publicError(message: string, dataDir: string): string {
  return message
    .replace(/;?\s*please report this issue on\s+https:\/\/github\.com\/yt-dlp\S*.*$/is, '')
    .replace(/<urlopen error[^>]*>|\(caused by [^)]*\)\)?/gi, '')
    .replace(/Tunnel connection failed[^.;]*|ProxyError\([^)]*\)/gi, 'the site could not be reached')
    .split(dataDir).join('')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/[:;,]$/, '')
}

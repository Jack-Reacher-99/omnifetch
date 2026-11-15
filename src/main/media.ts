import { basename, extname, join } from 'path'
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import type { ConvertOptions, ProbeInfo, Segment, SplitRequest } from '@shared/types'
import { AUDIO_FORMATS, VIDEO_FORMATS, extOf } from '@shared/formats'
import { ffprobePath, requireFfmpeg } from './binaries'
import { lastError, run } from './exec'
import type { JobContext } from './jobs'
import { outputDir } from './settings'

/** A path in `dir` that does not exist yet: "name.ext", "name (1).ext", ... */
export function uniquePath(dir: string, base: string, ext: string): string {
  const clean = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 180) || 'file'
  let p = join(dir, `${clean}.${ext}`)
  for (let i = 1; existsSync(p); i++) p = join(dir, `${clean} (${i}).${ext}`)
  return p
}

export const baseOf = (p: string) => basename(p, extname(p))

function fps(rate?: string): number {
  if (!rate) return 0
  const [a, b] = rate.split('/').map(Number)
  return b ? Math.round((a / b) * 100) / 100 : a || 0
}

export async function probe(path: string): Promise<ProbeInfo> {
  const bin = ffprobePath()
  if (!bin) throw new Error('ffprobe was not found')
  const r = await run(bin, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', '-show_chapters', path])
  if (r.code !== 0) throw new Error(lastError(r.stderr, 'This file could not be read as media'))
  const j = JSON.parse(r.stdout)
  type Stream = Record<string, any>
  const streams: Stream[] = j.streams ?? []
  // Cover art in audio files shows up as a video stream; ignore it.
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const a = streams.find((s) => s.codec_type === 'audio')
  return {
    path,
    name: basename(path),
    size: Number(j.format?.size) || statSync(path).size,
    duration: Number(j.format?.duration) || 0,
    format: String(j.format?.format_long_name ?? j.format?.format_name ?? ''),
    video: v
      ? { codec: v.codec_name, width: v.width, height: v.height, fps: fps(v.avg_frame_rate || v.r_frame_rate) }
      : undefined,
    audio: a ? { codec: a.codec_name, channels: a.channels, sampleRate: Number(a.sample_rate) } : undefined,
    chapters: (j.chapters ?? []).map((c: Stream, i: number) => ({
      title: c.tags?.title ?? `Chapter ${i + 1}`,
      start: Number(c.start_time),
      end: Number(c.end_time)
    }))
  }
}

/** Run ffmpeg reporting progress into [from, to] percent of the job. */
export async function ffmpeg(
  args: string[],
  ctx: JobContext,
  duration = 0,
  from = 0,
  to = 100
): Promise<void> {
  const r = await run(requireFfmpeg(), ['-y', '-hide_banner', '-nostdin', '-progress', 'pipe:1', '-nostats', ...args], {
    signal: ctx.signal,
    onLine: (line, stream) => {
      if (stream !== 'out') return
      const m = /^out_time_(?:us|ms)=(\d+)/.exec(line)
      if (m && duration > 0) {
        const frac = Math.min(1, Number(m[1]) / 1e6 / duration)
        ctx.update({ progress: Math.round((from + frac * (to - from)) * 10) / 10 })
      }
      const s = /^speed=\s*([\d.]+)x/.exec(line)
      if (s) ctx.update({ speed: `${s[1]}x` })
    }
  })
  if (r.code !== 0) throw new Error(lastError(r.stderr, 'FFmpeg failed'))
}

const CRF = { high: 18, balanced: 23, small: 28 }
const even = 'scale=trunc(iw/2)*2:trunc(ih/2)*2'

/** Encoder arguments for a target container. `hasVideo` is whether the source has a video stream. */
export function encodeArgs(target: string, o: ConvertOptions, hasVideo: boolean): string[] {
  const q = o.videoQuality ?? 'balanced'
  const ab = o.audioBitrate ? `${o.audioBitrate}k` : '192k'

  if (AUDIO_FORMATS.includes(target)) {
    const a: Record<string, string[]> = {
      mp3: ['-c:a', 'libmp3lame', '-b:a', ab],
      m4a: ['-c:a', 'aac', '-b:a', ab],
      aac: ['-c:a', 'aac', '-b:a', ab, '-f', 'adts'],
      wav: ['-c:a', 'pcm_s16le'],
      flac: ['-c:a', 'flac'],
      ogg: ['-c:a', 'libvorbis', '-b:a', ab],
      opus: ['-c:a', 'libopus', '-b:a', o.audioBitrate ? `${Math.min(o.audioBitrate, 256)}k` : '160k'],
      wma: ['-c:a', 'wmav2', '-b:a', ab],
      aiff: ['-c:a', 'pcm_s16be'],
      ac3: ['-c:a', 'ac3', '-b:a', ab],
      mka: ['-c:a', 'flac']
    }
    return ['-vn', '-map', '0:a:0', ...a[target]]
  }

  if (target === 'gif') {
    const w = o.height ? `-2:${o.height}` : "'min(480,iw)':-2"
    return [
      '-an',
      '-vf',
      `fps=${o.fps || 12},scale=${w}:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3`
    ]
  }

  const filters: string[] = []
  if (o.height) filters.push(`scale=-2:${o.height}`)
  else filters.push(even)
  const vf = hasVideo ? ['-vf', filters.join(',')] : []
  const rate = o.fps ? ['-r', String(o.fps)] : []
  const audio = (codec: string, extra: string[] = []) => (o.noAudio ? ['-an'] : ['-c:a', codec, '-b:a', ab, ...extra])
  const x264 = ['-c:v', 'libx264', '-preset', 'medium', '-crf', String(CRF[q]), '-pix_fmt', 'yuv420p']
  const maps = ['-map', '0:v:0?', '-map', '0:a:0?']

  switch (target) {
    case 'mp4':
    case 'm4v':
    case 'mov':
      return [...maps, ...vf, ...rate, ...x264, ...audio('aac'), '-movflags', '+faststart']
    case 'mkv':
    case 'ts':
    case 'flv':
      return [...maps, ...vf, ...rate, ...x264, ...audio('aac', target === 'flv' ? ['-ar', '44100'] : [])]
    case '3gp':
      return [...maps, ...vf, ...rate, ...x264, '-profile:v', 'baseline', ...audio('aac', ['-ac', '2'])]
    case 'webm':
      return [
        ...maps, ...vf, ...rate,
        '-c:v', 'libvpx-vp9', '-crf', String(CRF[q] + 9), '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4',
        ...audio('libopus')
      ]
    case 'avi':
      return [...maps, ...vf, ...rate, '-c:v', 'mpeg4', '-q:v', q === 'high' ? '2' : q === 'small' ? '8' : '4', ...audio('libmp3lame')]
    case 'wmv':
      return [...maps, ...vf, ...rate, '-c:v', 'wmv2', '-q:v', q === 'high' ? '2' : q === 'small' ? '8' : '4', ...audio('wmav2')]
    case 'mpg':
      return [...maps, ...vf, ...rate, '-c:v', 'mpeg2video', '-q:v', q === 'high' ? '2' : q === 'small' ? '8' : '4', ...audio('mp2')]
    case 'ogv':
      return [...maps, ...vf, ...rate, '-c:v', 'libtheora', '-q:v', q === 'high' ? '9' : q === 'small' ? '5' : '7', ...audio('libvorbis')]
    default:
      throw new Error(`Unsupported target format: ${target}`)
  }
}

export function isMediaTarget(ext: string): boolean {
  return VIDEO_FORMATS.includes(ext) || AUDIO_FORMATS.includes(ext)
}

/** Convert one media file to `target`. Returns the output path. */
export async function convertMedia(
  input: string,
  target: string,
  opts: ConvertOptions,
  ctx: JobContext,
  dir: string,
  range: [number, number] = [0, 100]
): Promise<string> {
  const info = await probe(input)
  if (AUDIO_FORMATS.includes(target) && !info.audio) throw new Error('This file has no audio track')
  if (VIDEO_FORMATS.includes(target) && !info.video) throw new Error('This file has no video track')
  const out = uniquePath(dir, baseOf(input), target)
  ctx.update({ stage: 'Converting' })
  try {
    await ffmpeg(['-i', input, ...encodeArgs(target, opts, !!info.video), out], ctx, info.duration, range[0], range[1])
  } catch (e) {
    rmSync(out, { force: true })
    throw e
  }
  return out
}

/** Change container without re-encoding when the codecs allow it; otherwise re-encode. */
export async function remuxOrConvert(
  input: string,
  target: string,
  ctx: JobContext,
  dir: string,
  range: [number, number]
): Promise<string> {
  if (['mp4', 'mkv', 'mov', 'm4v', 'ts'].includes(target)) {
    const out = uniquePath(dir, baseOf(input), target)
    try {
      ctx.update({ stage: 'Remuxing' })
      await ffmpeg(['-i', input, '-map', '0:v:0?', '-map', '0:a:0?', '-c', 'copy', out], ctx, 0, range[0], range[1])
      return out
    } catch (e) {
      rmSync(out, { force: true })
      if (ctx.signal.aborted) throw e
    }
  }
  return convertMedia(input, target, { videoQuality: 'high' }, ctx, dir, range)
}

// ------------------------------------------------------------- splitting

function planSegments(req: SplitRequest, info: ProbeInfo): Segment[] {
  const d = info.duration
  if (req.mode === 'segments') {
    const segs = (req.segments ?? [])
      .map((s) => ({ start: Math.max(0, s.start), end: Math.min(d || s.end, s.end) }))
      .filter((s) => s.end - s.start > 0.01)
    if (!segs.length) throw new Error('Add at least one valid segment (end must be after start)')
    return segs
  }
  if (!d) throw new Error('Could not determine the duration of this file')
  if (req.mode === 'chapters') {
    if (!info.chapters.length) throw new Error('This file has no chapters')
    return info.chapters.map((c) => ({ start: c.start, end: c.end }))
  }
  const len = req.mode === 'parts' ? d / Math.max(2, Math.floor(req.parts ?? 2)) : Math.max(1, req.every ?? 60)
  const out: Segment[] = []
  for (let s = 0; s < d - 0.05; s += len) out.push({ start: s, end: Math.min(d, s + len) })
  if (out.length > 2000) throw new Error('That would create more than 2000 files; choose a longer part length')
  return out
}

export async function splitMedia(req: SplitRequest, ctx: JobContext): Promise<string[]> {
  const info = await probe(req.input)
  const segs = planSegments(req, info)
  const ext = extOf(req.input) || 'mkv'
  const base = baseOf(req.input)
  const join_ = req.mode === 'segments' && req.join && segs.length > 1
  const tmp = join_ ? mkdtempSync(join(tmpdir(), 'omnifetch-')) : null
  const dir = outputDir(req.outputDir)
  const canEncode = isMediaTarget(ext)
  const precise = req.precise && canEncode
  const outputs: string[] = []
  const pad = String(segs.length).length

  try {
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i]
      const dur = s.end - s.start
      const n = String(i + 1).padStart(Math.max(2, pad), '0')
      const label = req.mode === 'chapters' ? ` - ${n} ${info.chapters[i].title}` : segs.length > 1 ? ` - part ${n}` : ' - trimmed'
      const out = tmp ? join(tmp, `seg${n}.${ext}`) : uniquePath(dir, base + label, ext)
      const codec = precise
        ? encodeArgs(ext, { videoQuality: 'high', audioBitrate: 256 }, !!info.video)
        : ['-map', '0:v?', '-map', '0:a?', '-c', 'copy', '-avoid_negative_ts', 'make_zero']
      ctx.update({ stage: segs.length > 1 ? `Part ${i + 1} of ${segs.length}` : 'Trimming' })
      const span = (join_ ? 90 : 100) / segs.length
      outputs.push(out) // tracked before running so a canceled or failed part is cleaned up too
      await ffmpeg(
        ['-ss', s.start.toFixed(3), '-i', req.input, '-t', dur.toFixed(3), ...codec, out],
        ctx,
        dur,
        i * span,
        (i + 1) * span
      )
    }
    if (tmp) {
      const list = join(tmp, 'list.txt')
      writeFileSync(list, outputs.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'))
      const out = uniquePath(dir, base + ' - edited', ext)
      ctx.update({ stage: 'Joining' })
      await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out], ctx, 0, 90, 100)
      return [out]
    }
    return outputs
  } catch (e) {
    if (!tmp) for (const p of outputs) rmSync(p, { force: true })
    throw e
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  }
}

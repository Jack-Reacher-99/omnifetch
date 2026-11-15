import type { FileCategory } from './types'

export const VIDEO_FORMATS = ['mp4', 'mkv', 'webm', 'mov', 'avi', 'flv', 'wmv', 'mpg', 'm4v', '3gp', 'ts', 'ogv', 'gif']
export const AUDIO_FORMATS = ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus', 'wma', 'aiff', 'ac3', 'mka']
export const IMAGE_FORMATS = ['jpg', 'png', 'webp', 'avif', 'tiff', 'gif', 'bmp', 'ico']

/** Extra audio format only the downloader offers (Apple Lossless in an .m4a file). */
export const DOWNLOAD_AUDIO_FORMATS = [...AUDIO_FORMATS, 'alac']

export const QUALITIES = [
  { value: 0, label: 'Best available' },
  { value: 4320, label: '8K (4320p)' },
  { value: 2160, label: '4K (2160p)' },
  { value: 1440, label: '2K (1440p)' },
  { value: 1080, label: 'Full HD (1080p)' },
  { value: 720, label: 'HD (720p)' },
  { value: 480, label: '480p' },
  { value: 360, label: '360p' },
  { value: 240, label: '240p' },
  { value: 144, label: '144p' }
]

export const AUDIO_BITRATES = [
  { value: 0, label: 'Best' },
  { value: 320, label: '320 kbps' },
  { value: 256, label: '256 kbps' },
  { value: 192, label: '192 kbps' },
  { value: 128, label: '128 kbps' },
  { value: 96, label: '96 kbps' },
  { value: 64, label: '64 kbps' }
]

const EXT: Record<Exclude<FileCategory, 'unknown'>, string[]> = {
  video: [...VIDEO_FORMATS.filter((f) => f !== 'gif'), 'mpeg', 'mts', 'm2ts', 'vob', 'f4v', 'asf'],
  audio: [...AUDIO_FORMATS, 'aif', 'amr', 'oga', 'weba', 'mp2', 'caf'],
  image: [...IMAGE_FORMATS, 'jpeg', 'tif', 'heic', 'heif', 'svg', 'jfif'],
  document: ['pdf', 'docx', 'doc', 'odt', 'rtf', 'txt', 'md', 'markdown', 'html', 'htm', 'epub'],
  sheet: ['xlsx', 'xls', 'ods', 'csv', 'tsv'],
  slides: ['pptx', 'ppt', 'odp'],
  data: ['json', 'yaml', 'yml']
}

export function extOf(path: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(path)
  return m ? m[1].toLowerCase() : ''
}

export function categoryOf(path: string): FileCategory {
  const ext = extOf(path)
  for (const [cat, list] of Object.entries(EXT)) if (list.includes(ext)) return cat as FileCategory
  return 'unknown'
}

export function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  const ss = (Number.isInteger(s) ? String(s) : s.toFixed(2)).padStart(Number.isInteger(s) ? 2 : 5, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** Parse "90", "1:30", "01:02:03.5" into seconds. Returns NaN when invalid. */
export function parseTime(text: string): number {
  const t = text.trim()
  if (!t) return NaN
  const parts = t.split(':')
  if (parts.length > 3 || parts.some((p) => p === '' || isNaN(Number(p)))) return NaN
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0)
}

export function fmtBytes(n: number): string {
  if (!isFinite(n) || n <= 0) return '0 B'
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${u[i]}`
}

export type JobKind = 'download' | 'convert' | 'split'
export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'canceled'

export interface Job {
  id: string
  kind: JobKind
  title: string
  subtitle?: string
  thumbnail?: string
  status: JobStatus
  /** 0-100, or -1 when indeterminate */
  progress: number
  stage?: string
  speed?: string
  eta?: string
  outputs: string[]
  /** Display names for outputs when they are not plain file paths (Android). */
  outputNames?: string[]
  error?: string
  createdAt: number
  finishedAt?: number
}

export interface Settings {
  outputDir: string
  theme: 'dark' | 'light' | 'system'
  concurrency: number
  filenameTemplate: string
  rateLimit: string
  proxy: string
  cookiesFromBrowser: string
  embedMetadata: boolean
  embedThumbnail: boolean
  sponsorBlock: boolean
  libreOfficePath: string
}

export interface EngineStatus {
  ytdlp: { path: string; version: string } | null
  ffmpeg: string | null
  ffprobe: boolean
  libreoffice: string | null
}

export interface MediaEntry {
  id: string
  title: string
  url: string
  duration?: number
  thumbnail?: string
  uploader?: string
}

export interface MediaInfo {
  url: string
  kind: 'single' | 'playlist'
  title: string
  thumbnail?: string
  duration?: number
  uploader?: string
  site?: string
  heights: number[]
  hasVideo: boolean
  subtitles: string[]
  entries?: MediaEntry[]
}

export interface DownloadRequest {
  url: string
  title?: string
  thumbnail?: string
  mode: 'video' | 'audio'
  /** container / audio format, e.g. mp4, mkv, mp3 */
  format: string
  /** max height (video) e.g. 1080; 0 = best */
  quality: number
  /** audio bitrate kbps; 0 = best */
  audioBitrate: number
  subtitles: 'none' | 'embed' | 'file'
  subtitleLangs: string
  /** optional section, seconds */
  start?: number
  end?: number
  playlist: boolean
  outputDir?: string
}

export interface ProbeInfo {
  path: string
  name: string
  size: number
  duration: number
  format: string
  video?: { codec: string; width: number; height: number; fps: number }
  audio?: { codec: string; channels: number; sampleRate: number }
  chapters: { title: string; start: number; end: number }[]
}

export interface Segment {
  start: number
  end: number
}

export interface SplitRequest {
  input: string
  mode: 'segments' | 'parts' | 'duration' | 'chapters'
  segments?: Segment[]
  /** join the kept segments into one file */
  join?: boolean
  parts?: number
  every?: number
  /** frame-accurate re-encode instead of fast stream copy */
  precise: boolean
  outputDir?: string
}

export type FileCategory = 'video' | 'audio' | 'image' | 'document' | 'sheet' | 'slides' | 'data' | 'unknown'

export interface TargetFormat {
  ext: string
  label: string
  group: string
  /** needs LibreOffice which is not installed */
  unavailable?: boolean
}

export interface FileTargets {
  path: string
  name: string
  size: number
  category: FileCategory
  targets: TargetFormat[]
}

export interface ConvertOptions {
  /** video */
  height?: number
  fps?: number
  videoQuality?: 'high' | 'balanced' | 'small'
  audioBitrate?: number
  noAudio?: boolean
  /** image */
  imageQuality?: number
  imageWidth?: number
  imageHeight?: number
  /** merge all inputs into one PDF (images/PDFs) */
  mergePdf?: boolean
}

export interface ConvertRequest {
  files: string[]
  target: string
  options: ConvertOptions
  outputDir?: string
}

export interface Api {
  settings: { get(): Promise<Settings>; set(patch: Partial<Settings>): Promise<Settings> }
  dialog: {
    pickFiles(opts?: { multiple?: boolean; media?: boolean }): Promise<string[]>
    pickFolder(): Promise<string | null>
  }
  shell: { open(p: string): void; reveal(p: string): void; external(url: string): void }
  engine: { status(): Promise<EngineStatus>; installYtdlp(): Promise<EngineStatus> }
  dl: { info(url: string): Promise<MediaInfo>; start(req: DownloadRequest): Promise<string> }
  media: { probe(p: string): Promise<ProbeInfo>; split(req: SplitRequest): Promise<string> }
  convert: { targets(paths: string[]): Promise<FileTargets[]>; start(req: ConvertRequest): Promise<string[]> }
  jobs: {
    list(): Promise<Job[]>
    cancel(id: string): void
    remove(id: string): void
    clearFinished(): void
    onUpdate(cb: (jobs: Job[]) => void): () => void
  }
  util: { pathForFile(f: File): string; clipboard(): Promise<string>; mediaUrl(p: string): string; platform: string; version: string }
}

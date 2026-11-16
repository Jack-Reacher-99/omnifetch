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
  /** Whether the job can be queued again with jobs.retry. */
  retryable?: boolean
  createdAt: number
  finishedAt?: number
}

/** Per-download choices. The last used set is remembered between sessions. */
export interface DownloadOptions {
  mode: 'video' | 'audio'
  videoFormat: string
  audioFormat: string
  /** max height e.g. 1080; 0 = best */
  quality: number
  /** max frames per second; 0 = any */
  fps: number
  /** video codec: h264 plays everywhere (up to 1080p); auto takes the best picture whatever the codec */
  vcodec: 'auto' | 'h264' | 'h265' | 'vp9' | 'av1'
  /** audio bitrate kbps; 0 = best */
  audioBitrate: number
  subtitles: 'none' | 'embed' | 'file'
  subtitleLangs: string
  /** include auto-generated captions */
  autoSubs: boolean
  subFormat: 'srt' | 'vtt' | 'ass'
  embedMetadata: boolean
  embedThumbnail: boolean
  saveThumbnail: boolean
  embedChapters: boolean
  splitChapters: boolean
  saveDescription: boolean
  sponsorBlock: 'off' | 'remove' | 'mark'
  sponsorCategories: string[]
  /** put playlist items in a folder named after the playlist */
  playlistFolder: boolean
  /** prefix playlist items with their position */
  numbering: boolean
  /** record live streams from their beginning */
  liveFromStart: boolean
}

export interface Settings {
  outputDir: string
  /** a theme id from shared/themes, or "system" to follow the device */
  theme: string
  /** tone down animations */
  reduceMotion: boolean
  /** jump to Activity after starting downloads */
  openActivity: boolean
  concurrency: number
  filenameTemplate: string
  rateLimit: string
  proxy: string
  cookiesFromBrowser: string
  cookiesFile: string
  /** parallel connections per download (1-16) */
  fragments: number
  retries: number
  forceIpv4: boolean
  /** ASCII-only file names without spaces */
  restrictFilenames: boolean
  /** remember finished downloads and skip them next time */
  skipDownloaded: boolean
  /** extra yt-dlp arguments appended to every download */
  extraArgs: string
  /** keep yt-dlp current automatically */
  autoUpdateEngine: boolean
  /** when yt-dlp was last updated (ms since epoch) */
  engineUpdatedAt: number
  /** show a system notification when a job finishes */
  notify: boolean
  /** offer links found on the clipboard */
  clipboardWatch: boolean
  libreOfficePath: string
  downloadOptions: DownloadOptions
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
  /** entries are search results rather than a playlist */
  search?: boolean
}

export interface DownloadRequest extends Omit<DownloadOptions, 'videoFormat' | 'audioFormat'> {
  url: string
  title?: string
  thumbnail?: string
  /** container / audio format for the chosen mode, e.g. mp4, mkv, mp3 */
  format: string
  /** optional section, seconds */
  start?: number
  end?: number
  /** download every item of a playlist link in one job */
  playlist: boolean
  outputDir?: string
  /** folder (inside the output folder) for items of one playlist */
  subfolder?: string
  /** 1-based position inside its playlist, used for numbering */
  index?: number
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
    /** Queue a failed or canceled download again. */
    retry(id: string): void
    onUpdate(cb: (jobs: Job[]) => void): () => void
  }
  util: { pathForFile(f: File): string; clipboard(): Promise<string>; mediaUrl(p: string): string; platform: string; version: string }
}

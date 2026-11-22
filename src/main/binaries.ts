import { app, net } from 'electron'
import { join } from 'path'
import { chmodSync, existsSync, mkdirSync, copyFileSync, renameSync, writeFileSync, unlinkSync } from 'fs'
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import type { EngineStatus } from '@shared/types'
import { run } from './exec'
import { getSettings } from './settings'

const exe = process.platform === 'win32' ? '.exe' : ''

function onPath(name: string): string | null {
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', [name], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    })
    return out.split(/\r?\n/)[0].trim() || null
  } catch {
    return null
  }
}

/** Bundled tools live in resources/bin (packaged) or <repo>/resources/bin (dev). */
function bundled(name: string): string | null {
  for (const dir of [join(process.resourcesPath ?? '', 'bin'), join(app.getAppPath(), 'resources', 'bin')]) {
    const p = join(dir, name + exe)
    if (existsSync(p)) return p
  }
  return null
}

let ffmpegCache: string | null | undefined
export function ffmpegPath(): string | null {
  if (ffmpegCache !== undefined) return ffmpegCache
  // The bundled Linux build cannot read MPEG-TS (live streams, .ts files) on some machines,
  // so an installed FFmpeg is preferred there. Other systems use the bundled one.
  if (process.platform === 'linux') return (ffmpegCache = onPath('ffmpeg') ?? bundled('ffmpeg'))
  return (ffmpegCache = bundled('ffmpeg') ?? onPath('ffmpeg'))
}

let ffprobeCache: string | null | undefined
export function ffprobePath(): string | null {
  if (ffprobeCache !== undefined) return ffprobeCache
  return (ffprobeCache = bundled('ffprobe') ?? onPath('ffprobe'))
}

export function requireFfmpeg(): string {
  const p = ffmpegPath()
  if (!p) throw new Error('FFmpeg was not found. Reinstall OmniFetch or install FFmpeg.')
  return p
}

// ---------------------------------------------------------------- yt-dlp

const ytdlpName = 'yt-dlp' + exe
const userBin = () => join(app.getPath('userData'), 'bin')
const userYtdlp = () => join(userBin(), ytdlpName)

function ytdlpAsset(): string {
  if (process.platform === 'win32') return process.arch === 'arm64' ? 'yt-dlp_arm64.exe' : 'yt-dlp.exe'
  if (process.platform === 'darwin') return 'yt-dlp_macos'
  return process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux'
}

/** The user-writable copy wins (it can be updated in place); a bundled copy seeds it. */
export function ytdlpPath(): string | null {
  if (existsSync(userYtdlp())) return userYtdlp()
  const src = bundled('yt-dlp')
  {
    if (src) {
      try {
        mkdirSync(userBin(), { recursive: true })
        copyFileSync(src, userYtdlp())
        if (!exe) chmodSync(userYtdlp(), 0o755)
        return userYtdlp()
      } catch {
        return src
      }
    }
  }
  return onPath('yt-dlp')
}

export function requireYtdlp(): string {
  const p = ytdlpPath()
  if (!p) throw new Error('The download engine (yt-dlp) is not installed yet. Open Settings → Engines to install it.')
  return p
}

/**
 * Download the newest official yt-dlp build into the user data folder,
 * verifying it against the release's published SHA-256 checksums.
 */
export async function installYtdlp(): Promise<void> {
  const base = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/'
  const asset = ytdlpAsset()
  const [bin, sums] = await Promise.all([net.fetch(base + asset), net.fetch(base + 'SHA2-256SUMS')])
  if (!bin.ok || !sums.ok) throw new Error(`Could not download yt-dlp (HTTP ${bin.status})`)
  const data = Buffer.from(await bin.arrayBuffer())
  const expected = (await sums.text())
    .split(/\r?\n/)
    .map((l) => l.trim().split(/\s+/))
    .find((parts) => parts[1] === asset)?.[0]
  const actual = createHash('sha256').update(data).digest('hex')
  if (!expected || expected.toLowerCase() !== actual) throw new Error('yt-dlp download failed its checksum check')
  mkdirSync(userBin(), { recursive: true })
  const tmp = userYtdlp() + '.new'
  writeFileSync(tmp, data)
  if (!exe) chmodSync(tmp, 0o755)
  try {
    if (existsSync(userYtdlp())) unlinkSync(userYtdlp())
  } catch {
    /* in use; rename below will report */
  }
  renameSync(tmp, userYtdlp())
}

// ---------------------------------------------------------- LibreOffice

export function libreOfficePath(): string | null {
  const custom = getSettings().libreOfficePath
  if (custom && existsSync(custom)) return custom
  const candidates =
    process.platform === 'win32'
      ? [
          join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'LibreOffice', 'program', 'soffice.exe'),
          join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'LibreOffice', 'program', 'soffice.exe')
        ]
      : process.platform === 'darwin'
        ? ['/Applications/LibreOffice.app/Contents/MacOS/soffice']
        : ['/usr/bin/soffice', '/usr/local/bin/soffice', '/snap/bin/libreoffice', '/opt/libreoffice/program/soffice']
  return candidates.find((c) => existsSync(c)) ?? onPath('soffice') ?? onPath('libreoffice')
}

export async function engineStatus(): Promise<EngineStatus> {
  const y = ytdlpPath()
  let ytdlp: EngineStatus['ytdlp'] = null
  if (y) {
    try {
      const r = await run(y, ['--version'])
      if (r.code === 0) ytdlp = { path: y, version: r.stdout.trim() }
    } catch {
      /* broken binary */
    }
  }
  let ffmpeg: string | null = null
  const f = ffmpegPath()
  if (f) {
    try {
      const r = await run(f, ['-version'])
      ffmpeg = r.stdout.match(/ffmpeg version (\S+)/)?.[1] ?? 'installed'
    } catch {
      /* broken binary */
    }
  }
  return { ytdlp, ffmpeg, ffprobe: !!ffprobePath(), libreoffice: libreOfficePath() }
}

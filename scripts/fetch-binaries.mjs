// Collects the command-line engines the app ships with into resources/bin:
//   ffmpeg  (from the ffmpeg-static package)
//   ffprobe (from the ffprobe-static package)
//   yt-dlp  (official release, checksum-verified)   -- skip with --no-ytdlp
import { createRequire } from 'module'
import { createHash } from 'crypto'
import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const require = createRequire(import.meta.url)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const bin = join(root, 'resources', 'bin')
const exe = process.platform === 'win32' ? '.exe' : ''
mkdirSync(bin, { recursive: true })

const put = (src, name) => {
  const dest = join(bin, name + exe)
  copyFileSync(src, dest)
  if (!exe) chmodSync(dest, 0o755)
  console.log('✓', name)
}

put(require('ffmpeg-static'), 'ffmpeg')
put(require('ffprobe-static').path, 'ffprobe')

if (!process.argv.includes('--no-ytdlp')) {
  const asset =
    process.platform === 'win32'
      ? process.arch === 'arm64' ? 'yt-dlp_arm64.exe' : 'yt-dlp.exe'
      : process.platform === 'darwin'
        ? 'yt-dlp_macos'
        : process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux'
  const base = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/'
  const [b, s] = await Promise.all([fetch(base + asset), fetch(base + 'SHA2-256SUMS')])
  if (!b.ok || !s.ok) throw new Error(`yt-dlp download failed: HTTP ${b.status}/${s.status}`)
  const data = Buffer.from(await b.arrayBuffer())
  const want = (await s.text()).split(/\r?\n/).map((l) => l.trim().split(/\s+/)).find((p) => p[1] === asset)?.[0]
  const got = createHash('sha256').update(data).digest('hex')
  if (!want || want.toLowerCase() !== got) throw new Error('yt-dlp checksum mismatch')
  const dest = join(bin, 'yt-dlp' + exe)
  writeFileSync(dest, data)
  if (!exe) chmodSync(dest, 0o755)
  console.log('✓ yt-dlp (sha256 verified)')
}

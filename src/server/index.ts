// OmniFetch web service: the homepage, the web app, and the download API.
import { createServer, IncomingMessage, ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, statSync, statfsSync } from 'node:fs'
import { extname, normalize, resolve, sep } from 'node:path'
import { infoArgs, lastError, parseInfo } from '@shared/ytdlp'
import { run } from '../main/exec'
import { ALLOW_PRIVATE, HttpError, RateLimiter, checkTarget, publicError, sanitizeRequest } from './guard'
import { startEgressProxy } from './egress'
import { JobQueue, ServerConfig } from './jobs'

const env = process.env
const config: ServerConfig = {
  dataDir: resolve(env['DATA_DIR'] ?? 'server-data'),
  ytdlp: env['YTDLP_PATH'] ?? 'yt-dlp',
  ffmpegDir: env['FFMPEG_LOCATION'] || undefined,
  cookiesFile: env['COOKIES_FILE'] || undefined,
  proxy: env['OUTBOUND_PROXY'] ?? '',
  forceIpv4: env['FORCE_IPV4'] === '1',
  concurrency: Number(env['MAX_JOBS'] ?? 4),
  perVisitor: Number(env['MAX_JOBS_PER_VISITOR'] ?? 10),
  maxFileSize: env['MAX_FILE_SIZE'] ?? '2G',
  liveMinutes: Number(env['LIVE_MINUTES'] ?? 60),
  jobMinutes: Number(env['JOB_MINUTES'] ?? 180),
  keepMinutes: Number(env['KEEP_MINUTES'] ?? 60)
}
const PORT = Number(env['PORT'] ?? 8080)
const PUBLIC = resolve(env['PUBLIC_DIR'] ?? 'dist-web')
const REPO = env['GITHUB_REPO'] ?? 'Jack-Reacher-99/omnifetch'
const CONTACT = env['CONTACT_EMAIL'] ?? ''
const MIN_FREE_BYTES = Number(env['MIN_FREE_GB'] ?? 3) * 1024 ** 3
const TRUST_PROXY = env['TRUST_PROXY'] !== '0'

mkdirSync(config.dataDir, { recursive: true })
// All engine traffic goes through a local proxy that refuses internal addresses,
// unless the owner set their own outbound proxy or allows private links (development).
if (!config.proxy && !ALLOW_PRIVATE) {
  config.proxy = await startEgressProxy()
  console.log(`Engine traffic filtered through ${config.proxy}`)
}
const queue = new JobQueue(config)
const infoLimit = new RateLimiter(30, 60_000)
const jobLimit = new RateLimiter(40, 10 * 60_000)

// ------------------------------------------------------------------ helpers

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.ts': 'video/mp2t', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.opus': 'audio/ogg', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.wav': 'audio/wav', '.aac': 'audio/aac',
  '.srt': 'text/plain; charset=utf-8', '.vtt': 'text/vtt; charset=utf-8', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.description': 'text/plain; charset=utf-8'
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const text = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers })
  res.end(text)
}

function clientIp(req: IncomingMessage): string {
  const fwd = TRUST_PROXY ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : ''
  return fwd || req.socket.remoteAddress || 'unknown'
}

/** Each browser gets a random id in a cookie; jobs and files are only visible to it. */
function visitor(req: IncomingMessage, res: ServerResponse): string {
  const m = /(?:^|;\s*)ofid=([a-f0-9]{48})/.exec(req.headers.cookie ?? '')
  if (m) return m[1]
  const id = randomBytes(24).toString('hex')
  const secure = (req.headers['x-forwarded-proto'] ?? '') === 'https' ? '; Secure' : ''
  res.setHeader('set-cookie', `ofid=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`)
  return id
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > 64 * 1024) throw new HttpError(413, 'Request too large')
    chunks.push(chunk as Buffer)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
  } catch {
    throw new HttpError(400, 'Invalid request')
  }
}

/** Stream a file with support for seeking (HTTP ranges). */
function sendFile(req: IncomingMessage, res: ServerResponse, path: string, headers: Record<string, string>) {
  const size = statSync(path).size
  const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
  const base = { 'content-type': type, 'accept-ranges': 'bytes', ...headers }
  const m = /bytes=(\d*)-(\d*)/.exec(String(req.headers.range ?? ''))
  if (!m) {
    res.writeHead(200, { ...base, 'content-length': String(size) })
    if (req.method === 'HEAD') return res.end()
    return createReadStream(path).pipe(res)
  }
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  if (start > end || start >= size) {
    res.writeHead(416, { 'content-range': `bytes */${size}` })
    return res.end()
  }
  res.writeHead(206, { ...base, 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${size}` })
  if (req.method === 'HEAD') return res.end()
  createReadStream(path, { start, end }).pipe(res)
}

const disposition = (kind: 'inline' | 'attachment', name: string) =>
  `${kind}; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`

function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string) {
  let file: string
  if (pathname === '/' || pathname === '/terms') file = 'landing.html'
  else if (pathname === '/app' || pathname.startsWith('/app/')) file = 'index.html'
  else file = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '')
  const full = resolve(PUBLIC, file)
  if (!full.startsWith(PUBLIC + sep) || !existsSync(full) || !statSync(full).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain' })
    return res.end('Not found')
  }
  const cache = full.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'
  sendFile(req, res, full, { 'cache-control': cache })
}

// --------------------------------------------------------------- releases

let releaseCache: { at: number; data: unknown } | null = null
async function latestRelease(): Promise<unknown> {
  if (releaseCache && Date.now() - releaseCache.at < 10 * 60_000) return releaseCache.data
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'omnifetch-web' },
    signal: AbortSignal.timeout(10_000)
  })
  if (!r.ok) throw new HttpError(502, 'Could not reach GitHub')
  const j = (await r.json()) as { tag_name: string; name: string; published_at: string; html_url: string; assets: { name: string; browser_download_url: string; size: number }[] }
  const data = {
    tag: j.tag_name,
    name: j.name || j.tag_name,
    publishedAt: j.published_at,
    page: j.html_url,
    assets: j.assets.map((a) => ({ name: a.name, url: a.browser_download_url, size: a.size }))
  }
  releaseCache = { at: Date.now(), data }
  return data
}

let engineVersion = ''
async function version(): Promise<string> {
  if (engineVersion) return engineVersion
  const r = await run(config.ytdlp, ['--version'])
  engineVersion = r.stdout.trim()
  return engineVersion
}

// -------------------------------------------------------------------- api

async function api(req: IncomingMessage, res: ServerResponse, path: string) {
  const client = visitor(req, res)
  const ip = clientIp(req)
  const method = req.method ?? 'GET'
  let m: RegExpExecArray | null

  if (path === '/api/status' && method === 'GET') {
    let ytdlp = null
    try {
      ytdlp = { path: 'server', version: await version() }
    } catch {
      /* engine missing */
    }
    return send(res, 200, {
      ytdlp,
      ffmpeg: 'server',
      ffprobe: true,
      libreoffice: null,
      limits: { maxFileSize: config.maxFileSize, keepMinutes: config.keepMinutes, liveMinutes: config.liveMinutes },
      contact: CONTACT,
      repo: REPO
    })
  }
  if (path === '/api/releases' && method === 'GET') return send(res, 200, await latestRelease())

  if (path === '/api/info' && method === 'POST') {
    infoLimit.take(ip)
    const body = (await readJson(req)) as { url?: unknown }
    const input = typeof body.url === 'string' ? body.url.trim() : ''
    if (!input) throw new HttpError(400, 'Paste a link or type something to search for')
    await checkTarget(input)
    const r = await run(config.ytdlp, [...queue.common(), ...infoArgs(input)], { signal: AbortSignal.timeout(90_000) })
    if (r.code !== 0) throw new HttpError(422, publicError(lastError(r.stderr, 'Could not read this link'), config.dataDir))
    return send(res, 200, parseInfo(JSON.parse(r.stdout), input))
  }

  if (path === '/api/jobs' && method === 'GET') return send(res, 200, queue.list(client))
  if (path === '/api/jobs' && method === 'POST') {
    jobLimit.take(ip)
    const request = sanitizeRequest(await readJson(req))
    await checkTarget(request.url)
    try {
      if (statfsSync(config.dataDir).bavail * statfsSync(config.dataDir).bsize < MIN_FREE_BYTES) throw new HttpError(503, 'The server is busy. Please try again later.')
    } catch (e) {
      if (e instanceof HttpError) throw e
    }
    return send(res, 200, { id: queue.add(client, request) })
  }
  if (path === '/api/jobs/clear' && method === 'POST') {
    queue.clearFinished(client)
    return send(res, 200, { ok: true })
  }
  if ((m = /^\/api\/jobs\/([\w-]{36})\/(cancel|stop|retry)$/.exec(path)) && method === 'POST') {
    const [, id, action] = m
    if (action === 'cancel') queue.cancel(client, id)
    if (action === 'stop') queue.stop(client, id)
    if (action === 'retry') return send(res, 200, { id: queue.retry(client, id) })
    return send(res, 200, { ok: true })
  }
  if ((m = /^\/api\/jobs\/([\w-]{36})$/.exec(path)) && method === 'DELETE') {
    queue.remove(client, m[1])
    return send(res, 200, { ok: true })
  }

  if ((m = /^\/api\/files\/([\w-]{36})\/(\d+)$/.exec(path)) && (method === 'GET' || method === 'HEAD')) {
    const f = queue.file(client, m[1], Number(m[2]))
    const dl = new URL(req.url ?? '', 'http://x').searchParams.has('dl')
    return sendFile(req, res, f.path, { 'cache-control': 'private, no-store', 'content-disposition': disposition(dl ? 'attachment' : 'inline', f.name) })
  }

  if (path === '/api/events' && method === 'GET') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' })
    const push = () => res.write(`data: ${JSON.stringify(queue.list(client))}\n\n`)
    push()
    let timer: NodeJS.Timeout | null = null
    const off = queue.onChange((who) => {
      if (who !== client || timer) return
      timer = setTimeout(() => {
        timer = null
        push()
      }, 200)
    })
    const beat = setInterval(() => res.write(': ping\n\n'), 25_000)
    req.on('close', () => {
      off()
      clearInterval(beat)
      if (timer) clearTimeout(timer)
    })
    return
  }
  throw new HttpError(404, 'Not found')
}

// ----------------------------------------------------------------- server

const server = createServer(async (req, res) => {
  res.setHeader('x-content-type-options', 'nosniff')
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin')
  res.setHeader('x-frame-options', 'DENY')
  const path = new URL(req.url ?? '/', 'http://x').pathname
  try {
    if (path.startsWith('/api/')) {
      // Requests that change something must come from this site's own pages.
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const origin = req.headers.origin
        const host = req.headers['x-forwarded-host'] ?? req.headers.host
        if (origin && new URL(origin).host !== host) throw new HttpError(403, 'Forbidden')
      }
      return await api(req, res, path)
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed')
    if (path === '/healthz') return send(res, 200, { ok: true, ...queue.stats() })
    serveStatic(req, res, path)
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500
    if (status === 500) console.error(e)
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'Something went wrong. Please try again.' : (e as Error).message })
    else res.end()
  }
})

server.listen(PORT, () => console.log(`OmniFetch web on :${PORT} (files kept ${config.keepMinutes} min, max ${config.maxFileSize})`))
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => process.exit(0)))


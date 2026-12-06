import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertTriangle, ArrowDownToLine, ChevronDown, ClipboardPaste, Clock, FileText, FolderOpen, Link2, ListVideo, Loader2, Music,
  KeyRound, RotateCw, Search, Sparkles, Trash2, User, Video, X, Zap
} from 'lucide-react'
import type { DownloadOptions, DownloadRequest, LiveState, MediaInfo } from '@shared/types'
import { signInHint, siteForUrl } from '@shared/accounts'
import { AUDIO_BITRATES, DOWNLOAD_AUDIO_FORMATS, QUALITIES, VIDEO_FORMATS, fmtTime, parseTime } from '@shared/formats'
import { NATIVE_AUDIO_FORMATS, NATIVE_VIDEO_FORMATS, SPONSOR_CATEGORIES, isUrl, liveLabel } from '@shared/ytdlp'
import { errText, isLite, isMobile, isWeb, useStore } from '../store'
import { Accordion, EASE, Field, Pill, Reveal, Segmented } from '../components/ui'
import { JobRow } from '../components/JobRow'

const VIDEO_DL = VIDEO_FORMATS.filter((f) => f !== 'gif')
const SITES = ['YouTube', 'Facebook', 'Instagram', 'TikTok', 'X / Twitter', 'Vimeo', 'SoundCloud', 'Twitch', 'Reddit', 'Dailymotion', 'Pinterest', 'Bilibili', 'LinkedIn', 'Bandcamp', 'Rumble', 'Tumblr']
const SHOW_STEP = 100

interface Item { id: string; url: string; title: string; duration?: number; thumbnail?: string; uploader?: string; live?: LiveState; ageLimit?: number }
/** One thing the user added: a link, a playlist, or a search. */
interface Source {
  key: string
  input: string
  status: 'loading' | 'ready' | 'error'
  error?: string
  info?: MediaInfo
  items: Item[]
  open: boolean
}

const PRESETS: { label: string; icon: typeof Video; set: Partial<DownloadOptions> }[] = [
  { label: 'Plays everywhere', icon: Sparkles, set: { mode: 'video', videoFormat: 'mp4', vcodec: 'h264', quality: 1080, fps: 0 } },
  { label: 'Maximum quality', icon: Zap, set: { mode: 'video', videoFormat: 'mkv', vcodec: 'auto', quality: 0, fps: 0 } },
  { label: 'Small 720p', icon: Video, set: { mode: 'video', videoFormat: 'mp4', vcodec: 'h264', quality: 720, fps: 30 } },
  { label: 'MP3 320', icon: Music, set: { mode: 'audio', audioFormat: 'mp3', audioBitrate: 320 } },
  { label: 'Best audio', icon: Music, set: { mode: 'audio', audioFormat: 'm4a', audioBitrate: 0 } }
]

/** Links in the text, or the whole text as one search when it has none. */
function parseInput(text: string): string[] {
  const links = [...new Set(text.split(/\s+/).filter(isUrl))]
  if (links.length) return links
  const q = text.trim().replace(/\s+/g, ' ')
  return q ? [q] : []
}

function toItems(info: MediaInfo): Item[] {
  if (info.entries) return info.entries
  return [{ id: '0', url: info.url, title: info.title, duration: info.duration, thumbnail: info.thumbnail, uploader: info.uploader, live: info.live, ageLimit: info.ageLimit }]
}

/** Live and age badges for a list item. */
function Badges({ item, startsAt }: { item: Item; startsAt?: number }) {
  const live = liveLabel(item.live, startsAt)
  return (
    <>
      {live && (
        <span className={`chip !border-edge ${item.live === 'live' ? '!bg-bad !text-panel' : item.live === 'upcoming' ? '!bg-accent2 !text-black' : ''}`}>
          {item.live === 'live' && <span className="led blink" style={{ background: 'rgb(var(--panel))', boxShadow: 'none' }} />}
          {live}
        </span>
      )}
      {(item.ageLimit ?? 0) >= 18 && <span className="chip !border-edge !bg-ink !text-bg">18+</span>}
    </>
  )
}

export default function Download() {
  const { engine, jobs, settings, go, toast, refreshEngine, shared, clip, saveSettings, ask, signInFor } = useStore()
  const mobile = isMobile()
  const web = isWeb()
  const videoFormats = isLite() ? NATIVE_VIDEO_FORMATS : VIDEO_DL
  const audioFormats = isLite() ? NATIVE_AUDIO_FORMATS : DOWNLOAD_AUDIO_FORMATS

  const [text, setText] = useState('')
  const [sources, setSources] = useState<Source[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [shown, setShown] = useState<Record<string, number>>({})
  const [filter, setFilter] = useState('')
  const [installing, setInstalling] = useState(false)
  const [advanced, setAdvanced] = useState(false)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [folder, setFolder] = useState('')
  const [opts, setOpts] = useState<DownloadOptions>(settings!.downloadOptions)
  const fileInput = useRef<HTMLInputElement>(null)
  const sourcesRef = useRef(sources)
  sourcesRef.current = sources

  // Remember the chosen options for next time.
  const firstRun = useRef(true)
  const ownSave = useRef('')
  useEffect(() => {
    if (firstRun.current) return void (firstRun.current = false)
    const t = setTimeout(() => {
      ownSave.current = JSON.stringify(opts)
      void saveSettings({ downloadOptions: opts })
    }, 500)
    return () => clearTimeout(t)
  }, [opts, saveSettings])
  // Pick up a reset made on the Settings page.
  const savedOpts = JSON.stringify(settings!.downloadOptions)
  useEffect(() => {
    if (savedOpts === ownSave.current) return
    setOpts((o) => (JSON.stringify(o) === savedOpts ? o : (JSON.parse(savedOpts) as DownloadOptions)))
  }, [savedOpts])
  const set = (patch: Partial<DownloadOptions>) => setOpts((o) => ({ ...o, ...patch }))

  // Formats this device cannot produce fall back to a safe one.
  useEffect(() => {
    if (!videoFormats.includes(opts.videoFormat)) set({ videoFormat: 'mp4' })
    if (!audioFormats.includes(opts.audioFormat)) set({ audioFormat: 'mp3' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const patchSource = (key: string, patch: Partial<Source>) => setSources((list) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)))

  async function resolve(src: Source) {
    patchSource(src.key, { status: 'loading', error: undefined })
    try {
      const info = await window.api.dl.info(src.input)
      if (!sourcesRef.current.some((s) => s.key === src.key)) return
      const items = toItems(info)
      patchSource(src.key, { status: 'ready', info, items })
      // Search results start unticked: the user picks which ones they meant.
      if (!info.search) setPicked((p) => new Set([...p, ...items.map((i) => `${src.key}:${i.id}`)]))
    } catch (e) {
      patchSource(src.key, { status: 'error', error: errText(e) })
    }
  }

  function add(raw: string) {
    const inputs = parseInput(raw).filter((i) => !sourcesRef.current.some((s) => s.input === i))
    if (!inputs.length) return
    const fresh: Source[] = inputs.map((input, n) => ({ key: `${Date.now().toString(36)}${n}`, input, status: 'loading', items: [], open: true }))
    setSources((list) => [...list, ...fresh])
    setText('')
    // A few at a time, so a long list of links does not launch dozens of lookups at once.
    const queue = [...fresh]
    const worker = async () => {
      for (let s = queue.shift(); s; s = queue.shift()) await resolve(s)
    }
    for (let i = 0; i < Math.min(3, fresh.length); i++) void worker()
  }

  function remove(key: string) {
    setSources((list) => list.filter((s) => s.key !== key))
    setPicked((p) => new Set([...p].filter((k) => !k.startsWith(key + ':'))))
  }

  /** Skip the lookup and let the download engine try the link as it is. */
  function forceAdd(src: Source) {
    patchSource(src.key, { status: 'ready', items: [{ id: '0', url: src.input, title: src.input }] })
    setPicked((p) => new Set(p).add(`${src.key}:0`))
  }

  // A link pasted on the homepage arrives as /app?add=… (web version).
  useEffect(() => {
    if (!web) return
    const q = new URLSearchParams(location.search).get('add')
    if (!q) return
    history.replaceState(null, '', '/app')
    add(q)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Links shared from another app (Android) or noticed on the clipboard are added straight away.
  useEffect(() => {
    if (!shared) return
    useStore.setState({ shared: null })
    const links = shared.split(/\s+/).filter(isUrl)
    if (links.length) add(links.join('\n'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared])

  async function paste() {
    const clipText = (await window.api.util.clipboard()).trim()
    if (!clipText) return toast('The clipboard is empty')
    add(clipText)
  }

  async function install() {
    setInstalling(true)
    try {
      await window.api.engine.installYtdlp()
      await saveSettings({ engineUpdatedAt: Date.now() })
      await refreshEngine()
      toast('Download engine installed', 'ok')
    } catch (e) {
      toast(errText(e), 'bad')
    } finally {
      setInstalling(false)
    }
  }

  const chosen = useMemo(
    () => sources.flatMap((s) => s.items.map((item, i) => ({ s, item, i })).filter(({ item }) => picked.has(`${s.key}:${item.id}`))),
    [sources, picked]
  )
  const totalItems = sources.reduce((n, s) => n + s.items.length, 0)
  const totalTime = chosen.reduce((n, c) => n + (c.item.duration ?? 0), 0)
  const loading = sources.some((s) => s.status === 'loading')
  const single = sources.length === 1 && sources[0].info?.kind === 'single' ? sources[0].info : null
  const audioOnly = !!single && !single.hasVideo
  const mode = audioOnly ? 'audio' : opts.mode
  const format = mode === 'video' ? opts.videoFormat : opts.audioFormat
  const hasPlaylist = sources.some((s) => s.info?.kind === 'playlist' && !s.info.search)
  const hasLive = chosen.some(({ item }) => item.live === 'live' || item.live === 'upcoming')
  const adult = chosen.filter(({ item }) => (item.ageLimit ?? 0) >= 18)
  const recent = jobs.filter((j) => j.kind === 'download').slice(-4).reverse()
  const q = filter.trim().toLowerCase()

  const qualities = useMemo(() => {
    if (!single?.heights.length) return QUALITIES
    const max = single.heights[0]
    return QUALITIES.filter((x) => x.value === 0 || x.value <= max || single.heights.includes(x.value))
  }, [single])

  async function download() {
    const s = start.trim() ? parseTime(start) : undefined
    const e = end.trim() ? parseTime(end) : undefined
    if ((s !== undefined && isNaN(s)) || (e !== undefined && isNaN(e))) return toast('Trim times must look like 1:30 or 0:01:30', 'bad')
    if (s !== undefined && e !== undefined && e <= s) return toast('Trim end must be after the start', 'bad')
    if (!chosen.length) return toast('Tick at least one item to download', 'bad')
    // Age-restricted videos: the user confirms they are an adult, once or for good.
    if (adult.length && !settings?.allowAdult) {
      const choice = await ask({
        title: 'Age-restricted content',
        body: `${adult.length === 1 ? 'This video is' : `${adult.length} of these videos are`} marked 18+ by the site.\n\nOnly continue if you are 18 or older and it is legal to watch where you live.`,
        actions: [
          { id: 'always', label: 'I’m 18+, don’t ask again' },
          { id: 'once', label: 'I’m 18 or older', primary: true }
        ]
      })
      if (!choice) return
      if (choice === 'always') await saveSettings({ allowAdult: true })
    }
    const { videoFormat: _v, audioFormat: _a, ...rest } = opts
    try {
      for (const { s: src, item, i } of chosen) {
        const list = src.info?.kind === 'playlist' && !src.info.search
        const req: DownloadRequest = {
          ...rest,
          mode,
          format,
          subtitles: mode === 'video' ? opts.subtitles : 'none',
          url: item.url,
          title: item.title,
          thumbnail: item.thumbnail,
          start: chosen.length === 1 && !item.live ? s : undefined,
          end: chosen.length === 1 ? e : undefined,
          playlist: false,
          outputDir: folder || undefined,
          subfolder: list && opts.playlistFolder ? src.info!.title : undefined,
          index: list ? i + 1 : undefined,
          live: item.live
        }
        await window.api.dl.start(req)
      }
      toast(chosen.length > 1 ? `${chosen.length} downloads added to the queue` : 'Download started', 'ok')
      setSources([])
      setPicked(new Set())
      setStart('')
      setEnd('')
      if (chosen.length > 3 || settings?.openActivity) go('activity')
    } catch (err) {
      toast(errText(err), 'bad')
    }
  }

  const toggle = (k: string) => setPicked((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n })
  const setAll = (src: Source, on: boolean) => setPicked((p) => { const n = new Set(p); src.items.forEach((i) => (on ? n.add(`${src.key}:${i.id}`) : n.delete(`${src.key}:${i.id}`))); return n })

  return (
    <div>
      {/* ---------------------------------------------------------- hero */}
      <Reveal>
        <p className="mb-2 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-mute"><span className={`led ${loading ? 'on blink' : 'on'}`} /> {loading ? 'Reading links' : 'Insert link'}</p>
        <h1 className="text-5xl font-extrabold leading-[0.95] md:text-7xl">
          Grab <span className="relative inline-block text-accent">anything<motion.span className="absolute -bottom-1 left-0 h-2 rounded-full bg-accent2" initial={{ width: 0 }} animate={{ width: '100%' }} transition={{ delay: 0.35, duration: 0.5, ease: EASE }} /></span>.
        </h1>
        <p className="mt-4 max-w-xl text-[15px] font-medium text-mute">
          Paste one link or a whole list, drop in a playlist, or just type what you are looking for.
        </p>
      </Reveal>

      <AnimatePresence>
        {engine && !engine.ytdlp && web && (
          <Reveal className="card mt-5 flex items-center gap-3 !border-accent/50 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-accent3" />
            <div className="flex-1">
              <p className="font-semibold">The download service is not reachable right now</p>
              <p className="text-xs text-mute">Please try again in a moment, or use the OmniFetch app.</p>
            </div>
          </Reveal>
        )}
        {engine && !engine.ytdlp && !web && (
          <Reveal className="card mt-5 flex items-center gap-3 !border-accent/50 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-accent3" />
            <div className="flex-1">
              <p className="font-semibold">The download engine isn’t installed yet</p>
              <p className="text-xs text-mute">One-time setup, about 35 MB (yt-dlp, open source).</p>
            </div>
            <button className="btn-primary" disabled={installing} onClick={install}>
              {installing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowDownToLine className="h-4 w-4" />} Install
            </button>
          </Reveal>
        )}
      </AnimatePresence>

      <Reveal i={1} className={`halo card mt-6 p-2 ${loading ? 'is-busy' : ''}`}>
        <div className="flex flex-wrap items-start gap-2">
          <div className="relative min-w-full flex-1 md:min-w-0">
            <Link2 className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-mute" />
            <textarea
              value={text}
              rows={Math.min(6, Math.max(1, text.split('\n').length))}
              spellCheck={false}
              placeholder={mobile ? "Paste links or search…" : "Paste links (one per line) or type a search…"}
              aria-label="Links or search words"
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                const v = e.clipboardData.getData('text')
                if (!text.trim() && v.split(/\s+/).some(isUrl)) {
                  e.preventDefault()
                  add(v)
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  add(text)
                }
              }}
              className="w-full resize-none rounded-xl bg-transparent py-3 pl-11 pr-3 font-mono text-[14px] font-medium leading-6 text-ink outline-none placeholder:text-mute/70"
            />
          </div>
          <button className="btn-soft !h-12 flex-1 !rounded-2xl md:flex-none" onClick={paste}><ClipboardPaste className="h-4 w-4" /> Paste</button>
          <button className="btn-soft !h-12 !rounded-2xl !px-3.5" title="Import links from a text file" aria-label="Import links from a text file" onClick={() => fileInput.current?.click()}>
            <FileText className="h-4 w-4" />
          </button>
          <button className="btn-primary !h-12 flex-1 !rounded-2xl !px-6 md:flex-none" disabled={!text.trim()} onClick={() => add(text)}>
            {isUrl(text.trim().split(/\s+/)[0] ?? '') || !text.trim() ? <ArrowDownToLine className="h-4 w-4" /> : <Search className="h-4 w-4" />}
            {text.trim() && !text.split(/\s+/).some(isUrl) ? 'Search' : 'Add'}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".txt,.csv,.md,text/plain"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              const links = (await f.text()).split(/\s+/).filter(isUrl)
              if (!links.length) return toast('No links found in that file', 'bad')
              add(links.join('\n'))
              toast(`${links.length} links imported`, 'ok')
            }}
          />
        </div>
      </Reveal>

      <AnimatePresence>
        {clip && !sources.some((s) => s.input === clip) && (
          <Reveal className="mt-3 flex items-center gap-2 text-sm">
            <span className="chip max-w-[70%] !py-1"><ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-accent" /><span className="truncate">Copied link: {clip}</span></span>
            <button className="btn-soft !h-8 !px-3 text-xs" onClick={() => { add(clip); useStore.setState({ clip: null }) }}>Add it</button>
            <button className="btn-ghost !h-8 !px-2" aria-label="Dismiss" onClick={() => useStore.setState({ clip: null })}><X className="h-3.5 w-3.5" /></button>
          </Reveal>
        )}
      </AnimatePresence>

      {!sources.length && (
        <Reveal i={2} className="lcd mt-6 py-2.5">
          <div className="marquee gap-8 pr-8 text-xs uppercase tracking-[0.14em]" aria-hidden>
            {[...SITES, '+1,000 more', ...SITES, '+1,000 more'].map((s, i) => <span key={i}>◆ {s}</span>)}
          </div>
          <span className="sr-only">Works with {SITES.join(', ')} and over 1,000 more sites.</span>
        </Reveal>
      )}

      {/* --------------------------------------------------------- queue */}
      {sources.length > 0 && (
        <Reveal className="mt-6">
          <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <h2 className="font-display text-2xl font-extrabold">
              Your list <span className="text-mute">· {chosen.length} of {totalItems} selected</span>
            </h2>
            {totalTime > 0 && <span className="chip"><Clock className="h-3 w-3" />{fmtTime(Math.round(totalTime))}</span>}
            <span className="flex-1" />
            {totalItems > 8 && (
              <div className="relative w-full md:w-52">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-mute" />
                <input className="field !h-9 pl-9" placeholder="Filter titles" aria-label="Filter titles" value={filter} onChange={(e) => setFilter(e.target.value)} />
              </div>
            )}
            <button className="btn-ghost !h-9 !px-3 text-xs" onClick={() => { setSources([]); setPicked(new Set()) }}><Trash2 className="h-3.5 w-3.5" /> Clear</button>
          </div>

          <div className="flex flex-col gap-2">
            <AnimatePresence initial={false}>
              {sources.map((src) => {
                const group = src.items.length > 1 || src.info?.kind === 'playlist'
                const rows = src.items.map((item, i) => ({ item, i })).filter(({ item }) => !q || item.title.toLowerCase().includes(q))
                const limit = shown[src.key] ?? SHOW_STEP
                const count = src.items.filter((i) => picked.has(`${src.key}:${i.id}`)).length
                return (
                  <motion.div
                    key={src.key}
                    layout="position"
                    initial={{ opacity: 0, y: 16, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, x: -40, transition: { duration: 0.2 } }}
                    transition={{ duration: 0.4, ease: EASE }}
                    className="card overflow-hidden !rounded-2xl"
                  >
                    {src.status === 'loading' && (
                      <div className="flex items-center gap-3 p-3">
                        <div className="skeleton h-12 w-20 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="skeleton h-3.5 w-2/3" />
                          <p className="mt-2 truncate text-xs text-mute">{isUrl(src.input) ? src.input : `Searching for “${src.input}”…`}</p>
                        </div>
                        <button className="btn-ghost !h-9 !px-2.5" aria-label="Remove" onClick={() => remove(src.key)}><X className="h-4 w-4" /></button>
                      </div>
                    )}
                    {src.status === 'error' && (
                      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 p-3">
                        <AlertTriangle className="mt-1 h-5 w-5 shrink-0 text-bad" />
                        <div className="min-w-0 flex-1 basis-[calc(100%-2.5rem)] md:basis-0">
                          <p className="truncate text-sm font-medium">{src.input}</p>
                          <p className="mt-0.5 line-clamp-2 select-text text-xs text-bad">{src.error}</p>
                          {signInHint(src.error) && isUrl(src.input) && (
                            <p className="mt-1.5 text-xs text-mute">
                              {web
                                ? 'This needs a signed-in account. The web version never asks for your sign-ins, so download it with the OmniFetch app.'
                                : signInHint(src.error) === 'age'
                                ? 'This video is age-restricted. Sign in with an account that is 18 or older to download it.'
                                : signInHint(src.error) === 'bot'
                                  ? 'The site wants to be sure you are a person. Signing in usually fixes this.'
                                  : 'This needs an account that can watch it. Sign in, and it will be tried again.'}
                            </p>
                          )}
                        </div>
                        <div className="flex w-full flex-wrap items-center justify-end gap-2 md:w-auto">
                        {signInHint(src.error) && isUrl(src.input) && web && (
                          <a className="btn-primary !h-9 !px-3 text-xs" href="/#download" target="_blank" rel="noopener"><KeyRound className="h-3.5 w-3.5" /> Get the app to sign in</a>
                        )}
                        {signInHint(src.error) && isUrl(src.input) && !web && (
                          <button className="btn-primary !h-9 !px-3 text-xs" onClick={async () => { if (await signInFor(src.input)) void resolve(src) }}>
                            <KeyRound className="h-3.5 w-3.5" /> Sign in{siteForUrl(src.input) ? ` to ${siteForUrl(src.input)!.name}` : ''}
                          </button>
                        )}
                        <button className="btn-ghost !h-9 !px-2.5" title="Try again" aria-label="Try again" onClick={() => void resolve(src)}><RotateCw className="h-4 w-4" /></button>
                        {isUrl(src.input) && <button className="btn-soft !h-9 !px-3 text-xs" onClick={() => forceAdd(src)}>Download anyway</button>}
                        <button className="btn-ghost !h-9 !px-2.5" aria-label="Remove" onClick={() => remove(src.key)}><X className="h-4 w-4" /></button>
                        </div>
                      </div>
                    )}
                    {src.status === 'ready' && group && (
                      <div className="flex items-center gap-3 border-b-2 border-edge bg-raised p-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border-2 border-edge bg-accent2 text-black">
                          {src.info?.search ? <Search className="h-5 w-5" /> : <ListVideo className="h-5 w-5" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{src.info?.search ? `Results for “${src.input}”` : src.info?.title}</p>
                          <p className="text-xs text-mute">{count} of {src.items.length} selected{src.info?.uploader ? ` · ${src.info.uploader}` : ''}</p>
                        </div>
                        <button className="btn-ghost !h-8 !px-2.5 text-xs" onClick={() => setAll(src, count !== src.items.length)}>{count === src.items.length ? 'None' : 'All'}</button>
                        <button className="btn-ghost !h-8 !px-2" aria-label={src.open ? 'Collapse' : 'Expand'} aria-expanded={src.open} onClick={() => patchSource(src.key, { open: !src.open })}>
                          <motion.span animate={{ rotate: src.open ? 180 : 0 }}><ChevronDown className="h-4 w-4" /></motion.span>
                        </button>
                        <button className="btn-ghost !h-8 !px-2" aria-label="Remove" onClick={() => remove(src.key)}><X className="h-4 w-4" /></button>
                      </div>
                    )}
                    {src.status === 'ready' && (!group || src.open) && (
                      <div className={group ? 'max-h-80 overflow-y-auto p-1.5' : 'p-1.5'}>
                        {rows.slice(0, limit).map(({ item, i }) => {
                          const k = `${src.key}:${item.id}`
                          const on = picked.has(k)
                          return (
                            <label key={item.id} className={`flex cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-raised ${on ? '' : 'opacity-55'}`}>
                              <input type="checkbox" className="h-4 w-4 shrink-0 accent-[rgb(var(--accent))] h-[18px] w-[18px]" checked={on} onChange={() => toggle(k)} />
                              {group && <span className="w-6 shrink-0 text-right text-xs tabular-nums text-mute">{i + 1}</span>}
                              {item.thumbnail ? (
                                <img src={item.thumbnail} alt="" loading="lazy" className={`shrink-0 rounded-lg border-2 border-edge bg-raised object-cover ${group ? 'h-9 w-16' : 'h-14 w-24 md:h-16 md:w-28'}`} />
                              ) : (
                                <span className={`grid shrink-0 place-items-center rounded-lg border-2 border-edge bg-raised text-mute ${group ? 'h-9 w-16' : 'h-14 w-24 md:h-16 md:w-28'}`}><Video className="h-4 w-4" /></span>
                              )}
                              <span className="min-w-0 flex-1">
                                <span className={`block select-text ${group ? 'truncate' : 'line-clamp-2 font-semibold'}`}>{item.title}</span>
                                {!group && (
                                  <span className="mt-1 flex flex-wrap gap-1.5">
                                    <Badges item={item} startsAt={src.info?.startsAt} />
                                    {src.info?.site && <span className="chip">{src.info.site}</span>}
                                    {item.uploader && <span className="chip"><User className="h-3 w-3" />{item.uploader}</span>}
                                    {src.info?.heights[0] ? <span className="chip">up to {src.info.heights[0]}p</span> : null}
                                    {src.info && !src.info.hasVideo && <span className="chip">Audio only</span>}
                                  </span>
                                )}
                                {group && (item.uploader || item.live || item.ageLimit) && (
                                  <span className="flex items-center gap-1.5 truncate text-xs text-mute"><Badges item={item} />{item.uploader}</span>
                                )}
                              </span>
                              {item.duration ? <span className="shrink-0 text-xs tabular-nums text-mute">{fmtTime(Math.round(item.duration))}</span> : null}
                              {!group && <button className="btn-ghost !h-9 !px-2.5" aria-label="Remove" onClick={(e) => { e.preventDefault(); remove(src.key) }}><X className="h-4 w-4" /></button>}
                            </label>
                          )
                        })}
                        {rows.length > limit && (
                          <button className="btn-ghost mt-1 w-full text-xs" onClick={() => setShown((x) => ({ ...x, [src.key]: limit + SHOW_STEP }))}>Show {Math.min(SHOW_STEP, rows.length - limit)} more of {rows.length}</button>
                        )}
                        {!rows.length && <p className="p-3 text-center text-xs text-mute">No titles match the filter.</p>}
                      </div>
                    )}
                  </motion.div>
                )
              })}
            </AnimatePresence>
          </div>
        </Reveal>
      )}

      {/* ------------------------------------------------------- options */}
      {sources.length > 0 && (
        <Reveal i={1} className="card card-glow mt-4 p-4 md:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Segmented<'video' | 'audio'>
              value={mode}
              onChange={(m) => set({ mode: m })}
              options={[
                ...(audioOnly ? [] : [{ value: 'video' as const, label: <><Video className="h-4 w-4" /> Video</> }]),
                { value: 'audio' as const, label: <><Music className="h-4 w-4" /> Audio</> }
              ]}
            />
            {mobile || web ? (
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-mute"><FolderOpen className="h-4 w-4 shrink-0" /> <span className="truncate">{settings?.outputDir}</span></span>
            ) : (
              <button className="btn-ghost max-w-[55%] !h-9" title="Choose where to save" onClick={async () => { const f = await window.api.dialog.pickFolder(); if (f) setFolder(f) }}>
                <FolderOpen className="h-4 w-4 shrink-0" /> <span className="truncate">{folder || settings?.outputDir}</span>
              </button>
            )}
          </div>

          {hasLive && (
            <div className="mb-4 rounded-xl border-2 border-edge bg-raised p-3">
              <p className="label flex items-center gap-2"><span className="led bad blink" /> Live stream</p>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented<'now' | 'start'>
                  value={opts.liveFromStart ? 'start' : 'now'}
                  onChange={(v) => set({ liveFromStart: v === 'start' })}
                  options={[{ value: 'now', label: 'Record from now' }, { value: 'start', label: 'From the beginning' }]}
                />
                <Pill checked={opts.waitForLive} onChange={(v) => set({ waitForLive: v })} title="For scheduled streams that have not started">Wait for it to start</Pill>
              </div>
              <p className="mt-2 text-xs text-mute">
                Recording carries on until the stream ends and is then saved on its own. To finish early, press <b>Stop &amp; save</b> on the recording — everything recorded so far is kept.
                {opts.liveFromStart && ' Starting from the beginning only works on sites that keep the whole stream, such as YouTube.'}
              </p>
            </div>
          )}

          <div className="mb-4 flex flex-wrap gap-2">
            {PRESETS.filter((p) => !audioOnly || p.set.mode === 'audio').map((p) => {
              const on = Object.entries(p.set).every(([k, v]) => opts[k as keyof DownloadOptions] === v)
              return (
                <button
                  key={p.label}
                  onClick={() => set(p.set)}
                  aria-pressed={on}
                  className={`btn !h-8 !rounded-lg !px-2.5 !text-xs ${on ? 'bg-accent text-onaccent' : 'bg-raised text-ink'}`}
                >
                  <p.icon className="h-3.5 w-3.5" /> {p.label}
                </button>
              )
            })}
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {mode === 'video' ? (
              <>
                <Field label="Format">
                  <select className="field" value={opts.videoFormat} onChange={(e) => set({ videoFormat: e.target.value })}>
                    {videoFormats.map((f) => <option key={f} value={f}>{f.toUpperCase()}</option>)}
                  </select>
                </Field>
                <Field label="Quality">
                  <select className="field" value={opts.quality} onChange={(e) => set({ quality: Number(e.target.value) })}>
                    {qualities.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                  </select>
                </Field>
                <Field label="Playback">
                  <select className="field" value={opts.vcodec} onChange={(e) => set({ vcodec: e.target.value as DownloadOptions['vcodec'] })}>
                    <option value="h264">Plays everywhere (H.264)</option>
                    <option value="auto">Best picture (any codec)</option>
                    <option value="h265">H.265 / HEVC</option>
                    <option value="vp9">VP9</option>
                    <option value="av1">AV1</option>
                  </select>
                </Field>
                <Field label="Subtitles">
                  <select className="field" value={opts.subtitles} onChange={(e) => set({ subtitles: e.target.value as DownloadOptions['subtitles'] })}>
                    <option value="none">None</option>
                    <option value="embed">Inside the video</option>
                    <option value="file">Separate file</option>
                  </select>
                </Field>
              </>
            ) : (
              <>
                <Field label="Format">
                  <select className="field" value={opts.audioFormat} onChange={(e) => set({ audioFormat: e.target.value })}>
                    {audioFormats.map((f) => <option key={f} value={f}>{f.toUpperCase()}</option>)}
                  </select>
                </Field>
                <Field label="Bitrate">
                  <select className="field" value={opts.audioBitrate} disabled={['wav', 'flac', 'aiff', 'alac', 'mka'].includes(opts.audioFormat)} onChange={(e) => set({ audioBitrate: Number(e.target.value) })}>
                    {AUDIO_BITRATES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                  </select>
                </Field>
              </>
            )}
          </div>
          {mode === 'video' && opts.vcodec === 'h264' && opts.videoFormat !== 'webm' && (opts.quality === 0 || opts.quality > 1080) && (
            <p className="mt-2 text-xs text-mute">“Plays everywhere” tops out at 1080p on most sites. For 4K or 8K choose “Best picture” — those files may need a player such as VLC.</p>
          )}

          <div className="mt-4">
            <Accordion title="More options" open={advanced} onToggle={() => setAdvanced((v) => !v)}>
              <div className="flex flex-col gap-5 pt-4">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {mode === 'video' && (
                    <Field label="Frame rate">
                      <select className="field" value={opts.fps} onChange={(e) => set({ fps: Number(e.target.value) })}>
                        <option value={0}>Highest</option>
                        <option value={60}>Up to 60 fps</option>
                        <option value={30}>Up to 30 fps</option>
                        <option value={24}>Up to 24 fps</option>
                      </select>
                    </Field>
                  )}
                  {mode === 'video' && opts.subtitles !== 'none' && (
                    <>
                      <Field label="Subtitle languages" hint="e.g. en.*,es,fr or all">
                        <input className="field" value={opts.subtitleLangs} onChange={(e) => set({ subtitleLangs: e.target.value })} placeholder="en.*" />
                      </Field>
                      <Field label="Subtitle file type">
                        <select className="field" value={opts.subFormat} disabled={opts.subtitles !== 'file'} onChange={(e) => set({ subFormat: e.target.value as DownloadOptions['subFormat'] })}>
                          <option value="srt">SRT</option>
                          <option value="vtt">VTT</option>
                          <option value="ass">ASS</option>
                        </select>
                      </Field>
                    </>
                  )}
                  {chosen.length === 1 && !chosen[0].item.live && (
                    <>
                      <Field label="Trim start">
                        <input className="field" value={start} onChange={(e) => setStart(e.target.value)} placeholder="0:00" />
                      </Field>
                      <Field label="Trim end">
                        <input className="field" value={end} onChange={(e) => setEnd(e.target.value)} placeholder={chosen[0].item.duration ? fmtTime(Math.round(chosen[0].item.duration)) : 'end'} />
                      </Field>
                    </>
                  )}
                </div>

                <div>
                  <span className="label">Include</span>
                  <div className="flex flex-wrap gap-2">
                    <Pill checked={opts.embedMetadata} onChange={(v) => set({ embedMetadata: v })} title="Title, artist and date tags">Tags</Pill>
                    <Pill checked={opts.embedThumbnail} onChange={(v) => set({ embedThumbnail: v })} title="Works with MP3, M4A, OPUS, FLAC, MP4 and MKV">Cover art</Pill>
                    <Pill checked={opts.embedChapters} onChange={(v) => set({ embedChapters: v })}>Chapter markers</Pill>
                    {mode === 'video' && opts.subtitles !== 'none' && <Pill checked={opts.autoSubs} onChange={(v) => set({ autoSubs: v })}>Auto-generated captions</Pill>}
                    <Pill checked={opts.saveThumbnail} onChange={(v) => set({ saveThumbnail: v })}>Thumbnail as image</Pill>
                    <Pill checked={opts.saveDescription} onChange={(v) => set({ saveDescription: v })}>Description as text</Pill>
                    <Pill checked={opts.splitChapters} onChange={(v) => set({ splitChapters: v })} title="Also saves each chapter as its own file">One file per chapter</Pill>
                    {!hasLive && <Pill checked={opts.liveFromStart} onChange={(v) => set({ liveFromStart: v })} title="For live streams that are still running">Live streams from the start</Pill>}
                  </div>
                </div>

                {hasPlaylist && (
                  <div>
                    <span className="label">Playlists</span>
                    <div className="flex flex-wrap gap-2">
                      <Pill checked={opts.playlistFolder} onChange={(v) => set({ playlistFolder: v })}>Folder per playlist</Pill>
                      <Pill checked={opts.numbering} onChange={(v) => set({ numbering: v })}>Number the files</Pill>
                    </div>
                  </div>
                )}

                <div>
                  <span className="label">Skip parts of YouTube videos (SponsorBlock)</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <Segmented<DownloadOptions['sponsorBlock']>
                      value={opts.sponsorBlock}
                      onChange={(v) => set({ sponsorBlock: v })}
                      options={[{ value: 'off', label: 'Off' }, { value: 'remove', label: 'Cut out' }, { value: 'mark', label: 'Mark as chapters' }]}
                    />
                  </div>
                  {opts.sponsorBlock !== 'off' && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {SPONSOR_CATEGORIES.map((c) => (
                        <Pill
                          key={c.id}
                          checked={opts.sponsorCategories.includes(c.id)}
                          onChange={(v) => set({ sponsorCategories: v ? [...opts.sponsorCategories, c.id] : opts.sponsorCategories.filter((x) => x !== c.id) })}
                        >
                          {c.label}
                        </Pill>
                      ))}
                    </div>
                  )}
                </div>
                {!web && <p className="text-xs text-mute">Speed limit, proxy, sign-in cookies, file names and other download behaviour are in <button className="text-accent underline" onClick={() => go('settings')}>Settings</button>.</p>}
              </div>
            </Accordion>
          </div>

          <motion.button
            whileTap={{ scale: 0.97 }}
            className="btn-primary mt-5 !h-16 w-full !rounded-2xl font-display !text-xl !font-extrabold"
            disabled={!engine?.ytdlp || !chosen.length}
            onClick={download}
          >
            <ArrowDownToLine className="h-5 w-5" />
            {chosen.length > 1 ? `Download ${chosen.length} items` : 'Download'}
            <span className="font-mono text-xs font-bold uppercase opacity-70">{format}{mode === 'video' && opts.quality ? ` ${opts.quality}p` : ''}</span>
          </motion.button>
        </Reveal>
      )}

      {recent.length > 0 && (
        <div className="mt-8">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-mute">Recent downloads</h2>
            <button className="text-xs font-semibold text-mute hover:text-ink" onClick={() => go('activity')}>View all</button>
          </div>
          <div className="flex flex-col gap-2"><AnimatePresence initial={false}>{recent.map((j) => <JobRow key={j.id} job={j} />)}</AnimatePresence></div>
        </div>
      )}
    </div>
  )
}

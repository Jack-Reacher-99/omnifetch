import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowDownToLine, ClipboardPaste, Clock, FolderOpen, Link2, ListVideo, Loader2, Music, Search, User, Video, X } from 'lucide-react'
import type { DownloadRequest, MediaInfo } from '@shared/types'
import { AUDIO_BITRATES, DOWNLOAD_AUDIO_FORMATS, QUALITIES, VIDEO_FORMATS, fmtTime, parseTime } from '@shared/formats'
import { NATIVE_AUDIO_FORMATS, NATIVE_VIDEO_FORMATS } from '@shared/ytdlp'
import { errText, isMobile, useStore } from '../store'
import { Field, PageHeader, Segmented } from '../components/ui'
import { JobRow } from '../components/JobRow'

const urlsIn = (text: string) => [...new Set(text.split(/\s+/).filter((t) => /^https?:\/\/\S+$/i.test(t)))]
const VIDEO_DL = VIDEO_FORMATS.filter((f) => f !== 'gif')

export default function Download() {
  const { engine, jobs, settings, go, toast, refreshEngine, shared } = useStore()
  const mobile = isMobile()
  const videoFormats = mobile ? NATIVE_VIDEO_FORMATS : VIDEO_DL
  const audioFormats = mobile ? NATIVE_AUDIO_FORMATS : DOWNLOAD_AUDIO_FORMATS
  const [text, setText] = useState('')
  const [info, setInfo] = useState<MediaInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [installing, setInstalling] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const [mode, setMode] = useState<'video' | 'audio'>('video')
  const [vFormat, setVFormat] = useState('mp4')
  const [aFormat, setAFormat] = useState('mp3')
  const [quality, setQuality] = useState(0)
  const [bitrate, setBitrate] = useState(0)
  const [subs, setSubs] = useState<DownloadRequest['subtitles']>('none')
  const [subLangs, setSubLangs] = useState('en.*')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [folder, setFolder] = useState('')

  const urls = useMemo(() => urlsIn(text), [text])
  const batch = urls.length > 1
  const recent = jobs.filter((j) => j.kind === 'download').slice(-4).reverse()
  const audioOnly = info?.kind === 'single' && !info.hasVideo
  const effMode = audioOnly ? 'audio' : mode

  const qualities = useMemo(() => {
    if (!info || info.kind !== 'single' || !info.heights.length) return QUALITIES
    const max = info.heights[0]
    return QUALITIES.filter((q) => q.value === 0 || q.value <= max || info.heights.includes(q.value))
  }, [info])

  const reset = () => {
    setInfo(null)
    setError('')
    setPicked(new Set())
  }

  async function fetchInfo(value = text) {
    const list = urlsIn(value)
    reset()
    if (list.length !== 1) {
      if (!list.length) setError('Paste a link that starts with http:// or https://')
      return
    }
    setBusy(true)
    try {
      const i = await window.api.dl.info(list[0])
      setInfo(i)
      if (i.entries) setPicked(new Set(i.entries.map((e) => e.id)))
      if (i.kind === 'single' && i.heights.length && quality > i.heights[0]) setQuality(0)
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  async function paste() {
    const clip = (await window.api.util.clipboard()).trim()
    if (!clip) return
    setText(clip)
    void fetchInfo(clip)
  }

  async function download() {
    const s = start.trim() ? parseTime(start) : undefined
    const e = end.trim() ? parseTime(end) : undefined
    if ((s !== undefined && isNaN(s)) || (e !== undefined && isNaN(e))) return toast('Trim times must look like 1:30 or 0:01:30', 'bad')
    if (s !== undefined && e !== undefined && e <= s) return toast('Trim end must be after the start', 'bad')
    const base = {
      mode: effMode,
      format: effMode === 'video' ? vFormat : aFormat,
      quality,
      audioBitrate: bitrate,
      subtitles: effMode === 'video' ? subs : ('none' as const),
      subtitleLangs: subLangs,
      start: s,
      end: e,
      playlist: false,
      outputDir: folder || undefined
    }
    let items: { url: string; title?: string; thumbnail?: string }[]
    if (batch) items = urls.map((url) => ({ url }))
    else if (info?.entries) items = info.entries.filter((x) => picked.has(x.id)).map((x) => ({ url: x.url, title: x.title, thumbnail: x.thumbnail }))
    else if (info) items = [{ url: info.url, title: info.title, thumbnail: info.thumbnail }]
    else items = urls.map((url) => ({ url }))
    if (!items.length) return toast('Nothing selected to download', 'bad')
    try {
      for (const it of items) await window.api.dl.start({ ...base, ...it })
      toast(items.length > 1 ? `${items.length} downloads added to the queue` : 'Download started', 'ok')
      if (items.length > 4) go('activity')
    } catch (err) {
      toast(errText(err), 'bad')
    }
  }

  async function install() {
    setInstalling(true)
    try {
      await window.api.engine.installYtdlp()
      await refreshEngine()
      toast('Download engine installed', 'ok')
    } catch (e) {
      toast(errText(e), 'bad')
    } finally {
      setInstalling(false)
    }
  }

  // A link shared from another app (Android "Share" menu) is loaded straight away.
  useEffect(() => {
    if (!shared) return
    useStore.setState({ shared: null })
    const link = urlsIn(shared)[0]
    if (!link) return
    setText(link)
    void fetchInfo(link)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared])

  const ready = batch || !!info
  const count = batch ? urls.length : info?.entries ? picked.size : 1

  return (
    <div>
      <PageHeader title="Download" subtitle={mobile ? 'Paste or share a link from YouTube, Facebook, Instagram, TikTok and 1,000+ other sites.' : 'Paste a link from YouTube, Facebook, Instagram, TikTok, X and 1,000+ other sites.'} />

      {engine && !engine.ytdlp && (
        <div className="card mb-4 flex items-center gap-3 border-accent/40 p-4">
          <AlertTriangle className="h-5 w-5 shrink-0 text-accent" />
          <div className="flex-1">
            <p className="font-medium">The download engine isn’t installed yet</p>
            <p className="text-xs text-mute">One-time setup, about 35 MB (yt-dlp, open source).</p>
          </div>
          <button className="btn-primary" disabled={installing} onClick={install}>
            {installing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowDownToLine className="h-4 w-4" />} Install
          </button>
        </div>
      )}

      <div className="card p-4">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-full flex-1 md:min-w-0">
            <Link2 className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-mute" />
            <textarea
              value={text}
              rows={batch ? Math.min(6, urls.length + 1) : 1}
              spellCheck={false}
              placeholder="Paste a video, audio or playlist link — or several links, one per line"
              aria-label="Links to download"
              onChange={(e) => {
                setText(e.target.value)
                reset()
              }}
              onPaste={(e) => {
                const v = e.clipboardData.getData('text')
                if (!text.trim() && urlsIn(v).length === 1) setTimeout(() => void fetchInfo(v), 0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !batch) {
                  e.preventDefault()
                  void fetchInfo()
                }
              }}
              className="field !h-auto min-h-[40px] resize-none py-2.5 pl-9 leading-5"
            />
            {text && (
              <button className="absolute right-2 top-2 rounded p-1 text-mute hover:text-ink" aria-label="Clear" onClick={() => { setText(''); reset() }}>
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <button className="btn-soft !h-10 flex-1 md:flex-none" onClick={paste}><ClipboardPaste className="h-4 w-4" /> Paste</button>
          {!batch && (
            <button className="btn-primary !h-10 flex-1 md:flex-none" disabled={busy || !urls.length} onClick={() => fetchInfo()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Fetch
            </button>
          )}
        </div>
        {error && <p className="mt-3 flex items-start gap-2 text-sm text-bad"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span className="select-text">{error}</span></p>}
        {batch && <p className="mt-3 text-xs text-mute">{urls.length} links detected — the options below apply to all of them.</p>}
      </div>

      {info && (
        <div className="card fade-in mt-4 overflow-hidden">
          <div className="flex gap-3 p-4 md:gap-4">
            {info.thumbnail ? (
              <img src={info.thumbnail} alt="" className="h-16 w-28 shrink-0 rounded-xl bg-raised object-cover md:h-24 md:w-40" />
            ) : (
              <div className="grid h-16 w-28 shrink-0 place-items-center rounded-xl bg-raised text-mute md:h-24 md:w-40"><Video className="h-8 w-8" /></div>
            )}
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 select-text text-base font-semibold leading-snug">{info.title}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {info.site && <span className="chip">{info.site}</span>}
                {info.uploader && <span className="chip"><User className="h-3 w-3" />{info.uploader}</span>}
                {info.duration ? <span className="chip"><Clock className="h-3 w-3" />{fmtTime(Math.round(info.duration))}</span> : null}
                {info.kind === 'playlist' && <span className="chip"><ListVideo className="h-3 w-3" />{info.entries?.length} items</span>}
                {info.kind === 'single' && info.heights[0] && <span className="chip">up to {info.heights[0]}p</span>}
                {audioOnly && <span className="chip">Audio only</span>}
              </div>
            </div>
          </div>
          {info.entries && (
            <div className="border-t border-line">
              <div className="flex items-center justify-between px-4 py-2 text-xs text-mute">
                <span>{picked.size} of {info.entries.length} selected</span>
                <span className="flex gap-3">
                  <button className="hover:text-ink" onClick={() => setPicked(new Set(info.entries!.map((e) => e.id)))}>Select all</button>
                  <button className="hover:text-ink" onClick={() => setPicked(new Set())}>Select none</button>
                </span>
              </div>
              <div className="max-h-56 overflow-y-auto px-2 pb-2">
                {info.entries.map((e, i) => (
                  <label key={e.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-raised">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[rgb(var(--accent))]"
                      checked={picked.has(e.id)}
                      onChange={() => setPicked((p) => { const n = new Set(p); n.has(e.id) ? n.delete(e.id) : n.add(e.id); return n })}
                    />
                    <span className="w-6 text-right text-xs text-mute">{i + 1}</span>
                    <span className="flex-1 truncate">{e.title}</span>
                    {e.duration ? <span className="text-xs text-mute">{fmtTime(Math.round(e.duration))}</span> : null}
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {ready && (
        <div className="card fade-in mt-4 p-4">
          <div className="mb-4 flex items-center justify-between">
            <Segmented<'video' | 'audio'>
              value={effMode}
              onChange={setMode}
              options={[
                ...(audioOnly ? [] : [{ value: 'video' as const, label: <><Video className="h-4 w-4" /> Video</> }]),
                { value: 'audio' as const, label: <><Music className="h-4 w-4" /> Audio</> }
              ]}
            />
            {mobile ? (
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-mute"><FolderOpen className="h-4 w-4 shrink-0" /> <span className="truncate">{settings?.outputDir}</span></span>
            ) : (
              <button className="btn-ghost max-w-[50%]" title="Choose where to save" onClick={async () => { const f = await window.api.dialog.pickFolder(); if (f) setFolder(f) }}>
                <FolderOpen className="h-4 w-4 shrink-0" /> <span className="truncate">{folder || settings?.outputDir}</span>
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {effMode === 'video' ? (
              <>
                <Field label="Format">
                  <select className="field" value={vFormat} onChange={(e) => setVFormat(e.target.value)}>
                    {videoFormats.map((f) => <option key={f} value={f}>{f.toUpperCase()}</option>)}
                  </select>
                </Field>
                <Field label="Quality">
                  <select className="field" value={quality} onChange={(e) => setQuality(Number(e.target.value))}>
                    {qualities.map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
                  </select>
                </Field>
                <Field label="Subtitles">
                  <select className="field" value={subs} onChange={(e) => setSubs(e.target.value as DownloadRequest['subtitles'])}>
                    <option value="none">None</option>
                    <option value="embed">Embed in video</option>
                    <option value="file">Save as .srt file</option>
                  </select>
                </Field>
                <Field label="Subtitle languages">
                  <input className="field" value={subLangs} disabled={subs === 'none'} onChange={(e) => setSubLangs(e.target.value)} placeholder="en.*,es" />
                </Field>
              </>
            ) : (
              <>
                <Field label="Format">
                  <select className="field" value={aFormat} onChange={(e) => setAFormat(e.target.value)}>
                    {audioFormats.map((f) => <option key={f} value={f}>{f.toUpperCase()}</option>)}
                  </select>
                </Field>
                <Field label="Bitrate">
                  <select className="field" value={bitrate} disabled={['wav', 'flac', 'aiff', 'alac', 'mka'].includes(aFormat)} onChange={(e) => setBitrate(Number(e.target.value))}>
                    {AUDIO_BITRATES.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
                  </select>
                </Field>
                <div className="col-span-2 hidden md:block" />
              </>
            )}
            <Field label="Trim start (optional)">
              <input className="field" value={start} onChange={(e) => setStart(e.target.value)} placeholder="0:00" />
            </Field>
            <Field label="Trim end (optional)">
              <input className="field" value={end} onChange={(e) => setEnd(e.target.value)} placeholder={info?.duration ? fmtTime(Math.round(info.duration)) : 'end'} />
            </Field>
            <div className="col-span-2 flex items-end justify-end">
              <button className="btn-primary !h-10 w-full px-6 md:w-auto" disabled={!engine?.ytdlp || count === 0} onClick={download}>
                <ArrowDownToLine className="h-4 w-4" /> Download{count > 1 ? ` ${count} items` : ''}
              </button>
            </div>
          </div>
        </div>
      )}

      {recent.length > 0 && (
        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-mute">Recent downloads</h2>
            <button className="text-xs text-mute hover:text-ink" onClick={() => go('activity')}>View all</button>
          </div>
          <div className="flex flex-col gap-2">{recent.map((j) => <JobRow key={j.id} job={j} />)}</div>
        </div>
      )}
    </div>
  )
}

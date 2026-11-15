import { useRef, useState } from 'react'
import { BookOpen, Clock, Film, Hash, Loader2, Music, Plus, Scissors, Timer, Trash2, X } from 'lucide-react'
import type { ProbeInfo, Segment, SplitRequest } from '@shared/types'
import { fmtBytes, fmtTime, parseTime } from '@shared/formats'
import { errText, useStore } from '../store'
import { DropZone, Field, PageHeader, Segmented, Toggle } from '../components/ui'

interface Row { start: string; end: string }
const t = (n: number) => fmtTime(Math.round(n * 100) / 100)

export default function Split() {
  const { toast, go } = useStore()
  const [info, setInfo] = useState<ProbeInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [playable, setPlayable] = useState(true)
  const [mode, setMode] = useState<SplitRequest['mode']>('segments')
  const [rows, setRows] = useState<Row[]>([])
  const [join, setJoin] = useState(false)
  const [parts, setParts] = useState(2)
  const [minutes, setMinutes] = useState('5')
  const [precise, setPrecise] = useState(false)
  const player = useRef<HTMLVideoElement & HTMLAudioElement>(null)

  async function load(path: string) {
    setLoading(true)
    try {
      const i = await window.api.media.probe(path)
      if (!i.duration) throw new Error('This file does not look like a video or audio file')
      setInfo(i)
      setPlayable(true)
      setRows([{ start: '0:00', end: t(i.duration) }])
      setMode('segments')
    } catch (e) {
      toast(errText(e), 'bad')
    } finally {
      setLoading(false)
    }
  }

  const browse = async () => {
    const [p] = await window.api.dialog.pickFiles({ multiple: false, media: true })
    if (p) void load(p)
  }

  const setRow = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const now = () => t(player.current?.currentTime ?? 0)
  const seek = (text: string) => {
    const v = parseTime(text)
    if (player.current && !isNaN(v)) player.current.currentTime = v
  }

  const segs: (Segment | null)[] = rows.map((r) => {
    const s = parseTime(r.start)
    const e = parseTime(r.end)
    return isNaN(s) || isNaN(e) || e <= s ? null : { start: s, end: e }
  })

  let preview: Segment[] = []
  if (info) {
    const d = info.duration
    if (mode === 'segments') preview = segs.filter((s): s is Segment => !!s)
    else if (mode === 'chapters') preview = info.chapters
    else {
      const len = mode === 'parts' ? d / Math.max(2, parts) : Math.max(1, (Number(minutes) || 0) * 60)
      for (let s = 0; s < d - 0.05 && preview.length < 500; s += len) preview.push({ start: s, end: Math.min(d, s + len) })
    }
  }

  async function start() {
    if (!info) return
    if (mode === 'segments' && segs.some((s) => !s)) return toast('Fix the highlighted segment times first', 'bad')
    if (mode === 'duration' && !(Number(minutes) > 0)) return toast('Enter a part length in minutes', 'bad')
    try {
      await window.api.media.split({
        input: info.path,
        mode,
        segments: segs.filter((s): s is Segment => !!s),
        join,
        parts,
        every: Math.round(Number(minutes) * 60),
        precise
      })
      toast('Added to the queue', 'ok')
      go('activity')
    } catch (e) {
      toast(errText(e), 'bad')
    }
  }

  if (!info) {
    return (
      <div>
        <PageHeader title="Trim & Split" subtitle="Cut out the part you need, or split a long video or audio file into pieces." />
        {loading ? (
          <div className="card grid place-items-center py-16 text-mute"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : (
          <DropZone onFiles={(p) => load(p[0])} onBrowse={browse} title="Drop a video or audio file here" hint="or click to browse — MP4, MKV, MOV, WEBM, MP3, WAV, FLAC and more" />
        )}
      </div>
    )
  }

  const src = window.api.util.mediaUrl(info.path)
  return (
    <div>
      <PageHeader
        title="Trim & Split"
        subtitle="Cut out the part you need, or split a long video or audio file into pieces."
        right={<button className="btn-soft" onClick={() => setInfo(null)}><X className="h-4 w-4" /> Close file</button>}
      />
      <div className="card overflow-hidden">
        {playable ? (
          info.video ? (
            <video ref={player} src={src} controls className="max-h-[340px] w-full bg-black" onError={() => setPlayable(false)} />
          ) : (
            <div className="p-4"><audio ref={player} src={src} controls className="w-full" onError={() => setPlayable(false)} /></div>
          )
        ) : (
          <p className="p-4 text-center text-sm text-mute">Preview isn’t available for this format, but trimming and splitting still work — type the times below.</p>
        )}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line p-3">
          <span className="mr-1 flex min-w-0 items-center gap-2 font-medium">
            {info.video ? <Film className="h-4 w-4 shrink-0 text-accent" /> : <Music className="h-4 w-4 shrink-0 text-accent" />}
            <span className="truncate">{info.name}</span>
          </span>
          <span className="chip"><Clock className="h-3 w-3" />{t(info.duration)}</span>
          <span className="chip">{fmtBytes(info.size)}</span>
          {info.video && <span className="chip">{info.video.width}×{info.video.height} · {info.video.codec}</span>}
          {info.audio && <span className="chip">{info.audio.codec} · {info.audio.sampleRate / 1000} kHz</span>}
        </div>
        <div className="relative mx-3 mb-3 h-3 rounded-full bg-raised" aria-hidden>
          {preview.map((s, i) => (
            <div
              key={i}
              className="absolute top-0 h-full rounded-full border border-panel"
              style={{
                left: `${(s.start / info.duration) * 100}%`,
                width: `${Math.max(0.4, ((s.end - s.start) / info.duration) * 100)}%`,
                backgroundImage: 'linear-gradient(90deg, rgb(var(--accent)), rgb(var(--accent2)))',
                opacity: i % 2 ? 0.65 : 1
              }}
            />
          ))}
        </div>
      </div>

      <div className="card mt-4 p-4">
        <Segmented<SplitRequest['mode']>
          value={mode}
          onChange={setMode}
          options={[
            { value: 'segments', label: <><Scissors className="h-4 w-4" /> Trim / cut</> },
            { value: 'parts', label: <><Hash className="h-4 w-4" /> Equal parts</> },
            { value: 'duration', label: <><Timer className="h-4 w-4" /> By length</> },
            ...(info.chapters.length ? [{ value: 'chapters' as const, label: <><BookOpen className="h-4 w-4" /> Chapters</> }] : [])
          ]}
        />

        <div className="mt-4">
          {mode === 'segments' && (
            <div className="flex flex-col gap-2">
              {rows.map((r, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-6 text-center text-xs text-mute">{i + 1}</span>
                  <input aria-label={`Segment ${i + 1} start`} className={`field !w-28 ${!segs[i] ? '!border-bad' : ''}`} value={r.start} onChange={(e) => setRow(i, { start: e.target.value })} onBlur={() => seek(r.start)} />
                  {playable && <button className="btn-ghost !px-2 text-xs" onClick={() => setRow(i, { start: now() })}>Set to playhead</button>}
                  <span className="text-mute">→</span>
                  <input aria-label={`Segment ${i + 1} end`} className={`field !w-28 ${!segs[i] ? '!border-bad' : ''}`} value={r.end} onChange={(e) => setRow(i, { end: e.target.value })} onBlur={() => seek(r.end)} />
                  {playable && <button className="btn-ghost !px-2 text-xs" onClick={() => setRow(i, { end: now() })}>Set to playhead</button>}
                  <span className="flex-1 text-xs text-mute">{segs[i] ? `${t(segs[i]!.end - segs[i]!.start)} long` : 'End must be after start'}</span>
                  {rows.length > 1 && (
                    <button className="btn-ghost !px-2" aria-label="Remove segment" onClick={() => setRows((x) => x.filter((_, k) => k !== i))}><Trash2 className="h-4 w-4" /></button>
                  )}
                </div>
              ))}
              <div className="mt-1 flex items-center justify-between">
                <button className="btn-soft" onClick={() => setRows((x) => [...x, { start: now(), end: t(info.duration) }])}><Plus className="h-4 w-4" /> Add segment</button>
                {rows.length > 1 && <Toggle checked={join} onChange={setJoin} label="Join segments into one file" hint="Keeps only these parts, in this order" />}
              </div>
            </div>
          )}
          {mode === 'parts' && (
            <Field label="Number of parts" className="w-48" hint={`Each part ≈ ${t(info.duration / Math.max(2, parts))}`}>
              <input type="number" min={2} max={500} className="field" value={parts} onChange={(e) => setParts(Math.max(2, Math.min(500, Number(e.target.value) || 2)))} />
            </Field>
          )}
          {mode === 'duration' && (
            <Field label="Length of each part (minutes)" className="w-56" hint={`${preview.length} parts`}>
              <input type="number" min={0.1} step={0.5} className="field" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </Field>
          )}
          {mode === 'chapters' && (
            <div className="max-h-48 overflow-y-auto rounded-lg border border-line">
              {info.chapters.map((c, i) => (
                <div key={i} className="flex justify-between px-3 py-1.5 text-sm odd:bg-raised/50">
                  <span className="truncate">{i + 1}. {c.title}</span>
                  <span className="text-mute">{t(c.start)} – {t(c.end)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center justify-between border-t border-line pt-4">
          <Toggle
            checked={precise}
            onChange={setPrecise}
            label="Frame-accurate cuts"
            hint={precise ? 'Re-encodes: exact cut points, slower' : 'Off: instant and lossless, cuts snap to the nearest keyframe'}
          />
          <button className="btn-primary !h-10 px-6" disabled={!preview.length} onClick={start}>
            <Scissors className="h-4 w-4" /> {mode === 'segments' && preview.length <= 1 ? 'Trim' : join && mode === 'segments' ? 'Cut & join' : `Create ${preview.length} files`}
          </button>
        </div>
      </div>
    </div>
  )
}

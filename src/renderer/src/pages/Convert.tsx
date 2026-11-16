import { useState } from 'react'
import { Braces, FileOutput, FileQuestion, FileSpreadsheet, FileText, Film, Image, Layers, Music, Presentation, Trash2, X } from 'lucide-react'
import type { ConvertOptions, FileCategory, FileTargets, TargetFormat } from '@shared/types'
import { AUDIO_BITRATES, AUDIO_FORMATS, extOf, fmtBytes } from '@shared/formats'
import { errText, useStore } from '../store'
import { DropZone, Field, PageHeader, Reveal } from '../components/ui'

const CAT: Record<FileCategory, { label: string; icon: typeof Film }> = {
  video: { label: 'Videos', icon: Film },
  audio: { label: 'Audio', icon: Music },
  image: { label: 'Images', icon: Image },
  document: { label: 'Documents', icon: FileText },
  sheet: { label: 'Spreadsheets', icon: FileSpreadsheet },
  slides: { label: 'Presentations', icon: Presentation },
  data: { label: 'Data files', icon: Braces },
  unknown: { label: 'Unsupported files', icon: FileQuestion }
}
const ORDER = Object.keys(CAT) as FileCategory[]

interface GroupState { target: string; options: ConvertOptions }

/** Formats every file in the group can be converted to. */
function commonTargets(files: FileTargets[]): TargetFormat[] {
  if (!files.length) return []
  return files[0].targets.filter((t) => files.every((f) => f.targets.some((x) => x.ext === t.ext)))
}

export default function Convert() {
  const { toast, go, engine } = useStore()
  const [files, setFiles] = useState<FileTargets[]>([])
  const [state, setState] = useState<Partial<Record<FileCategory, GroupState>>>({})

  async function add(paths: string[]) {
    const fresh = paths.filter((p) => !files.some((f) => f.path === p))
    if (!fresh.length) return
    const info = await window.api.convert.targets(fresh)
    setFiles((f) => [...f, ...info])
  }
  const browse = async () => add(await window.api.dialog.pickFiles())
  const groups = ORDER.map((c) => ({ cat: c, files: files.filter((f) => f.category === c) })).filter((g) => g.files.length)
  const st = (c: FileCategory): GroupState => state[c] ?? { target: '', options: {} }
  const patch = (c: FileCategory, p: Partial<GroupState>) => setState((s) => ({ ...s, [c]: { ...st(c), ...p } }))
  const opt = (c: FileCategory, p: ConvertOptions) => patch(c, { options: { ...st(c).options, ...p } })

  async function run(cat: FileCategory, list: FileTargets[], target: string, options: ConvertOptions) {
    try {
      await window.api.convert.start({ files: list.map((f) => f.path), target, options })
      setFiles((f) => f.filter((x) => x.category !== cat))
      toast(`${options.mergePdf ? 1 : list.length} conversion${list.length > 1 && !options.mergePdf ? 's' : ''} added to the queue`, 'ok')
      go('activity')
    } catch (e) {
      toast(errText(e), 'bad')
    }
  }

  return (
    <div>
      <PageHeader
        title="Convert"
        subtitle="Change files to another format: video, audio, images, PDF, Word, Excel, text and more."
        right={files.length > 0 ? <button className="btn-soft" onClick={() => setFiles([])}><Trash2 className="h-4 w-4" /> Clear all</button> : undefined}
      />
      <DropZone
        onFiles={add}
        onBrowse={browse}
        compact={files.length > 0}
        title={files.length ? 'Add more files' : 'Drop files here'}
        hint={files.length ? 'drop or click' : 'or click to browse — you can mix different file types'}
      />

      {groups.map(({ cat, files: list }) => {
        const { label, icon: Icon } = CAT[cat]
        const targets = commonTargets(list)
        const s = st(cat)
        const target = targets.some((x) => x.ext === s.target && !x.unavailable) ? s.target : ''
        const groupNames = [...new Set(targets.map((x) => x.group))]
        const audioTarget = AUDIO_FORMATS.includes(target)
        const canMerge = list.length > 1 && (cat === 'image' || (cat === 'document' && list.every((f) => extOf(f.path) === 'pdf')))
        return (
          <Reveal key={cat} className="card mt-4">
            <div className="flex items-center gap-2 border-b border-line px-4 py-3">
              <Icon className="h-4 w-4 text-accent" />
              <h2 className="font-semibold">{label}</h2>
              <span className="chip">{list.length}</span>
            </div>
            <div className="max-h-44 overflow-y-auto px-2 py-1.5">
              {list.map((f) => (
                <div key={f.path} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-raised">
                  <span className="w-12 shrink-0 rounded bg-raised px-1 py-0.5 text-center text-[11px] font-semibold uppercase text-mute">{extOf(f.path) || '?'}</span>
                  <span className="min-w-0 flex-1 truncate" title={f.path}>{f.name}</span>
                  <span className="text-xs text-mute">{fmtBytes(f.size)}</span>
                  <button className="rounded p-1 text-mute hover:text-ink" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((y) => y.path !== f.path))}><X className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
            <div className="border-t border-line p-4">
              {cat === 'unknown' || !targets.length ? (
                <p className="text-sm text-mute">
                  {cat === 'unknown' ? 'OmniFetch doesn’t know how to convert these file types yet.' : 'These files have no output format in common — remove some, or convert them separately.'}
                </p>
              ) : (
                <div className="flex flex-wrap items-end gap-3">
                  <Field label="Convert to" className="w-52">
                    <select className="field" value={target} onChange={(e) => patch(cat, { target: e.target.value })}>
                      <option value="" disabled>Choose a format…</option>
                      {groupNames.map((g) => (
                        <optgroup key={g} label={g}>
                          {targets.filter((x) => x.group === g).map((x) => <option key={x.ext} value={x.ext} disabled={x.unavailable}>{x.label}</option>)}
                        </optgroup>
                      ))}
                    </select>
                  </Field>

                  {cat === 'video' && target && !audioTarget && (
                    <>
                      <Field label="Resolution" className="w-36">
                        <select className="field" value={s.options.height ?? 0} onChange={(e) => opt(cat, { height: Number(e.target.value) || undefined })}>
                          <option value={0}>Keep original</option>
                          {[2160, 1440, 1080, 720, 480, 360, 240].map((h) => <option key={h} value={h}>{h}p</option>)}
                        </select>
                      </Field>
                      {target !== 'gif' && (
                        <Field label="Quality" className="w-40">
                          <select className="field" value={s.options.videoQuality ?? 'balanced'} onChange={(e) => opt(cat, { videoQuality: e.target.value as ConvertOptions['videoQuality'] })}>
                            <option value="high">High (larger file)</option>
                            <option value="balanced">Balanced</option>
                            <option value="small">Small file</option>
                          </select>
                        </Field>
                      )}
                    </>
                  )}
                  {(cat === 'audio' || (cat === 'video' && audioTarget)) && target && !['wav', 'flac', 'aiff', 'mka'].includes(target) && (
                    <Field label="Bitrate" className="w-36">
                      <select className="field" value={s.options.audioBitrate ?? 0} onChange={(e) => opt(cat, { audioBitrate: Number(e.target.value) || undefined })}>
                        {AUDIO_BITRATES.map((b) => <option key={b.value} value={b.value}>{b.value ? b.label : 'Default (192 kbps)'}</option>)}
                      </select>
                    </Field>
                  )}
                  {cat === 'image' && target && target !== 'pdf' && (
                    <>
                      {['jpg', 'webp', 'avif'].includes(target) && (
                        <Field label={`Quality: ${s.options.imageQuality ?? 88}`} className="w-40">
                          <input type="range" min={10} max={100} value={s.options.imageQuality ?? 88} onChange={(e) => opt(cat, { imageQuality: Number(e.target.value) })} className="h-9 w-full accent-[rgb(var(--accent))]" />
                        </Field>
                      )}
                      <Field label="Max width (px)" className="w-28">
                        <input type="number" min={1} className="field" placeholder="auto" value={s.options.imageWidth ?? ''} onChange={(e) => opt(cat, { imageWidth: Number(e.target.value) || undefined })} />
                      </Field>
                      <Field label="Max height (px)" className="w-28">
                        <input type="number" min={1} className="field" placeholder="auto" value={s.options.imageHeight ?? ''} onChange={(e) => opt(cat, { imageHeight: Number(e.target.value) || undefined })} />
                      </Field>
                    </>
                  )}

                  <div className="ml-auto flex gap-2">
                    {canMerge && (
                      <button className="btn-soft !h-10" onClick={() => run(cat, list, 'pdf', { mergePdf: true })}>
                        <Layers className="h-4 w-4" /> Merge into one PDF
                      </button>
                    )}
                    <button className="btn-primary !h-10 px-5" disabled={!target} onClick={() => run(cat, list, target, s.options)}>
                      <FileOutput className="h-4 w-4" /> Convert {list.length > 1 ? `${list.length} files` : ''}
                    </button>
                  </div>
                </div>
              )}
              {targets.some((x) => x.unavailable) && engine && !engine.libreoffice && (
                <p className="mt-3 text-xs text-mute">
                  More formats (DOC, ODT, RTF, PPTX, XLS…) unlock when the free{' '}
                  <button className="text-accent underline" onClick={() => window.api.shell.external('https://www.libreoffice.org/download/download-libreoffice/')}>LibreOffice</button>{' '}
                  suite is installed.
                </p>
              )}
            </div>
          </Reveal>
        )
      })}
    </div>
  )
}

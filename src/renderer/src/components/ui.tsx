import { ReactNode, useState, DragEvent } from 'react'
import { UploadCloud } from 'lucide-react'

export function Segmented<T extends string>(props: {
  value: T
  onChange(v: T): void
  options: { value: NoInfer<T>; label: ReactNode }[]
  className?: string
}) {
  return (
    <div className={`inline-flex rounded-lg border border-line bg-raised p-0.5 ${props.className ?? ''}`} role="tablist">
      {props.options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={props.value === o.value}
          onClick={() => props.onChange(o.value)}
          className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition ${
            props.value === o.value ? 'bg-panel text-ink shadow-sm' : 'text-mute hover:text-ink'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle(props: { checked: boolean; onChange(v: boolean): void; label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button
        role="switch"
        aria-checked={props.checked}
        onClick={() => props.onChange(!props.checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition ${props.checked ? 'bg-accent' : 'bg-line'}`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${props.checked ? 'left-[18px]' : 'left-0.5'}`} />
      </button>
      <span>
        <span className="block text-sm">{props.label}</span>
        {props.hint && <span className="block text-xs text-mute">{props.hint}</span>}
      </span>
    </label>
  )
}

export function Field(props: { label: string; children: ReactNode; className?: string; hint?: ReactNode }) {
  return (
    <div className={props.className}>
      <span className="label">{props.label}</span>
      {props.children}
      {props.hint && <p className="mt-1 text-xs text-mute">{props.hint}</p>}
    </div>
  )
}

export function Progress({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'ok' | 'bad' }) {
  const bar = tone === 'ok' ? 'bg-ok' : tone === 'bad' ? 'bg-bad' : ''
  const grad = tone === 'accent' ? { backgroundImage: 'linear-gradient(90deg, rgb(var(--accent)), rgb(var(--accent2)))' } : undefined
  return (
    <div className={`h-1.5 w-full rounded-full bg-raised ${value < 0 ? 'indeterminate' : 'overflow-hidden'}`}>
      <div
        className={`h-full rounded-full transition-[width] duration-200 ${bar}`}
        style={{ ...grad, width: value < 0 ? undefined : `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  )
}

export function PageHeader(props: { title: string; subtitle: string; right?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{props.title}</h1>
        <p className="mt-1 text-mute">{props.subtitle}</p>
      </div>
      {props.right}
    </div>
  )
}

/** Drag-and-drop target that resolves dropped files to real paths. */
export function DropZone(props: {
  onFiles(paths: string[]): void
  onBrowse(): void
  title: string
  hint: string
  compact?: boolean
}) {
  const [over, setOver] = useState(false)
  const drop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    const paths = Array.from(e.dataTransfer.files).map((f) => window.api.util.pathForFile(f)).filter(Boolean)
    if (paths.length) props.onFiles(paths)
  }
  return (
    <button
      onClick={props.onBrowse}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={`flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed text-center transition ${
        props.compact ? 'gap-1 py-5' : 'gap-2 py-14'
      } ${over ? 'border-accent bg-accent/10' : 'border-line bg-panel hover:border-mute/60'}`}
    >
      <UploadCloud className={`${props.compact ? 'h-6 w-6' : 'h-10 w-10'} text-accent`} strokeWidth={1.5} />
      <span className={`font-medium ${props.compact ? '' : 'text-base'}`}>{props.title}</span>
      <span className="text-xs text-mute">{props.hint}</span>
    </button>
  )
}

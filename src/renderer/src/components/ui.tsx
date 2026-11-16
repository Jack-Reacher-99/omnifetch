import { ReactNode, useId, useState, DragEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronDown, UploadCloud } from 'lucide-react'

export const EASE = [0.2, 0.8, 0.2, 1] as const

/** Fades and lifts its children into place; `i` staggers siblings. */
export function Reveal(props: { children: ReactNode; i?: number; className?: string }) {
  return (
    <motion.div
      className={props.className}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8, transition: { duration: 0.15 } }}
      transition={{ duration: 0.45, ease: EASE, delay: (props.i ?? 0) * 0.06 }}
    >
      {props.children}
    </motion.div>
  )
}

/** Animates its height open and closed. */
export function Collapse(props: { open: boolean; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {props.open && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.32, ease: EASE }}
          style={{ overflow: 'hidden' }}
        >
          {props.children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function Segmented<T extends string>(props: {
  value: T
  onChange(v: T): void
  options: { value: NoInfer<T>; label: ReactNode }[]
  className?: string
}) {
  const id = useId()
  return (
    <div className={`inline-flex rounded-xl border border-line/70 p-1 ${props.className ?? ''}`} style={{ background: 'rgb(var(--raised) / 0.55)' }} role="tablist">
      {props.options.map((o) => {
        const on = props.value === o.value
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={on}
            onClick={() => props.onChange(o.value)}
            className={`relative inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold transition-colors ${on ? 'text-white' : 'text-mute hover:text-ink'}`}
          >
            {on && <motion.span layoutId={`seg-${id}`} className="bg-brand absolute inset-0 rounded-lg shadow-lg shadow-accent2/30" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
            <span className="relative z-10 inline-flex items-center gap-1.5">{o.label}</span>
          </button>
        )
      })}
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
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors duration-300 ${props.checked ? 'bg-brand' : 'bg-line'}`}
      >
        <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 32 }} className="absolute top-1 h-4 w-4 rounded-full bg-white shadow" style={{ left: props.checked ? 24 : 4 }} />
      </button>
      <span>
        <span className="block text-sm">{props.label}</span>
        {props.hint && <span className="block text-xs text-mute">{props.hint}</span>}
      </span>
    </label>
  )
}

/** A tappable on/off chip, for options that sit side by side. */
export function Pill(props: { checked: boolean; onChange(v: boolean): void; children: ReactNode; title?: string }) {
  return (
    <button
      role="switch"
      aria-checked={props.checked}
      title={props.title}
      onClick={() => props.onChange(!props.checked)}
      className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-all duration-200 active:scale-95 ${
        props.checked ? 'border-accent/70 text-ink shadow-[0_0_18px_-6px_rgb(var(--accent))]' : 'border-line/80 text-mute hover:border-mute/60 hover:text-ink'
      }`}
      style={{ background: props.checked ? 'rgb(var(--accent) / 0.16)' : 'rgb(var(--raised) / 0.5)' }}
    >
      <span className={`grid h-4 w-4 place-items-center rounded-full transition-all duration-200 ${props.checked ? 'bg-brand scale-100' : 'scale-90 border border-mute/50'}`}>
        {props.checked && <Check className="pop h-3 w-3 text-white" strokeWidth={3} />}
      </span>
      {props.children}
    </button>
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

export function Progress({ value }: { value: number }) {
  return (
    <div className={`bar ${value < 0 ? 'indeterminate' : ''}`}>
      <div style={{ width: value < 0 ? undefined : `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  )
}

export function PageHeader(props: { title: ReactNode; subtitle: string; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-3xl font-bold md:text-4xl">{props.title}</h1>
        <p className="mt-1.5 max-w-xl text-mute">{props.subtitle}</p>
      </div>
      {props.right}
    </div>
  )
}

/** A titled group that opens and closes. */
export function Accordion(props: { title: ReactNode; open: boolean; onToggle(): void; children: ReactNode; badge?: ReactNode }) {
  return (
    <div>
      <button onClick={props.onToggle} aria-expanded={props.open} className="group flex w-full items-center gap-2 py-1 text-left text-sm font-semibold text-mute transition-colors hover:text-ink">
        <motion.span animate={{ rotate: props.open ? 180 : 0 }} transition={{ duration: 0.25 }}><ChevronDown className="h-4 w-4" /></motion.span>
        {props.title}
        {props.badge}
        <span className="ml-2 h-px flex-1 bg-line/70 transition-colors group-hover:bg-accent/50" />
      </button>
      <Collapse open={props.open}>{props.children}</Collapse>
    </div>
  )
}

/** Drag-and-drop target that resolves dropped files to real paths. */
export function DropZone(props: { onFiles(paths: string[]): void; onBrowse(): void; title: string; hint: string; compact?: boolean }) {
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
      className={`card group flex w-full flex-col items-center justify-center border-2 border-dashed text-center transition-all duration-300 ${
        props.compact ? 'gap-1 py-5' : 'gap-2 py-16'
      } ${over ? 'scale-[1.01] !border-accent shadow-[0_0_60px_-20px_rgb(var(--accent))]' : 'hover:!border-accent/60'}`}
    >
      <span className={`bg-brand grid place-items-center rounded-2xl text-white shadow-lg shadow-accent2/40 ${props.compact ? 'h-9 w-9' : 'float h-16 w-16'}`}>
        <UploadCloud className={props.compact ? 'h-5 w-5' : 'h-8 w-8'} strokeWidth={1.7} />
      </span>
      <span className={`font-display font-semibold ${props.compact ? '' : 'mt-2 text-lg'}`}>{props.title}</span>
      <span className="text-xs text-mute">{props.hint}</span>
    </button>
  )
}

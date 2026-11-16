import { ReactNode, useId, useState, DragEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronDown, UploadCloud } from 'lucide-react'

export const EASE = [0.2, 0.8, 0.2, 1] as const
/** A springy settle, like a mechanism clicking into place. */
export const SPRING = { type: 'spring', stiffness: 520, damping: 30 } as const

/** Drops its children into place; `i` staggers siblings. */
export function Reveal(props: { children: ReactNode; i?: number; className?: string }) {
  return (
    <motion.div
      className={props.className}
      initial={{ opacity: 0, y: 22, rotate: -0.6 }}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      exit={{ opacity: 0, y: -10, transition: { duration: 0.12 } }}
      transition={{ type: 'spring', stiffness: 380, damping: 26, delay: (props.i ?? 0) * 0.07 }}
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
          transition={{ duration: 0.3, ease: EASE }}
          style={{ overflow: 'hidden' }}
        >
          {props.children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

/** A bank of interlocked keys: pressing one releases the others. */
export function Segmented<T extends string>(props: {
  value: T
  onChange(v: T): void
  options: { value: NoInfer<T>; label: ReactNode }[]
  className?: string
}) {
  return (
    <div className={`inline-flex gap-1.5 ${props.className ?? ''}`} role="tablist">
      {props.options.map((o) => {
        const on = props.value === o.value
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={on}
            aria-pressed={on}
            onClick={() => props.onChange(o.value)}
            className={`btn !h-9 !px-3.5 ${on ? 'bg-accent text-onaccent' : 'bg-raised text-ink'}`}
          >
            <span className={`led ${on ? 'on' : ''}`} style={on ? { background: 'rgb(var(--onaccent))', boxShadow: 'none' } : undefined} />
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

/** A slide switch with a lamp. */
export function Toggle(props: { checked: boolean; onChange(v: boolean): void; label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button
        role="switch"
        aria-checked={props.checked}
        onClick={() => props.onChange(!props.checked)}
        className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-lg border-2 border-edge transition-colors duration-200 ${props.checked ? 'bg-accent' : 'bg-bg'}`}
        style={{ boxShadow: 'inset 0 3px 0 rgb(var(--edge) / 0.25)' }}
      >
        <motion.span
          layout
          transition={SPRING}
          className="absolute top-[1px] h-[22px] w-5 rounded-[5px] border-2 border-edge bg-panel"
          style={{ left: props.checked ? 23 : 1, boxShadow: '0 2px 0 rgb(var(--edge))' }}
        />
      </button>
      <span>
        <span className="block text-sm font-semibold">{props.label}</span>
        {props.hint && <span className="block text-xs text-mute">{props.hint}</span>}
      </span>
    </label>
  )
}

/** A latching key with a lamp, for options that sit side by side. */
export function Pill(props: { checked: boolean; onChange(v: boolean): void; children: ReactNode; title?: string }) {
  return (
    <button
      role="switch"
      aria-checked={props.checked}
      aria-pressed={props.checked}
      title={props.title}
      onClick={() => props.onChange(!props.checked)}
      className={`btn !h-9 !rounded-lg !px-3 !text-[13px] ${props.checked ? 'bg-panel text-ink' : 'bg-raised text-mute'}`}
    >
      <span className={`led ${props.checked ? 'on' : ''}`} />
      {props.children}
    </button>
  )
}

export function Field(props: { label: string; children: ReactNode; className?: string; hint?: ReactNode }) {
  return (
    <div className={props.className}>
      <span className="label">{props.label}</span>
      {props.children}
      {props.hint && <p className="mt-1.5 text-xs text-mute">{props.hint}</p>}
    </div>
  )
}

export function Progress({ value }: { value: number }) {
  return (
    <div className={`bar ${value < 0 ? 'indeterminate' : ''}`} role="progressbar" aria-valuenow={value < 0 ? undefined : Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: value < 0 ? undefined : `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  )
}

export function PageHeader(props: { title: ReactNode; subtitle: string; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-4xl font-extrabold md:text-5xl">{props.title}</h1>
        <p className="mt-1.5 max-w-xl text-mute">{props.subtitle}</p>
      </div>
      {props.right}
    </div>
  )
}

/** A titled group that opens and closes. */
export function Accordion(props: { title: ReactNode; open: boolean; onToggle(): void; children: ReactNode }) {
  return (
    <div>
      <button onClick={props.onToggle} aria-expanded={props.open} className="group flex w-full items-center gap-2 py-1 text-left font-mono text-xs font-bold uppercase tracking-[0.12em] text-mute transition-colors hover:text-ink">
        <motion.span animate={{ rotate: props.open ? 180 : 0 }} transition={SPRING}><ChevronDown className="h-4 w-4" /></motion.span>
        {props.title}
        <span className="ml-2 h-0.5 flex-1 rounded bg-line transition-colors group-hover:bg-accent" />
      </button>
      <Collapse open={props.open}>{props.children}</Collapse>
    </div>
  )
}

/** Level meter: five bars that dance while something is running. */
export function Vu({ active }: { active: boolean }) {
  return <span className={`vu flex h-4 items-end gap-[3px] ${active ? 'go' : ''}`} aria-hidden><i /><i /><i /><i /><i /></span>
}

/**
 * A cassette whose reels turn while work is in progress. Tape moves from the
 * left reel to the right as `progress` (0-100) grows; -1 means unknown.
 */
export function Cassette(props: { progress: number; running: boolean; state?: 'ok' | 'bad' | 'idle'; image?: string; size?: 'sm' | 'lg' }) {
  const p = props.progress < 0 ? 0.5 : Math.min(1, Math.max(0, props.progress / 100))
  const lg = props.size === 'lg'
  const w = lg ? 132 : 84
  const reel = (frac: number) => {
    const d = (lg ? 16 : 11) + frac * (lg ? 22 : 13)
    return (
      <span className="grid place-items-center rounded-full bg-edge transition-all duration-500" style={{ width: d, height: d }}>
        <span className={`reel ${props.running ? 'go' : ''} relative block rounded-full bg-panel`} style={{ width: lg ? 14 : 9, height: lg ? 14 : 9 }}>
          <span className="absolute left-1/2 top-0 h-full w-[2px] -translate-x-1/2 bg-edge" />
          <span className="absolute left-0 top-1/2 h-[2px] w-full -translate-y-1/2 bg-edge" />
        </span>
      </span>
    )
  }
  return (
    <span className="relative block shrink-0 overflow-hidden rounded-lg border-2 border-edge bg-raised" style={{ width: w, height: w * 0.64, boxShadow: '0 3px 0 rgb(var(--edge))' }} aria-hidden>
      {/* label */}
      <span className="absolute inset-x-[5px] top-[4px] block overflow-hidden rounded-[3px] border-2 border-edge bg-accent" style={{ height: '34%' }}>
        {props.image ? <img src={props.image} alt="" className="h-full w-full object-cover" /> : <span className="block h-full w-full" style={{ background: 'repeating-linear-gradient(90deg, rgb(var(--accent)) 0 8px, rgb(var(--accent2)) 8px 16px)' }} />}
      </span>
      {/* window with the two reels */}
      <span className="absolute inset-x-[12%] bottom-[10%] flex items-center justify-between rounded-md border-2 border-edge bg-bg px-[6%]" style={{ height: '44%' }}>
        {reel(1 - p)}
        {reel(p)}
      </span>
      {props.state && props.state !== 'idle' && <span className={`led ${props.state} pop absolute right-[3px] top-[3px]`} />}
    </span>
  )
}

/** Drag-and-drop target that resolves dropped files to real paths. */
export function DropZone(props: { onFiles(paths: string[]): void; onBrowse(): void; title: string; hint: string; compact?: boolean }) {
  const [over, setOver] = useState(false)
  const id = useId()
  const drop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    const paths = Array.from(e.dataTransfer.files).map((f) => window.api.util.pathForFile(f)).filter(Boolean)
    if (paths.length) props.onFiles(paths)
  }
  return (
    <button
      aria-describedby={id}
      onClick={props.onBrowse}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={`card group flex w-full flex-col items-center justify-center !border-dashed text-center transition-transform duration-150 ${props.compact ? 'gap-1 py-5' : 'gap-2 py-14'} ${over ? 'translate-y-1 !bg-raised' : 'hover:-translate-y-0.5'}`}
      style={over ? { boxShadow: '0 1px 0 rgb(var(--edge)), 0 0 0 4px rgb(var(--accent))' } : undefined}
    >
      <span className={`grid place-items-center rounded-2xl border-2 border-edge bg-accent text-onaccent ${props.compact ? 'h-9 w-9' : 'float h-16 w-16'}`} style={{ boxShadow: '0 4px 0 rgb(var(--edge))' }}>
        <UploadCloud className={props.compact ? 'h-5 w-5' : 'h-8 w-8'} strokeWidth={2} />
      </span>
      <span className={`font-display font-extrabold ${props.compact ? '' : 'mt-3 text-2xl'}`}>{props.title}</span>
      <span id={id} className="text-xs text-mute">{props.hint}</span>
    </button>
  )
}

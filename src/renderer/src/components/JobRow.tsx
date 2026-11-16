import { motion } from 'motion/react'
import { AlertCircle, Check, Clock, Download, FileOutput, FolderOpen, Play, RotateCw, Scissors, Trash2, X, XCircle } from 'lucide-react'
import type { Job } from '@shared/types'
import { useStore } from '../store'
import { EASE, Progress } from './ui'

const KIND = { download: Download, convert: FileOutput, split: Scissors }

export function JobRow({ job }: { job: Job }) {
  const Icon = KIND[job.kind]
  const active = job.status === 'running' || job.status === 'queued'
  const first = job.outputs[0]
  const canRetry = job.retryable && (job.status === 'error' || job.status === 'canceled')
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 14, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 40, transition: { duration: 0.2 } }}
      transition={{ duration: 0.35, ease: EASE }}
      className="card flex items-center gap-3 !rounded-2xl p-3"
    >
      <div className="relative shrink-0">
        {job.thumbnail ? (
          <img src={job.thumbnail} alt="" className="h-12 w-20 rounded-xl bg-raised object-cover" />
        ) : (
          <div className="grid h-11 w-11 place-items-center rounded-xl text-accent" style={{ background: 'rgb(var(--accent) / 0.14)' }}>
            <Icon className="h-5 w-5" strokeWidth={1.75} />
          </div>
        )}
        {job.status === 'done' && (
          <span className="pop absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-ok text-bg ring-2 ring-bg"><Check className="h-3 w-3" strokeWidth={3.5} /></span>
        )}
        {job.status === 'running' && <span className="pulse bg-brand absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-bg" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate font-medium" title={job.title}>{job.title}</p>
          {job.subtitle && <span className="chip hidden shrink-0 sm:inline-flex">{job.subtitle}</span>}
        </div>
        {job.status === 'running' && (
          <>
            <div className="mt-2"><Progress value={job.progress} /></div>
            <p className="mt-1.5 flex gap-3 text-xs text-mute">
              <span className="font-medium text-ink">{job.progress >= 0 ? `${job.progress.toFixed(0)}%` : '…'}</span>
              <span>{job.stage ?? 'Working'}</span>
              {job.speed && <span>{job.speed}</span>}
              {job.eta && <span>{job.eta} left</span>}
            </p>
          </>
        )}
        {job.status === 'queued' && <p className="mt-1 flex items-center gap-1 text-xs text-mute"><Clock className="h-3.5 w-3.5" /> Waiting in queue</p>}
        {job.status === 'done' && (
          <p className="mt-1 truncate text-xs text-ok">
            {job.outputs.length > 1 ? `${job.outputs.length} files saved` : (job.outputNames?.[0] ?? first?.split(/[\\/]/).pop())}
          </p>
        )}
        {job.status === 'error' && (
          <p className="mt-1 flex items-start gap-1 text-xs text-bad" title={job.error}>
            <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" /> <span className="line-clamp-2 select-text">{job.error}</span>
          </p>
        )}
        {job.status === 'canceled' && <p className="mt-1 flex items-center gap-1 text-xs text-mute"><XCircle className="h-3.5 w-3.5" /> Canceled</p>}
      </div>
      <div className="flex shrink-0 items-center">
        {job.status === 'done' && first && (
          <>
            <button className="btn-ghost !px-2.5" title="Play" aria-label="Play" onClick={() => useStore.getState().play(job)}><Play className="h-4 w-4" /></button>
            <button className="btn-ghost !px-2.5" title="Show in folder" aria-label="Show in folder" onClick={() => window.api.shell.reveal(first)}><FolderOpen className="h-4 w-4" /></button>
          </>
        )}
        {canRetry && <button className="btn-ghost !px-2.5" title="Try again" aria-label="Try again" onClick={() => window.api.jobs.retry(job.id)}><RotateCw className="h-4 w-4" /></button>}
        {active ? (
          <button className="btn-ghost !px-2.5" title="Cancel" aria-label="Cancel" onClick={() => window.api.jobs.cancel(job.id)}><X className="h-4 w-4" /></button>
        ) : (
          <button className="btn-ghost !px-2.5" title="Remove from list" aria-label="Remove from list" onClick={() => window.api.jobs.remove(job.id)}><Trash2 className="h-4 w-4" /></button>
        )}
      </div>
    </motion.div>
  )
}

import { AlertCircle, CheckCircle2, Clock, Download, FileOutput, FolderOpen, Play, Scissors, Trash2, X, XCircle } from 'lucide-react'
import type { Job } from '@shared/types'
import { Progress } from './ui'

const KIND = { download: Download, convert: FileOutput, split: Scissors }

export function JobRow({ job, compact }: { job: Job; compact?: boolean }) {
  const Icon = KIND[job.kind]
  const active = job.status === 'running' || job.status === 'queued'
  const first = job.outputs[0]
  return (
    <div className="card fade-in flex items-center gap-3 p-3">
      {job.thumbnail && !compact ? (
        <img src={job.thumbnail} alt="" className="h-12 w-20 shrink-0 rounded-lg object-cover bg-raised" />
      ) : (
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-raised text-accent">
          <Icon className="h-5 w-5" strokeWidth={1.75} />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate font-medium" title={job.title}>{job.title}</p>
          {job.subtitle && <span className="chip shrink-0">{job.subtitle}</span>}
        </div>
        {job.status === 'running' && (
          <>
            <div className="mt-2"><Progress value={job.progress} /></div>
            <p className="mt-1 flex gap-3 text-xs text-mute">
              <span>{job.stage ?? 'Working'}{job.progress >= 0 ? ` · ${job.progress.toFixed(0)}%` : ''}</span>
              {job.speed && <span>{job.speed}</span>}
              {job.eta && <span>{job.eta} left</span>}
            </p>
          </>
        )}
        {job.status === 'queued' && <p className="mt-1 flex items-center gap-1 text-xs text-mute"><Clock className="h-3.5 w-3.5" /> Waiting in queue</p>}
        {job.status === 'done' && (
          <p className="mt-1 flex items-center gap-1 truncate text-xs text-ok">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{job.outputs.length > 1 ? `${job.outputs.length} files saved` : (job.outputNames?.[0] ?? first?.split(/[\\/]/).pop())}</span>
          </p>
        )}
        {job.status === 'error' && (
          <p className="mt-1 flex items-start gap-1 text-xs text-bad" title={job.error}>
            <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" /> <span className="line-clamp-2 select-text">{job.error}</span>
          </p>
        )}
        {job.status === 'canceled' && <p className="mt-1 flex items-center gap-1 text-xs text-mute"><XCircle className="h-3.5 w-3.5" /> Canceled</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {job.status === 'done' && first && (
          <>
            <button className="btn-ghost !px-2" title="Open file" aria-label="Open file" onClick={() => window.api.shell.open(first)}><Play className="h-4 w-4" /></button>
            <button className="btn-ghost !px-2" title="Show in folder" aria-label="Show in folder" onClick={() => window.api.shell.reveal(first)}><FolderOpen className="h-4 w-4" /></button>
          </>
        )}
        {active ? (
          <button className="btn-ghost !px-2" title="Cancel" aria-label="Cancel" onClick={() => window.api.jobs.cancel(job.id)}><X className="h-4 w-4" /></button>
        ) : (
          <button className="btn-ghost !px-2" title="Remove from list" aria-label="Remove from list" onClick={() => window.api.jobs.remove(job.id)}><Trash2 className="h-4 w-4" /></button>
        )}
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { AlertCircle, Download, FolderOpen, KeyRound, Play, RotateCw, Square, Trash2, X } from 'lucide-react'
import type { Job } from '@shared/types'
import { signInHint } from '@shared/accounts'
import { fmtTime } from '@shared/formats'
import { isMobile, isWeb, useStore } from '../store'
import { Cassette, Progress } from './ui'

const KIND = { download: 'DL', convert: 'CONV', split: 'CUT' }

/** Re-renders every second while `on`, for running clocks. */
function useTick(on: boolean): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [on])
  return now
}

async function signInAndRetry(job: Job) {
  if (job.url && (await useStore.getState().signInFor(job.url))) window.api.jobs.retry(job.id)
}

export function JobRow({ job }: { job: Job }) {
  const active = job.status === 'running' || job.status === 'queued'
  const first = job.outputs[0]
  const canRetry = job.retryable && (job.status === 'error' || job.status === 'canceled')
  const state = job.status === 'done' ? 'ok' : job.status === 'error' ? 'bad' : 'idle'
  const recording = job.live && job.status === 'running'
  // Before the first bytes arrive (connecting, or waiting for a scheduled start) nothing is being recorded yet.
  const standby = recording && !job.stopping && !job.stage?.startsWith('Recording')
  const now = useTick(!!recording)
  const hint = job.status === 'error' && job.url && !isWeb() ? signInHint(job.error) : null
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 18, rotate: -0.8 }}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      exit={{ opacity: 0, x: 60, rotate: 2, transition: { duration: 0.18 } }}
      transition={{ type: 'spring', stiffness: 420, damping: 28 }}
      className="card flex items-center gap-3 !rounded-2xl p-3"
    >
      <Cassette progress={job.status === 'done' ? 100 : job.progress} running={job.status === 'running'} state={state} image={job.thumbnail} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate font-bold" title={job.title}>{job.title}</p>
          {job.subtitle && <span className="chip hidden shrink-0 sm:inline-flex">{job.subtitle}</span>}
        </div>
        {recording && (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 font-mono text-[11px] font-semibold uppercase">
            {standby ? (
              <span className="flex items-center gap-1.5 text-mute"><span className="led on" />Standby</span>
            ) : (
              <span className="flex items-center gap-1.5 text-bad"><span className={`led bad ${job.stopping ? '' : 'blink'}`} />{job.stopping ? 'Saving' : 'Rec'} {fmtTime(Math.max(0, Math.floor((now - (job.startedAt ?? now)) / 1000)))}</span>
            )}
            <span className="text-mute">{job.stage ?? 'Recording'}</span>
            {job.speed && !job.stopping && <span className="text-mute">{job.speed}</span>}
          </p>
        )}
        {job.status === 'running' && !recording && (
          <>
            <div className="mt-2"><Progress value={job.progress} /></div>
            <p className="mt-1.5 flex flex-wrap gap-x-3 font-mono text-[11px] font-semibold uppercase text-mute">
              <span className="text-accent">{job.progress >= 0 ? `${job.progress.toFixed(0).padStart(2, '0')}%` : '--%'}</span>
              <span>{job.stage ?? 'Working'}</span>
              {job.speed && <span>{job.speed}</span>}
              {job.eta && <span>{job.eta} left</span>}
            </p>
          </>
        )}
        {job.status === 'queued' && <p className="mt-1 font-mono text-[11px] font-semibold uppercase text-mute">{KIND[job.kind]} · waiting in queue</p>}
        {job.status === 'done' && (
          <p className="mt-1 truncate font-mono text-[11px] font-semibold text-ok">
            ✓ {job.outputs.length > 1 ? `${job.outputs.length} files saved` : (job.outputNames?.[0] ?? first?.split(/[\\/]/).pop())}
          </p>
        )}
        {job.status === 'error' && (
          <p className="mt-1 flex items-start gap-1 text-xs font-medium text-bad" title={job.error}>
            <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" /> <span className="line-clamp-2 select-text">{job.error}</span>
          </p>
        )}
        {job.status === 'canceled' && <p className="mt-1 font-mono text-[11px] font-semibold uppercase text-mute">Stopped</p>}
      </div>
      <div className="flex shrink-0 items-center">
        {job.status === 'done' && first && (
          <>
            <button className="btn-ghost !px-2.5" title="Play" aria-label="Play" onClick={() => useStore.getState().play(job)}><Play className="h-4 w-4" /></button>
            {isWeb() ? (
              <button className="btn-ghost !px-2.5" title="Save to my device" aria-label="Save to my device" onClick={() => job.outputs.forEach((o) => window.api.shell.reveal(o))}><Download className="h-4 w-4" /></button>
            ) : (
              !isMobile() && <button className="btn-ghost !px-2.5" title="Show in folder" aria-label="Show in folder" onClick={() => window.api.shell.reveal(first)}><FolderOpen className="h-4 w-4" /></button>
            )}
          </>
        )}
        {hint && (
          <button className="btn-soft !h-8 !px-2.5 !text-xs" title={hint === 'age' ? 'This video is age-restricted. Sign in with an adult account to download it.' : 'Sign in, then try again'} onClick={() => void signInAndRetry(job)}>
            <KeyRound className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Sign in</span>
          </button>
        )}
        {recording && !job.stopping && (
          <button className="btn-soft !h-8 !px-2.5 !text-xs" title="Stop recording and keep what was recorded" aria-label="Stop and save" onClick={() => window.api.jobs.stop(job.id)}>
            <Square className="h-3 w-3 fill-current" /> <span className="hidden sm:inline">Stop &amp; save</span>
          </button>
        )}
        {canRetry && <button className="btn-ghost !px-2.5" title="Try again" aria-label="Try again" onClick={() => window.api.jobs.retry(job.id)}><RotateCw className="h-4 w-4" /></button>}
        {active ? (
          <button className="btn-ghost !px-2.5" title={recording ? 'Discard the recording' : 'Cancel'} aria-label={recording ? 'Discard the recording' : 'Cancel'} disabled={job.stopping} onClick={() => window.api.jobs.cancel(job.id)}><X className="h-4 w-4" /></button>
        ) : (
          <button className="btn-ghost !px-2.5" title="Remove from list" aria-label="Remove from list" onClick={() => window.api.jobs.remove(job.id)}><Trash2 className="h-4 w-4" /></button>
        )}
      </div>
    </motion.div>
  )
}

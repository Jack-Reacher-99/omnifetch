import { useState } from 'react'
import { AnimatePresence } from 'motion/react'
import { Inbox, Search, Trash2, XCircle } from 'lucide-react'
import type { JobKind } from '@shared/types'
import { isMobile, useStore } from '../store'
import { PageHeader, Reveal, Segmented } from '../components/ui'
import { JobRow } from '../components/JobRow'

type Filter = 'all' | JobKind

export default function Activity() {
  const jobs = useStore((s) => s.jobs)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const list = jobs.filter((j) => (filter === 'all' || j.kind === filter) && (!q || j.title.toLowerCase().includes(q)))
  const active = list.filter((j) => j.status === 'running' || j.status === 'queued')
  const finished = list.filter((j) => j.status !== 'running' && j.status !== 'queued').reverse()
  const overall = active.length ? active.reduce((n, j) => n + (j.status === 'running' ? Math.max(0, j.progress) : 0), 0) / active.length : 0

  return (
    <div>
      <PageHeader
        title={<>Activity</>}
        subtitle="Everything that is running, queued or finished."
        right={
          <div className="flex gap-2">
            {active.length > 1 && (
              <button className="btn-soft" onClick={() => active.forEach((j) => window.api.jobs.cancel(j.id))}><XCircle className="h-4 w-4" /> Cancel all</button>
            )}
            {finished.length > 0 && (
              <button className="btn-soft" onClick={() => window.api.jobs.clearFinished()}><Trash2 className="h-4 w-4" /> Clear finished</button>
            )}
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        {!isMobile() && (
          <Segmented<Filter>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'download', label: 'Downloads' },
              { value: 'convert', label: 'Conversions' },
              { value: 'split', label: 'Trim & split' }
            ]}
          />
        )}
        {jobs.length > 4 && (
          <div className="relative min-w-40 flex-1">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-mute" />
            <input className="field pl-9" placeholder="Search by title" aria-label="Search activity" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        )}
      </div>

      {!list.length && (
        <Reveal className="card mt-5 flex flex-col items-center gap-3 px-6 py-16 text-center text-mute">
          <span className="float grid h-16 w-16 place-items-center rounded-3xl" style={{ background: 'rgb(var(--accent) / 0.14)' }}><Inbox className="h-8 w-8 text-accent" strokeWidth={1.5} /></span>
          <p>{q ? 'Nothing matches that search.' : 'Nothing here yet. Start a download and it will show up here.'}</p>
        </Reveal>
      )}
      {active.length > 0 && (
        <section className="mt-6">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-mute">In progress · {active.length}</h2>
            <span className="font-display text-sm font-semibold text-grad">{overall.toFixed(0)}% overall</span>
          </div>
          <div className="flex flex-col gap-2"><AnimatePresence initial={false}>{active.map((j) => <JobRow key={j.id} job={j} />)}</AnimatePresence></div>
        </section>
      )}
      {finished.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-mute">Finished · {finished.length}</h2>
          <div className="flex flex-col gap-2"><AnimatePresence initial={false}>{finished.slice(0, 150).map((j) => <JobRow key={j.id} job={j} />)}</AnimatePresence></div>
        </section>
      )}
    </div>
  )
}

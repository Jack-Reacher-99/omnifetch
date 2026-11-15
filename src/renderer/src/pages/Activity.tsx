import { useState } from 'react'
import { Inbox, Trash2 } from 'lucide-react'
import type { JobKind } from '@shared/types'
import { useStore } from '../store'
import { PageHeader, Segmented } from '../components/ui'
import { JobRow } from '../components/JobRow'

type Filter = 'all' | JobKind

export default function Activity() {
  const jobs = useStore((s) => s.jobs)
  const [filter, setFilter] = useState<Filter>('all')
  const list = jobs.filter((j) => filter === 'all' || j.kind === filter)
  const active = list.filter((j) => j.status === 'running' || j.status === 'queued')
  const finished = list.filter((j) => j.status !== 'running' && j.status !== 'queued').reverse()

  return (
    <div>
      <PageHeader
        title="Activity"
        subtitle="Everything that is running, queued or finished."
        right={
          finished.length > 0 ? (
            <button className="btn-soft" onClick={() => window.api.jobs.clearFinished()}><Trash2 className="h-4 w-4" /> Clear finished</button>
          ) : undefined
        }
      />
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
      {!list.length && (
        <div className="card mt-4 flex flex-col items-center gap-2 py-16 text-mute">
          <Inbox className="h-9 w-9" strokeWidth={1.4} />
          <p>Nothing here yet. Start a download or conversion and it will show up here.</p>
        </div>
      )}
      {active.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-mute">In progress · {active.length}</h2>
          <div className="flex flex-col gap-2">{active.map((j) => <JobRow key={j.id} job={j} />)}</div>
        </section>
      )}
      {finished.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-mute">Finished · {finished.length}</h2>
          <div className="flex flex-col gap-2">{finished.map((j) => <JobRow key={j.id} job={j} />)}</div>
        </section>
      )}
    </div>
  )
}

import { useEffect } from 'react'
import { Activity as ActivityIcon, ArrowDownToLine, FileOutput, Scissors, Settings as SettingsIcon } from 'lucide-react'
import { Page, isMobile, useStore } from './store'
import Download from './pages/Download'
import Split from './pages/Split'
import Convert from './pages/Convert'
import Activity from './pages/Activity'
import Settings from './pages/Settings'

const NAV: { id: Page; label: string; icon: typeof ActivityIcon }[] = [
  { id: 'download', label: 'Download', icon: ArrowDownToLine },
  { id: 'split', label: 'Trim & Split', icon: Scissors },
  { id: 'convert', label: 'Convert', icon: FileOutput },
  { id: 'activity', label: 'Activity', icon: ActivityIcon }
]

export default function App() {
  const { page, go, init, settings, jobs, toasts } = useStore()
  useEffect(() => void init(), [init])
  if (!settings) return null
  const nav = isMobile() ? NAV.filter((n) => n.id === 'download' || n.id === 'activity') : NAV
  const active = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length

  const item = (id: Page, label: string, Icon: typeof ActivityIcon) => (
    <button
      key={id}
      onClick={() => go(id)}
      aria-current={page === id ? 'page' : undefined}
      className={`flex h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium transition ${
        page === id ? 'bg-accent/15 text-ink' : 'text-mute hover:bg-raised hover:text-ink'
      }`}
    >
      <Icon className={`h-[18px] w-[18px] ${page === id ? 'text-accent' : ''}`} strokeWidth={1.9} />
      <span className="flex-1 text-left">{label}</span>
      {id === 'activity' && active > 0 && (
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white">{active}</span>
      )}
    </button>
  )

  return (
    <div className="flex h-full">
      <aside className="hidden w-56 shrink-0 flex-col border-r border-line bg-panel p-3 md:flex">
        <div className="mb-5 flex items-center gap-2.5 px-2 pt-2">
          <div
            className="grid h-9 w-9 place-items-center rounded-xl text-white shadow-lg shadow-accent/30"
            style={{ backgroundImage: 'linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent2)))' }}
          >
            <ArrowDownToLine className="h-5 w-5" strokeWidth={2.4} />
          </div>
          <div>
            <p className="text-[15px] font-semibold leading-tight tracking-tight">OmniFetch</p>
            <p className="text-[11px] leading-tight text-mute">Download · Cut · Convert</p>
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-1">{nav.map((n) => item(n.id, n.label, n.icon))}</nav>
        {item('settings', 'Settings', SettingsIcon)}
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="safe-top mx-auto max-w-4xl px-4 pb-28 pt-5 md:px-8 md:py-7">
          {/* Pages stay mounted so in-progress input survives switching tabs. */}
          <div hidden={page !== 'download'}><Download /></div>
          {!isMobile() && <div hidden={page !== 'split'}><Split /></div>}
          {!isMobile() && <div hidden={page !== 'convert'}><Convert /></div>}
          {page === 'activity' && <Activity />}
          {page === 'settings' && <Settings />}
        </div>
      </main>

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-panel md:hidden" aria-label="Sections">
        {[...nav, { id: 'settings' as Page, label: 'Settings', icon: SettingsIcon }].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => go(id)}
            aria-current={page === id ? 'page' : undefined}
            className={`relative flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-medium ${page === id ? 'text-accent' : 'text-mute'}`}
          >
            <Icon className="h-5 w-5" strokeWidth={1.9} />
            {label}
            {id === 'activity' && active > 0 && (
              <span className="absolute right-[calc(50%-22px)] top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white">{active}</span>
            )}
          </button>
        ))}
      </nav>

      <div className="pointer-events-none fixed inset-x-4 bottom-24 z-50 flex flex-col gap-2 md:inset-x-auto md:bottom-5 md:right-5 md:w-80" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`fade-in pointer-events-auto rounded-xl border bg-panel px-4 py-3 text-sm shadow-xl ${
              t.kind === 'bad' ? 'border-bad/50 text-bad' : t.kind === 'ok' ? 'border-ok/50' : 'border-line'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  )
}

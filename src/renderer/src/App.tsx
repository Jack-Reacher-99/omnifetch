import { ReactNode, useEffect } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { Activity as ActivityIcon, ArrowDownToLine, FileOutput, Scissors, Settings as SettingsIcon } from 'lucide-react'
import { Page, isLite, isMobile, useStore } from './store'
import { Vu } from './components/ui'
import Download from './pages/Download'
import Split from './pages/Split'
import Convert from './pages/Convert'
import Activity from './pages/Activity'
import Settings from './pages/Settings'
import Player from './components/Player'
import Dialog from './components/Dialog'

type Icon = typeof ActivityIcon
const NAV: { id: Page; label: string; icon: Icon }[] = [
  { id: 'download', label: 'Download', icon: ArrowDownToLine },
  { id: 'split', label: 'Trim & Split', icon: Scissors },
  { id: 'convert', label: 'Convert', icon: FileOutput },
  { id: 'activity', label: 'Activity', icon: ActivityIcon },
  { id: 'settings', label: 'Settings', icon: SettingsIcon }
]

/** Keeps a page mounted (so its state survives) and slides it in each time it is shown. */
function Screen(props: { active: boolean; children: ReactNode }) {
  return (
    <motion.div
      initial={false}
      animate={props.active ? { opacity: 1, y: 0 } : { opacity: 0, y: 28 }}
      transition={props.active ? { type: 'spring', stiffness: 360, damping: 30 } : { duration: 0 }}
      style={{ display: props.active ? 'block' : 'none' }}
    >
      {props.children}
    </motion.div>
  )
}

/** The deck's display: what the app is doing right now. */
function StatusLcd() {
  const jobs = useStore((s) => s.jobs)
  const engine = useStore((s) => s.engine)
  const running = jobs.filter((j) => j.status === 'running')
  const queued = jobs.filter((j) => j.status === 'queued').length
  const timed = running.filter((j) => !j.live)
  const avg = timed.length ? timed.reduce((n, j) => n + Math.max(0, j.progress), 0) / timed.length : 0
  let text = 'READY'
  if (!engine) text = 'STARTING UP'
  else if (!engine.ytdlp) text = 'ENGINE NOT INSTALLED'
  else if (running.length) text = `REC ${String(running.length).padStart(2, '0')} · ${timed.length ? `${avg.toFixed(0).padStart(2, '0')}%` : 'LIVE'}${queued ? ` · ${queued} QUEUED` : ''}`
  else if (queued) text = `${queued} QUEUED`
  return (
    <div className="lcd flex h-10 items-center gap-3 px-3 text-xs" role="status" aria-live="off">
      <Vu active={running.length > 0} />
      <span key={text} className="type min-w-0 flex-1 truncate tracking-[0.14em]">{text}</span>
      <span className={running.length ? 'caret' : ''} aria-hidden />
    </div>
  )
}

export default function App() {
  const { page, go, init, settings, jobs } = useStore()
  const toasts = useStore((s) => s.toasts)
  useEffect(() => void init(), [init])
  if (!settings) return null
  const mobile = isMobile()
  const lite = isLite()
  const nav = lite ? NAV.filter((n) => n.id !== 'split' && n.id !== 'convert') : NAV
  const active = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length

  return (
    <MotionConfig reducedMotion={settings.reduceMotion ? 'always' : 'user'}>
      <div className="relative flex h-full">
        <aside className="card m-3 hidden w-60 shrink-0 flex-col p-3 md:flex">
          <div className="mb-3 flex items-center gap-3 px-1 pt-1">
            <motion.div whileHover={{ rotate: -10 }} whileTap={{ y: 4 }} className="grid h-11 w-11 place-items-center rounded-xl border-2 border-edge bg-accent text-onaccent" style={{ boxShadow: '0 4px 0 rgb(var(--edge))' }}>
              <ArrowDownToLine className="h-5 w-5" strokeWidth={3} />
            </motion.div>
            <a href={__TARGET__ === 'web' ? '/' : undefined} className="block">
              <p className="font-display text-xl font-extrabold leading-none">Omni<span className="text-accent">Fetch</span></p>
              <p className="mt-1 font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] text-mute">{__TARGET__ === 'web' ? 'Web deck · online' : 'Media deck · mk II'}</p>
            </a>
          </div>
          <StatusLcd />
          <nav className="mt-4 flex flex-1 flex-col gap-2.5">
            {nav.map(({ id, label, icon: Icon }, i) => (
              <div key={id} className={id === 'settings' ? 'mt-auto' : ''}>
                <button
                  onClick={() => go(id)}
                  aria-current={page === id ? 'page' : undefined}
                  aria-pressed={page === id}
                  className={`btn !h-12 w-full !justify-start !px-3.5 ${page === id ? 'bg-accent text-onaccent' : 'bg-raised text-ink'}`}
                >
                  <span className="font-mono text-[10px] opacity-60">{String(i + 1).padStart(2, '0')}</span>
                  <Icon className="h-[18px] w-[18px]" strokeWidth={2.4} />
                  <span className="flex-1 text-left">{label}</span>
                  {id === 'activity' && active > 0 ? (
                    <span className="rounded-md border-2 border-edge bg-panel px-1.5 font-mono text-[11px] text-ink">{active}</span>
                  ) : (
                    <span className={`led ${page === id ? 'on' : ''}`} style={page === id ? { background: 'rgb(var(--onaccent))', boxShadow: 'none' } : undefined} />
                  )}
                </button>
              </div>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="safe-top mx-auto max-w-4xl px-4 pb-32 md:px-8 md:pb-10">
            {mobile && <div className="mb-4"><StatusLcd /></div>}
            {/* Pages stay mounted so in-progress input survives switching tabs. */}
            <Screen active={page === 'download'}><Download /></Screen>
            {!lite && <Screen active={page === 'split'}><Split /></Screen>}
            {!lite && <Screen active={page === 'convert'}><Convert /></Screen>}
            <Screen active={page === 'activity'}>{page === 'activity' && <Activity />}</Screen>
            <Screen active={page === 'settings'}>{page === 'settings' && <Settings />}</Screen>
          </div>
        </main>

        <nav className="card safe-bottom fixed inset-x-3 bottom-0 z-40 flex gap-2 p-2 md:hidden" aria-label="Sections">
          {nav.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => go(id)} aria-current={page === id ? 'page' : undefined} aria-pressed={page === id} className={`btn relative !h-14 flex-1 flex-col !gap-0.5 !px-1 !text-[11px] ${page === id ? 'bg-accent text-onaccent' : 'bg-raised text-ink'}`}>
              <Icon className="h-5 w-5" strokeWidth={2.4} />
              {label}
              {id === 'activity' && active > 0 && (
                <span className="absolute right-2 top-1 rounded border-2 border-edge bg-panel px-1 font-mono text-[10px] leading-tight text-ink">{active}</span>
              )}
            </button>
          ))}
        </nav>

        {/* Messages print out like labels from a label maker. */}
        <div className="pointer-events-none fixed inset-x-4 bottom-28 z-50 flex flex-col items-end gap-2 md:inset-x-auto md:bottom-6 md:right-6 md:w-96" aria-live="polite">
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, x: 80, rotate: 3 }}
                animate={{ opacity: 1, x: 0, rotate: -1 }}
                exit={{ opacity: 0, x: 80, transition: { duration: 0.15 } }}
                transition={{ type: 'spring', stiffness: 460, damping: 26 }}
                className={`pointer-events-auto flex max-w-full items-center gap-2.5 rounded-md border-2 border-edge px-3.5 py-2.5 font-mono text-xs font-bold ${
                  t.kind === 'bad' ? 'bg-bad text-panel' : t.kind === 'ok' ? 'bg-ok text-panel' : 'bg-ink text-bg'
                }`}
                style={{ boxShadow: '0 4px 0 rgb(var(--edge))' }}
              >
                <span className="min-w-0 break-words">{t.text}</span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
      <Player />
      <Dialog />
    </MotionConfig>
  )
}

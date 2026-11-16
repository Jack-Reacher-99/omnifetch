import { ReactNode, useEffect } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { Activity as ActivityIcon, ArrowDownToLine, FileOutput, Scissors, Settings as SettingsIcon } from 'lucide-react'
import { Page, isMobile, useStore } from './store'
import { EASE } from './components/ui'
import Download from './pages/Download'
import Split from './pages/Split'
import Convert from './pages/Convert'
import Activity from './pages/Activity'
import Settings from './pages/Settings'
import Player from './components/Player'

type Icon = typeof ActivityIcon
const NAV: { id: Page; label: string; icon: Icon }[] = [
  { id: 'download', label: 'Download', icon: ArrowDownToLine },
  { id: 'split', label: 'Trim & Split', icon: Scissors },
  { id: 'convert', label: 'Convert', icon: FileOutput },
  { id: 'activity', label: 'Activity', icon: ActivityIcon }
]
const SETTINGS = { id: 'settings' as Page, label: 'Settings', icon: SettingsIcon }

/** Keeps a page mounted (so its state survives) and animates it in each time it is shown. */
function Screen(props: { active: boolean; children: ReactNode }) {
  return (
    <motion.div
      initial={false}
      animate={props.active ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 18, scale: 0.985 }}
      transition={props.active ? { duration: 0.45, ease: EASE } : { duration: 0 }}
      style={{ display: props.active ? 'block' : 'none' }}
    >
      {props.children}
    </motion.div>
  )
}

export default function App() {
  const { page, go, init, settings, jobs, toasts } = useStore()
  useEffect(() => void init(), [init])
  if (!settings) return null
  const mobile = isMobile()
  const nav = mobile ? NAV.filter((n) => n.id === 'download' || n.id === 'activity') : NAV
  const active = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length

  const badge = (
    <AnimatePresence>
      {active > 0 && (
        <motion.span key="b" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="bg-brand pulse grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold text-white">
          {active}
        </motion.span>
      )}
    </AnimatePresence>
  )

  const item = ({ id, label, icon: Icon }: { id: Page; label: string; icon: Icon }) => (
    <button
      key={id}
      onClick={() => go(id)}
      aria-current={page === id ? 'page' : undefined}
      className={`group relative flex h-11 w-full items-center gap-3 rounded-2xl px-3.5 text-sm font-semibold transition-colors ${page === id ? 'text-ink' : 'text-mute hover:text-ink'}`}
    >
      {page === id && (
        <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-2xl border border-accent/40" style={{ background: 'linear-gradient(120deg, rgb(var(--accent) / 0.28), rgb(var(--accent2) / 0.12))' }} transition={{ type: 'spring', stiffness: 380, damping: 32 }} />
      )}
      <Icon className={`relative z-10 h-[18px] w-[18px] transition-transform duration-300 group-hover:scale-110 ${page === id ? 'text-accent' : ''}`} strokeWidth={2} />
      <span className="relative z-10 flex-1 text-left">{label}</span>
      {id === 'activity' && <span className="relative z-10">{badge}</span>}
    </button>
  )

  return (
    <MotionConfig reducedMotion="user">
      <div className="aurora" aria-hidden><i /><i /><i /></div>
      <div className="relative z-10 flex h-full">
        <aside className="card m-3 hidden w-60 shrink-0 flex-col !rounded-[28px] p-3 md:flex">
          <div className="mb-6 flex items-center gap-3 px-2 pt-2">
            <motion.div whileHover={{ rotate: -8, scale: 1.08 }} className="bg-brand grid h-10 w-10 place-items-center rounded-2xl text-white shadow-lg shadow-accent2/40">
              <ArrowDownToLine className="h-5 w-5" strokeWidth={2.6} />
            </motion.div>
            <div>
              <p className="font-display text-lg font-bold leading-tight">Omni<span className="text-grad">Fetch</span></p>
              <p className="text-[11px] leading-tight text-mute">Download · Cut · Convert</p>
            </div>
          </div>
          <nav className="flex flex-1 flex-col gap-1">{nav.map(item)}</nav>
          {item(SETTINGS)}
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="safe-top mx-auto max-w-4xl px-4 pb-32 md:px-8 md:pb-10">
            {/* Pages stay mounted so in-progress input survives switching tabs. */}
            <Screen active={page === 'download'}><Download /></Screen>
            {!mobile && <Screen active={page === 'split'}><Split /></Screen>}
            {!mobile && <Screen active={page === 'convert'}><Convert /></Screen>}
            <Screen active={page === 'activity'}>{page === 'activity' && <Activity />}</Screen>
            <Screen active={page === 'settings'}>{page === 'settings' && <Settings />}</Screen>
          </div>
        </main>

        <nav className="card safe-bottom fixed inset-x-4 bottom-0 z-40 flex !rounded-[26px] p-1.5 md:hidden" aria-label="Sections" style={{ background: 'rgb(var(--panel) / 0.94)' }}>
          {[...nav, SETTINGS].map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => go(id)} aria-current={page === id ? 'page' : undefined} className={`relative flex flex-1 flex-col items-center gap-0.5 rounded-[20px] py-2 text-[11px] font-semibold transition-colors ${page === id ? 'text-white' : 'text-mute'}`}>
              {page === id && <motion.span layoutId="tab-pill" className="bg-brand absolute inset-0 rounded-[20px] shadow-lg shadow-accent2/40" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
              <Icon className="relative z-10 h-5 w-5" strokeWidth={2} />
              <span className="relative z-10">{label}</span>
              {id === 'activity' && active > 0 && (
                <span className="absolute right-[calc(50%-24px)] top-1 z-10 grid h-4 min-w-4 place-items-center rounded-full bg-white px-1 text-[10px] font-bold text-accent">{active}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="pointer-events-none fixed inset-x-4 bottom-28 z-50 flex flex-col gap-2 md:inset-x-auto md:bottom-6 md:right-6 md:w-80" aria-live="polite">
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 24, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 60, transition: { duration: 0.2 } }}
                transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                className={`card pointer-events-auto flex items-center gap-2.5 !rounded-2xl px-4 py-3 text-sm ${t.kind === 'bad' ? '!border-bad/60 text-bad' : t.kind === 'ok' ? '!border-ok/50' : ''}`}
                style={{ background: 'rgb(var(--panel) / 0.96)' }}
              >
                <span className={`h-2 w-2 shrink-0 rounded-full ${t.kind === 'bad' ? 'bg-bad' : t.kind === 'ok' ? 'bg-ok' : 'bg-accent'}`} />
                {t.text}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
      <Player />
    </MotionConfig>
  )
}

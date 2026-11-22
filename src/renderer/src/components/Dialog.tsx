import { useEffect } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useStore } from '../store'

/** Questions the app asks, shown as a panel that drops in over everything else. */
export default function Dialog() {
  const dialog = useStore((s) => s.dialog)
  const answer = useStore((s) => s.answer)

  useEffect(() => {
    if (!dialog) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && answer(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dialog, answer])

  return (
    <AnimatePresence>
      {dialog && (
        <motion.div
          className="fixed inset-0 z-[70] grid place-items-center p-4"
          style={{ background: 'rgb(0 0 0 / 0.6)' }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => answer(null)}
        >
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="dlg-title"
            aria-describedby="dlg-body"
            className="card card-glow w-full max-w-md p-5 pt-6"
            initial={{ y: -40, rotate: -1.5, opacity: 0 }}
            animate={{ y: 0, rotate: 0, opacity: 1 }}
            exit={{ y: 20, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="dlg-title" className="text-2xl font-extrabold">{dialog.title}</h2>
            <p id="dlg-body" className="mt-2 whitespace-pre-line text-sm text-mute">{dialog.body}</p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button className="btn-ghost" onClick={() => answer(null)}>Cancel</button>
              {dialog.actions.map((a, i) => (
                <button key={a.id} autoFocus={a.primary || (i === 0 && !dialog.actions.some((x) => x.primary))} className={a.primary ? 'btn-primary' : 'btn-soft'} onClick={() => answer(a.id)}>
                  {a.label}
                </button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

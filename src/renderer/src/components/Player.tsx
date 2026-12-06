import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Download, ExternalLink, FolderOpen, X } from 'lucide-react'
import { isMobile, isWeb, useStore } from '../store'
import { Cassette, EASE } from './ui'

/** Plays a finished download inside the app, with a way out to other players. */
export default function Player() {
  const playing = useStore((s) => s.playing)
  const close = () => useStore.setState({ playing: null })
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
    if (!playing) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playing])

  return (
    <AnimatePresence>
      {playing && (
        <motion.div
          className="fixed inset-0 z-[60] grid place-items-center p-4 md:p-10"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          style={{ background: 'rgb(4 3 10 / 0.88)' }}
          onClick={close}
          role="dialog"
          aria-modal="true"
          aria-label={`Playing ${playing.title}`}
        >
          <motion.div
            className="card card-glow w-full max-w-4xl overflow-hidden"
            style={{ background: 'rgb(var(--panel) / 0.97)' }}
            initial={{ scale: 0.9, y: 30 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.94, y: 20 }}
            transition={{ duration: 0.35, ease: EASE }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 py-3">
              <p className="min-w-0 flex-1 truncate font-display font-semibold" title={playing.name}>{playing.title}</p>
              {isWeb() ? (
                <button className="btn-ghost !h-9 !px-2.5" title="Save to my device" aria-label="Save to my device" onClick={() => window.api.shell.reveal(playing.path)}><Download className="h-4 w-4" /></button>
              ) : (
                !isMobile() && <button className="btn-ghost !h-9 !px-2.5" title="Show in folder" aria-label="Show in folder" onClick={() => window.api.shell.reveal(playing.path)}><FolderOpen className="h-4 w-4" /></button>
              )}
              <button className="btn-ghost !h-9 !px-2.5" title="Open in another app" aria-label="Open in another app" onClick={() => window.api.shell.open(playing.path)}><ExternalLink className="h-4 w-4" /></button>
              <button className="btn-ghost !h-9 !px-2.5" title="Close" aria-label="Close player" onClick={close}><X className="h-4 w-4" /></button>
            </div>
            {failed ? (
              <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
                <p className="max-w-md text-mute">This file uses a format the built-in player cannot show. It is saved correctly — open it in another app.</p>
                <button className="btn-primary" onClick={() => window.api.shell.open(playing.path)}><ExternalLink className="h-4 w-4" /> Open in another app</button>
              </div>
            ) : playing.audio ? (
              <div className="flex flex-col items-center gap-6 px-6 pb-8 pt-4">
                <span className="float mt-2 block"><Cassette progress={50} running state="idle" size="lg" /></span>
                <audio src={window.api.util.mediaUrl(playing.path)} controls autoPlay className="w-full" onError={() => setFailed(true)} />
              </div>
            ) : (
              <video src={window.api.util.mediaUrl(playing.path)} controls autoPlay playsInline className="max-h-[72vh] w-full bg-black" onError={() => setFailed(true)} />
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

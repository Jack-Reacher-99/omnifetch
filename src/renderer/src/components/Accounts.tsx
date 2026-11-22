import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { FileUp, Globe, KeyRound, Loader2, LogOut, ShieldCheck } from 'lucide-react'
import { errText, isMobile, useStore } from '../store'
import { Field, Toggle } from './ui'

/** Sign in to sites inside the app, so age-restricted, private and members-only videos can be downloaded. */
export default function Accounts() {
  const { accounts, refreshAccounts, signInFor, settings, saveSettings, toast, ask } = useStore()
  const [busy, setBusy] = useState<string | null>(null)
  const [other, setOther] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const mobile = isMobile()
  useEffect(() => void refreshAccounts(), [refreshAccounts])
  if (!settings) return null

  const signIn = async (id: string) => {
    setBusy(id)
    await signInFor(id)
    setBusy(null)
  }
  const signOut = async (id: string, name: string) => {
    setBusy(id)
    try {
      useStore.setState({ accounts: await window.api.accounts.signOut(id), settings: await window.api.settings.get() })
      toast(`Signed out of ${name}`, 'ok')
    } catch (e) {
      toast(errText(e), 'bad')
    }
    setBusy(null)
  }
  const setAdult = async (on: boolean) => {
    if (on) {
      const ok = await ask({
        title: 'Allow age-restricted downloads?',
        body: 'OmniFetch will stop asking before downloading videos marked 18+.\n\nOnly turn this on if you are 18 or older and the content is legal where you live.',
        actions: [{ id: 'yes', label: 'I’m 18 or older', primary: true }]
      })
      if (!ok) return
    }
    await saveSettings({ allowAdult: on })
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="-mt-2 text-sm text-mute">
        Sign in to download what your own account can watch: age-restricted (18+), private, members-only or region-locked videos. You sign in on the site’s own page; OmniFetch never sees your password and keeps the sign-in only on this device.
      </p>

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2" aria-live="polite">
        {(accounts?.sites ?? []).map((s) => (
          <motion.div layout key={s.id} className="flex items-center gap-3 rounded-xl border-2 border-edge bg-raised p-2.5 pl-3.5" style={{ boxShadow: '0 3px 0 rgb(var(--edge))' }}>
            <span className={`led ${s.signedIn ? 'ok' : ''}`} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold">{s.name}</p>
              <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-mute">{s.signedIn ? 'Signed in' : s.custom ? 'Not signed in' : 'Not signed in'}</p>
            </div>
            {busy === s.id ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-mute" />
            ) : s.signedIn || s.custom ? (
              <button className="btn-ghost !h-9 !px-2.5 !text-xs" onClick={() => void signOut(s.id, s.name)}><LogOut className="h-3.5 w-3.5" /> {s.signedIn ? 'Sign out' : 'Remove'}</button>
            ) : (
              <button className="btn-soft !h-9 !px-3 !text-xs" onClick={() => void signIn(s.id)}><KeyRound className="h-3.5 w-3.5" /> Sign in</button>
            )}
          </motion.div>
        ))}
        {!accounts && <p className="text-sm text-mute">Loading…</p>}
      </div>

      <Field label="Another site" hint="Opens that site so you can sign in there.">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!other.trim()) return
            void signIn(other.trim()).then(() => setOther(''))
          }}
        >
          <div className="relative flex-1">
            <Globe className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-mute" />
            <input className="field pl-9" placeholder="example.com" inputMode="url" value={other} onChange={(e) => setOther(e.target.value)} />
          </div>
          <button className="btn-soft" disabled={!other.trim()}><KeyRound className="h-4 w-4" /> Sign in</button>
        </form>
      </Field>

      <div className="rounded-xl border-2 border-dashed border-edge/60 p-3.5">
        <p className="label">If a site won’t let you sign in here</p>
        <p className="mb-3 text-xs text-mute">
          Google and some other sites block sign-in from apps. {mobile ? 'Sign in with a browser on a computer, export a cookies.txt file with a browser extension, and import it here.' : 'Use the sign-in from your web browser instead, or import a cookies.txt file exported with a browser extension.'}
        </p>
        <div className="flex flex-wrap items-end gap-3">
          {!mobile && (
            <Field label="Use the sign-in from my browser" className="w-60">
              <select className="field" value={settings.cookiesFromBrowser} onChange={(e) => void saveSettings({ cookiesFromBrowser: e.target.value })}>
                <option value="">Off</option>
                {['chrome', 'firefox', 'edge', 'brave', 'opera', 'vivaldi', 'safari', 'chromium'].map((b) => <option key={b} value={b}>{b[0].toUpperCase() + b.slice(1)}</option>)}
              </select>
            </Field>
          )}
          <button className="btn-soft" onClick={() => file.current?.click()}><FileUp className="h-4 w-4" /> Import cookies.txt</button>
          <AnimatePresence>
            {(accounts?.imported || settings.cookiesFile) && (
              <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2">
                <span className="chip !border-edge !bg-ok !text-panel"><ShieldCheck className="h-3 w-3" /> Cookies imported</span>
                <button
                  className="btn-ghost !h-8 !px-2 !text-xs"
                  onClick={async () => {
                    useStore.setState({ accounts: await window.api.accounts.clearImported() })
                    if (settings.cookiesFile) await saveSettings({ cookiesFile: '' })
                    toast('Imported cookies removed', 'ok')
                  }}
                >
                  Remove
                </button>
              </motion.span>
            )}
          </AnimatePresence>
          <input
            ref={file}
            type="file"
            accept=".txt,text/plain"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              try {
                useStore.setState({ accounts: await window.api.accounts.importCookies(await f.text()) })
                toast('Cookies imported', 'ok')
              } catch (err) {
                toast(errText(err), 'bad')
              }
            }}
          />
        </div>
      </div>

      <div className="border-t-2 border-edge/40 pt-4">
        <Toggle
          checked={settings.allowAdult}
          onChange={(v) => void setAdult(v)}
          label="Don’t ask before downloading 18+ videos"
          hint="When off, OmniFetch asks you to confirm you are 18 or older each time a video marked 18+ is downloaded."
        />
      </div>
    </div>
  )
}

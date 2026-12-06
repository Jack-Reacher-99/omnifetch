import { ReactNode, useState } from 'react'
import { CheckCircle2, FolderOpen, Loader2, RefreshCw, RotateCcw, Trash2, XCircle } from 'lucide-react'
import type { Settings as S } from '@shared/types'
import { motion } from 'motion/react'
import { DEFAULT_OPTIONS } from '@shared/ytdlp'
import { THEMES } from '@shared/themes'
import { errText, isMobile, isWeb, useStore } from '../store'
import { Field, PageHeader, Reveal, Toggle } from '../components/ui'
import Accounts from '../components/Accounts'

function Section(props: { title: string; children: ReactNode; i: number }) {
  return (
    <Reveal i={props.i} className="card mb-4 p-5">
      <h2 className="mb-4 flex items-center gap-2 text-2xl font-extrabold"><span className="led on" />{props.title}</h2>
      <div className="flex flex-col gap-4">{props.children}</div>
    </Reveal>
  )
}

function Engine(props: { name: string; detail: string | null; missing: string; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      {props.detail ? <CheckCircle2 className="h-5 w-5 shrink-0 text-ok" /> : <XCircle className="h-5 w-5 shrink-0 text-mute" />}
      <div className="min-w-0 flex-1">
        <p className="font-medium">{props.name}</p>
        <p className="truncate text-xs text-mute">{props.detail ?? props.missing}</p>
      </div>
      {props.action}
    </div>
  )
}

export default function Settings() {
  const { settings, saveSettings, engine, refreshEngine, toast } = useStore()
  const [updating, setUpdating] = useState(false)
  if (!settings) return null
  const mobile = isMobile()
  const web = isWeb()
  const webLimits = (engine as unknown as { limits?: { keepMinutes: number; maxFileSize: string; liveMinutes: number } } | null)?.limits
  const set = (patch: Partial<S>) => void saveSettings(patch)

  async function updateYtdlp() {
    setUpdating(true)
    try {
      await window.api.engine.installYtdlp()
      await saveSettings({ engineUpdatedAt: Date.now() })
      await refreshEngine()
      toast('Download engine is up to date', 'ok')
    } catch (e) {
      toast(errText(e), 'bad')
    } finally {
      setUpdating(false)
    }
  }

  return (
    <div>
      <PageHeader title={<>Settings</>} subtitle={`OmniFetch ${window.api.util.version} — free and open source.`} />

      <Section title="Appearance" i={0}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4" role="radiogroup" aria-label="Theme">
          {[{ id: 'system', name: 'Match device', blurb: 'Light by day, dark by night', dark: false, colors: null }, ...THEMES].map((t) => {
            const on = settings.theme === t.id || (t.id === 'graphite' && settings.theme === 'dark') || (t.id === 'cream' && settings.theme === 'light')
            const c = t.colors
            return (
              <motion.button
                key={t.id}
                role="radio"
                aria-checked={on}
                whileHover={{ y: -3 }}
                whileTap={{ y: 4 }}
                onClick={() => set({ theme: t.id })}
                className="rounded-2xl border-2 border-edge p-2 text-left"
                style={{ background: 'rgb(var(--raised))', boxShadow: on ? '0 0 0 3px rgb(var(--accent)), 0 5px 0 rgb(var(--edge))' : '0 5px 0 rgb(var(--edge))' }}
              >
                {/* A miniature of the deck in this colourway. */}
                <span
                  className="flex h-16 items-center gap-1.5 rounded-lg border-2 px-2"
                  style={c ? { background: `rgb(${c.bg})`, borderColor: `rgb(${c.edge})` } : { background: `linear-gradient(115deg, rgb(${THEMES[1].colors.bg}) 50%, rgb(${THEMES[0].colors.bg}) 50%)`, borderColor: 'rgb(var(--edge))' }}
                >
                  {(c ? [c.accent, c.panel, c.lcd] : [THEMES[1].colors.accent, THEMES[1].colors.lcd, THEMES[0].colors.accent]).map((col, i) => (
                    <span key={i} className={`block rounded-md border-2 ${i === 2 ? 'h-5 flex-1' : 'h-7 w-7'}`} style={{ background: `rgb(${col})`, borderColor: `rgb(${c ? c.edge : '0 0 0'})`, boxShadow: i === 2 ? 'none' : `0 3px 0 rgb(${c ? c.edge : '0 0 0'})` }} />
                  ))}
                </span>
                <span className="mt-2 flex items-center gap-1.5 px-0.5 text-sm font-bold"><span className={`led ${on ? 'on' : ''}`} />{t.name}</span>
                <span className="block px-0.5 text-[11px] leading-snug text-mute">{t.blurb}</span>
              </motion.button>
            )
          })}
        </div>
        <Toggle checked={settings.reduceMotion} onChange={(v) => set({ reduceMotion: v })} label="Calmer animations" hint="Stops the spinning reels, meters and other continuous motion" />
      </Section>

      {web ? (
        <Section title="General" i={1}>
          <Toggle checked={settings.autoSave} onChange={(v) => set({ autoSave: v })} label="Save files to my device as soon as they are ready" hint="Otherwise use the save button on each finished download." />
          <Toggle checked={settings.openActivity} onChange={(v) => set({ openActivity: v })} label="Show Activity after I start a download" />
          <p className="text-xs text-mute">
            Files are prepared on the OmniFetch server and kept there for {webLimits?.keepMinutes ?? 60} minutes, only for you, then deleted. Up to {webLimits?.maxFileSize ?? '2G'}B per file; live recordings stop after {webLimits?.liveMinutes ?? 60} minutes.
          </p>
        </Section>
      ) : (
        <>
      <Section title="General" i={1}>
          <Field label="Save files to">
            <div className="flex gap-2">
              <input className="field" readOnly value={settings.outputDir} />
              {!mobile && (
                <button className="btn-soft" onClick={async () => { const f = await window.api.dialog.pickFolder(); if (f) set({ outputDir: f }) }}>
                  <FolderOpen className="h-4 w-4" /> Change
                </button>
              )}
              <button className="btn-ghost" onClick={() => (mobile ? window.api.shell.reveal('') : window.api.shell.open(settings.outputDir))}>Open</button>
            </div>
          </Field>
          <Field label="Downloads at once" className="w-44">
            <select className="field" value={settings.concurrency} onChange={(e) => set({ concurrency: Number(e.target.value) })}>
              {(mobile ? [1, 2, 3, 4] : [1, 2, 3, 4, 5, 6, 8]).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
          <Toggle checked={settings.openActivity} onChange={(v) => set({ openActivity: v })} label="Show Activity after I start a download" />
          {!mobile && (
            <>
              <Toggle checked={settings.notify} onChange={(v) => set({ notify: v })} label="Notify me when a download finishes" hint="Shown when OmniFetch is in the background" />
              <Toggle checked={settings.clipboardWatch} onChange={(v) => set({ clipboardWatch: v })} label="Offer links I copy" hint="When you come back to OmniFetch with a link on the clipboard, it offers to add it" />
            </>
          )}
        </Section>
  
        <Section title="Download behaviour" i={1}>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="Connections per download" hint="More connections are faster on sites that split videos into pieces.">
              <select className="field" value={settings.fragments} onChange={(e) => set({ fragments: Number(e.target.value) })}>
                {[1, 2, 4, 8, 16].map((n) => <option key={n} value={n}>{n}{n === 4 ? ' (recommended)' : ''}</option>)}
              </select>
            </Field>
            <Field label="Retries on errors">
              <select className="field" value={settings.retries} onChange={(e) => set({ retries: Number(e.target.value) })}>
                {[0, 3, 10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Field>
            <Field label="Speed limit" hint="For example 2M or 500K. Leave empty for no limit.">
              <input className="field" placeholder="No limit" defaultValue={settings.rateLimit} onBlur={(e) => set({ rateLimit: e.target.value })} />
            </Field>
            <Field label="Proxy" hint="For example socks5://127.0.0.1:1080">
              <input className="field" placeholder="None" defaultValue={settings.proxy} onBlur={(e) => set({ proxy: e.target.value })} />
            </Field>
            <Field label="File name pattern" hint="yt-dlp template: %(title)s, %(uploader)s, %(id)s, %(upload_date)s…">
              <input className="field" defaultValue={settings.filenameTemplate} onBlur={(e) => set({ filenameTemplate: e.target.value })} />
            </Field>
            <Field label="Extra yt-dlp options" hint="For advanced use. Added to every download, e.g. --geo-bypass-country US">
              <input className="field font-mono text-xs" placeholder="None" spellCheck={false} defaultValue={settings.extraArgs} onBlur={(e) => set({ extraArgs: e.target.value })} />
            </Field>
          </div>
          <Toggle checked={settings.skipDownloaded} onChange={(v) => set({ skipDownloaded: v })} label="Skip files I already downloaded" hint="Handy for playlists and channels you download again later" />
          <Toggle checked={settings.restrictFilenames} onChange={(v) => set({ restrictFilenames: v })} label="Simple file names" hint="Only plain letters and numbers, no spaces or symbols" />
          <Toggle checked={settings.forceIpv4} onChange={(v) => set({ forceIpv4: v })} label="Use IPv4 only" hint="Try this if downloads fail to connect or are very slow" />
        </Section>
  
        </>
      )}

      <Section title="Accounts & sign-in" i={2}>
        {web ? (
          <p className="-mt-2 text-sm text-mute">
            The web version never asks for your passwords or sign-ins. To download age-restricted (18+), private or members-only videos with your own account, use the{' '}
            <a className="font-semibold text-accent underline" href="/#download">OmniFetch app</a> for Windows, Mac, Linux or Android.
          </p>
        ) : (
          <Accounts />
        )}
      </Section>

      <Section title="Engines" i={3}>
        <Engine
          name="yt-dlp — download engine"
          detail={engine?.ytdlp ? `Version ${engine.ytdlp.version}` : null}
          missing="Not installed"
          action={
            web ? undefined : <button className="btn-soft" disabled={updating} onClick={updateYtdlp}>
              {updating ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} {engine?.ytdlp ? 'Update' : 'Install'}
            </button>
          }
        />
        {!web && <Toggle checked={settings.autoUpdateEngine} onChange={(v) => set({ autoUpdateEngine: v })} label="Keep the download engine up to date automatically" hint="Sites change often; a current engine is what keeps downloads working" />}
        {!mobile && !web && <Engine name="FFmpeg — video & audio engine" detail={engine?.ffmpeg ? `Version ${engine.ffmpeg}` : null} missing="Not found" />}
        {!mobile && !web && (
          <Engine
            name="LibreOffice — extra document formats (optional)"
            detail={engine?.libreoffice ?? null}
            missing="Not installed. Needed only for DOC, ODT, RTF, EPUB, XLS, ODS and PowerPoint conversions."
            action={!engine?.libreoffice ? <button className="btn-soft" onClick={() => window.api.shell.external('https://www.libreoffice.org/download/download-libreoffice/')}>Get it free</button> : undefined}
          />
        )}
        <button className="btn-ghost self-start" onClick={() => void refreshEngine()}><RefreshCw className="h-4 w-4" /> Check again</button>
      </Section>

      <Section title="Reset" i={5}>
        <div className="flex flex-wrap gap-2.5">
          <button className="btn-soft" onClick={() => { window.api.jobs.clearFinished(); toast('History cleared', 'ok') }}><Trash2 className="h-4 w-4" /> Clear download history</button>
          <button className="btn-soft" onClick={() => { set({ downloadOptions: DEFAULT_OPTIONS }); toast('Format and quality choices reset', 'ok') }}><RotateCcw className="h-4 w-4" /> Reset format and quality choices</button>
        </div>
      </Section>

      {(mobile || web) && (
        <p className="mb-4 px-1 text-xs leading-relaxed text-mute">
          Trimming, splitting and file conversion are available in the OmniFetch desktop app.{mobile ? ' Keep the app open while a download is running.' : ''}
        </p>
      )}
      <p className="px-1 pb-6 text-xs leading-relaxed text-mute">
        Only download content you own, that is freely licensed, or that you have permission to save. You are responsible for
        following the terms of the sites you use and the copyright laws where you live.
      </p>
    </div>
  )
}

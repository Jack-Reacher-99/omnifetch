import { ReactNode, useState } from 'react'
import { CheckCircle2, FolderOpen, Loader2, RefreshCw, RotateCcw, XCircle } from 'lucide-react'
import type { Settings as S } from '@shared/types'
import { DEFAULT_OPTIONS } from '@shared/ytdlp'
import { errText, isMobile, useStore } from '../store'
import { Field, PageHeader, Reveal, Segmented, Toggle } from '../components/ui'

function Section(props: { title: string; children: ReactNode; i: number }) {
  return (
    <Reveal i={props.i} className="card mb-4 p-5">
      <h2 className="mb-4 text-lg font-semibold">{props.title}</h2>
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

      <Section title="General" i={0}>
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
        <div className="flex flex-wrap gap-x-8 gap-y-4">
          <Field label="Appearance">
            <Segmented<S['theme']> value={settings.theme} onChange={(theme) => set({ theme })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} />
          </Field>
          <Field label="Downloads at once" className="w-44">
            <select className="field" value={settings.concurrency} onChange={(e) => set({ concurrency: Number(e.target.value) })}>
              {(mobile ? [1, 2, 3, 4] : [1, 2, 3, 4, 5, 6, 8]).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
        </div>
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
        <button className="btn-ghost self-start" onClick={() => { set({ downloadOptions: DEFAULT_OPTIONS }); toast('Format and quality choices reset', 'ok') }}>
          <RotateCcw className="h-4 w-4" /> Reset format and quality choices
        </button>
      </Section>

      {!mobile && (
        <Section title="Private and members-only videos" i={2}>
          <p className="-mt-2 text-xs text-mute">Lets OmniFetch download videos your own account is allowed to watch, by using the sign-in from your browser.</p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="Use the sign-in from">
              <select className="field" value={settings.cookiesFromBrowser} onChange={(e) => set({ cookiesFromBrowser: e.target.value })}>
                <option value="">Off</option>
                {['chrome', 'firefox', 'edge', 'brave', 'opera', 'vivaldi', 'safari', 'chromium'].map((b) => <option key={b} value={b}>{b[0].toUpperCase() + b.slice(1)}</option>)}
              </select>
            </Field>
            <Field label="Or a cookies.txt file" hint="Takes priority over the browser when set.">
              <div className="flex gap-2">
                <input className="field" readOnly placeholder="None" value={settings.cookiesFile} />
                <button className="btn-soft" onClick={async () => { const [f] = await window.api.dialog.pickFiles({ multiple: false }); if (f) set({ cookiesFile: f }) }}>Choose</button>
                {settings.cookiesFile && <button className="btn-ghost" onClick={() => set({ cookiesFile: '' })}>Clear</button>}
              </div>
            </Field>
          </div>
        </Section>
      )}

      <Section title="Engines" i={3}>
        <Engine
          name="yt-dlp — download engine"
          detail={engine?.ytdlp ? `Version ${engine.ytdlp.version}` : null}
          missing="Not installed"
          action={
            <button className="btn-soft" disabled={updating} onClick={updateYtdlp}>
              {updating ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} {engine?.ytdlp ? 'Update' : 'Install'}
            </button>
          }
        />
        <Toggle checked={settings.autoUpdateEngine} onChange={(v) => set({ autoUpdateEngine: v })} label="Keep the download engine up to date automatically" hint="Sites change often; a current engine is what keeps downloads working" />
        {!mobile && <Engine name="FFmpeg — video & audio engine" detail={engine?.ffmpeg ? `Version ${engine.ffmpeg}` : null} missing="Not found" />}
        {!mobile && (
          <Engine
            name="LibreOffice — extra document formats (optional)"
            detail={engine?.libreoffice ?? null}
            missing="Not installed. Needed only for DOC, ODT, RTF, EPUB, XLS, ODS and PowerPoint conversions."
            action={!engine?.libreoffice ? <button className="btn-soft" onClick={() => window.api.shell.external('https://www.libreoffice.org/download/download-libreoffice/')}>Get it free</button> : undefined}
          />
        )}
        <button className="btn-ghost self-start" onClick={() => void refreshEngine()}><RefreshCw className="h-4 w-4" /> Check again</button>
      </Section>

      {mobile && (
        <p className="mb-4 px-1 text-xs leading-relaxed text-mute">
          Trimming, splitting and file conversion are available in the OmniFetch desktop app. Keep the app open while a download is running.
        </p>
      )}
      <p className="px-1 pb-6 text-xs leading-relaxed text-mute">
        Only download content you own, that is freely licensed, or that you have permission to save. You are responsible for
        following the terms of the sites you use and the copyright laws where you live.
      </p>
    </div>
  )
}

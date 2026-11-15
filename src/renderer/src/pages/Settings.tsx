import { ReactNode, useState } from 'react'
import { CheckCircle2, FolderOpen, Loader2, RefreshCw, XCircle } from 'lucide-react'
import type { Settings as S } from '@shared/types'
import { errText, isMobile, useStore } from '../store'
import { Field, PageHeader, Segmented, Toggle } from '../components/ui'

function Section(props: { title: string; children: ReactNode }) {
  return (
    <section className="card mb-4 p-5">
      <h2 className="mb-4 font-semibold">{props.title}</h2>
      <div className="flex flex-col gap-4">{props.children}</div>
    </section>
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
      <PageHeader title="Settings" subtitle={`OmniFetch ${window.api.util.version} — free and open source.`} />

      <Section title="General">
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
            <Segmented value={settings.theme} onChange={(theme) => set({ theme })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} />
          </Field>
          <Field label="Jobs running at once" className="w-44">
            <select className="field" value={settings.concurrency} onChange={(e) => set({ concurrency: Number(e.target.value) })}>
              {(mobile ? [1, 2, 3, 4] : [1, 2, 3, 4, 5, 6, 8]).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
        </div>
      </Section>

      <Section title="Downloads">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label="File name pattern" hint="yt-dlp template. %(title)s, %(uploader)s, %(id)s, %(upload_date)s…">
            <input className="field" defaultValue={settings.filenameTemplate} onBlur={(e) => set({ filenameTemplate: e.target.value })} />
          </Field>
          <Field label="Speed limit" hint="For example 2M or 500K. Leave empty for no limit.">
            <input className="field" placeholder="No limit" defaultValue={settings.rateLimit} onBlur={(e) => set({ rateLimit: e.target.value })} />
          </Field>
          <Field label="Proxy" hint="For example socks5://127.0.0.1:1080">
            <input className="field" placeholder="None" defaultValue={settings.proxy} onBlur={(e) => set({ proxy: e.target.value })} />
          </Field>
          {!mobile && <Field label="Use my browser’s login" hint="Lets you download videos your own account can watch (private, members-only, age-restricted).">
            <select className="field" value={settings.cookiesFromBrowser} onChange={(e) => set({ cookiesFromBrowser: e.target.value })}>
              <option value="">Off</option>
              {['chrome', 'firefox', 'edge', 'brave', 'opera', 'vivaldi', 'safari', 'chromium'].map((b) => <option key={b} value={b}>{b[0].toUpperCase() + b.slice(1)}</option>)}
            </select>
          </Field>}
        </div>
        <Toggle checked={settings.embedMetadata} onChange={(v) => set({ embedMetadata: v })} label="Add title, artist and date tags to files" />
        <Toggle checked={settings.embedThumbnail} onChange={(v) => set({ embedThumbnail: v })} label="Embed the thumbnail as cover art" hint="Works with MP3, M4A, OPUS, FLAC, MP4 and MKV" />
        <Toggle checked={settings.sponsorBlock} onChange={(v) => set({ sponsorBlock: v })} label="Cut sponsor segments out of YouTube videos" hint="Uses the community SponsorBlock database" />
      </Section>

      <Section title="Engines">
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
        <p className="-mt-2 pl-8 text-xs text-mute">Sites change often. If downloads start failing, updating this engine usually fixes it.</p>
        {!mobile && <Engine name="FFmpeg — video & audio engine" detail={engine?.ffmpeg ? `Version ${engine.ffmpeg}` : null} missing="Not found" />}
        {!mobile && <Engine
          name="LibreOffice — extra document formats (optional)"
          detail={engine?.libreoffice ?? null}
          missing="Not installed. Needed only for DOC, ODT, RTF, EPUB, XLS, ODS and PowerPoint conversions."
          action={!engine?.libreoffice ? <button className="btn-soft" onClick={() => window.api.shell.external('https://www.libreoffice.org/download/download-libreoffice/')}>Get it free</button> : undefined}
        />}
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

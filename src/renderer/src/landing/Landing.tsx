import { FormEvent, ReactNode, useEffect, useState } from 'react'
import { motion } from 'motion/react'
import {
  Apple, ArrowDownToLine, ArrowRight, Download, FileOutput, Globe, Layers, Link2, ListVideo, Lock, MonitorDown, Palette, Radio, Scissors, ShieldCheck, Smartphone,
  Sparkles, Terminal
} from 'lucide-react'
import { fmtBytes } from '@shared/formats'
import { Cassette, Reveal, Vu } from '../components/ui'

interface Asset { name: string; url: string; size: number }
interface Release { tag: string; name: string; publishedAt: string; page: string; assets: Asset[] }
/** True on the static GitHub Pages build: no server, so no web downloader. */
const STATIC = __STATIC__

type Os = 'windows' | 'mac' | 'linux' | 'android' | 'ios' | 'other'

const SITES = ['YouTube', 'Instagram', 'TikTok', 'Facebook', 'X / Twitter', 'Vimeo', 'SoundCloud', 'Twitch', 'Reddit', 'Dailymotion', 'Bilibili', 'Bandcamp']

function detectOs(): Os {
  const ua = navigator.userAgent
  if (/Android/i.test(ua)) return 'android'
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'
  if (/Windows/i.test(ua)) return 'windows'
  if (/Mac OS X|Macintosh/i.test(ua)) return 'mac'
  if (/Linux|X11/i.test(ua)) return 'linux'
  return 'other'
}

function Key(props: { href: string; children: ReactNode; primary?: boolean; className?: string; download?: boolean }) {
  return (
    <a href={props.href} download={props.download || undefined} className={`btn ${props.primary ? 'bg-accent text-onaccent' : 'bg-raised text-ink'} ${props.className ?? ''}`}>
      {props.children}
    </a>
  )
}

/** A deck that plays itself: keys press in turn while the cassette winds. */
function HeroDeck() {
  const [step, setStep] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setStep((s) => (s + 1) % 4), 1800)
    return () => clearInterval(t)
  }, [])
  const labels = ['READY', 'REC 01 · 34%', 'REC 01 · 78%', 'SAVED ✓']
  const progress = [0, 34, 78, 100][step]
  return (
    <motion.div
      initial={{ opacity: 0, y: 30, rotate: 3 }}
      animate={{ opacity: 1, y: 0, rotate: -1.5 }}
      transition={{ type: 'spring', stiffness: 200, damping: 20, delay: 0.15 }}
      className="card card-glow mx-auto w-full max-w-md p-5 pt-7"
      aria-hidden
    >
      <div className="lcd flex h-11 items-center gap-3 px-3 text-sm">
        <Vu active={step === 1 || step === 2} />
        <span key={step} className="type flex-1 tracking-[0.16em]">{labels[step]}</span>
      </div>
      <div className="my-6 grid place-items-center">
        <div className="scale-[1.35] sm:scale-150">
          <Cassette progress={progress} running={step === 1 || step === 2} state={step === 3 ? 'ok' : 'idle'} size="lg" />
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {['◀◀', 'REC', 'STOP', '▶'].map((k, i) => {
          const down = (i === 1 && (step === 1 || step === 2)) || (i === 2 && step === 3) || (i === 3 && step === 0)
          return (
            <span
              key={k}
              className={`grid h-12 place-items-center rounded-xl border-2 border-edge font-mono text-xs font-bold transition-all duration-100 ${down ? 'translate-y-1 bg-accent text-onaccent' : 'bg-raised'}`}
              style={{ boxShadow: down ? '0 0 0 rgb(var(--edge))' : '0 4px 0 rgb(var(--edge))' }}
            >
              {k}
            </span>
          )
        })}
      </div>
    </motion.div>
  )
}

const FEATURES: { icon: typeof Globe; title: string; text: string; where: ('Web' | 'Apps')[] }[] = [
  { icon: Globe, title: '1,000+ sites', text: 'YouTube, Instagram, TikTok, Facebook, X, Vimeo, SoundCloud, Twitch, Reddit and many more.', where: ['Web', 'Apps'] },
  { icon: ListVideo, title: 'Lists & playlists', text: 'Paste many links at once, drop in a playlist and tick what you want, or just type a search.', where: ['Web', 'Apps'] },
  { icon: Sparkles, title: 'Every format', text: 'Video up to 8K or audio from MP3 to FLAC. “Plays everywhere” mode makes files that open on any device.', where: ['Web', 'Apps'] },
  { icon: Radio, title: 'Live streams', text: 'Record a stream from now or from the beginning, and stop and save whenever you like.', where: ['Web', 'Apps'] },
  { icon: Lock, title: 'Your own account', text: 'Sign in to download age-restricted, private or members-only videos your account can watch.', where: ['Apps'] },
  { icon: Scissors, title: 'Trim & split', text: 'Cut out the part you need, join clips, or split long recordings into parts or chapters.', where: ['Apps'] },
  { icon: FileOutput, title: 'Convert anything', text: 'Video, audio, images, PDF, Word, Excel, CSV, JSON and more — on your own computer.', where: ['Apps'] },
  { icon: Palette, title: 'Six colourways', text: 'A tactile tape-deck design in Graphite, Cream ’84, Arcade, Mint Pop, Atomic or Ink & Paper.', where: ['Web', 'Apps'] }
]

const FAQ = [
  ['Is it free?', 'Yes. OmniFetch is free and open source, with no account, no ads and no limits on the apps.'],
  ['Where do my files go?', 'In the web version, the server prepares your file and your browser saves it to its Downloads folder. Files are deleted from the server after an hour and only you can see your own downloads. The apps save straight to your computer or phone.'],
  ['Why does a video not download?', 'Sites change often, and some videos need a signed-in account (age-restricted, private or members-only). The apps let you sign in; the web version never asks for your sign-ins.'],
  ['Is there an iPhone app?', 'Apple does not allow apps like this in the App Store. On iPhone and iPad, use the web version in Safari.'],
  ['What may I download?', 'Only things you own, that are freely licensed, or that you have permission to save. See the terms of use.']
]

const FAQ_STATIC = [
  ['Is it free?', 'Yes. OmniFetch is free and open source, with no account, no ads and no limits.'],
  ['Where do my files go?', 'Straight to your own computer or phone. Nothing is uploaded anywhere.'],
  ['Why does a video not download?', 'Sites change often: use Settings → Engines → Update in the app to get the newest engine. Some videos need a signed-in account (age-restricted, private or members-only); the app lets you sign in.'],
  ['Is there an iPhone app?', 'Apple does not allow apps like this in the App Store.'],
  ['What may I download?', 'Only things you own, that are freely licensed, or that you have permission to save. See the terms of use.']
]

function Downloads({ os }: { os: Os }) {
  const [rel, setRel] = useState<Release | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const load: Promise<Release> = STATIC
      ? fetch('https://api.github.com/repos/Jack-Reacher-99/omnifetch/releases/latest', { headers: { accept: 'application/vnd.github+json' } })
          .then((r) => (r.ok ? r.json() : Promise.reject()))
          .then((j: { tag_name: string; name: string; published_at: string; html_url: string; assets: { name: string; browser_download_url: string; size: number }[] }) => ({
            tag: j.tag_name,
            name: j.name || j.tag_name,
            publishedAt: j.published_at,
            page: j.html_url,
            assets: j.assets.map((a) => ({ name: a.name, url: a.browser_download_url, size: a.size }))
          }))
      : fetch('/api/releases').then((r) => (r.ok ? r.json() : Promise.reject()))
    load
      .then(setRel)
      .catch(() => setFailed(true))
  }, [])
  const find = (re: RegExp) => rel?.assets.find((a) => re.test(a.name))
  const groups: { os: Os; name: string; icon: typeof Globe; files: { label: string; asset?: Asset }[]; note: string }[] = [
    { os: 'windows', name: 'Windows', icon: MonitorDown, files: [{ label: 'Installer', asset: find(/Setup.*\.exe$/i) }, { label: 'Portable', asset: find(/Portable.*\.exe$/i) }], note: 'Windows 10 and 11, 64-bit' },
    { os: 'mac', name: 'macOS', icon: Apple, files: [{ label: 'Apple silicon', asset: find(/\.dmg$/i) }], note: 'M1 or newer' },
    { os: 'linux', name: 'Linux', icon: Terminal, files: [{ label: 'AppImage', asset: find(/\.AppImage$/i) }, { label: '.deb', asset: find(/\.deb$/i) }], note: 'Most 64-bit distributions' },
    { os: 'android', name: 'Android', icon: Smartphone, files: [{ label: 'APK', asset: find(/\.apk$/i) }], note: 'Android 7 or newer' }
  ]
  const page = rel?.page ?? 'https://github.com/Jack-Reacher-99/omnifetch/releases/latest'
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {groups.map((g, i) => (
          <Reveal key={g.os} i={i} className={`card flex flex-col p-4 ${g.os === os ? '!border-accent' : ''}`}>
            <div className="mb-3 flex items-center gap-2.5">
              <span className={`grid h-10 w-10 place-items-center rounded-xl border-2 border-edge ${g.os === os ? 'bg-accent text-onaccent' : 'bg-raised'}`} style={{ boxShadow: '0 3px 0 rgb(var(--edge))' }}>
                <g.icon className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <div>
                <p className="font-display text-xl font-extrabold leading-none">{g.name}</p>
                <p className="text-[11px] text-mute">{g.note}</p>
              </div>
              {g.os === os && <span className="chip ml-auto !border-edge !bg-accent2 !text-black">Your device</span>}
            </div>
            <div className="mt-auto flex flex-col gap-2">
              {g.files.map((f) =>
                f.asset ? (
                  <Key key={f.label} href={f.asset.url} primary={g.os === os} className="w-full !justify-between">
                    <span className="flex items-center gap-2"><Download className="h-4 w-4" /> {f.label}</span>
                    <span className="font-mono text-[11px] opacity-70">{fmtBytes(f.asset.size)}</span>
                  </Key>
                ) : (
                  <Key key={f.label} href={page} className="w-full">
                    {rel || failed ? `${f.label} on GitHub` : 'Loading…'}
                  </Key>
                )
              )}
            </div>
          </Reveal>
        ))}
      </div>
      <p className="mt-4 text-center text-xs text-mute">
        {rel ? <>Latest version: <b>{rel.name}</b> · </> : null}
        <a className="underline hover:text-ink" href={page}>All downloads and release notes</a> · The apps are not code-signed yet: on Windows choose “More info → Run anyway”, on Mac right-click the app and choose “Open”.
      </p>
    </>
  )
}

function Terms({ contact }: { contact: string }) {
  return (
    <article className="mx-auto max-w-3xl px-5 pb-20 pt-10">
      <a href="/" className="font-mono text-xs font-bold uppercase tracking-wider text-mute hover:text-ink">← Back</a>
      <h1 className="mt-3 text-5xl font-extrabold">Terms of use</h1>
      <div className="mt-6 flex flex-col gap-5 text-[15px] leading-relaxed text-ink/90">
        <section>
          <h2 className="mb-1 text-2xl font-extrabold">Using OmniFetch</h2>
          <p>OmniFetch is a free tool for saving copies of media for personal use. Only download content you own, that is freely licensed, or that you have permission to save, and follow the terms of the sites you use and the copyright laws where you live. Do not use the service to infringe anyone’s rights, to break the law, or to overload it with automated requests.</p>
        </section>
        {!STATIC && <section>
          <h2 className="mb-1 text-2xl font-extrabold">How the web version handles files</h2>
          <p>When you start a download on this website, our server fetches the file from the link you gave and offers it to your browser. Files are visible only to you, are not published or indexed, and are deleted automatically within about an hour. The service stores no copies of media beyond that.</p>
        </section>}
        <section>
          <h2 className="mb-1 text-2xl font-extrabold">Privacy</h2>
          <p>{STATIC ? 'There are no accounts, ads, cookies or tracking on this website. The apps run on your own device and send nothing to us.' : 'There are no accounts, ads or tracking. A single cookie keeps your own downloads separate from other visitors’. The web version never asks for passwords or sign-ins to other sites. Like any website, the server may briefly log technical information such as IP addresses to protect against abuse.'}</p>
        </section>
        <section>
          <h2 className="mb-1 text-2xl font-extrabold">Copyright concerns</h2>
          <p>
            If you believe the service is being used to infringe your copyright, contact us
            {contact ? <> at <a className="font-semibold text-accent underline" href={`mailto:${contact}`}>{contact}</a></> : <> through the project’s <a className="font-semibold text-accent underline" href="https://github.com/Jack-Reacher-99/omnifetch/issues">GitHub page</a></>}{' '}
            with the address of the content and a description of your work, and we will act on it promptly.
          </p>
        </section>
        <section>
          <h2 className="mb-1 text-2xl font-extrabold">No warranty</h2>
          <p>OmniFetch is provided as is, without warranty of any kind. The service may change, be limited or be unavailable at any time.</p>
        </section>
      </div>
    </article>
  )
}

export default function Landing() {
  const [os] = useState(detectOs)
  const [link, setLink] = useState('')
  const [contact, setContact] = useState('')
  const terms = location.pathname === '/terms'
  useEffect(() => {
    if (STATIC) return
    fetch('/api/status')
      .then((r) => r.json())
      .then((s: { contact?: string }) => setContact(s.contact ?? ''))
      .catch(() => {})
  }, [])
  const start = (e: FormEvent) => {
    e.preventDefault()
    location.href = link.trim() ? `/app?add=${encodeURIComponent(link.trim())}` : '/app'
  }

  return (
    <div className="h-full overflow-y-auto">
      <header className="sticky top-0 z-30 border-b-2 border-edge bg-bg/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <a href="/" className="flex items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-xl border-2 border-edge bg-accent text-onaccent" style={{ boxShadow: '0 3px 0 rgb(var(--edge))' }}>
              <ArrowDownToLine className="h-5 w-5" strokeWidth={3} />
            </span>
            <span className="font-display text-xl font-extrabold">Omni<span className="text-accent">Fetch</span></span>
          </a>
          <nav className="ml-auto hidden items-center gap-1 sm:flex">
            <a href="/#features" className="btn-ghost">Features</a>
            <a href="/#download" className="btn-ghost">Download</a>
            <a href="/#faq" className="btn-ghost">FAQ</a>
          </nav>
          {STATIC ? (
            <Key href="/#download" primary className="ml-auto sm:ml-2">Get the app <ArrowRight className="h-4 w-4" /></Key>
          ) : (
            <Key href="/app" primary className="ml-auto sm:ml-2">Open web app <ArrowRight className="h-4 w-4" /></Key>
          )}
        </div>
      </header>

      {terms ? (
        <Terms contact={contact} />
      ) : (
        <main>
          {/* ------------------------------------------------------------ hero */}
          <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-14 pt-10 md:grid-cols-[1.15fr_1fr] md:pt-16">
            <div>
              <Reveal>
                <p className="mb-3 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-mute"><span className="led on" /> Free · No sign-up · Open source</p>
                <h1 className="text-6xl font-extrabold leading-[0.9] md:text-8xl">
                  Grab <span className="relative inline-block text-accent">anything<motion.span className="absolute -bottom-1 left-0 h-2.5 rounded-full bg-accent2" initial={{ width: 0 }} animate={{ width: '100%' }} transition={{ delay: 0.4, duration: 0.6 }} /></span>.
                </h1>
                <p className="mt-5 max-w-lg text-lg text-mute">
                  {STATIC
                    ? 'Download video and audio from YouTube, Instagram, TikTok and 1,000+ sites with the free app for Windows, Mac, Linux and Android.'
                    : 'Download video and audio from YouTube, Instagram, TikTok and 1,000+ sites — right here in your browser, or with the free app for Windows, Mac, Linux and Android.'}
                </p>
              </Reveal>
              {!STATIC && <Reveal i={1}>
                <form onSubmit={start} className="halo card mt-7 flex flex-wrap gap-2 p-2">
                  <div className="relative min-w-0 flex-1 basis-60">
                    <Link2 className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-mute" />
                    <input
                      value={link}
                      onChange={(e) => setLink(e.target.value)}
                      placeholder="Paste a link to start…"
                      aria-label="Link to download"
                      className="h-12 w-full rounded-xl bg-transparent pl-11 pr-3 font-mono text-sm font-medium text-ink outline-none placeholder:text-mute/70"
                    />
                  </div>
                  <button className="btn-primary !h-12 flex-1 !px-6 sm:flex-none"><ArrowDownToLine className="h-4 w-4" /> Download</button>
                </form>
              </Reveal>}
              <Reveal i={2} className="mt-5 flex flex-wrap gap-2.5">
                <Key href="/#download"><MonitorDown className="h-4 w-4" /> Get the app</Key>
                <Key href="/#features"><Layers className="h-4 w-4" /> What it can do</Key>
              </Reveal>
            </div>
            <HeroDeck />
          </section>

          <div className="lcd mx-4 mb-14 py-3 md:mx-auto md:max-w-6xl">
            <div className="marquee gap-10 pr-10 text-sm uppercase tracking-[0.16em]" aria-hidden>
              {[...SITES, '+1,000 more', ...SITES, '+1,000 more'].map((s, i) => <span key={i}>◆ {s}</span>)}
            </div>
            <span className="sr-only">Works with {SITES.join(', ')} and over 1,000 more sites.</span>
          </div>

          {/* -------------------------------------------------------- features */}
          <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-16">
            <h2 className="text-5xl font-extrabold">Everything in one deck.</h2>
            <p className="mt-2 max-w-xl text-mute">{STATIC ? 'Everything runs on your own device: downloads, sign-in, trimming, conversion and big files.' : 'The web version handles everyday downloads. The apps add sign-in, trimming, conversion and big files.'}</p>
            <div className="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map((f, i) => (
                <Reveal key={f.title} i={i % 4} className="card flex flex-col p-5">
                  <span className="mb-4 grid h-11 w-11 place-items-center rounded-xl border-2 border-edge bg-raised text-accent" style={{ boxShadow: '0 3px 0 rgb(var(--edge))' }}>
                    <f.icon className="h-5 w-5" strokeWidth={2.2} />
                  </span>
                  <h3 className="text-2xl font-extrabold leading-tight">{f.title}</h3>
                  <p className="mt-1.5 flex-1 text-sm text-mute">{f.text}</p>
                  <div className="mt-4 flex gap-1.5">
                    {(STATIC ? (['Apps'] as const) : (['Web', 'Apps'] as const)).map((w) => (
                      <span key={w} className={`chip ${f.where.includes(w) ? '!border-edge !bg-ok !text-panel' : 'line-through opacity-50'}`}>{w}</span>
                    ))}
                  </div>
                </Reveal>
              ))}
            </div>
          </section>

          {/* -------------------------------------------------------- download */}
          <section id="download" className="scroll-mt-20 border-y-2 border-edge bg-panel py-16">
            <div className="mx-auto max-w-6xl px-4">
              <h2 className="text-5xl font-extrabold">Get the app.</h2>
              <p className="mt-2 max-w-xl text-mute">Free for every platform. Downloads go straight to your device, with no size limits.</p>
              <div className="mt-7">
                <Downloads os={os} />
              </div>
              {os === 'ios' && (
                <p className="card mt-5 p-4 text-sm">
                  <b>On iPhone or iPad?</b> Apple doesn’t allow downloader apps{STATIC ? ', so OmniFetch isn’t available there yet.' : <>, so use the <a href="/app" className="font-semibold text-accent underline">web version</a> in Safari.</>}
                </p>
              )}
            </div>
          </section>

          {/* ------------------------------------------------------------- faq */}
          <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-4 py-16">
            <h2 className="text-5xl font-extrabold">Questions.</h2>
            <div className="mt-6 flex flex-col gap-3">
              {(STATIC ? FAQ_STATIC : FAQ).map(([q, a]) => (
                <details key={q} className="card group p-4 [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold">
                    <span className="led group-open:!bg-accent" />
                    {q}
                  </summary>
                  <p className="mt-2 pl-6 text-sm text-mute">{a}</p>
                </details>
              ))}
            </div>
          </section>
        </main>
      )}

      <footer className="border-t-2 border-edge">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-6 text-xs text-mute">
          <span className="flex items-center gap-1.5"><ShieldCheck className="h-4 w-4" /> Free and open source (MIT)</span>
          <a className="hover:text-ink" href="/terms">Terms of use</a>
          <a className="hover:text-ink" href="https://github.com/Jack-Reacher-99/omnifetch">Source code</a>
          <span className="ml-auto">Only download what you have the right to save.</span>
        </div>
      </footer>
    </div>
  )
}

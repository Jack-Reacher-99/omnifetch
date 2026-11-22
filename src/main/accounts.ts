// Signing in to sites from inside the app, and handing those sign-ins to yt-dlp
// as a cookies file so it can fetch age-restricted, private or members-only videos.
import { app, BrowserWindow, session, Session, Cookie } from 'electron'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import type { AccountsState } from '@shared/types'
import { SITES, hostOf, siteById } from '@shared/accounts'
import { getSettings, setSettings } from './settings'

let accountSession: Session | null = null

/** A browser profile used only for signing in, kept between launches. */
function ses(): Session {
  if (accountSession) return accountSession
  accountSession = session.fromPartition('persist:omnifetch-accounts')
  // Look like an ordinary Chrome so sites show their normal sign-in pages.
  accountSession.setUserAgent(accountSession.getUserAgent().replace(/\s(Electron|omnifetch|OmniFetch)\/\S+/gi, ''))
  return accountSession
}

const importedFile = () => join(app.getPath('userData'), 'imported-cookies.txt')
const within = (cookieDomain: string, domain: string) => {
  const d = cookieDomain.replace(/^\./, '').toLowerCase()
  return d === domain || d.endsWith('.' + domain)
}

export async function accountsState(): Promise<AccountsState> {
  const all = await ses().cookies.get({})
  const sites: AccountsState['sites'] = SITES.map((s) => ({
    id: s.id,
    name: s.name,
    signedIn: all.some((c) => s.cookies.includes(c.name) && s.domains.some((d) => within(c.domain ?? '', d)))
  }))
  for (const host of getSettings().customSites) {
    sites.push({ id: `https://${host}/`, name: host, custom: true, signedIn: all.some((c) => within(c.domain ?? '', host)) })
  }
  return { sites, imported: existsSync(importedFile()) }
}

/** Open a sign-in window. Resolves when the user closes it (or signing in is detected). */
export function signIn(id: string, parent: BrowserWindow | null): Promise<AccountsState> {
  const site = siteById(id)
  let url = site?.login ?? id.trim()
  if (!site) {
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`
    const host = hostOf(url)
    if (!host) return Promise.reject(new Error('Enter a web address such as example.com'))
    const custom = getSettings().customSites
    if (!custom.includes(host)) setSettings({ customSites: [...custom, host] })
  }
  const name = site?.name ?? hostOf(url)!
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      parent: parent ?? undefined,
      width: 980,
      height: 780,
      title: `Sign in to ${name} — close this window when you are done`,
      autoHideMenuBar: true,
      webPreferences: { session: ses(), sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    win.on('page-title-updated', (e) => e.preventDefault())
    // Some sign-in flows open a pop-up; keep it in the same profile.
    win.webContents.setWindowOpenHandler(({ url: next }) =>
      /^https?:\/\//.test(next)
        ? { action: 'allow', overrideBrowserWindowOptions: { parent: win, autoHideMenuBar: true, webPreferences: { session: ses(), sandbox: true, contextIsolation: true } } }
        : { action: 'deny' }
    )
    // Close by itself shortly after the site's sign-in cookie appears.
    let closing: NodeJS.Timeout | null = null
    const onChange = (_e: unknown, cookie: Cookie, _cause: string, removed: boolean) => {
      if (!site || removed || closing || !site.cookies.includes(cookie.name)) return
      if (!site.domains.some((d) => within(cookie.domain ?? '', d))) return
      // YouTube finishes its redirects on youtube.com; wait until we are there.
      closing = setTimeout(() => !win.isDestroyed() && win.close(), 2500)
    }
    ses().cookies.on('changed', onChange)
    win.on('closed', () => {
      ses().cookies.removeListener('changed', onChange)
      if (closing) clearTimeout(closing)
      void ses().cookies.flushStore().then(accountsState).then(resolve)
    })
    void win.loadURL(url)
  })
}

export async function signOut(id: string): Promise<AccountsState> {
  const site = siteById(id)
  const host = site ? null : hostOf(id)
  const domains = site?.domains ?? (host ? [host] : [])
  const cookies = await ses().cookies.get({})
  await Promise.all(
    cookies
      .filter((c) => domains.some((d) => within(c.domain ?? '', d)))
      .map((c) => ses().cookies.remove(`http${c.secure ? 's' : ''}://${(c.domain ?? '').replace(/^\./, '')}${c.path ?? '/'}`, c.name))
  )
  for (const origin of domains.flatMap((d) => [`https://${d}`, `https://www.${d}`])) await ses().clearStorageData({ origin })
  if (host) setSettings({ customSites: getSettings().customSites.filter((h) => h !== host) })
  return accountsState()
}

export async function importCookies(text: string): Promise<AccountsState> {
  const lines = text.split(/\r?\n/).filter((l) => l.split('\t').length >= 7)
  if (!lines.length) throw new Error('That file has no cookies in it. Export cookies.txt in "Netscape" format.')
  writeFileSync(importedFile(), ['# Netscape HTTP Cookie File', ...lines, ''].join('\n'), { mode: 0o600 })
  return accountsState()
}

export async function clearImported(): Promise<AccountsState> {
  rmSync(importedFile(), { force: true })
  return accountsState()
}

// --------------------------------------------------------- cookies for yt-dlp

function toLine(c: Cookie): string | null {
  if (!c.domain || /[\t\r\n]/.test(c.name + c.value)) return null
  const domain = c.hostOnly ? c.domain.replace(/^\./, '') : c.domain.startsWith('.') ? c.domain : `.${c.domain}`
  return [
    `${c.httpOnly ? '#HttpOnly_' : ''}${domain}`,
    domain.startsWith('.') ? 'TRUE' : 'FALSE',
    c.path ?? '/',
    c.secure ? 'TRUE' : 'FALSE',
    String(Math.floor(c.expirationDate ?? 0)),
    c.name,
    c.value
  ].join('\t')
}

const dataLines = (text: string) => text.split(/\r?\n/).filter((l) => (l.startsWith('#HttpOnly_') || !l.startsWith('#')) && l.split('\t').length >= 7)

export interface CookieFile {
  /** Path to pass to yt-dlp, or null when there is nothing to send. */
  path: string | null
  /** Keep cookies the site refreshed during the run, then delete the file. */
  done(): Promise<void>
}

/** Everything the user signed in to or imported, as one private, temporary cookies.txt. */
export async function cookieFile(): Promise<CookieFile> {
  const lines = (await ses().cookies.get({})).map(toLine).filter((l): l is string => !!l)
  for (const f of [importedFile(), getSettings().cookiesFile]) {
    try {
      if (f && existsSync(f)) lines.push(...dataLines(readFileSync(f, 'utf8')))
    } catch {
      /* unreadable file: ignore */
    }
  }
  if (!lines.length) return { path: null, done: async () => {} }
  const dir = mkdtempSync(join(tmpdir(), 'omnifetch-c-'))
  const path = join(dir, 'cookies.txt')
  writeFileSync(path, ['# Netscape HTTP Cookie File', ...lines, ''].join('\n'), { mode: 0o600 })
  return {
    path,
    async done() {
      try {
        await absorb(path)
      } catch {
        /* keeping refreshed cookies is best effort */
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

/** Sites rotate session cookies as they are used; copy new values back so the sign-in keeps working. */
async function absorb(path: string): Promise<void> {
  if (!existsSync(path)) return
  const current = await ses().cookies.get({})
  const byKey = new Map(current.map((c) => [`${(c.domain ?? '').replace(/^\./, '')}|${c.path}|${c.name}`, c]))
  for (const line of dataLines(readFileSync(path, 'utf8'))) {
    const [rawDomain, , cpath, , expiry, name, value = ''] = line.replace(/^#HttpOnly_/, '').split('\t')
    const old = byKey.get(`${rawDomain.replace(/^\./, '')}|${cpath}|${name}`)
    if (!old || old.value === value) continue
    await ses().cookies.set({
      url: `https://${rawDomain.replace(/^\./, '')}${cpath}`,
      name,
      value,
      domain: old.hostOnly ? undefined : old.domain,
      path: cpath,
      secure: old.secure,
      httpOnly: old.httpOnly,
      sameSite: old.sameSite,
      expirationDate: Number(expiry) > 0 ? Number(expiry) : old.expirationDate
    })
  }
}

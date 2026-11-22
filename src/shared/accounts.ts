// Sites OmniFetch can sign in to, so downloads can use the user's own account
// (age-restricted, private, members-only or region-locked videos).

export interface SiteDef {
  id: string
  name: string
  /** page that starts signing in */
  login: string
  /** cookie domains that belong to the account */
  domains: string[]
  /** cookies whose presence means "signed in" */
  cookies: string[]
  /** hosts whose links this account applies to */
  hosts: string[]
}

export const SITES: SiteDef[] = [
  {
    id: 'youtube',
    name: 'YouTube',
    login:
      'https://accounts.google.com/ServiceLogin?service=youtube&passive=true&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin%3Faction_handle_signin%3Dtrue%26next%3Dhttps%253A%252F%252Fwww.youtube.com%252F',
    domains: ['youtube.com', 'google.com'],
    cookies: ['SAPISID', '__Secure-3PAPISID', 'LOGIN_INFO'],
    hosts: ['youtube.com', 'youtu.be', 'youtube-nocookie.com']
  },
  { id: 'instagram', name: 'Instagram', login: 'https://www.instagram.com/accounts/login/', domains: ['instagram.com'], cookies: ['sessionid'], hosts: ['instagram.com'] },
  { id: 'facebook', name: 'Facebook', login: 'https://www.facebook.com/login/', domains: ['facebook.com'], cookies: ['c_user'], hosts: ['facebook.com', 'fb.watch', 'fb.com'] },
  { id: 'tiktok', name: 'TikTok', login: 'https://www.tiktok.com/login', domains: ['tiktok.com'], cookies: ['sessionid', 'sessionid_ss'], hosts: ['tiktok.com'] },
  { id: 'x', name: 'X / Twitter', login: 'https://x.com/i/flow/login', domains: ['x.com', 'twitter.com'], cookies: ['auth_token'], hosts: ['x.com', 'twitter.com'] },
  { id: 'reddit', name: 'Reddit', login: 'https://www.reddit.com/login/', domains: ['reddit.com'], cookies: ['reddit_session', 'token_v2'], hosts: ['reddit.com', 'redd.it'] },
  { id: 'twitch', name: 'Twitch', login: 'https://www.twitch.tv/login', domains: ['twitch.tv'], cookies: ['auth-token'], hosts: ['twitch.tv'] },
  { id: 'vimeo', name: 'Vimeo', login: 'https://vimeo.com/log_in', domains: ['vimeo.com'], cookies: ['vimeo'], hosts: ['vimeo.com'] },
  { id: 'patreon', name: 'Patreon', login: 'https://www.patreon.com/login', domains: ['patreon.com'], cookies: ['session_id'], hosts: ['patreon.com'] },
  { id: 'bilibili', name: 'Bilibili', login: 'https://passport.bilibili.com/login', domains: ['bilibili.com'], cookies: ['SESSDATA'], hosts: ['bilibili.com', 'b23.tv'] }
]

export const siteById = (id: string) => SITES.find((s) => s.id === id)

/** Host of a web address without a leading "www.", or null when it is not one. */
export function hostOf(url: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`)
    if (!u.hostname.includes('.')) return null
    return u.hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
}

const within = (host: string, domain: string) => host === domain || host.endsWith('.' + domain)

/** The built-in site a link belongs to, if any. */
export function siteForUrl(url: string): SiteDef | undefined {
  const host = hostOf(url)
  return host ? SITES.find((s) => s.hosts.some((h) => within(host, h))) : undefined
}

/** The custom site (by host) a link belongs to, if the user signed in to it. */
export function customSiteForUrl(url: string, customSites: string[]): string | undefined {
  const host = hostOf(url)
  return host ? customSites.find((c) => within(host, c)) : undefined
}

/**
 * Why a site refused a link, when signing in is the likely fix:
 * "age" for age-restricted videos, "bot" for "confirm you're not a bot"
 * checks, "login" for private and members-only content.
 */
export function signInHint(error: string | undefined): 'age' | 'bot' | 'login' | null {
  if (!error) return null
  if (/confirm your age|age[- ]?restrict|inappropriate for some users|age[- ]?verif|age[- ]?gate|adult content|\b18\+|nsfw/i.test(error)) return 'age'
  if (/not a bot/i.test(error)) return 'bot'
  if (/(log|sign)[ -]?in|login required|private (video|account|post)|members[- ]only|only available (to|for) (registered|subscribers|members)|authenticat|--cookies|you need to log/i.test(error)) return 'login'
  return null
}

/** Cookies applied to a link should cover every domain the app knows about. */
export function cookieDomains(customSites: string[]): string[] {
  return [...new Set([...SITES.flatMap((s) => s.domains), ...customSites])]
}

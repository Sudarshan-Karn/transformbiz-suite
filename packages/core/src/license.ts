// License check for sold copies of the apps.
//
// The demo sites in this repo run with mode "off" and check nothing. A copy made for a buyer by
// scripts/license/package-for-buyer.mjs has mode "on": on start-up the app sends its license key
// and web address to the key server (services/license-server), which answers with a signed
// note saying whether this key may run here. The note is kept for 7 days, so the app keeps
// working if the server can't be reached for a while, and is renewed in the background.
//
// No imports here, so this file can be tested on its own (see services/license-server/test.mjs).

export type LicenseConfig =
  | { mode: 'off' }
  | { mode: 'on'; key: string; mark: string; server: string; publicKey: JsonWebKey; buyer?: string }

/** Why a copy is locked. Server reasons first, then ones the app finds itself. */
export type LockReason = 'invalid' | 'revoked' | 'wrong_domain' | 'app_not_licensed' | 'bad_signature' | 'no_crypto'

export type LicenseState =
  | { s: 'ok' }
  | { s: 'checking' }
  | { s: 'offline'; domain: string }
  | { s: 'locked'; reason: LockReason; domain: string; message?: string }

/** The signed note's contents. */
export type LicensePayload = { v: 1; s: 'ok' | Exclude<LockReason, 'bad_signature' | 'no_crypto'>; k: string; d: string; a: string; iat: number; exp: number; m?: string }

const RENEW_AFTER_MS = 12 * 60 * 60 * 1000 // renew a valid note in the background after 12 hours
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** "kpi-tracker-v3" -> "kpi-tracker": the app's folder name, which is what a key lists. */
export const appId = (ns: string) => ns.replace(/-v\d+$/, '')

/** Lower case, no trailing dot, no leading "www.". */
export const normDomain = (host: string) => host.trim().toLowerCase().replace(/\.$/, '').replace(/^www\./, '')

const b64uToBytes = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4))
  const out = new Uint8Array(b.length)
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i)
  return out
}

/** Checks the server's signature and returns the note, or null if it isn't genuine. */
export async function verifyNote(note: unknown, publicKey: JsonWebKey, subtle: SubtleCrypto): Promise<LicensePayload | null> {
  try {
    const { p, sig } = (note ?? {}) as { p?: unknown; sig?: unknown }
    if (typeof p !== 'string' || typeof sig !== 'string' || p.length > 4000) return null
    const key = await subtle.importKey('jwk', publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64uToBytes(sig), new TextEncoder().encode(p))
    if (!ok) return null
    const pl = JSON.parse(new TextDecoder().decode(b64uToBytes(p)))
    return pl && pl.v === 1 && typeof pl.s === 'string' && typeof pl.exp === 'number' ? (pl as LicensePayload) : null
  } catch {
    return null
  }
}

export type LicenseEnv = {
  hostname: string
  now: () => number
  fetch: typeof fetch
  storage: Pick<Storage, 'getItem' | 'setItem'>
  subtle: SubtleCrypto | undefined
  /** The build mark baked into the page's CSS (--tb-build), sent so a copy whose key was swapped still shows its origin. */
  buildMark?: () => string
}

/**
 * Runs the check and reports each state through `on`. Resolves when it has finished
 * (including any background renewal).
 */
export async function runLicenseCheck(cfg: LicenseConfig, app: string, env: LicenseEnv, on: (s: LicenseState) => void): Promise<void> {
  if (cfg.mode !== 'on') return on({ s: 'ok' })
  const domain = normDomain(env.hostname)
  if (LOCAL_HOSTS.has(domain)) return on({ s: 'ok' }) // a developer running it on their own computer
  if (!env.subtle) return on({ s: 'locked', reason: 'no_crypto', domain })

  const cacheKey = `tbl:${app}`
  const usable = (pl: LicensePayload | null) => !!pl && pl.k === cfg.key && pl.d === domain && pl.a === app && pl.exp * 1000 > env.now()
  let cached: LicensePayload | null = null
  try { cached = await verifyNote(JSON.parse(env.storage.getItem(cacheKey) || 'null'), cfg.publicKey, env.subtle) } catch {}
  if (!usable(cached)) cached = null

  if (cached?.s === 'ok') {
    on({ s: 'ok' })
    if (env.now() - cached.iat * 1000 < RENEW_AFTER_MS) return
  } else if (cached) {
    on({ s: 'locked', reason: cached.s, domain, message: cached.m })
  } else {
    on({ s: 'checking' })
  }

  let note: unknown
  try {
    let build = ''
    try { build = (env.buildMark?.() || '').trim().slice(0, 40) } catch {}
    const res = await env.fetch(`${cfg.server.replace(/\/$/, '')}/v1/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: cfg.key, domain, app, mark: cfg.mark, build }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    note = await res.json()
  } catch {
    // Server unreachable: a valid saved note keeps the app running until it expires.
    if (!cached) on({ s: 'offline', domain })
    return
  }

  const pl = await verifyNote(note, cfg.publicKey, env.subtle)
  if (!pl || pl.k !== cfg.key || pl.d !== domain || pl.a !== app) {
    if (cached?.s !== 'ok') on({ s: 'locked', reason: 'bad_signature', domain })
    return
  }
  try { env.storage.setItem(cacheKey, JSON.stringify(note)) } catch {}
  on(pl.s === 'ok' ? { s: 'ok' } : { s: 'locked', reason: pl.s, domain, message: pl.m })
}

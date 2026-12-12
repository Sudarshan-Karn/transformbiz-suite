// Cloud mode: the copy a buyer runs in their own Google Cloud.
//
// A buyer's zip is built with VITE_TB_MODE=cloud. The app then talks to its own server
// (services/cloud-server, deployed by deploy.sh to Cloud Run in the buyer's project), which keeps
// every record in BigQuery in that same project. Nothing is kept in the browser: the records load
// from the server when the app opens, each change is sent straight back, and changes made by
// teammates arrive every few seconds. Sign-in is the buyer's own Google Workspace account, checked
// by Google (Identity-Aware Proxy) before a request reaches the server.
//
// The demo sites are built without the flag and keep everything in memory for the visit.

export const CLOUD = (import.meta as any).env?.VITE_TB_MODE === 'cloud'

/** One record change. base is the version the editor started from (0 for a new record); seq is the server's version. */
export type Change = { e: string; id: string; row: Record<string, unknown> | null; base?: number; seq?: number }
export type Conflict = { e: string; id: string; row: Record<string, unknown> | null; seq: number; by: string }

export type LicenseView =
  | { s: 'ok'; until?: number }
  | { s: 'not_activated' }
  | { s: 'offline' }
  | { s: 'locked'; reason: string; message?: string }

export type Session = {
  email: string
  /** The person who ran deploy.sh. Only they can finish the first-run setup. */
  admin: boolean
  setupDone: boolean
  license: LicenseView
  /** App folders this copy is licensed for, e.g. ["crm-360", "inventory"]. */
  apps: string[]
  buyer?: string
  domain: string
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/${path}`, { credentials: 'same-origin', cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) {
    const err = new Error(body?.error || `HTTP ${r.status}`) as Error & { status: number; code?: string }
    err.status = r.status; err.code = body?.code; (err as any).conflicts = body?.conflicts
    throw err
  }
  return body as T
}

export const api = {
  session: () => call<Session>('session'),
  snapshot: () => call<{ seq: number; data: Record<string, Record<string, unknown>[]>; revs?: Record<string, Record<string, number>> }>('snapshot'),
  changes: (since: number) => call<{ seq: number; reset?: boolean; changes: Change[] }>(`changes?since=${since}`),
  write: (changes: Change[]) => call<{ seq: number }>('write', { method: 'POST', body: JSON.stringify({ changes }) }),
  setup: (body: { key: string; company: Record<string, string>; adminName: string }) => call<Session>('setup', { method: 'POST', body: JSON.stringify(body) }),
  recheckLicense: () => call<Session>('license/check', { method: 'POST', body: '{}' }),
}

/** Signs out of the Google sign-in for this app (Identity-Aware Proxy's own sign-out address). */
export const SIGN_OUT_URL = '/?gcp-iap-mode=CLEAR_LOGIN_COOKIE'

/** Text that only makes sense on the demo sites (like "in the demo nothing is sent"). A buyer's own system shows nothing. */
export const demoOnly = (s: string) => (CLOUD ? '' : s)

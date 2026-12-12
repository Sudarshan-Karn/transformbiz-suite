import { useSyncExternalStore } from 'react'
import type { Entity, Row, User } from './types'
import { makeRng } from './util'
import { CLOUD, api, type Change, type Conflict } from './cloud'

const SEED_V = '6'
let NS = 'tb'
let ENTS: Entity[] = []
let data: Record<string, Row[]> = {}
const subs = new Set<() => void>()
const EMPTY: Row[] = []

export const SEED_USERS: User[] = [
  { id: 'u-1', name: 'Sudarshan Karn', email: 'owner@demo.transformbiz.in', role: 'owner', title: 'Founder & CEO', active: true },
  { id: 'u-2', name: 'Priya Nair', email: 'manager@demo.transformbiz.in', role: 'manager', title: 'Operations Manager', active: true },
  { id: 'u-3', name: 'Rohan Mehta', email: 'staff@demo.transformbiz.in', role: 'staff', title: 'Executive – Operations', active: true },
  { id: 'u-4', name: 'Anjali Gupta', email: 'viewer@demo.transformbiz.in', role: 'viewer', title: 'Auditor (read-only)', active: true },
  { id: 'u-5', name: 'Vikram Singh', email: 'vikram@demo.transformbiz.in', role: 'staff', title: 'Accounts Executive', active: true },
]

function hash(s: string) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }

function applyCompute(e: Entity, r: Row): Row { return e.compute ? { ...r, ...e.compute(r) } : r }

function nextCode(e: Entity, rows: Row[]): string {
  const ac = e.autoCode!
  let max = 0
  for (const r of rows) { const m = String(r[ac.field] ?? '').match(/(\d+)$/); if (m) max = Math.max(max, +m[1]) }
  return ac.prefix + String(max + 1).padStart(ac.pad ?? 4, '0')
}

function order(ents: Entity[]): Entity[] {
  const done = new Set<string>(); const out: Entity[] = []
  const byKey = new Map(ents.map((e) => [e.key, e]))
  const visit = (e: Entity) => {
    if (done.has(e.key)) return
    done.add(e.key)
    for (const f of e.fields) if (f.ref && byKey.has(f.ref)) visit(byKey.get(f.ref)!)
    for (const k of e.seedAfter ?? []) if (byKey.has(k)) visit(byKey.get(k)!)
    out.push(e)
  }
  ents.forEach(visit)
  return out
}

function seedAll() {
  data = {}
  for (const e of order(ENTS)) {
    const r = makeRng(hash(e.key))
    const raw = e.seed ? e.seed(r, (k) => data[k] ?? []) : []
    const rows: Row[] = []
    raw.forEach((x, i) => {
      let row: Row = { id: `${e.key}-${i + 1}`, ...x } as Row
      if (e.autoCode && !row[e.autoCode.field]) row[e.autoCode.field] = e.autoCode.prefix + String(i + 1).padStart(e.autoCode.pad ?? 4, '0')
      rows.push(applyCompute(e, row))
    })
    data[e.key] = rows
  }
  data._users = SEED_USERS.map((u) => ({ ...u }))
  data._settings ??= []
  const rr = makeRng(7)
  data._activity = Array.from({ length: 14 }, (_, i) => {
    const e = ENTS[rr.int(0, ENTS.length - 1)]
    const u = SEED_USERS[rr.int(0, 4)]
    const act = rr.pick(['created', 'updated', 'updated', 'approved'])
    const rows = data[e.key] ?? []
    const row = rows.length ? rows[rr.int(0, rows.length - 1)] : null
    return { id: `a-${i}`, at: new Date(Date.now() - i * 3600e3 * rr.int(1, 5)).toISOString(), user: u.name, action: act, entity: e.label, label: row ? String(row[e.titleField] ?? '') : '' }
  })
}

// ---- Where records live ----------------------------------------------------------------------
// Demo sites: in memory for the visit (a reload brings back the sample data). Nothing is written to
// the browser. Cloud copies (cloud.ts): the buyer's own server and BigQuery. The rest of the app reads
// and writes the same in-memory lists either way; in cloud mode each change is sent to the server
// and teammates' changes are pulled in, so everyone works on one set of records.

/** Registers whose old entries are only trimmed locally, never deleted on the server. */
const APPEND_ONLY = new Set(['_activity'])
/** What the server holds, by register and id: the object last sent or received. A row whose object
 *  differs from this has changed locally; an id missing from the list has been deleted. */
let synced: Record<string, Map<string, Row>> = {}
/** The server's version of each record this browser last saw, sent with every save so a teammate's newer edit isn't overwritten. */
let revs: Record<string, Map<string, number>> = {}
const setRev = (e: string, id: string, v: number) => { (revs[e] ??= new Map()).set(id, v) }
let seq = 0
let flushTimer: ReturnType<typeof setTimeout> | undefined
let flushing: Promise<void> | null = null
let pollTimer: ReturnType<typeof setInterval> | undefined
type SyncState = { s: 'saved' | 'saving' | 'offline' | 'error'; message?: string; conflict?: string }
let syncState: SyncState = { s: 'saved' }
const syncSubs = new Set<() => void>()
function setSync(s: SyncState) { syncState = { conflict: syncState.conflict, ...s }; syncSubs.forEach((f) => f()) }
/** Clears the note that a teammate's edit came first. */
export function dismissConflict() { syncState = { ...syncState, conflict: undefined }; syncSubs.forEach((f) => f()) }
/** Saved / saving / can't reach the server: for the small status line in the header. */
export function useSyncState(): SyncState {
  return useSyncExternalStore((f) => { syncSubs.add(f); return () => syncSubs.delete(f) }, () => syncState)
}

function snapshotSynced() {
  synced = {}
  for (const [k, rows] of Object.entries(data)) synced[k] = new Map(rows.map((r) => [String(r.id), r]))
}

/** Every local change since the last send, worked out by comparing with what the server holds. */
function pendingChanges(): Change[] {
  const out: Change[] = []
  for (const [k, rows] of Object.entries(data)) {
    const was = synced[k] ?? new Map<string, Row>()
    const now = new Set<string>()
    for (const r of rows) { const id = String(r.id); now.add(id); if (was.get(id) !== r) out.push({ e: k, id, row: r, base: revs[k]?.get(id) ?? 0 }) }
    if (!APPEND_ONLY.has(k)) for (const id of was.keys()) if (!now.has(id)) out.push({ e: k, id, row: null, base: revs[k]?.get(id) ?? 0 })
  }
  for (const k of Object.keys(synced)) if (!data[k] && !APPEND_ONLY.has(k)) for (const id of synced[k].keys()) out.push({ e: k, id, row: null })
  return out
}

function markSynced(changes: Change[]) {
  for (const c of changes) {
    const m = (synced[c.e] ??= new Map())
    if (c.row) m.set(c.id, c.row as Row); else m.delete(c.id)
  }
}

function scheduleFlush() {
  if (!CLOUD) return
  clearTimeout(flushTimer)
  flushTimer = setTimeout(() => { void flush() }, 250)
}

/** Sends local changes to the server, 400 at a time. On failure they stay pending and are retried. */
export async function flush(): Promise<void> {
  if (!CLOUD) return
  if (flushing) { await flushing; return flush() }
  flushing = (async () => {
    let all = pendingChanges()
    if (!all.length) { setSync({ s: 'saved' }); return }
    setSync({ s: 'saving' })
    try {
      while (all.length) {
        const part = all.slice(0, 400)
        const res = await api.write(part)
        markSynced(part)
        for (const c of part) setRev(c.e, c.id, res.seq)
        seq = Math.max(seq, res.seq)
        all = all.slice(400)
      }
      setSync({ s: 'saved' })
    } catch (e: any) {
      if (e?.status === 409 && Array.isArray(e.conflicts)) {
        // A teammate saved these records first: show their version, keep every other change and send it again.
        for (const c of e.conflicts as Conflict[]) {
          const rows = data[c.e] ?? [], row = c.row as Row | null
          data[c.e] = row ? (rows.some((x) => x.id === c.id) ? rows.map((x) => (x.id === c.id ? row : x)) : [row, ...rows]) : rows.filter((x) => x.id !== c.id)
          const m = (synced[c.e] ??= new Map()); if (row) m.set(c.id, row); else m.delete(c.id)
          setRev(c.e, c.id, c.seq)
        }
        VER++; subs.forEach((f) => f())
        setSync({ s: 'saving', conflict: e.message })
        clearTimeout(flushTimer); flushTimer = setTimeout(() => { void flush() }, 250)
      }
      else if (e?.status === 403 || e?.status === 400 || e?.status === 413) {
        // The server refused (for example a change only the Owner may make): show its records again.
        setSync({ s: 'error', message: e.message })
        try { await loadCloud(); VER++; subs.forEach((f) => f()) } catch { /* next poll tries again */ }
      }
      else { setSync({ s: 'offline' }); clearTimeout(flushTimer); flushTimer = setTimeout(() => { void flush() }, 8000) }
    }
  })()
  try { await flushing } finally { flushing = null }
}

/** Brings in teammates' changes. A row with an unsent local change keeps the local version. */
async function pull() {
  if (!CLOUD || flushing) return
  try {
    const res = await api.changes(seq)
    if (res.reset) { await loadCloud(); VER++; subs.forEach((f) => f()); return }
    if (!res.changes.length) { seq = Math.max(seq, res.seq); return }
    const local = new Set(pendingChanges().map((c) => `${c.e}\u0000${c.id}`))
    for (const c of res.changes) {
      if (local.has(`${c.e}\u0000${c.id}`)) continue
      const rows = data[c.e] ?? []
      const row = c.row as Row | null
      if (row) {
        const i = rows.findIndex((x) => x.id === c.id)
        data[c.e] = i >= 0 ? rows.map((x, j) => (j === i ? row : x)) : (APPEND_ONLY.has(c.e) ? [row, ...rows].slice(0, 500) : [row, ...rows])
      } else data[c.e] = rows.filter((x) => x.id !== c.id)
      ;(synced[c.e] ??= new Map())
      if (row) synced[c.e].set(c.id, row); else synced[c.e].delete(c.id)
      if (typeof c.seq === 'number') setRev(c.e, c.id, c.seq)
    }
    seq = Math.max(seq, res.seq)
    VER++; subs.forEach((f) => f())
    if (syncState.s !== 'saved' && syncState.s !== 'saving') setSync({ s: 'saved' })
  } catch { if (syncState.s === 'saved') setSync({ s: 'offline' }) }
}

/** Loads every record from the buyer's server. Called once before the app first renders. */
export async function loadCloud() {
  const snap = await api.snapshot()
  data = {}
  for (const [k, rows] of Object.entries(snap.data)) data[k] = rows as Row[]
  for (const e of ENTS) data[e.key] ??= []
  data._users ??= []; data._activity ??= []; data._settings ??= []
  data._activity = [...data._activity].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 500)
  seq = snap.seq
  revs = {}
  for (const [k, m] of Object.entries(snap.revs ?? {})) revs[k] = new Map(Object.entries(m))
  snapshotSynced()
  if (!pollTimer && typeof window !== 'undefined') {
    pollTimer = setInterval(() => { if (document.visibilityState === 'visible') void pull() }, 10000)
    window.addEventListener('focus', () => { void pull() })
    window.addEventListener('beforeunload', (ev) => { if (pendingChanges().length) { void flush(); ev.preventDefault() } })
  }
}

/** First-run setup's "start with sample data": writes the demo records into the buyer's own store. */
export async function loadSampleData() {
  const keep = { _users: data._users ?? [], _settings: data._settings ?? [] }
  seedAll()
  data._users = keep._users; data._settings = keep._settings
  VER++; subs.forEach((f) => f())
  await flush()
}

let VER = 0
function emit() { VER++; subs.forEach((f) => f()); scheduleFlush() }
/** Re-render when any record changes; for views that read many registers, like the alert bell. */
export function useDataVersion(): number {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => VER)
}

export function initDB(ns: string, ents: Entity[]) {
  NS = ns; ENTS = ents
  if (CLOUD) { data = {}; return } // filled by loadCloud() before the app renders
  seedAll()
}
/** Demo only: put the sample data back. A cloud copy never wipes its records. */
export function resetDB() { if (CLOUD) return; seedAll(); emit() }
export const dbNamespace = () => `${NS}:${SEED_V}`

// ---- Shared settings (company profile, business UPI ID, …), one row per setting ----------------
export function getSetting<T = Record<string, unknown>>(id: string): T | undefined {
  return (data._settings ?? []).find((r) => r.id === id)?.value as T | undefined
}
export function useSetting<T = Record<string, unknown>>(id: string): T | undefined {
  const rows = useRows('_settings')
  return rows.find((r) => r.id === id)?.value as T | undefined
}
export function setSetting(id: string, value: unknown, by?: string, label?: string) {
  const rows = data._settings ?? []
  const row = { id, value } as unknown as Row
  data._settings = rows.some((r) => r.id === id) ? rows.map((r) => (r.id === id ? row : r)) : [...rows, row]
  if (by) log(by, 'updated', 'Setting', label ?? id)
  emit()
}
export function entities() { return ENTS }

export function useRows(key: string): Row[] {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => data[key] ?? EMPTY)
}
export function getRows(key: string): Row[] { return data[key] ?? EMPTY }

export function log(user: string, action: string, entity: string, label: string) {
  data._activity = [{ id: 'a-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: new Date().toISOString(), user, action, entity, label }, ...(data._activity ?? [])].slice(0, 150)
}

export function saveRow(e: Entity, row: Partial<Row>, user: string, verb?: string): Row {
  const rows = data[e.key] ?? []
  const isNew = !row.id
  let r: Row = { ...(row as Row) }
  if (isNew) {
    // rows saved in the same millisecond (an import, a set of rows added at once) must not share an id
    let id = `${e.key}-${Date.now().toString(36)}`
    while (rows.some((x) => x.id === id)) id = `${e.key}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    r.id = id
    if (e.autoCode && !r[e.autoCode.field]) r[e.autoCode.field] = nextCode(e, rows)
  }
  r = applyCompute(e, r)
  data[e.key] = isNew ? [r, ...rows] : rows.map((x) => (x.id === r.id ? r : x))
  log(user, verb ?? (isNew ? 'created' : 'updated'), e.label, String(r[e.titleField] ?? ''))
  e.afterWrite?.(r)
  emit()
  return r
}
export function removeRow(e: Entity, id: string, user: string) {
  const row = (data[e.key] ?? []).find((x) => x.id === id)
  data[e.key] = (data[e.key] ?? []).filter((x) => x.id !== id)
  log(user, 'deleted', e.label, row ? String(row[e.titleField] ?? '') : id)
  if (row) e.afterWrite?.(row)
  emit()
}

/** Quietly update one row (recomputed, not logged) — used to keep linked records in step. */
export function patchRow(key: string, id: string, patch: Partial<Row>) {
  const e = ENTS.find((x) => x.key === key); if (!e) return
  data[key] = (data[key] ?? []).map((x) => (x.id === id ? applyCompute(e, { ...x, ...patch }) : x))
  scheduleFlush()
}

// users (team management)
export function saveUser(u: Partial<User>, by: string) {
  const list = (data._users ?? []) as unknown as User[]
  if (u.id) data._users = list.map((x) => (x.id === u.id ? { ...x, ...u } : x)) as any
  else data._users = [{ id: 'u-' + Date.now().toString(36), active: true, ...u } as User, ...list] as any
  log(by, u.id ? 'updated' : 'created', 'Team member', String(u.name ?? ''))
  emit()
}
export function removeUser(id: string, by: string) {
  const list = (data._users ?? []) as unknown as User[]
  const u = list.find((x) => x.id === id)
  data._users = list.filter((x) => x.id !== id) as any
  log(by, 'deleted', 'Team member', u?.name ?? id)
  emit()
}

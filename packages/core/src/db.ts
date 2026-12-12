import { useSyncExternalStore } from 'react'
import type { Entity, Row, User } from './types'
import { makeRng } from './util'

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

function persist() { try { localStorage.setItem(`tb:${NS}:${SEED_V}`, JSON.stringify(data)) } catch {} }
let VER = 0
function emit() { VER++; persist(); subs.forEach((f) => f()) }
/** Re-render when any record changes; for views that read many registers, like the alert bell. */
export function useDataVersion(): number {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => VER)
}

export function initDB(ns: string, ents: Entity[]) {
  NS = ns; ENTS = ents
  try {
    const raw = localStorage.getItem(`tb:${NS}:${SEED_V}`)
    if (raw) { data = JSON.parse(raw); if (ents.every((e) => data[e.key])) return }
  } catch {}
  seedAll(); persist()
}
export function resetDB() { seedAll(); emit() }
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

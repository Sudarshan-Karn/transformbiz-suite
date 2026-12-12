// KPI tracker: metrics fetched from the other TransformBiz modules, so nobody types them in.
// Every read goes through readRows(), which is the shared data layer (core getRows) by default.
// When the data moves to the buyer's own Google Cloud, the same catalogue keeps working: only the
// reader behind readRows changes (setSourceReader), and each metric already names the registers it needs.
import { getRows, getEntity, todayISO, saveRow } from '@tb/core'
import type { Row, ModuleDef, MetricDef } from '@tb/core'
import { slipAlert } from './kpi'
import { iso } from './metric-kit'

type Get = (key: string) => Row[]
let reader: Get = (k) => getRows(k)
/** Swap where module data is read from (for example a BigQuery-backed cache). */
export function setSourceReader(fn: Get) { reader = fn }
export const readRows: Get = (k) => reader(k)
/** Which registers this copy of the app can see. A register that isn't loaded here can't be fetched yet. */
let has: (key: string) => boolean = (k) => !!getEntity(k)
export function setSourceAvailability(fn: (key: string) => boolean) { has = fn }

export const PERIODS = ['Today', 'This week', 'This month', 'This quarter', 'Last 30 days'] as const
export type Period = (typeof PERIODS)[number]

/** First and last day (inclusive) of a period ending today. */
export function rangeOf(p: Period | string | undefined, today = todayISO()): [string, string] {
  const t = new Date(today + 'T00:00:00Z'), y = t.getUTCFullYear(), m = t.getUTCMonth()
  if (p === 'Today') return [today, today]
  if (p === 'This week') { const dow = (t.getUTCDay() + 6) % 7; return [iso(new Date(Date.UTC(y, m, t.getUTCDate() - dow))), today] }
  if (p === 'This quarter') return [iso(new Date(Date.UTC(y, m - (m % 3), 1))), today]
  if (p === 'Last 30 days') return [iso(new Date(Date.UTC(y, m, t.getUTCDate() - 29))), today]
  return [iso(new Date(Date.UTC(y, m, 1))), today]
}

export type Source = MetricDef & { module: string; moduleName: string }

/**
 * Every module's declared metrics (ModuleDef.metrics). The tracker reads this list and nothing else,
 * so a new module that declares metrics appears in the tracker with no change here.
 */
let MODS: ModuleDef[] = []
export function setMetricModules(mods: ModuleDef[]) { MODS = mods }
export function allSources(): Source[] {
  const seen = new Set<string>(), out: Source[] = []
  for (const m of MODS) for (const d of m.metrics ?? []) {
    if (seen.has(d.id)) continue
    seen.add(d.id); out.push({ ...d, module: d.group ? `${m.id}:${d.group}` : m.id, moduleName: d.group ?? m.short ?? m.name })
  }
  return out
}
/** The groups to pick from: one per module, plus any group a module names (e.g. 360 CRM). */
export function sourceModules(): { id: string; name: string }[] {
  const out = new Map<string, string>()
  for (const s of allSources()) if (!out.has(s.module)) out.set(s.module, s.moduleName)
  return [...out].map(([id, name]) => ({ id, name }))
}

export const sourceOf = (id?: string) => allSources().find((s) => s.id === id)
export const moduleName = (id?: string) => sourceModules().find((m) => m.id === id)?.name ?? 'another module'
/** Can this copy of the app read the registers a metric needs? */
export const canFetch = (s: Source) => s.needs.every((k) => has(k))

/** The metric's number now, or null when its module's data isn't here or there is nothing to count yet. */
export function fetchValue(s: Source, period?: string): number | null {
  if (!canFetch(s)) return null
  const [a, b] = rangeOf(s.flow ? period : 'This month')
  try { const v = s.calc(readRows, a, b); return v === null || !isFinite(v) ? null : v } catch { return null }
}
export const periodWords = (s: Source, period?: string) => (s.flow ? (period || 'This month').toLowerCase() : 'right now')
/** "From Payments, this month" for a linked metric, or null. */
export function linkedWords(k: Record<string, any>) { const s = sourceOf(k.source); return s ? `From ${s.moduleName}, ${periodWords(s, k.period)}` : null }

type Save = (entityKey: string, row: Partial<Row>) => Row | void
const sysSave: Save = (key, row) => { const e = getEntity(key); return e ? saveRow(e, row, 'Fetched from module') : undefined }

/**
 * Bring every linked metric up to date. A changed number updates the metric, and today's fetched
 * reading is kept as one point on the trend (updated during the day, not added again).
 * Returns how many metrics changed. Safe to call often: an unchanged number saves nothing.
 */
export function syncLinked(save: Save = sysSave): number {
  let n = 0
  const t = todayISO()
  for (const k of getRows('kpis')) {
    const s = sourceOf(k.source); if (!s) continue
    const v = fetchValue(s, k.period); if (v === null || v === +k.actual) continue
    const rd = getRows('kpiReadings').filter((r) => r.kpi === k.id)
    const mine = rd.find((r) => r.date === t && r.fetched)
    const prev = rd.filter((r) => String(r.date) < t).sort((a, b) => String(a.date).localeCompare(String(b.date))).pop()
    slipAlert(k, v, save)
    // previous stays the last number from an earlier day, so "since last time" means since yesterday or before
    save('kpis', { ...k, previous: prev ? +prev.value : k.previous ?? k.actual, actual: v })
    if (mine) save('kpiReadings', { ...mine, value: v })
    else save('kpiReadings', { kpi: k.id, date: t, value: v, note: `Fetched from ${s.moduleName}`, by: 'Fetched from module', fetched: true })
    n++
  }
  return n
}

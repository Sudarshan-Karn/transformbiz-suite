// KPI tracker: year to date on the Indian financial year (April to March). Each metric rolls its months
// up the way its number works: money that flows in is added up, rates are averaged, balances take the latest month.
import type { Row } from '@tb/core'
import { todayISO } from '@tb/core'
import { attain, addsUp, ym, addMonths, monthActual, monthStatus, targetFor } from './kpi'
import { sourceOf } from './kpi-sources'

export const ROLLUPS = ['Sum', 'Average', 'Latest'] as const
export type Rollup = (typeof ROLLUPS)[number]
export const ROLLUP_WORDS: Record<Rollup, string> = { Sum: 'Added up', Average: 'Average of months', Latest: 'Latest month' }

/** The year the financial year starts in: 2026 for April 2026 to March 2027. */
export const fyOf = (iso = todayISO()) => (+iso.slice(5, 7) >= 4 ? +iso.slice(0, 4) : +iso.slice(0, 4) - 1)
export const fyWords = (fy: number) => `FY ${fy}-${String((fy + 1) % 100).padStart(2, '0')}`
/** Months of a financial year up to the given month (or the whole year once it is over). */
export function fyMonths(fy: number, upto = ym()) {
  const out: string[] = []
  for (let m = `${fy}-04`; m <= `${fy + 1}-03` && m <= upto; m = addMonths(m, 1)) out.push(m)
  return out
}

/** How a metric's months add up. Set on the metric, or worked out: rupee flows add up, a balance from a module takes the latest, the rest average. */
export function rollupOf(k: Record<string, any>): Rollup {
  if (ROLLUPS.includes(k.rollup)) return k.rollup
  const s = k.source && k.source !== 'custom' ? sourceOf(k.source) : undefined
  if (s && !s.flow) return 'Latest'
  // per-item figures and balances in rupees (average deal size, money outstanding) don't add up across months
  return addsUp(k.unit) && !/average|avg|\bper\b|size|ratio|margin|balance|outstanding|stock|value of/i.test(String(k.name ?? '')) ? 'Sum' : 'Average'
}
const r1 = (n: number) => Math.round(n * 10) / 10
function roll(vals: number[], how: Rollup) {
  if (!vals.length) return null
  if (how === 'Sum') return r1(vals.reduce((a, b) => a + b, 0))
  if (how === 'Latest') return vals[vals.length - 1]
  return r1(vals.reduce((a, b) => a + b, 0) / vals.length)
}

export type Ytd = {
  months: { month: string; actual: number | null; target: number; status: string | null }[]
  actual: number | null; target: number | null; attainment: number | null; status: string | null
  missing: number; lastYear: number | null; rollup: Rollup
}
/**
 * One metric's financial year so far. Months with no number are left out of the total and its goal
 * (so a missed entry doesn't read as a zero month), and counted in `missing`.
 */
export function ytdOf(k: Row, rd: Row[], ts: Row[], fy = fyOf(), upto = ym()): Ytd {
  const how = rollupOf(k), low = k.direction === 'Lower'
  const months = fyMonths(fy, upto).map((month) => {
    const actual = monthActual(k, month, rd), target = targetFor(k, month, ts)
    return { month, actual, target, status: actual === null ? null : monthStatus(k, actual, target) }
  })
  const got = months.filter((m) => m.actual !== null)
  // a month before the metric's first number isn't a gap: the metric didn't exist yet
  const first = rd.filter((r) => r.kpi === k.id).reduce((a, r) => (!a || String(r.date) < a ? String(r.date) : a), '').slice(0, 7)
  const actual = roll(got.map((m) => m.actual as number), how)
  const target = roll(got.map((m) => m.target), how)
  const attainment = actual === null || target === null ? null : attain(target, actual, low)
  // the same months a year earlier
  const before = months.map((m) => monthActual(k, addMonths(m.month, -12), rd)).filter((v): v is number => v !== null)
  return { months, actual, target, attainment, status: actual === null || target === null ? null : monthStatus(k, actual, target), missing: first ? months.filter((m) => m.actual === null && m.month >= first).length : 0, lastYear: roll(before, how), rollup: how }
}

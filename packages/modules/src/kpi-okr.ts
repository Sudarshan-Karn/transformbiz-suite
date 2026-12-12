// KPI tracker: action plans on metrics that slip, and quarterly objectives with key results (OKRs).
// Kept apart from kpi.ts so nothing here is needed while kpi.ts loads; it only reads rows.
import type { Entity, Row, Alert } from '@tb/core'
import { getRows, patchRow, todayISO, daysBetween } from '@tb/core'
import { f, N } from './h'
import { toEmployee } from './nudge'

const exploreOf = (id: string) => `/m/kpi/p/explore?k=${id}`

/* ───────────── Action plans ───────────── */

export const ACTION_STATES = ['Open', 'Done', 'Dropped']
/** An off-track metric with no open action is a miss nobody is working on. */
export const needsPlan = (k: Record<string, any>, acts: Row[]) => k.status === 'Off Track' && !acts.some((a) => a.kpi === k.id && a.status === 'Open')
export const lateBy = (a: Record<string, any>, today = todayISO()) => (a.status === 'Open' && a.dueDate && String(a.dueDate) < today ? daysBetween(String(a.dueDate), today) : 0)
export const actionsOf = (id: string, acts: Row[]) => acts.filter((a) => a.kpi === id).sort((a, b) => (a.status === 'Open' ? 0 : 1) - (b.status === 'Open' ? 0 : 1) || String(a.dueDate ?? '').localeCompare(String(b.dueDate ?? '')))

const ACTS: [string, string, number, number, string?][] = [
  // [metric name, action, due in days (negative = past), owner index, done result]
  ['Collection efficiency', 'Call the 15 largest overdue distributors and agree payment dates', 3, 3],
  ['Collection efficiency', 'Stop new dispatches to accounts over 90 days overdue', -2, 3],
  ['Days sales outstanding', 'Move new dealers to 30-day credit terms', 10, 9],
  ['Machine downtime', 'Weekly preventive check on press line 2', 5, 6],
  ['Machine downtime', 'Stock the two spares that failed most last quarter', -12, 6, 'Spares in stock; two breakdowns fixed same day'],
]

const actions: Entity = {
  key: 'kpiActions', label: 'Action', plural: 'Action Plans', icon: 'check', description: 'What each owner is doing to bring a slipping metric back on track, and by when.',
  nudge: (a) => a.status !== 'Open' ? undefined : toEmployee(a.owner, `Action due: ${a.title}`, `"${a.title}" is due ${a.dueDate ?? 'soon'}. Please mark it done in the KPI tracker, or say what is holding it up.`, a.title),
  titleField: 'title', subtitleField: 'kpi', autoCode: { field: 'code', prefix: 'ACT-', pad: 3 }, defaultSort: { key: 'dueDate', dir: 'asc' },
  fields: [
    f.code('code', 'ID'), f.text('title', 'Action', { required: true }), f.ref('kpi', 'For metric', 'kpis', { required: true }), f.ref('owner', 'Owner', 'employees', { required: true }),
    f.date('dueDate', 'Due', { required: true }), f.sel('status', 'Status', ACTION_STATES, { tabs: true }), f.text('result', 'What changed', { hideInTable: true, hint: 'Filled in when it is done' }),
    f.date('doneOn', 'Done on', { hideInForm: true, hideInTable: true }), f.calc('late', 'Days late', 'number'),
  ],
  actions: [
    { label: 'Mark done', icon: 'check', tone: 'green', when: (r) => r.status === 'Open', patch: () => ({ status: 'Done', doneOn: todayISO() }) },
    { label: 'Drop', icon: 'x', tone: 'slate', when: (r) => r.status === 'Open', patch: () => ({ status: 'Dropped' }) },
  ],
  compute: (a) => ({ status: a.status || 'Open', late: lateBy({ ...a, status: a.status || 'Open' }) }),
  seedAfter: ['employees'],
  seed: (r, get) => {
    const ks = get('kpis')
    return ACTS.flatMap(([name, title, due, o, result]) => {
      const k = ks.find((x) => x.name === name); if (!k) return []
      return [{ title, kpi: k.id, owner: `employees-${((o - 1) % N.employees) + 1}`, dueDate: r.day(due), status: result ? 'Done' : 'Open', result, doneOn: result ? r.day(due + 1) : undefined }]
    })
  },
}

/* ───────────── Objectives and key results ───────────── */

/** "2026-Q4" for a date. */
export const quarterOf = (iso = todayISO()) => `${iso.slice(0, 4)}-Q${Math.floor((+iso.slice(5, 7) - 1) / 3) + 1}`
export function quarterRange(q: string): [string, string] {
  const y = +q.slice(0, 4), n = +q.slice(-1), m = (n - 1) * 3
  const end = new Date(Date.UTC(y, m + 3, 0)).toISOString().slice(0, 10)
  return [`${y}-${String(m + 1).padStart(2, '0')}-01`, end]
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const quarterWords = (q: string) => { const m = (+q.slice(-1) - 1) * 3; return `${MON[m]} to ${MON[m + 2]} ${q.slice(0, 4)}` }
export const nextQuarters = (n = 3, from = todayISO()) => { const out: string[] = []; let q = quarterOf(from); for (let i = 0; i < n; i++) { out.push(q); const [, e] = quarterRange(q); const d = new Date(e + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); q = quarterOf(d.toISOString().slice(0, 10)) } return out }
/** How much of the quarter has gone, 0 to 100. */
export function elapsed(q: string, today = todayISO()) {
  const [a, b] = quarterRange(q)
  if (today < a) return 0
  if (today > b) return 100
  return Math.round(((daysBetween(a, today) + 1) / (daysBetween(a, b) + 1)) * 100)
}

/** A key result's number now: a linked metric's live number, otherwise what was entered. */
export const krCurrent = (kr: Row, ks: Row[]) => { const k = kr.kpi ? ks.find((x) => x.id === kr.kpi) : undefined; return k ? +k.actual : +kr.current || 0 }
/** Share of the way from start to target, 0 to 100. Works both ways, so "cut downtime from 7% to 4%" counts down. */
export function krProgress(kr: Row, ks: Row[]) {
  const start = +kr.start || 0, target = +kr.target, cur = krCurrent(kr, ks)
  if (!isFinite(target)) return 0
  if (target === start) return (target >= start ? cur >= target : cur <= target) ? 100 : 0
  return Math.max(0, Math.min(100, Math.round(((cur - start) / (target - start)) * 100)))
}
/** Ahead or behind the calendar: progress against how much of the quarter has gone. */
export function paceOf(progress: number, q: string, today = todayISO()) {
  const due = elapsed(q, today)
  if (progress >= 100) return 'Done'
  if (progress >= due - 10) return 'On Track'
  return progress >= due - 25 ? 'At Risk' : 'Off Track'
}
export function objectiveProgress(o: Row, krs: Row[], ks: Row[]) {
  const mine = krs.filter((x) => x.objective === o.id)
  const progress = mine.length ? Math.round(mine.reduce((a, x) => a + krProgress(x, ks), 0) / mine.length) : 0
  return { krs: mine, progress, status: mine.length ? paceOf(progress, o.quarter || quarterOf()) : 'No key results' }
}

const OBJ: [string, number, string][] = [
  ['Grow the dealer network in the South', 8, 'We sell well in the North and West; the South is where the next ₹40 Lakh a month comes from.'],
  ['Get paid faster', 3, 'Cash is tied up in old invoices. Collect what we bill, on time.'],
  ['Make the plant dependable', 6, 'Fewer stoppages, so orders leave when we promised.'],
]
// [objective index, key result, linked metric name or '', start, target, current, unit, owner index]
const KRS: [number, string, string, number, number, number, string, number][] = [
  [1, 'Sign 25 new dealers in Tamil Nadu and Kerala', '', 0, 25, 20, 'dealers', 8],
  [1, 'Reach ₹30 Lakh a month from the South', '', 18, 30, 28, '₹ Lakh', 8],
  [1, 'Train every new dealer within 2 weeks of signing', '', 0, 100, 80, '%', 2],
  [2, 'Collection efficiency from 81% to 92%', 'Collection efficiency', 81, 92, 0, '%', 3],
  [2, 'Days sales outstanding from 62 to 45', 'Days sales outstanding', 62, 45, 0, 'Days', 3],
  [3, 'Machine downtime from 7% to 4%', 'Machine downtime', 7, 4, 0, '%', 6],
  [3, 'On-time delivery at 95% or more', 'On-time delivery', 93, 95, 0, '%', 1],
]

const objectives: Entity = {
  key: 'kpiObjectives', label: 'Objective', plural: 'Objectives', icon: 'target', description: 'What the business wants to achieve this quarter, measured by a few key results.',
  titleField: 'name', subtitleField: 'quarter', autoCode: { field: 'code', prefix: 'OBJ-', pad: 3 }, defaultSort: { key: 'code', dir: 'asc' },
  fields: [
    f.code('code', 'ID'), f.text('name', 'Objective', { required: true }), f.ref('owner', 'Owner', 'employees'), f.text('quarter', 'Quarter', { required: true, hint: 'e.g. 2026-Q4' }),
    f.text('why', 'Why it matters', { hideInTable: true }), f.calc('progress', 'Progress', 'percent'), f.calc('status', 'Pace', 'select', { options: ['On Track', 'At Risk', 'Off Track', 'Done', 'No key results'], filter: true }),
  ],
  compute: (o) => { const { progress, status } = objectiveProgress(o, getRows('kpiKeyResults'), getRows('kpis')); return { progress, status } },
  // key results are seeded first (they name objectives by their seed ids), so progress is right from the start
  seedAfter: ['kpiKeyResults', 'employees'],
  seed: () => OBJ.map(([name, o, why]) => ({ name, owner: `employees-${((o - 1) % N.employees) + 1}`, quarter: quarterOf(), why })),
}

const keyResults: Entity = {
  key: 'kpiKeyResults', label: 'Key result', plural: 'Key Results', icon: 'trend', description: 'The numbers that show an objective was met. Link one to a metric and it moves by itself.',
  titleField: 'name', subtitleField: 'objective', autoCode: { field: 'code', prefix: 'KR-', pad: 3 }, defaultSort: { key: 'code', dir: 'asc' },
  fields: [
    f.code('code', 'ID'), f.text('name', 'Key result', { required: true }), f.ref('objective', 'Objective', 'kpiObjectives', { required: true }),
    f.ref('kpi', 'Moves with metric', 'kpis', { hint: 'Optional. Linked key results read the metric\'s number, so nobody updates them.' }),
    f.num('start', 'Start', { required: true }), f.num('target', 'Target', { required: true }), f.num('current', 'Now', { hint: 'Leave it for a linked key result.' }), f.text('unit', 'Unit', { hideInTable: true }),
    f.ref('owner', 'Owner', 'employees'), f.calc('progress', 'Progress', 'percent'),
  ],
  compute: (kr) => { const ks = getRows('kpis'); return { current: krCurrent(kr, ks), progress: krProgress(kr, ks) } },
  // a key result that changes moves its objective's progress
  afterWrite: (kr) => { if (kr.objective) patchRow('kpiObjectives', kr.objective, {}) },
  seedAfter: ['employees'],
  seed: (_r, get) => {
    const ks = get('kpis')
    return KRS.map(([o, name, metric, start, target, current, unit, who]) => {
      const k = metric ? ks.find((x) => x.name === metric) : undefined
      return { name, objective: `kpiObjectives-${o}`, kpi: k?.id, start, target, current: k ? +k.actual : current, unit, owner: `employees-${((who - 1) % N.employees) + 1}` }
    })
  },
}

export const KPI_PLAN_ENTITIES = [actions, objectives, keyResults]

/** For the bell: off-track metrics nobody has a plan for, and actions past their date. */
export function planAlerts(): Alert[] {
  const ks = getRows('kpis'), acts = getRows('kpiActions'), today = todayISO()
  const noPlan: Alert[] = ks.filter((k) => needsPlan(k, acts)).map((k) => ({
    id: `kpi-noplan-${k.id}`, level: 'warn' as const, title: `${k.name} is off track and has no action plan`, detail: 'Agree one step and an owner', due: today, to: exploreOf(k.id), module: 'KPI',
    nudge: toEmployee(k.owner, `Plan needed: ${k.name}`, `"${k.name}" is off track and has no action plan yet. Please add the next step and a date in the KPI tracker.`, k.name),
  }))
  const late: Alert[] = acts.filter((a) => lateBy(a, today) > 0).map((a) => ({
    id: `kpi-late-${a.id}`, level: 'warn' as const, title: `Action ${lateBy(a, today)}d late: ${a.title}`, detail: ks.find((k) => k.id === a.kpi)?.name, due: a.dueDate, to: exploreOf(a.kpi), module: 'KPI',
    nudge: toEmployee(a.owner, `Action due: ${a.title}`, `"${a.title}" was due ${a.dueDate}. Please mark it done in the KPI tracker, or say what is holding it up.`, a.title),
  }))
  return [...noPlan, ...late]
}

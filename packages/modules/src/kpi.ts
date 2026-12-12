import type { Entity, ModuleDef, Row, Alert, Importer } from '@tb/core'
import { getRows, getEntity, saveRow, todayISO, daysBetween } from '@tb/core'
import { f, N, A } from './h'
import { employees } from './common'
import { toEmployee } from './nudge'
import { KPI_PLAN_ENTITIES, planAlerts } from './kpi-okr'

const CATS = ['Sales', 'Finance', 'Operations', 'HR', 'Customer']
// [name, category, unit, target, actual, previous, lowerIsBetter, formula?]
type Seed = [string, string, string, number, number, number, boolean, string?]
const K: Seed[] = [
  ['Monthly revenue', 'Sales', '₹ Lakh', 120, 112, 104, false], ['Lead conversion rate', 'Sales', '%', 22, 24, 21, false], ['Average deal size', 'Sales', '₹ Lakh', 3.5, 3.1, 3.3, false],
  ['Gross margin', 'Finance', '%', 32, 33.5, 31, false], ['Collection efficiency', 'Finance', '%', 92, 81, 85, false], ['Days sales outstanding', 'Finance', 'Days', 45, 58, 62, true],
  ['On-time delivery', 'Operations', '%', 95, 96, 93, false], ['Machine downtime', 'Operations', '%', 4, 6.8, 5.5, true], ['Order fulfilment rate', 'Operations', '%', 98, 94, 95, false],
  ['Employee attrition', 'HR', '%', 8, 6, 9, true], ['Attendance rate', 'HR', '%', 96, 94.5, 95, false], ['Customer satisfaction (CSAT)', 'Customer', '/5', 4.5, 4.3, 4.2, false],
  ['Net Promoter Score', 'Customer', 'pts', 50, 38, 41, false], ['Complaint resolution time', 'Customer', 'Hours', 24, 21, 30, true],
  // worked out from other metrics, so nobody types them
  ['Gross profit', 'Finance', '₹ Lakh', 38.4, 0, 0, false, '[Monthly revenue] * [Gross margin] / 100'],
  ['Cash collected', 'Finance', '₹ Lakh', 110.4, 0, 0, false, '[Monthly revenue] * [Collection efficiency] / 100'],
]
/** Per-metric thresholds where the default (on track at 95% of goal, at risk from 80%) is too loose. */
const STRICT: Record<string, [number, number]> = { 'Order fulfilment rate': [99, 90], 'Customer satisfaction (CSAT)': [97, 90] }

export const attain = (target: number, actual: number, low: boolean) => Math.min(150, Math.round((low ? target / (actual || 1) : actual / (target || 1)) * 100))
export const greenAt = (k: Record<string, any>) => +k.greenAt || 95
export const amberAt = (k: Record<string, any>) => +k.amberAt || 80

/** How often each metric is reviewed, so a monthly number is not shown as daily. */
const FREQ: Record<string, string> = {
  'Monthly revenue': 'Weekly', 'Lead conversion rate': 'Weekly', 'Average deal size': 'Monthly', 'Gross margin': 'Monthly', 'Collection efficiency': 'Weekly', 'Days sales outstanding': 'Weekly',
  'On-time delivery': 'Daily', 'Machine downtime': 'Daily', 'Order fulfilment rate': 'Daily', 'Employee attrition': 'Monthly', 'Attendance rate': 'Weekly',
  'Customer satisfaction (CSAT)': 'Weekly', 'Net Promoter Score': 'Monthly', 'Complaint resolution time': 'Weekly', 'Gross profit': 'Monthly', 'Cash collected': 'Weekly',
}
export const FREQ_DAYS: Record<string, number> = { Daily: 1, Weekly: 7, Monthly: 30 }

/* ───────────── Calculated metrics ───────────── */

/** The metric names a formula uses, e.g. "[Monthly revenue] * [Gross margin] / 100" → both names. */
export const refsOf = (formula?: string) => [...String(formula ?? '').matchAll(/\[([^\]]+)\]/g)].map((m) => m[1].trim())

/** Works out a formula of [Metric name], numbers, + - * / and brackets. No eval: a small parser, so a typo can only return null. */
export function evalFormula(formula: string | undefined, val: (name: string) => number | undefined): number | null {
  const src = String(formula ?? '').trim(); if (!src) return null
  const vals: number[] = []; let missing = false
  const s = src.replace(/\[([^\]]+)\]/g, (_m, n: string) => { const v = val(n.trim()); if (v === undefined || !isFinite(v)) missing = true; vals.push(v ?? 0); return ` #${vals.length - 1} ` })
  if (missing) return null
  const toks = s.match(/#\d+|\d+(?:\.\d+)?|[-+*/()]/g)
  if (!toks || toks.join('') !== s.replace(/\s+/g, '')) return null
  let i = 0
  const atom = (): number => {
    const t = toks[i++]; if (t === undefined) throw new Error('end')
    if (t === '(') { const v = expr(); if (toks[i++] !== ')') throw new Error(')'); return v }
    if (t === '-') return -atom()
    if (t[0] === '#') return vals[+t.slice(1)]
    const n = +t; if (isNaN(n)) throw new Error('nan'); return n
  }
  const term = (): number => { let v = atom(); while (toks[i] === '*' || toks[i] === '/') { const op = toks[i++]; const r = atom(); v = op === '*' ? v * r : v / r } return v }
  const expr = (): number => { let v = term(); while (toks[i] === '+' || toks[i] === '-') { const op = toks[i++]; const r = term(); v = op === '+' ? v + r : v - r } return v }
  try { const v = expr(); return i === toks.length && isFinite(v) ? Math.round(v * 100) / 100 : null } catch { return null }
}
const calcFrom = (k: Row, all: Row[]) => evalFormula(k.formula, (n) => { const s = all.find((x) => x.name === n && x.id !== k.id); return s ? +s.actual : undefined })

/* ───────────── Readings, trend, due dates, unusual numbers ───────────── */

type Save = (entityKey: string, row: Partial<Row>) => void
const sys: Save = (key, row) => { const e = getEntity(key); if (e) saveRow(e, row, 'Auto-calculation') }

export function slipAlert(k: Record<string, any>, value: number, save: Save) {
  const low = k.direction === 'Lower', before = attain(+k.target, +k.actual, low), after = attain(+k.target, value, low)
  if (after < amberAt(k) && before >= amberAt(k)) save('kpiAlerts', { message: `${k.name} slipped off target: ${value} ${k.unit ?? ''} against a goal of ${k.target} ${k.unit ?? ''}`.replace(/ +/g, ' ').trim(), kpi: k.id, severity: 'High', raisedOn: todayISO(), assignedTo: k.owner, status: 'Open' })
}
/** Record a new number: the old one becomes "previous", a dated reading is kept for the trend, and a slip raises an alert. */
export function recordReading(k: Record<string, any>, value: number, save: Save, note?: string, who?: string) {
  slipAlert(k, value, save)
  save('kpis', { ...k, previous: k.actual, actual: value })
  save('kpiReadings', { kpi: k.id, date: todayISO(), value, note: note?.trim() || undefined, by: who })
}

/** Readings of one metric, oldest first. */
export const readingsOf = (id: string, rd: Row[]) => rd.filter((x) => x.kpi === id).sort((a, b) => String(a.date).localeCompare(String(b.date)))

/** Calculated from other metrics, or fetched from another module: nobody types the number in. */
export const isAuto = (k: Record<string, any>) => !!(k.formula || k.source)
/** When the next number is due: last reading plus the review cycle. Calculated and fetched metrics are never due. */
export function dueOf(k: Row, rd: Row[]): { last?: string; due: string; late: number } | null {
  if (isAuto(k)) return null
  const last = readingsOf(k.id, rd).at(-1)?.date as string | undefined
  const days = FREQ_DAYS[k.frequency] ?? 30
  const base = last ?? todayISO()
  const due = new Date(new Date(base + 'T12:00:00').getTime() + days * 864e5).toISOString().slice(0, 10)
  return { last, due, late: daysBetween(due, todayISO()) }
}

/** Straight-line trend over the readings, per 30 days, and how long to reach the goal at that pace. */
export function trendOf(k: Row, rs: Row[]) {
  const pts = rs.slice(-6).map((r) => ({ x: daysBetween(rs[0].date, r.date), y: +r.value }))
  if (pts.length < 2) return null
  const n = pts.length, mx = pts.reduce((a, p) => a + p.x, 0) / n, my = pts.reduce((a, p) => a + p.y, 0) / n
  const den = pts.reduce((a, p) => a + (p.x - mx) ** 2, 0)
  const perDay = den ? pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / den : 0
  const perMonth = perDay * 30, low = k.direction === 'Lower'
  const pct = my ? (perMonth / Math.abs(my)) * 100 : 0
  const improving = low ? perMonth < 0 : perMonth > 0
  const verdict = Math.abs(pct) < 1 ? 'Holding steady' : improving ? 'Improving' : 'Getting worse'
  const onGoal = low ? +k.actual <= +k.target : +k.actual >= +k.target
  const gap = Math.abs(+k.target - +k.actual)
  const monthsToGoal = onGoal ? 0 : improving && Math.abs(perMonth) > 1e-9 ? Math.ceil(gap / Math.abs(perMonth)) : null
  const next = [1, 2, 3].map((m) => Math.round((+k.actual + perMonth * m) * 100) / 100)
  const hitsNext = low ? next[0] <= +k.target : next[0] >= +k.target
  return { perMonth, pct, verdict, improving, monthsToGoal, next, hitsNext, onGoal }
}

/** Readings that stand out: more than two spreads from the earlier average and a jump of over 15% from the reading before. */
export function unusual(rs: Row[]): Set<string> {
  const out = new Set<string>()
  rs.forEach((r, i) => {
    if (i < 3) return
    const prior = rs.slice(0, i).map((x) => +x.value), mean = prior.reduce((a, v) => a + v, 0) / prior.length
    const sd = Math.sqrt(prior.reduce((a, v) => a + (v - mean) ** 2, 0) / prior.length)
    const prev = +rs[i - 1].value, v = +r.value
    if (sd > 0 && Math.abs(v - mean) > 2 * sd && prev && Math.abs(v - prev) / Math.abs(prev) > 0.15) out.add(r.id)
  })
  return out
}

/** What a miss costs in rupees each month, where the metric maps to money. Revenue comes from the Monthly revenue metric. */
export function impactOf(k: Row, all: Row[]): { amount: number; text: string } | null {
  const rev = (+(all.find((x) => x.name === 'Monthly revenue')?.actual ?? 0)) * 1e5
  const gap = k.direction === 'Lower' ? +k.actual - +k.target : +k.target - +k.actual
  if (!(gap > 0) || !rev) return null
  switch (k.name) {
    case 'Days sales outstanding': return { amount: (gap * rev) / 30, text: `held up with customers by ${gap} extra days of credit` }
    case 'Collection efficiency': return { amount: (gap / 100) * rev, text: 'billed but not collected this month' }
    case 'Monthly revenue': return { amount: gap * 1e5, text: 'short of this month\'s sales plan' }
    case 'Gross margin': return { amount: (gap / 100) * rev, text: 'of margin lost on this month\'s sales' }
    case 'Order fulfilment rate': return { amount: (gap / 100) * rev, text: 'of orders not shipped in full' }
    default: return null
  }
}

/* ───────────── Spreadsheet import and export ───────────── */

function csvRows(text: string): string[][] {
  const out: string[][] = []; let row: string[] = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false; else cell += c; continue }
    if (c === '"') q = true
    else if (c === ',' || c === '\t' || c === ';') { row.push(cell.trim()); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell.trim()); if (row.some((x) => x)) out.push(row); row = []; cell = '' }
    else cell += c
  }
  row.push(cell.trim()); if (row.some((x) => x)) out.push(row)
  return out
}
const MON: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' }
/** 2026-12-08, 08/12/2026, 08-12-2026 (Indian day first) or 8 Dec 2026. */
export function isoDate(s: string): string | null {
  const t = s.trim()
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/); if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = t.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*[\s,-]+(\d{4})$/); if (m && MON[m[2].toLowerCase()]) return `${m[3]}-${MON[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`
  return null
}
const readingsImport: Importer = {
  label: 'Import spreadsheet', accept: '.csv,.tsv,.txt,text/csv,text/plain',
  hint: 'Save the sheet as CSV with columns KPI, Date, Value and an optional Note. Use the metric\'s name or its code (KPI-004). Dates can be 08/12/2026 or 2026-12-08. Each metric\'s latest number moves to its scorecard.',
  parse: (text) => {
    const rows = csvRows(text); if (!rows.length) return { rows: [], error: 'The file is empty.' }
    const head = rows[0].map((h) => h.toLowerCase())
    const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h.includes(n)))
    let ki = col('kpi', 'metric', 'name'), di = col('date', 'day', 'month'), vi = col('value', 'actual', 'number', 'reading'), ni = col('note', 'comment', 'remark')
    const hasHead = ki >= 0 || di >= 0 || vi >= 0
    if (!hasHead) { ki = 0; di = 1; vi = 2; ni = 3 }
    if (ki < 0 || di < 0 || vi < 0) return { rows: [], error: 'Could not find the KPI, Date and Value columns. Put those words in the first row.' }
    const ks = getRows('kpis'), find = (s: string) => { const t = s.trim().toLowerCase(); return ks.find((k) => String(k.code).toLowerCase() === t || String(k.name).toLowerCase() === t) }
    const out: Partial<Row>[] = [], skipped: string[] = [], calc = new Set<string>(), seen = new Set<string>()
    rows.slice(hasHead ? 1 : 0).forEach((r, i) => {
      const k = find(r[ki] ?? ''), d = isoDate(r[di] ?? ''), v = Number(String(r[vi] ?? '').replace(/[₹,%\s]/g, ''))
      const line = i + (hasHead ? 2 : 1)
      if (!k) { skipped.push(`row ${line}: no metric called "${r[ki] ?? ''}"`); return }
      if (k.formula) { calc.add(k.name); return }
      if (!d) { skipped.push(`row ${line}: date "${r[di] ?? ''}" not understood`); return }
      if (r[vi] === undefined || r[vi] === '' || isNaN(v)) { skipped.push(`row ${line}: value "${r[vi] ?? ''}" is not a number`); return }
      seen.add(k.id); out.push({ kpi: k.id, date: d, value: v, note: ni >= 0 ? r[ni] || undefined : undefined, by: 'Spreadsheet import' })
    })
    const bits = [`${out.length} reading${out.length === 1 ? '' : 's'} for ${seen.size} metric${seen.size === 1 ? '' : 's'}.`]
    if (calc.size) bits.push(`Left out ${[...calc].join(', ')}: ${calc.size === 1 ? 'it is' : 'they are'} worked out from other metrics.`)
    if (skipped.length) bits.push(`Skipped ${skipped.length}: ${skipped.slice(0, 3).join('; ')}${skipped.length > 3 ? '…' : ''}.`)
    return { rows: out, note: bits.join(' '), error: out.length ? undefined : 'No readings could be read from this file.' }
  },
}
const esc = (v: any) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }

/* ───────────── Registers ───────────── */

const kpis: Entity = {
  key: 'kpis', label: 'KPI', plural: 'KPI Scorecard', icon: 'gauge', description: 'Every metric that matters, with targets, owners and live status.',
  nudge: (r) => kpiNudge(r, r.status === 'On Track' ? 'due' : 'off'),
  titleField: 'name', subtitleField: 'category', autoCode: { field: 'code', prefix: 'KPI-', pad: 3 }, defaultSort: { key: 'attainment', dir: 'asc' },
  fields: [
    f.code('code', 'ID'), f.text('name', 'KPI', { required: true }), f.sel('category', 'Category', CATS, { tabs: true, required: true }), f.text('unit', 'Unit', { hideInTable: true }),
    f.num('target', 'Target', { required: true }), f.num('actual', 'Actual', { required: true, hint: 'For a calculated metric this is worked out from the formula.' }), f.num('previous', 'Previous period', { hideInTable: true }),
    f.sel('direction', 'Better when', ['Higher', 'Lower'], { hideInTable: true }), f.ref('owner', 'Owner', 'employees'), f.sel('frequency', 'Review', ['Daily', 'Weekly', 'Monthly'], { hideInTable: true }),
    f.num('greenAt', 'On track at (% of goal)', { hideInTable: true, hint: 'Leave blank for 95' }), f.num('amberAt', 'At risk from (% of goal)', { hideInTable: true, hint: 'Leave blank for 80. Below this the metric is off track.' }),
    f.text('formula', 'Formula', { hideInTable: true, hint: 'Optional. Build it from other metrics, e.g. [Monthly revenue] * [Gross margin] / 100' }),
    f.text('breakdownBy', 'Split by', { hideInTable: true, hint: 'Optional. What this metric is split by, e.g. Region, Product line or Branch' }),
    f.calc('attainment', 'Attainment', 'percent'), f.calc('status', 'Status', 'select', { options: ['On Track', 'At Risk', 'Off Track'], filter: true }), f.hidden('onTrackPct', 'On-track flag'),
    f.calc('kind', 'Source', 'select', { options: ['Entered', 'Calculated', 'Fetched from a module', 'Built from your records'], filter: true, hideInTable: true }),
    f.hidden('source', 'Fetched from', 'text'), f.hidden('period', 'Counted over', 'text'), f.hidden('build', 'Built from', 'text'), f.hidden('rollup', 'Year to date as', 'text'),
  ],
  actions: [{
    label: 'Update number', icon: 'trend', tone: 'blue', when: (r) => !isAuto(r),
    form: { title: (r) => `Update ${r.name}`, fields: [{ key: 'value', label: 'Latest value', type: 'number', required: true }, { key: 'note', label: 'Note (optional)', type: 'text', hint: 'What happened, so the trend makes sense later' }], defaults: (r) => ({ value: r.actual }), note: (r) => `Goal ${r.target} ${r.unit}. The current number becomes the previous one, and a slip off target raises an alert.`, submit: 'Save number', validate: (i) => (i.value === '' || i.value === undefined || isNaN(+i.value) ? 'Enter a number' : null) },
    run: (r, ctx, input) => recordReading(r, +input.value, ctx.save, input.note), toast: 'Number saved and trend updated',
  }],
  compute: (k) => {
    let actual = k.actual
    if (k.formula) { const all = getRows('kpis'); if (all.length) { const v = calcFrom(k, all); if (v !== null) actual = v } }
    const a = attain(+k.target, +actual, k.direction === 'Lower'); const s = a >= greenAt(k) ? 'On Track' : a >= amberAt(k) ? 'At Risk' : 'Off Track'
    return { actual, attainment: a, status: s, onTrackPct: s === 'On Track' ? 100 : 0, kind: k.formula ? 'Calculated' : k.source === 'custom' ? 'Built from your records' : k.source ? 'Fetched from a module' : 'Entered' }
  },
  // A source number changed: re-work every calculated metric that uses it, and keep a dated reading for its trend.
  afterWrite: (k) => {
    const all = getRows('kpis'); if (!all.some((x) => x.id === k.id)) return
    for (const c of all) {
      if (!c.formula || c.id === k.id || !refsOf(c.formula).includes(k.name)) continue
      const v = calcFrom(c, all)
      if (v === null || v === +c.actual) continue
      recordReading(c, v, sys, `Worked out from ${refsOf(c.formula).join(' and ')}`, 'Auto-calculation')
    }
  },
  seed: (r) => {
    const vals = (pick: 4 | 5) => (n: string) => { const s = K.find((x) => x[0] === n); return s ? s[pick] : undefined }
    return K.map(([name, category, unit, target, actual, previous, low, formula], i) => ({
      name, category, unit, target, direction: low ? 'Lower' : 'Higher', owner: `employees-${(i % N.employees) + 1}`, frequency: FREQ[name] ?? r.pick(['Daily', 'Weekly', 'Monthly']),
      actual: formula ? evalFormula(formula, vals(4)) ?? 0 : actual, previous: formula ? evalFormula(formula, vals(5)) ?? 0 : previous,
      formula, greenAt: STRICT[name]?.[0], amberAt: STRICT[name]?.[1], breakdownBy: SPLITS[name]?.by,
    }))
  },
}

/** Notes the team left on past readings, keyed "metric|month index" (0 = oldest). */
const NOTES: Record<string, string> = {
  'Machine downtime|3': 'Two looms down for three days waiting for a spare part',
  'Monthly revenue|4': 'Festive orders pulled into this month',
  'Collection efficiency|5': 'Two distributors are paying late after a GST notice',
  'Net Promoter Score|4': 'Survey sent after the delayed Diwali dispatch',
}
/** One reading far off the trend, so the unusual-number check has something to show. */
const SPIKE: Record<string, [number, number]> = { 'Machine downtime': [3, 9.4] }
const refName = (id: string, get: (k: string) => Row[]) => get('employees').find((e) => e.id === id)?.name

const readings: Entity = {
  key: 'kpiReadings', label: 'Reading', plural: 'Readings & Trends', icon: 'trend', description: 'Every number entered or imported, with notes, powering the trend lines.',
  titleField: 'label', subtitleField: 'kpi', defaultSort: { key: 'date', dir: 'desc' },
  fields: [
    f.text('label', 'Label', { hideInForm: true }), f.ref('kpi', 'KPI', 'kpis', { required: true }), f.date('date', 'Date', { required: true }), f.num('value', 'Value', { required: true }),
    f.text('note', 'Note'), f.text('by', 'Entered by', { hideInForm: true, hideInTable: true }), f.calc('attainment', 'Attainment', 'percent'),
  ],
  seedAfter: ['employees'],
  importer: readingsImport,
  exports: [{
    label: 'Download readings', hint: 'One month of readings as a CSV that opens in Excel or Google Sheets.',
    month: (r) => String(r.date ?? '').slice(0, 7) || undefined,
    build: (rows, month) => {
      const ks = getRows('kpis')
      const lines = [['KPI', 'Code', 'Date', 'Value', 'Unit', 'Goal', 'Note'].join(',')]
      ;[...rows].sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach((x) => { const k = ks.find((q) => q.id === x.kpi); lines.push([k?.name, k?.code, x.date, x.value, k?.unit, k?.target, x.note].map(esc).join(',')) })
      return { name: `kpi-readings-${month}.csv`, text: lines.join('\n') }
    },
  }],
  compute: (x) => { const k = getRows('kpis').find((q) => q.id === x.kpi); return { label: `${k?.name ?? 'KPI'} · ${x.date ?? ''}`, attainment: k ? attain(+k.target, +x.value, k.direction === 'Lower') : 0 } },
  // A reading added by hand or by import that is the newest for its metric becomes the metric's current number.
  afterWrite: (x) => {
    const rd = getRows('kpiReadings'); if (!rd.some((r) => r.id === x.id)) return
    const k = getRows('kpis').find((q) => q.id === x.kpi); if (!k || isAuto(k)) return
    const newest = rd.filter((r) => r.kpi === k.id && r.id !== x.id).every((r) => String(r.date) <= String(x.date))
    if (!newest || +x.value === +k.actual) return
    slipAlert(k, +x.value, sys)
    sys('kpis', { ...k, previous: k.actual, actual: +x.value })
  },
  seed: (r, get) => {
    const ks = get('kpis'), out: Partial<Row>[] = [], byName = new Map<string, number[]>()
    const date = (m: number) => r.day(-(5 - m) * 30 - 2)
    for (const k of ks.filter((x) => !x.formula)) {
      // oldest reading sits near the previous period's value and the newest is today's actual, so trend lines point the right way
      const vs = A(6).map((m) => { const base = k.previous + (k.actual - k.previous) * (m / 5); const sp = SPIKE[k.name]; return m === 5 ? k.actual : sp && sp[0] === m ? sp[1] : Math.round(base * (1 + (r.next() - 0.5) * 0.06) * 10) / 10 })
      byName.set(k.name, vs)
      vs.forEach((v, m) => out.push({ kpi: k.id, date: date(m), value: v, note: NOTES[`${k.name}|${m}`], by: refName(k.owner, get) }))
    }
    for (const k of ks.filter((x) => x.formula)) A(6).forEach((m) => {
      const v = evalFormula(k.formula, (n) => byName.get(n)?.[m])
      if (v !== null) out.push({ kpi: k.id, date: date(m), value: v, by: 'Auto-calculation' })
    })
    return out
  },
}

const alerts: Entity = {
  key: 'kpiAlerts', label: 'Alert', plural: 'Automated Alerts', icon: 'bell', description: 'Auto-raised when a KPI drifts off target — before it becomes a crisis.',
  nudge: (r) => r.status === 'Resolved' ? undefined : kpiNudge(getRows('kpis').find((k) => k.id === r.kpi), 'off', r.assignedTo),
  titleField: 'message', subtitleField: 'kpi', autoCode: { field: 'code', prefix: 'ALT-', pad: 3 }, defaultSort: { key: 'raisedOn', dir: 'desc' },
  actions: [
    { label: 'Acknowledge', icon: 'check', tone: 'blue', when: (r) => r.status === 'Open', patch: () => ({ status: 'Acknowledged' }) },
    { label: 'Resolve', icon: 'check', tone: 'green', when: (r) => r.status !== 'Resolved', patch: () => ({ status: 'Resolved' }) },
  ],
  fields: [
    f.code('code', 'ID'), f.text('message', 'Alert', { required: true }), f.ref('kpi', 'KPI', 'kpis', { required: true }), f.sel('severity', 'Severity', ['Critical', 'High', 'Medium', 'Low'], { filter: true, required: true }),
    f.date('raisedOn', 'Raised on'), f.ref('assignedTo', 'Assigned to', 'employees'), f.sel('status', 'Status', ['Open', 'Acknowledged', 'Resolved'], { tabs: true }),
  ],
  seed: (r, get) => get('kpis').filter((k) => k.status !== 'On Track').concat(get('kpis').slice(0, 3)).slice(0, 12).map((k, i) => ({
    message: k.status === 'Off Track' ? `${k.name} is at ${k.actual} ${k.unit} against a goal of ${k.target} ${k.unit}`.replace(/ +/g, ' ') : `${k.name} is drifting towards a miss`, kpi: k.id, severity: k.status === 'Off Track' ? r.pick(['Critical', 'High']) : r.pick(['Medium', 'Low', 'Medium']),
    raisedOn: r.day(-r.int(0, 20)), assignedTo: k.owner, status: i < 5 ? 'Open' : r.pick(['Acknowledged', 'Resolved', 'Resolved']),
  })),
}

/* ───────────── Breakdowns: one metric split by region, product line or branch ───────────── */

// For money metrics the parts add up to the total (shares drift a little each month); for rates each part sits around the total.
const SPLITS: Record<string, { by: string; parts: [string, number, number][] }> = {
  'Monthly revenue': { by: 'Region', parts: [['North', 0.33, 0.01], ['West', 0.26, 0.02], ['South', 0.24, 0.01], ['East', 0.17, -0.04]] },
  'Machine downtime': { by: 'Machine line', parts: [['Line 1', 0.8, 0], ['Line 2', 1.45, 0.1], ['Line 3', 0.75, -0.05]] },
}
const r1 = (n: number) => Math.round(n * 10) / 10

/** The latest month's parts with last month's beside them, the part that moved the metric most each way, and each part's history. */
export function breakdownOf(k: Row, sp: Row[]) {
  const mine = sp.filter((x) => x.kpi === k.id)
  if (!mine.length) return null
  const months = [...new Set(mine.map((x) => String(x.date).slice(0, 7)))].sort()
  const cur = months[months.length - 1], prev = months.length > 1 ? months[months.length - 2] : undefined
  const at = (seg: string, m?: string) => { if (!m) return null; const rs = mine.filter((x) => x.segment === seg && String(x.date).startsWith(m)).sort((a, b) => String(a.date).localeCompare(String(b.date))); return rs.length ? +rs[rs.length - 1].value : null }
  const rows = [...new Set(mine.map((x) => String(x.segment)))].map((seg) => {
    const value = at(seg, cur), before = at(seg, prev)
    return { segment: seg, value, before, change: value !== null && before !== null ? r1(value - before) : null, series: months.map((m) => at(seg, m)).filter((v): v is number => v !== null) }
  }).filter((x) => x.value !== null).sort((a, b) => (b.value ?? 0) - (a.value ?? 0)) as { segment: string; value: number; before: number | null; change: number | null; series: number[] }[]
  const sums = addsUp(k.unit), total = sums ? r1(rows.reduce((a, x) => a + x.value, 0)) : null
  const good = (c: number) => (k.direction === 'Lower' ? -c : c)
  const moved = rows.filter((x) => x.change !== null && x.change !== 0).sort((a, b) => good(a.change!) - good(b.change!))
  const worst = moved.length && good(moved[0].change!) < 0 ? moved[0] : null
  const best = moved.length && good(moved[moved.length - 1].change!) > 0 ? moved[moved.length - 1] : null
  return { by: String(k.breakdownBy || 'Part'), month: cur, prevMonth: prev, rows, total, sums, worst, best }
}

const splitsImport: Importer = {
  label: 'Import spreadsheet', accept: '.csv,.tsv,.txt,text/csv,text/plain',
  hint: 'Save the sheet as CSV with columns KPI, Part (the region, line or branch), Date and Value. Use the metric\'s name or its code (KPI-001).',
  parse: (text) => {
    const rows = csvRows(text); if (!rows.length) return { rows: [], error: 'The file is empty.' }
    const head = rows[0].map((h) => h.toLowerCase())
    const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h.includes(n)))
    const ki = col('kpi', 'metric'), si = col('part', 'segment', 'region', 'branch', 'line', 'product'), di = col('date', 'month'), vi = col('value', 'actual', 'number'), ni = col('note', 'comment')
    if (ki < 0 || si < 0 || di < 0 || vi < 0) return { rows: [], error: 'Could not find the KPI, Part, Date and Value columns. Put those words in the first row.' }
    const ks = getRows('kpis'), find = (x: string) => { const t = x.trim().toLowerCase(); return ks.find((k) => String(k.code).toLowerCase() === t || String(k.name).toLowerCase() === t) }
    const out: Partial<Row>[] = [], skipped: string[] = []
    rows.slice(1).forEach((r, i) => {
      const k = find(r[ki] ?? ''), d = isoDate(r[di] ?? ''), v = Number(String(r[vi] ?? '').replace(/[₹,%\s]/g, '')), seg = String(r[si] ?? '').trim()
      if (!k) { skipped.push(`row ${i + 2}: no metric called "${r[ki] ?? ''}"`); return }
      if (!seg) { skipped.push(`row ${i + 2}: no part given`); return }
      if (!d) { skipped.push(`row ${i + 2}: date "${r[di] ?? ''}" not understood`); return }
      if (r[vi] === undefined || r[vi] === '' || isNaN(v)) { skipped.push(`row ${i + 2}: value "${r[vi] ?? ''}" is not a number`); return }
      out.push({ kpi: k.id, segment: seg, date: d, value: v, note: ni >= 0 ? r[ni] || undefined : undefined })
    })
    const bits = [`${out.length} split number${out.length === 1 ? '' : 's'}.`]
    if (skipped.length) bits.push(`Skipped ${skipped.length}: ${skipped.slice(0, 3).join('; ')}${skipped.length > 3 ? '…' : ''}.`)
    return { rows: out, note: bits.join(' '), error: out.length ? undefined : 'No split numbers could be read from this file.' }
  },
}

const splits: Entity = {
  key: 'kpiSplits', label: 'Split number', plural: 'Breakdowns', icon: 'chart', description: 'A metric split by region, product line or branch, so you can see which part moved it.',
  titleField: 'label', subtitleField: 'segment', defaultSort: { key: 'date', dir: 'desc' },
  fields: [
    f.text('label', 'Label', { hideInForm: true }), f.ref('kpi', 'KPI', 'kpis', { required: true }), f.text('segment', 'Part', { required: true, filter: true, hint: 'e.g. North, or Line 2' }),
    f.date('date', 'Date', { required: true }), f.num('value', 'Value', { required: true }), f.text('note', 'Note'),
  ],
  importer: splitsImport,
  compute: (x) => { const k = getRows('kpis').find((q) => q.id === x.kpi); return { label: `${k?.name ?? 'KPI'} · ${x.segment ?? ''} · ${x.date ?? ''}` } },
  seedAfter: ['employees'],
  seed: (r, get) => {
    const out: Partial<Row>[] = []
    for (const k of get('kpis')) {
      const sp = SPLITS[k.name]; if (!sp) continue
      const rs = get('kpiReadings').filter((x) => x.kpi === k.id).sort((a, b) => String(a.date).localeCompare(String(b.date)))
      rs.forEach((x, m) => {
        const t = m / Math.max(1, rs.length - 1)
        if (addsUp(k.unit)) {
          const w = sp.parts.map(([, base, drift]) => base + drift * t), sum = w.reduce((a, b) => a + b, 0)
          let left = +x.value
          sp.parts.forEach(([seg], i) => { const v = i === sp.parts.length - 1 ? r1(left) : r1((+x.value * w[i]) / sum); left -= v; out.push({ kpi: k.id, segment: seg, date: x.date, value: v }) })
        } else sp.parts.forEach(([seg, f0, drift]) => out.push({ kpi: k.id, segment: seg, date: x.date, value: r1(+x.value * (f0 + drift * t) * (1 + (r.next() - 0.5) * 0.08)) }))
      })
    }
    return out
  },
}

/* ───────────── Goals that cascade: company → team → person ───────────── */

export const LEVELS = ['Company', 'Team', 'Person']
/** Money goals add up (two teams' revenue make the company's); rates and scores don't. */
export const addsUp = (unit?: string) => String(unit ?? '').startsWith('₹')
const statusOf = (k: Record<string, any> | undefined, a: number) => (a >= greenAt(k ?? {}) ? 'On Track' : a >= amberAt(k ?? {}) ? 'At Risk' : 'Off Track')
/** Where a goal stands: a company goal reads its number from the metric, team and personal goals from what was entered. */
export function goalProgress(g: Record<string, any>, ks: Row[]) {
  const k = ks.find((x) => x.id === g.kpi)
  const actual = g.level === 'Company' && k ? +k.actual : +g.actual || 0
  const attainment = attain(+g.target, actual, k?.direction === 'Lower')
  return { k, actual, attainment, status: statusOf(k, attainment) }
}

const goalUpdate = {
  label: 'Update progress', icon: 'trend', tone: 'blue' as const, when: (r: Row) => r.level !== 'Company',
  form: { title: (r: Row) => `Update ${r.name}`, fields: [{ key: 'value', label: 'So far', type: 'number', required: true }] as any, defaults: (r: Row) => ({ value: r.actual }), submit: 'Save progress', validate: (i: Row) => (i.value === '' || i.value === undefined || isNaN(+i.value) ? 'Enter a number' : null) },
  run: (r: Row, ctx: { save: Save }, input: Row) => ctx.save('kpiGoals', { ...r, actual: +input.value }), toast: 'Progress saved',
}

// [name, level, parent index (1-based) or 0, metric index (1-based), owner index, team, target, actual]
const GOALS: [string, string, number, number, number, string, number, number][] = [
  ['Reach ₹120 Lakh revenue a month', 'Company', 0, 1, 1, '', 120, 0],
  ['North & West sales', 'Team', 1, 1, 2, 'North & West sales', 70, 66],
  ['South & East sales', 'Team', 1, 1, 8, 'South & East sales', 45, 46],
  ['Key accounts', 'Person', 2, 1, 2, 'North & West sales', 40, 41],
  ['New dealers in Tamil Nadu', 'Person', 3, 1, 8, 'South & East sales', 30, 24],
  ['Collect 92% of what we bill', 'Company', 0, 5, 3, '', 92, 0],
  ['Accounts team collections', 'Team', 6, 5, 3, 'Accounts', 92, 81],
  ['Distributor follow-ups', 'Person', 7, 5, 9, 'Accounts', 95, 78],
  ['Deliver 95% of orders on time', 'Company', 0, 7, 1, '', 95, 0],
  ['Warehouse dispatch', 'Team', 9, 7, 6, 'Warehouse', 95, 96],
  ['Same-day packing', 'Person', 10, 7, 12, 'Warehouse', 97, 93],
  ['Transport partners', 'Team', 9, 7, 7, 'Operations', 95, 92],
]

const goals: Entity = {
  key: 'kpiGoals', label: 'Goal', plural: 'Goal Cascade', icon: 'target', description: 'Company goals split into team and personal goals, so everyone sees their share.',
  nudge: (r) => kpiNudge(getRows('kpis').find((k) => k.id === r.kpi), 'off', r.owner),
  titleField: 'name', subtitleField: 'level', autoCode: { field: 'code', prefix: 'GOAL-', pad: 3 }, defaultSort: { key: 'code', dir: 'asc' },
  fields: [
    f.code('code', 'ID'), f.text('name', 'Goal', { required: true }), f.sel('level', 'Level', LEVELS, { tabs: true, required: true }),
    f.ref('parent', 'Part of', 'kpiGoals', { hint: 'The bigger goal this one feeds. Leave blank for a company goal.' }),
    f.ref('kpi', 'Measured by', 'kpis', { required: true }), f.ref('owner', 'Owner', 'employees'), f.text('team', 'Team', { hint: 'e.g. North & West sales' }),
    f.num('target', 'Goal', { required: true }), f.num('actual', 'So far', { hint: 'A company goal reads its number from the metric itself.' }),
    f.calc('attainment', 'Attainment', 'percent'), f.calc('status', 'Status', 'select', { options: ['On Track', 'At Risk', 'Off Track'], filter: true }),
  ],
  actions: [goalUpdate as any],
  compute: (g) => { const ks = getRows('kpis'); if (!ks.length) return {}; const { actual, attainment, status } = goalProgress(g, ks); return { actual, attainment, status } },
  seedAfter: ['employees'],
  seed: (_r, get) => {
    const ks = get('kpis')
    return GOALS.map(([name, level, parent, m, o, team, target, actual]) => {
      const k = ks[m - 1], a = level === 'Company' ? +k?.actual : actual, att = attain(target, a, k?.direction === 'Lower')
      return { name, level, parent: parent ? `kpiGoals-${parent}` : undefined, kpi: k?.id, owner: `employees-${o}`, team: team || undefined, target, actual: a, attainment: att, status: statusOf(k, att) }
    })
  },
}

/* ───────────── Goals by month ───────────── */

export const ym = (iso = todayISO()) => iso.slice(0, 7)
export function addMonths(m: string, n: number) { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7) }
/** The goal for a month: this month's is always the metric's own goal; other months use a planned goal if one is set. */
export function targetFor(k: Row, month: string, ts: Row[]) {
  if (month === ym()) return +k.target
  const t = ts.find((x) => x.kpi === k.id && x.month === month)
  return t ? +t.target : +k.target
}
export const hasPlan = (k: Row, month: string, ts: Row[]) => month === ym() || ts.some((x) => x.kpi === k.id && x.month === month)
/** The month's number: the last reading taken in it. */
export function monthActual(k: Row, month: string, rd: Row[]) { const rs = rd.filter((x) => x.kpi === k.id && String(x.date).startsWith(month)).sort((a, b) => String(a.date).localeCompare(String(b.date))); return rs.length ? +rs[rs.length - 1].value : null }
export function monthStatus(k: Row, actual: number, target: number) { return statusOf(k, attain(target, actual, k.direction === 'Lower')) }

const targets: Entity = {
  key: 'kpiTargets', label: 'Monthly goal', plural: 'Goals by Month', icon: 'calendar', description: 'A goal for each metric for each month, so seasonal targets and step-ups are planned ahead.',
  titleField: 'label', subtitleField: 'month', defaultSort: { key: 'month', dir: 'desc' },
  fields: [f.text('label', 'Label', { hideInForm: true }), f.ref('kpi', 'KPI', 'kpis', { required: true }), f.text('month', 'Month', { required: true, hint: 'As 2026-12' }), f.num('target', 'Goal', { required: true })],
  compute: (x) => { const k = getRows('kpis').find((q) => q.id === x.kpi); return { label: `${k?.name ?? 'KPI'} · ${x.month ?? ''}` } },
  // A goal set for the current month becomes the metric's goal.
  afterWrite: (x) => {
    if (x.month !== ym() || !getRows('kpiTargets').some((t) => t.id === x.id)) return
    const k = getRows('kpis').find((q) => q.id === x.kpi); if (!k || +k.target === +x.target) return
    sys('kpis', { ...k, target: +x.target })
  },
  seed: (_r, get) => {
    const now = ym(), out: Partial<Row>[] = []
    for (const k of get('kpis')) for (const off of [-3, -2, -1, 1, 2]) {
      // goals stepped up a little each month (down for lower-is-better metrics); Sales plans only two months ahead
      const step = k.category === 'Sales' ? 0.025 : 0.01, t = +k.target * (1 + (k.direction === 'Lower' ? -1 : 1) * step * off)
      if (off === 2 && k.category !== 'Sales') continue
      out.push({ kpi: k.id, month: addMonths(now, off), target: Math.round(t * 10) / 10 })
    }
    return out
  },
}

export const kpi: ModuleDef = {
  id: 'kpi', name: 'KPI Metrics & Tracker', short: 'KPI Tracker', icon: 'gauge', accent: "#0E7C7B", homeLabel: "Scorecard", quote: "I only find out a number slipped when the month-end report arrives.", proof: [{ big: "2 weeks", label: "earlier problem detection" }, { big: "20–30%", label: "metric improvement in 3 months" }],
  tagline: 'Clear visibility into business health. Catch problems two weeks earlier with KPI dashboards and alerts.',
  problem: 'No clear view of business health until month-end', results: 'Identify issues 2 weeks earlier | 20–30% metric improvement in 3 months',
  features: ['Every miss shown in rupees', 'Company goals shared out to teams and people', 'Goals planned month by month, scored red, amber and green', 'A dashboard each person arranges for themselves', 'Deep dive on each metric: trend, forecast to goal, unusual readings', 'Enter the week\'s numbers on one screen, or import a spreadsheet', 'Calculated metrics from your own formulas', 'Numbers fetched straight from Sales, Payments, Inventory and the other modules', 'A library of 44 common metrics by industry, each with a suggested goal', 'Split any metric by region, product line or branch', 'Ask your numbers plain questions, answered from the scorecard', 'Team league table, TV mode and a printable monthly report', 'Action plans on every metric that slips, with an owner and a date', 'Quarterly objectives with key results that move with your metrics', 'Build your own metric from any register: count, add up or average, with filters', 'Year to date on the April to March financial year, each metric added up, averaged or taken as the latest month', 'Monday summary for owners, previewed before it goes'],
  entities: [kpis, readings, alerts, goals, targets, splits, ...KPI_PLAN_ENTITIES, employees],
  alerts: kpiAlerts,
  dashboard: [
    { type: 'kpi', label: 'KPIs on track', entity: 'kpis', agg: 'avg', field: 'onTrackPct', format: 'percent', icon: 'check', tone: 'green', hint: 'Share meeting their on-track threshold' },
    { type: 'kpi', label: 'At risk', entity: 'kpis', agg: 'count', where: (r) => r.status === 'At Risk', icon: 'alert', tone: 'amber', hint: 'Between the at-risk and on-track thresholds' },
    { type: 'kpi', label: 'Off track', entity: 'kpis', agg: 'count', where: (r) => r.status === 'Off Track', icon: 'flag', tone: 'red', hint: 'Below the at-risk threshold' },
    { type: 'kpi', label: 'Open alerts', entity: 'kpiAlerts', agg: 'count', where: (r) => r.status === 'Open', icon: 'bell', tone: 'violet', hint: 'Needs acknowledgement' },
    { type: 'chart', kind: 'area', title: 'Overall target attainment', subtitle: 'Average across all KPIs, last 6 months', entity: 'kpiReadings', by: 'date', bucket: 'month', agg: 'avg', field: 'attainment', span: 8 },
    { type: 'chart', kind: 'pie', title: 'KPI health', entity: 'kpis', by: 'status', agg: 'count', span: 4 },
    { type: 'chart', kind: 'bar', title: 'Attainment by category', entity: 'kpis', by: 'category', agg: 'avg', field: 'attainment', span: 6 },
    { type: 'list', title: 'Needs attention', subtitle: 'Furthest from target', entity: 'kpis', where: (r) => r.status !== 'On Track', sort: { key: 'attainment', dir: 'asc' }, primary: 'name', secondary: 'owner', value: 'attainment', badge: 'status', span: 6 },
  ],
}

/** For the bell: open metric alerts (high and critical are urgent), numbers past their update date, and a latest reading that looks wrong. */
/** Ask a KPI's owner to act on it: off target, or the latest number not entered yet. */
export function kpiNudge(k: Row | undefined, why: 'off' | 'due' = 'off', who?: string) {
  if (!k) return undefined
  const body = why === 'due'
    ? `The latest number for "${k.name}" has not been entered yet. Please update it today, so the scorecard stays current.`
    : `"${k.name}" is at ${k.actual ?? '?'}${k.unit ? ` ${k.unit}` : ''} against a goal of ${k.target}${k.unit ? ` ${k.unit}` : ''}. Please share what is behind it and your plan to get it back on track this week.`
  return toEmployee(who || k.owner, why === 'due' ? `Number needed: ${k.name}` : `KPI off target: ${k.name}`, body, k.name)
}

export function kpiAlerts(): Alert[] {
  const ks = getRows('kpis'), rd = getRows('kpiReadings')
  const seen = new Set<string>()
  const open: Alert[] = getRows('kpiAlerts').filter((a) => a.status !== 'Resolved' && !seen.has(a.message) && !!seen.add(a.message)).map((a) => ({
    id: `kpi-${a.id}`, level: a.severity === 'Critical' || a.severity === 'High' ? 'critical' : a.severity === 'Medium' ? 'warn' : 'info',
    title: a.message, detail: ks.find((k) => k.id === a.kpi)?.category, due: a.raisedOn, nudge: kpiNudge(ks.find((k) => k.id === a.kpi), 'off', a.assignedTo), to: `/m/kpi/p/explore?k=${a.kpi}`, module: 'KPI',
  }))
  const due: Alert[] = ks.flatMap((k) => { const d = dueOf(k, rd); return d && d.late > 0 ? [{ id: `kpi-due-${k.id}-${d.due}`, level: 'warn' as const, title: `${k.name} needs ${k.frequency === 'Daily' ? "today's" : k.frequency === 'Weekly' ? "this week's" : "this month's"} number`, detail: `Last entered ${d.last ?? 'never'}`, due: d.due, nudge: kpiNudge(k, 'due'), to: '/m/kpi?enter=1', module: 'KPI' }] : [] })
  const odd: Alert[] = ks.flatMap((k) => { const rs = readingsOf(k.id, rd), last = rs.at(-1); return last && unusual(rs).has(last.id) ? [{ id: `kpi-odd-${last.id}`, level: 'info' as const, title: `${k.name} jumped to ${last.value}: check it was typed right`, detail: 'Far from its usual range', due: last.date, to: `/m/kpi/p/explore?k=${k.id}`, module: 'KPI' }] : [] })
  return [...open, ...due, ...odd, ...planAlerts()]
}

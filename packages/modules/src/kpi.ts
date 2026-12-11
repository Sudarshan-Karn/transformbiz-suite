import type { Entity, ModuleDef, Row, Alert } from '@tb/core'
import { getRows, todayISO } from '@tb/core'
import { f, N, id, A } from './h'
import { employees } from './common'

const CATS = ['Sales', 'Finance', 'Operations', 'HR', 'Customer']
// [name, category, unit, target, actual, previous, lowerIsBetter]
const K: [string, string, string, number, number, number, boolean][] = [
  ['Monthly revenue', 'Sales', '₹ Lakh', 120, 112, 104, false], ['Lead conversion rate', 'Sales', '%', 22, 24, 21, false], ['Average deal size', 'Sales', '₹ Lakh', 3.5, 3.1, 3.3, false],
  ['Gross margin', 'Finance', '%', 32, 33.5, 31, false], ['Collection efficiency', 'Finance', '%', 92, 81, 85, false], ['Days sales outstanding', 'Finance', 'Days', 45, 58, 62, true],
  ['On-time delivery', 'Operations', '%', 95, 96, 93, false], ['Machine downtime', 'Operations', '%', 4, 6.8, 5.5, true], ['Order fulfilment rate', 'Operations', '%', 98, 94, 95, false],
  ['Employee attrition', 'HR', '%', 8, 6, 9, true], ['Attendance rate', 'HR', '%', 96, 94.5, 95, false], ['Customer satisfaction (CSAT)', 'Customer', '/5', 4.5, 4.3, 4.2, false],
  ['Net Promoter Score', 'Customer', 'pts', 50, 38, 41, false], ['Complaint resolution time', 'Customer', 'Hours', 24, 21, 30, true],
]
export const attain = (target: number, actual: number, low: boolean) => Math.min(150, Math.round((low ? target / (actual || 1) : actual / (target || 1)) * 100))

/** How often each metric is reviewed, so a monthly number is not shown as daily. */
const FREQ: Record<string, string> = {
  'Monthly revenue': 'Weekly', 'Lead conversion rate': 'Weekly', 'Average deal size': 'Monthly', 'Gross margin': 'Monthly', 'Collection efficiency': 'Weekly', 'Days sales outstanding': 'Weekly',
  'On-time delivery': 'Daily', 'Machine downtime': 'Daily', 'Order fulfilment rate': 'Daily', 'Employee attrition': 'Monthly', 'Attendance rate': 'Weekly',
  'Customer satisfaction (CSAT)': 'Weekly', 'Net Promoter Score': 'Monthly', 'Complaint resolution time': 'Weekly',
}
type Save = (entityKey: string, row: Partial<Row>) => void
/** Record a new number: the old one becomes "previous", a dated reading is kept for the trend, and a slip raises an alert. */
export function recordReading(k: Row, value: number, save: Save) {
  const before = attain(+k.target, +k.actual, k.direction === 'Lower'), after = attain(+k.target, value, k.direction === 'Lower')
  save('kpis', { ...k, previous: k.actual, actual: value })
  save('kpiReadings', { kpi: k.id, date: todayISO(), value })
  if (after < 80 && before >= 80) save('kpiAlerts', { message: `${k.name} slipped off target: ${value} ${k.unit ?? ''} against a goal of ${k.target} ${k.unit ?? ''}`.replace(/ +/g, ' ').trim(), kpi: k.id, severity: 'High', raisedOn: todayISO(), assignedTo: k.owner, status: 'Open' })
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

const kpis: Entity = {
  key: 'kpis', label: 'KPI', plural: 'KPI Scorecard', icon: 'gauge', description: 'Every metric that matters, with targets, owners and live status.',
  titleField: 'name', subtitleField: 'category', autoCode: { field: 'code', prefix: 'KPI-', pad: 3 }, defaultSort: { key: 'attainment', dir: 'asc' },
  fields: [
    f.code('code', 'ID'), f.text('name', 'KPI', { required: true }), f.sel('category', 'Category', CATS, { tabs: true, required: true }), f.text('unit', 'Unit', { hideInTable: true }),
    f.num('target', 'Target', { required: true }), f.num('actual', 'Actual', { required: true }), f.num('previous', 'Previous period', { hideInTable: true }),
    f.sel('direction', 'Better when', ['Higher', 'Lower'], { hideInTable: true }), f.ref('owner', 'Owner', 'employees'), f.sel('frequency', 'Review', ['Daily', 'Weekly', 'Monthly'], { hideInTable: true }),
    f.calc('attainment', 'Attainment', 'percent'), f.calc('status', 'Status', 'select', { options: ['On Track', 'At Risk', 'Off Track'], filter: true }), f.hidden('onTrackPct', 'On-track flag'),
  ],
  actions: [{
    label: 'Update number', icon: 'trend', tone: 'blue', when: () => true,
    form: { title: (r) => `Update ${r.name}`, fields: [{ key: 'value', label: 'Latest value', type: 'number', required: true }], defaults: (r) => ({ value: r.actual }), note: (r) => `Goal ${r.target} ${r.unit}. The current number becomes the previous one, and a slip off target raises an alert.`, submit: 'Save number', validate: (i) => (i.value === '' || i.value === undefined || isNaN(+i.value) ? 'Enter a number' : null) },
    run: (r, ctx, input) => recordReading(r, +input.value, ctx.save), toast: 'Number saved and trend updated',
  }],
  compute: (k) => { const a = attain(+k.target, +k.actual, k.direction === 'Lower'); const s = a >= 95 ? 'On Track' : a >= 80 ? 'At Risk' : 'Off Track'; return { attainment: a, status: s, onTrackPct: s === 'On Track' ? 100 : 0 } },
  seed: (r) => K.map(([name, category, unit, target, actual, previous, low], i) => ({ name, category, unit, target, actual, previous, direction: low ? 'Lower' : 'Higher', owner: `employees-${(i % N.employees) + 1}`, frequency: FREQ[name] ?? r.pick(['Daily', 'Weekly', 'Monthly']) })),
}

const readings: Entity = {
  key: 'kpiReadings', label: 'Reading', plural: 'Readings & Trends', icon: 'trend', description: 'Historical readings that power trend charts.',
  titleField: 'label', subtitleField: 'kpi', defaultSort: { key: 'date', dir: 'desc' },
  fields: [f.text('label', 'Label', { hideInForm: true }), f.ref('kpi', 'KPI', 'kpis', { required: true }), f.date('date', 'Date', { required: true }), f.num('value', 'Value', { required: true }), f.calc('attainment', 'Attainment', 'percent')],
  compute: (x) => { const k = getRows('kpis').find((q) => q.id === x.kpi); return { label: `${k?.name ?? 'KPI'} · ${x.date ?? ''}`, attainment: k ? attain(+k.target, +x.value, k.direction === 'Lower') : 0 } },
  seed: (r, get) => get('kpis').flatMap((k) => A(6).map((m) => {
    // oldest reading sits near the previous period's value and the newest is today's actual, so trend lines point the right way
    const drift = m / 5; const base = k.previous + (k.actual - k.previous) * drift; const v = m === 5 ? k.actual : Math.round(base * (1 + (r.next() - 0.5) * 0.06) * 10) / 10
    return { kpi: k.id, date: r.day(-(5 - m) * 30 - 2), value: v }
  })),
}

const alerts: Entity = {
  key: 'kpiAlerts', label: 'Alert', plural: 'Automated Alerts', icon: 'bell', description: 'Auto-raised when a KPI drifts off target — before it becomes a crisis.',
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

export const kpi: ModuleDef = {
  id: 'kpi', name: 'KPI Metrics & Tracker', short: 'KPI Tracker', icon: 'gauge', accent: "#0E7C7B", homeLabel: "Scorecard", quote: "I only find out a number slipped when the month-end report arrives.", proof: [{ big: "2 weeks", label: "earlier problem detection" }, { big: "20–30%", label: "metric improvement in 3 months" }],
  tagline: 'Clear visibility into business health. Catch problems two weeks earlier with KPI dashboards and alerts.',
  problem: 'No clear view of business health until month-end', results: 'Identify issues 2 weeks earlier | 20–30% metric improvement in 3 months',
  features: ['Every miss shown in rupees', 'Next-month forecast for each metric', 'Update a number in two taps, alerts raise themselves', 'Monday summary for owners, previewed before it goes', 'Works in any phone browser'],
  entities: [kpis, readings, alerts, employees],
  alerts: kpiAlerts,
  dashboard: [
    { type: 'kpi', label: 'KPIs on track', entity: 'kpis', agg: 'avg', field: 'onTrackPct', format: 'percent', icon: 'check', tone: 'green', hint: 'Share meeting 95%+ of target' },
    { type: 'kpi', label: 'At risk', entity: 'kpis', agg: 'count', where: (r) => r.status === 'At Risk', icon: 'alert', tone: 'amber', hint: '80–95% of target' },
    { type: 'kpi', label: 'Off track', entity: 'kpis', agg: 'count', where: (r) => r.status === 'Off Track', icon: 'flag', tone: 'red', hint: 'Below 80% of target' },
    { type: 'kpi', label: 'Open alerts', entity: 'kpiAlerts', agg: 'count', where: (r) => r.status === 'Open', icon: 'bell', tone: 'violet', hint: 'Needs acknowledgement' },
    { type: 'chart', kind: 'area', title: 'Overall target attainment', subtitle: 'Average across all KPIs, last 6 months', entity: 'kpiReadings', by: 'date', bucket: 'month', agg: 'avg', field: 'attainment', span: 8 },
    { type: 'chart', kind: 'pie', title: 'KPI health', entity: 'kpis', by: 'status', agg: 'count', span: 4 },
    { type: 'chart', kind: 'bar', title: 'Attainment by category', entity: 'kpis', by: 'category', agg: 'avg', field: 'attainment', span: 6 },
    { type: 'list', title: 'Needs attention', subtitle: 'Furthest from target', entity: 'kpis', where: (r) => r.status !== 'On Track', sort: { key: 'attainment', dir: 'asc' }, primary: 'name', secondary: 'owner', value: 'attainment', badge: 'status', span: 6 },
  ],
}

/** Open metric alerts for the bell: high and critical are urgent. */
export function kpiAlerts(): Alert[] {
  const ks = getRows('kpis')
  return getRows('kpiAlerts').filter((a) => a.status !== 'Resolved').map((a) => ({
    id: `kpi-${a.id}`, level: a.severity === 'Critical' || a.severity === 'High' ? 'critical' : a.severity === 'Medium' ? 'warn' : 'info',
    title: a.message, detail: ks.find((k) => k.id === a.kpi)?.category, due: a.raisedOn, to: '/m/kpi/e/kpiAlerts', module: 'KPI',
  }))
}

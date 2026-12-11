import type { Entity, ModuleDef } from '@tb/core'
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
const attain = (target: number, actual: number, low: boolean) => Math.min(150, Math.round((low ? target / (actual || 1) : actual / (target || 1)) * 100))

const kpis: Entity = {
  key: 'kpis', label: 'KPI', plural: 'KPI Scorecard', icon: 'gauge', description: 'Every metric that matters, with targets, owners and live status.',
  titleField: 'name', subtitleField: 'category', autoCode: { field: 'code', prefix: 'KPI-', pad: 3 }, defaultSort: { key: 'attainment', dir: 'asc' },
  fields: [
    f.code('code', 'ID'), f.text('name', 'KPI', { required: true }), f.sel('category', 'Category', CATS, { tabs: true, required: true }), f.text('unit', 'Unit', { hideInTable: true }),
    f.num('target', 'Target', { required: true }), f.num('actual', 'Actual', { required: true }), f.num('previous', 'Previous period', { hideInTable: true }),
    f.sel('direction', 'Better when', ['Higher', 'Lower'], { hideInTable: true }), f.ref('owner', 'Owner', 'employees'), f.sel('frequency', 'Review', ['Daily', 'Weekly', 'Monthly'], { hideInTable: true }),
    f.calc('attainment', 'Attainment', 'percent'), f.calc('status', 'Status', 'select', { options: ['On Track', 'At Risk', 'Off Track'], filter: true }), f.hidden('onTrackPct', 'On-track flag'),
  ],
  compute: (k) => { const a = attain(+k.target, +k.actual, k.direction === 'Lower'); const s = a >= 95 ? 'On Track' : a >= 80 ? 'At Risk' : 'Off Track'; return { attainment: a, status: s, onTrackPct: s === 'On Track' ? 100 : 0 } },
  seed: (r) => K.map(([name, category, unit, target, actual, previous, low], i) => ({ name, category, unit, target, actual, previous, direction: low ? 'Lower' : 'Higher', owner: `employees-${(i % N.employees) + 1}`, frequency: r.pick(['Daily', 'Weekly', 'Monthly']) })),
}

const readings: Entity = {
  key: 'kpiReadings', label: 'Reading', plural: 'Readings & Trends', icon: 'trend', description: 'Historical readings that power trend charts.',
  titleField: 'label', subtitleField: 'kpi', defaultSort: { key: 'date', dir: 'desc' },
  fields: [f.text('label', 'Label', { hideInForm: true }), f.ref('kpi', 'KPI', 'kpis', { required: true }), f.date('date', 'Date', { required: true }), f.num('value', 'Value', { required: true }), f.calc('attainment', 'Attainment', 'percent')],
  compute: (x) => { const k = getRows('kpis').find((q) => q.id === x.kpi); return { label: `${k?.name ?? 'KPI'} · ${x.date ?? ''}`, attainment: k ? attain(+k.target, +x.value, k.direction === 'Lower') : 0 } },
  seed: (r, get) => get('kpis').flatMap((k) => A(6).map((m) => {
    const drift = (5 - m) / 5; const base = k.previous + (k.actual - k.previous) * drift; const v = Math.round(base * (1 + (r.next() - 0.5) * 0.08) * 10) / 10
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
    message: k.status === 'Off Track' ? `${k.name} is ${100 - k.attainment}% below target` : `${k.name} trending towards target miss`, kpi: k.id, severity: k.status === 'Off Track' ? r.pick(['Critical', 'High']) : r.pick(['Medium', 'Low', 'Medium']),
    raisedOn: r.day(-r.int(0, 20)), assignedTo: k.owner, status: i < 5 ? 'Open' : r.pick(['Acknowledged', 'Resolved', 'Resolved']),
  })),
}

export const kpi: ModuleDef = {
  id: 'kpi', name: 'KPI Metrics & Tracker', short: 'KPI Tracker', icon: 'gauge', accent: "#0E7C7B", homeLabel: "Scorecard", quote: "I only find out a number slipped when the month-end report arrives.", proof: [{ big: "2 weeks", label: "earlier problem detection" }, { big: "20–30%", label: "metric improvement in 3 months" }],
  tagline: 'Clear visibility into business health. Catch problems two weeks earlier with KPI dashboards and alerts.',
  problem: 'No clear view of business health until month-end', results: 'Identify issues 2 weeks earlier | 20–30% metric improvement in 3 months',
  features: ['Custom KPI dashboards', 'Trend lines for every metric', 'Works in any phone browser', 'Automated alerts & insights'],
  entities: [kpis, readings, alerts, employees],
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

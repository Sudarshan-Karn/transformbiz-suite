// KPI tracker: metrics fetched from the other TransformBiz modules, so nobody types them in.
// Every read goes through readRows(), which is the shared data layer (core getRows) by default.
// When the data moves to the buyer's own Google Cloud, the same catalogue keeps working: only the
// reader behind readRows changes (setSourceReader), and each metric already names the registers it needs.
import { getRows, getEntity, todayISO, saveRow } from '@tb/core'
import type { Row } from '@tb/core'
import { slipAlert } from './kpi'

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

export const MODULES: { id: string; name: string }[] = [
  { id: 'crm', name: '360 CRM' }, { id: 'sales', name: 'Sales' }, { id: 'payments', name: 'Payments' }, { id: 'inventory', name: 'Inventory' },
  { id: 'procurement', name: 'Procurement' }, { id: 'workflow', name: 'Workflows' }, { id: 'delegation', name: 'Delegation' }, { id: 'payroll', name: 'HR & Payroll' },
]

export type Source = {
  id: string; module: string; label: string; unit: string; low?: boolean; category: string; frequency: 'Daily' | 'Weekly' | 'Monthly'
  /** true: counts or adds up what happened in a period. false: how things stand right now. */
  flow: boolean
  needs: string[]; hint: string
  calc: (get: Get, from: string, to: string) => number | null
}

const iso = (d: Date) => d.toISOString().slice(0, 10)
/** First and last day (inclusive) of a period ending today. */
export function rangeOf(p: Period | string | undefined, today = todayISO()): [string, string] {
  const t = new Date(today + 'T00:00:00Z'), y = t.getUTCFullYear(), m = t.getUTCMonth()
  if (p === 'Today') return [today, today]
  if (p === 'This week') { const dow = (t.getUTCDay() + 6) % 7; return [iso(new Date(Date.UTC(y, m, t.getUTCDate() - dow))), today] }
  if (p === 'This quarter') return [iso(new Date(Date.UTC(y, m - (m % 3), 1))), today]
  if (p === 'Last 30 days') return [iso(new Date(Date.UTC(y, m, t.getUTCDate() - 29))), today]
  return [iso(new Date(Date.UTC(y, m, 1))), today]
}

const inR = (d: any, from: string, to: string) => { const s = String(d ?? '').slice(0, 10); return !!s && s >= from && s <= to }
const sum = (rs: Row[], f: string) => rs.reduce((a, r) => a + (+r[f] || 0), 0)
const lakh = (n: number) => Math.round((n / 1e5) * 100) / 100
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null)
const avg = (rs: Row[], f: string) => { const v = rs.map((r) => +r[f]).filter((x) => isFinite(x)); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null }
const today = () => todayISO()

export const SOURCES: Source[] = [
  // 360 CRM
  { id: 'crm.activeCustomers', module: 'crm', label: 'Active customers', unit: 'Customers', category: 'Customer', frequency: 'Monthly', flow: false, needs: ['customers'], hint: 'Customers marked Active on the customer list.',
    calc: (g) => g('customers').filter((c) => c.status !== 'Inactive').length },
  { id: 'crm.activities', module: 'crm', label: 'Customer calls and visits logged', unit: 'Activities', category: 'Customer', frequency: 'Weekly', flow: true, needs: ['activities'], hint: 'Calls, meetings and visits logged against customers in the period.',
    calc: (g, a, b) => g('activities').filter((x) => inR(x.date, a, b)).length },
  // Sales
  { id: 'sales.wonValue', module: 'sales', label: 'Deals won', unit: '₹ Lakh', category: 'Sales', frequency: 'Weekly', flow: true, needs: ['leads'], hint: 'Value of deals marked Won in the period.',
    calc: (g, a, b) => lakh(sum(g('leads').filter((l) => l.stage === 'Won' && inR(l.closedOn, a, b)), 'value')) },
  { id: 'sales.wonCount', module: 'sales', label: 'Number of deals won', unit: 'Deals', category: 'Sales', frequency: 'Weekly', flow: true, needs: ['leads'], hint: 'Deals marked Won in the period.',
    calc: (g, a, b) => g('leads').filter((l) => l.stage === 'Won' && inR(l.closedOn, a, b)).length },
  { id: 'sales.winRate', module: 'sales', label: 'Win rate', unit: '%', category: 'Sales', frequency: 'Monthly', flow: true, needs: ['leads'], hint: 'Deals won out of deals closed (won or lost) in the period.',
    calc: (g, a, b) => { const c = g('leads').filter((l) => ['Won', 'Lost'].includes(l.stage) && inR(l.closedOn, a, b)); return pct(c.filter((l) => l.stage === 'Won').length, c.length) } },
  { id: 'sales.newLeads', module: 'sales', label: 'New leads', unit: 'Leads', category: 'Sales', frequency: 'Weekly', flow: true, needs: ['leads'], hint: 'Leads created in the period.',
    calc: (g, a, b) => g('leads').filter((l) => inR(l.createdOn, a, b)).length },
  { id: 'sales.pipeline', module: 'sales', label: 'Open pipeline', unit: '₹ Lakh', category: 'Sales', frequency: 'Weekly', flow: false, needs: ['leads'], hint: 'Value of every deal not yet won or lost.',
    calc: (g) => lakh(sum(g('leads').filter((l) => !['Won', 'Lost'].includes(l.stage)), 'value')) },
  { id: 'sales.weighted', module: 'sales', label: 'Weighted sales forecast', unit: '₹ Lakh', category: 'Sales', frequency: 'Weekly', flow: false, needs: ['leads'], hint: 'Open deals, each counted at its stage\'s chance of winning.',
    calc: (g) => lakh(sum(g('leads').filter((l) => !['Won', 'Lost'].includes(l.stage)), 'weighted')) },
  { id: 'sales.quotes', module: 'sales', label: 'Quotations sent', unit: 'Quotes', category: 'Sales', frequency: 'Weekly', flow: true, needs: ['quotations'], hint: 'Quotations dated in the period, drafts left out.',
    calc: (g, a, b) => g('quotations').filter((q) => q.status !== 'Draft' && inR(q.date, a, b)).length },
  { id: 'sales.lateFollowUps', module: 'sales', label: 'Overdue follow-ups', unit: 'Follow-ups', low: true, category: 'Sales', frequency: 'Daily', flow: false, needs: ['followUps'], hint: 'Follow-ups still open after their due date.',
    calc: (g) => g('followUps').filter((f) => f.status === 'Overdue' || (f.status === 'Open' && String(f.dueDate ?? '9') < today())).length },
  // Payments
  { id: 'payments.invoiced', module: 'payments', label: 'Sales invoiced', unit: '₹ Lakh', category: 'Finance', frequency: 'Weekly', flow: true, needs: ['invoices'], hint: 'Invoice totals, GST included, dated in the period.',
    calc: (g, a, b) => lakh(sum(g('invoices').filter((i) => inR(i.date, a, b)), 'total')) },
  { id: 'payments.collected', module: 'payments', label: 'Money collected', unit: '₹ Lakh', category: 'Finance', frequency: 'Weekly', flow: true, needs: ['payments'], hint: 'Payments received from customers in the period.',
    calc: (g, a, b) => lakh(sum(g('payments').filter((p) => inR(p.date, a, b)), 'amount')) },
  { id: 'payments.outstanding', module: 'payments', label: 'Money still to collect', unit: '₹ Lakh', low: true, category: 'Finance', frequency: 'Weekly', flow: false, needs: ['invoices'], hint: 'Unpaid balance across every invoice.',
    calc: (g) => lakh(sum(g('invoices'), 'balance')) },
  { id: 'payments.overdue', module: 'payments', label: 'Overdue money', unit: '₹ Lakh', low: true, category: 'Finance', frequency: 'Weekly', flow: false, needs: ['invoices'], hint: 'Unpaid balance on invoices past their due date.',
    calc: (g) => lakh(sum(g('invoices').filter((i) => i.status === 'Overdue'), 'balance')) },
  { id: 'payments.collectionRate', module: 'payments', label: 'Share of invoiced money collected', unit: '%', category: 'Finance', frequency: 'Monthly', flow: true, needs: ['invoices'], hint: 'For invoices dated in the period, how much of their total has been paid.',
    calc: (g, a, b) => { const rs = g('invoices').filter((i) => inR(i.date, a, b)); return pct(sum(rs, 'paid'), sum(rs, 'total')) } },
  { id: 'payments.bounced', module: 'payments', label: 'Bounced cheques', unit: 'Cheques', low: true, category: 'Finance', frequency: 'Monthly', flow: true, needs: ['cheques'], hint: 'Cheques returned by the bank in the period.',
    calc: (g, a, b) => g('cheques').filter((c) => c.status === 'Bounced' && inR(c.returnedOn, a, b)).length },
  // Inventory
  { id: 'inventory.stockValue', module: 'inventory', label: 'Stock value', unit: '₹ Lakh', category: 'Operations', frequency: 'Weekly', flow: false, needs: ['products'], hint: 'Stock on hand at cost.',
    calc: (g) => lakh(sum(g('products'), 'stockValue')) },
  { id: 'inventory.lowStock', module: 'inventory', label: 'Items at or below reorder level', unit: 'Items', low: true, category: 'Operations', frequency: 'Daily', flow: false, needs: ['products'], hint: 'Items marked Low Stock or Out of Stock.',
    calc: (g) => g('products').filter((p) => p.status === 'Low Stock' || p.status === 'Out of Stock').length },
  { id: 'inventory.outOfStock', module: 'inventory', label: 'Items out of stock', unit: 'Items', low: true, category: 'Operations', frequency: 'Daily', flow: false, needs: ['products'], hint: 'Items with nothing left.',
    calc: (g) => g('products').filter((p) => p.status === 'Out of Stock').length },
  { id: 'inventory.dispatched', module: 'inventory', label: 'Units dispatched', unit: 'Units', category: 'Operations', frequency: 'Daily', flow: true, needs: ['stockMovements'], hint: 'Units that went out of the stock room in the period.',
    calc: (g, a, b) => sum(g('stockMovements').filter((m) => m.type === 'Outbound' && inR(m.date, a, b)), 'qty') },
  { id: 'inventory.expiring', module: 'inventory', label: 'Batches expiring within 30 days', unit: 'Batches', low: true, category: 'Operations', frequency: 'Weekly', flow: false, needs: ['stockLevels'], hint: 'Batches with stock left that expire in the next 30 days.',
    calc: (g) => { const t = today(), end = new Date(t + 'T00:00:00Z'); end.setUTCDate(end.getUTCDate() + 30); const lim = iso(end); return g('stockLevels').filter((s) => +s.qty > 0 && s.expiry && String(s.expiry) >= t && String(s.expiry) <= lim).length } },
  // Procurement
  { id: 'procurement.ordered', module: 'procurement', label: 'Purchases ordered', unit: '₹ Lakh', category: 'Operations', frequency: 'Monthly', flow: true, needs: ['purchaseOrders'], hint: 'Purchase orders dated in the period, GST included; drafts and cancelled orders left out.',
    calc: (g, a, b) => lakh(sum(g('purchaseOrders').filter((p) => !['Draft', 'Cancelled'].includes(p.status) && inR(p.date, a, b)), 'total')) },
  { id: 'procurement.late', module: 'procurement', label: 'Supplier orders running late', unit: 'Orders', low: true, category: 'Operations', frequency: 'Daily', flow: false, needs: ['purchaseOrders'], hint: 'Orders sent to suppliers that are past their expected date.',
    calc: (g) => g('purchaseOrders').filter((p) => p.status === 'Ordered' && p.expected && String(p.expected) < today()).length },
  { id: 'procurement.requests', module: 'procurement', label: 'Purchase requests waiting', unit: 'Requests', low: true, category: 'Operations', frequency: 'Weekly', flow: false, needs: ['requisitions'], hint: 'Requests not yet approved.',
    calc: (g) => g('requisitions').filter((r) => r.status === 'Requested').length },
  { id: 'procurement.onTime', module: 'procurement', label: 'Supplier on-time delivery', unit: '%', category: 'Operations', frequency: 'Monthly', flow: false, needs: ['vendors'], hint: 'Average on-time score across suppliers.',
    calc: (g) => avg(g('vendors'), 'onTime') },
  // Workflows
  { id: 'workflow.successRate', module: 'workflow', label: 'Automation success rate', unit: '%', category: 'Operations', frequency: 'Weekly', flow: true, needs: ['runs'], hint: 'Runs that succeeded, or failed and were then fixed, out of all runs started in the period.',
    calc: (g, a, b) => { const rs = g('runs').filter((r) => r.status !== 'Running' && inR(r.startedAt, a, b)); return pct(rs.filter((r) => r.status === 'Success' || r.status === 'Resolved').length, rs.length) } },
  { id: 'workflow.failed', module: 'workflow', label: 'Failed automation runs', unit: 'Runs', low: true, category: 'Operations', frequency: 'Daily', flow: true, needs: ['runs'], hint: 'Runs that failed in the period and are not fixed yet.',
    calc: (g, a, b) => g('runs').filter((r) => r.status === 'Failed' && inR(r.startedAt, a, b)).length },
  { id: 'workflow.hoursSaved', module: 'workflow', label: 'Hours saved by automation', unit: 'Hours', category: 'Operations', frequency: 'Monthly', flow: false, needs: ['workflows'], hint: 'Hours saved across active workflows.',
    calc: (g) => Math.round(sum(g('workflows').filter((w) => w.status === 'Active'), 'hoursSaved')) },
  // Delegation
  { id: 'delegation.onTime', module: 'delegation', label: 'Tasks finished on time', unit: '%', category: 'HR', frequency: 'Weekly', flow: true, needs: ['delegations'], hint: 'Tasks completed in the period by their due date.',
    calc: (g, a, b) => { const d = g('delegations').filter((t) => t.status === 'Completed' && inR(t.doneOn, a, b)); return pct(d.filter((t) => !t.dueDate || String(t.doneOn) <= String(t.dueDate)).length, d.length) } },
  { id: 'delegation.overdue', module: 'delegation', label: 'Overdue tasks', unit: 'Tasks', low: true, category: 'HR', frequency: 'Daily', flow: false, needs: ['delegations'], hint: 'Open tasks past their due date.',
    calc: (g) => g('delegations').filter((t) => !['Completed', 'Rejected'].includes(t.status) && t.dueDate && String(t.dueDate) < today()).length },
  { id: 'delegation.approvals', module: 'delegation', label: 'Approvals waiting', unit: 'Requests', low: true, category: 'Finance', frequency: 'Daily', flow: false, needs: ['approvals'], hint: 'Approval requests not yet decided.',
    calc: (g) => g('approvals').filter((x) => x.status === 'Pending').length },
  { id: 'delegation.checklist', module: 'delegation', label: 'Checklist score', unit: '%', category: 'HR', frequency: 'Weekly', flow: false, needs: ['checklists'], hint: 'Average score across recurring checklist tasks.',
    calc: (g) => avg(g('checklists'), 'score') },
  // HR & Payroll
  { id: 'payroll.headcount', module: 'payroll', label: 'Active employees', unit: 'People', category: 'HR', frequency: 'Monthly', flow: false, needs: ['employees'], hint: 'Employees who are active or on leave, leavers left out.',
    calc: (g) => g('employees').filter((e) => e.status !== 'Resigned').length },
  { id: 'payroll.attendance', module: 'payroll', label: 'Attendance rate', unit: '%', category: 'HR', frequency: 'Weekly', flow: true, needs: ['attendance'], hint: 'Days present (half days count half) out of working days in the period.',
    calc: (g, a, b) => { const rs = g('attendance').filter((x) => inR(x.date, a, b) && !['Week off', 'Holiday'].includes(x.status)); const here = rs.reduce((n, x) => n + (x.status === 'Present' || x.status === 'WFH' ? 1 : x.status === 'Half Day' ? 0.5 : 0), 0); return pct(here, rs.length) } },
  { id: 'payroll.overtime', module: 'payroll', label: 'Overtime hours', unit: 'Hours', low: true, category: 'HR', frequency: 'Weekly', flow: true, needs: ['attendance'], hint: 'Overtime hours recorded in the period.',
    calc: (g, a, b) => Math.round(sum(g('attendance').filter((x) => inR(x.date, a, b)), 'otHours') * 10) / 10 },
  { id: 'payroll.cost', module: 'payroll', label: 'Payroll cost', unit: '₹ Lakh', low: true, category: 'HR', frequency: 'Monthly', flow: true, needs: ['payroll'], hint: 'Gross pay on payslips paid in the period.',
    calc: (g, a, b) => lakh(sum(g('payroll').filter((p) => inR(p.payDate, a, b)), 'gross')) },
  { id: 'payroll.leaves', module: 'payroll', label: 'Leave requests waiting', unit: 'Requests', low: true, category: 'HR', frequency: 'Daily', flow: false, needs: ['leaves'], hint: 'Leave requests not yet approved or rejected.',
    calc: (g) => g('leaves').filter((x) => x.status === 'Pending').length },
  { id: 'payroll.lateFilings', module: 'payroll', label: 'Statutory filings late', unit: 'Filings', low: true, category: 'Finance', frequency: 'Monthly', flow: false, needs: ['statutory'], hint: 'PF, ESI, TDS and other filings marked late.',
    calc: (g) => g('statutory').filter((x) => x.status === 'Late').length },
]

export const sourceOf = (id?: string) => SOURCES.find((s) => s.id === id)
export const moduleName = (id?: string) => MODULES.find((m) => m.id === id)?.name ?? 'another module'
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
export function linkedWords(k: Record<string, any>) { const s = sourceOf(k.source); return s ? `From ${moduleName(s.module)}, ${periodWords(s, k.period)}` : null }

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
    else save('kpiReadings', { kpi: k.id, date: t, value: v, note: `Fetched from ${moduleName(s.module)}`, by: 'Fetched from module', fetched: true })
    n++
  }
  return n
}

import type { Entity, ModuleDef, Row, Alert } from '@tb/core'
import { todayISO, daysBetween, money, getRows, getEntity, saveRow } from '@tb/core'
import { f, N, id, A } from './h'
import { vendors } from './common'

const PO_STATUS = ['Draft', 'Approved', 'Ordered', 'Received', 'Invoiced', 'Paid', 'Cancelled']
/** Orders at or above this value need the owner's approval, not a manager's. */
export const OWNER_LIMIT = 100000
/** A bill may differ from the PO and the goods received by this share before it is held. */
const TOLERANCE = 0.02

export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

/** Three-way match: what we ordered (PO), what arrived (goods receipt) and what the supplier billed. */
export function matchOf(p: Row): string {
  if (!['Received', 'Invoiced', 'Paid'].includes(p.status)) return 'Not received'
  const po = +p.amount || 0, grn = +p.receivedValue || po, bill = +p.billAmount || 0
  if (grn < po * (1 - TOLERANCE)) return bill > grn * (1 + TOLERANCE) ? 'Billed for goods not received' : 'Short delivery'
  if (!bill) return 'Awaiting bill'
  if (bill > po * (1 + TOLERANCE)) return 'Bill above PO'
  return 'Matched'
}
/** A bill that should not be paid until someone looks at it. */
export const isHeld = (p: Row) => p.status === 'Invoiced' && ['Bill above PO', 'Billed for goods not received'].includes(matchOf(p))

export const purchaseOrders: Entity = {
  key: 'purchaseOrders', label: 'Purchase order', plural: 'Purchase Orders', icon: 'cart', printable: true, description: 'Every order from request to payment, with the goods received and the supplier bill checked against the PO.',
  titleField: 'number', subtitleField: 'supplier', autoCode: { field: 'number', prefix: 'PO-', pad: 4 }, kanban: 'status', defaultSort: { key: 'date', dir: 'desc' },
  actions: [
    { label: 'Approve', icon: 'check', tone: 'green', toast: 'Approved: ready to send to the supplier', when: (r) => r.status === 'Draft', patch: () => ({ status: 'Approved' }) },
    { label: 'Send to supplier', icon: 'zap', tone: 'blue', toast: 'Marked as ordered', when: (r) => r.status === 'Approved', patch: () => ({ status: 'Ordered', orderedOn: todayISO() }) },
    { label: 'Receive goods (GRN)', icon: 'truck', tone: 'blue', toast: 'Goods receipt saved', when: (r) => r.status === 'Ordered',
      form: {
        title: (r) => `Goods received against ${r.number}`, submit: 'Save goods receipt',
        note: (r) => `Ordered: ${money(r.amount)}. If only part of the order came, enter the value of what arrived. The bill is then checked against it.`,
        fields: [{ key: 'receivedValue', label: 'Value of goods received (₹)', type: 'money' }, { key: 'receivedOn', label: 'Received on', type: 'date' }],
        defaults: (r) => ({ receivedValue: r.amount, receivedOn: todayISO() }),
        validate: (x, r) => !(+x.receivedValue > 0) ? 'Enter the value of what arrived.' : +x.receivedValue > +r.amount * 1.02 ? 'That is more than was ordered. Check the delivery note.' : !x.receivedOn ? 'Pick the date it arrived.' : null,
      },
      patch: (_r, x) => ({ status: 'Received', receivedValue: +x.receivedValue, receivedOn: x.receivedOn }) },
    { label: 'Enter supplier bill', icon: 'receipt', tone: 'blue', toast: 'Bill saved and checked against the PO and goods received', when: (r) => r.status === 'Received',
      form: {
        title: (r) => `Supplier bill for ${r.number}`, submit: 'Save and check bill',
        note: (r) => `PO ${money(r.amount)}, goods received ${money(r.receivedValue || r.amount)}. A bill more than 2% above either is held for you to check.`,
        fields: [{ key: 'billNo', label: 'Supplier invoice no.', type: 'text' }, { key: 'billAmount', label: 'Bill amount before GST (₹)', type: 'money' }],
        defaults: (r) => ({ billAmount: r.receivedValue || r.amount }),
        validate: (x) => !String(x.billNo ?? '').trim() ? 'Add the supplier invoice number.' : !(+x.billAmount > 0) ? 'Enter the bill amount.' : null,
      },
      patch: (_r, x) => ({ status: 'Invoiced', billNo: x.billNo, billAmount: +x.billAmount }) },
    { label: 'Mark paid', icon: 'cash', tone: 'green', toast: 'Marked as paid', when: (r) => r.status === 'Invoiced' && !isHeld(r), patch: () => ({ status: 'Paid' }) },
    { label: 'Pay despite mismatch', icon: 'cash', tone: 'slate', toast: 'Paid despite the mismatch: noted in the activity log', verb: 'paid despite a bill mismatch on', when: (r) => isHeld(r), patch: () => ({ status: 'Paid' }) },
    { label: 'Cancel PO', icon: 'flag', tone: 'red', when: (r) => ['Draft', 'Approved', 'Ordered'].includes(r.status), patch: () => ({ status: 'Cancelled' }) },
  ],
  fields: [
    f.code('number', 'PO #'), f.ref('supplier', 'Supplier', 'vendors', { required: true }), f.text('items', 'Items', { required: true }),
    f.ref('product', 'Stock item', 'products', { hideInTable: true, hint: 'Link a stock item so reorder alerts know an order is on its way' }),
    f.text('requestedBy', 'Requested by', { hideInTable: true }),
    f.date('date', 'PO date', { required: true }), f.date('expected', 'Expected by'), f.money('amount', 'PO value', { required: true }),
    f.money('receivedValue', 'Goods received (₹)', { hideInTable: true, hint: 'Filled in when the goods arrive' }), f.date('receivedOn', 'Received on', { hideInTable: true }),
    f.text('billNo', 'Supplier invoice no.', { hideInTable: true }), f.money('billAmount', 'Bill amount (₹)', { hideInTable: true }),
    f.calc('match', 'Bill check', 'select', { options: ['Not received', 'Awaiting bill', 'Matched', 'Bill above PO', 'Short delivery', 'Billed for goods not received'], filter: true }),
    f.hidden('approvalDays', 'Approval days'), f.hidden('orderedOn', 'Ordered on', 'date'),
    f.sel('status', 'Stage', PO_STATUS, { tabs: true, required: true }),
  ],
  compute: (p) => ({ match: matchOf(p) }),
  stats: [{ label: 'Total POs', agg: 'count' }, { label: 'Spend (excl. cancelled)', agg: 'sum', field: 'amount', where: (r) => r.status !== 'Cancelled', format: 'money' }, { label: 'Open POs', agg: 'count', where: (r) => ['Draft', 'Approved', 'Ordered'].includes(r.status) }, { label: 'Bills on hold', agg: 'sum', field: 'billAmount', where: (r) => isHeld(r), format: 'money' }],
  seed: (r) => A(30).map((i) => {
    const status = i < 6 ? ['Draft', 'Draft', 'Draft', 'Approved', 'Ordered', 'Ordered'][i] : r.pick(PO_STATUS.slice(2))
    const amount = i === 0 ? 148000 : r.money(20000, 520000, 500)
    const date = i < 6 ? r.day(-r.int(1, 6)) : r.day(-Math.round(3 + ((29 - i) / 30) * 165))
    const got = ['Received', 'Invoiced', 'Paid'].includes(status)
    const short = got && i % 7 === 3, over = status === 'Invoiced' && i % 3 === 0
    const receivedValue = got ? (short ? Math.round((amount * 0.9) / 100) * 100 : amount) : undefined
    const billAmount = ['Invoiced', 'Paid'].includes(status) ? (over ? Math.round((amount * 1.06) / 100) * 100 : receivedValue) : undefined
    return {
      supplier: id('vendors', N.vendors, r), items: r.pick(['Cotton yarn 2,000 kg', 'HDPE granules 5 MT', 'Corrugated boxes 4,000 nos', 'Steel sheets 3 MT', 'Bearings & spares', 'Lubricants 600 L', 'Pallet wrap 300 rolls', 'Printed labels 20,000']),
      requestedBy: r.pick(['Rohan Mehta', 'Imran Shaikh', 'Suresh Patel', 'Pooja Joshi']),
      date, expected: i === 4 ? r.day(-4) : addDays(date, r.int(5, 14)), amount, approvalDays: r.int(1, 6), status,
      receivedValue, receivedOn: got ? addDays(date, r.int(4, 12)) : undefined, billNo: billAmount ? `SI/${r.int(100, 999)}/25-26` : undefined, billAmount,
    }
  }),
}

/** Quotes from several suppliers for one requirement, compared side by side before a PO is raised. */
export const quotes: Entity = {
  key: 'quotes', label: 'Supplier quote', plural: 'Quotes & Comparison', icon: 'scale', description: 'Ask several suppliers for a price, compare rate, delivery time and track record side by side, then award one.',
  titleField: 'rfq', subtitleField: 'supplier', defaultSort: { key: 'rfq', dir: 'desc' },
  actions: [{ label: 'Award & raise PO', icon: 'check', tone: 'green', toast: 'Awarded: draft PO raised for approval', when: (r) => r.status === 'Open', run: (r, ctx) => award(r, ctx.save) }],
  fields: [
    f.text('rfq', 'Requirement', { required: true, hint: 'e.g. RFQ-017 · Corrugated box 5-ply' }), f.text('item', 'Item', { required: true }), f.ref('supplier', 'Supplier', 'vendors', { required: true }),
    f.num('qty', 'Quantity', { required: true }), f.money('rate', 'Rate / unit', { required: true }), f.num('leadDays', 'Delivery (days)', { required: true }),
    f.sel('terms', 'Payment terms', ['Advance', '15 days', '30 days', '45 days']), f.calc('total', 'Total before GST', 'money'),
    f.sel('status', 'Status', ['Open', 'Awarded', 'Not chosen'], { tabs: true }), f.date('dueBy', 'Needed by', { hideInTable: true }),
  ],
  compute: (q) => ({ total: Math.round((+q.qty || 0) * (+q.rate || 0)) }),
  seed: (r) => ([['RFQ-014', 'Corrugated box 5-ply', 4000, 38], ['RFQ-015', 'HDPE granules (kg)', 5000, 112], ['RFQ-016', 'Bearing 6205', 600, 210]] as const).flatMap(([rfq, item, qty, base], k) =>
    [0, 1, 2].map((j) => ({ rfq: `${rfq} · ${item}`, item, supplier: `vendors-${((k * 3 + j) % N.vendors) + 1}`, qty, rate: Math.round(base * (0.94 + j * 0.05 + r.next() * 0.03) * 100) / 100, leadDays: [9, 5, 3][j] + r.int(0, 2), terms: ['30 days', '15 days', 'Advance'][(j + k) % 3], status: 'Open', dueBy: r.day(r.int(6, 14)) }))),
}

const scoreOf = (supplier: string) => +(getRows('vendors').find((v) => v.id === supplier)?.score ?? 0)

/** The quote to recommend: cheapest from a supplier scoring 80 or more, else the cheapest overall. */
export function bestQuote(group: Row[]): Row | undefined {
  const ok = group.filter((q) => scoreOf(q.supplier) >= 80)
  return [...(ok.length ? ok : group)].sort((a, b) => a.total - b.total)[0]
}

/** Award one quote: the others for the same requirement are closed and a draft PO is raised for approval. */
export function award(q: Record<string, any>, save: (entityKey: string, row: Partial<Row>) => void) {
  for (const o of getRows('quotes')) if (o.rfq === q.rfq && o.id !== q.id && o.status === 'Open') save('quotes', { ...o, status: 'Not chosen' })
  save('quotes', { ...q, status: 'Awarded' })
  save('purchaseOrders', { supplier: q.supplier, items: `${q.item} × ${q.qty}`, date: todayISO(), expected: addDays(todayISO(), +q.leadDays || 7), amount: Math.round(+q.total), status: 'Draft', requestedBy: `Quote comparison ${String(q.rfq).split(' ')[0]}` })
}

/** True when an order is past its expected date and nothing has arrived. */
export const isLate = (p: Row) => p.status === 'Ordered' && !!p.expected && daysBetween(p.expected, todayISO()) > 0

/** A save function for home screens that write to several registers. */
export const saveTo = (user: string) => (key: string, row: Partial<Row>) => { const e = getEntity(key); if (e) saveRow(e, row, user) }

const benchmarks: Entity = {
  key: 'priceBenchmarks', label: 'Price check', plural: 'Price Benchmarking', icon: 'scale', description: 'Compare what you pay with the market rates you track and spot savings quickly.',
  titleField: 'item', subtitleField: 'supplier', defaultSort: { key: 'potentialSaving', dir: 'desc' },
  fields: [f.text('item', 'Item', { required: true }), f.ref('supplier', 'Supplier', 'vendors', { required: true }), f.num('qty', 'Monthly qty', { required: true }), f.money('ourPrice', 'Our price', { required: true }), f.money('marketPrice', 'Market price', { required: true }), f.calc('variance', 'Variance', 'percent'), f.calc('verdict', 'Verdict', 'select', { options: ['Savings', 'At Market', 'Overpaying'], tabs: true }), f.calc('potentialSaving', 'Monthly saving', 'money')],
  compute: (b) => { const our = +b.ourPrice || 0, mkt = +b.marketPrice || 1; const v = Math.round(((our - mkt) / mkt) * 1000) / 10; return { variance: v, verdict: v < -2 ? 'Savings' : v > 2 ? 'Overpaying' : 'At Market', potentialSaving: Math.max(0, our - mkt) * (+b.qty || 0) } },
  seed: (r) => ['Cotton yarn 40s (kg)', 'HDPE granules (kg)', 'Corrugated box 5-ply', 'Steel sheet 2mm (kg)', 'Packing tape 48mm', 'Lubricant SAE 40 (L)', 'Pallet wrap film', 'Copper wire 2.5mm (m)', 'PVC resin (kg)', 'Label roll', 'Bearing 6205', 'Adhesive 20L'].map((item) => { const m = r.int(40, 900); return { item, supplier: id('vendors', N.vendors, r), qty: r.int(100, 3000), marketPrice: m, ourPrice: Math.round(m * (0.93 + r.next() * 0.2)) } }),
}

const vname = (id: string) => getRows('vendors').find((v) => v.id === id)?.name ?? 'Supplier'
/** What needs the buyer today. Feeds the top-bar bell and the alerts panel on the buying desk. */
export function procurementAlerts(): Alert[] {
  const po = getRows('purchaseOrders'), out: Alert[] = [], t = todayISO()
  for (const p of po.filter(isHeld)) { const base = Math.min(+p.amount, +p.receivedValue || +p.amount); out.push({ id: `proc-held-${p.id}`, level: 'critical', title: `${vname(p.supplier)} billed ${money(+p.billAmount - base)} more than the goods on ${p.number} were worth`, detail: 'payment on hold', to: '/m/procurement#bills' }) }
  for (const p of po.filter(isLate)) out.push({ id: `proc-late-${p.id}`, level: 'warn', title: `${p.number} from ${vname(p.supplier)} hasn’t arrived`, detail: String(p.items), due: p.expected, to: '/m/procurement/e/purchaseOrders' })
  const slow = po.filter((p) => p.status === 'Draft' && daysBetween(p.date, t) >= 2)
  if (slow.length) out.push({ id: `proc-slow-${slow.map((p) => p.id).join('.')}`, level: 'warn', title: `${slow.length} order${slow.length > 1 ? 's' : ''} waited 2 days or more for approval`, detail: 'slow approvals stretch the PO cycle', to: '/m/procurement#approvals' })
  const open = po.filter((p) => ['Draft', 'Approved', 'Ordered'].includes(p.status))
  for (const v of getRows('vendors').filter((v) => v.tier === 'Watchlist' && open.some((p) => p.supplier === v.id)).slice(0, 2)) out.push({ id: `proc-watch-${v.id}`, level: 'info', title: `${v.name} is on your watchlist and still has open orders`, detail: `score ${Math.round(+v.score)}`, to: '/m/procurement/e/vendors' })
  const due = [...new Set(getRows('quotes').filter((q) => q.status === 'Open' && q.dueBy && daysBetween(t, q.dueBy) <= 7).map((q) => q.rfq))]
  for (const r of due) out.push({ id: `proc-rfq-${r}`, level: 'info', title: `Award ${String(r).split(' · ')[1] ?? r} in time`, detail: 'quotes are in', due: getRows('quotes').find((q) => q.rfq === r)?.dueBy, to: '/m/procurement#quotes' })
  return out
}

export const procurement: ModuleDef = {
  id: 'procurement', name: 'Purchase & Supplier Management', short: 'Procurement', icon: 'handshake', accent: "#A3245E", homeLabel: "Buying desk", quote: "I can't tell if the price I paid is fair, or which supplier is slipping.", proof: [{ big: "8–12%", label: "procurement savings" }, { big: "5 → 1", label: "day PO cycle" }],
  tagline: 'Know exactly what you pay and who delivers. Compare quotes, approve orders, and check every bill against the PO and the goods received.',
  problem: 'No visibility into supplier performance & pricing', results: '8–12% savings on procurement | Reduce PO cycle from 5→1 days',
  features: ['Quote comparison', 'Approval limits', 'Goods receipt & bill check', 'Supplier scorecards', 'Price benchmarking'],
  entities: [purchaseOrders, quotes, vendors, benchmarks],
  alerts: procurementAlerts,
  dashboard: [
    { type: 'kpi', label: 'Procurement spend', entity: 'purchaseOrders', agg: 'sum', field: 'amount', where: (r) => r.status !== 'Cancelled', format: 'money', icon: 'rupee', tone: 'blue', hint: 'All POs, last 6 months' },
    { type: 'kpi', label: 'Open POs', entity: 'purchaseOrders', agg: 'count', where: (r) => ['Draft', 'Approved', 'Ordered'].includes(r.status), icon: 'cart', tone: 'amber', hint: 'Not yet received' },
    { type: 'kpi', label: 'Avg. supplier score', entity: 'vendors', agg: 'avg', field: 'score', format: 'percent', icon: 'star', tone: 'green', hint: 'On-time × quality' },
    { type: 'kpi', label: 'Savings identified / month', entity: 'priceBenchmarks', agg: 'sum', field: 'potentialSaving', where: (r) => r.verdict === 'Overpaying', format: 'money', icon: 'percent', tone: 'violet', hint: 'By renegotiating prices' },
    { type: 'chart', kind: 'area', title: 'Spend trend', entity: 'purchaseOrders', by: 'date', bucket: 'month', agg: 'sum', field: 'amount', where: (r) => r.status !== 'Cancelled', money: true, span: 8 },
    { type: 'chart', kind: 'pie', title: 'PO pipeline', entity: 'purchaseOrders', by: 'status', agg: 'count', span: 4 },
    { type: 'list', title: 'Supplier leaderboard', entity: 'vendors', sort: { key: 'score', dir: 'desc' }, primary: 'name', secondary: 'category', value: 'score', badge: 'tier', limit: 6, span: 6 },
    { type: 'list', title: 'Where you are overpaying', entity: 'priceBenchmarks', where: (r) => r.verdict === 'Overpaying', sort: { key: 'potentialSaving', dir: 'desc' }, primary: 'item', secondary: 'supplier', value: 'potentialSaving', badge: 'verdict', span: 6 },
  ],
}

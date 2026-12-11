import type { Entity, ModuleDef } from '@tb/core'
import { todayISO } from '@tb/core'
import { f, N, id, A } from './h'
import { vendors } from './common'

const PO_STATUS = ['Draft', 'Approved', 'Ordered', 'Received', 'Invoiced', 'Paid', 'Cancelled']
const purchaseOrders: Entity = {
  key: 'purchaseOrders', label: 'Purchase order', plural: 'Purchase Orders', icon: 'cart', printable: true, description: 'Track every PO from request to payment on one board.',
  titleField: 'number', subtitleField: 'supplier', autoCode: { field: 'number', prefix: 'PO-', pad: 4 }, kanban: 'status', defaultSort: { key: 'date', dir: 'desc' },
  actions: [
    { label: (r) => `Move to ${PO_STATUS[PO_STATUS.indexOf(r.status) + 1]}`, icon: 'zap', tone: 'blue', when: (r) => PO_STATUS.indexOf(r.status) >= 0 && PO_STATUS.indexOf(r.status) < 5, patch: (r) => ({ status: PO_STATUS[PO_STATUS.indexOf(r.status) + 1] }) },
    { label: 'Cancel PO', icon: 'flag', tone: 'red', when: (r) => ['Draft', 'Approved', 'Ordered'].includes(r.status), patch: () => ({ status: 'Cancelled' }) },
  ],
  fields: [f.code('number', 'PO #'), f.ref('supplier', 'Supplier', 'vendors', { required: true }), f.text('items', 'Items', { required: true }), f.date('date', 'PO date', { required: true }), f.date('expected', 'Expected by'), f.money('amount', 'PO value', { required: true }), f.hidden('approvalDays', 'Approval days'), f.sel('status', 'Stage', PO_STATUS, { tabs: true, required: true })],
  stats: [{ label: 'Total POs', agg: 'count' }, { label: 'Spend (excl. cancelled)', agg: 'sum', field: 'amount', where: (r) => r.status !== 'Cancelled', format: 'money' }, { label: 'Open POs', agg: 'count', where: (r) => ['Draft', 'Approved', 'Ordered'].includes(r.status) }, { label: 'Awaiting payment', agg: 'sum', field: 'amount', where: (r) => r.status === 'Invoiced', format: 'money' }],
  seed: (r) => A(30).map((i) => ({ supplier: id('vendors', N.vendors, r), items: r.pick(['Cotton yarn 2,000 kg', 'HDPE granules 5 MT', 'Corrugated boxes 4,000 nos', 'Steel sheets 3 MT', 'Bearings & spares', 'Lubricants 600 L', 'Pallet wrap 300 rolls', 'Printed labels 20,000']), date: r.day(-Math.round(3 + ((29 - i) / 30) * 165)), expected: r.dayBetween(-30, 25), amount: r.money(20000, 520000, 500), approvalDays: r.int(1, 6), status: i < 6 ? r.pick(['Draft', 'Approved', 'Ordered']) : r.pick(PO_STATUS.slice(2)) })),
}

const benchmarks: Entity = {
  key: 'priceBenchmarks', label: 'Price check', plural: 'Price Benchmarking', icon: 'scale', description: 'Compare what you pay with the market rates you track and spot savings quickly.',
  titleField: 'item', subtitleField: 'supplier', defaultSort: { key: 'potentialSaving', dir: 'desc' },
  fields: [f.text('item', 'Item', { required: true }), f.ref('supplier', 'Supplier', 'vendors', { required: true }), f.num('qty', 'Monthly qty', { required: true }), f.money('ourPrice', 'Our price', { required: true }), f.money('marketPrice', 'Market price', { required: true }), f.calc('variance', 'Variance', 'percent'), f.calc('verdict', 'Verdict', 'select', { options: ['Savings', 'At Market', 'Overpaying'], tabs: true }), f.calc('potentialSaving', 'Monthly saving', 'money')],
  compute: (b) => { const our = +b.ourPrice || 0, mkt = +b.marketPrice || 1; const v = Math.round(((our - mkt) / mkt) * 1000) / 10; return { variance: v, verdict: v < -2 ? 'Savings' : v > 2 ? 'Overpaying' : 'At Market', potentialSaving: Math.max(0, our - mkt) * (+b.qty || 0) } },
  seed: (r) => ['Cotton yarn 40s (kg)', 'HDPE granules (kg)', 'Corrugated box 5-ply', 'Steel sheet 2mm (kg)', 'Packing tape 48mm', 'Lubricant SAE 40 (L)', 'Pallet wrap film', 'Copper wire 2.5mm (m)', 'PVC resin (kg)', 'Label roll', 'Bearing 6205', 'Adhesive 20L'].map((item, i) => { const m = r.int(40, 900); return { item, supplier: id('vendors', N.vendors, r), qty: r.int(100, 3000), marketPrice: m, ourPrice: Math.round(m * (0.93 + r.next() * 0.2)) } }),
}

export const procurement: ModuleDef = {
  id: 'procurement', name: 'Purchase & Supplier Management', short: 'Procurement', icon: 'handshake', accent: "#A3245E", homeLabel: "Buying desk", quote: "I can't tell if the price I paid is fair, or which supplier is slipping.", proof: [{ big: "8–12%", label: "procurement savings" }, { big: "5 → 1", label: "day PO cycle" }],
  tagline: 'Know exactly what you pay and who delivers. Supplier scorecards, PO-to-invoice tracking and price benchmarking.',
  problem: 'No visibility into supplier performance & pricing', results: '8–12% savings on procurement | Reduce PO cycle from 5→1 days',
  features: ['Supplier scorecards', 'PO-to-invoice tracking', 'Price benchmarking', 'Supplier analytics'],
  entities: [purchaseOrders, vendors, benchmarks],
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

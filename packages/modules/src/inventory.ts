import type { Entity, ModuleDef } from '@tb/core'
import { daysBetween, todayISO } from '@tb/core'
import { f, N, id, A } from './h'
import { products, CATALOG, PERISHABLE } from './common'

const LOC = ['Mumbai WH', 'Delhi WH', 'Pune Plant']
const stockLevels: Entity = {
  key: 'stockLevels', label: 'Batch', plural: 'Batches & Expiry', icon: 'warehouse', description: 'Multi-location stock by batch, with expiry tracking and alerts.',
  titleField: 'batch', subtitleField: 'product', defaultSort: { key: 'expiry', dir: 'asc' },
  fields: [f.ref('product', 'Product', 'products', { required: true }), f.text('batch', 'Batch / lot #', { required: true }), f.sel('location', 'Location', LOC, { filter: true, required: true }), f.num('qty', 'Quantity', { required: true }), f.date('expiry', 'Expiry date', { hint: 'Leave blank for non-perishable' }), f.calc('expiryStatus', 'Expiry', 'select', { options: ['Valid', 'Expiring', 'Expired', 'No Expiry'], tabs: true })],
  compute: (b) => { if (!b.expiry) return { expiryStatus: 'No Expiry' }; const d = daysBetween(todayISO(), b.expiry); return { expiryStatus: d < 0 ? 'Expired' : d <= 45 ? 'Expiring' : 'Valid' } },
  seed: (r) => A(26).map((i) => ({ product: `products-${(i % N.products) + 1}`, batch: `B${r.int(2401, 2612)}-${String.fromCharCode(65 + (i % 6))}`, location: r.pick(LOC), qty: r.int(20, 600), expiry: PERISHABLE.has(CATALOG[i % N.products]?.[0]) ? r.day(r.int(-12, 200)) : '' })),
}

const movements: Entity = {
  key: 'stockMovements', label: 'Movement', plural: 'Stock Movements', icon: 'truck', description: 'Every inward, outward and transfer — fully traceable.',
  titleField: 'code', subtitleField: 'product', autoCode: { field: 'code', prefix: 'MOV-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' },
  fields: [f.code('code', 'Ref'), f.date('date', 'Date', { required: true }), f.ref('product', 'Product', 'products', { required: true }), f.sel('type', 'Type', ['Inbound', 'Outbound', 'Transfer', 'Adjustment'], { tabs: true, required: true }), f.num('qty', 'Quantity', { required: true }), f.sel('location', 'Location', LOC, { filter: true }), f.text('reference', 'Reference (PO / SO)'), f.text('by', 'Handled by')],
  seed: (r) => A(48).map(() => ({ date: r.day(-r.int(0, 170)), product: id('products', N.products, r), type: r.pick(['Inbound', 'Inbound', 'Outbound', 'Outbound', 'Outbound', 'Transfer', 'Adjustment']), qty: r.int(5, 300), location: r.pick(LOC), reference: `${r.pick(['PO', 'SO', 'TRF'])}-${r.int(1000, 9999)}`, by: r.pick(['Rohan Mehta', 'Imran Shaikh', 'Suresh Patel', 'Pooja Joshi']) })),
}

export const inventory: ModuleDef = {
  id: 'inventory', name: 'Inventory Management System', short: 'Inventory', icon: 'boxes', accent: "#1F5F99", homeLabel: "Stock room", quote: "Either we're out of the fast movers or cash is stuck in the slow ones.", proof: [{ big: "35–40%", label: "lower inventory cost" }, { big: "Zero", label: "stockouts on tracked items" }],
  tagline: 'End stockouts and overstocking. Multi-location visibility, auto-reorder points and expiry tracking.',
  problem: 'Stockouts & overstocking tying up capital', results: '35–40% cost reduction | Zero stockouts | 15–20% less wastage',
  features: ['Multi-location visibility', 'Auto-reorder points', 'Stock movement history', 'Expiry date tracking'],
  entities: [products, stockLevels, movements],
  dashboard: [
    { type: 'kpi', label: 'Stock value', entity: 'products', agg: 'sum', field: 'stockValue', format: 'money', icon: 'wallet', tone: 'blue', hint: 'At cost, all locations' },
    { type: 'kpi', label: 'Reorder alerts', entity: 'products', agg: 'count', where: (r) => r.status !== 'In Stock', icon: 'pkgx', tone: 'red', hint: 'Low or out of stock' },
    { type: 'kpi', label: 'Expiring in 45 days', entity: 'stockLevels', agg: 'count', where: (r) => r.expiryStatus === 'Expiring', icon: 'clock', tone: 'amber', hint: 'Sell or move first' },
    { type: 'kpi', label: 'Active SKUs', entity: 'products', agg: 'count', icon: 'package', tone: 'violet', hint: 'Across 3 locations' },
    { type: 'chart', kind: 'bar', title: 'Stock movement', subtitle: 'Units by type, last 6 months', entity: 'stockMovements', by: 'date', bucket: 'month', split: 'type', agg: 'sum', field: 'qty', span: 8 },
    { type: 'chart', kind: 'pie', title: 'Stock value by category', entity: 'products', by: 'category', agg: 'sum', field: 'stockValue', money: true, span: 4 },
    { type: 'list', title: 'Reorder now', subtitle: 'Auto-generated from reorder points', entity: 'products', where: (r) => r.status !== 'In Stock', sort: { key: 'stock', dir: 'asc' }, primary: 'name', secondary: 'sku', value: 'stock', badge: 'status', span: 6 },
    { type: 'list', title: 'Batches to watch', entity: 'stockLevels', where: (r) => r.expiryStatus === 'Expiring' || r.expiryStatus === 'Expired', sort: { key: 'expiry', dir: 'asc' }, primary: 'batch', secondary: 'product', value: 'expiry', badge: 'expiryStatus', span: 6 },
  ],
}

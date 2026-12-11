import type { Entity, ModuleDef, Row, Alert } from '@tb/core'
import { daysBetween, todayISO, getRows, fmtDate, moneyCompact } from '@tb/core'
import { f, N, id, A } from './h'
import { products, vendors, CATALOG, PERISHABLE } from './common'
import { purchaseOrders } from './procurement'

const LOC = ['Mumbai WH', 'Delhi WH', 'Pune Plant']
/** Catalogue items that have not sold in months in the sample data, so slow stock shows up. */
const SLOW = new Set([3, 9, 11, 15])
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
  // Each item moves at a believable pace: low items have a few days of cover, healthy ones weeks, and a few have not sold in months.
  seed: (r, get) => get('products').flatMap((p, i) => {
    const who = () => r.pick(['Rohan Mehta', 'Imran Shaikh', 'Suresh Patel', 'Pooja Joshi']), at = p.location || LOC[i % 3]
    if (SLOW.has(i)) return [
      { date: r.day(-r.int(140, 170)), product: p.id, type: 'Inbound', qty: r.int(150, 300), location: at, reference: `PO-${r.int(1000, 9999)}`, by: who() },
      { date: r.day(-r.int(100, 130)), product: p.id, type: 'Outbound', qty: r.int(10, 30), location: at, reference: `SO-${r.int(1000, 9999)}`, by: who() },
    ]
    const stock = +p.stock || 0, low = stock <= +p.reorderLevel
    const daily = stock <= 0 ? (+p.reorderLevel || 20) / 12 : stock / (low ? r.int(4, 12) : r.int(25, 80))
    const total = Math.max(6, Math.round(daily * 60)), n = r.int(3, 5)
    const outs = A(n).map((k) => ({ date: r.day(-r.int(k * 12, k * 12 + 11)), product: p.id, type: 'Outbound', qty: Math.max(1, Math.round(total / n)), location: at, reference: `SO-${r.int(1000, 9999)}`, by: who() }))
    const ins = [{ date: r.day(-r.int(20, 110)), product: p.id, type: 'Inbound', qty: Math.round(total * (0.7 + r.next() * 0.5)), location: at, reference: `PO-${r.int(1000, 9999)}`, by: who() }]
    const extra = i % 4 === 1 ? [{ date: r.day(-r.int(5, 50)), product: p.id, type: 'Transfer', qty: r.int(10, 60), location: LOC[(i + 1) % 3], reference: `TRF-${r.int(1000, 9999)}`, by: who() }] : []
    return [...outs, ...ins, ...extra]
  }),
}

const OPEN_PO = ['Draft', 'Approved', 'Ordered']
/** The open purchase order for a stock item, if any (linked by item, or by the item name at the start of the PO lines). */
export const openPOFor = (pos: Row[], p: Record<string, any>) => pos.find((o) => OPEN_PO.includes(o.status) && (o.product === p.id || String(o.items).toLowerCase().startsWith(String(p.name).toLowerCase())))
export type Pace = { daily: number; cover: number | null; lastOut: string | null }
/** How fast each item sells: units out a day over the last 60 days, days of cover, and when it last sold. */
export function paceMap(ps: Row[], mv: Row[]) {
  const m = new Map<string, Pace>(), t = todayISO()
  for (const p of ps) {
    const outs = mv.filter((x) => x.product === p.id && x.type === 'Outbound')
    const daily = outs.filter((x) => daysBetween(x.date, t) <= 60).reduce((a, x) => a + (+x.qty || 0), 0) / 60
    const lastOut = outs.reduce<string | null>((a, x) => (!a || x.date > a ? x.date : a), null)
    m.set(p.id, { daily, cover: daily > 0 ? Math.floor((+p.stock || 0) / daily) : null, lastOut })
  }
  return m
}
/** What needs the stock room today. Feeds the top-bar bell and the alerts panel on the stock room. */
export function inventoryAlerts(): Alert[] {
  const ps = getRows('products'), pos = getRows('purchaseOrders'), t = todayISO(), pace = paceMap(ps, getRows('stockMovements')), out: Alert[] = []
  for (const p of ps.filter((p) => p.status === 'Out of Stock' && !openPOFor(pos, p))) out.push({ id: `inv-out-${p.id}`, level: 'critical', title: `${p.name} is out of stock and nothing is on order`, detail: p.location, to: '/m/inventory#reorder' })
  for (const p of ps.filter((p) => p.status === 'Low Stock' && !openPOFor(pos, p))) { const c = pace.get(p.id)?.cover; if (c !== null && c !== undefined && c <= 7) out.push({ id: `inv-low-${p.id}`, level: 'warn', title: `${p.name} runs out in about ${c} day${c === 1 ? '' : 's'}`, detail: `${p.stock} left, reorder at ${p.reorderLevel}`, to: '/m/inventory#reorder' }) }
  for (const s of getRows('stockLevels').filter((s) => s.expiryStatus === 'Expired').slice(0, 3)) out.push({ id: `inv-exp-${s.id}`, level: 'critical', title: `Batch ${s.batch} of ${ps.find((p) => p.id === s.product)?.name ?? 'an item'} has expired`, detail: `expired ${fmtDate(s.expiry)}, move it out of saleable stock`, to: '/m/inventory/e/stockLevels' })
  for (const s of getRows('stockLevels').filter((s) => s.expiryStatus === 'Expiring').slice(0, 2)) out.push({ id: `inv-soon-${s.id}`, level: 'info', title: `Sell batch ${s.batch} first`, detail: ps.find((p) => p.id === s.product)?.name, due: s.expiry, to: '/m/inventory/e/stockLevels' })
  const slow = ps.filter((p) => +p.stock > 0 && (!pace.get(p.id)?.lastOut || daysBetween(pace.get(p.id)!.lastOut!, t) > 90))
  if (slow.length) out.push({ id: `inv-slow-${slow.length}`, level: 'info', title: `${moneyCompact(slow.reduce((a, p) => a + (+p.stockValue || 0), 0))} sits in stock that hasn’t sold in 90 days`, detail: `${slow.length} item${slow.length > 1 ? 's' : ''}`, to: '/m/inventory#slow' })
  return out
}

export const inventory: ModuleDef = {
  id: 'inventory', name: 'Inventory Management System', short: 'Inventory', icon: 'boxes', accent: "#1F5F99", homeLabel: "Stock room", quote: "Either we're out of the fast movers or cash is stuck in the slow ones.", proof: [{ big: "35–40%", label: "lower inventory cost" }, { big: "Zero", label: "stockouts on tracked items" }],
  tagline: 'End stockouts and cash stuck in slow stock. Reorder alerts that raise the purchase order, scan-to-update stock, multi-location and expiry tracking.',
  problem: 'Stockouts & overstocking tying up capital', results: '35–40% cost reduction | Zero stockouts | 15–20% less wastage',
  features: ['Reorder alerts that raise the PO', 'Scan or type a code to move stock', 'Slow and dead stock in rupees', 'Multi-location visibility', 'Batch & expiry tracking'],
  entities: [products, stockLevels, movements, purchaseOrders, vendors],
  alerts: inventoryAlerts,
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

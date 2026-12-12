import { createElement } from 'react'
import type { Entity, ModuleDef, Row, Alert } from '@tb/core'
import { daysBetween, todayISO, getRows, fmtDate, moneyCompact, refLabel } from '@tb/core'
import { LabelsPage } from './inventory-labels'
import { PickPage, CountPage } from './inventory-ops'
import { AnalysisPage } from './inventory-analysis'
import { AssemblyPage } from './inventory-assembly'
import { SummaryPage } from './inventory-summary'
import { f, N, id, A } from './h'
import { products, vendors, CATALOG, PERISHABLE } from './common'
import { purchaseOrders } from './procurement'
import { toSupplier } from './nudge'

export const LOC = ['Mumbai WH', 'Delhi WH', 'Pune Plant']
/** Catalogue items that have not sold in months in the sample data, so slow stock shows up. */
const SLOW = new Set([3, 9, 11, 15])
const stockLevels: Entity = {
  key: 'stockLevels', label: 'Batch', plural: 'Batches & Expiry', icon: 'warehouse', description: 'Multi-location stock by batch, with expiry tracking and alerts.',
  titleField: 'batch', subtitleField: 'product', defaultSort: { key: 'expiry', dir: 'asc' },
  fields: [f.ref('product', 'Product', 'products', { required: true }), f.text('batch', 'Batch / lot #', { required: true }), f.sel('location', 'Location', LOC, { filter: true, required: true }), f.text('bin', 'Bin', { hint: 'Aisle-rack-shelf, e.g. A-03-2. Pick lists walk the bins in this order.' }), f.num('qty', 'Quantity', { required: true }), f.date('expiry', 'Expiry date', { hint: 'Leave blank for non-perishable' }), f.calc('expiryStatus', 'Expiry', 'select', { options: ['Valid', 'Expiring', 'Expired', 'No Expiry'], tabs: true })],
  compute: (b) => { if (!b.expiry) return { expiryStatus: 'No Expiry' }; const d = daysBetween(todayISO(), b.expiry); return { expiryStatus: d < 0 ? 'Expired' : d <= 45 ? 'Expiring' : 'Valid' } },
  seed: (r) => A(26).map((i) => ({ product: `products-${(i % N.products) + 1}`, batch: `B${r.int(2401, 2612)}-${String.fromCharCode(65 + (i % 6))}`, location: r.pick(LOC), bin: `${'ABCD'[i % 4]}-${String(1 + ((i * 5) % 12)).padStart(2, '0')}-${1 + (i % 3)}`, qty: r.int(20, 600), expiry: PERISHABLE.has(CATALOG[i % N.products]?.[0]) ? r.day(r.int(-12, 200)) : '' })),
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

export type LocStock = { at: Record<string, number>; transit: number }
/** Where each item's units sit. Its primary location holds what hasn't been moved; a received transfer adds to the other end; units in transit sit nowhere yet.
 *  Picks and stock counts at another site (movements marked `site`) already changed the item's total, so they are moved from the primary location to that site. */
export function locationStock(ps: Row[], trf: Row[], mv: Row[] = []) {
  const m = new Map<string, LocStock>()
  for (const p of ps) { const at: Record<string, number> = Object.fromEntries(LOC.map((l) => [l, 0])); at[p.location || LOC[0]] = +p.stock || 0; m.set(p.id, { at, transit: 0 }) }
  for (const t of trf) {
    const s = m.get(t.product), q = +t.qty || 0
    if (!s || (t.status !== 'In transit' && t.status !== 'Received')) continue
    s.at[t.from] = (s.at[t.from] ?? 0) - q
    if (t.status === 'In transit') s.transit += q
    else s.at[t.to] = (s.at[t.to] ?? 0) + q
  }
  for (const x of mv) {
    const s = m.get(x.product), p = s && ps.find((y) => y.id === x.product), home = p?.location || LOC[0]
    if (!s || !x.site || x.location === home) continue
    const d = x.type === 'Outbound' ? -(+x.qty || 0) : x.type === 'Adjustment' ? +x.qty || 0 : 0
    s.at[x.location] = (s.at[x.location] ?? 0) + d; s.at[home] = (s.at[home] ?? 0) - d
  }
  return m
}
/** Units of an item on hand at one location right now. */
const onHand = (product: string, loc: string) => locationStock(getRows('products'), getRows('transfers'), getRows('stockMovements')).get(product)?.at[loc] ?? 0

const transfers: Entity = {
  key: 'transfers', label: 'Transfer', plural: 'Transfer Orders', icon: 'truck', description: 'Move stock between locations: raise, dispatch, track in transit and receive.',
  titleField: 'code', subtitleField: 'product', autoCode: { field: 'code', prefix: 'TRF-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' },
  fields: [
    f.code('code', 'Transfer #'), f.date('date', 'Raised on', { required: true }), f.ref('product', 'Product', 'products', { required: true }),
    f.sel('from', 'From', LOC, { required: true, filter: true }), f.sel('to', 'To', LOC, { required: true, filter: true }), f.num('qty', 'Quantity', { required: true }),
    f.sel('status', 'Status', ['Draft', 'In transit', 'Received', 'Cancelled'], { tabs: true, hideInForm: true }),
    f.date('dispatched', 'Dispatched', { hideInForm: true, hideInTable: true }), f.date('received', 'Received', { hideInForm: true }),
    f.text('by', 'Raised by', { hideInTable: true }), f.area('note', 'Note'),
  ],
  compute: (t) => ({ status: t.status || 'Draft' }),
  stats: [{ label: 'In transit', agg: 'count', where: (r) => r.status === 'In transit' }, { label: 'Waiting to go', agg: 'count', where: (r) => r.status === 'Draft' }, { label: 'Received', agg: 'count', where: (r) => r.status === 'Received' }],
  actions: [
    { label: 'Dispatch', icon: 'truck', tone: 'blue', verb: 'dispatched', toast: 'Dispatched. The units now show as in transit.', when: (r) => r.status === 'Draft',
      form: {
        title: (r) => `Dispatch ${r.code} to ${r.to}`, submit: 'Dispatch',
        note: (r) => `${onHand(r.product, r.from)} ${refLabel('products', r.product)} on hand at ${r.from}. The units leave ${r.from} now and reach ${r.to} when someone there marks them received.`,
        fields: [{ key: 'qty', label: 'Quantity going', type: 'number' }, { key: 'date', label: 'Dispatched on', type: 'date' }],
        defaults: (r) => ({ qty: r.qty, date: todayISO() }),
        validate: (x, r) => r.from === r.to ? 'From and To are the same place. Edit the transfer first.' : !(+x.qty > 0) ? 'Enter how many units are going.' : +x.qty > onHand(r.product, r.from) ? `Only ${onHand(r.product, r.from)} on hand at ${r.from}.` : null,
      },
      run: (r, ctx, x) => ctx.save('stockMovements', { date: x.date || todayISO(), product: r.product, type: 'Transfer', qty: +x.qty, location: r.from, reference: `${r.code} out to ${r.to}` }),
      patch: (_r, x) => ({ status: 'In transit', qty: +x.qty, dispatched: x.date || todayISO() }) },
    { label: 'Receive', icon: 'check', tone: 'green', verb: 'received', toast: 'Received. Stock at the destination is updated.', when: (r) => r.status === 'In transit',
      form: { title: (r) => `Receive ${r.code} at ${r.to}`, submit: 'Mark received', note: (r) => `${r.qty} ${refLabel('products', r.product)} sent from ${r.from}${r.dispatched ? ` on ${fmtDate(r.dispatched)}` : ''}.`, fields: [{ key: 'date', label: 'Received on', type: 'date' }], defaults: () => ({ date: todayISO() }) },
      run: (r, ctx, x) => ctx.save('stockMovements', { date: x.date || todayISO(), product: r.product, type: 'Transfer', qty: +r.qty, location: r.to, reference: `${r.code} in from ${r.from}` }),
      patch: (_r, x) => ({ status: 'Received', received: x.date || todayISO() }) },
    { label: 'Cancel', tone: 'red', verb: 'cancelled', toast: 'Transfer cancelled', when: (r) => r.status === 'Draft', patch: () => ({ status: 'Cancelled' }) },
  ],
  // A few moves between sites: some done, two on the road, one waiting to go.
  seed: (r, get) => get('products').filter((p) => +p.stock >= 40).slice(0, 6).map((p, i) => {
    const from = p.location || LOC[0], to = LOC[(LOC.indexOf(from) + 1 + (i % 2)) % 3], qty = Math.max(5, Math.round((+p.stock || 0) * (0.1 + r.next() * 0.15)))
    const status = i < 3 ? 'Received' : i < 5 ? 'In transit' : 'Draft', made = -r.int(i < 3 ? 15 : 2, i < 3 ? 40 : i === 3 ? 9 : 4)
    return { date: r.day(made), product: p.id, from, to, qty, status, dispatched: status === 'Draft' ? '' : r.day(made + 1), received: status === 'Received' ? r.day(made + r.int(2, 4)) : '', by: r.pick(['Rohan Mehta', 'Imran Shaikh', 'Pooja Joshi']) }
  }),
}

const pickLists: Entity = {
  key: 'pickLists', label: 'Pick list', plural: 'Pick Lists', icon: 'list', description: 'Orders picked from the shelves: which bins and batches each item came from.',
  titleField: 'code', subtitleField: 'forWhom', autoCode: { field: 'code', prefix: 'PK-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' }, printable: true,
  perms: { owner: ['view'], manager: ['view'], staff: ['view'], viewer: ['view'] },
  fields: [f.code('code', 'Pick #'), f.date('date', 'Picked on'), f.sel('location', 'Location', LOC, { filter: true }), f.text('forWhom', 'For (customer or order)'), f.area('route', 'Picked from'), f.num('units', 'Units'), f.text('by', 'Picked by'), f.sel('status', 'Status', ['Picked'], { tabs: true, hideInForm: true })],
  seed: () => [],
}

const CARRIERS = ['Delhivery', 'Blue Dart', 'DTDC', 'India Post', 'Own vehicle', 'Other courier']
/** Picked goods packed and sent: carrier, tracking and whether they arrived. */
const shipments: Entity = {
  key: 'shipments', label: 'Shipment', plural: 'Shipments', icon: 'send', description: 'Pack picked orders, send them with a carrier and track them to delivery.',
  titleField: 'code', subtitleField: 'forWhom', autoCode: { field: 'code', prefix: 'SHP-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' }, printable: true,
  fields: [
    f.code('code', 'Shipment #'), f.date('date', 'Packed on', { required: true }), f.text('forWhom', 'Ship to (customer or order)', { required: true }), f.text('pick', 'Pick list', { hideInTable: true }),
    f.sel('location', 'From', LOC, { filter: true }), f.num('packages', 'Packages'), f.num('weight', 'Weight (kg)', { hideInTable: true }),
    f.sel('carrier', 'Carrier', CARRIERS, { filter: true }), f.text('tracking', 'Tracking number'),
    f.sel('status', 'Status', ['Packed', 'Shipped', 'Delivered', 'Returned'], { tabs: true, hideInForm: true }),
    f.date('shipped', 'Shipped on', { hideInForm: true }), f.date('delivered', 'Delivered on', { hideInForm: true, hideInTable: true }), f.area('note', 'Note'),
  ],
  compute: (r) => ({ status: r.status || 'Packed' }),
  stats: [{ label: 'Waiting to ship', agg: 'count', where: (r) => r.status === 'Packed' }, { label: 'On the way', agg: 'count', where: (r) => r.status === 'Shipped' }, { label: 'Delivered', agg: 'count', where: (r) => r.status === 'Delivered' }],
  actions: [
    { label: 'Ship', icon: 'send', tone: 'blue', verb: 'shipped', toast: 'Shipped. Mark it delivered when it arrives.', when: (r) => r.status === 'Packed',
      form: { title: (r) => `Ship ${r.code} to ${r.forWhom}`, submit: 'Mark shipped',
        fields: [{ key: 'carrier', label: 'Carrier', type: 'select', options: CARRIERS }, { key: 'tracking', label: 'Tracking number', type: 'text' }, { key: 'date', label: 'Shipped on', type: 'date' }],
        defaults: (r) => ({ carrier: r.carrier || CARRIERS[0], tracking: r.tracking || '', date: todayISO() }),
        validate: (x) => (!x.carrier ? 'Pick a carrier.' : x.carrier !== 'Own vehicle' && !String(x.tracking ?? '').trim() ? 'Enter the tracking number from the carrier.' : null) },
      patch: (_r, x) => ({ status: 'Shipped', carrier: x.carrier, tracking: String(x.tracking ?? '').trim(), shipped: x.date || todayISO() }) },
    { label: 'Delivered', icon: 'check', tone: 'green', verb: 'delivered', toast: 'Marked delivered', when: (r) => r.status === 'Shipped',
      form: { title: (r) => `Delivered to ${r.forWhom}?`, submit: 'Mark delivered', fields: [{ key: 'date', label: 'Delivered on', type: 'date' }], defaults: () => ({ date: todayISO() }) },
      patch: (_r, x) => ({ status: 'Delivered', delivered: x.date || todayISO() }) },
    { label: 'Came back', tone: 'red', verb: 'returned', toast: 'Marked returned. Count the goods back in with a stock count.', when: (r) => r.status === 'Shipped', patch: () => ({ status: 'Returned' }) },
  ],
  // A week of dispatches: two still to go, two on the road (one late), the rest delivered.
  seed: (r) => A(7).map((i) => {
    const status = i < 2 ? 'Packed' : i < 4 ? 'Shipped' : 'Delivered', packed = -(i < 2 ? i : i === 3 ? 10 : r.int(2, 14)), carrier = r.pick(CARRIERS.slice(0, 4))
    return { date: r.day(packed), forWhom: ['Apex Builders', 'Sharma Electricals', 'Kiran Traders', 'Metro Facilities', 'Orbit Engineering', 'Vardhman Textiles', 'Shree Packaging'][i], location: LOC[i % 3], packages: r.int(1, 6), weight: r.int(4, 80),
      carrier: status === 'Packed' ? '' : carrier, tracking: status === 'Packed' ? '' : `${carrier.slice(0, 2).toUpperCase()}${r.int(10000000, 99999999)}`, status, shipped: status === 'Packed' ? '' : r.day(packed + 1), delivered: status === 'Delivered' ? r.day(packed + r.int(2, 4)) : '' }
  }),
}

/** A kit or assembled item: the finished product and the parts one unit takes. Edited on the assembly page. */
const boms: Entity = {
  key: 'boms', label: 'Kit recipe', plural: 'Kit Recipes', icon: 'layers', description: 'What goes into one unit of a kit or assembled item.',
  titleField: 'code', subtitleField: 'product', autoCode: { field: 'code', prefix: 'BOM-', pad: 3 },
  perms: { owner: ['view', 'delete'], manager: ['view', 'delete'], staff: ['view'], viewer: ['view'] },
  fields: [f.code('code', 'Recipe #'), f.ref('product', 'Builds', 'products', { required: true }), f.num('partCount', 'Parts', { hideInForm: true }), f.area('note', 'Note')],
  compute: (b) => ({ partCount: Array.isArray(b.parts) ? b.parts.length : 0 }),
  // LED panels are assembled from wire, bolts and a box; aluminium profiles are packed in boxes with tape.
  seed: () => [
    { product: 'products-11', parts: [{ product: 'products-10', qty: 2 }, { product: 'products-9', qty: 4 }, { product: 'products-3', qty: 1 }], note: 'Assembled at Pune Plant' },
    { product: 'products-12', parts: [{ product: 'products-3', qty: 1 }, { product: 'products-6', qty: 2 }], note: 'Packing for dispatch' },
  ],
}

/** Each time a kit was built: how many, where, and the parts it used. */
const builds: Entity = {
  key: 'builds', label: 'Build', plural: 'Assembly Builds', icon: 'factory', description: 'Kits and assemblies built, and the parts they used.',
  titleField: 'code', subtitleField: 'product', autoCode: { field: 'code', prefix: 'ASM-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' }, printable: true,
  perms: { owner: ['view'], manager: ['view'], staff: ['view'], viewer: ['view'] },
  fields: [f.code('code', 'Build #'), f.date('date', 'Built on'), f.ref('product', 'Item built', 'products'), f.num('qty', 'Units'), f.sel('location', 'Location', LOC, { filter: true }), f.area('used', 'Parts used'), f.money('cost', 'Parts cost'), f.text('by', 'Built by')],
  seed: () => [],
}

/** The date `months` after an ISO date, or '' when there is no date. */
const plusMonths = (d: string, months: number) => { if (!d || !(months > 0)) return ''; const x = new Date(d + 'T00:00:00'); x.setMonth(x.getMonth() + months); return x.toISOString().slice(0, 10) }

/** One physical unit by its serial number: where it is, who bought it and until when its warranty runs. */
const serials: Entity = {
  key: 'serials', label: 'Serial number', plural: 'Serial Numbers', icon: 'list', description: 'Track each unit by serial: in stock, sold to whom, warranty and returns.',
  titleField: 'serial', subtitleField: 'product', defaultSort: { key: 'received', dir: 'desc' },
  fields: [
    f.text('serial', 'Serial number', { required: true }), f.ref('product', 'Item', 'products', { required: true, filter: true }), f.sel('location', 'Location', LOC, { filter: true }),
    f.sel('status', 'Status', ['In stock', 'Sold', 'Returned', 'Scrapped'], { tabs: true, hideInForm: true }), f.date('received', 'Received on'),
    f.text('soldTo', 'Sold to', { hideInForm: true }), f.date('soldOn', 'Sold on', { hideInForm: true }), f.num('warrantyMonths', 'Warranty (months)', { hideInTable: true }),
    f.calc('warrantyTill', 'Warranty until', 'date'), f.area('note', 'Note'),
  ],
  compute: (r) => ({ status: r.status || 'In stock', warrantyTill: plusMonths(r.soldOn, +r.warrantyMonths || 0) }),
  stats: [{ label: 'In stock', agg: 'count', where: (r) => r.status === 'In stock' }, { label: 'Sold', agg: 'count', where: (r) => r.status === 'Sold' }, { label: 'Under warranty', agg: 'count', where: (r) => r.status === 'Sold' && !!r.warrantyTill && r.warrantyTill >= todayISO() }, { label: 'Returned', agg: 'count', where: (r) => r.status === 'Returned' }],
  actions: [
    { label: 'Mark sold', icon: 'cart', tone: 'blue', verb: 'sold', toast: 'Marked sold. The warranty starts today.', when: (r) => r.status === 'In stock' || r.status === 'Returned',
      form: { title: (r) => `Sell ${r.serial}`, submit: 'Mark sold', fields: [{ key: 'soldTo', label: 'Sold to', type: 'text' }, { key: 'soldOn', label: 'Sold on', type: 'date' }, { key: 'warrantyMonths', label: 'Warranty (months)', type: 'number' }],
        defaults: (r) => ({ soldOn: todayISO(), warrantyMonths: r.warrantyMonths || 12 }), validate: (x) => (!String(x.soldTo ?? '').trim() ? 'Enter who bought it.' : null) },
      patch: (_r, x) => ({ status: 'Sold', soldTo: String(x.soldTo).trim(), soldOn: x.soldOn || todayISO(), warrantyMonths: +x.warrantyMonths || 0 }) },
    { label: 'Take back', icon: 'history', verb: 'returned', toast: 'Marked returned', when: (r) => r.status === 'Sold',
      form: { title: (r) => `Take back ${r.serial} from ${r.soldTo}`, submit: 'Mark returned', note: (r) => (r.warrantyTill ? (r.warrantyTill >= todayISO() ? `Under warranty until ${fmtDate(r.warrantyTill)}.` : `Warranty ended ${fmtDate(r.warrantyTill)}.`) : 'No warranty recorded.'), fields: [{ key: 'note', label: 'Why it came back', type: 'textarea' }], defaults: () => ({}) },
      patch: (r, x) => ({ status: 'Returned', note: [r.note, x.note && `Returned ${fmtDate(todayISO())}: ${x.note}`].filter(Boolean).join('\n') }) },
    { label: 'Back on the shelf', icon: 'check', tone: 'green', verb: 'restocked', toast: 'Back in stock', when: (r) => r.status === 'Returned', patch: () => ({ status: 'In stock', soldTo: '', soldOn: '' }) },
    { label: 'Scrap', tone: 'red', verb: 'scrapped', toast: 'Marked scrapped', when: (r) => r.status === 'Returned' || r.status === 'In stock', patch: () => ({ status: 'Scrapped' }) },
  ],
  // LED panels and bearings carry serials: some on the shelf, some sold under warranty, one back for repair.
  seed: (r) => [['products-11', 'LED18'], ['products-7', 'BRG6205']].flatMap(([product, pre], k) => A(k ? 6 : 9).map((i) => {
    const status = i < 4 ? 'In stock' : i === 4 + k ? 'Returned' : 'Sold', got = -r.int(30, 200), sold = status === 'In stock' ? '' : r.day(Math.min(-2, got + r.int(5, 60)))
    return { serial: `${pre}-${2400 + r.int(1, 12)}-${String(1001 + i * 7 + k * 3)}`, product, location: LOC[(k + i) % 2], status, received: r.day(got), soldTo: sold ? r.pick(['Apex Builders', 'Sharma Electricals', 'Kiran Traders', 'Metro Facilities', 'Orbit Engineering']) : '', soldOn: sold, warrantyMonths: k ? 6 : 12, note: status === 'Returned' ? 'Flickers after an hour, sent for check' : '' }
  })),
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
/** The supplier who last supplied an item, from its purchase orders, so a reorder can be asked for. */
function lastSupplier(pos: Row[], p: Row) {
  const mine = pos.filter((o) => o.supplier && (o.product === p.id || String(o.items).toLowerCase().startsWith(String(p.name).toLowerCase()))).sort((a, b) => String(b.date).localeCompare(String(a.date)))
  return mine[0]?.supplier as string | undefined
}
const reorderNudge = (pos: Row[], p: Row) => toSupplier(lastSupplier(pos, p), `Purchase requirement: ${p.name}`, `We need to reorder ${p.name}${p.sku ? ` (${p.sku})` : ''}. Please confirm your current price, the quantity you can supply and the earliest delivery date.`, `${p.name}: ${+p.stock || 0} left`)

export function inventoryAlerts(): Alert[] {
  const ps = getRows('products'), pos = getRows('purchaseOrders'), t = todayISO(), pace = paceMap(ps, getRows('stockMovements')), out: Alert[] = []
  for (const p of ps.filter((p) => p.status === 'Out of Stock' && !openPOFor(pos, p))) out.push({ id: `inv-out-${p.id}`, level: 'critical', title: `${p.name} is out of stock and nothing is on order`, detail: p.location, nudge: reorderNudge(pos, p), to: '/m/inventory#reorder' })
  for (const p of ps.filter((p) => p.status === 'Low Stock' && !openPOFor(pos, p))) { const c = pace.get(p.id)?.cover; if (c !== null && c !== undefined && c <= 7) out.push({ id: `inv-low-${p.id}`, level: 'warn', title: `${p.name} runs out in about ${c} day${c === 1 ? '' : 's'}`, detail: `${p.stock} left, reorder at ${p.reorderLevel}`, nudge: reorderNudge(pos, p), to: '/m/inventory#reorder' }) }
  for (const s of getRows('stockLevels').filter((s) => s.expiryStatus === 'Expired').slice(0, 3)) out.push({ id: `inv-exp-${s.id}`, level: 'critical', title: `Batch ${s.batch} of ${ps.find((p) => p.id === s.product)?.name ?? 'an item'} has expired`, detail: `expired ${fmtDate(s.expiry)}, move it out of saleable stock`, to: '/m/inventory/e/stockLevels' })
  for (const s of getRows('stockLevels').filter((s) => s.expiryStatus === 'Expiring').slice(0, 2)) out.push({ id: `inv-soon-${s.id}`, level: 'info', title: `Sell batch ${s.batch} first`, detail: ps.find((p) => p.id === s.product)?.name, due: s.expiry, to: '/m/inventory/e/stockLevels' })
  for (const x of getRows('transfers').filter((x) => x.status === 'In transit' && x.dispatched && daysBetween(x.dispatched, t) > 5)) out.push({ id: `inv-trf-${x.id}`, level: 'warn', title: `${x.code} has been on the road ${daysBetween(x.dispatched, t)} days`, detail: `${x.qty} ${ps.find((p) => p.id === x.product)?.name ?? ''}, ${x.from} to ${x.to}. Check with ${x.to}.`, to: '/m/inventory/e/transfers' })
  for (const x of getRows('shipments').filter((x) => x.status === 'Shipped' && x.shipped && daysBetween(x.shipped, t) > 7)) out.push({ id: `inv-shp-${x.id}`, level: 'warn', title: `${x.code} to ${x.forWhom} is not delivered after ${daysBetween(x.shipped, t)} days`, detail: `${x.carrier}${x.tracking ? `, tracking ${x.tracking}` : ''}. Check with the carrier.`, to: '/m/inventory/e/shipments' })
  const slow = ps.filter((p) => +p.stock > 0 && (!pace.get(p.id)?.lastOut || daysBetween(pace.get(p.id)!.lastOut!, t) > 90))
  if (slow.length) out.push({ id: `inv-slow-${slow.length}`, level: 'info', title: `${moneyCompact(slow.reduce((a, p) => a + (+p.stockValue || 0), 0))} sits in stock that hasn’t sold in 90 days`, detail: `${slow.length} item${slow.length > 1 ? 's' : ''}`, to: '/m/inventory#slow' })
  return out
}

export const inventory: ModuleDef = {
  id: 'inventory', name: 'Inventory Management System', short: 'Inventory', icon: 'boxes', accent: "#1F5F99", homeLabel: "Stock room", quote: "Either we're out of the fast movers or cash is stuck in the slow ones.", proof: [{ big: "35–40%", label: "lower inventory cost" }, { big: "Zero", label: "stockouts on tracked items" }],
  tagline: 'End stockouts and cash stuck in slow stock. Reorder alerts that raise the purchase order, scan-to-update stock, multi-location and expiry tracking.',
  problem: 'Stockouts & overstocking tying up capital', results: '35–40% cost reduction | Zero stockouts | 15–20% less wastage',
  features: ['Reorder alerts that raise the PO', 'Scan or type a code to move stock', 'Pick lists by bin, oldest expiry first', 'Pack and ship with carrier tracking', 'Stock counts that post the difference', 'Print barcode labels', 'Transfers between locations', 'Slow and dead stock in rupees', 'ABC classes and stock ageing', 'Kits and assemblies from parts', 'Serial numbers with warranty and returns', 'Stock summary by period, opening to closing', 'Batch & expiry tracking'],
  entities: [products, stockLevels, serials, transfers, pickLists, shipments, boms, builds, movements, purchaseOrders, vendors],
  pages: [{ path: 'pick', label: 'Pick an order', icon: 'cart', element: createElement(PickPage) }, { path: 'count', label: 'Stock count', icon: 'check', element: createElement(CountPage) }, { path: 'labels', label: 'Barcode labels', icon: 'list', element: createElement(LabelsPage) }, { path: 'abc', label: 'ABC and ageing', icon: 'chart', element: createElement(AnalysisPage) }, { path: 'assemble', label: 'Kits and assembly', icon: 'layers', element: createElement(AssemblyPage) }, { path: 'summary', label: 'Stock summary', icon: 'sheet', element: createElement(SummaryPage) }],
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

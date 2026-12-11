import type { Entity, ExportDef, Line, ModuleDef, Row, Alert } from '@tb/core'
import { todayISO, daysBetween, money, getRows, getEntity, saveRow, gstTotals, fmtDate, num, SELLER } from '@tb/core'
import { f, N, id, A } from './h'
import { vendors, products, CATALOG } from './common'

const PO_STATUS = ['Draft', 'Approved', 'Ordered', 'Received', 'Invoiced', 'Paid', 'Cancelled']
/** Orders at or above this value need the owner's approval, not a manager's. */
export const OWNER_LIMIT = 100000
/** A bill may differ from the PO and the goods received by this share before it is held. */
const TOLERANCE = 0.02
export const TERMS = ['Advance', '15 days', '30 days', '45 days', '60 days']
const termDays = (t?: string) => (t === 'Advance' ? 0 : parseInt(String(t ?? '30'), 10) || 30)
const PAY_MODES = ['NEFT', 'RTGS', 'UPI', 'Cheque', 'Cash']

export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
export const vendorOf = (vid: string) => getRows('vendors').find((v) => v.id === vid)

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
/** A bill that is entered, checked and waiting to be paid. */
export const isPayable = (p: Row) => p.status === 'Invoiced' && !isHeld(p)
/** Days until the bill falls due (negative when overdue). */
export const dueIn = (p: Record<string, any>) => (p.dueOn ? daysBetween(todayISO(), p.dueOn) : 0)

/**
 * The PO's GST lines. An order saved with a single value (for example one raised from a reorder alert)
 * is read as one line, priced from the linked stock item when there is one.
 */
export function poLines(p: Record<string, any>): Line[] {
  if (Array.isArray(p.lines) && p.lines.length) return p.lines
  if (!(+p.amount > 0)) return []
  const prod = p.product ? getRows('products').find((x) => x.id === p.product) : undefined
  const cost = +prod?.cost || 0
  if (prod && cost > 0) return [{ item: prod.name, product: prod.id, hsn: prod.hsn ?? '', unit: prod.unit, qty: Math.round((+p.amount / cost) * 100) / 100, rate: cost, gstRate: +prod.gstRate || 18 }]
  return [{ item: String(p.items || 'Goods'), hsn: '', qty: 1, rate: +p.amount, gstRate: 18 }]
}
/** "Cotton Yarn 40s × 2,000 Kg, +1 more": starts with the first item's name so stock items find their open order. */
export const itemsOf = (ls: Line[]) => ls.length ? `${ls[0].item} × ${num(ls[0].qty)}${ls[0].unit ? ` ${ls[0].unit}` : ''}${ls.length > 1 ? `, +${ls.length - 1} more` : ''}` : ''

/** The message that goes with a PO to the supplier, opened in the owner's own WhatsApp or mail. Nothing is sent from here. */
export function poMessage(p: Row): { subject: string; body: string } {
  const v = vendorOf(p.supplier), ls = poLines(p)
  const body = `Dear ${v?.contact || v?.name || 'Sir/Madam'},\n\nPlease supply the following against our purchase order ${p.number} dated ${fmtDate(p.date)}:\n${ls.map((l) => `- ${l.item} (HSN ${l.hsn || 'to confirm'}): ${num(l.qty)}${l.unit ? ` ${l.unit}` : ''} at ${money(l.rate)} + ${l.gstRate}% GST`).join('\n')}\n\nOrder value ${money(+p.total || +p.amount)} including GST. Please deliver by ${p.expected ? fmtDate(p.expected) : 'the agreed date'} to ${SELLER.address}. Payment terms: ${p.terms || v?.terms || '30 days'}.\n\nKindly confirm, and quote ${p.number} on your invoice and delivery challan.\n\nPurchase team, ${SELLER.name} (GSTIN ${SELLER.gstin})`
  return { subject: `Purchase order ${p.number} from ${SELLER.name}`, body }
}

/** The message that asks a supplier for a price on a purchase request. */
export function rfqMessage(q: Row, vid: string): { subject: string; body: string } {
  const v = vendorOf(vid)
  const body = `Dear ${v?.contact || v?.name || 'Sir/Madam'},\n\nPlease quote your best rate for:\n- ${q.item}: ${num(q.qty)}${q.unit ? ` ${q.unit}` : ''}\n\nNeeded by ${q.neededBy ? fmtDate(q.neededBy) : 'soon'}. Please include delivery time, payment terms and GST.\n\nReference ${q.number}.\n\nPurchase team, ${SELLER.name}`
  return { subject: `Request for quotation ${q.number}: ${q.item}`, body }
}

/** Purchase register for the month's supplier bills: the input-tax figures an accountant checks against GSTR-2B. */
const purchaseRegister: ExportDef = {
  label: 'Purchase register with GST input credit (CSV)',
  hint: 'One row per supplier bill entered this month, with taxable value and CGST, SGST or IGST. Match it against GSTR-2B on the GST portal before you claim input credit.',
  month: (r) => (r.billDate ? String(r.billDate).slice(0, 7) : undefined),
  build: (rows, m) => {
    const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const out = [['Bill date', 'Supplier', 'Supplier GSTIN', 'Supplier invoice no.', 'PO', 'Taxable value', 'CGST', 'SGST', 'IGST', 'Bill total', 'Status'].map(q).join(',')]
    for (const p of [...rows].filter((r) => ['Invoiced', 'Paid'].includes(r.status)).sort((a, b) => String(a.billDate).localeCompare(String(b.billDate)))) {
      const v = vendorOf(p.supplier), ratio = +p.amount ? (+p.billAmount || 0) / +p.amount : 0
      out.push([fmtDate(p.billDate), v?.name, v?.gstin, p.billNo, p.number, Math.round(+p.billAmount || 0), Math.round((+p.cgst || 0) * ratio), Math.round((+p.sgst || 0) * ratio), Math.round((+p.igst || 0) * ratio), Math.round(+p.billTotal || 0), isHeld(p) ? 'On hold' : p.status].map(q).join(','))
    }
    return { name: `Purchase_register_${m}.csv`, text: out.join('\n') + '\n' }
  },
}

export const purchaseOrders: Entity = {
  key: 'purchaseOrders', label: 'Purchase order', plural: 'Purchase Orders', icon: 'cart', printable: true, description: 'Every order from request to payment, with GST line items, the goods received and the supplier bill checked against the PO.',
  titleField: 'number', subtitleField: 'supplier', autoCode: { field: 'number', prefix: 'PO-', pad: 4 }, kanban: 'status', defaultSort: { key: 'date', dir: 'desc' },
  exports: [purchaseRegister],
  actions: [
    { label: 'Approve', icon: 'check', tone: 'green', toast: 'Approved: ready to send to the supplier', when: (r) => r.status === 'Draft', patch: () => ({ status: 'Approved' }) },
    { label: 'Mark sent to supplier', icon: 'zap', tone: 'blue', toast: 'Marked as ordered', when: (r) => r.status === 'Approved', patch: () => ({ status: 'Ordered', orderedOn: todayISO() }) },
    { label: 'Receive goods (GRN)', icon: 'truck', tone: 'blue', toast: 'Goods receipt saved', when: (r) => r.status === 'Ordered',
      form: {
        title: (r) => `Goods received against ${r.number}`, submit: 'Save goods receipt',
        note: (r) => `Ordered: ${money(r.amount)} before GST. If only part of the order came, enter the value of what arrived. The bill is then checked against it, and you can raise a backorder for the rest.`,
        fields: [{ key: 'receivedValue', label: 'Value of goods received (₹, before GST)', type: 'money' }, { key: 'receivedOn', label: 'Received on', type: 'date' }],
        defaults: (r) => ({ receivedValue: r.amount, receivedOn: todayISO() }),
        validate: (x, r) => !(+x.receivedValue > 0) ? 'Enter the value of what arrived.' : +x.receivedValue > +r.amount * 1.02 ? 'That is more than was ordered. Check the delivery note.' : !x.receivedOn ? 'Pick the date it arrived.' : null,
      },
      patch: (_r, x) => ({ status: 'Received', receivedValue: +x.receivedValue, receivedOn: x.receivedOn }) },
    { label: 'Raise backorder for the rest', icon: 'cart', tone: 'blue', toast: 'Backorder raised for what didn’t arrive', verb: 'raised a backorder from',
      when: (r) => ['Received', 'Invoiced', 'Paid'].includes(r.status) && !r.backorder && (+r.receivedValue || 0) < (+r.amount || 0) * (1 - TOLERANCE),
      run: (r, ctx) => { ctx.save('purchaseOrders', backorderOf(r)); ctx.save('purchaseOrders', { ...r, backorder: true }) } },
    { label: 'Enter supplier bill', icon: 'receipt', tone: 'blue', toast: 'Bill saved and checked against the PO and goods received', when: (r) => r.status === 'Received',
      form: {
        title: (r) => `Supplier bill for ${r.number}`, submit: 'Save and check bill',
        note: (r) => `PO ${money(r.amount)}, goods received ${money(r.receivedValue || r.amount)}, both before GST. A bill more than 2% above either is held for you to check. Payment terms: ${r.terms || '30 days'}.`,
        fields: [{ key: 'billNo', label: 'Supplier invoice no.', type: 'text' }, { key: 'billDate', label: 'Bill date', type: 'date' }, { key: 'billAmount', label: 'Bill amount before GST (₹)', type: 'money' }],
        defaults: (r) => ({ billAmount: r.receivedValue || r.amount, billDate: todayISO() }),
        validate: (x) => !String(x.billNo ?? '').trim() ? 'Add the supplier invoice number.' : !x.billDate ? 'Pick the bill date.' : !(+x.billAmount > 0) ? 'Enter the bill amount.' : null,
      },
      patch: (_r, x) => ({ status: 'Invoiced', billNo: x.billNo, billDate: x.billDate, billAmount: +x.billAmount }) },
    { label: 'Record payment', icon: 'cash', tone: 'green', toast: 'Payment recorded', verb: 'recorded a payment on', when: (r) => r.status === 'Invoiced' && !isHeld(r), form: payForm(false), patch: (_r, x) => paidPatch(x) },
    { label: 'Pay despite mismatch', icon: 'cash', tone: 'slate', toast: 'Paid despite the mismatch: noted in the activity log', verb: 'paid despite a bill mismatch on', when: (r) => isHeld(r), form: payForm(true), patch: (_r, x) => paidPatch(x) },
    { label: 'Cancel PO', icon: 'flag', tone: 'red', when: (r) => ['Draft', 'Approved', 'Ordered'].includes(r.status), patch: () => ({ status: 'Cancelled' }) },
  ],
  fields: [
    f.code('number', 'PO #'), f.ref('supplier', 'Supplier', 'vendors', { required: true }), f.calc('items', 'Items', 'text'),
    { key: 'lines', label: 'Items', type: 'lines', required: true, hideInTable: true, party: { field: 'supplier', entity: 'vendors', label: 'Supplier' }, rateField: 'cost' },
    f.ref('product', 'Stock item', 'products', { hideInTable: true, hideInForm: true }),
    f.text('requestedBy', 'Requested by', { hideInTable: true }),
    f.date('date', 'PO date', { required: true }), f.date('expected', 'Expected by'),
    f.sel('terms', 'Payment terms', TERMS, { hideInTable: true, hint: 'Left blank, the supplier’s usual terms apply' }),
    f.calc('amount', 'PO value (before GST)', 'money'), f.calc('total', 'Total incl. GST', 'money', { hideInTable: true }),
    f.hidden('gst', 'GST', 'money'), f.hidden('cgst', 'CGST', 'money'), f.hidden('sgst', 'SGST', 'money'), f.hidden('igst', 'IGST', 'money'),
    f.money('receivedValue', 'Goods received (₹)', { hideInTable: true, hideInForm: true }), f.date('receivedOn', 'Received on', { hideInTable: true, hideInForm: true }),
    f.text('billNo', 'Supplier invoice no.', { hideInTable: true, hideInForm: true }), f.date('billDate', 'Bill date', { hideInTable: true, hideInForm: true }),
    f.money('billAmount', 'Bill amount before GST (₹)', { hideInTable: true, hideInForm: true }), f.calc('billTotal', 'Bill total incl. GST', 'money', { hideInTable: true }),
    f.calc('dueOn', 'Payment due', 'date', { hideInTable: true }),
    f.date('paidOn', 'Paid on', { hideInTable: true, hideInForm: true }), f.text('payRef', 'Payment reference', { hideInTable: true, hideInForm: true }),
    f.calc('match', 'Bill check', 'select', { options: ['Not received', 'Awaiting bill', 'Matched', 'Bill above PO', 'Short delivery', 'Billed for goods not received'], filter: true }),
    f.hidden('approvalDays', 'Approval days'), f.hidden('orderedOn', 'Ordered on', 'date'),
    f.sel('status', 'Stage', PO_STATUS, { tabs: true, required: true }),
  ],
  compute: (p) => {
    const lines = poLines(p), v = vendorOf(p.supplier), t = gstTotals(lines, v?.gstin), terms = p.terms || v?.terms || '30 days'
    const billTotal = p.billAmount && t.taxable ? Math.round(+p.billAmount * (t.total / t.taxable)) : undefined
    return { lines, items: itemsOf(lines) || p.items, amount: t.taxable, gst: t.tax, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total, terms, billTotal, dueOn: p.billDate ? addDays(p.billDate, termDays(terms)) : undefined, match: matchOf({ ...p, amount: t.taxable }) }
  },
  stats: [{ label: 'Total POs', agg: 'count' }, { label: 'Spend before GST (excl. cancelled)', agg: 'sum', field: 'amount', where: (r) => r.status !== 'Cancelled', format: 'money' }, { label: 'To pay', agg: 'sum', field: 'billTotal', where: (r) => isPayable(r), format: 'money' }, { label: 'Bills on hold', agg: 'sum', field: 'billAmount', where: (r) => isHeld(r), format: 'money' }],
  seed: (r, get) => A(30).map((i) => {
    // Older orders are paid or cancelled; recent ones are still moving, so the desk shows a realistic mix.
    const status = i < 6 ? ['Draft', 'Draft', 'Draft', 'Approved', 'Ordered', 'Ordered'][i]
      : i >= 18 ? ['Invoiced', 'Paid', 'Invoiced', 'Invoiced', 'Paid', 'Invoiced', 'Received', 'Invoiced', 'Ordered', 'Received', 'Ordered', 'Ordered'][i - 18]
      : i === 9 || i === 15 ? 'Cancelled' : i === 12 ? 'Invoiced' : 'Paid'
    const target = i === 0 ? 148000 : r.money(20000, 520000, 500)
    const lines = seedLines(r, target), taxable = lines.reduce((a, l) => a + l.qty * l.rate, 0)
    const vendor = id('vendors', N.vendors, r), terms = get('vendors').find((v) => v.id === vendor)?.terms
    let date = i < 6 ? r.day(-r.int(1, 6)) : r.day(-Math.round(3 + ((29 - i) / 30) * 165))
    // Unpaid bills fall due at set points: one overdue, some this fortnight, one later.
    const dueTarget: Record<number, number> = { 12: -6, 18: 4, 20: 2, 21: 9, 23: 12, 25: 27 }
    const billOn = status === 'Invoiced' ? r.day(Math.min(-1, (dueTarget[i] ?? 20) - termDays(terms))) : undefined
    if (billOn) date = addDays(billOn, -r.int(9, 18))
    const got = ['Received', 'Invoiced', 'Paid'].includes(status)
    const short = got && i === 24, over = status === 'Invoiced' && (i === 18 || i === 21)
    const receivedValue = got ? (short ? Math.round((taxable * 0.9) / 100) * 100 : Math.round(taxable)) : undefined
    const t = todayISO(), cap = (d: string) => (d > t ? t : d)
    const receivedOn = got ? (billOn ? addDays(billOn, -r.int(0, 3)) : cap(addDays(date, r.int(4, 16)))) : undefined
    const billAmount = ['Invoiced', 'Paid'].includes(status) ? (over ? Math.round((taxable * 1.06) / 100) * 100 : receivedValue) : undefined
    const billDate = billOn ?? (billAmount ? cap(addDays(receivedOn!, r.int(0, 3))) : undefined)
    return {
      supplier: vendor, lines, product: lines[0].product,
      requestedBy: r.pick(['Rohan Mehta', 'Imran Shaikh', 'Suresh Patel', 'Pooja Joshi']),
      date, expected: i === 4 ? r.day(-4) : addDays(date, r.int(5, 14)), approvalDays: r.int(1, 6), status,
      receivedValue, receivedOn, billNo: billAmount ? `SI/${r.int(100, 999)}/25-26` : undefined, billAmount, billDate,
      paidOn: status === 'Paid' && billDate ? cap(addDays(billDate, r.int(10, 40))) : undefined, payRef: status === 'Paid' ? `UTR HDFCR${r.int(10000000, 99999999)}` : undefined,
      orderedOn: ['Ordered', 'Received', 'Invoiced', 'Paid'].includes(status) ? addDays(date, r.int(0, 1)) : undefined,
    }
  }),
}

function payForm(mismatch: boolean) {
  return {
    title: (r: Row) => `Pay ${vendorOf(r.supplier)?.name ?? 'the supplier'} for ${r.number}`, submit: 'Record payment',
    note: (r: Row) => `${mismatch ? 'This bill doesn’t match the PO or the goods received. ' : ''}Bill ${r.billNo}: ${money(r.billTotal || r.billAmount)} including GST${r.dueOn ? `, due ${fmtDate(r.dueOn)}` : ''}. This records a payment you made from your bank; nothing is paid from here.`,
    fields: [{ key: 'paidOn', label: 'Paid on', type: 'date' as const }, { key: 'payMode', label: 'Mode', type: 'select' as const, options: PAY_MODES }, { key: 'payRef', label: 'UTR / cheque no.', type: 'text' as const, hint: 'Not needed for cash' }],
    defaults: () => ({ paidOn: todayISO(), payMode: 'NEFT' }),
    validate: (x: Row) => !x.paidOn ? 'Pick the date you paid.' : !x.payMode ? 'Pick how you paid.' : x.payMode !== 'Cash' && !String(x.payRef ?? '').trim() ? 'Add the UTR or cheque number.' : null,
  }
}
const paidPatch = (x: Row) => ({ status: 'Paid', paidOn: x.paidOn, payRef: x.payMode === 'Cash' ? 'Cash' : `${x.payMode} ${String(x.payRef ?? '').trim()}` })

/** A new order for what didn't arrive on a short delivery, scaled from the original lines. */
export function backorderOf(r: Record<string, any>): Partial<Row> {
  const left = Math.max(0, (+r.amount || 0) - (+r.receivedValue || 0)), k = +r.amount ? left / +r.amount : 0
  return { supplier: r.supplier, product: r.product, lines: poLines(r).map((l) => ({ ...l, qty: Math.round(l.qty * k * 100) / 100 })), date: todayISO(), expected: addDays(todayISO(), 7), terms: r.terms, status: 'Ordered', orderedOn: todayISO(), requestedBy: `Backorder of ${r.number}` }
}

/** 1–2 purchase lines from the item master worth roughly `target` before GST, at around our usual cost. */
function seedLines(r: Parameters<NonNullable<Entity['seed']>>[0], target: number): Line[] {
  const buyable = CATALOG.map((c, i) => ({ c, i })).filter(({ c }) => c[1] !== 'Finished Goods')
  const n = target > 150000 && r.chance(0.5) ? 2 : 1, out: Line[] = []
  for (let k = 0; k < n; k++) {
    const { c: [item, , unit, cost, hsn, gstRate], i } = buyable[r.int(0, buyable.length - 1)]
    if (out.some((l) => l.item === item)) continue
    const rate = Math.round(cost * (0.95 + r.next() * 0.1) * 100) / 100
    out.push({ item, product: `products-${i + 1}`, hsn, unit, qty: Math.max(1, Math.round(target / n / rate)), rate, gstRate })
  }
  return out
}

/** A request from the team for something to buy. Approved requests go out for quotes or straight to a PO. */
export const requisitions: Entity = {
  key: 'requisitions', label: 'Purchase request', plural: 'Purchase Requests', icon: 'inbox', description: 'What the team needs bought, approved before anyone asks a supplier for a price or raises an order.',
  titleField: 'number', subtitleField: 'item', autoCode: { field: 'number', prefix: 'PR-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' },
  actions: [
    { label: 'Approve request', icon: 'check', tone: 'green', toast: 'Request approved: ask for quotes or raise the PO', when: (r) => r.status === 'Requested', patch: () => ({ status: 'Approved' }) },
    { label: 'Reject', icon: 'flag', tone: 'red', toast: 'Request rejected', when: (r) => r.status === 'Requested', patch: () => ({ status: 'Rejected' }) },
    { label: 'Ask suppliers for quotes', icon: 'send', tone: 'blue', toast: 'Marked as out for quotes. Send the message from the buying desk.', when: (r) => r.status === 'Approved', patch: () => ({ status: 'Quotes asked', quotesAskedOn: todayISO() }) },
    { label: 'Raise PO', icon: 'cart', tone: 'blue', toast: 'Purchase order raised from the request', verb: 'raised a PO from',
      when: (r) => ['Approved', 'Quotes asked'].includes(r.status),
      form: {
        title: (r) => `Raise a PO for ${r.number}`, submit: 'Raise PO',
        note: (r) => `${r.item}: ${num(r.qty)}${r.unit ? ` ${r.unit}` : ''}, needed by ${r.neededBy ? fmtDate(r.neededBy) : 'soon'}. Orders under ${money(OWNER_LIMIT)} go out approved; bigger ones wait for the owner.`,
        fields: [{ key: 'supplier', label: 'Supplier', type: 'ref', ref: 'vendors' }, { key: 'rate', label: 'Rate per unit before GST (₹)', type: 'money' }],
        defaults: (r) => ({ rate: r.qty ? Math.round(+r.estValue / +r.qty) : undefined }),
        validate: (x) => !x.supplier ? 'Pick a supplier.' : !(+x.rate > 0) ? 'Enter the agreed rate.' : null,
      },
      run: (r, ctx, x) => { ctx.save('purchaseOrders', poFromRequest(r, x.supplier, +x.rate)); ctx.save('requisitions', { ...r, status: 'Ordered' }) } },
  ],
  fields: [
    f.code('number', 'Request #'), f.text('item', 'What is needed', { required: true }), f.ref('product', 'Stock item', 'products', { hideInTable: true, hint: 'Link a stock item to carry its HSN and GST onto the PO' }),
    f.num('qty', 'Quantity', { required: true }), f.sel('unit', 'Unit', ['Nos', 'Kg', 'Ltr', 'Mtr', 'Box', 'MT'], { hideInTable: true }),
    f.money('estValue', 'Estimated value', { required: true }), f.date('neededBy', 'Needed by', { required: true }),
    f.text('requestedBy', 'Requested by', { required: true }), f.sel('department', 'Department', ['Production', 'Warehouse', 'Operations', 'Maintenance', 'Admin'], { filter: true }),
    f.area('reason', 'Why it’s needed'), f.date('date', 'Raised on', { hideInForm: true }), f.hidden('quotesAskedOn', 'Quotes asked on', 'date'),
    f.sel('status', 'Status', ['Requested', 'Approved', 'Quotes asked', 'Ordered', 'Rejected'], { tabs: true }),
  ],
  compute: (q) => ({ date: q.date || todayISO(), status: q.status || 'Requested' }),
  seed: (r) => ([
    [12, 1800, 'Production', 'Rohan Mehta', 'Requested', 'Line 2 runs out by next Friday'],
    [6, 900, 'Maintenance', 'Imran Shaikh', 'Requested', 'Spares for the planned shutdown'],
    [2, 4000, 'Warehouse', 'Suresh Patel', 'Requested', 'Dispatch volume up for the festive orders'],
    [13, 60, 'Operations', 'Pooja Joshi', 'Approved', 'PPE stock for the new shift'],
    [7, 400, 'Maintenance', 'Imran Shaikh', 'Quotes asked', 'Monthly lubrication schedule'],
    [9, 3000, 'Production', 'Rohan Mehta', 'Ordered', 'Order for the export batch'],
    [10, 40, 'Admin', 'Pooja Joshi', 'Rejected', 'Office lighting upgrade'],
  ] as const).map(([ci, qty, department, requestedBy, status, reason], k) => {
    const [item, , unit, cost] = CATALOG[ci]
    return { item, product: `products-${ci + 1}`, qty, unit, estValue: Math.round(qty * cost / 100) * 100, neededBy: r.day(r.int(4, 18)), requestedBy, department, reason, status, date: r.day(-[3, 1, 0, 2, 4, 6, 5][k]), quotesAskedOn: status === 'Quotes asked' ? r.day(-2) : undefined }
  }),
}

/** A PO from an approved request: one line priced at the agreed rate, approved straight away under the owner's limit. */
export function poFromRequest(q: Row, supplier: string, rate: number): Partial<Row> {
  const prod = q.product ? getRows('products').find((x) => x.id === q.product) : undefined
  const line: Line = { item: q.item, product: prod?.id, hsn: prod?.hsn ?? '', unit: q.unit || prod?.unit, qty: +q.qty, rate, gstRate: +prod?.gstRate || 18 }
  const value = line.qty * rate
  return { supplier, product: prod?.id, lines: [line], date: todayISO(), expected: q.neededBy || addDays(todayISO(), 7), status: value >= OWNER_LIMIT ? 'Draft' : 'Approved', requestedBy: `${q.requestedBy} · ${q.number}` }
}

/** Quotes from several suppliers for one requirement, compared side by side before a PO is raised. */
export const quotes: Entity = {
  key: 'quotes', label: 'Supplier quote', plural: 'Quotes & Comparison', icon: 'scale', description: 'Ask several suppliers for a price, compare rate, delivery time and track record side by side, then award one.',
  titleField: 'rfq', subtitleField: 'supplier', defaultSort: { key: 'rfq', dir: 'desc' },
  actions: [{ label: 'Award & raise PO', icon: 'check', tone: 'green', toast: 'Awarded: draft PO raised for approval', when: (r) => r.status === 'Open', run: (r, ctx) => award(r, ctx.save) }],
  fields: [
    f.text('rfq', 'Requirement', { required: true, hint: 'e.g. RFQ-017 · Corrugated box 5-ply' }), f.text('item', 'Item', { required: true }), f.ref('supplier', 'Supplier', 'vendors', { required: true }),
    f.num('qty', 'Quantity', { required: true }), f.money('rate', 'Rate / unit', { required: true }), f.num('leadDays', 'Delivery (days)', { required: true }),
    f.sel('terms', 'Payment terms', TERMS.slice(0, 4)), f.calc('total', 'Total before GST', 'money'),
    f.sel('status', 'Status', ['Open', 'Awarded', 'Not chosen'], { tabs: true }), f.date('dueBy', 'Needed by', { hideInTable: true }),
  ],
  compute: (q) => ({ total: Math.round((+q.qty || 0) * (+q.rate || 0)) }),
  seed: (r) => ([['RFQ-014', 'Corrugated box 5-ply', 4000, 38], ['RFQ-015', 'HDPE granules (kg)', 5000, 112], ['RFQ-016', 'Bearing 6205', 600, 210]] as const).flatMap(([rfq, item, qty, base], k) =>
    [0, 1, 2].map((j) => ({ rfq: `${rfq} · ${item}`, item, supplier: `vendors-${((k * 3 + j) % N.vendors) + 1}`, qty, rate: Math.round(base * (0.94 + j * 0.05 + r.next() * 0.03) * 100) / 100, leadDays: [9, 5, 3][j] + r.int(0, 2), terms: ['30 days', '15 days', 'Advance'][(j + k) % 3], status: 'Open', dueBy: r.day(r.int(6, 14)) }))),
}

const scoreOf = (supplier: string) => +(vendorOf(supplier)?.score ?? 0)

/** The quote to recommend: cheapest from a supplier scoring 80 or more, else the cheapest overall. */
export function bestQuote(group: Row[]): Row | undefined {
  const ok = group.filter((q) => scoreOf(q.supplier) >= 80)
  return [...(ok.length ? ok : group)].sort((a, b) => a.total - b.total)[0]
}

/** Award one quote: the others for the same requirement are closed and a draft PO is raised for approval. */
export function award(q: Record<string, any>, save: (entityKey: string, row: Partial<Row>) => void) {
  for (const o of getRows('quotes')) if (o.rfq === q.rfq && o.id !== q.id && o.status === 'Open') save('quotes', { ...o, status: 'Not chosen' })
  save('quotes', { ...q, status: 'Awarded' })
  const prod = getRows('products').find((p) => String(q.item).toLowerCase().startsWith(String(p.name).toLowerCase().split(' ')[0]) && String(q.item).toLowerCase().includes(String(p.name).toLowerCase().split(' ')[1] ?? ''))
  const line: Line = { item: prod?.name ?? q.item, product: prod?.id, hsn: prod?.hsn ?? '', unit: prod?.unit, qty: +q.qty, rate: +q.rate, gstRate: +prod?.gstRate || 18 }
  save('purchaseOrders', { supplier: q.supplier, product: prod?.id, lines: [line], date: todayISO(), expected: addDays(todayISO(), +q.leadDays || 7), terms: TERMS.includes(q.terms) ? q.terms : undefined, status: 'Draft', requestedBy: `Quote comparison ${String(q.rfq).split(' ')[0]}` })
}

/** True when an order is past its expected date and nothing has arrived. */
export const isLate = (p: Row) => p.status === 'Ordered' && !!p.expected && daysBetween(p.expected, todayISO()) > 0

/** A save function for home screens that write to several registers. */
export const saveTo = (user: string) => (key: string, row: Partial<Row>) => { const e = getEntity(key); if (e) saveRow(e, row, user) }

/** Spend, delivery and concentration by supplier, from the orders themselves. */
export function supplierStats(po: Row[]) {
  const live = po.filter((p) => p.status !== 'Cancelled'), total = live.reduce((a, p) => a + (+p.amount || 0), 0)
  return getRows('vendors').map((v) => {
    const mine = live.filter((p) => p.supplier === v.id), got = mine.filter((p) => p.receivedOn && p.expected)
    const spend = mine.reduce((a, p) => a + (+p.amount || 0), 0)
    const onTime = got.length ? Math.round((got.filter((p) => p.receivedOn <= p.expected).length / got.length) * 100) : null
    const lead = got.length ? Math.round(got.reduce((a, p) => a + daysBetween(p.orderedOn || p.date, p.receivedOn), 0) / got.length) : null
    return { v, spend, share: total ? spend / total : 0, orders: mine.length, onTime, lead }
  }).sort((a, b) => b.spend - a.spend)
}

const benchmarks: Entity = {
  key: 'priceBenchmarks', label: 'Price check', plural: 'Price Benchmarking', icon: 'scale', description: 'Compare what you pay with the market rates you track and spot savings quickly.',
  titleField: 'item', subtitleField: 'supplier', defaultSort: { key: 'potentialSaving', dir: 'desc' },
  fields: [f.text('item', 'Item', { required: true }), f.ref('supplier', 'Supplier', 'vendors', { required: true }), f.num('qty', 'Monthly qty', { required: true }), f.money('ourPrice', 'Our price', { required: true }), f.money('marketPrice', 'Market price', { required: true }), f.calc('variance', 'Variance', 'percent'), f.calc('verdict', 'Verdict', 'select', { options: ['Savings', 'At Market', 'Overpaying'], tabs: true }), f.calc('potentialSaving', 'Monthly saving', 'money')],
  compute: (b) => { const our = +b.ourPrice || 0, mkt = +b.marketPrice || 1; const v = Math.round(((our - mkt) / mkt) * 1000) / 10; return { variance: v, verdict: v < -2 ? 'Savings' : v > 2 ? 'Overpaying' : 'At Market', potentialSaving: Math.max(0, our - mkt) * (+b.qty || 0) } },
  seed: (r) => ['Cotton yarn 40s (kg)', 'HDPE granules (kg)', 'Corrugated box 5-ply', 'Steel sheet 2mm (kg)', 'Packing tape 48mm', 'Lubricant SAE 40 (L)', 'Pallet wrap film', 'Copper wire 2.5mm (m)', 'PVC resin (kg)', 'Label roll', 'Bearing 6205', 'Adhesive 20L'].map((item) => { const m = r.int(40, 900); return { item, supplier: id('vendors', N.vendors, r), qty: r.int(100, 3000), marketPrice: m, ourPrice: Math.round(m * (0.93 + r.next() * 0.2)) } }),
}

const vname = (vid: string) => vendorOf(vid)?.name ?? 'Supplier'
/** What needs the buyer today. Feeds the top-bar bell and the alerts panel on the buying desk. */
export function procurementAlerts(): Alert[] {
  const po = getRows('purchaseOrders'), out: Alert[] = [], t = todayISO()
  for (const p of po.filter(isHeld)) { const base = Math.min(+p.amount, +p.receivedValue || +p.amount); out.push({ id: `proc-held-${p.id}`, level: 'critical', title: `${vname(p.supplier)} billed ${money(+p.billAmount - base)} more than the goods on ${p.number} were worth`, detail: 'payment on hold', to: '/m/procurement#bills' }) }
  const overdue = po.filter((p) => isPayable(p) && dueIn(p) < 0)
  if (overdue.length) out.push({ id: `proc-overdue-${overdue.map((p) => p.id).join('.')}`, level: 'critical', title: `${overdue.length === 1 ? `The bill from ${vname(overdue[0].supplier)} is` : `${overdue.length} supplier bills are`} past due: ${money(overdue.reduce((a, p) => a + (+p.billTotal || 0), 0))}`, detail: 'late payments cost you credit terms', due: overdue.map((p) => p.dueOn).sort()[0], to: '/m/procurement#payables' })
  const week = po.filter((p) => isPayable(p) && dueIn(p) >= 0 && dueIn(p) <= 7)
  if (week.length) out.push({ id: `proc-due-${week.map((p) => p.id).join('.')}`, level: 'warn', title: `${money(week.reduce((a, p) => a + (+p.billTotal || 0), 0))} to pay suppliers in the next 7 days`, detail: `${week.length} bill${week.length > 1 ? 's' : ''}`, due: week.map((p) => p.dueOn).sort()[0], to: '/m/procurement#payables' })
  for (const p of po.filter(isLate)) out.push({ id: `proc-late-${p.id}`, level: 'warn', title: `${p.number} from ${vname(p.supplier)} hasn’t arrived`, detail: String(p.items), due: p.expected, to: '/m/procurement/e/purchaseOrders' })
  const slow = po.filter((p) => p.status === 'Draft' && daysBetween(p.date, t) >= 2)
  if (slow.length) out.push({ id: `proc-slow-${slow.map((p) => p.id).join('.')}`, level: 'warn', title: `${slow.length} order${slow.length > 1 ? 's' : ''} waited 2 days or more for approval`, detail: 'slow approvals stretch the PO cycle', to: '/m/procurement#approvals' })
  const unsent = po.filter((p) => p.status === 'Approved')
  if (unsent.length) out.push({ id: `proc-unsent-${unsent.map((p) => p.id).join('.')}`, level: 'info', title: `${unsent.length} approved order${unsent.length > 1 ? 's' : ''} not sent to the supplier yet`, to: '/m/procurement#send' })
  const reqs = getRows('requisitions').filter((q) => q.status === 'Requested')
  if (reqs.length) out.push({ id: `proc-req-${reqs.map((q) => q.id).join('.')}`, level: 'info', title: `${reqs.length} purchase request${reqs.length > 1 ? 's' : ''} from the team to review`, detail: reqs.map((q) => q.item).slice(0, 2).join(', '), to: '/m/procurement#approvals' })
  const open = po.filter((p) => ['Draft', 'Approved', 'Ordered'].includes(p.status))
  for (const v of getRows('vendors').filter((v) => v.tier === 'Watchlist' && open.some((p) => p.supplier === v.id)).slice(0, 2)) out.push({ id: `proc-watch-${v.id}`, level: 'info', title: `${v.name} is on your watchlist and still has open orders`, detail: `score ${Math.round(+v.score)}`, to: '/m/procurement/e/vendors' })
  const due = [...new Set(getRows('quotes').filter((q) => q.status === 'Open' && q.dueBy && daysBetween(t, q.dueBy) <= 7).map((q) => q.rfq))]
  for (const r of due) out.push({ id: `proc-rfq-${r}`, level: 'info', title: `Award ${String(r).split(' · ')[1] ?? r} in time`, detail: 'quotes are in', due: getRows('quotes').find((q) => q.rfq === r)?.dueBy, to: '/m/procurement#quotes' })
  return out
}

export const procurement: ModuleDef = {
  id: 'procurement', name: 'Purchase & Supplier Management', short: 'Procurement', icon: 'handshake', accent: "#A3245E", homeLabel: "Buying desk", quote: "I can't tell if the price I paid is fair, or which supplier is slipping.", proof: [{ big: "8–12%", label: "procurement savings" }, { big: "5 → 1", label: "day PO cycle" }],
  tagline: 'Know exactly what you pay and who delivers. Approve team requests, compare quotes, send GST purchase orders, and check every bill against the PO and the goods received before you pay.',
  problem: 'No visibility into supplier performance & pricing', results: '8–12% savings on procurement | Reduce PO cycle from 5→1 days',
  features: ['Purchase requests', 'Quote comparison', 'GST purchase orders', 'Approval limits', 'Goods receipt & 3-way bill check', 'Bills due & payments', 'Supplier scorecards', 'Price benchmarking'],
  entities: [requisitions, purchaseOrders, quotes, vendors, benchmarks, products],
  alerts: procurementAlerts,
  dashboard: [
    { type: 'kpi', label: 'Procurement spend', entity: 'purchaseOrders', agg: 'sum', field: 'amount', where: (r) => r.status !== 'Cancelled', format: 'money', icon: 'rupee', tone: 'blue', hint: 'All POs before GST, last 6 months' },
    { type: 'kpi', label: 'Open POs', entity: 'purchaseOrders', agg: 'count', where: (r) => ['Draft', 'Approved', 'Ordered'].includes(r.status), icon: 'cart', tone: 'amber', hint: 'Not yet received' },
    { type: 'kpi', label: 'To pay suppliers', entity: 'purchaseOrders', agg: 'sum', field: 'billTotal', where: (r) => isPayable(r), format: 'money', icon: 'receipt', tone: 'red', hint: 'Checked bills, incl. GST' },
    { type: 'kpi', label: 'Savings identified / month', entity: 'priceBenchmarks', agg: 'sum', field: 'potentialSaving', where: (r) => r.verdict === 'Overpaying', format: 'money', icon: 'percent', tone: 'violet', hint: 'By renegotiating prices' },
    { type: 'chart', kind: 'area', title: 'Spend trend', entity: 'purchaseOrders', by: 'date', bucket: 'month', agg: 'sum', field: 'amount', where: (r) => r.status !== 'Cancelled', money: true, span: 8 },
    { type: 'chart', kind: 'pie', title: 'PO pipeline', entity: 'purchaseOrders', by: 'status', agg: 'count', span: 4 },
    { type: 'list', title: 'Supplier leaderboard', entity: 'vendors', sort: { key: 'score', dir: 'desc' }, primary: 'name', secondary: 'category', value: 'score', badge: 'tier', limit: 6, span: 6 },
    { type: 'list', title: 'Where you are overpaying', entity: 'priceBenchmarks', where: (r) => r.verdict === 'Overpaying', sort: { key: 'potentialSaving', dir: 'desc' }, primary: 'item', secondary: 'supplier', value: 'potentialSaving', badge: 'verdict', span: 6 },
  ],
}

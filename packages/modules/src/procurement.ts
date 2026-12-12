import type { Entity, ExportDef, Line, ModuleDef, Row, Alert } from '@tb/core'
import { todayISO, daysBetween, money, getRows, getEntity, saveRow, patchRow, gstTotals, fmtDate, num, SELLER } from '@tb/core'
import { f, N, id, A } from './h'
import { vendors, products, CATALOG } from './common'
import { poNudge, toSupplier, toEmployee, employeeIdByName } from './nudge'

const PO_STATUS = ['Draft', 'Approved', 'Ordered', 'Received', 'Invoiced', 'Paid', 'Cancelled']
/** Orders at or above this value need the owner's approval, not a manager's. */
export const OWNER_LIMIT = 100000
/** A bill may differ from the PO and the goods received by this share before it is held. */
const TOLERANCE = 0.02
export const TERMS = ['Advance', '15 days', '30 days', '45 days', '60 days']
const termDays = (t?: string) => (t === 'Advance' ? 0 : parseInt(String(t ?? '30'), 10) || 30)
const PAY_MODES = ['NEFT', 'RTGS', 'UPI', 'Cheque', 'Cash']

/** Currencies a supplier abroad may bill in. */
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'CNY', 'AED', 'JPY']
/** Rupees per unit: a starting point until you enter the rate your bank gave you. */
export const FX: Record<string, number> = { INR: 1, USD: 84.6, EUR: 91.3, GBP: 107.2, CNY: 11.7, AED: 23.0, JPY: 0.56 }
export const curOf = (p: Record<string, any>) => String(p.currency || 'INR')
/** An order from a supplier abroad, priced in their currency with no GST on the supplier's invoice. */
export const isImport = (p: Record<string, any>) => curOf(p) !== 'INR'
/** Rupees per unit of the order's currency. */
export const fxOf = (p: Record<string, any>) => (isImport(p) ? +p.fxRate || FX[curOf(p)] || 1 : 1)
/** "₹12.5" or "EUR 2,310.5": unit prices keep their paise or cents. */
export const fmtCur = (c: string, n: number) => `${c === 'INR' ? '₹' : `${c} `}${(+n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
/** Freight, insurance and customs duty usually add about this much to an import, so list prices are compared landed. */
export const IMPORT_UPLIFT = 1.18

export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
export const vendorOf = (vid: string) => getRows('vendors').find((v) => v.id === vid)

/** Three-way match: what we ordered (PO), what arrived (goods receipt) and what the supplier billed. */
export function matchOf(p: Row): string {
  if (!['Received', 'Invoiced', 'Paid'].includes(p.status)) return 'Not received'
  // Imports are checked in the supplier's currency, so a move in the exchange rate doesn't hold a correct bill.
  const k = isImport(p) ? fxOf(p) : 1
  const po = (+p.amount || 0) / k, grn = (+p.receivedValue || +p.amount || 0) / k, bill = isImport(p) ? +p.billFcy || (+p.billAmount || 0) / k : +p.billAmount || 0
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

const liveOn = (l: Row, t: string) => (!l.validFrom || l.validFrom <= t) && (!l.validTo || l.validTo >= t)
/** The supplier's list price for this item and quantity today: the highest quantity break the order reaches. */
export function listPrice(supplier: string, product: string | undefined, qty: number, cur = 'INR'): Row | undefined {
  if (!product) return undefined
  const t = todayISO()
  return getRows('priceLists').filter((l) => l.supplier === supplier && l.product === product && (l.currency || 'INR') === cur && liveOn(l, t) && (+l.minQty || 0) <= qty)
    .sort((a, b) => (+b.minQty || 0) - (+a.minQty || 0) || +a.price - +b.price)[0]
}
/**
 * The best live list price for an item across suppliers, compared in rupees with imports counted landed.
 * When a need-by date is given, suppliers who can deliver in time come first.
 */
export function cheapestList(product: string | undefined, qty: number, neededBy?: string): { row: Row; inr: number; landed: number; late: boolean } | undefined {
  if (!product) return undefined
  const t = todayISO(), fits = (l: Row) => !neededBy || !l.leadDays || addDays(t, +l.leadDays) <= neededBy
  // Cheapest of those who deliver in time; when nobody can, the fastest.
  return getRows('priceLists').filter((l) => l.product === product && liveOn(l, t) && (+l.minQty || 0) <= qty)
    .map((row) => { const inr = Math.round(+row.price * (FX[row.currency || 'INR'] || 1) * 100) / 100; return { row, inr, landed: (row.currency || 'INR') === 'INR' ? inr : Math.round(inr * IMPORT_UPLIFT * 100) / 100, late: !fits(row) } })
    .sort((a, b) => Number(a.late) - Number(b.late) || (a.late ? (+a.row.leadDays || 0) - (+b.row.leadDays || 0) : 0) || a.landed - b.landed)[0]
}
/** Rupees the order pays above the supplier's own price list (0 when at or below list, or no list). */
export function priceGapOf(p: Record<string, any>): number {
  const cur = curOf(p), fx = fxOf(p), ag = p.agreement ? getRows('agreements').find((a) => a.id === p.agreement) : undefined
  // An order called off a contract is held to the contract rate; any other order to the supplier's price list.
  const ref = (l: Line) => (ag && ag.product === l.product && (ag.currency || 'INR') === cur ? +ag.rate : +(listPrice(p.supplier, l.product, +l.qty, cur)?.price ?? 0))
  return Math.round(poLines(p).reduce((a, l) => { const lp = ref(l); return a + (lp && +l.rate > lp * 1.005 ? (+l.rate - lp) * +l.qty * fx : 0) }, 0))
}

/** How much of a contract's quantity has been called off by orders that weren't cancelled. */
export function contractUse(a: Record<string, any>) {
  // While the demo data is being seeded the orders don't exist yet, so the seeded call-offs are counted from the plan.
  const pos = getRows('purchaseOrders')
  const taken = !pos.length && a.seedTaken != null ? +a.seedTaken : pos.filter((p) => p.agreement === a.id && p.status !== 'Cancelled')
    .reduce((s, p) => s + poLines(p).filter((l) => l.product === a.product).reduce((x, l) => x + (+l.qty || 0), 0), 0)
  const qty = +a.qty || 0, left = Math.max(0, qty - taken)
  return { taken, left, used: qty ? Math.round((taken / qty) * 100) : 0 }
}
export function contractState(a: Record<string, any>): string {
  const t = todayISO()
  if (a.status === 'Closed') return 'Closed'
  if (a.validTo && a.validTo < t) return 'Expired'
  if (a.validFrom && a.validFrom > t) return 'Not started'
  if (contractUse(a).left <= 0) return 'Used up'
  return a.validTo && daysBetween(t, a.validTo) <= 30 ? 'Ending soon' : 'Active'
}
/** A live contract with this supplier (any supplier when none is given) that still has `qty` of the item left. */
export function contractFor(product: string | undefined, qty: number, supplier?: string): Row | undefined {
  if (!product) return undefined
  return getRows('agreements').filter((a) => a.product === product && (!supplier || a.supplier === supplier) && ['Active', 'Ending soon'].includes(contractState(a)) && contractUse(a).left >= qty)
    .sort((a, b) => +a.rate * (FX[a.currency || 'INR'] || 1) - +b.rate * (FX[b.currency || 'INR'] || 1))[0]
}
/** A purchase order called off a contract at its agreed rate. */
export function callOffOf(a: Record<string, any>, qty: number, expected?: string): Partial<Row> {
  const prod = getRows('products').find((x) => x.id === a.product), cur = a.currency || 'INR'
  const line: Line = { item: prod?.name ?? a.item, product: a.product, hsn: prod?.hsn ?? '', unit: prod?.unit, qty, rate: +a.rate, gstRate: +prod?.gstRate || 18 }
  const inr = qty * +a.rate * (FX[cur] || 1)
  return { supplier: a.supplier, product: a.product, agreement: a.id, lines: [line], currency: cur, fxRate: cur === 'INR' ? undefined : FX[cur], date: todayISO(), expected: expected || addDays(todayISO(), +a.leadDays || 7), status: inr >= OWNER_LIMIT ? 'Draft' : 'Approved', requestedBy: `Call-off on ${a.number}` }
}
/** The order's lines repriced at the supplier's list price where it is lower. */
export const atListPrices = (p: Record<string, any>): Line[] => poLines(p).map((l) => { const lp = listPrice(p.supplier, l.product, +l.qty, curOf(p)); return lp && +l.rate > +lp.price ? { ...l, rate: +lp.price } : l })

/** Freight, insurance, customs duty and other costs to bring the goods in, in rupees. */
export const landedOf = (p: Record<string, any>) => (+p.freight || 0) + (+p.insurance || 0) + (+p.customsDuty || 0) + (+p.otherCharges || 0)
/** Each line's cost per unit in rupees once its share of landed costs (by value) is added. */
export function landedLines(p: Record<string, any>) {
  const ls = poLines(p), fx = fxOf(p), base = ls.reduce((a, l) => a + +l.qty * +l.rate * fx, 0) || 1, extra = landedOf(p)
  return ls.map((l) => { const v = +l.qty * +l.rate * fx, share = (v / base) * extra; return { l, unit: Math.round(+l.rate * fx * 100) / 100, share: Math.round(share), landedUnit: +l.qty ? Math.round(((v + share) / +l.qty) * 100) / 100 : 0 } })
}

/** Quantities received so far against each line, summed over every goods receipt. */
export function receivedQty(p: Record<string, any>): number[] {
  const ls = poLines(p), rs: { qty: number[] }[] = Array.isArray(p.receipts) ? p.receipts : []
  return ls.map((_, i) => rs.reduce((a, x) => a + (+x.qty?.[i] || 0), 0))
}
/** 'Part received' while some goods are still to come. */
export function receiptOf(p: Record<string, any>): string {
  if (p.status === 'Cancelled') return 'Cancelled'
  const rs = Array.isArray(p.receipts) ? p.receipts : []
  if (!rs.length) return ['Received', 'Invoiced', 'Paid'].includes(p.status) ? ((+p.receivedValue || 0) < (+p.amount || 0) * 0.98 ? 'Closed short' : 'Received in full') : 'Not received'
  const got = receivedQty(p), ls = poLines(p), full = ls.every((l, i) => got[i] >= +l.qty * 0.98)
  return full ? 'Received in full' : p.status === 'Ordered' ? 'Part received' : 'Closed short'
}
/** Save a goods receipt line by line. The order stays open until everything is in, or nothing more is coming. */
export function receiptPatch(r: Record<string, any>, x: Row): Partial<Row> {
  const ls = poLines(r), now = ls.map((_, i) => Math.max(0, +x[`q${i}`] || 0))
  const receipts = [...(Array.isArray(r.receipts) ? r.receipts : []), { on: x.receivedOn, qty: now }]
  const got = receivedQty({ ...r, lines: ls, receipts }), full = ls.every((l, i) => got[i] >= +l.qty * 0.98)
  return { receipts, receivedOn: x.receivedOn, status: full || x.closeShort ? 'Received' : 'Ordered' }
}

export const RETURN_REASONS = ['Damaged in transit', 'Failed quality check', 'Wrong item or grade', 'Short shelf life', 'Excess supplied']
type Return = { on: string; qty: number[]; reason: string; number: string; replace?: boolean }
const returnsOf = (p: Record<string, any>): Return[] => (Array.isArray(p.returns) ? p.returns : [])
/** What came in against each line, whether by goods receipt or as one delivery with no line detail. */
export function inQty(p: Record<string, any>): number[] {
  const ls = poLines(p)
  if (Array.isArray(p.receipts) && p.receipts.length) return receivedQty(p)
  const share = +p.amount ? Math.min(1, (+p.receivedValue || 0) / +p.amount) : 1
  const r = (q: number, whole: boolean) => (whole ? Math.round(q) : Math.round(q * 100) / 100)
  return ls.map((l) => (['Received', 'Invoiced', 'Paid'].includes(p.status) ? r(+l.qty * share, Number.isInteger(+l.qty)) : 0))
}
/** Quantities sent back to the supplier against each line, over every return. */
export function returnedQty(p: Record<string, any>): number[] {
  return poLines(p).map((_, i) => returnsOf(p).reduce((a, x) => a + (+x.qty?.[i] || 0), 0))
}
/** A debit note: the value of goods sent back, at the PO rate, with the GST on it. */
export function debitOf(p: Record<string, any>): { value: number; gst: number; total: number } {
  const ls = poLines(p), back = returnedQty(p), fx = fxOf(p)
  const value = Math.round(ls.reduce((a, l, i) => a + back[i] * +l.rate, 0) * fx)
  const gst = isImport(p) ? 0 : Math.round(ls.reduce((a, l, i) => a + back[i] * +l.rate * (+l.gstRate || 0) / 100, 0))
  return { value, gst, total: value + gst }
}
/** Save a return to the supplier, numbered as a debit note. */
export function returnPatch(r: Record<string, any>, x: Row): Partial<Row> {
  const ls = poLines(r), now = ls.map((_, i) => Math.max(0, +x[`r${i}`] || 0)), rs = returnsOf(r)
  const number = `DN-${String(r.number).replace(/^PO-/, '')}${rs.length ? `-${rs.length + 1}` : ''}`
  return { returns: [...rs, { on: x.returnedOn, qty: now, reason: x.reason, number, replace: !!x.replace }], debitSettled: false }
}
/** The supplier sends the returned goods again: a new order at the same rate, already agreed, so it goes straight to Ordered. */
export function replacementOf(r: Record<string, any>, ret: Return): Partial<Row> {
  const ls = poLines(r).map((l, i) => ({ ...l, qty: +ret.qty[i] || 0 })).filter((l) => l.qty > 0)
  return { supplier: r.supplier, lines: ls, product: ls[0]?.product, currency: curOf(r), fxRate: r.fxRate, agreement: r.agreement, date: todayISO(), orderedOn: todayISO(), expected: addDays(todayISO(), 7), status: 'Ordered', replaces: r.id, requestedBy: `Replacement for ${ret.number} on ${r.number} (${ret.reason.toLowerCase()})` }
}

/** The message that goes with a PO to the supplier, opened in the owner's own WhatsApp or mail. Nothing is sent from here. */
export function poMessage(p: Row): { subject: string; body: string } {
  const v = vendorOf(p.supplier), ls = poLines(p)
  const body = `Dear ${v?.contact || v?.name || 'Sir/Madam'},\n\nPlease supply the following against our purchase order ${p.number} dated ${fmtDate(p.date)}:\n${ls.map((l) => `- ${l.item} (HSN ${l.hsn || 'to confirm'}): ${num(l.qty)}${l.unit ? ` ${l.unit}` : ''} at ${fmtCur(curOf(p), +l.rate)}${isImport(p) ? '' : ` + ${l.gstRate}% GST`}`).join('\n')}\n\nOrder value ${isImport(p) ? `${fmtCur(curOf(p), +p.fcyValue || ls.reduce((a, l) => a + +l.qty * +l.rate, 0))}. Please send a commercial invoice and packing list for customs.` : `${money(+p.total || +p.amount)} including GST.`} Please deliver by ${p.expected ? fmtDate(p.expected) : 'the agreed date'} to ${SELLER.address}. Payment terms: ${p.terms || v?.terms || '30 days'}.\n\nKindly confirm, and quote ${p.number} on your invoice and delivery challan.\n\nPurchase team, ${SELLER.name} (GSTIN ${SELLER.gstin})`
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
      out.push([fmtDate(p.billDate), v?.name, v?.gstin, p.billNo, p.number, Math.round(+p.billAmount || 0), Math.round((+p.cgst || 0) * ratio), Math.round((+p.sgst || 0) * ratio), Math.round((+p.igst || 0) * ratio), Math.round(+p.billTotal || 0), `${isHeld(p) ? 'On hold' : p.status}${isImport(p) ? ` · import in ${curOf(p)}, IGST paid at customs` : ''}`].map(q).join(','))
    }
    return { name: `Purchase_register_${m}.csv`, text: out.join('\n') + '\n' }
  },
}

/** What each received item really cost once freight, insurance and duty are spread over it. */
const landedSheet: ExportDef = {
  label: 'Landed cost sheet (CSV)',
  hint: 'One row per item received this month: price paid, its share of freight, insurance and customs duty, and the landed cost per unit. Use it to value stock and set selling prices.',
  month: (r) => (r.receivedOn ? String(r.receivedOn).slice(0, 7) : undefined),
  build: (rows, m) => {
    const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const out = [['Received on', 'PO', 'Supplier', 'Item', 'Qty', 'Unit', 'Currency', 'Price per unit (₹)', 'Share of landed costs (₹)', 'Landed cost per unit (₹)', 'Uplift %'].map(q).join(',')]
    for (const p of rows.filter((r) => ['Received', 'Invoiced', 'Paid'].includes(r.status)).sort((a, b) => String(a.receivedOn).localeCompare(String(b.receivedOn))))
      for (const x of landedLines(p)) out.push([fmtDate(p.receivedOn), p.number, vendorOf(p.supplier)?.name, x.l.item, x.l.qty, x.l.unit ?? '', curOf(p), x.unit, x.share, x.landedUnit, x.unit ? Math.round(((x.landedUnit - x.unit) / x.unit) * 1000) / 10 : 0].map(q).join(','))
    return { name: `Landed_costs_${m}.csv`, text: out.join('\n') + '\n' }
  },
}

/** Every price paid for a stock item on orders that went to the supplier, newest first, in rupees per unit. */
export function priceHistory(product: string | undefined, opts: { exclude?: string; from?: string; to?: string } = {}) {
  if (!product) return []
  return getRows('purchaseOrders').filter((p) => ['Ordered', 'Received', 'Invoiced', 'Paid'].includes(p.status) && p.id !== opts.exclude && (!opts.from || p.date >= opts.from) && (!opts.to || p.date <= opts.to))
    // Imports are compared at landed cost (freight and duty in), as entered or else estimated, so they line up with Indian prices.
    .flatMap((p) => { const imp = isImport(p), ll = imp && landedOf(p) > 0 ? landedLines(p) : null; return poLines(p).map((l, i) => ({ l, i })).filter(({ l }) => l.product === product && +l.qty > 0).map(({ l, i }) => ({ date: String(p.date), number: String(p.number), supplier: String(p.supplier), qty: +l.qty, rate: Math.round((ll ? ll[i].landedUnit : +l.rate * fxOf(p) * (imp ? IMPORT_UPLIFT : 1)) * 100) / 100, imp })) })
    .sort((a, b) => b.date.localeCompare(a.date))
}
/** Quantity-weighted average price over a set of history entries. */
const avgRate = (h: { qty: number; rate: number }[]) => { const q = h.reduce((a, x) => a + x.qty, 0); return q ? Math.round((h.reduce((a, x) => a + x.qty * x.rate, 0) / q) * 100) / 100 : 0 }
/** How an open order's prices compare with the last price paid for each item. */
export function vsLastPaid(p: Record<string, any>) {
  const fx = fxOf(p) * (isImport(p) ? IMPORT_UPLIFT : 1)
  return poLines(p).map((l) => { const last = priceHistory(l.product, { exclude: p.id, to: p.date || todayISO() })[0]; const rate = +l.rate * fx; return last ? { l, last, rate, pct: Math.round(((rate - last.rate) / last.rate) * 1000) / 10 } : null }).filter(Boolean) as { l: Line; last: ReturnType<typeof priceHistory>[number]; rate: number; pct: number }[]
}
/** Items whose average price over the last 90 days is up on the 90 days before. */
export function priceCreep(minPct = 8) {
  const t = todayISO(), mid = addDays(t, -90), start = addDays(t, -180)
  return getRows('products').map((prod) => {
    const now = priceHistory(prod.id, { from: mid }), before = priceHistory(prod.id, { from: start, to: addDays(mid, -1) })
    const a = avgRate(now), b = avgRate(before)
    return a && b ? { prod, now: a, before: b, pct: Math.round(((a - b) / b) * 1000) / 10 } : null
  }).filter((x): x is NonNullable<typeof x> => !!x && x.pct >= minPct).sort((x, y) => y.pct - x.pct)
}

/** Money paid to the supplier before the bill, in rupees. */
export function advanceOf(p: Record<string, any>): number {
  return Math.round((Array.isArray(p.advances) ? p.advances : []).reduce((a: number, x: { amount?: number }) => a + (+x.amount! || 0), 0))
}

// ---- TDS on supplier payments ----
/** Kinds of payment that need tax deducted at source before the supplier is paid. */
export const TDS_KINDS = ['None', 'Goods purchase', 'Contractor work', 'Professional fees', 'Technical services', 'Machinery rent']
/** Rates and limits as the income-tax rules set them for 2025-26 (the 1961 Act's sections 194Q, 194C, 194J and 194-I). Confirm with your accountant before relying on them. */
const TDS_RULES: Record<string, { rate: number; noPan: number; single?: number; year?: number; overYear?: boolean }> = {
  'Goods purchase': { rate: 0.1, noPan: 5, year: 5000000, overYear: true },
  'Contractor work': { rate: 2, noPan: 20, single: 30000, year: 100000 },
  'Professional fees': { rate: 10, noPan: 20, year: 50000 },
  'Technical services': { rate: 2, noPan: 20, year: 50000 },
  'Machinery rent': { rate: 2, noPan: 20, single: 50000 },
}
const TDS_BY_CATEGORY: Record<string, string> = { 'Raw Material': 'Goods purchase', Packaging: 'Goods purchase', Machinery: 'Goods purchase', Logistics: 'Contractor work', Services: 'Contractor work' }
type Find = (vid: string) => Record<string, any> | undefined
/** The supplier's PAN, read from its GSTIN (characters 3 to 12). */
export const panOf = (v?: Record<string, any>) => { const g = String(v?.gstin ?? '').toUpperCase(); return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]/.test(g) ? g.slice(2, 12) : '' }
/** Indian financial year of a date, e.g. "2026-27". */
export const fyOf = (iso?: string) => { if (!iso) return ''; const y = +iso.slice(0, 4), s = +iso.slice(5, 7) >= 4 ? y : y - 1; return `${s}-${String(s + 1).slice(2)}` }
/** TDS deducted in a month is deposited by the 7th of the next month; March's by 30 April. */
export const tdsDueOf = (paidOn: string) => { const y = +paidOn.slice(0, 4), m = +paidOn.slice(5, 7); return m === 3 ? `${y}-04-30` : m === 12 ? `${y + 1}-01-07` : `${y}-${String(m + 1).padStart(2, '0')}-07` }
export const tdsKindOf = (p: Record<string, any>, find: Find = vendorOf) => p.tdsKind || (isImport(p) ? 'None' : TDS_BY_CATEGORY[find(p.supplier)?.category] ?? 'Goods purchase')
/** What the bill is worth for TDS: before GST, less goods sent back unless the bill already leaves them out. */
const tdsBaseOf = (p: Record<string, any>) => { const d = debitOf(p); return Math.max(0, Math.round((+p.billAmount || 0) - (d.total > 0 && !p.billNet ? d.value : 0))) }
/** The tax to deduct from this bill, counting this supplier's earlier bills of the same kind in the same financial year. */
export function tdsOf(p: Record<string, any>, kind = tdsKindOf(p), list: Record<string, any>[] = getRows('purchaseOrders'), find: Find = vendorOf) {
  const none = { kind, base: 0, rate: 0, amount: 0, note: '' }
  if (isImport(p)) return { ...none, kind: 'None', note: 'Supplier abroad: tax on payments abroad follows a different rule, so ask your accountant.' }
  const rule = TDS_RULES[kind]; if (!rule) return { ...none, kind: 'None' }
  const base = tdsBaseOf(p); if (!base) return none
  const pan = panOf(find(p.supplier)), when = String(p.billDate || todayISO()), fy = fyOf(when)
  const rate = !pan ? rule.noPan : kind === 'Contractor work' && 'PH'.includes(pan[3]) ? 1 : rule.rate
  const earlier = list.filter((q) => q.id !== p.id && q.supplier === p.supplier && q.billAmount && q.status !== 'Cancelled' && fyOf(q.billDate) === fy && tdsKindOf(q, find) === kind && (String(q.billDate) < when || (q.billDate === when && String(q.id) < String(p.id))))
  const before = earlier.reduce((a, q) => a + tdsBaseOf(q), 0)
  let taxed = 0, note = ''
  if (rule.overYear) {
    taxed = Math.max(0, before + base - rule.year!) - Math.max(0, before - rule.year!)
    if (!taxed) note = `No TDS until purchases from this supplier pass ${money(rule.year!)} this year (${money(before + base)} so far), and only if your turnover last year was over ₹10 crore.`
  } else if ((rule.single && base > rule.single) || (rule.year && before + base > rule.year)) {
    // Once the year's total crosses the limit, TDS is due on the earlier untaxed bills too.
    const missed = rule.year && before <= rule.year ? earlier.filter((q) => q.status === 'Paid' && !(+q.tds > 0)).reduce((a, q) => a + tdsBaseOf(q), 0) : 0
    taxed = base + missed
    if (missed) note = `Includes ${money(missed)} of earlier bills this year, because the yearly limit of ${money(rule.year!)} is now crossed.`
  } else note = `Below the limit${rule.single ? ` of ${money(rule.single)} a bill` : ''}${rule.year ? `${rule.single ? ' and' : ' of'} ${money(rule.year)} a year` : ''}, so no TDS.`
  return { kind, base: taxed, rate, amount: Math.round((taxed * rate) / 100), note: !pan && taxed ? `No PAN on file for this supplier, so the higher rate of ${rate}% applies.` : note }
}
/** One line for the payment screen: what to deduct and what reaches the supplier. */
export function tdsLine(p: Record<string, any>) {
  const t = tdsOf(p), owed = p.toPay ?? p.billTotal ?? 0
  if (!t.amount) return t.note ? `TDS: none. ${t.note}` : ''
  return `Deduct TDS of ${money(t.amount)} (${t.rate}% of ${money(t.base)}, ${t.kind.toLowerCase()}) and send ${money(Math.max(0, owed - t.amount))} to the supplier.${t.note ? ' ' + t.note : ''} Deposit it with the government by ${fmtDate(tdsDueOf(todayISO()))}.`
}

/** TDS deducted from supplier payments: for the challan, the quarterly return and Form 16A. */
const tdsRegister: ExportDef = {
  label: 'TDS on supplier payments (CSV)',
  hint: 'One row per supplier payment this month with tax deducted: PAN, kind of payment, amount, rate, TDS, deposit due date and challan. Your accountant uses it for the challan, the quarterly TDS return (Form 26Q) and the Form 16A certificates you give suppliers.',
  month: (r) => (r.status === 'Paid' && +r.tds > 0 && r.paidOn ? String(r.paidOn).slice(0, 7) : undefined),
  build: (rows, m) => {
    const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const out = [['Paid on', 'PO', 'Supplier', 'PAN', 'Kind of payment', 'Bill no.', 'Amount before GST (₹)', 'Rate %', 'TDS (₹)', 'Paid to supplier (₹)', 'Deposit due', 'Challan', 'Deposited on'].map(q).join(',')]
    for (const p of rows.filter((p) => p.status === 'Paid' && +p.tds > 0 && String(p.paidOn).slice(0, 7) === m).sort((a, b) => String(a.paidOn).localeCompare(String(b.paidOn)))) {
      const v = vendorOf(p.supplier), paid = p.paidAmount ?? Math.max(0, (+p.billTotal || 0) - (p.debitNote === 'Deducted from bill' && !p.billNet ? +p.debitTotal || 0 : 0) - advanceOf(p) - +p.tds)
      out.push([fmtDate(p.paidOn), p.number, v?.name, panOf(v), p.tdsKind ?? tdsKindOf(p), p.billNo ?? '', p.tdsBase ?? '', p.tdsRate ?? '', p.tds, paid, fmtDate(tdsDueOf(p.paidOn)), p.tdsChallan ?? '', p.tdsDepositedOn ? fmtDate(p.tdsDepositedOn) : 'Not yet'].map(q).join(','))
    }
    return { name: `TDS_supplier_payments_${m}.csv`, text: out.join('\n') + '\n' }
  },
}

/** Debit notes raised on returns: the GST to reverse from input credit and the amounts to get back. */
const debitNotes: ExportDef = {
  label: 'Debit notes for returns (CSV)',
  hint: 'One row per return sent back this month: debit note number, supplier GSTIN, taxable value and GST. Your accountant reverses this input credit, and the supplier shows it as a credit note on GSTR-1.',
  month: (r) => { const rs = returnsOf(r); return rs.length ? String(rs[rs.length - 1].on).slice(0, 7) : undefined },
  build: (rows, m) => {
    const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const out = [['Returned on', 'Debit note', 'Supplier', 'Supplier GSTIN', 'PO', 'Against bill', 'Items', 'Reason', 'Taxable value', 'GST', 'Total', 'How settled'].map(q).join(',')]
    for (const p of rows) for (const x of returnsOf(p).filter((x) => String(x.on).slice(0, 7) === m)) {
      const d = debitOf({ ...p, returns: [x] }), v = vendorOf(p.supplier), items = poLines(p).map((l, i) => (+x.qty[i] ? `${l.item} × ${num(+x.qty[i])}` : '')).filter(Boolean).join('; ')
      out.push([fmtDate(x.on), x.number, v?.name, v?.gstin, p.number, p.billNo ?? '', items, x.reason, d.value, d.gst, d.total, (p.status === 'Paid' ? (p.paidNet ? 'Deducted from payment' : p.debitSettled ? `Settled ${p.debitRef ?? ''}`.trim() : 'To recover') : 'Deduct from bill') + (x.replace ? '; goods sent again on a new order' : '')].map(q).join(','))
    }
    return { name: `Debit_notes_${m}.csv`, text: out.join('\n') + '\n' }
  },
}

/** What was bought per item over six months: quantities, spend and how the price moved. */
const purchaseAnalysis: ExportDef = {
  label: 'Purchase analysis by item (CSV)',
  hint: 'One row per stock item bought in the six months up to this month: quantity, spend, average, lowest, highest and last price, how many suppliers, and the change in average price against the three months before. Imports are counted at landed cost.',
  month: (r) => (r.date && ['Ordered', 'Received', 'Invoiced', 'Paid'].includes(r.status) ? String(r.date).slice(0, 7) : undefined),
  build: (_rows, m) => {
    const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`, end = addDays(`${m}-01`, 40).slice(0, 7) + '-01'
    const to = addDays(end, -1), from = addDays(end, -182), mid = addDays(end, -91)
    const out = [['Item', 'Unit', 'Orders', 'Quantity', 'Spend before GST (₹)', 'Average price (₹)', 'Lowest (₹)', 'Highest (₹)', 'Last price (₹)', 'Last bought', 'Suppliers', 'Average, last 3 months (₹)', 'Average, 3 months before (₹)', 'Change %'].map(q).join(',')]
    for (const prod of getRows('products')) {
      const h = priceHistory(prod.id, { from, to }); if (!h.length) continue
      const recent = h.filter((x) => x.date >= mid), older = h.filter((x) => x.date < mid), a = avgRate(recent), b = avgRate(older)
      out.push([prod.name, prod.unit ?? '', h.length, h.reduce((s, x) => s + x.qty, 0), Math.round(h.reduce((s, x) => s + x.qty * x.rate, 0)), avgRate(h), Math.min(...h.map((x) => x.rate)), Math.max(...h.map((x) => x.rate)), h[0].rate, fmtDate(h[0].date), new Set(h.map((x) => x.supplier)).size, a || '', b || '', a && b ? Math.round(((a - b) / b) * 1000) / 10 : ''].map(q).join(','))
    }
    return { name: `Purchase_analysis_to_${m}.csv`, text: out.join('\n') + '\n' }
  },
}

export const purchaseOrders: Entity = {
  key: 'purchaseOrders', label: 'Purchase order', plural: 'Purchase Orders', icon: 'cart', printable: true, description: 'Every order from request to payment, with GST line items, the goods received and the supplier bill checked against the PO.',
  nudge: poNudge,
  titleField: 'number', subtitleField: 'supplier', autoCode: { field: 'number', prefix: 'PO-', pad: 4 }, kanban: 'status', defaultSort: { key: 'date', dir: 'desc' },
  exports: [purchaseRegister, landedSheet, debitNotes, purchaseAnalysis, tdsRegister], seedAfter: ['priceLists', 'agreements'], afterWrite: (p) => { if (p.agreement) patchRow('agreements', p.agreement, {}) },
  actions: [
    { label: 'Approve', icon: 'check', tone: 'green', toast: 'Approved: ready to send to the supplier', when: (r) => r.status === 'Draft', patch: () => ({ status: 'Approved' }) },
    { label: 'Use the supplier’s list prices', icon: 'rupee', tone: 'green', verb: 'repriced at list on',
      toast: 'Lines repriced at the supplier’s price list', when: (r) => ['Draft', 'Approved'].includes(r.status) && priceGapOf(r) > 0,
      form: { title: (r) => `Reprice ${r.number} at list`, submit: 'Use list prices', fields: [],
        note: (r) => `${vendorOf(r.supplier)?.name ?? 'The supplier'}’s own price list is lower on ${poLines(r).filter((l) => { const lp = listPrice(r.supplier, l.product, +l.qty, curOf(r)); return lp && +l.rate > +lp.price * 1.005 }).map((l) => l.item).join(', ')}. Repricing saves ${money(priceGapOf(r))} before GST. Tell the supplier when you send the order.` },
      patch: (r) => ({ lines: atListPrices(r) }) },
    { label: 'Mark sent to supplier', icon: 'zap', tone: 'blue', toast: 'Marked as ordered', when: (r) => r.status === 'Approved', patch: () => ({ status: 'Ordered', orderedOn: todayISO() }) },
    { label: (r) => (Array.isArray(r.receipts) && r.receipts.length ? 'Receive more goods (GRN)' : 'Receive goods (GRN)'), icon: 'truck', tone: 'blue', toast: 'Goods receipt saved', when: (r) => r.status === 'Ordered',
      form: {
        title: (r) => `Goods received against ${r.number}`, submit: 'Save goods receipt',
        note: (r) => `Enter what arrived today against each item.${Array.isArray(r.receipts) && r.receipts.length ? ' Earlier deliveries are already counted.' : ''} The order stays open until everything is in. If the rest isn’t coming, tick the last box: the bill is checked against what arrived and you can raise a backorder.`,
        fields: (r) => { const got = receivedQty(r); return [
          ...poLines(r).map((l, i) => ({ key: `q${i}`, label: `${l.item}: ${num(+l.qty)}${l.unit ? ` ${l.unit}` : ''} ordered${got[i] ? `, ${num(got[i])} in so far` : ''}`, type: 'number' as const })),
          { key: 'receivedOn', label: 'Received on', type: 'date' as const },
          { key: 'closeShort', label: 'Nothing more is coming on this order', type: 'boolean' as const },
        ] },
        defaults: (r) => { const got = receivedQty(r); return { ...Object.fromEntries(poLines(r).map((l, i) => [`q${i}`, Math.max(0, Math.round((+l.qty - got[i]) * 100) / 100)])), receivedOn: todayISO() } },
        validate: (x, r) => {
          const ls = poLines(r), got = receivedQty(r), now = ls.map((_, i) => +x[`q${i}`] || 0)
          if (now.some((q) => q < 0)) return 'Quantities can’t be negative.'
          if (!now.some((q) => q > 0) && !x.closeShort) return 'Enter what arrived, or tick that nothing more is coming.'
          const over = ls.find((l, i) => got[i] + now[i] > +l.qty * 1.02)
          return over ? `That is more ${over.item} than was ordered. Check the delivery note.` : !x.receivedOn ? 'Pick the date it arrived.' : null
        },
      },
      patch: (r, x) => receiptPatch(r, x) },
    { label: 'Raise backorder for the rest', icon: 'cart', tone: 'blue', toast: 'Backorder raised for what didn’t arrive', verb: 'raised a backorder from',
      when: (r) => ['Received', 'Invoiced', 'Paid'].includes(r.status) && !r.backorder && (+r.receivedValue || 0) < (+r.amount || 0) * (1 - TOLERANCE),
      run: (r, ctx) => { ctx.save('purchaseOrders', backorderOf(r)); ctx.save('purchaseOrders', { ...r, backorder: true }) } },
    { label: 'Return goods to supplier', icon: 'truck', tone: 'red', verb: 'returned goods to the supplier on', toast: 'Return saved with a debit note',
      when: (r) => ['Received', 'Invoiced', 'Paid'].includes(r.status) || (r.status === 'Ordered' && Array.isArray(r.receipts) && r.receipts.length > 0),
      form: {
        title: (r) => `Return goods on ${r.number}`, submit: 'Save return and debit note',
        note: (r) => `Enter what goes back to ${vendorOf(r.supplier)?.name ?? 'the supplier'}. A debit note is raised at the PO rate${isImport(r) ? '' : ' with its GST'}. ${['Invoiced', 'Paid'].includes(r.status) ? (r.status === 'Paid' ? 'The bill is already paid, so the amount is to be recovered from the supplier.' : 'It comes off what you pay on the bill.') : 'Deduct it when the bill comes in.'} If the supplier is sending the goods again, tick the last box and a replacement order is raised.`,
        fields: (r) => { const got = inQty(r), back = returnedQty(r); return [
          ...poLines(r).map((l, i) => ({ key: `r${i}`, label: `${l.item}: ${num(got[i])}${l.unit ? ` ${l.unit}` : ''} received${back[i] ? `, ${num(back[i])} already returned` : ''}`, type: 'number' as const })),
          { key: 'reason', label: 'Reason', type: 'select' as const, options: RETURN_REASONS },
          { key: 'returnedOn', label: 'Sent back on', type: 'date' as const },
          { key: 'replace', label: 'The supplier will send these again', type: 'boolean' as const },
        ] },
        defaults: (r) => ({ ...Object.fromEntries(poLines(r).map((_, i) => [`r${i}`, 0])), reason: RETURN_REASONS[0], returnedOn: todayISO() }),
        validate: (x, r) => {
          const ls = poLines(r), got = inQty(r), back = returnedQty(r), now = ls.map((_, i) => +x[`r${i}`] || 0)
          if (now.some((q) => q < 0)) return 'Quantities can’t be negative.'
          if (!now.some((q) => q > 0)) return 'Enter how much is going back.'
          const over = ls.find((l, i) => back[i] + now[i] > got[i] + 0.001)
          return over ? `More ${over.item} than was received. Check the quantity.` : !x.reason ? 'Pick a reason.' : !x.returnedOn ? 'Pick the date it went back.' : null
        },
      },
      run: (r, ctx, x) => { const patch = returnPatch(r, x), ret = (patch.returns as Return[]).slice(-1)[0]; ctx.save('purchaseOrders', { ...r, ...patch }); if (ret.replace) ctx.save('purchaseOrders', replacementOf(r, ret)) } },
    { label: 'Debit note settled by the supplier', icon: 'check', tone: 'green', verb: 'settled the debit note on', toast: 'Debit note marked settled',
      when: (r) => r.status === 'Paid' && returnsOf(r).length > 0 && !r.debitSettled,
      form: { title: (r) => `Settle debit note on ${r.number}`, submit: 'Mark settled', fields: [{ key: 'debitRef', label: 'Refund UTR, or the bill it was adjusted against', type: 'text' }],
        note: (r) => `${money(debitOf(r).total)} is due back from ${vendorOf(r.supplier)?.name ?? 'the supplier'} for goods returned after the bill was paid. Mark it settled once they refund it or take it off a later bill.` },
      patch: (_r, x) => ({ debitSettled: true, debitRef: x.debitRef }) },
    { label: 'Enter supplier bill', icon: 'receipt', tone: 'blue', toast: 'Bill saved and checked against the PO and goods received', when: (r) => r.status === 'Received',
      form: {
        title: (r) => `Supplier bill for ${r.number}`, submit: 'Save and check bill',
        note: (r) => isImport(r)
          ? `PO ${fmtCur(curOf(r), r.fcyValue)}, goods received ${fmtCur(curOf(r), (+r.receivedValue || +r.amount) / fxOf(r))}. Enter the invoice in ${curOf(r)} and the rate your bank used; the difference from the PO rate shows as an exchange gain or loss. Payment terms: ${r.terms || 'Advance'}.`
          : `PO ${money(r.amount)}, goods received ${money(r.receivedValue || r.amount)}, both before GST. A bill more than 2% above either is held for you to check. Payment terms: ${r.terms || '30 days'}.${returnsOf(r).length ? ` Goods worth ${money(debitOf(r).value)} were sent back; unless the bill already leaves them out, the debit note comes off what you pay.` : ''}`,
        fields: (r) => [{ key: 'billNo', label: 'Supplier invoice no.', type: 'text' }, { key: 'billDate', label: 'Bill date', type: 'date' },
          ...(isImport(r) ? [{ key: 'billFcy', label: `Invoice amount (${curOf(r)})`, type: 'number' as const }, { key: 'billFx', label: `₹ per ${curOf(r)} on the bill`, type: 'number' as const, hint: 'From your bank’s advice or the customs Bill of Entry' }] : [{ key: 'billAmount', label: 'Bill amount before GST (₹)', type: 'money' as const }]),
          ...(returnsOf(r).length ? [{ key: 'billNet', label: `This bill already leaves out the goods sent back (debit note ${money(debitOf(r).total)})`, type: 'boolean' as const }] : [])],
        defaults: (r) => isImport(r) ? { billFcy: Math.round(((+r.receivedValue || +r.amount) / fxOf(r)) * 100) / 100, billFx: fxOf(r), billDate: todayISO() } : { billAmount: r.receivedValue || r.amount, billDate: todayISO() },
        validate: (x, r) => !String(x.billNo ?? '').trim() ? 'Add the supplier invoice number.' : !x.billDate ? 'Pick the bill date.' : isImport(r) ? (!(+x.billFcy > 0) ? `Enter the invoice amount in ${curOf(r)}.` : !(+x.billFx > 0) ? 'Enter the exchange rate.' : null) : !(+x.billAmount > 0) ? 'Enter the bill amount.' : null,
      },
      patch: (r, x) => ({ status: 'Invoiced', billNo: x.billNo, billDate: x.billDate, billNet: !!x.billNet, ...(isImport(r) ? { billFcy: +x.billFcy, billFx: +x.billFx, billAmount: Math.round(+x.billFcy * +x.billFx) } : { billAmount: +x.billAmount }) }) },
    { label: 'Add freight, duty and other costs', icon: 'calc', tone: 'slate', toast: 'Landed costs saved and spread over the items', verb: 'added landed costs to',
      when: (r) => ['Ordered', 'Received', 'Invoiced', 'Paid'].includes(r.status),
      form: {
        title: (r) => `Landed costs on ${r.number}`, submit: 'Save costs',
        note: (r) => `What it cost to bring these goods in, in rupees, before GST. They are spread over the items by value so stock is valued at what it really cost.${isImport(r) ? ' Enter basic customs duty and social welfare surcharge from the Bill of Entry; the IGST paid at customs is input credit, so leave it out.' : ''}`,
        fields: (r) => [{ key: 'freight', label: 'Freight (₹)', type: 'money' }, { key: 'insurance', label: 'Insurance (₹)', type: 'money' }, ...(isImport(r) ? [{ key: 'customsDuty', label: 'Customs duty (₹)', type: 'money' as const }] : []), { key: 'otherCharges', label: 'Other: clearing, loading, octroi (₹)', type: 'money' }],
        defaults: (r) => ({ freight: r.freight, insurance: r.insurance, customsDuty: r.customsDuty, otherCharges: r.otherCharges }),
        validate: (x) => ['freight', 'insurance', 'customsDuty', 'otherCharges'].some((k) => +x[k] < 0) ? 'Costs can’t be negative.' : null,
      },
      patch: (_r, x) => ({ freight: +x.freight || 0, insurance: +x.insurance || 0, customsDuty: +x.customsDuty || 0, otherCharges: +x.otherCharges || 0, costsUpdated: false }) },
    { label: 'Update stock costs to landed cost', icon: 'package', tone: 'slate', toast: 'Stock item costs updated to what they cost landed', verb: 'updated stock costs from',
      when: (r) => ['Received', 'Invoiced', 'Paid'].includes(r.status) && landedOf(r) > 0 && !r.costsUpdated && poLines(r).some((l) => l.product),
      form: { title: (r) => `Update stock costs from ${r.number}`, submit: 'Update costs', fields: [],
        note: (r) => `${landedLines(r).filter((x) => x.l.product).map((x) => `${x.l.item}: ${fmtCur('INR', x.unit)} → ${fmtCur('INR', x.landedUnit)} per ${x.l.unit || 'unit'}`).join('; ')}. Stock value and margins then use these costs.` },
      run: (r, ctx) => {
        for (const x of landedLines(r)) { const prod = x.l.product ? getRows('products').find((q) => q.id === x.l.product) : undefined; if (prod && x.landedUnit > 0) ctx.save('products', { ...prod, cost: x.landedUnit }) }
        ctx.save('purchaseOrders', { ...r, costsUpdated: true })
      } },
    { label: 'Record payment', icon: 'cash', tone: 'green', toast: 'Payment recorded', verb: 'recorded a payment on', when: (r) => r.status === 'Invoiced' && !isHeld(r), form: payForm(false), patch: (r, x) => paidPatch(x, r) },
    { label: 'Pay despite mismatch', icon: 'cash', tone: 'slate', toast: 'Paid despite the mismatch: noted in the activity log', verb: 'paid despite a bill mismatch on', when: (r) => isHeld(r), form: payForm(true), patch: (r, x) => paidPatch(x, r) },
    { label: 'Record advance payment', icon: 'cash', tone: 'slate', verb: 'recorded an advance on', toast: 'Advance recorded: it comes off the bill',
      when: (r) => ['Approved', 'Ordered', 'Received'].includes(r.status) && advanceOf(r) < +r.total,
      form: {
        title: (r) => `Advance to ${vendorOf(r.supplier)?.name ?? 'the supplier'} on ${r.number}`, submit: 'Record advance',
        note: (r) => `Order total ${money(r.total)} including GST${advanceOf(r) ? `, of which ${money(advanceOf(r))} is already paid in advance` : ''}. Payment terms: ${r.terms || '30 days'}. Record what you paid from your bank; nothing is paid from here. It comes off the bill when the bill is entered.`,
        fields: [{ key: 'amount', label: 'Amount paid (₹)', type: 'money' }, { key: 'paidOn', label: 'Paid on', type: 'date' }, { key: 'payMode', label: 'Mode', type: 'select', options: PAY_MODES }, { key: 'payRef', label: 'UTR / cheque no.', type: 'text', hint: 'Not needed for cash' }],
        defaults: (r) => ({ amount: Math.max(0, Math.round((r.terms === 'Advance' ? +r.total : +r.total * 0.3) - advanceOf(r))), paidOn: todayISO(), payMode: 'NEFT' }),
        validate: (x, r) => !(+x.amount > 0) ? 'Enter the amount paid.' : +x.amount + advanceOf(r) > +r.total + 1 ? `That is more than the order total of ${money(r.total)}.` : !x.paidOn ? 'Pick the date you paid.' : x.payMode !== 'Cash' && !String(x.payRef ?? '').trim() ? 'Add the UTR or cheque number.' : null,
      },
      patch: (r, x) => ({ advances: [...(Array.isArray(r.advances) ? r.advances : []), { on: x.paidOn, amount: Math.round(+x.amount), ref: x.payMode === 'Cash' ? 'Cash' : `${x.payMode} ${String(x.payRef ?? '').trim()}` }] }) },
    { label: 'Advance refunded by the supplier', icon: 'check', tone: 'green', verb: 'settled the extra advance on', toast: 'Extra advance marked settled',
      when: (r) => +r.advanceExcess > 0 && !r.advanceSettled,
      form: { title: (r) => `Settle the extra advance on ${r.number}`, submit: 'Mark settled', fields: [{ key: 'advanceRef', label: 'Refund UTR, or the bill it was adjusted against', type: 'text' }],
        note: (r) => `You paid ${money(advanceOf(r))} in advance${r.status === 'Cancelled' ? ' on an order that was cancelled' : `, ${money(r.advanceExcess)} more than the bill`}. Mark it settled once ${vendorOf(r.supplier)?.name ?? 'the supplier'} refunds it or takes it off a later bill.` },
      patch: (_r, x) => ({ advanceSettled: true, advanceRef: x.advanceRef }) },
    { label: 'Mark TDS deposited', icon: 'check', tone: 'green', verb: 'recorded the TDS deposit on', toast: 'TDS deposit recorded',
      when: (r) => r.status === 'Paid' && +r.tds > 0 && !r.tdsChallan,
      form: { title: (r) => `TDS deposit for ${r.number}`, submit: 'Mark deposited', fields: [{ key: 'tdsChallan', label: 'Challan no. (BSR code and serial)', type: 'text' }, { key: 'tdsDepositedOn', label: 'Deposited on', type: 'date' }],
        defaults: () => ({ tdsDepositedOn: todayISO() }),
        note: (r) => `${money(+r.tds)} was deducted from the payment to ${vendorOf(r.supplier)?.name ?? 'the supplier'} on ${fmtDate(r.paidOn)}. It was due to the government by ${fmtDate(tdsDueOf(r.paidOn))}; late deposit carries interest of 1.5% a month. This only records a deposit you made.`,
        validate: (x) => !String(x.tdsChallan ?? '').trim() ? 'Add the challan number.' : !x.tdsDepositedOn ? 'Pick the date it was deposited.' : null },
      patch: (_r, x) => ({ tdsChallan: String(x.tdsChallan).trim(), tdsDepositedOn: x.tdsDepositedOn }) },
    { label: 'Cancel PO', icon: 'flag', tone: 'red', when: (r) => ['Draft', 'Approved', 'Ordered'].includes(r.status), patch: () => ({ status: 'Cancelled' }) },
  ],
  fields: [
    f.code('number', 'PO #'), f.ref('supplier', 'Supplier', 'vendors', { required: true }), f.calc('items', 'Items', 'text'),
    { key: 'lines', label: 'Items', type: 'lines', required: true, hideInTable: true, party: { field: 'supplier', entity: 'vendors', label: 'Supplier' }, rateField: 'cost', currency: { field: 'currency', fx: 'fxRate' } },
    f.sel('currency', 'Currency', CURRENCIES, { hideInTable: true, hint: 'INR for Indian suppliers. For an import, pick the supplier’s currency: no GST is added and IGST is paid at customs' }),
    f.num('fxRate', '₹ per unit of currency', { hideInTable: true, hint: 'Imports only. Left blank, a recent indicative rate is used' }),
    f.calc('fcyValue', 'Value in supplier’s currency', 'number', { hideInTable: true }),
    f.ref('product', 'Stock item', 'products', { hideInTable: true, hideInForm: true }),
    f.ref('agreement', 'Supplier contract', 'agreements', { hideInTable: true, hint: 'Pick the rate contract this order is called off against: the order is checked against its rate and counts towards its quantity' }),
    f.text('requestedBy', 'Requested by', { hideInTable: true }),
    f.date('date', 'PO date', { required: true }), f.date('expected', 'Expected by'),
    f.sel('terms', 'Payment terms', TERMS, { hideInTable: true, hint: 'Left blank, the supplier’s usual terms apply' }),
    f.calc('amount', 'PO value (before GST)', 'money'), f.calc('total', 'Total incl. GST', 'money', { hideInTable: true }),
    f.calc('priceCheck', 'Price list check', 'select', { options: ['No price list', 'At list price', 'Above list price', 'Above contract rate'], hideInTable: true, filter: true }),
    f.money('freight', 'Freight (₹)', { hideInTable: true }), f.money('insurance', 'Insurance (₹)', { hideInTable: true }),
    f.money('customsDuty', 'Customs duty (₹)', { hideInTable: true, hint: 'Imports: basic duty and surcharge. Leave out IGST, which is input credit' }), f.money('otherCharges', 'Other landed costs (₹)', { hideInTable: true }),
    f.calc('landedTotal', 'Landed cost (₹, before GST)', 'money', { hideInTable: true }),
    f.hidden('gst', 'GST', 'money'), f.hidden('cgst', 'CGST', 'money'), f.hidden('sgst', 'SGST', 'money'), f.hidden('igst', 'IGST', 'money'),
    f.money('receivedValue', 'Goods received (₹)', { hideInTable: true, hideInForm: true }), f.date('receivedOn', 'Received on', { hideInTable: true, hideInForm: true }),
    f.text('billNo', 'Supplier invoice no.', { hideInTable: true, hideInForm: true }), f.date('billDate', 'Bill date', { hideInTable: true, hideInForm: true }),
    f.money('billAmount', 'Bill amount before GST (₹)', { hideInTable: true, hideInForm: true }),
    f.num('billFcy', 'Invoice in supplier’s currency', { hideInTable: true, hideInForm: true }), f.num('billFx', '₹ rate on the bill', { hideInTable: true, hideInForm: true }),
    f.calc('fxDiff', 'Exchange loss (+) or gain (−), ₹', 'money', { hideInTable: true }), f.calc('billTotal', 'Bill total incl. GST', 'money', { hideInTable: true }),
    f.calc('dueOn', 'Payment due', 'date', { hideInTable: true }),
    f.calc('returnedValue', 'Returned to supplier (₹, before GST)', 'money', { hideInTable: true }), f.calc('debitTotal', 'Debit note incl. GST', 'money', { hideInTable: true }),
    f.calc('debitNote', 'Debit note', 'select', { options: ['None', 'Deduct from bill', 'Deducted from bill', 'To recover', 'Settled'], hideInTable: true, filter: true }),
    f.calc('toPay', 'To pay (after debit notes and advances)', 'money', { hideInTable: true }),
    f.calc('advancePaid', 'Paid in advance (₹)', 'money', { hideInTable: true }), f.calc('advanceExcess', 'Advance to get back (₹)', 'money', { hideInTable: true }), f.hidden('advanceRef', 'Advance settled by', 'text'), f.hidden('debitRef', 'Debit note settled by', 'text'), f.ref('replaces', 'Replacement for', 'purchaseOrders', { hideInTable: true, hideInForm: true }),
    f.date('paidOn', 'Paid on', { hideInTable: true, hideInForm: true }), f.text('payRef', 'Payment reference', { hideInTable: true, hideInForm: true }),
    f.sel('tdsKind', 'TDS type', TDS_KINDS, { hideInTable: true, hint: 'Tax you deduct from the payment and deposit with the government. Left blank, it follows the supplier’s category' }),
    f.money('tds', 'TDS deducted (₹)', { hideInTable: true, hideInForm: true }), f.calc('tdsStatus', 'TDS deposit', 'select', { options: ['To deposit', 'Deposited'], hideInTable: true }), f.calc('tdsDueOn', 'TDS deposit due', 'date', { hideInTable: true }),
    f.hidden('tdsChallan', 'TDS challan', 'text'), f.hidden('tdsDepositedOn', 'TDS deposited on', 'date'), f.hidden('paidAmount', 'Paid to supplier', 'money'),
    f.calc('receipt', 'Delivery', 'select', { options: ['Not received', 'Part received', 'Received in full', 'Closed short', 'Cancelled'], hideInTable: true, filter: true }),
    f.calc('match', 'Bill check', 'select', { options: ['Not received', 'Awaiting bill', 'Matched', 'Bill above PO', 'Short delivery', 'Billed for goods not received'], filter: true }),
    f.hidden('approvalDays', 'Approval days'), f.hidden('orderedOn', 'Ordered on', 'date'),
    f.sel('status', 'Stage', PO_STATUS, { tabs: true, required: true }),
  ],
  compute: (p) => {
    const lines = poLines(p), v = vendorOf(p.supplier), t = gstTotals(lines, v?.gstin), terms = p.terms || v?.terms || '30 days'
    const cur = curOf(p), imp = cur !== 'INR', fx = fxOf(p)
    // An import is priced in the supplier's currency with no GST: the rupee value uses the order's exchange rate.
    const amount = imp ? Math.round(t.taxable * fx) : t.taxable, tax = imp ? { gst: 0, cgst: 0, sgst: 0, igst: 0, total: amount } : { gst: t.tax, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total }
    const billTotal = p.billAmount && t.taxable ? (imp ? Math.round(+p.billAmount) : Math.round(+p.billAmount * (t.total / t.taxable))) : undefined
    const rs = Array.isArray(p.receipts) && p.receipts.length ? p.receipts : null, got = rs ? receivedQty({ ...p, lines }) : []
    const receivedValue = rs ? Math.round(lines.reduce((a, l, i) => a + Math.min(got[i], +l.qty) * +l.rate, 0) * fx) : p.receivedValue
    const gap = priceGapOf({ ...p, lines }), listed = lines.some((l) => listPrice(p.supplier, l.product, +l.qty, cur))
    const row = { ...p, lines, amount, receivedValue }
    return {
      lines, items: itemsOf(lines) || p.items, currency: cur, fxRate: imp ? fx : undefined, fcyValue: t.taxable, amount, ...tax, terms, billTotal,
      dueOn: p.billDate ? addDays(p.billDate, termDays(terms)) : undefined, receivedValue, receipt: receiptOf(row), match: matchOf(row),
      // Checked while the order can still change; after delivery the check is kept as it stood.
      priceCheck: ['Draft', 'Approved', 'Ordered'].includes(p.status) ? (gap > 0 ? (p.agreement ? 'Above contract rate' : 'Above list price') : listed ? 'At list price' : 'No price list') : p.priceCheck, landedTotal: amount + landedOf(p),
      fxDiff: imp && +p.billFcy && +p.billFx ? Math.round(+p.billFcy * (+p.billFx - fx)) : undefined,
      ...(p.status === 'Paid' && +p.tds > 0 && p.paidOn ? { tdsStatus: p.tdsChallan ? 'Deposited' : 'To deposit', tdsDueOn: tdsDueOf(p.paidOn) } : { tdsStatus: undefined, tdsDueOn: undefined }),
      ...(() => { const d = debitOf({ ...p, lines }), has = d.total > 0, paid = p.status === 'Paid'
        // Before payment the debit note comes off the bill; after payment it is money to get back from the supplier.
        return { returnedValue: has ? d.value : undefined, debitTotal: has ? d.total : undefined, debitNote: !has ? 'None' : p.billNet || (paid && p.paidNet) ? 'Deducted from bill' : paid ? (p.debitSettled ? 'Settled' : 'To recover') : 'Deduct from bill', ...(() => {
          // Advances come off the bill; whatever is left over (or paid on a cancelled order) is owed back by the supplier.
          const adv = advanceOf(p), net = billTotal != null ? billTotal - (has && !p.billNet ? d.total : 0) : undefined
          const excess = !adv || p.advanceSettled ? 0 : p.status === 'Cancelled' ? adv : net != null ? Math.max(0, adv - net) : 0
          return { toPay: net != null && !paid ? Math.max(0, net - adv) : undefined, advancePaid: adv || undefined, advanceExcess: excess || undefined }
        })() } })(),
    }
  },
  stats: [{ label: 'Total POs', agg: 'count' }, { label: 'Spend before GST (excl. cancelled)', agg: 'sum', field: 'amount', where: (r) => r.status !== 'Cancelled', format: 'money' }, { label: 'To pay', agg: 'sum', field: 'toPay', where: (r) => isPayable(r), format: 'money' }, { label: 'Bills on hold', agg: 'sum', field: 'billAmount', where: (r) => isHeld(r), format: 'money' }],
  seed: (r, get) => withSeedTds(A(30).map((i) => {
    // Older orders are paid or cancelled; recent ones are still moving, so the desk shows a realistic mix.
    const status = i < 6 ? ['Draft', 'Draft', 'Draft', 'Approved', 'Ordered', 'Ordered'][i]
      : i >= 18 ? ['Invoiced', 'Paid', 'Invoiced', 'Invoiced', 'Paid', 'Invoiced', 'Received', 'Invoiced', 'Ordered', 'Received', 'Ordered', 'Ordered'][i - 18]
      : i === 9 || i === 15 ? 'Cancelled' : i === 12 ? 'Invoiced' : 'Paid'
    const target = i === 0 ? 148000 : r.money(20000, 520000, 500)
    let lines = seedLines(r, target)
    let vendor = id('vendors', N.vendors, r)
    // Open orders go mostly to suppliers with a price list for the item, so the list check has something to say.
    const listed = get('priceLists').filter((l) => l.product === lines[0].product && (l.currency || 'INR') === 'INR')
    if (vendor === 'vendors-9') vendor = `vendors-${(i % 8) + 1}`
    if (i < 6 && listed.length) {
      vendor = listed[i % listed.length].supplier
      // Most open orders follow the list; two don't, so the check has something to flag.
      if (i !== 1 && i !== 3) lines = lines.map((l) => { const lp = get('priceLists').filter((x) => x.supplier === vendor && x.product === l.product && (+x.minQty || 0) <= l.qty).sort((a, b) => +b.minQty - +a.minQty)[0]; return lp ? { ...l, rate: +lp.price } : l })
    }
    if (i === 7 || i === 16 || i === 27) { vendor = 'vendors-9'; lines = [{ item: 'Bearing 6205', product: 'products-7', hsn: '8482', unit: 'Nos', qty: [1500, 2400, 1800][[7, 16, 27].indexOf(i)], rate: 210, gstRate: 18 }] }
    // Pallet wrap film was cheaper over the summer, so the price history has a rise to show.
    if (i === 8 || i === 11) lines = [{ item: 'Pallet Wrap Film', product: 'products-16', hsn: '3920', unit: 'Nos', qty: i === 8 ? 450 : 600, rate: i === 8 ? 368 : 362, gstRate: 18 }]
    // Some orders are call-offs against the seeded supplier contracts, at the contract rate.
    const ci = SEED_CONTRACTS.findIndex((c) => c.calls.includes(i)), ag = ci >= 0 ? get('agreements').find((a) => a.id === `agreements-${ci + 1}`) : undefined
    if (ag && ag.currency === 'INR') { vendor = ag.supplier; lines = [{ item: ag.item, product: ag.product, hsn: CATALOG[+ag.product.split('-')[1] - 1][4], unit: CATALOG[+ag.product.split('-')[1] - 1][2], qty: +ag.callOffQty, rate: +ag.rate, gstRate: CATALOG[+ag.product.split('-')[1] - 1][5] }] }
    const vrow = get('vendors').find((v) => v.id === vendor), terms = vrow?.terms
    // A supplier abroad is priced in its own currency at about the rupee cost.
    const currency = vrow?.currency && vrow.currency !== 'INR' ? vrow.currency : 'INR', fxRate = currency === 'INR' ? undefined : Math.round(FX[currency] * (0.98 + r.next() * 0.04) * 100) / 100
    if (fxRate) lines = lines.map((l) => ({ ...l, rate: ag ? +ag.rate : Math.round((l.rate / fxRate) * 0.82 * 100) / 100 }))
    const taxable = lines.reduce((a, l) => a + l.qty * l.rate, 0) * (fxRate ?? 1)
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
    const billFx = fxRate && ['Invoiced', 'Paid'].includes(status) ? Math.round(fxRate * (0.99 + r.next() * 0.03) * 100) / 100 : undefined
    const billFcy = billFx ? Math.round((receivedValue! / fxRate!) * 100) / 100 : undefined
    const billAmount = ['Invoiced', 'Paid'].includes(status) ? (billFcy ? Math.round(billFcy * billFx!) : over ? Math.round((taxable * 1.06) / 100) * 100 : receivedValue) : undefined
    const billDate = billOn ?? (billAmount ? cap(addDays(receivedOn!, r.int(0, 3))) : undefined)
    // Freight on about a third of deliveries; imports also carry insurance and customs duty (basic duty + surcharge, about 11%).
    const landed = !got ? {} : fxRate ? { freight: Math.round(taxable * 0.045 / 100) * 100, insurance: Math.round(taxable * 0.006 / 100) * 100, customsDuty: Math.round(taxable * 1.05 * 0.11 / 100) * 100, otherCharges: 6500 }
      : i % 3 === 0 ? { freight: Math.round((taxable * (0.012 + r.next() * 0.015)) / 100) * 100 } : {}
    // One open order has had a first delivery and waits for the rest.
    const receipts = i === 28 ? [{ on: r.day(-2), qty: lines.map((l) => Math.round(l.qty * 0.6)) }] : undefined
    // Two deliveries had goods sent back: one before the bill is paid (it comes off the bill), one after (to recover).
    // The German supplier is paid in advance; one late domestic order had 30% up front.
    const advances = i === 27 ? [{ on: addDays(date, 1), amount: Math.round(taxable), ref: 'SWIFT HDFC0274471' }] : i === 4 ? [{ on: addDays(date, 1), amount: Math.round(taxable * 0.3 * 1.18 / 100) * 100, ref: 'NEFT HDFCN26340517' }] : undefined
    const returns = i === 20 || i === 19 ? [{ on: i === 20 ? cap(addDays(receivedOn!, 1)) : r.day(-3), qty: lines.map((l, k) => (k === 0 ? Math.max(1, Math.round(l.qty * (i === 20 ? 0.05 : 0.08))) : 0)), reason: i === 20 ? 'Damaged in transit' : 'Failed quality check', number: `DN-${String(i + 1).padStart(4, '0')}` }] : undefined
    return {
      supplier: vendor, lines, product: lines[0].product, agreement: ag?.id, currency, fxRate, ...landed, receipts, returns, advances, billFcy, billFx, costsUpdated: got && !!fxRate && status === 'Paid',
      requestedBy: r.pick(['Rohan Mehta', 'Imran Shaikh', 'Suresh Patel', 'Pooja Joshi']),
      date, expected: i === 4 ? r.day(-4) : i === 28 ? r.day(5) : addDays(date, r.int(fxRate ? 25 : 5, fxRate ? 40 : 14)), approvalDays: r.int(1, 6), status,
      receivedValue, receivedOn, billNo: billAmount ? `SI/${r.int(100, 999)}/25-26` : undefined, billAmount, billDate,
      paidOn: status === 'Paid' && billDate ? cap(addDays(billDate, r.int(10, 40))) : undefined, payRef: status === 'Paid' ? `UTR HDFCR${r.int(10000000, 99999999)}` : undefined,
      orderedOn: ['Ordered', 'Received', 'Invoiced', 'Paid'].includes(status) ? addDays(date, r.int(0, 1)) : undefined,
    }
  }), get),
}

/** Paid demo bills carry the TDS the rules ask for; deposits whose date has passed are recorded, this month's are still to make. */
function withSeedTds(rows: Record<string, any>[], get: (k: string) => Record<string, any>[]) {
  const vs = get('vendors'), find: Find = (vid) => vs.find((v) => v.id === vid), t = todayISO()
  const list: Record<string, any>[] = rows.map((x, k) => ({ ...x, id: `purchaseOrders-${k + 1}` }))
  let n = 0
  for (const p of [...list].filter((p) => p.status === 'Paid' && p.billAmount && p.paidOn && !isImport(p)).sort((a, b) => String(a.billDate).localeCompare(String(b.billDate)))) {
    const kind = tdsKindOf(p, find), x = tdsOf(p, kind, list, find)
    p.tdsKind = kind
    if (!x.amount) continue
    const due = tdsDueOf(p.paidOn)
    Object.assign(p, { tds: x.amount, tdsBase: x.base, tdsRate: x.rate, ...(due < t ? { tdsChallan: `0510308 ${String(4100 + ++n * 17).padStart(5, '0')}`, tdsDepositedOn: addDays(due, -2) } : {}) })
  }
  return list.map(({ id: _id, ...x }) => x)
}

function payForm(mismatch: boolean) {
  return {
    title: (r: Row) => `Pay ${vendorOf(r.supplier)?.name ?? 'the supplier'} for ${r.number}`, submit: 'Record payment',
    note: (r: Row) => `${mismatch ? 'This bill doesn’t match the PO or the goods received. ' : ''}Bill ${r.billNo}: ${money(r.billTotal || r.billAmount)} including GST${(+r.debitTotal || +r.advancePaid) && r.toPay != null ? `, less ${[+r.debitTotal ? `debit note ${money(+r.debitTotal)}` : '', +r.advancePaid ? `advance ${money(+r.advancePaid)}` : ''].filter(Boolean).join(' and ')}: pay ${money(+r.toPay)}` : ''}${r.dueOn ? `, due ${fmtDate(r.dueOn)}` : ''}. ${tdsLine(r) ? tdsLine(r) + ' ' : ''}This records a payment you made from your bank; nothing is paid from here.`,
    fields: (r: Row) => [{ key: 'paidOn', label: 'Paid on', type: 'date' as const }, { key: 'payMode', label: 'Mode', type: 'select' as const, options: PAY_MODES }, { key: 'payRef', label: 'UTR / cheque no.', type: 'text' as const, hint: 'Not needed for cash' },
      ...(isImport(r) ? [] : [{ key: 'tdsKind', label: 'TDS type', type: 'select' as const, options: TDS_KINDS }, { key: 'tds', label: 'TDS deducted (₹)', type: 'money' as const, hint: 'Leave blank to work it out from the TDS type' }])],
    defaults: (r: Row) => ({ paidOn: todayISO(), payMode: 'NEFT', ...(isImport(r) ? {} : { tdsKind: tdsKindOf(r), tds: '' }) }),
    validate: (x: Row, r: Row) => !x.paidOn ? 'Pick the date you paid.' : !x.payMode ? 'Pick how you paid.' : x.payMode !== 'Cash' && !String(x.payRef ?? '').trim() ? 'Add the UTR or cheque number.' : x.tds !== '' && x.tds != null && (!(+x.tds >= 0) || +x.tds > (+r.toPay || +r.billTotal || 0)) ? 'TDS can’t be more than the amount you are paying.' : null,
  }
}
/** A payment made after a debit note pays the bill less the note, so the note is settled by the deduction. */
/** TDS is worked out from the TDS type unless an amount is given; what reaches the supplier is the bill less debit notes, advances and TDS. */
export const paidPatch = (x: Record<string, any>, r?: Record<string, any>) => {
  const base = { status: 'Paid', paidOn: x.paidOn, payRef: x.payMode === 'Cash' ? 'Cash' : `${x.payMode} ${String(x.payRef ?? '').trim()}`, ...(r && debitOf(r).total > 0 && !r.billNet ? { paidNet: true } : {}) }
  if (!r) return base
  const kind = x.tdsKind || tdsKindOf(r), t = tdsOf({ ...r, billDate: r.billDate || x.paidOn }, kind), given = x.tds !== '' && x.tds != null
  const tds = given ? Math.max(0, Math.round(+x.tds)) : t.amount, tb = t.base || (given ? Math.round(+r.billAmount || 0) : 0)
  return { ...base, tdsKind: isImport(r) ? undefined : kind, tds: tds || undefined, tdsBase: tds ? tb : undefined, tdsRate: tds ? (given && tb ? Math.round((tds / tb) * 10000) / 100 : t.rate) : undefined, paidAmount: Math.max(0, Math.round((+r.toPay || +r.billTotal || 0) - tds)) }
}

/** A new order for what didn't arrive on a short delivery, scaled from the original lines. */
export function backorderOf(r: Record<string, any>): Partial<Row> {
  const left = Math.max(0, (+r.amount || 0) - (+r.receivedValue || 0)), k = +r.amount ? left / +r.amount : 0
  // With a line-by-line receipt the backorder is exactly what is missing on each line; otherwise it is scaled by value.
  const got = Array.isArray(r.receipts) && r.receipts.length ? receivedQty(r) : null
  const lines = poLines(r).map((l, i) => ({ ...l, qty: Math.round((got ? Math.max(0, +l.qty - got[i]) : +l.qty * k) * 100) / 100 })).filter((l) => l.qty > 0)
  return { supplier: r.supplier, product: r.product, lines, date: todayISO(), expected: addDays(todayISO(), 7), terms: r.terms, currency: r.currency, fxRate: r.fxRate, status: 'Ordered', orderedOn: todayISO(), requestedBy: `Backorder of ${r.number}` }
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

const plStatus = (l: Record<string, any>) => { const t = todayISO(); return l.validTo && l.validTo < t ? 'Expired' : l.validFrom && l.validFrom > t ? 'Not started' : l.validTo && daysBetween(t, l.validTo) <= 14 ? 'Expiring soon' : 'Active' }

/** What each supplier has agreed to charge per item, with quantity breaks and the dates the price holds. */
export const priceLists: Entity = {
  key: 'priceLists', label: 'Supplier price', plural: 'Supplier Price Lists', icon: 'list', description: 'The prices each supplier has agreed per item, with quantity breaks and validity dates. Orders are checked against them, and new orders start from the best one.',
  titleField: 'item', subtitleField: 'supplier', defaultSort: { key: 'validTo', dir: 'asc' },
  fields: [
    f.ref('product', 'Item', 'products', { required: true }), f.calc('item', 'Item name', 'text', { hideInTable: true }), f.ref('supplier', 'Supplier', 'vendors', { required: true, filter: true }),
    f.num('minQty', 'From quantity', { hint: 'The price applies from this quantity up. Use 0 for any quantity' }),
    f.num('price', 'Price per unit', { required: true, hint: 'Before GST, in the currency below' }), f.sel('currency', 'Currency', CURRENCIES, { hint: 'Left blank, the supplier’s billing currency' }),
    f.num('leadDays', 'Delivery (days)', { hideInTable: true }), f.date('validFrom', 'Valid from', { hideInTable: true }), f.date('validTo', 'Valid until'),
    f.calc('status', 'Status', 'select', { options: ['Active', 'Expiring soon', 'Expired', 'Not started'], tabs: true }),
  ],
  compute: (l) => ({ item: getRows('products').find((x) => x.id === l.product)?.name ?? l.item, currency: l.currency || vendorOf(l.supplier)?.currency || 'INR', status: plStatus(l) }),
  stats: [{ label: 'Prices on file', agg: 'count' }, { label: 'Expiring in 2 weeks', agg: 'count', where: (r) => plStatus(r) === 'Expiring soon' }, { label: 'Expired', agg: 'count', where: (r) => plStatus(r) === 'Expired' }],
  seed: (r, get) => {
    const vs = get('vendors'), out: Partial<Row>[] = []
    CATALOG.forEach(([, cat, , cost], ci) => {
      if (cat === 'Finished Goods') return
      // Two Indian suppliers per item, one with a bulk break; bearings and bolts also come from the supplier in Germany.
      ;[0, 1].forEach((j) => {
        const v = vs[(ci * 2 + j * 3) % 8], price = Math.round(cost * (0.92 + r.next() * 0.08) * 100) / 100
        const ends = ci === 2 && j === 0 ? r.day(6) : ci === 7 && j === 1 ? r.day(11) : ci === 12 && j === 1 ? r.day(-9) : r.day(r.int(30, 220))
        out.push({ product: `products-${ci + 1}`, supplier: v.id, minQty: 0, price, currency: 'INR', leadDays: r.int(3, 12), validFrom: r.day(-r.int(30, 150)), validTo: ends })
        if (j === 0) out.push({ product: `products-${ci + 1}`, supplier: v.id, minQty: cost > 300 ? 100 : 1000, price: Math.round(price * 0.96 * 100) / 100, currency: 'INR', leadDays: r.int(5, 14), validFrom: r.day(-r.int(30, 150)), validTo: ends })
      })
      if (ci === 6 || ci === 8) out.push({ product: `products-${ci + 1}`, supplier: vs[8].id, minQty: 500, price: Math.round((cost / FX.EUR) * 0.8 * 100) / 100, currency: 'EUR', leadDays: 35, validFrom: r.day(-60), validTo: r.day(120) })
    })
    return out
  },
}

/** The demo's rate contracts, and which seeded orders (by index) were called off each. */
const SEED_CONTRACTS = [
  { supplier: 'vendors-2', product: 'products-3', qty: 40000, rate: 34.5, currency: 'INR', callOffQty: 5000, leadDays: 5, from: -120, to: 60, calls: [10, 14, 22, 29], qtys: [] as number[] },
  { supplier: 'vendors-1', product: 'products-1', qty: 6000, rate: 352, currency: 'INR', callOffQty: 800, leadDays: 6, from: -150, to: 20, calls: [13, 17], qtys: [] as number[] },
  { supplier: 'vendors-9', product: 'products-7', qty: 12000, rate: 1.78, currency: 'EUR', callOffQty: 2000, leadDays: 35, from: -200, to: 165, calls: [7, 16, 27], qtys: [1500, 2400, 1800] },
]

/** A rate contract: a quantity of one item over months at an agreed rate, called off in smaller orders. */
export const agreements: Entity = {
  key: 'agreements', label: 'Supplier contract', plural: 'Supplier Contracts', icon: 'handshake', description: 'Rate contracts for a quantity over several months. Orders are called off at the agreed rate, and you see how much is left to take before the contract ends.',
  titleField: 'number', subtitleField: 'item', autoCode: { field: 'number', prefix: 'RC-', pad: 3 }, defaultSort: { key: 'validTo', dir: 'asc' },
  actions: [
    { label: 'Call off an order', icon: 'cart', tone: 'blue', verb: 'called off an order against', toast: 'Order raised at the contract rate',
      when: (r) => ['Active', 'Ending soon'].includes(contractState(r)),
      form: {
        title: (r) => `Call off against ${r.number}`, submit: 'Raise PO',
        note: (r) => { const u = contractUse(r); return `${r.item} from ${vendorOf(r.supplier)?.name ?? 'the supplier'} at ${fmtCur(r.currency || 'INR', +r.rate)} per ${r.unit || 'unit'}. ${num(u.left)} of ${num(+r.qty)} left until ${fmtDate(r.validTo)}. Orders under ${money(OWNER_LIMIT)} go out approved; bigger ones wait for the owner.` },
        fields: (r) => [{ key: 'qty', label: `Quantity (${r.unit || 'units'})`, type: 'number' }, { key: 'expected', label: 'Deliver by', type: 'date' }],
        defaults: (r) => ({ qty: Math.min(contractUse(r).left, +r.callOffQty || contractUse(r).left), expected: addDays(todayISO(), +r.leadDays || 7) }),
        validate: (x, r) => { const left = contractUse(r).left; return !(+x.qty > 0) ? 'Enter a quantity.' : +x.qty > left ? `Only ${num(left)} ${r.unit || ''} left on this contract.` : !x.expected ? 'Pick a delivery date.' : null },
      },
      run: (r, ctx, x) => ctx.save('purchaseOrders', callOffOf(r, +x.qty, x.expected)) },
    { label: 'Close contract', icon: 'flag', tone: 'red', toast: 'Contract closed: no more call-offs', when: (r) => !['Closed', 'Expired'].includes(contractState(r)), patch: () => ({ status: 'Closed' }) },
  ],
  fields: [
    f.code('number', 'Contract #'), f.ref('supplier', 'Supplier', 'vendors', { required: true }), f.ref('product', 'Item', 'products', { required: true }), f.calc('item', 'Item name', 'text', { hideInTable: true }),
    f.num('qty', 'Contract quantity', { required: true }), f.num('rate', 'Agreed rate per unit', { required: true, hint: 'Before GST, in the contract currency' }), f.sel('currency', 'Currency', CURRENCIES, { hideInTable: true, hint: 'Left blank, the supplier’s billing currency' }),
    f.num('callOffQty', 'Usual order size', { hideInTable: true }), f.num('leadDays', 'Delivery (days)', { hideInTable: true }),
    f.date('validFrom', 'Starts', { required: true, hideInTable: true }), f.date('validTo', 'Ends', { required: true }),
    f.calc('taken', 'Called off', 'number'), f.calc('left', 'Left to take', 'number'), f.calc('used', 'Used', 'percent'), f.calc('value', 'Contract value (₹)', 'money', { hideInTable: true }),
    f.calc('state', 'Status', 'select', { options: ['Active', 'Ending soon', 'Used up', 'Expired', 'Not started', 'Closed'], tabs: true }), f.hidden('status', 'Closed', 'text'), f.hidden('unit', 'Unit', 'text'), f.hidden('seedTaken', 'Seeded call-offs'),
  ],
  compute: (a) => { const prod = getRows('products').find((x) => x.id === a.product), cur = a.currency || vendorOf(a.supplier)?.currency || 'INR', u = contractUse(a); return { item: prod?.name ?? a.item, unit: prod?.unit ?? a.unit, currency: cur, ...u, value: Math.round((+a.qty || 0) * (+a.rate || 0) * (FX[cur] || 1)), state: contractState(a) } },
  stats: [{ label: 'Live contracts', agg: 'count', where: (r) => ['Active', 'Ending soon'].includes(contractState(r)) }, { label: 'Contract value', agg: 'sum', field: 'value', where: (r) => ['Active', 'Ending soon'].includes(contractState(r)), format: 'money' }],
  seed: (r) => SEED_CONTRACTS.map(({ from, to, calls, qtys, ...a }) => ({ ...a, validFrom: r.day(from), validTo: r.day(to), item: CATALOG[+a.product.split('-')[1] - 1][0], unit: CATALOG[+a.product.split('-')[1] - 1][2], seedTaken: qtys.length ? qtys.reduce((x, y) => x + y, 0) : a.callOffQty * calls.length })),
}

/** A request from the team for something to buy. Approved requests go out for quotes or straight to a PO. */
export const requisitions: Entity = {
  key: 'requisitions', label: 'Purchase request', plural: 'Purchase Requests', icon: 'inbox', description: 'What the team needs bought, approved before anyone asks a supplier for a price or raises an order.',
  nudge: (r) => toEmployee(employeeIdByName(r.requestedBy), `Your purchase request ${r.number}`, `About your request ${r.number} for ${r.qty} ${r.unit || ''} ${r.item}`.replace('  ', ' ') + `${r.neededBy ? `, needed by ${fmtDate(r.neededBy)}` : ''}: its status is ${String(r.status || 'Requested').toLowerCase()}. Please reply if the need or the date has changed.`, `${r.number}: ${r.item}`),
  titleField: 'number', subtitleField: 'item', autoCode: { field: 'number', prefix: 'PR-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' },
  actions: [
    { label: 'Approve request', icon: 'check', tone: 'green', toast: 'Request approved: ask for quotes or raise the PO', when: (r) => r.status === 'Requested', patch: () => ({ status: 'Approved' }) },
    { label: 'Reject', icon: 'flag', tone: 'red', toast: 'Request rejected', when: (r) => r.status === 'Requested', patch: () => ({ status: 'Rejected' }) },
    { label: 'Ask suppliers for quotes', icon: 'send', tone: 'blue', toast: 'Marked as out for quotes. Send the message from the buying desk.', when: (r) => r.status === 'Approved', patch: () => ({ status: 'Quotes asked', quotesAskedOn: todayISO() }) },
    { label: 'Raise PO', icon: 'cart', tone: 'blue', toast: 'Purchase order raised from the request', verb: 'raised a PO from',
      when: (r) => ['Approved', 'Quotes asked'].includes(r.status),
      form: {
        title: (r) => `Raise a PO for ${r.number}`, submit: 'Raise PO',
        note: (r) => { const ag = contractFor(r.product, +r.qty); if (ag) return `${r.item}: ${num(r.qty)}${r.unit ? ` ${r.unit}` : ''}, needed by ${r.neededBy ? fmtDate(r.neededBy) : 'soon'}. Contract ${ag.number} with ${vendorOf(ag.supplier)?.name} covers it at ${fmtCur(ag.currency || 'INR', +ag.rate)} (${num(contractUse(ag).left)} left), filled in below; the order is raised as a call-off at that rate.`
          const b = cheapestList(r.product, +r.qty, r.neededBy); return `${r.item}: ${num(r.qty)}${r.unit ? ` ${r.unit}` : ''}, needed by ${r.neededBy ? fmtDate(r.neededBy) : 'soon'}.${b ? ` Best price on file: ${vendorOf(b.row.supplier)?.name} at ${fmtCur(b.row.currency || 'INR', +b.row.price)}${b.row.currency && b.row.currency !== 'INR' ? ` (about ${fmtCur('INR', b.landed)} landed)` : ''}${b.row.leadDays ? `, delivers in ${b.row.leadDays} days` : ''}, filled in below.${b.late ? ' No supplier on file can deliver by the date needed, so this is the fastest.' : ''}` : ''} Orders under ${money(OWNER_LIMIT)} go out approved; bigger ones wait for the owner.` },
        fields: [{ key: 'supplier', label: 'Supplier', type: 'ref', ref: 'vendors' }, { key: 'rate', label: 'Rate per unit before GST (₹)', type: 'money', hint: 'For a supplier abroad, enter the rupee rate: the order is converted to their currency' }],
        defaults: (r) => { const ag = contractFor(r.product, +r.qty); if (ag) return { supplier: ag.supplier, rate: Math.round(+ag.rate * (FX[ag.currency || 'INR'] || 1) * 100) / 100 }
          const b = cheapestList(r.product, +r.qty, r.neededBy); return b ? { supplier: b.row.supplier, rate: Math.round(b.inr * 100) / 100 } : { rate: r.qty ? Math.round(+r.estValue / +r.qty) : undefined } },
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
  // With a live contract for this supplier and item, the order is a call-off at the contract rate.
  const ag = contractFor(prod?.id, +q.qty, supplier)
  if (ag) { const c = callOffOf(ag, +q.qty, q.neededBy); return { ...c, requestedBy: `${q.requestedBy} · ${q.number} · call-off on ${ag.number}` } }
  const cur = vendorOf(supplier)?.currency || 'INR', fx = FX[cur] || 1
  const line: Line = { item: q.item, product: prod?.id, hsn: prod?.hsn ?? '', unit: q.unit || prod?.unit, qty: +q.qty, rate: cur === 'INR' ? rate : Math.round((rate / fx) * 100) / 100, gstRate: +prod?.gstRate || 18 }
  const value = +q.qty * rate
  return { supplier, product: prod?.id, lines: [line], currency: cur, fxRate: cur === 'INR' ? undefined : fx, date: todayISO(), expected: q.neededBy || addDays(todayISO(), 7), status: value >= OWNER_LIMIT ? 'Draft' : 'Approved', requestedBy: `${q.requestedBy} · ${q.number}` }
}

/** Quotes from several suppliers for one requirement, compared side by side before a PO is raised. */
export const quotes: Entity = {
  key: 'quotes', label: 'Supplier quote', plural: 'Quotes & Comparison', icon: 'scale', description: 'Ask several suppliers for a price, compare rate, delivery time and track record side by side, then award one.',
  nudge: (r) => toSupplier(r.supplier, `Request for quotation: ${r.item}`, `We have a purchase requirement for ${r.qty ? `${r.qty} ` : ''}${r.item}. Please send your best rate, delivery time and payment terms${r.dueBy ? ` by ${fmtDate(r.dueBy)}` : ''}.`, `${r.rfq}`),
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
  const cur = vendorOf(q.supplier)?.currency || 'INR', fx = FX[cur] || 1
  const line: Line = { item: prod?.name ?? q.item, product: prod?.id, hsn: prod?.hsn ?? '', unit: prod?.unit, qty: +q.qty, rate: cur === 'INR' ? +q.rate : Math.round((+q.rate / fx) * 100) / 100, gstRate: +prod?.gstRate || 18 }
  save('purchaseOrders', { supplier: q.supplier, product: prod?.id, lines: [line], currency: cur, fxRate: cur === 'INR' ? undefined : fx, date: todayISO(), expected: addDays(todayISO(), +q.leadDays || 7), terms: TERMS.includes(q.terms) ? q.terms : undefined, status: 'Draft', requestedBy: `Quote comparison ${String(q.rfq).split(' ')[0]}` })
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
  for (const p of po.filter(isHeld)) { const base = Math.min(+p.amount, +p.receivedValue || +p.amount); out.push({ id: `proc-held-${p.id}`, level: 'critical', title: `${vname(p.supplier)} billed ${money(+p.billAmount - base)} more than the goods on ${p.number} were worth`, detail: 'payment on hold', nudge: toSupplier(p.supplier, `Bill mismatch on ${p.number}`, `Your bill for ${p.number} is ${money(+p.billAmount - base)} more than the value of the goods we received against the order. Please check and send a corrected bill or a credit note, so we can release the payment.`, `${p.number}: bill higher than goods received`), to: '/m/procurement#bills' }) }
  const overdue = po.filter((p) => isPayable(p) && dueIn(p) < 0)
  if (overdue.length) out.push({ id: `proc-overdue-${overdue.map((p) => p.id).join('.')}`, level: 'critical', title: `${overdue.length === 1 ? `The bill from ${vname(overdue[0].supplier)} is` : `${overdue.length} supplier bills are`} past due: ${money(overdue.reduce((a, p) => a + (+p.toPay || 0), 0))}`, detail: 'late payments cost you credit terms', due: overdue.map((p) => p.dueOn).sort()[0], to: '/m/procurement#payables' })
  const week = po.filter((p) => isPayable(p) && dueIn(p) >= 0 && dueIn(p) <= 7)
  const tdsOpen = po.filter((p) => p.tdsStatus === 'To deposit'), tdsLate = tdsOpen.filter((p) => String(p.tdsDueOn) < t), tdsSoon = tdsOpen.filter((p) => String(p.tdsDueOn) >= t && daysBetween(t, p.tdsDueOn) <= 7)
  if (tdsLate.length) out.push({ id: `proc-tds-late-${tdsLate.map((p) => p.id).join('.')}`, level: 'critical', title: `TDS of ${money(tdsLate.reduce((a, p) => a + +p.tds, 0))} deducted from supplier payments is past its deposit date`, detail: 'interest of 1.5% a month runs until it is deposited', due: tdsLate.map((p) => p.tdsDueOn).sort()[0], to: '/m/procurement#tds' })
  if (tdsSoon.length) out.push({ id: `proc-tds-due-${tdsSoon.map((p) => p.id).join('.')}`, level: 'warn', title: `Deposit ${money(tdsSoon.reduce((a, p) => a + +p.tds, 0))} of TDS by ${fmtDate(tdsSoon.map((p) => p.tdsDueOn).sort()[0])}`, detail: `deducted from ${tdsSoon.length} supplier payment${tdsSoon.length > 1 ? 's' : ''}`, due: tdsSoon.map((p) => p.tdsDueOn).sort()[0], to: '/m/procurement#tds' })
  if (week.length) out.push({ id: `proc-due-${week.map((p) => p.id).join('.')}`, level: 'warn', title: `${money(week.reduce((a, p) => a + (+p.toPay || 0), 0))} to pay suppliers in the next 7 days`, detail: `${week.length} bill${week.length > 1 ? 's' : ''}`, due: week.map((p) => p.dueOn).sort()[0], to: '/m/procurement#payables' })
  for (const p of po.filter(isLate)) out.push({ id: `proc-late-${p.id}`, level: 'warn', title: receiptOf(p) === 'Part received' ? `The rest of ${p.number} from ${vname(p.supplier)} hasn’t arrived` : `${p.number} from ${vname(p.supplier)} hasn’t arrived`, detail: String(p.items), due: p.expected, nudge: poNudge(p), to: '/m/procurement/e/purchaseOrders' })
  const dear = po.filter((p) => ['Draft', 'Approved'].includes(p.status) && !p.agreement).map((p) => ({ p, gap: priceGapOf(p) })).filter((x) => x.gap > 0)
  if (dear.length) out.push({ id: `proc-list-${dear.map((x) => x.p.id).join('.')}`, level: 'warn', title: dear.length === 1 ? `${dear[0].p.number} pays ${money(dear[0].gap)} more than ${vname(dear[0].p.supplier)}’s own price list` : `${dear.length} orders pay ${money(dear.reduce((a, x) => a + x.gap, 0))} more than the suppliers’ price lists`, detail: 'reprice before you send', to: '/m/procurement#approvals' })
  for (const a of getRows('agreements').filter((x) => contractState(x) === 'Ending soon')) { const u = contractUse(a); if (u.left > +a.qty * 0.2) out.push({ id: `proc-rc-end-${a.id}`, level: 'warn', title: `Contract ${a.number} with ${vname(a.supplier)} ends with ${num(u.left)} ${a.unit || ''} of ${a.item} not taken`.replace('  ', ' '), detail: 'call off the rest or agree an extension', due: a.validTo, nudge: toSupplier(a.supplier, `Contract ${a.number} for ${a.item}`, `Our rate contract ${a.number} for ${a.item} ends on ${fmtDate(a.validTo)} with ${num(u.left)} ${a.unit || ''} still to be taken. Can we agree an extension at the same rate, or plan the remaining deliveries before it ends?`.replace('  ', ' '), `Contract ${a.number} ends ${fmtDate(a.validTo)}`), to: '/m/procurement#contracts' }) }
  for (const a of getRows('agreements').filter((x) => contractState(x) === 'Active' && contractUse(x).used >= 85)) out.push({ id: `proc-rc-used-${a.id}`, level: 'info', title: `Contract ${a.number} for ${a.item} is ${contractUse(a).used}% used`, detail: `agree the next one with ${vname(a.supplier)}`, to: '/m/procurement#contracts' })
  // An import contract is compared at its landed cost, since duty and freight come on top of the rate.
  const agInr = (a: Row) => +a.rate * (FX[a.currency || 'INR'] || 1) * ((a.currency || 'INR') === 'INR' ? 1 : IMPORT_UPLIFT)
  const offContract = po.filter((p) => ['Draft', 'Approved'].includes(p.status) && !p.agreement).flatMap((p) => poLines(p).map((l) => ({ p, l, ag: contractFor(l.product, +l.qty) }))).filter((x) => x.ag && +x.l.rate * fxOf(x.p) * (isImport(x.p) ? IMPORT_UPLIFT : 1) > agInr(x.ag) * 1.005)
  for (const x of offContract.slice(0, 2)) { const a = x.ag!, imp = (a.currency || 'INR') !== 'INR'; out.push({ id: `proc-rc-off-${x.p.id}`, level: 'warn', title: `${x.p.number} buys ${x.l.item} at ${fmtCur(curOf(x.p), +x.l.rate)}; contract ${a.number} has it at ${fmtCur(a.currency || 'INR', +a.rate)}${imp ? ` (about ${fmtCur('INR', Math.round(agInr(a)))} landed)` : ''}`, detail: `with ${vname(a.supplier)}${imp ? `, ${a.leadDays} days’ delivery` : ''}`, to: '/m/procurement#approvals' }) }
  const overRate = po.filter((p) => ['Draft', 'Approved'].includes(p.status) && p.agreement).map((p) => ({ p, gap: priceGapOf(p) })).filter((x) => x.gap > 0)
  for (const x of overRate) out.push({ id: `proc-rc-over-${x.p.id}`, level: 'warn', title: `${x.p.number} is called off a contract but pays ${money(x.gap)} more than the agreed rate`, detail: 'set it back to the contract rate before you send', to: '/m/procurement#approvals' })
  // Orders about to go out that pay noticeably more than last time, unless they follow a contract or price list.
  const dearer = po.filter((p) => ['Draft', 'Approved'].includes(p.status) && !p.agreement).flatMap((p) => vsLastPaid(p).filter((x) => x.pct >= 5 && !(listPrice(p.supplier, x.l.product, +x.l.qty, curOf(p)) && priceGapOf(p) === 0)).map((x) => ({ p, ...x })))
  for (const x of dearer.slice(0, 2)) out.push({ id: `proc-last-${x.p.id}-${x.l.product}`, level: 'info', title: `${x.p.number} pays ${x.pct}% more for ${x.l.item} than last time`, detail: `${fmtCur('INR', x.last.rate)} from ${vname(x.last.supplier)} on ${fmtDate(x.last.date)}`, to: '/m/procurement#approvals' })
  const creep = priceCreep()
  if (creep.length) out.push({ id: `proc-creep-${creep.map((x) => x.prod.id).join('.')}`, level: 'info', title: creep.length === 1 ? `${creep[0].prod.name} costs ${creep[0].pct}% more than three months ago` : `${creep.length} items cost more than three months ago, ${creep[0].prod.name} most (${creep[0].pct}%)`, detail: 'ask for quotes or agree a rate contract', to: '/m/procurement#prices' })
  const extra = po.filter((p) => +p.advanceExcess > 0)
  if (extra.length) out.push({ id: `proc-adv-x-${extra.map((p) => p.id).join('.')}`, level: 'warn', title: extra.length === 1 ? `${vname(extra[0].supplier)} holds ${money(+extra[0].advanceExcess)} of your advance on ${extra[0].number}${extra[0].status === 'Cancelled' ? ', a cancelled order' : ''}` : `Suppliers hold ${money(extra.reduce((a, p) => a + +p.advanceExcess, 0))} of advances beyond their bills`, detail: 'ask for a refund or take it off their next bill', nudge: extra.length === 1 ? toSupplier(extra[0].supplier, `Advance to settle on ${extra[0].number}`, `You hold ${money(+extra[0].advanceExcess)} of our advance on ${extra[0].number} beyond the bill. Please refund it or adjust it against your next bill, and confirm which.`) : undefined, to: '/m/procurement#payables' })
  const stuck = po.filter((p) => advanceOf(p) > 0 && isLate(p))
  if (stuck.length) out.push({ id: `proc-adv-late-${stuck.map((p) => p.id).join('.')}`, level: 'warn', title: stuck.length === 1 ? `You paid ${vname(stuck[0].supplier)} ${money(advanceOf(stuck[0]))} in advance and ${stuck[0].number} is late` : `${money(stuck.reduce((a, p) => a + advanceOf(p), 0))} paid in advance on ${stuck.length} late orders`, detail: 'chase delivery before paying anything more', nudge: stuck.length === 1 ? poNudge(stuck[0]) : undefined, due: stuck.map((p) => p.expected).sort()[0], to: '/m/procurement/e/purchaseOrders' })
  const recover = po.filter((p) => p.debitNote === 'To recover')
  if (recover.length) out.push({ id: `proc-dn-${recover.map((p) => p.id).join('.')}`, level: 'warn', title: recover.length === 1 ? `${vname(recover[0].supplier)} owes you ${money(debitOf(recover[0]).total)} for goods returned on ${recover[0].number}` : `Suppliers owe you ${money(recover.reduce((a, p) => a + debitOf(p).total, 0))} for goods returned after payment`, detail: 'ask for a refund or take it off their next bill', nudge: recover.length === 1 ? toSupplier(recover[0].supplier, `Refund for goods returned on ${recover[0].number}`, `We returned goods on ${recover[0].number} after payment, so ${money(debitOf(recover[0]).total)} is due back to us. Please refund it or adjust it against your next bill, and confirm which.`) : undefined, to: '/m/procurement#returns' })
  const since = addDays(todayISO(), -90), recent = po.filter((p) => returnsOf(p).some((x) => x.on >= since))
  for (const [sid, n] of Object.entries(recent.reduce((a: Record<string, number>, p) => ((a[p.supplier] = (a[p.supplier] || 0) + 1), a), {})).filter(([, n]) => n >= 2)) out.push({ id: `proc-dn-rep-${sid}`, level: 'info', title: `${vname(sid)} had goods sent back on ${n} orders in 90 days`, detail: 'raise it at your next review with them', to: '/m/procurement#returns' })
  const ending = getRows('priceLists').filter((l) => plStatus(l) === 'Expiring soon')
  if (ending.length) out.push({ id: `proc-plx-${ending.map((l) => l.id).join('.')}`, level: 'info', title: `${ending.length} supplier price${ending.length > 1 ? 's' : ''} run out in the next 2 weeks`, detail: [...new Set(ending.map((l) => l.item))].slice(0, 2).join(', '), due: ending.map((l) => l.validTo).sort()[0], to: '/m/procurement/e/priceLists' })
  const noLanded = po.filter((p) => isImport(p) && ['Received', 'Invoiced'].includes(p.status) && !(+p.customsDuty > 0))
  for (const p of noLanded.slice(0, 2)) out.push({ id: `proc-landed-${p.id}`, level: 'info', title: `Add customs duty and freight to ${p.number}`, detail: 'so stock is valued at what it cost landed', to: '/m/procurement/e/purchaseOrders' })
  const slow = po.filter((p) => p.status === 'Draft' && daysBetween(p.date, t) >= 2)
  if (slow.length) out.push({ id: `proc-slow-${slow.map((p) => p.id).join('.')}`, level: 'warn', title: `${slow.length} order${slow.length > 1 ? 's' : ''} waited 2 days or more for approval`, detail: 'slow approvals stretch the PO cycle', to: '/m/procurement#approvals' })
  const unsent = po.filter((p) => p.status === 'Approved')
  if (unsent.length) out.push({ id: `proc-unsent-${unsent.map((p) => p.id).join('.')}`, level: 'info', title: `${unsent.length} approved order${unsent.length > 1 ? 's' : ''} not sent to the supplier yet`, to: '/m/procurement#send' })
  const reqs = getRows('requisitions').filter((q) => q.status === 'Requested')
  if (reqs.length) out.push({ id: `proc-req-${reqs.map((q) => q.id).join('.')}`, level: 'info', title: `${reqs.length} purchase request${reqs.length > 1 ? 's' : ''} from the team to review`, detail: reqs.map((q) => q.item).slice(0, 2).join(', '), to: '/m/procurement#approvals' })
  const open = po.filter((p) => ['Draft', 'Approved', 'Ordered'].includes(p.status))
  for (const v of getRows('vendors').filter((v) => v.tier === 'Watchlist' && open.some((p) => p.supplier === v.id)).slice(0, 2)) out.push({ id: `proc-watch-${v.id}`, level: 'info', title: `${v.name} is on your watchlist and still has open orders`, detail: `score ${Math.round(+v.score)}`, nudge: toSupplier(v.id, 'Delivery and quality on our orders', `Your recent on-time delivery and quality scores have slipped (on time ${Math.round(+v.onTime || 0)}%, quality ${Math.round(+v.quality || 0)}%). Can we talk this week about getting our open orders delivered on time and to spec?`), to: '/m/procurement/e/vendors' })
  const due = [...new Set(getRows('quotes').filter((q) => q.status === 'Open' && q.dueBy && daysBetween(t, q.dueBy) <= 7).map((q) => q.rfq))]
  for (const r of due) out.push({ id: `proc-rfq-${r}`, level: 'info', title: `Award ${String(r).split(' · ')[1] ?? r} in time`, detail: 'quotes are in', due: getRows('quotes').find((q) => q.rfq === r)?.dueBy, to: '/m/procurement#quotes' })
  return out
}

export const procurement: ModuleDef = {
  id: 'procurement', name: 'Purchase & Supplier Management', short: 'Procurement', icon: 'handshake', accent: "#A3245E", homeLabel: "Buying desk", quote: "I can't tell if the price I paid is fair, or which supplier is slipping.", proof: [{ big: "8–12%", label: "procurement savings" }, { big: "5 → 1", label: "day PO cycle" }],
  tagline: 'Know exactly what you pay and who delivers. Approve team requests, compare quotes, send GST purchase orders, and check every bill against the PO and the goods received before you pay.',
  problem: 'No visibility into supplier performance & pricing', results: '8–12% savings on procurement | Reduce PO cycle from 5→1 days',
  features: ['Purchase requests', 'Quote comparison', 'Supplier price lists', 'Price history', 'Rate contracts & call-offs', 'GST purchase orders', 'Imports in foreign currency', 'Approval limits', 'Part deliveries & 3-way bill check', 'Landed costs', 'Returns & debit notes', 'Supplier advances', 'TDS on payments', 'Bills due & payments', 'Supplier scorecards', 'Price benchmarking'],
  entities: [requisitions, purchaseOrders, quotes, agreements, priceLists, vendors, benchmarks, products],
  alerts: procurementAlerts,
  dashboard: [
    { type: 'kpi', label: 'Procurement spend', entity: 'purchaseOrders', agg: 'sum', field: 'amount', where: (r) => r.status !== 'Cancelled', format: 'money', icon: 'rupee', tone: 'blue', hint: 'All POs before GST, last 6 months' },
    { type: 'kpi', label: 'Open POs', entity: 'purchaseOrders', agg: 'count', where: (r) => ['Draft', 'Approved', 'Ordered'].includes(r.status), icon: 'cart', tone: 'amber', hint: 'Not yet received' },
    { type: 'kpi', label: 'To pay suppliers', entity: 'purchaseOrders', agg: 'sum', field: 'toPay', where: (r) => isPayable(r), format: 'money', icon: 'receipt', tone: 'red', hint: 'Checked bills, incl. GST' },
    { type: 'kpi', label: 'Savings identified / month', entity: 'priceBenchmarks', agg: 'sum', field: 'potentialSaving', where: (r) => r.verdict === 'Overpaying', format: 'money', icon: 'percent', tone: 'violet', hint: 'By renegotiating prices' },
    { type: 'chart', kind: 'area', title: 'Spend trend', entity: 'purchaseOrders', by: 'date', bucket: 'month', agg: 'sum', field: 'amount', where: (r) => r.status !== 'Cancelled', money: true, span: 8 },
    { type: 'chart', kind: 'pie', title: 'PO pipeline', entity: 'purchaseOrders', by: 'status', agg: 'count', span: 4 },
    { type: 'list', title: 'Supplier leaderboard', entity: 'vendors', sort: { key: 'score', dir: 'desc' }, primary: 'name', secondary: 'category', value: 'score', badge: 'tier', limit: 6, span: 6 },
    { type: 'list', title: 'Where you are overpaying', entity: 'priceBenchmarks', where: (r) => r.verdict === 'Overpaying', sort: { key: 'potentialSaving', dir: 'desc' }, primary: 'item', secondary: 'supplier', value: 'potentialSaving', badge: 'verdict', span: 6 },
  ],
}

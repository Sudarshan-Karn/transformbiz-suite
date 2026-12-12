import type { Entity, Field, Line, Row } from '@tb/core'
import { COMPANY_A, COMPANY_B, CITIES, NAMES, daysBetween, todayISO, makeRng, gstTotals, getRows, getEntity, money, fmtDate, SELLER } from '@tb/core'
import { f, N, id, A } from './h'
import { gstr1B2B, gstr1HSN, tallySales, eInvoiceJson, eWayBillJson } from './filings'
import { invoiceNudge, customerDuesNudge, toSupplier, toEmployee } from './nudge'

const phone = (r: ReturnType<typeof makeRng>) => `+91 9${r.int(1000, 9999)}${r.int(10, 99)}${r.int(100, 999)}`.replace(/(\d{5})(\d{5})$/, '$1 $2')
const slug = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '')
/** GST state code for each sample city, so a buyer's GSTIN matches its city. */
const STATE: Record<string, string> = { Mumbai: '27', Delhi: '07', Bengaluru: '29', Chennai: '33', Pune: '27', Ahmedabad: '24', Surat: '24', Jaipur: '08', Kolkata: '19', Hyderabad: '36', Ludhiana: '03', Coimbatore: '33' }
const ALNUM = 'ABCDEFGHJKLMNPQRSTUVWXYZ'

/** Item master used by Products and by sample invoice and quote lines: [name, category, unit, cost, HSN, GST %] */
export const CATALOG: [string, string, string, number, string, number][] = [
  ['Cotton Yarn 40s', 'Raw Material', 'Kg', 380, '5205', 5], ['HDPE Granules', 'Raw Material', 'Kg', 112, '3901', 18], ['Corrugated Box 5-ply', 'Packaging', 'Nos', 38, '4819', 18],
  ['Steel Sheet 2mm', 'Raw Material', 'Kg', 74, '7208', 18], ['Industrial Adhesive 20L', 'Consumables', 'Ltr', 1450, '3506', 18], ['Packing Tape 48mm', 'Packaging', 'Nos', 46, '3919', 18],
  ['Bearing 6205', 'Spares', 'Nos', 210, '8482', 18], ['Lubricant Oil SAE 40', 'Consumables', 'Ltr', 285, '2710', 18], ['Stainless Bolt M10', 'Spares', 'Nos', 12, '7318', 18],
  ['Copper Wire 2.5mm', 'Raw Material', 'Mtr', 62, '8544', 18], ['LED Panel 18W', 'Finished Goods', 'Nos', 340, '9405', 18], ['Aluminium Profile', 'Finished Goods', 'Mtr', 190, '7604', 18],
  ['PVC Resin', 'Raw Material', 'Kg', 98, '3904', 18], ['Safety Gloves', 'Consumables', 'Box', 520, '4015', 18], ['Printed Label Roll', 'Packaging', 'Nos', 75, '4821', 18], ['Pallet Wrap Film', 'Packaging', 'Nos', 410, '3920', 18],
]
/** Items that carry a shelf life, so only their batches get an expiry date. */
export const PERISHABLE = new Set(['Industrial Adhesive 20L', 'Lubricant Oil SAE 40', 'PVC Resin', 'Packing Tape 48mm', 'Printed Label Roll'])

/** 1–3 sample lines worth roughly `lo`–`hi` before GST. */
export function sampleLines(r: ReturnType<typeof makeRng>, lo: number, hi: number): Line[] {
  const n = r.int(1, 3), out: Line[] = []
  for (let k = 0; k < n; k++) {
    const i = r.int(0, CATALOG.length - 1), [item, , unit, cost, hsn, gstRate] = CATALOG[i], rate = Math.round(cost * 1.3)
    out.push({ item, product: `products-${i + 1}`, hsn, unit, qty: Math.max(1, Math.round(r.money(lo, hi, 500) / n / rate)), rate, gstRate })
  }
  return out
}
const linesField: Field = { key: 'lines', label: 'Items', type: 'lines', required: true, hideInTable: true, party: { field: 'customer', entity: 'customers' } }
/** Totals for a row with GST lines; an older single-amount row is read as one line. */
export function lineTotals(v: Row) {
  const lines: Line[] = Array.isArray(v.lines) && v.lines.length ? v.lines : v.amount ? [{ item: 'Goods', hsn: '', qty: 1, rate: +v.amount, gstRate: parseFloat(v.gstRate) || 0 }] : []
  const t = gstTotals(lines, getRows('customers').find((c) => c.id === v.customer)?.gstin)
  return { lines, amount: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, gst: t.tax, total: t.total }
}
export const LINE_FIELDS = { linesField }
export const MODES = ['UPI', 'NEFT', 'RTGS', 'Cheque', 'Cash', 'Card']
export const refFor = (r: ReturnType<typeof makeRng>, mode: string) =>
  mode === 'Cash' ? '' : mode === 'Cheque' ? `CHQ ${r.int(100000, 999999)}` : mode === 'UPI' ? `UPI ${r.int(100000, 999999)}${r.int(100000, 999999)}` : `UTR ${['HDFC', 'ICIC', 'SBIN', 'UTIB'][r.int(0, 3)]}R${r.int(10000000, 99999999)}`

export const employees: Entity = {
  key: 'employees', label: 'Employee', plural: 'Employees', icon: 'users', description: 'Your people directory, shared across every module.',
  nudge: (r) => toEmployee(r.id, 'Quick check-in', 'Could you please share a quick update on your priority tasks for today, and tell me if anything is holding you up?'),
  titleField: 'name', subtitleField: 'designation', autoCode: { field: 'code', prefix: 'EMP-', pad: 3 },
  fields: [
    f.code('code', 'Emp ID'), f.text('name', 'Full name', { required: true }), f.text('designation', 'Designation', { required: true }),
    f.sel('department', 'Department', ['Operations', 'Sales', 'Accounts', 'HR', 'Production', 'Warehouse'], { filter: true, required: true }),
    f.email('email', 'Email'), f.phone('phone', 'Phone'), f.date('joinDate', 'Date of joining'), f.money('salary', 'Monthly CTC', { required: true }),
    f.text('uan', 'UAN (PF)', { hideInTable: true, hint: '12-digit Universal Account Number' }),
    f.text('pan', 'PAN', { hideInTable: true }), f.text('esiNo', 'ESI IP number', { hideInTable: true, hint: 'Only for people earning up to ₹21,000 a month' }),
    f.text('bankName', 'Bank', { hideInTable: true }), f.text('bankAccount', 'Bank account number', { hideInTable: true, hint: 'Salary is paid here' }), f.text('ifsc', 'IFSC', { hideInTable: true, hint: '11 characters, e.g. HDFC0001234' }),
    f.sel('status', 'Status', ['Active', 'On Leave', 'Resigned'], { tabs: true }),
  ],
  seed: (r) => A(N.employees).map((i) => {
    const dept = ['Operations', 'Sales', 'Accounts', 'HR', 'Production', 'Warehouse'][i % 6]
    const des: Record<string, string[]> = { Operations: ['Operations Manager', 'Logistics Executive'], Sales: ['Sales Manager', 'Sales Executive'], Accounts: ['Accountant', 'Accounts Executive'], HR: ['HR Manager', 'HR Executive'], Production: ['Production Supervisor', 'Machine Operator'], Warehouse: ['Warehouse Lead', 'Store Keeper'] }
    return payDetails(i, { name: NAMES[i], designation: des[dept][i < 6 ? 0 : 1], department: dept, email: `${slug(NAMES[i].split(' ')[0])}@demo.transformbiz.in`, phone: phone(r), joinDate: r.day(-r.int(120, 1500)), salary: r.money(18000, 95000, 500), uan: String(100734520000 + i * 7919), status: i === 9 ? 'On Leave' : 'Active' })
  }),
}
/** PAN, ESI number and salary account for a sample employee, worked out from its position so other sample data stays the same. One person has no bank details yet. */
function payDetails(i: number, e: { name: string; salary: number; [k: string]: any }) {
  const banks: [string, string, number][] = [['HDFC Bank', 'HDFC', 14], ['ICICI Bank', 'ICIC', 12], ['State Bank of India', 'SBIN', 11], ['Axis Bank', 'UTIB', 15], ['Kotak Mahindra Bank', 'KKBK', 10]]
  const [bankName, code, len] = banks[i % 5], digits = String(5010023456789012 + i * 7919331).slice(-len)
  const pan = `${ALNUM[i % 24]}${ALNUM[(i * 7 + 3) % 24]}${ALNUM[(i * 5 + 11) % 24]}P${e.name.split(' ')[1]?.[0] ?? 'X'}${String(1000 + ((i * 7331) % 9000))}${ALNUM[(i * 3 + 5) % 24]}`
  return { ...e, pan, esiNo: e.salary <= 21000 ? String(3112345600 + i * 1307) : '', ...(i === 8 ? {} : { bankName, bankAccount: digits, ifsc: `${code}0${String(100000 + i * 4129).slice(-6)}` }) }
}

export const customers: Entity = {
  key: 'customers', label: 'Customer', plural: 'Customers', icon: 'building', description: 'Every buyer in one place, shared by Sales, Billing and Payments.',
  nudge: (r) => customerDuesNudge(r.id),
  titleField: 'name', subtitleField: 'city', autoCode: { field: 'code', prefix: 'CUS-', pad: 3 },
  fields: [
    f.code('code', 'Code'), f.text('name', 'Business name', { required: true }), f.text('contact', 'Contact person'), f.phone('phone', 'Phone'), f.email('email', 'Email'),
    f.text('city', 'City', { required: true }), f.text('gstin', 'GSTIN', { hideInTable: true }),
    f.sel('type', 'Type', ['Retail', 'Wholesale', 'Distributor', 'Export'], { filter: true }), f.money('creditLimit', 'Credit limit'),
    f.sel('status', 'Status', ['Active', 'Inactive'], { tabs: true }),
  ],
  seed: (r) => A(N.customers).map((i) => {
    const name = `${COMPANY_A[i % 15]} ${COMPANY_B[(i * 3 + 1) % 14]}`
    const city = CITIES[i % 12], pan = `${ALNUM[r.int(0, 23)]}${ALNUM[r.int(0, 23)]}${ALNUM[r.int(0, 23)]}C${name[0]}${r.int(1000, 9999)}${ALNUM[r.int(0, 23)]}`
    return { name, contact: NAMES[(i + 5) % 18], phone: phone(r), email: `accounts@${slug(name)}.in`, city, gstin: `${STATE[city]}${pan}1Z${r.int(1, 9)}`, type: r.pick(['Retail', 'Wholesale', 'Distributor', 'Export']), creditLimit: r.money(100000, 1500000, 50000), status: i === 11 ? 'Inactive' : 'Active' }
  }),
}

export const vendors: Entity = {
  key: 'vendors', label: 'Supplier', plural: 'Suppliers', icon: 'truck', description: 'Supplier master with live performance scorecards.',
  nudge: (r) => { const open = getRows('purchaseOrders').filter((p) => p.supplier === r.id && ['Approved', 'Ordered'].includes(p.status)); return toSupplier(r.id, open.length ? 'Our open purchase orders' : 'Purchase requirement', open.length ? `Please share the delivery status for our open order${open.length > 1 ? 's' : ''}: ${open.slice(0, 5).map((p) => `${p.number}${p.expected ? ` (expected ${fmtDate(p.expected)})` : ''}`).join(', ')}.` : 'We have a purchase requirement coming up. Please share your latest price list and current delivery times.') },
  titleField: 'name', subtitleField: 'city', autoCode: { field: 'code', prefix: 'SUP-', pad: 3 },
  fields: [
    f.code('code', 'Code'), f.text('name', 'Supplier', { required: true }), f.text('contact', 'Contact person'), f.phone('phone', 'Phone'), f.email('email', 'Email'), f.text('city', 'City', { required: true }),
    f.text('gstin', 'GSTIN', { hideInTable: true, hint: 'Decides CGST + SGST or IGST on purchase orders' }), f.sel('terms', 'Payment terms', ['Advance', '15 days', '30 days', '45 days', '60 days'], { hideInTable: true }),
    f.sel('currency', 'Billing currency', ['INR', 'USD', 'EUR', 'GBP', 'CNY', 'AED', 'JPY'], { hideInTable: true, hint: 'For suppliers abroad: their orders are priced in this currency, with no GST' }),
    f.sel('category', 'Category', ['Raw Material', 'Packaging', 'Logistics', 'Services', 'Machinery'], { filter: true, required: true }),
    f.pct('onTime', 'On-time delivery %'), f.pct('quality', 'Quality %'), f.calc('score', 'Score', 'percent'),
    f.calc('tier', 'Tier', 'select', { options: ['Preferred', 'Approved', 'Watchlist'], tabs: true }),
  ],
  compute: (v) => { const s = Math.round(((+v.onTime || 0) + (+v.quality || 0)) / 2); return { score: s, tier: s >= 90 ? 'Preferred' : s >= 80 ? 'Approved' : 'Watchlist' } },
  seed: (r) => A(N.vendors).map((i) => {
    const name = `${COMPANY_A[(i + 7) % 15]} ${COMPANY_B[(i * 5 + 2) % 14]}`, city = CITIES[(i + 3) % 12]
    return {
      name, contact: NAMES[(i + 9) % 18], phone: phone(r), city,
      category: ['Raw Material', 'Packaging', 'Logistics', 'Services', 'Machinery'][i % 5], onTime: r.int(68, 99), quality: r.int(72, 99),
      email: `sales@${slug(name)}.in`, gstin: `${STATE[city]}${ALNUM[(i * 7) % 24]}${ALNUM[(i * 3 + 5) % 24]}${ALNUM[(i + 11) % 24]}F${name[0]}${4100 + i * 37}${ALNUM[(i * 5) % 24]}1Z${(i % 9) + 1}`,
      terms: ['30 days', '45 days', '15 days', '30 days', 'Advance', '60 days', '30 days', '45 days', '30 days'][i % 9], currency: 'INR',
      // One supplier abroad, so imports, foreign-currency orders and landed costs show in the demo.
      ...(i === 8 ? { name: 'Hamburg Lager Technik GmbH', city: 'Hamburg', gstin: '', email: 'sales@hamburg-lager.de', category: 'Machinery', terms: 'Advance', currency: 'EUR' } : {}),
    }
  }),
}

export const products: Entity = {
  key: 'products', label: 'Product', plural: 'Products & Stock', icon: 'package', description: 'Items, stock levels and reorder points across locations.',
  titleField: 'name', subtitleField: 'sku', autoCode: { field: 'sku', prefix: 'SKU-', pad: 4 }, defaultSort: { key: 'status', dir: 'desc' },
  fields: [
    f.code('sku', 'SKU'), f.text('name', 'Item name', { required: true }),
    f.sel('category', 'Category', ['Raw Material', 'Finished Goods', 'Packaging', 'Spares', 'Consumables'], { filter: true, required: true }),
    f.sel('unit', 'Unit', ['Nos', 'Kg', 'Ltr', 'Mtr', 'Box'], { hideInTable: true }),
    f.sel('location', 'Primary location', ['Mumbai WH', 'Delhi WH', 'Pune Plant'], { filter: true }),
    f.num('stock', 'In stock', { required: true }), f.num('reorderLevel', 'Reorder level', { required: true, hint: 'Alert fires when stock falls to this level' }),
    f.money('cost', 'Cost / unit'), f.money('price', 'Sale price', { hideInTable: true }),
    f.text('hsn', 'HSN code', { hideInTable: true }), f.sel('gstRate', 'GST %', ['0', '5', '18', '40'], { hideInTable: true }),
    f.calc('stockValue', 'Stock value', 'money'),
    f.calc('status', 'Status', 'select', { options: ['In Stock', 'Low Stock', 'Out of Stock'], tabs: true }),
  ],
  compute: (p) => { const s = +p.stock || 0, lv = +p.reorderLevel || 0; return { stockValue: s * (+p.cost || 0), status: s <= 0 ? 'Out of Stock' : s <= lv ? 'Low Stock' : 'In Stock' } },
  stats: [
    { label: 'Total SKUs', agg: 'count' }, { label: 'Stock value', agg: 'sum', field: 'stockValue', format: 'money' },
    { label: 'Low stock', agg: 'count', where: (r) => r.status === 'Low Stock' }, { label: 'Out of stock', agg: 'count', where: (r) => r.status === 'Out of Stock' },
  ],
  seed: (r) => CATALOG.map(([name, category, unit, cost, hsn, gst], i) => {
    const lv = r.int(20, 120)
    const stock = i === 8 ? 0 : i % 5 === 2 ? r.int(2, lv) : r.int(lv + 15, lv * 5)
    return { name, category, unit, location: ['Mumbai WH', 'Delhi WH', 'Pune Plant'][i % 3], stock, reorderLevel: lv, cost, price: Math.round(cost * 1.3), hsn, gstRate: String(gst) }
  }),
}

export const invoices: Entity = {
  key: 'invoices', label: 'Invoice', plural: 'Invoices', icon: 'receipt', description: 'GST invoices with HSN-wise items, CGST/SGST or IGST worked out from the buyer’s state, and part payments.', printable: true,
  nudge: invoiceNudge,
  titleField: 'number', subtitleField: 'customer', autoCode: { field: 'number', prefix: 'INV-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' },
  exports: [gstr1B2B, gstr1HSN, eInvoiceJson, eWayBillJson, tallySales],
  collect: (r) => {
    if (!(r.balance > 0)) return null
    const c = getRows('customers').find((x) => x.id === r.customer)
    const overdue = r.status === 'Overdue'
    return {
      amount: r.balance, note: `Invoice ${r.number}`, ref: String(r.number), to: { name: c?.contact || c?.name, phone: c?.phone, email: c?.email },
      subject: `${overdue ? 'Payment reminder' : 'Payment due'}: ${r.number} for ${money(r.balance)}`,
      message: (upi) => `Dear ${c?.contact || c?.name || 'Sir/Madam'},\n\n${overdue ? 'A reminder that' : 'This is to let you know that'} ${money(r.balance)} is ${overdue ? 'pending' : 'due'} on invoice ${r.number} dated ${fmtDate(r.date)}${r.dueDate ? `, due on ${fmtDate(r.dueDate)}` : ''}.${upi ? `\n\nYou can pay by UPI to ${upi} (note: ${r.number}), or by bank transfer quoting the invoice number.` : ' Please quote the invoice number when you pay.'}\n\nThank you,\nAccounts, ${SELLER.name}`,
    }
  },
  actions: [{ label: 'Record payment', icon: 'cash', tone: 'green', toast: 'Payment recorded & receipt created', when: (r) => r.balance > 0,
    form: {
      title: (r) => `Record a payment for ${r.number}`, submit: 'Record payment',
      note: (r) => `Balance due ${money(r.balance)}. Enter a smaller amount for a part payment; the rest stays outstanding.`,
      fields: [{ key: 'amount', label: 'Amount received (₹)', type: 'money' }, { key: 'date', label: 'Received on', type: 'date' }, { key: 'mode', label: 'Mode', type: 'select', options: MODES }, { key: 'reference', label: 'UTR / cheque no. / UPI ref', type: 'text', hint: 'Not needed for cash' }, { key: 'tds', label: 'TDS deducted by the customer (₹)', type: 'money', hint: 'Leave 0 if they paid in full. TDS counts against the invoice but is not cash received.' }],
      defaults: (r) => ({ amount: r.balance, date: todayISO(), mode: 'NEFT', tds: 0 }),
      validate: (x, r) => !(+x.amount > 0) ? 'Enter the amount received.' : +x.amount + (+x.tds || 0) > r.balance + 0.5 ? `Amount plus TDS is more than the ${money(r.balance)} still due.` : !x.date ? 'Pick the date it was received.' : !x.mode ? 'Pick how it was paid.' : x.mode !== 'Cash' && !String(x.reference ?? '').trim() ? 'Add the UTR, cheque number or UPI reference.' : null,
    },
    run: (r, ctx, x) => ctx.save('payments', { invoice: r.id, date: x.date, amount: +x.amount, mode: x.mode, reference: x.mode === 'Cash' ? '' : String(x.reference).trim(), ...(+x.tds > 0 ? { tds: +x.tds, form16a: 'Pending' } : {}) }),
    // With Payments in the app, saving the receipt already updated this invoice; without it, add the amount here.
    patch: (r, x) => { if (getEntity('payments')) return { paid: +r.paid || 0, adjusted: +r.adjusted || 0, collectDays: r.collectDays }; const paid = Math.min(r.total, (+r.paid || 0) + (+x.amount || 0)), adjusted = (+r.adjusted || 0) + (+x.tds || 0); return { paid, adjusted, collectDays: paid + adjusted >= r.total ? Math.max(1, daysBetween(r.date, x.date || todayISO())) : undefined } } }],
  fields: [
    f.code('number', 'Invoice #'), f.ref('customer', 'Customer', 'customers', { required: true }), f.date('date', 'Invoice date', { required: true }), f.date('dueDate', 'Due date', { required: true }),
    LINE_FIELDS.linesField,
    f.calc('amount', 'Taxable value', 'money', { hideInTable: true }), f.calc('cgst', 'CGST', 'money', { hideInTable: true }), f.calc('sgst', 'SGST', 'money', { hideInTable: true }), f.calc('igst', 'IGST', 'money', { hideInTable: true }),
    f.hidden('gst', 'GST', 'money'), f.calc('total', 'Total', 'money'), f.calc('paid', 'Received', 'money'), f.calc('debited', 'Debit notes', 'money', { hideInTable: true }), f.calc('adjusted', 'TDS & credit notes', 'money', { hideInTable: true }), f.calc('balance', 'Balance', 'money'),
    f.calc('status', 'Status', 'select', { options: ['Sent', 'Partial', 'Overdue', 'Paid'], tabs: true }),
    f.calc('ageBucket', 'Ageing', 'select', { options: ['Current', '1-30', '31-60', '61-90', '90+', 'Paid'], hideInTable: true }), f.hidden('collectDays', 'Days to collect'),
  ],
  compute: (v) => {
    // adjusted = TDS the customer deducted + credit notes; it settles the invoice without being cash received
    // debited = debit notes raised later (extra freight, rate revised up); they add to what the customer owes
    const t = lineTotals(v), debited = +v.debited || 0, owed = t.total + debited, adjusted = Math.min(+v.adjusted || 0, owed), paid = Math.min(+v.paid || 0, owed - adjusted), balance = owed - adjusted - paid
    const od = balance > 0 && v.dueDate ? daysBetween(v.dueDate, todayISO()) : 0
    return { ...t, debited, adjusted, paid, balance, status: balance <= 0 ? 'Paid' : od > 0 ? 'Overdue' : paid > 0 ? 'Partial' : 'Sent', ageBucket: balance <= 0 ? 'Paid' : od <= 0 ? 'Current' : od <= 30 ? '1-30' : od <= 60 ? '31-60' : od <= 90 ? '61-90' : '90+' }
  },
  stats: [
    { label: 'Invoices', agg: 'count' }, { label: 'Billed (incl. GST)', agg: 'sum', field: 'total', format: 'money' },
    { label: 'Outstanding', agg: 'sum', field: 'balance', format: 'money' }, { label: 'Overdue', agg: 'count', where: (r) => r.status === 'Overdue' },
  ],
  seed: (r, get) => A(N.invoices).map((i) => {
    const date = r.day(-Math.round(5 + ((N.invoices - 1 - i) / N.invoices) * 175 + r.int(0, 3))), age = daysBetween(date, todayISO())
    const terms = r.pick([15, 30, 30, 45]); const d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + terms)
    const customer = id('customers', N.customers, r), lines = sampleLines(r, 15000, 420000)
    const total = gstTotals(lines, get('customers').find((c) => c.id === customer)?.gstin).total
    // Only invoices old enough to have been paid get a payment, so receipts never land in the future.
    const roll = r.next(); const full = roll < 0.6 && age >= 9, part = !full && roll < 0.75 && age >= 5
    const paid = full ? total : part ? Math.round((total * r.int(30, 70)) / 100 / 100) * 100 : 0
    return { customer, date, dueDate: d.toISOString().slice(0, 10), lines, paid, collectDays: full ? r.int(Math.min(9, age), Math.min(58, age)) : undefined }
  }),
}

export const SHARED = { employees, customers, vendors, products, invoices }

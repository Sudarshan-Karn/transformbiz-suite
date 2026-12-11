import { paymentsAlerts, form16aDue } from './alerts'
export { form16aDue } from './alerts'
import { createElement } from 'react'
import type { Entity, ModuleDef } from '@tb/core'
import { f, N, id, A } from './h'
import { customers, invoices, MODES, refFor } from './common'
import { todayISO, daysBetween, getRows, patchRow, waLink, mailLink, refLabel } from '@tb/core'
import { bankStatementCsv } from './bank'
import { reminderText } from './collect'
import { activities } from './crm-data'
import { Customer360 } from './crm360'
import { CustomerLedger } from './payments-ledger'
import type { Row } from '@tb/core'

const addMonths = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10) }
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
const r2 = (n: number) => Math.round(n * 100) / 100

/** Keep an invoice's "received" (cash) and "adjusted" (TDS deducted + credit notes) in step with what is recorded against it. */
export function syncInvoice(invoiceId: string) {
  const inv = getRows('invoices').find((i) => i.id === invoiceId); if (!inv) return
  const ps = getRows('payments').filter((x) => x.invoice === inv.id), cns = getRows('creditNotes').filter((x) => x.invoice === inv.id)
  const paid = ps.reduce((a, x) => a + (+x.amount || 0), 0), adjusted = ps.reduce((a, x) => a + (+x.tds || 0), 0) + cns.reduce((a, x) => a + (+x.total || 0), 0)
  const last = [...ps, ...cns].map((x) => x.date).sort().pop()
  patchRow('invoices', inv.id, { paid, adjusted, collectDays: paid + adjusted >= inv.total - 0.5 && last ? Math.max(1, daysBetween(inv.date, last)) : undefined })
}

/** Income-tax sections a customer may deduct TDS under, with the usual rate on the taxable value. */
export const TDS_SECTIONS: Record<string, { rate: number; what: string }> = {
  '194Q': { rate: 0.1, what: 'purchase of goods' }, '194C': { rate: 2, what: 'contract or job work (company)' }, '194J': { rate: 10, what: 'professional or technical fees' },
  '194H': { rate: 2, what: 'commission' }, '194I': { rate: 10, what: 'rent of land or building' },
}
export const quarterOf = (iso: string) => { const y = +iso.slice(0, 4), m = +iso.slice(5, 7), fy = m <= 3 ? y - 1 : y; return `Q${m <= 3 ? 4 : m <= 6 ? 1 : m <= 9 ? 2 : 3} FY${String(fy).slice(2)}-${String(fy + 1).slice(2)}` }

export { reminderText } from './collect'

const payments: Entity = {
  key: 'payments', label: 'Payment', plural: 'Payments Received', icon: 'cash', description: 'Every rupee received, linked to its invoice.',
  titleField: 'code', subtitleField: 'invoice', autoCode: { field: 'code', prefix: 'RCT-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' }, printable: true,
  afterWrite: (p) => syncInvoice(p.invoice),
  compute: (p) => (+p.tds > 0 && !p.form16a ? { form16a: 'Pending' } : {}),
  fields: [f.code('code', 'Receipt #'), f.ref('invoice', 'Invoice', 'invoices', { required: true }), f.date('date', 'Received on', { required: true }), f.money('amount', 'Amount received', { required: true, hint: 'Cash that reached your bank. Part payments are fine: the invoice keeps the rest as outstanding' }), f.sel('mode', 'Mode', MODES, { filter: true, required: true }), f.text('reference', 'UTR / cheque / UPI ref', { hint: 'Leave blank for cash' }),
    f.money('tds', 'TDS deducted', { hint: 'What the customer kept back as TDS. It settles the invoice but is claimed in your tax return, so chase the Form 16A' }),
    f.sel('tdsSection', 'TDS section', Object.keys(TDS_SECTIONS), { hideInTable: true }), f.sel('form16a', 'Form 16A', ['Pending', 'Received'], { filter: true, hint: 'The TDS certificate from the customer. Without it the credit may not show in your 26AS' })],
  actions: [{ label: 'Form 16A received', icon: 'check', tone: 'green', when: (r) => +r.tds > 0 && r.form16a !== 'Received', toast: 'Marked received. It drops off the TDS chase list.', patch: () => ({ form16a: 'Received' }) }],
  stats: [{ label: 'Receipts', agg: 'count' }, { label: 'Total received', agg: 'sum', field: 'amount', format: 'money' }, { label: 'TDS deducted', agg: 'sum', field: 'tds', format: 'money' }, { label: 'Form 16A pending', agg: 'count', where: (r) => +r.tds > 0 && r.form16a !== 'Received' }],
  seed: (r, get) => get('invoices').filter((i) => i.paid > 0).map((i, k) => {
    const age = daysBetween(i.date, todayISO()), d = new Date(i.date + 'T12:00:00'); d.setDate(d.getDate() + (i.collectDays ?? r.int(Math.min(5, age), Math.min(40, age))))
    const mode = i.paid > 200000 ? r.pick(['NEFT', 'RTGS']) : r.pick(['UPI', 'NEFT', 'NEFT', 'RTGS', 'Cheque', 'Cash'])
    const date = d.toISOString().slice(0, 10)
    // Most larger buyers deduct TDS under 194Q (0.1% of the value before GST) when they pay for goods.
    const sec = i.paid >= i.total && i.amount > 150000 && mode !== 'Cash' && k % 3 !== 2 ? '194Q' : ''
    const tds = sec ? r2((i.amount * TDS_SECTIONS[sec].rate) / 100) : 0
    if (tds) patchRow('invoices', i.id, { paid: i.paid - tds, adjusted: (+i.adjusted || 0) + tds })
    return { invoice: i.id, date, amount: i.paid - tds, mode, reference: refFor(r, mode), ...(tds ? { tds, tdsSection: sec, form16a: form16aDue(date) < todayISO() && k % 3 ? 'Received' : 'Pending' } : {}) }
  }),
}

/** Credit notes: a return, a rate difference or a discount given after the invoice. They cut what the customer owes. */
const creditNotes: Entity = {
  key: 'creditNotes', label: 'Credit note', plural: 'Credit Notes', icon: 'file', printable: true,
  description: 'Sales returns, rate differences and discounts given after billing. Each one reduces the invoice balance and goes into GSTR-1 as a credit note.',
  titleField: 'number', subtitleField: 'invoice', autoCode: { field: 'number', prefix: 'CN-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' },
  afterWrite: (c) => syncInvoice(c.invoice),
  fields: [f.code('number', 'Note #'), f.ref('invoice', 'Against invoice', 'invoices', { required: true }), f.calc('customer', 'Customer', 'ref', { ref: 'customers' }), f.date('date', 'Date', { required: true }),
    f.sel('reason', 'Reason', ['Sales return', 'Rate difference', 'Discount after sale', 'Damaged in transit', 'Short supply'], { filter: true, required: true }),
    f.money('taxable', 'Taxable value', { required: true, hint: 'Before GST' }), f.sel('gstRate', 'GST %', ['0', '5', '18', '40'], { required: true }), f.calc('gst', 'GST', 'money'), f.calc('total', 'Credit note value', 'money'),
    f.area('note', 'Note to customer')],
  compute: (c) => { const inv = getRows('invoices').find((i) => i.id === c.invoice), gst = r2(((+c.taxable || 0) * (parseFloat(c.gstRate) || 0)) / 100); return { customer: inv?.customer ?? c.customer, gst, total: r2((+c.taxable || 0) + gst) } },
  stats: [{ label: 'Credit notes', agg: 'count' }, { label: 'Value', agg: 'sum', field: 'total', format: 'money' }],
  exports: [{
    label: 'GSTR-1: credit notes to registered buyers (CSV)',
    hint: 'One row per note, in the column order of the GST offline tool’s cdnr sheet. Check each note against your books, then file the return yourself on the GST portal.',
    month: (r) => (r.date ? String(r.date).slice(0, 7) : undefined),
    build: (rows, m) => {
      const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
      const ST: Record<string, string> = { '03': 'Punjab', '07': 'Delhi', '08': 'Rajasthan', '19': 'West Bengal', '24': 'Gujarat', '27': 'Maharashtra', '29': 'Karnataka', '33': 'Tamil Nadu', '36': 'Telangana' }
      const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
      const out = [['GSTIN/UIN of Recipient', 'Receiver Name', 'Note Number', 'Note Date', 'Note Type', 'Place Of Supply', 'Reverse Charge', 'Note Supply Type', 'Note Value', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount']]
      for (const c of [...rows].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
        const cu = getRows('customers').find((x) => x.id === c.customer), gstin = String(cu?.gstin ?? ''), code = gstin.slice(0, 2)
        out.push([gstin, String(cu?.name ?? ''), c.number, `${c.date.slice(8, 10)}-${MON[+c.date.slice(5, 7) - 1]}-${c.date.slice(0, 4)}`, 'C', `${code}-${ST[code] ?? ''}`, 'N', 'Regular B2B', (+c.total).toFixed(2), '', c.gstRate, (+c.taxable).toFixed(2), '0.00'])
      }
      return { name: `GSTR1_CDNR_${MON[+m.slice(5, 7) - 1]}_${m.slice(0, 4)}.csv`, text: out.map((r) => r.map(q).join(',')).join('\n') }
    },
  }],
  seed: (r, get) => {
    const open = get('invoices').filter((i) => i.status === 'Overdue' && i.paid === 0 && i.amount > 60000).slice(0, 3)
    return open.map((i, k) => {
      const reason = ['Rate difference', 'Sales return', 'Damaged in transit'][k], taxable = Math.round((i.amount * [0.04, 0.12, 0.06][k]) / 100) * 100
      const gstRate = '18', total = r2(taxable * 1.18)
      patchRow('invoices', i.id, { adjusted: (+i.adjusted || 0) + total })
      return { invoice: i.id, customer: i.customer, date: addDays(i.date, r.int(6, 15)), reason, taxable, gstRate, note: `${reason} on ${i.number}, as agreed with your team.` }
    })
  },
}

const FREQ: Record<string, number> = { Monthly: 1, Quarterly: 3, 'Half-yearly': 6, Yearly: 12 }
/** Turn a repeat-billing plan into a GST invoice dated today. */
export function repeatInvoice(rb: Row) {
  const today = todayISO()
  return { customer: rb.customer, date: today, dueDate: addDays(today, +rb.terms || 15), paid: 0, lines: [{ item: rb.item, hsn: String(rb.hsn ?? ''), qty: 1, unit: /^99/.test(String(rb.hsn ?? '')) ? undefined : 'Nos', rate: +rb.amount || 0, gstRate: parseFloat(rb.gstRate) || 0 }] }
}
/** After raising, the next date moves on by the plan's period (skipping any missed periods). */
export function nextAfterRaise(rb: Row) {
  let next = rb.nextOn || todayISO(); const step = FREQ[rb.every] ?? 1
  do next = addMonths(next, step); while (next <= todayISO())
  return { nextOn: next, lastRaised: todayISO(), raised: (+rb.raised || 0) + 1 }
}

const repeatBilling: Entity = {
  key: 'repeatBilling', label: 'Repeat invoice', plural: 'Repeat Billing', icon: 'history',
  description: 'Rent, maintenance contracts and fixed monthly supplies. On the due date the desk asks you to raise the invoice; one tap makes the GST invoice and moves the plan to its next date.',
  titleField: 'item', subtitleField: 'customer', defaultSort: { key: 'nextOn', dir: 'asc' },
  actions: [
    { label: 'Raise invoice now', icon: 'receipt', tone: 'green', when: (r) => r.status === 'Active', toast: 'Invoice raised. It is in Invoices and on the Collections desk.',
      run: (r, ctx) => ctx.save('invoices', repeatInvoice(r)), patch: (r) => nextAfterRaise(r) },
    { label: 'Pause', icon: 'clock', tone: 'slate', when: (r) => r.status === 'Active', toast: 'Paused. No invoice is suggested until you resume it.', patch: () => ({ status: 'Paused' }) },
    { label: 'Resume', icon: 'play', tone: 'blue', when: (r) => r.status === 'Paused', toast: 'Resumed', patch: (r) => ({ status: 'Active', nextOn: r.nextOn && r.nextOn >= todayISO() ? r.nextOn : todayISO() }) },
  ],
  fields: [f.ref('customer', 'Customer', 'customers', { required: true }), f.text('item', 'What you bill', { required: true }), f.text('hsn', 'HSN / SAC', { required: true, hideInTable: true }),
    f.money('amount', 'Amount before GST', { required: true }), f.sel('gstRate', 'GST %', ['0', '5', '18', '40'], { required: true, hideInTable: true }),
    f.sel('every', 'Every', Object.keys(FREQ), { required: true, filter: true }), f.date('nextOn', 'Next invoice on', { required: true }), f.num('terms', 'Days to pay', { hideInTable: true, hint: 'Due date = invoice date + these days' }),
    f.sel('status', 'Status', ['Active', 'Paused'], { tabs: true }), f.calc('lastRaised', 'Last raised', 'date'), f.hidden('raised', 'Invoices raised')],
  stats: [{ label: 'Plans', agg: 'count' }, { label: 'Due to raise', agg: 'count', where: (r) => r.status === 'Active' && r.nextOn <= todayISO() }],
  seed: (r, get) => {
    const cs = get('customers').filter((c) => c.status === 'Active')
    return [
      { customer: cs[1]?.id, item: 'Warehouse space rent, Bhiwandi bay 4', hsn: '997212', amount: 85000, gstRate: '18', every: 'Monthly', nextOn: addDays(todayISO(), -2), terms: 7, status: 'Active', lastRaised: addMonths(addDays(todayISO(), -2), -1), raised: 8 },
      { customer: cs[4]?.id, item: 'Corrugated Box 5-ply, fixed monthly lot', hsn: '4819', amount: 142000, gstRate: '18', every: 'Monthly', nextOn: todayISO(), terms: 30, status: 'Active', lastRaised: addMonths(todayISO(), -1), raised: 5 },
      { customer: cs[7]?.id, item: 'Pallet Wrap Film, quarterly contract', hsn: '3920', amount: 210000, gstRate: '18', every: 'Quarterly', nextOn: addDays(todayISO(), 9), terms: 30, status: 'Active', lastRaised: addMonths(addDays(todayISO(), 9), -3), raised: 3 },
      { customer: cs[9]?.id, item: 'Packing Tape 48mm, monthly lot', hsn: '3919', amount: 38000, gstRate: '18', every: 'Monthly', nextOn: addDays(todayISO(), 20), terms: 15, status: 'Paused', lastRaised: addMonths(addDays(todayISO(), 20), -2), raised: 6 },
    ].filter((x) => x.customer)
  },
}

/** Open the owner's own WhatsApp or mail app with the reminder typed in; they press send there. */
function openReminder(r: Row, body: string) {
  const inv = getRows('invoices').find((i) => i.id === r.invoice), c = getRows('customers').find((x) => x.id === inv?.customer)
  const url = r.channel === 'Email' ? (c?.email ? mailLink(c.email, `Payment reminder: ${refLabel('invoices', r.invoice)}`, body) : '')
    : r.channel === 'WhatsApp' ? (c?.phone ? waLink(c.phone, body) : '') : ''
  if (url && typeof window !== 'undefined') window.open(url, '_blank', 'noopener')
}

const reminders: Entity = {
  key: 'reminders', label: 'Reminder', plural: 'Auto Reminders', icon: 'send', description: 'Polite-to-firm reminders for WhatsApp, email and SMS. Preview the exact text before it goes. In this demo nothing is actually sent.',
  titleField: 'message', subtitleField: 'invoice', defaultSort: { key: 'scheduledOn', dir: 'desc' },
  actions: [{ label: 'Send now', icon: 'send', tone: 'blue', toast: 'Opened in your WhatsApp or mail with the message ready. Press send there.', when: (r) => r.status === 'Scheduled',
    form: { title: (r) => `Preview: ${r.channel ?? 'WhatsApp'} reminder`, submit: 'Open and send', note: 'This is the exact message the customer gets. Pressing the button opens your own WhatsApp or mail app with it typed in, and you press send there. Nothing goes out on its own.',
      fields: [{ key: 'body', label: 'Message', type: 'textarea', hint: 'preview' }], defaults: (r) => { const inv = getRows('invoices').find((i) => i.id === r.invoice); return { body: r.body || (inv ? reminderText(inv, r.channel, r.tone) : r.message) } } },
    run: (r, _ctx, x) => openReminder(r, x.body),
    patch: (_r, x) => ({ status: 'Sent', scheduledOn: todayISO(), body: x.body }) },
    { label: 'Log promise to pay', icon: 'calendar', tone: 'green', toast: 'Promise logged. It shows on the Collections desk until the money arrives.', when: (r) => ['Sent', 'Replied'].includes(r.status) && !r.promisedOn,
      form: { title: 'When did they promise to pay?', submit: 'Log promise', note: 'Promises show on the Collections desk, and a broken one is flagged the day after.',
        fields: [{ key: 'promisedOn', label: 'Promised date', type: 'date' }, { key: 'promisedAmount', label: 'Amount promised (₹)', type: 'money' }],
        defaults: (r) => { const inv = getRows('invoices').find((i) => i.id === r.invoice); const d = new Date(); d.setDate(d.getDate() + 3); return { promisedOn: d.toISOString().slice(0, 10), promisedAmount: inv?.balance ?? 0 } },
        validate: (x) => !x.promisedOn ? 'Pick the date they promised.' : x.promisedOn < todayISO() ? 'The promised date can’t be in the past.' : !(+x.promisedAmount > 0) ? 'Enter the amount they promised.' : null },
      patch: (_r, x) => ({ status: 'Replied', promisedOn: x.promisedOn, promisedAmount: +x.promisedAmount }) }],
  fields: [f.text('message', 'Message', { required: true }), f.area('body', 'Full text'), f.ref('invoice', 'Invoice', 'invoices', { required: true }), f.sel('channel', 'Channel', ['WhatsApp', 'Email', 'SMS', 'Call'], { filter: true }), f.sel('tone', 'Tone', ['Gentle', 'Firm', 'Final notice'], { hideInTable: true }), f.date('scheduledOn', 'Scheduled'), f.sel('status', 'Status', ['Scheduled', 'Sent', 'Replied', 'Failed'], { tabs: true }),
    f.date('promisedOn', 'Promised to pay on'), f.money('promisedAmount', 'Promised amount', { hideInTable: true })],
  seed: (r, get) => get('invoices').filter((i) => i.status === 'Overdue' || i.status === 'Partial').flatMap((i) => {
    const tone = i.ageBucket === '90+' || i.ageBucket === '61-90' ? 'Final notice' : i.ageBucket === '31-60' ? 'Firm' : 'Gentle'
    const channel = r.pick(['WhatsApp', 'WhatsApp', 'Email', 'SMS'])
    return [{ message: `${tone} reminder for ${i.number}`, body: reminderText(i, channel, tone), invoice: i.id, channel, tone, scheduledOn: r.day(-r.int(0, 12)), status: r.pick(['Sent', 'Replied', 'Sent', 'Failed']) }]
  }).slice(0, 18).map((x, k) => {
    // Customers who replied promised a date: some still ahead, a couple already missed.
    if (x.status !== 'Replied') return x
    const inv = get('invoices').find((i) => i.id === x.invoice), d = new Date(); d.setDate(d.getDate() + ((k * 3) % 11) - 3)
    return { ...x, promisedOn: d.toISOString().slice(0, 10), promisedAmount: inv?.balance ?? 0 }
  }).concat([{ message: 'Gentle reminder due tomorrow', body: '', invoice: 'invoices-3', channel: 'WhatsApp', tone: 'Gentle', scheduledOn: r.day(1), status: 'Scheduled' }]),
}

/** A bank credit already reflected in Payments Received (same invoice, date and amount). */
function recorded(t: Row, invoice: string) {
  return getRows('payments').some((p) => p.invoice === invoice && p.date === t.date && Math.round(+p.amount) === Math.round(+t.amount))
}
/** Save a receipt for a bank credit, capped at what the invoice still owes, so the invoice balance updates. */
function receipt(t: Row, invoice: string, ctx: { save: (k: string, row: Partial<Row>) => void }) {
  const inv = getRows('invoices').find((i) => i.id === invoice)
  if (!inv || recorded(t, invoice)) return
  const amount = Math.min(+t.amount || 0, +inv.balance || 0)
  if (!(amount > 0)) return
  const d = String(t.description ?? '').toUpperCase()
  const mode = /UPI/.test(d) ? 'UPI' : /RTGS/.test(d) ? 'RTGS' : /CLG|CHQ|CHEQUE/.test(d) ? 'Cheque' : /CASH/.test(d) ? 'Cash' : 'NEFT'
  ctx.save('payments', { invoice, date: t.date, amount, mode, reference: String(t.description ?? '').slice(0, 35) })
}

const bank: Entity = {
  key: 'bankTxns', label: 'Bank entry', plural: 'Bank Reconciliation', icon: 'bank', description: 'Bank credits auto-matched to invoices. Review the exceptions.',
  titleField: 'description', subtitleField: 'matchedInvoice', defaultSort: { key: 'date', dir: 'desc' },
  importer: bankStatementCsv,
  actions: [
    { label: 'Confirm match', icon: 'check', tone: 'green', when: (r) => r.status === 'Review' && !!r.matchedInvoice,
      toast: 'Match confirmed and the receipt recorded against the invoice', run: (r, ctx) => receipt(r, r.matchedInvoice, ctx), patch: () => ({ status: 'Matched' }) },
    { label: 'Record receipt', icon: 'receipt', tone: 'green', when: (r) => r.status === 'Matched' && !!r.matchedInvoice && !recorded(r, r.matchedInvoice),
      toast: 'Receipt recorded. The invoice balance is updated.', run: (r, ctx) => receipt(r, r.matchedInvoice, ctx) },
    { label: 'Match to an invoice', icon: 'bank', tone: 'blue', when: (r) => r.status !== 'Matched' && !r.matchedInvoice,
      form: { title: 'Which invoice is this money for?', submit: 'Match and record', note: (r) => `Credit of ₹${Math.round(+r.amount).toLocaleString('en-IN')} on ${r.date}. A receipt is recorded against the invoice you pick.`,
        fields: [{ key: 'invoice', label: 'Invoice', type: 'ref', ref: 'invoices' }], validate: (x) => (x.invoice ? null : 'Pick the invoice this payment is for.') },
      toast: 'Matched and the receipt recorded', run: (r, ctx, x) => receipt(r, x.invoice, ctx), patch: (_r, x) => ({ matchedInvoice: x.invoice, status: 'Matched' }) },
  ],
  fields: [f.date('date', 'Date', { required: true }), f.text('description', 'Narration', { required: true }), f.money('amount', 'Credit', { required: true }), f.ref('matchedInvoice', 'Matched invoice', 'invoices'), f.sel('status', 'Status', ['Matched', 'Unmatched', 'Review'], { tabs: true })],
  stats: [{ label: 'Entries', agg: 'count' }, { label: 'Auto-matched', agg: 'count', where: (r) => r.status === 'Matched' }, { label: 'Needs review', agg: 'count', where: (r) => r.status !== 'Matched' }],
  seed: (r, get) => get('payments').slice(0, 22).map((p, i) => { const un = i % 7 === 3; return { date: p.date, description: `${p.mode === 'Cash' ? 'CASH DEPOSIT BRANCH' : p.mode === 'Cheque' ? `CLG ${p.reference}` : `${p.mode} CR ${p.reference}`} ${un ? 'UNKNOWN PARTY' : ''}`.trim(), amount: p.amount, matchedInvoice: un ? '' : p.invoice, status: un ? 'Unmatched' : i % 7 === 5 ? 'Review' : 'Matched' } }),
}

export const paymentsMod: ModuleDef = {
  id: 'payments', name: 'Customer Payment Manager', short: 'Payments', icon: 'card', accent: "#15803D", homeLabel: "Collections desk", quote: "Customers pay when they remember, and I chase them by phone.", proof: [{ big: "60 → 45", label: "day payment cycle" }, { big: "₹10–30L", label: "recovered every year" }],
  tagline: 'Get paid on time. Automated reminders, ageing reports and bank auto-reconciliation shrink your collection cycle.',
  problem: 'Late payments affecting cash flow', results: 'Reduce payment cycles 60→45 days | Recover ₹10–30L annually',
  features: ['Expected cash in for the next four weeks, customer by customer', 'A reminder plan: 3 days before due, on the day, then 7, 21 and 45 days late', 'Promises to pay tracked, broken ones flagged', 'Reminders and statements with your UPI ID, previewed before they go', 'Customer ledger with running balance, print or send on WhatsApp', 'TDS deducted by customers tracked until the Form 16A arrives', 'Credit notes that cut the balance and go into GSTR-1', 'Repeat billing for rent, contracts and fixed monthly supplies', 'Customer 360 with a payment health score', 'GST invoices with part payments', 'Ageing report you can download for your CA', 'Bank entries matched to invoices'],
  entities: [invoices, payments, creditNotes, reminders, repeatBilling, bank, activities, customers],
  pages: [{ path: 'customer-360', label: 'Customer 360', icon: 'users', element: createElement(Customer360) }, { path: 'ledger', label: 'Customer ledger', icon: 'sheet', element: createElement(CustomerLedger) }],
  alerts: paymentsAlerts,
  dashboard: [
    { type: 'kpi', label: 'Total outstanding', entity: 'invoices', agg: 'sum', field: 'balance', format: 'money', icon: 'wallet', tone: 'blue', hint: 'Yet to be collected' },
    { type: 'kpi', label: 'Overdue amount', entity: 'invoices', agg: 'sum', field: 'balance', where: (r) => r.status === 'Overdue', format: 'money', icon: 'alert', tone: 'red', hint: 'Past due date' },
    { type: 'kpi', label: 'Collected this month', entity: 'payments', agg: 'sum', field: 'amount', where: (r) => String(r.date).startsWith(todayISO().slice(0, 7)), format: 'money', icon: 'cash', tone: 'green', hint: 'Receipts in the current month' },
    { type: 'kpi', label: 'Avg. days to collect', entity: 'invoices', agg: 'avg', field: 'collectDays', where: (r) => r.status === 'Paid', icon: 'clock', tone: 'amber', hint: 'Target: 45 days' },
    { type: 'chart', kind: 'bar', title: 'Receivables ageing', subtitle: 'Outstanding balance by days overdue', entity: 'invoices', by: 'ageBucket', agg: 'sum', field: 'balance', where: (r) => r.status !== 'Paid', money: true, span: 6 },
    { type: 'chart', kind: 'area', title: 'Cash collected', subtitle: 'Last 6 months', entity: 'payments', by: 'date', bucket: 'month', agg: 'sum', field: 'amount', money: true, span: 6 },
    { type: 'list', title: 'Biggest overdue invoices', entity: 'invoices', where: (r) => r.status === 'Overdue', sort: { key: 'balance', dir: 'desc' }, primary: 'number', secondary: 'customer', value: 'balance', badge: 'ageBucket', span: 8 },
    { type: 'chart', kind: 'pie', title: 'Reminder outcomes', entity: 'reminders', by: 'status', agg: 'count', span: 4 },
  ],
}

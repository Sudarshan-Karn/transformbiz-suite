import { paymentsAlerts, form16aDue } from './alerts'
export { form16aDue } from './alerts'
import { createElement } from 'react'
import type { Entity, ModuleDef } from '@tb/core'
import { f } from './h'
import { customers, invoices, MODES, refFor } from './common'
import { todayISO, daysBetween, getRows, patchRow, waLink, mailLink, refLabel, money, fmtDate, SELLER } from '@tb/core'
import { bankStatementCsv } from './bank'
import { reminderText } from './collect'
import { activities } from './crm-data'
import { Customer360 } from './crm360'
import { CollectionReport, receiptsCsv } from './payments-reports'
import { CustomerLedger } from './payments-ledger'
import type { Row } from '@tb/core'

const addMonths = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 10) }
const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
const r2 = (n: number) => Math.round(n * 100) / 100

/** Money from a customer advance that has been set against an invoice. */
export const advanceUses = (invoiceId?: string) => getRows('advances').flatMap((a) => ((a.uses ?? []) as Row[]).filter((u) => !invoiceId || u.invoice === invoiceId).map((u) => ({ ...u, advance: a.id, code: a.code }) as Row))

/** Keep an invoice's "received" (cash and advances set against it), "adjusted" (TDS deducted + credit notes) and "debited" (debit notes) in step with what is recorded against it. */
export function syncInvoice(invoiceId: string) {
  const inv = getRows('invoices').find((i) => i.id === invoiceId); if (!inv) return
  const ps = getRows('payments').filter((x) => x.invoice === inv.id), cns = getRows('creditNotes').filter((x) => x.invoice === inv.id), dns = getRows('debitNotes').filter((x) => x.invoice === inv.id), wos = getRows('writeOffs').filter((x) => x.invoice === inv.id), uses = advanceUses(inv.id)
  const paid = ps.reduce((a, x) => a + (+x.amount || 0), 0) + uses.reduce((a, x) => a + (+x.amount || 0), 0)
  const adjusted = ps.reduce((a, x) => a + (+x.tds || 0), 0) + cns.reduce((a, x) => a + (+x.total || 0), 0) + wos.reduce((a, x) => a + (+x.amount || 0), 0), debited = dns.reduce((a, x) => a + (+x.total || 0), 0)
  const last = [...ps, ...cns, ...wos, ...uses].map((x) => x.date).sort().pop()
  patchRow('invoices', inv.id, { paid, adjusted, debited, collectDays: paid + adjusted >= inv.total + debited - 0.5 && last ? Math.max(1, daysBetween(inv.date, last)) : undefined })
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
  actions: [{ label: 'Form 16A received', icon: 'check', tone: 'green', when: (r) => +r.tds > 0 && r.form16a !== 'Received', toast: 'Marked received. It drops off the TDS chase list.', patch: () => ({ form16a: 'Received' }) },
    { label: 'Send receipt on WhatsApp', icon: 'send', tone: 'blue', when: (r) => !!getRows('customers').find((c) => c.id === getRows('invoices').find((i) => i.id === r.invoice)?.customer)?.phone, toast: 'Opened in your WhatsApp with the receipt typed in. Press send there.',
      form: { title: 'Payment receipt for the customer', submit: 'Open in WhatsApp', note: 'This opens your own WhatsApp with the message typed in. Nothing goes out until you press send there.',
        fields: [{ key: 'body', label: 'Message', type: 'textarea', hint: 'preview' }], defaults: (r) => ({ body: receiptText(r) }) },
      run: (r, _ctx, x) => { const inv = getRows('invoices').find((i) => i.id === r.invoice), c = getRows('customers').find((y) => y.id === inv?.customer); if (c?.phone && typeof window !== 'undefined') window.open(waLink(c.phone, x.body), '_blank', 'noopener') } }],
  stats: [{ label: 'Receipts', agg: 'count' }, { label: 'Total received', agg: 'sum', field: 'amount', format: 'money' }, { label: 'TDS deducted', agg: 'sum', field: 'tds', format: 'money' }, { label: 'Form 16A pending', agg: 'count', where: (r) => +r.tds > 0 && r.form16a !== 'Received' }],
  exports: [{ label: 'Receipts register (CSV)', hint: 'Every receipt in the month, against invoices and as advances, with mode, reference and TDS. For your CA or to match against the bank statement.', month: (r) => (r.date ? String(r.date).slice(0, 7) : undefined), build: (_rows, m) => receiptsCsv(m) }],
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

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const STATES: Record<string, string> = { '03': 'Punjab', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '19': 'West Bengal', '23': 'Madhya Pradesh', '24': 'Gujarat', '27': 'Maharashtra', '29': 'Karnataka', '32': 'Kerala', '33': 'Tamil Nadu', '36': 'Telangana' }
const csvQ = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
const gstDate = (iso: string) => `${iso.slice(8, 10)}-${MON[+iso.slice(5, 7) - 1]}-${iso.slice(0, 4)}`
/** "27-Maharashtra" from a customer's GSTIN, as the GST offline tool wants the place of supply. */
const placeOf = (customerId: string) => { const cu = getRows('customers').find((x) => x.id === customerId), code = String(cu?.gstin ?? '').slice(0, 2); return { cu, gstin: String(cu?.gstin ?? ''), pos: code ? `${code}-${STATES[code] ?? ''}` : '' } }

/** GSTR-1 credit or debit notes to registered buyers, in the column order of the GST offline tool's cdnr sheet. */
function cdnrExport(type: 'C' | 'D') {
  const what = type === 'C' ? 'credit' : 'debit'
  return {
    label: `GSTR-1: ${what} notes to registered buyers (CSV)`,
    hint: `One row per note, in the column order of the GST offline tool’s cdnr sheet (note type ${type}). Check each note against your books, then file the return yourself on the GST portal.`,
    month: (r: Row) => (r.date ? String(r.date).slice(0, 7) : undefined),
    build: (rows: Row[], m: string) => {
      const out = [['GSTIN/UIN of Recipient', 'Receiver Name', 'Note Number', 'Note Date', 'Note Type', 'Place Of Supply', 'Reverse Charge', 'Note Supply Type', 'Note Value', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount']]
      for (const c of [...rows].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
        const { cu, gstin, pos } = placeOf(c.customer)
        out.push([gstin, String(cu?.name ?? ''), c.number, gstDate(c.date), type, pos, 'N', 'Regular B2B', (+c.total).toFixed(2), '', c.gstRate, (+c.taxable).toFixed(2), '0.00'])
      }
      return { name: `GSTR1_CDNR_${type === 'C' ? 'credit' : 'debit'}_${MON[+m.slice(5, 7) - 1]}_${m.slice(0, 4)}.csv`, text: out.map((r) => r.map(csvQ).join(',')).join('\n') }
    },
  }
}

/** Thank-you message for a payment received, with what is still due on that invoice. */
export function receiptText(p: Row) {
  const inv = getRows('invoices').find((i) => i.id === p.invoice), c = getRows('customers').find((y) => y.id === inv?.customer)
  const bal = +(inv?.balance ?? 0)
  return `Dear ${c?.contact || c?.name || 'Sir/Madam'},\n\nThank you. We have received ${money(+p.amount)} on ${fmtDate(p.date)} by ${p.mode}${p.reference ? ` (ref ${p.reference})` : ''} against invoice ${inv?.number ?? ''}.${+p.tds > 0 ? ` TDS of ${money(+p.tds)} is noted; please share the Form 16A when it is ready.` : ''}\n\n${bal > 0.5 ? `${money(bal)} is still due on this invoice.` : 'This invoice is now fully paid.'} Receipt no. ${p.code}.\n\nRegards,\nAccounts, ${SELLER.name}`
}

/** Small balances left after a customer pays (bank charges, rounding, a short payment) and debts you give up on. Each closes the gap on the invoice without cash. */
export const SMALL_LEFT = 500
/** An invoice the customer has paid except for a small amount (up to ₹500 and 5% of the total). */
export const smallLeft = (i: Row) => +i.paid > 0 && +i.balance > 0.5 && +i.balance <= SMALL_LEFT && +i.balance <= 0.05 * (+i.total || 0)
const writeOffs: Entity = {
  key: 'writeOffs', label: 'Write-off', plural: 'Write-offs', icon: 'scale', seedAfter: ['payments', 'creditNotes', 'debitNotes', 'advances', 'cheques'],
  description: 'Close the small amounts customers leave unpaid, such as bank charges or rounding, and record bad debts you have given up on. The invoice shows as settled; your CA books the write-off as an expense.',
  titleField: 'invoice', subtitleField: 'reason', defaultSort: { key: 'date', dir: 'desc' },
  afterWrite: (w) => syncInvoice(w.invoice),
  compute: (w) => ({ customer: getRows('invoices').find((i) => i.id === w.invoice)?.customer ?? w.customer }),
  fields: [f.ref('invoice', 'Invoice', 'invoices', { required: true }), f.calc('customer', 'Customer', 'ref', { ref: 'customers' }), f.date('date', 'Date', { required: true }),
    f.money('amount', 'Amount written off', { required: true }), f.sel('reason', 'Reason', ['Bank charges', 'Rounding', 'Short payment accepted', 'Bad debt'], { required: true, filter: true, tabs: true, hint: 'Bad debt: GST already paid on the invoice is not refunded by writing it off' }),
    f.area('note', 'Note')],
  stats: [{ label: 'Write-offs', agg: 'count' }, { label: 'Total', agg: 'sum', field: 'amount', format: 'money' }, { label: 'Bad debts', agg: 'sum', field: 'amount', format: 'money', where: (r) => r.reason === 'Bad debt' }],
  seed: (r, get) => {
    // Two receipts that came in a little short, closed off as bank charges or rounding.
    const fully = get('invoices').filter((i) => i.status === 'Paid' && +i.paid > 50000).slice(0, 2)
    return fully.map((i, k) => { const amount = k === 0 ? 25 : 3.5; patchRow('invoices', i.id, { paid: r2(+i.paid - amount), adjusted: r2((+i.adjusted || 0) + amount) })
      const p = get('payments').filter((x) => x.invoice === i.id).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0]
      if (p) patchRow('payments', p.id, { amount: r2(+p.amount - amount) })
      return { invoice: i.id, customer: i.customer, date: p?.date ?? i.date, amount, reason: k === 0 ? 'Bank charges' : 'Rounding', note: k === 0 ? 'Customer’s bank deducted its charge from the transfer.' : '' } })
  },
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
  exports: [cdnrExport('C')],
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

/** Debit notes: extra charged after the invoice (freight or packing billed later, a rate revised upward, short billing, interest on late payment). They add to what the customer owes. */
const debitNotes: Entity = {
  key: 'debitNotes', label: 'Debit note', plural: 'Debit Notes', icon: 'file', printable: true, seedAfter: ['creditNotes', 'payments'],
  description: 'Extra charges raised after billing: freight or packing billed later, a rate revised upward, short billing or interest on late payment. Each one adds to the invoice balance and goes into GSTR-1 as a debit note.',
  titleField: 'number', subtitleField: 'invoice', autoCode: { field: 'number', prefix: 'DN-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' },
  afterWrite: (d) => syncInvoice(d.invoice),
  fields: [f.code('number', 'Note #'), f.ref('invoice', 'Against invoice', 'invoices', { required: true }), f.calc('customer', 'Customer', 'ref', { ref: 'customers' }), f.date('date', 'Date', { required: true }),
    f.sel('reason', 'Reason', ['Freight or packing billed later', 'Rate revised upward', 'Short billing', 'Interest on late payment', 'Cheque bounce charges'], { filter: true, required: true }),
    f.money('taxable', 'Taxable value', { required: true, hint: 'Before GST. For late-payment interest, use the interest worked out on the desk or your own figure' }), f.sel('gstRate', 'GST %', ['0', '5', '18', '40'], { required: true, hint: 'Use the same rate as the original supply' }), f.calc('gst', 'GST', 'money'), f.calc('total', 'Debit note value', 'money'),
    f.area('note', 'Note to customer')],
  compute: (d) => { const inv = getRows('invoices').find((i) => i.id === d.invoice), gst = r2(((+d.taxable || 0) * (parseFloat(d.gstRate) || 0)) / 100); return { customer: inv?.customer ?? d.customer, gst, total: r2((+d.taxable || 0) + gst) } },
  stats: [{ label: 'Debit notes', agg: 'count' }, { label: 'Value', agg: 'sum', field: 'total', format: 'money' }],
  exports: [cdnrExport('D')],
  seed: (r, get) => {
    const used = new Set(get('creditNotes').map((c) => c.invoice))
    const late = get('invoices').find((i) => i.ageBucket === '90+' && i.balance > 50000 && !used.has(i.id))
    const fresh = get('invoices').find((i) => i.status === 'Sent' && i.paid === 0 && i.amount > 40000 && !used.has(i.id))
    const out: Partial<Row>[] = []
    if (fresh) { const taxable = 3500, total = r2(taxable * 1.18); patchRow('invoices', fresh.id, { debited: total }); out.push({ invoice: fresh.id, customer: fresh.customer, date: addDays(fresh.date, 2), reason: 'Freight or packing billed later', taxable, gstRate: '18', note: `Freight to your site for ${fresh.number}, billed separately as agreed.` }) }
    if (late) { const days = daysBetween(late.dueDate, todayISO()), taxable = Math.round((late.balance * 0.18 * days) / 365 / 10) * 10, total = r2(taxable * 1.18); patchRow('invoices', late.id, { debited: total }); out.push({ invoice: late.id, customer: late.customer, date: addDays(todayISO(), -3), reason: 'Interest on late payment', taxable, gstRate: '18', note: `Interest at 18% a year for ${days} days past the due date of ${late.number}.` }) }
    return out
  },
}

/** Interest a customer owes for paying late, at `ratePct` a year on the balance for the days past due. Rounded to ₹10. */
export function lateInterest(inv: Row, ratePct = 18, asOf = todayISO()) {
  const days = inv.dueDate ? Math.max(0, daysBetween(inv.dueDate, asOf)) : 0
  return { days, amount: Math.round(((+inv.balance || 0) * ratePct * days) / 100 / 365 / 10) * 10 }
}

/** Customer advances: money received before the invoice. Set it against invoices as they are raised, or refund what is left. */
export const advanceLeft = (a: Row) => r2((+a.amount || 0) - ((a.uses ?? []) as Row[]).reduce((x, u) => x + (+u.amount || 0), 0) - (+a.refunded || 0))
const ADV_MODES = MODES.filter((m) => m !== 'Card')
const advances: Entity = {
  key: 'advances', label: 'Advance', plural: 'Customer Advances', icon: 'wallet', printable: true, seedAfter: ['creditNotes', 'debitNotes', 'payments'],
  description: 'Money a customer paid before you invoiced. Set it against their invoices as they come, and the balance comes down without new cash. What is left shows as their credit.',
  titleField: 'code', subtitleField: 'customer', autoCode: { field: 'code', prefix: 'ADV-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' },
  afterWrite: (a) => { for (const inv of new Set(((a.uses ?? []) as Row[]).map((u) => u.invoice))) syncInvoice(inv) },
  compute: (a) => { const used = r2(((a.uses ?? []) as Row[]).reduce((x, u) => x + (+u.amount || 0), 0)), left = advanceLeft(a), rate = parseFloat(a.gstRate) || 0
    return { used, left, gstIncluded: a.kind === 'Services' && rate ? r2(((+a.amount || 0) * rate) / (100 + rate)) : 0, status: left <= 0.5 ? (+a.refunded > 0 && !used ? 'Refunded' : 'Used up') : used > 0 || +a.refunded > 0 ? 'Partly used' : 'Unused' } },
  fields: [f.code('code', 'Advance #'), f.ref('customer', 'Customer', 'customers', { required: true }), f.date('date', 'Received on', { required: true }), f.money('amount', 'Amount received', { required: true }),
    f.sel('mode', 'Mode', ADV_MODES, { required: true, filter: true }), f.text('reference', 'UTR / cheque / UPI ref', { hint: 'Leave blank for cash' }),
    f.sel('kind', 'Advance for', ['Goods', 'Services'], { required: true, filter: true, hint: 'GST is payable on advances for services when received, not on advances for goods' }),
    f.sel('gstRate', 'GST % (services)', ['0', '5', '18', '40'], { hideInTable: true, hint: 'Only for services' }), f.calc('gstIncluded', 'GST inside the advance', 'money', { hideInTable: true }),
    f.text('purpose', 'For', { hint: 'e.g. order PO-1182, or the next 3 months of rent' }),
    f.calc('used', 'Set against invoices', 'money'), f.money('refunded', 'Refunded', { hideInTable: true, hideInForm: true }), f.calc('left', 'Still with you', 'money'),
    f.sel('status', 'Status', ['Unused', 'Partly used', 'Used up', 'Refunded'], { tabs: true, hideInForm: true })],
  actions: [
    { label: 'Set against an invoice', icon: 'receipt', tone: 'green', when: (r) => advanceLeft(r) > 0.5, toast: 'Set against the invoice. Its balance is down and the advance shows what is left.',
      form: { title: (r) => `Use ${refLabel('advances', r.id)} against an invoice`, submit: 'Set against invoice',
        note: (r) => `₹${Math.round(advanceLeft(r)).toLocaleString('en-IN')} of this advance is still unused. No cash moves: the invoice is marked paid from the advance.`,
        fields: [{ key: 'invoice', label: 'Invoice', type: 'ref', ref: 'invoices' }, { key: 'amount', label: 'Amount to use (₹)', type: 'money' }],
        defaults: (r) => { const inv = oldestOpen(r.customer); return { invoice: inv?.id ?? '', amount: inv ? Math.min(advanceLeft(r), +inv.balance) : advanceLeft(r) } },
        validate: (x, r) => { const inv = getRows('invoices').find((i) => i.id === x.invoice)
          return !inv ? 'Pick the invoice to set this advance against.' : inv.customer !== r.customer ? `That invoice is for ${refLabel('customers', inv.customer)}, not this customer.` : !(+x.amount > 0) ? 'Enter the amount to use.' : +x.amount > advanceLeft(r) + 0.5 ? 'That is more than what is left of the advance.' : +x.amount > +inv.balance + 0.5 ? `That is more than the ${Math.round(+inv.balance).toLocaleString('en-IN')} still due on the invoice.` : null } },
      patch: (r, x) => ({ uses: [...((r.uses ?? []) as Row[]), { invoice: x.invoice, amount: r2(+x.amount), date: todayISO() }] }) },
    { label: 'Record refund', icon: 'cash', tone: 'slate', when: (r) => advanceLeft(r) > 0.5, toast: 'Refund recorded. Nothing is paid from here: make the transfer from your bank.',
      form: { title: 'Record money paid back to the customer', submit: 'Record refund', note: 'This only records a refund you have made or will make from your bank. No money moves from here.',
        fields: [{ key: 'amount', label: 'Amount refunded (₹)', type: 'money' }], defaults: (r) => ({ amount: advanceLeft(r) }),
        validate: (x, r) => (!(+x.amount > 0) ? 'Enter the amount refunded.' : +x.amount > advanceLeft(r) + 0.5 ? 'That is more than what is left of the advance.' : null) },
      patch: (r, x) => ({ refunded: r2((+r.refunded || 0) + +x.amount), refundedOn: todayISO() }) },
  ],
  stats: [{ label: 'Advances', agg: 'count' }, { label: 'Received', agg: 'sum', field: 'amount', format: 'money' }, { label: 'Still with you', agg: 'sum', field: 'left', format: 'money' }],
  exports: [{
    label: 'GSTR-1 Table 11: advances for services (CSV)',
    hint: 'Two blocks for the GST offline tool: advances for services received this month and not yet invoiced (at), and earlier advances set against this month’s invoices (atadj). Advances for goods carry no GST and are left out. Check with your CA before filing.',
    month: (r) => (r.kind === 'Services' && r.date ? String(r.date).slice(0, 7) : undefined),
    build: (_rows, m) => {
      const all = getRows('advances').filter((a) => a.kind === 'Services' && parseFloat(a.gstRate) > 0), invMonth = (id: string) => String(getRows('invoices').find((i) => i.id === id)?.date ?? '').slice(0, 7)
      const add = (map: Map<string, number>, k: string, v: number) => map.set(k, (map.get(k) ?? 0) + v)
      const at = new Map<string, number>(), adj = new Map<string, number>()
      for (const a of all) {
        const key = `${placeOf(a.customer).pos}|${a.gstRate}`, uses = (a.uses ?? []) as Row[]
        if (String(a.date).slice(0, 7) === m) add(at, key, (+a.amount || 0) - uses.filter((u) => invMonth(u.invoice) === m).reduce((x, u) => x + (+u.amount || 0), 0))
        else if (String(a.date).slice(0, 7) < m) for (const u of uses.filter((u) => invMonth(u.invoice) === m)) add(adj, key, +u.amount || 0)
      }
      const block = (title: string, head: string, map: Map<string, number>) => [[title], ['Place Of Supply', 'Applicable % of Tax Rate', 'Rate', head, 'Cess Amount'], ...[...map].filter(([, v]) => v > 0.5).map(([k, v]) => { const [pos, rate] = k.split('|'); return [pos, '', rate, v.toFixed(2), '0.00'] })]
      const out = [...block('at: advance received', 'Gross Advance Received', at), [], ...block('atadj: advance adjusted', 'Gross Advance Adjusted', adj)]
      return { name: `GSTR1_Table11_advances_${MON[+m.slice(5, 7) - 1]}_${m.slice(0, 4)}.csv`, text: out.map((r) => r.map(csvQ).join(',')).join('\n') }
    },
  }],
  seed: (r, get) => {
    const cs = get('customers').filter((c) => c.status === 'Active'), inv = get('invoices'), busy = new Set([...get('creditNotes'), ...get('debitNotes')].map((x) => x.invoice))
    const openFor = (cid: string) => inv.filter((i) => i.customer === cid && i.status !== 'Paid' && i.paid === 0 && !busy.has(i.id)).sort((a, b) => a.date.localeCompare(b.date))[0]
    const out: Partial<Row>[] = []
    // 1. Advance for goods, not yet used, while the customer has an open invoice: the desk suggests setting it off.
    const c1 = cs.find((c) => openFor(c.id)); if (c1) out.push({ customer: c1.id, date: addDays(todayISO(), -18), amount: 100000, mode: 'RTGS', reference: refFor(r, 'RTGS'), kind: 'Goods', purpose: 'Advance against the next order', uses: [] })
    // 2. Rent paid in advance for services, partly set against an invoice already.
    const c2 = cs.find((c) => c.id !== c1?.id && openFor(c.id))
    if (c2) { const i = openFor(c2.id)!, use = Math.min(60000, +i.balance); patchRow('invoices', i.id, { paid: use })
      out.push({ customer: c2.id, date: addDays(i.date, -10), amount: 150000, mode: 'NEFT', reference: refFor(r, 'NEFT'), kind: 'Services', gstRate: '18', purpose: 'Three months of warehouse services, paid upfront', uses: [{ invoice: i.id, amount: use, date: i.date }] }) }
    // 3. A small advance from a customer with nothing open: keep it for the next order or refund it.
    const c3 = cs.find((c) => c.id !== c1?.id && c.id !== c2?.id && !inv.some((i) => i.customer === c.id && i.status !== 'Paid')); if (c3) out.push({ customer: c3.id, date: addDays(todayISO(), -40), amount: 25000, mode: 'UPI', reference: refFor(r, 'UPI'), kind: 'Goods', purpose: 'Booking amount for a sample lot', uses: [] })
    return out
  },
}
/** Split one payment across a customer's open invoices, the one due first taking money first. What is left over becomes an advance. */
export function allocate(customerId: string, amount: number) {
  const open = getRows('invoices').filter((i) => i.customer === customerId && +i.balance > 0.5).sort((a, b) => String(a.dueDate || a.date).localeCompare(String(b.dueDate || b.date)) || String(a.date).localeCompare(String(b.date)))
  let left = r2(+amount || 0); const parts: { invoice: string; number: string; amount: number; clears: boolean }[] = []
  for (const i of open) { if (left <= 0.5) break; const take = r2(Math.min(left, +i.balance)); parts.push({ invoice: i.id, number: String(i.number), amount: take, clears: take >= +i.balance - 0.5 }); left = r2(left - take) }
  return { parts, extra: left > 0.5 ? left : 0 }
}
/** Save the receipts (and any advance) for one payment that covers several invoices. */
export function saveSplit(customerId: string, x: { amount: number; date: string; mode: string; reference?: string }, save: (k: string, row: Partial<Row>) => void) {
  const { parts, extra } = allocate(customerId, x.amount), ref = x.mode === 'Cash' ? '' : String(x.reference ?? '').slice(0, 35)
  for (const p of parts) save('payments', { invoice: p.invoice, date: x.date, amount: p.amount, mode: x.mode, reference: ref })
  if (extra) save('advances', { customer: customerId, date: x.date, amount: extra, mode: x.mode, reference: ref, kind: 'Goods', purpose: 'Paid more than the open invoices', uses: [] })
  return { parts, extra }
}

/** The customer's oldest invoice that still has money due. */
export const oldestOpen = (customerId: string) => getRows('invoices').filter((i) => i.customer === customerId && +i.balance > 0.5).sort((a, b) => String(a.date).localeCompare(String(b.date)))[0]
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
  ctx.save('payments', { invoice, date: t.date, amount, mode: modeOf(t), reference: String(t.description ?? '').slice(0, 35) })
}
/** Payment mode read from a bank narration. */
function modeOf(t: Row) { const d = String(t.description ?? '').toUpperCase(); return /UPI/.test(d) ? 'UPI' : /RTGS/.test(d) ? 'RTGS' : /CLG|CHQ|CHEQUE/.test(d) ? 'Cheque' : /CASH/.test(d) ? 'Cash' : 'NEFT' }

/** Cheques in hand, including post-dated ones: deposit on the date, confirm when cleared, and track bounces. */
const BOUNCE = ['Insufficient funds', 'Signature mismatch', 'Payment stopped by drawer', 'Account closed', 'Date or amount error', 'Other']
const cheques: Entity = {
  key: 'cheques', label: 'Cheque', plural: 'Cheques & PDCs', icon: 'file', seedAfter: ['payments', 'creditNotes', 'debitNotes', 'advances'],
  description: 'Cheques you hold, including post-dated ones. The desk tells you which to deposit today. A cleared cheque records the receipt; a bounced one is tracked with the 30-day window for the legal notice.',
  titleField: 'number', subtitleField: 'customer', defaultSort: { key: 'chequeDate', dir: 'asc' },
  compute: (q) => ({ noticeBy: q.status === 'Bounced' && q.returnedOn ? addDays(q.returnedOn, 30) : undefined, customer: q.customer || getRows('invoices').find((i) => i.id === q.invoice)?.customer }),
  fields: [f.text('number', 'Cheque no.', { required: true }), f.ref('customer', 'Customer', 'customers', { required: true }), f.ref('invoice', 'For invoice', 'invoices', { hint: 'Leave blank to split it across their open invoices when it clears' }),
    f.text('drawnOn', 'Bank', { hint: 'The customer’s bank and branch' }), f.money('amount', 'Amount', { required: true }), f.date('chequeDate', 'Cheque date', { required: true, hint: 'For a post-dated cheque, the date written on it' }),
    f.sel('status', 'Status', ['Held', 'Deposited', 'Cleared', 'Bounced', 'Replaced', 'Returned'], { tabs: true }),
    f.date('depositedOn', 'Deposited on', { hideInForm: true }), f.date('clearedOn', 'Cleared on', { hideInForm: true, hideInTable: true }), f.date('returnedOn', 'Bank memo date', { hideInForm: true, hideInTable: true }),
    f.text('bounceReason', 'Bounce reason', { hideInForm: true, hideInTable: true }), f.calc('noticeBy', 'Legal notice by', 'date'), f.text('receipt', 'Receipt', { hideInForm: true, hideInTable: true })],
  actions: [
    { label: 'Deposit in bank', icon: 'bank', tone: 'blue', when: (r) => r.status === 'Held', toast: 'Marked deposited. Confirm it when the money shows in your bank.',
      form: { title: (r) => `Deposit cheque ${r.number}`, submit: 'Mark deposited', note: (r) => r.chequeDate > todayISO() ? `This cheque is dated ${fmtDate(r.chequeDate)}. A bank will not pay it before that date.` : 'Record the day you put it in the bank.',
        fields: [{ key: 'depositedOn', label: 'Deposited on', type: 'date' }], defaults: () => ({ depositedOn: todayISO() }),
        validate: (x, r) => (!x.depositedOn ? 'Pick the deposit date.' : x.depositedOn < r.chequeDate ? 'A cheque can’t be deposited before the date on it.' : null) },
      patch: (_r, x) => ({ status: 'Deposited', depositedOn: x.depositedOn }) },
    { label: 'Cleared', icon: 'check', tone: 'green', when: (r) => r.status === 'Deposited', toast: 'Cleared. The receipt is recorded and the invoice balance is updated.',
      form: { title: (r) => `Cheque ${r.number} cleared`, submit: 'Record receipt', note: (r) => r.invoice ? `The receipt goes against ${refLabel('invoices', r.invoice)}. Anything over its balance is kept as an advance.` : 'It is split across the customer’s open invoices, the one due first taking money first.',
        fields: [{ key: 'clearedOn', label: 'Money in bank on', type: 'date' }], defaults: () => ({ clearedOn: todayISO() }), validate: (x) => (x.clearedOn ? null : 'Pick the date the money reached your bank.') },
      run: (r, ctx, x) => {
        const ref = `Chq ${r.number}${r.drawnOn ? `, ${r.drawnOn}` : ''}`, inv = r.invoice ? getRows('invoices').find((i) => i.id === r.invoice) : undefined
        if (!inv) { saveSplit(r.customer, { amount: +r.amount, date: x.clearedOn, mode: 'Cheque', reference: ref }, ctx.save); return }
        const take = Math.min(+r.amount, +inv.balance), extra = r2(+r.amount - take)
        if (take > 0) ctx.save('payments', { invoice: inv.id, date: x.clearedOn, amount: r2(take), mode: 'Cheque', reference: ref })
        if (extra > 0.5) ctx.save('advances', { customer: r.customer, date: x.clearedOn, amount: extra, mode: 'Cheque', reference: ref, kind: 'Goods', purpose: `More than ${inv.number} needed`, uses: [] })
      },
      patch: (_r, x) => ({ status: 'Cleared', clearedOn: x.clearedOn }) },
    { label: 'Bounced', icon: 'alert', tone: 'red', when: (r) => r.status === 'Deposited', toast: 'Marked bounced. The invoice stays unpaid and the 30-day notice window is on the desk.',
      form: { title: (r) => `Cheque ${r.number} bounced`, submit: 'Mark bounced', note: 'Under Section 138 of the Negotiable Instruments Act, a legal notice must be sent to the customer within 30 days of the bank’s return memo. Talk to your lawyer before sending one.',
        fields: [{ key: 'returnedOn', label: 'Bank return memo date', type: 'date' }, { key: 'reason', label: 'Reason on the memo', type: 'select', options: BOUNCE }, { key: 'charges', label: 'Bank charges to recover (₹)', type: 'money', hint: 'Raised as a debit note on the invoice. Leave 0 to skip. No GST is charged on a cheque bounce penalty.' }],
        defaults: () => ({ returnedOn: todayISO(), reason: 'Insufficient funds', charges: 0 }), validate: (x) => (!x.returnedOn ? 'Pick the memo date.' : !x.reason ? 'Pick the reason.' : null) },
      run: (r, ctx, x) => { if (+x.charges > 0 && r.invoice) ctx.save('debitNotes', { invoice: r.invoice, customer: r.customer, date: x.returnedOn, reason: 'Cheque bounce charges', taxable: +x.charges, gstRate: '0', note: `Bank charges for cheque ${r.number} returned unpaid (${x.reason}).` }) },
      patch: (_r, x) => ({ status: 'Bounced', returnedOn: x.returnedOn, bounceReason: x.reason }) },
    { label: 'Replacement received', icon: 'history', tone: 'green', when: (r) => r.status === 'Bounced', toast: 'Closed. Add the new cheque, or record the payment if it came another way.', patch: () => ({ status: 'Replaced' }) },
    { label: 'Give back to customer', icon: 'send', tone: 'slate', when: (r) => r.status === 'Held', toast: 'Marked returned to the customer.', patch: () => ({ status: 'Returned' }) },
  ],
  stats: [{ label: 'In hand', agg: 'sum', field: 'amount', format: 'money', where: (r) => r.status === 'Held' }, { label: 'To deposit today', agg: 'count', where: (r) => r.status === 'Held' && r.chequeDate <= todayISO() }, { label: 'Waiting to clear', agg: 'count', where: (r) => r.status === 'Deposited' }, { label: 'Bounced', agg: 'count', where: (r) => r.status === 'Bounced' }],
  seed: (r, get) => {
    const inv = get('invoices'), busy = new Set([...get('creditNotes'), ...get('debitNotes')].map((x) => x.invoice)), banks = ['HDFC Bank, Andheri', 'ICICI Bank, Vashi', 'SBI, Bhiwandi', 'Axis Bank, Thane', 'Kotak Bank, Pune']
    const out: Partial<Row>[] = [], used = new Set<string>()
    const chq = () => String(r.int(100000, 999999))
    // Cheques already cleared: one for each cheque receipt.
    for (const p of get('payments').filter((p) => p.mode === 'Cheque').slice(0, 4)) { const i = inv.find((x) => x.id === p.invoice); if (!i) continue; used.add(i.id)
      out.push({ number: String(p.reference ?? '').replace(/\D/g, '').slice(-6) || chq(), customer: i.customer, invoice: i.id, drawnOn: r.pick(banks), amount: p.amount, chequeDate: addDays(p.date, -2), depositedOn: addDays(p.date, -1), clearedOn: p.date, status: 'Cleared', receipt: p.code }) }
    const open = inv.filter((i) => +i.balance > 0.5 && i.paid === 0 && !busy.has(i.id) && !used.has(i.id))
    const notDue = open.filter((i) => i.status !== 'Overdue'), late = open.filter((i) => i.status === 'Overdue')
    // Post-dated cheques: one dated today (deposit it), one later.
    notDue.slice(0, 2).forEach((i, k) => out.push({ number: chq(), customer: i.customer, invoice: i.id, drawnOn: r.pick(banks), amount: i.balance, chequeDate: k === 0 ? todayISO() : (i.dueDate > todayISO() ? i.dueDate : addDays(todayISO(), 6)), status: 'Held' }))
    // One deposited two days ago, waiting to clear.
    if (late[0]) out.push({ number: chq(), customer: late[0].customer, invoice: late[0].id, drawnOn: r.pick(banks), amount: late[0].balance, chequeDate: addDays(todayISO(), -3), depositedOn: addDays(todayISO(), -2), status: 'Deposited' })
    // One bounced six days ago: the notice window is open.
    if (late[1]) out.push({ number: chq(), customer: late[1].customer, invoice: late[1].id, drawnOn: r.pick(banks), amount: late[1].balance, chequeDate: addDays(todayISO(), -10), depositedOn: addDays(todayISO(), -9), returnedOn: addDays(todayISO(), -6), bounceReason: 'Insufficient funds', status: 'Bounced' })
    return out
  },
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
    { label: 'Split across a customer’s invoices', icon: 'sheet', tone: 'blue', when: (r) => r.status !== 'Matched' && !r.matchedInvoice,
      form: { title: 'One payment for several invoices', submit: 'Split and record',
        note: (r) => `Credit of ₹${Math.round(+r.amount).toLocaleString('en-IN')} on ${r.date}. It is set against the customer's open invoices, the one due first taking money first. Anything left over is kept as their advance.`,
        fields: [{ key: 'customer', label: 'Customer', type: 'ref', ref: 'customers' }], validate: (x) => (!x.customer ? 'Pick the customer who paid.' : null) },
      toast: 'Split across the invoices and the receipts recorded',
      run: (r, ctx, x) => { saveSplit(x.customer, { amount: +r.amount, date: r.date, mode: modeOf(r), reference: String(r.description ?? '') }, ctx.save) },
      patch: (_r, x) => ({ status: 'Matched', advanceFrom: x.customer }) },
    { label: 'Record as customer advance', icon: 'wallet', tone: 'slate', when: (r) => r.status !== 'Matched' && !r.matchedInvoice,
      form: { title: 'Which customer paid this in advance?', submit: 'Record advance', note: (r) => `Credit of ₹${Math.round(+r.amount).toLocaleString('en-IN')} on ${r.date}, before any invoice. It is kept as the customer's advance and set against their next invoices.`,
        fields: [{ key: 'customer', label: 'Customer', type: 'ref', ref: 'customers' }, { key: 'kind', label: 'Advance for', type: 'select', options: ['Goods', 'Services'] }], defaults: () => ({ kind: 'Goods' }),
        validate: (x) => (!x.customer ? 'Pick the customer who paid.' : !x.kind ? 'Pick goods or services.' : null) },
      toast: 'Recorded as an advance. It is under Customer Advances, ready to set against their invoices.',
      run: (r, ctx, x) => ctx.save('advances', { customer: x.customer, date: r.date, amount: +r.amount, mode: modeOf(r), reference: String(r.description ?? '').slice(0, 35), kind: x.kind, ...(x.kind === 'Services' ? { gstRate: '18' } : {}), purpose: 'Received in the bank before an invoice', uses: [] }),
      patch: (_r, x) => ({ status: 'Matched', advanceFrom: x.customer }) },
  ],
  fields: [f.date('date', 'Date', { required: true }), f.text('description', 'Narration', { required: true }), f.money('amount', 'Credit', { required: true }), f.ref('matchedInvoice', 'Matched invoice', 'invoices'), f.ref('advanceFrom', 'Advance from', 'customers', { hideInTable: true }), f.sel('status', 'Status', ['Matched', 'Unmatched', 'Review'], { tabs: true })],
  stats: [{ label: 'Entries', agg: 'count' }, { label: 'Auto-matched', agg: 'count', where: (r) => r.status === 'Matched' }, { label: 'Needs review', agg: 'count', where: (r) => r.status !== 'Matched' }],
  seed: (r, get) => get('payments').slice(0, 22).map((p, i) => { const un = i % 7 === 3; return { date: p.date, description: `${p.mode === 'Cash' ? 'CASH DEPOSIT BRANCH' : p.mode === 'Cheque' ? `CLG ${p.reference}` : `${p.mode} CR ${p.reference}`} ${un ? 'UNKNOWN PARTY' : ''}`.trim(), amount: p.amount, matchedInvoice: un ? '' : p.invoice, status: un ? 'Unmatched' : i % 7 === 5 ? 'Review' : 'Matched' } }),
}

export const paymentsMod: ModuleDef = {
  id: 'payments', name: 'Customer Payment Manager', short: 'Payments', icon: 'card', accent: "#15803D", homeLabel: "Collections desk", quote: "Customers pay when they remember, and I chase them by phone.", proof: [{ big: "60 → 45", label: "day payment cycle" }, { big: "₹10–30L", label: "recovered every year" }],
  tagline: 'Get paid on time. Automated reminders, ageing reports and bank auto-reconciliation shrink your collection cycle.',
  problem: 'Late payments affecting cash flow', results: 'Reduce payment cycles 60→45 days | Recover ₹10–30L annually',
  features: ['Expected cash in for the next four weeks, customer by customer', 'A reminder plan: 3 days before due, on the day, then 7, 21 and 45 days late', 'Promises to pay tracked, broken ones flagged', 'Reminders and statements with your UPI ID, previewed before they go', 'Customer ledger with running balance, print or send on WhatsApp', 'TDS deducted by customers tracked until the Form 16A arrives', 'Credit and debit notes that change the balance and go into GSTR-1', 'One payment split across several invoices, oldest due first', 'Customer advances set against later invoices, with GST on service advances', 'Late-payment interest worked out and billed as a debit note', 'Repeat billing for rent, contracts and fixed monthly supplies', 'Customer 360 with a payment health score', 'GST invoices with part payments', 'Ageing report you can download for your CA', 'Bank entries matched to invoices', 'Post-dated cheques: deposit reminders, clearing and bounce tracking with the 30-day notice window', 'Payment receipts sent on WhatsApp', 'Small leftover balances and bad debts written off in one tap', 'Monthly collection report by mode and customer, with the Section 269ST cash check'],
  entities: [invoices, payments, creditNotes, debitNotes, advances, cheques, writeOffs, reminders, repeatBilling, bank, activities, customers],
  pages: [{ path: 'customer-360', label: 'Customer 360', icon: 'users', element: createElement(Customer360) }, { path: 'ledger', label: 'Customer ledger', icon: 'sheet', element: createElement(CustomerLedger) }, { path: 'collections', label: 'Collection report', icon: 'chart', element: createElement(CollectionReport) }],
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

import { paymentsAlerts } from './alerts'
import { createElement } from 'react'
import type { Entity, ModuleDef } from '@tb/core'
import { f, N, id, A } from './h'
import { customers, invoices, MODES, refFor } from './common'
import { todayISO, daysBetween, getRows, patchRow } from '@tb/core'
import { reminderText } from './collect'
import { activities } from './crm-data'
import { Customer360 } from './crm360'
import type { Row } from '@tb/core'

/** Keep an invoice's "received" in step with the receipts recorded against it. */
function syncInvoice(p: Row) {
  const inv = getRows('invoices').find((i) => i.id === p.invoice); if (!inv) return
  const ps = getRows('payments').filter((x) => x.invoice === inv.id)
  const paid = ps.reduce((a, x) => a + (+x.amount || 0), 0), last = ps.map((x) => x.date).sort().pop()
  patchRow('invoices', inv.id, { paid, collectDays: paid >= inv.total && last ? Math.max(1, daysBetween(inv.date, last)) : undefined })
}

export { reminderText } from './collect'

const payments: Entity = {
  key: 'payments', label: 'Payment', plural: 'Payments Received', icon: 'cash', description: 'Every rupee received, linked to its invoice.',
  titleField: 'code', subtitleField: 'invoice', autoCode: { field: 'code', prefix: 'RCT-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' }, printable: true,
  afterWrite: syncInvoice,
  fields: [f.code('code', 'Receipt #'), f.ref('invoice', 'Invoice', 'invoices', { required: true }), f.date('date', 'Received on', { required: true }), f.money('amount', 'Amount', { required: true, hint: 'Part payments are fine — the invoice keeps the rest as outstanding' }), f.sel('mode', 'Mode', MODES, { filter: true, required: true }), f.text('reference', 'UTR / cheque / UPI ref', { hint: 'Leave blank for cash' })],
  stats: [{ label: 'Receipts', agg: 'count' }, { label: 'Total received', agg: 'sum', field: 'amount', format: 'money' }],
  seed: (r, get) => get('invoices').filter((i) => i.paid > 0).map((i) => {
    const age = daysBetween(i.date, todayISO()), d = new Date(i.date + 'T12:00:00'); d.setDate(d.getDate() + (i.collectDays ?? r.int(Math.min(5, age), Math.min(40, age))))
    const mode = i.paid > 200000 ? r.pick(['NEFT', 'RTGS']) : r.pick(['UPI', 'NEFT', 'NEFT', 'RTGS', 'Cheque', 'Cash'])
    return { invoice: i.id, date: d.toISOString().slice(0, 10), amount: i.paid, mode, reference: refFor(r, mode) }
  }),
}

const reminders: Entity = {
  key: 'reminders', label: 'Reminder', plural: 'Auto Reminders', icon: 'send', description: 'Polite-to-firm reminders for WhatsApp, email and SMS. Preview the exact text before it goes. In this demo nothing is actually sent.',
  titleField: 'message', subtitleField: 'invoice', defaultSort: { key: 'scheduledOn', dir: 'desc' },
  actions: [{ label: 'Send now', icon: 'send', tone: 'blue', toast: 'Marked as sent (demo: nothing left your browser)', when: (r) => r.status === 'Scheduled',
    form: { title: (r) => `Preview: ${r.channel ?? 'WhatsApp'} reminder`, submit: 'Mark as sent', note: 'This is the exact message the customer gets. In the demo nothing is sent; in your setup it goes from your own WhatsApp Business number or email.',
      fields: [{ key: 'body', label: 'Message', type: 'textarea', hint: 'preview' }], defaults: (r) => { const inv = getRows('invoices').find((i) => i.id === r.invoice); return { body: r.body || (inv ? reminderText(inv, r.channel, r.tone) : r.message) } } },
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

const bank: Entity = {
  key: 'bankTxns', label: 'Bank entry', plural: 'Bank Reconciliation', icon: 'bank', description: 'Bank credits auto-matched to invoices. Review the exceptions.',
  titleField: 'description', subtitleField: 'matchedInvoice', defaultSort: { key: 'date', dir: 'desc' },
  actions: [{ label: 'Confirm match', icon: 'check', tone: 'green', when: (r) => r.status === 'Review', patch: () => ({ status: 'Matched' }) }],
  fields: [f.date('date', 'Date', { required: true }), f.text('description', 'Narration', { required: true }), f.money('amount', 'Credit', { required: true }), f.ref('matchedInvoice', 'Matched invoice', 'invoices'), f.sel('status', 'Status', ['Matched', 'Unmatched', 'Review'], { tabs: true })],
  stats: [{ label: 'Entries', agg: 'count' }, { label: 'Auto-matched', agg: 'count', where: (r) => r.status === 'Matched' }, { label: 'Needs review', agg: 'count', where: (r) => r.status !== 'Matched' }],
  seed: (r, get) => get('payments').slice(0, 22).map((p, i) => { const un = i % 7 === 3; return { date: p.date, description: `${p.mode === 'Cash' ? 'CASH DEPOSIT BRANCH' : p.mode === 'Cheque' ? `CLG ${p.reference}` : `${p.mode} CR ${p.reference}`} ${un ? 'UNKNOWN PARTY' : ''}`.trim(), amount: p.amount, matchedInvoice: un ? '' : p.invoice, status: un ? 'Unmatched' : i % 7 === 5 ? 'Review' : 'Matched' } }),
}

export const paymentsMod: ModuleDef = {
  id: 'payments', name: 'Customer Payment Manager', short: 'Payments', icon: 'card', accent: "#15803D", homeLabel: "Collections desk", quote: "Customers pay when they remember, and I chase them by phone.", proof: [{ big: "60 → 45", label: "day payment cycle" }, { big: "₹10–30L", label: "recovered every year" }],
  tagline: 'Get paid on time. Automated reminders, ageing reports and bank auto-reconciliation shrink your collection cycle.',
  problem: 'Late payments affecting cash flow', results: 'Reduce payment cycles 60→45 days | Recover ₹10–30L annually',
  features: ['Expected cash in for the next four weeks, customer by customer', 'Promises to pay tracked, broken ones flagged', 'Reminders and statements with your UPI ID, previewed before they go', 'Customer 360 with a payment health score', 'GST invoices with part payments', 'Ageing reports & analytics', 'GSTR-1 and Tally files from your invoices', 'Bank entries matched to invoices'],
  entities: [invoices, payments, reminders, bank, activities, customers],
  pages: [{ path: 'customer-360', label: 'Customer 360', icon: 'users', element: createElement(Customer360) }],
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

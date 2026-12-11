import type { Entity, ModuleDef } from '@tb/core'
import { f, N, id, A } from './h'
import { customers, invoices } from './common'
import { todayISO } from '@tb/core'

const payments: Entity = {
  key: 'payments', label: 'Payment', plural: 'Payments Received', icon: 'cash', description: 'Every rupee received, linked to its invoice.',
  titleField: 'code', subtitleField: 'invoice', autoCode: { field: 'code', prefix: 'RCT-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' }, printable: true,
  fields: [f.code('code', 'Receipt #'), f.ref('invoice', 'Invoice', 'invoices', { required: true }), f.date('date', 'Received on', { required: true }), f.money('amount', 'Amount', { required: true }), f.sel('mode', 'Mode', ['UPI', 'NEFT', 'RTGS', 'Cheque', 'Cash', 'Card'], { filter: true, required: true }), f.text('reference', 'UTR / Ref')],
  stats: [{ label: 'Receipts', agg: 'count' }, { label: 'Total received', agg: 'sum', field: 'amount', format: 'money' }],
  seed: (r, get) => get('invoices').filter((i) => i.paid > 0).map((i) => {
    const d = new Date(i.date + 'T12:00:00'); d.setDate(d.getDate() + (i.collectDays ?? r.int(10, 40))); const date = d.toISOString().slice(0, 10)
    return { invoice: i.id, date: date > todayISO() ? todayISO() : date, amount: i.paid, mode: r.pick(['UPI', 'NEFT', 'NEFT', 'RTGS', 'Cheque', 'Cash']), reference: `UTR${r.int(100000000, 999999999)}` }
  }),
}

const reminders: Entity = {
  key: 'reminders', label: 'Reminder', plural: 'Auto Reminders', icon: 'send', description: 'Polite-to-firm reminders sent automatically on WhatsApp, email and SMS.',
  titleField: 'message', subtitleField: 'invoice', defaultSort: { key: 'scheduledOn', dir: 'desc' },
  actions: [{ label: 'Send now', icon: 'send', tone: 'blue', toast: 'Reminder sent', when: (r) => r.status === 'Scheduled', patch: () => ({ status: 'Sent', scheduledOn: todayISO() }) }],
  fields: [f.text('message', 'Message', { required: true }), f.ref('invoice', 'Invoice', 'invoices', { required: true }), f.sel('channel', 'Channel', ['WhatsApp', 'Email', 'SMS', 'Call'], { filter: true }), f.sel('tone', 'Tone', ['Gentle', 'Firm', 'Final notice'], { hideInTable: true }), f.date('scheduledOn', 'Scheduled'), f.sel('status', 'Status', ['Scheduled', 'Sent', 'Replied', 'Failed'], { tabs: true })],
  seed: (r, get) => get('invoices').filter((i) => i.status === 'Overdue' || i.status === 'Partial').flatMap((i) => {
    const tone = i.ageBucket === '90+' || i.ageBucket === '61-90' ? 'Final notice' : i.ageBucket === '31-60' ? 'Firm' : 'Gentle'
    return [{ message: `${tone} reminder for ${i.number}`, invoice: i.id, channel: r.pick(['WhatsApp', 'WhatsApp', 'Email', 'SMS']), tone, scheduledOn: r.day(-r.int(0, 12)), status: r.pick(['Sent', 'Replied', 'Sent', 'Failed']) }]
  }).slice(0, 18).concat([{ message: 'Gentle reminder due tomorrow', invoice: 'invoices-3', channel: 'WhatsApp', tone: 'Gentle', scheduledOn: r.day(1), status: 'Scheduled' }]),
}

const bank: Entity = {
  key: 'bankTxns', label: 'Bank entry', plural: 'Bank Reconciliation', icon: 'bank', description: 'Bank credits auto-matched to invoices. Review the exceptions.',
  titleField: 'description', subtitleField: 'matchedInvoice', defaultSort: { key: 'date', dir: 'desc' },
  actions: [{ label: 'Confirm match', icon: 'check', tone: 'green', when: (r) => r.status === 'Review', patch: () => ({ status: 'Matched' }) }],
  fields: [f.date('date', 'Date', { required: true }), f.text('description', 'Narration', { required: true }), f.money('amount', 'Credit', { required: true }), f.ref('matchedInvoice', 'Matched invoice', 'invoices'), f.sel('status', 'Status', ['Matched', 'Unmatched', 'Review'], { tabs: true })],
  stats: [{ label: 'Entries', agg: 'count' }, { label: 'Auto-matched', agg: 'count', where: (r) => r.status === 'Matched' }, { label: 'Needs review', agg: 'count', where: (r) => r.status !== 'Matched' }],
  seed: (r, get) => get('payments').slice(0, 22).map((p, i) => { const un = i % 7 === 3; return { date: p.date, description: `${p.mode} CR ${p.reference} ${un ? 'UNKNOWN PARTY' : ''}`.trim(), amount: p.amount, matchedInvoice: un ? '' : p.invoice, status: un ? 'Unmatched' : i % 7 === 5 ? 'Review' : 'Matched' } }),
}

export const paymentsMod: ModuleDef = {
  id: 'payments', name: 'Customer Payment Manager', short: 'Payments', icon: 'card', accent: "#15803D", homeLabel: "Collections desk", quote: "Customers pay when they remember, and I chase them by phone.", proof: [{ big: "60 → 45", label: "day payment cycle" }, { big: "₹10–30L", label: "recovered every year" }],
  tagline: 'Get paid on time. Automated reminders, ageing reports and bank auto-reconciliation shrink your collection cycle.',
  problem: 'Late payments affecting cash flow', results: 'Reduce payment cycles 60→45 days | Recover ₹10–30L annually',
  features: ['Automated payment reminders', 'Online payment portal', 'Aging reports & analytics', 'Bank auto-reconciliation'],
  entities: [invoices, payments, reminders, bank, customers],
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

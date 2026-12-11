import type { Entity } from '@tb/core'
import { todayISO } from '@tb/core'
import { f, N, A } from './h'

const NOTES: Record<string, string[]> = {
  Call: ['Asked for revised rates on bulk order', 'Confirmed delivery for next week', 'Accounts head on leave, call back Monday', 'Discussed credit terms, wants 45 days'],
  Meeting: ['Quarterly review: happy with quality, price is the concern', 'Met purchase manager, sample approved', 'Plant visit, new line starting in Q1'],
  WhatsApp: ['Shared product catalogue', 'Sent photos of the dispatch', 'Customer asked for GST invoice copy'],
  Email: ['Sent updated price list', 'Shared signed PO copy', 'Asked for TDS certificate'],
  Visit: ['Site visit, checked installed stock', 'Collected cheque at office'],
  Note: ['Prefers calls after 4 pm', 'Decision maker is the owner, not purchase'],
}
const TYPES = Object.keys(NOTES)

/** Calls, meetings, visits and notes logged against a customer: the timeline every CRM keeps. */
export const activities: Entity = {
  key: 'activities', label: 'Activity', plural: 'Activity Log', icon: 'activity', description: 'Every call, meeting, visit and note with a customer, in one timeline. Log one in seconds from the Customer 360 page.',
  titleField: 'note', subtitleField: 'customer', defaultSort: { key: 'date', dir: 'desc' },
  fields: [
    f.date('date', 'Date', { required: true }), f.ref('customer', 'Customer', 'customers', { required: true }),
    f.sel('type', 'Type', TYPES, { filter: true, required: true }), f.text('note', 'What happened', { required: true }),
    f.text('by', 'Logged by'),
  ],
  stats: [{ label: 'Logged', agg: 'count' }, { label: 'This week', agg: 'count', where: (r) => !!r.date && r.date >= new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10) && r.date <= todayISO() }],
  seed: (r) => A(N.customers * 3).map((i) => {
    const type = r.pick(TYPES)
    return { date: r.day(-r.int(0, 70)), customer: `customers-${(i % N.customers) + 1}`, type, note: r.pick(NOTES[type]), by: r.pick(['Priya Nair', 'Rohan Mehta', 'Vikram Singh']) }
  }),
}

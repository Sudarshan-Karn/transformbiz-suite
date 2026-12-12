import type { Entity } from '@tb/core'
import { todayISO, NAMES } from '@tb/core'
import { f, N, A } from './h'
import { toPerson } from './nudge'

const NOTES: Record<string, string[]> = {
  Call: ['Asked for revised rates on bulk order', 'Confirmed delivery for next week', 'Accounts head on leave, call back Monday', 'Discussed credit terms, wants 45 days'],
  Meeting: ['Quarterly review: happy with quality, price is the concern', 'Met purchase manager, sample approved', 'Plant visit, new line starting in Q1'],
  WhatsApp: ['Shared product catalogue', 'Sent photos of the dispatch', 'Customer asked for GST invoice copy'],
  Email: ['Sent updated price list', 'Shared signed PO copy', 'Asked for TDS certificate'],
  Visit: ['Site visit, checked installed stock', 'Collected cheque at office'],
  Note: ['Prefers calls after 4 pm', 'Decision maker is the owner, not purchase'],
}
const TYPES = Object.keys(NOTES)
/** How a call ended. Logged from the call panel on the Customer 360 page. */
export const CALL_OUTCOMES = ['Connected', 'No answer', 'Busy', 'Call back later', 'Wrong number']

/** Calls, meetings, visits and notes logged against a customer: the timeline every CRM keeps. */
export const activities: Entity = {
  key: 'activities', label: 'Activity', plural: 'Activity Log', icon: 'activity', description: 'Every call, meeting, visit and note with a customer, in one timeline. Log one in seconds from the Customer 360 page.',
  titleField: 'note', subtitleField: 'customer', defaultSort: { key: 'date', dir: 'desc' },
  fields: [
    f.date('date', 'Date', { required: true }), f.ref('customer', 'Customer', 'customers', { required: true }),
    f.sel('type', 'Type', TYPES, { filter: true, required: true }), f.text('note', 'What happened', { required: true }),
    f.sel('outcome', 'Call outcome', CALL_OUTCOMES, { filter: true }), f.num('minutes', 'Minutes on call'),
    f.text('by', 'Logged by'),
  ],
  stats: [{ label: 'Logged', agg: 'count' }, { label: 'Calls connected', agg: 'count', where: (r) => r.type === 'Call' && r.outcome === 'Connected' }, { label: 'This week', agg: 'count', where: (r) => !!r.date && r.date >= new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10) && r.date <= todayISO() }],
  seed: (r) => A(N.customers * 3).map((i) => {
    const type = r.pick(TYPES)
    const call = type === 'Call' ? (r.int(0, 9) < 6 ? { outcome: 'Connected', minutes: r.int(2, 14) } : { outcome: r.pick(['No answer', 'Busy', 'Call back later']), minutes: 0 }) : {}
    return { date: r.day(-r.int(0, 70)), customer: `customers-${(i % N.customers) + 1}`, type, note: r.pick(NOTES[type]), by: r.pick(['Priya Nair', 'Rohan Mehta', 'Vikram Singh']), ...call }
  }),
}

const ROLES = ['Owner', 'Purchase', 'Accounts', 'Operations', 'Quality', 'Other']
const ph = (r: { int: (a: number, b: number) => number }) => `+91 9${r.int(100, 999)}${r.int(10, 99)}${r.int(100, 999)}`.replace(/(\d{5})(\d{5})$/, '$1 $2')

/** Everyone you deal with at a customer: the owner, the buyer, the accounts person. Each can be called or messaged from Customer 360. */
export const contacts: Entity = {
  key: 'contacts', label: 'Contact', plural: 'Contacts', icon: 'users', description: 'The people at each customer: who decides, who buys and who pays. Call or message any of them from the Customer 360 page.',
  nudge: (r) => toPerson(r, 'customer', 'Following up', 'I wanted to follow up with you. Is there anything you need from us at the moment, or a good time to talk this week?', r.role || r.name),
  titleField: 'name', subtitleField: 'customer', defaultSort: { key: 'name', dir: 'asc' },
  fields: [
    f.text('name', 'Name', { required: true }), f.ref('customer', 'Customer', 'customers', { required: true }),
    f.sel('role', 'Role', ROLES, { filter: true }), f.phone('phone', 'Phone'), f.email('email', 'Email'),
    f.text('note', 'Good to know'),
  ],
  seed: (r) => A(N.customers).flatMap((i) => A(1 + (i % 2)).map((k) => {
    const name = NAMES[(i * 3 + k * 7 + 2) % NAMES.length], role = k === 0 ? 'Accounts' : r.pick(['Purchase', 'Operations', 'Quality'])
    return { name, customer: `customers-${i + 1}`, role, phone: ph(r), email: `${name.split(' ')[0].toLowerCase()}@example.in`, note: role === 'Accounts' ? r.pick(['Clears payments on Fridays', 'Wants invoices by email, not WhatsApp', 'Ask for the TDS certificate here']) : '' }
  })),
}

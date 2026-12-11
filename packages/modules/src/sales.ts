import { salesAlerts } from './alerts'
import { createElement } from 'react'
import type { Entity, ModuleDef, Row } from '@tb/core'
import { daysBetween, todayISO, refLabel, money, fmtDate } from '@tb/core'
import { f, N, id, A } from './h'
import { employees, customers, invoices, LINE_FIELDS, lineTotals, sampleLines } from './common'
import { activities } from './crm-data'
import { Customer360 } from './crm360'
import { DealBoard } from './sales-board'
import { SalesActivities } from './sales-activities'
import { SalesInsights } from './sales-insights'
import { salesRules, salesTargets, runPlaybook, STAGES, PROB, LOST_REASONS, ACT_TYPES, SALES_REPS } from './sales-playbook'
import { COMPANY_A, COMPANY_B } from '@tb/core'

/** The email a customer would receive with the quotation. */
function quoteText(q: Row) {
  const t = lineTotals(q), tax = t.igst ? `IGST ${money(t.igst)}` : `CGST ${money(t.cgst)} + SGST ${money(t.sgst)}`
  const items = t.lines.map((l) => `- ${l.item} (HSN ${l.hsn || '—'}): ${l.qty} ${l.unit ?? ''} × ${money(l.rate)} + ${l.gstRate}% GST`).join('\n')
  return `Subject: Quotation ${q.number ?? ''} from TransformBiz Demo Pvt. Ltd.\n\nDear ${refLabel('customers', q.customer)} team,\n\nThank you for your enquiry. Our quotation:\n\n${items}\n\nTaxable value ${money(t.amount)}, ${tax}, total ${money(t.total)}.${q.validUntil ? ` Prices are valid until ${fmtDate(q.validUntil)}.` : ''}\n\nRegards,\nSales, TransformBiz Demo Pvt. Ltd.`
}

const SOURCES = ['Website', 'Referral', 'IndiaMART', 'Trade Show', 'Cold Call', 'WhatsApp', 'Existing customer']
const lostForm = {
  title: (r: Row) => `Why was ${r.name} lost?`, submit: 'Mark lost', note: 'The reason feeds the "Why we lose" chart on the Insights page.',
  fields: [{ key: 'lostReason', label: 'Reason', type: 'select' as const, options: LOST_REASONS, required: true }, { key: 'lostNote', label: 'Anything to remember (optional)', type: 'text' as const }],
  defaults: () => ({ lostReason: LOST_REASONS[0] }), validate: (i: Row) => (i.lostReason ? null : 'Pick a reason'),
}
const LEADS = ['Shree Polymers', 'Sai Enterprises', 'Kisan Agro Foods', 'Apex Packaging', 'Royal Textiles', 'Balaji Metals', 'Prime Logistics', 'Navjeevan Chemicals', 'Bharat Plastics', 'Om Engineering', 'Ganga Exports', 'Star Industries', 'Jai Traders', 'Mahalaxmi Foods', 'Rajesh Fabrics', 'Delta Auto Parts', 'Sunrise Ceramics', 'Metro Steel', 'Orient Dyes', 'Zenith Tools']

const leads: Entity = {
  key: 'leads', label: 'Lead', plural: 'Leads & Pipeline', icon: 'target', description: 'Drag deals across the board. Smart risk flags show which deals are going cold.',
  titleField: 'name', subtitleField: 'contact', autoCode: { field: 'code', prefix: 'LD-', pad: 3 }, kanban: 'stage', defaultSort: { key: 'value', dir: 'desc' },
  actions: [
    { label: 'Mark won', icon: 'check', tone: 'green', toast: 'Deal won 🎉', when: (r) => !['Won', 'Lost'].includes(r.stage), patch: () => ({ stage: 'Won', lastActivity: todayISO() }) },
    { label: 'Mark lost', icon: 'flag', tone: 'red', when: (r) => !['Won', 'Lost'].includes(r.stage), form: lostForm, patch: (_r, i) => ({ stage: 'Lost', lastActivity: todayISO(), lostReason: i.lostReason, notes: i.lostNote ? `${_r.notes ? _r.notes + '\n' : ''}Lost: ${i.lostNote}` : _r.notes }) },
    { label: 'Reopen', icon: 'target', tone: 'slate', when: (r) => ['Won', 'Lost'].includes(r.stage), patch: () => ({ stage: 'Qualified' }), toast: 'Deal reopened at Qualified' },
  ],
  afterWrite: runPlaybook,
  fields: [
    f.code('code', 'ID'), f.text('name', 'Company', { required: true }), f.text('contact', 'Contact person'), f.phone('phone', 'Phone'),
    f.sel('source', 'Source', SOURCES, { filter: true, required: true }), f.ref('customer', 'Existing customer', 'customers', { hideInTable: true, hint: 'Set for repeat business, so the deal shows on the Customer 360 page' }),
    f.sel('stage', 'Stage', STAGES, { tabs: true, required: true }), f.money('value', 'Deal value', { required: true }), f.ref('owner', 'Owner', 'employees'),
    f.date('lastActivity', 'Last activity'), f.date('expectedClose', 'Expected close', { hideInTable: true }),
    f.calc('risk', 'Deal risk', 'select', { options: ['Low', 'Medium', 'High'], filter: true }), f.calc('weighted', 'Weighted value', 'money', { hideInTable: true }), f.hidden('winFlag', 'Win flag'),
    f.sel('lostReason', 'Lost reason', LOST_REASONS, { hideInTable: true, hint: 'Only for lost deals' }), f.area('notes', 'Notes'),
    f.calc('createdOn', 'Created', 'date', { hideInTable: true }), f.calc('closedOn', 'Closed on', 'date', { hideInTable: true }),
    f.hidden('stageSince', 'In stage since', 'date'), f.hidden('stageSeen', 'Stage seen', 'text'), f.hidden('lostAt', 'Lost at stage', 'text'),
  ],
  compute: (l) => {
    const open = !['Won', 'Lost'].includes(l.stage); const idle = l.lastActivity ? daysBetween(l.lastActivity, todayISO()) : 0
    return { risk: !open ? 'Low' : idle > 14 ? 'High' : idle > 7 ? 'Medium' : 'Low', weighted: Math.round(((+l.value || 0) * (PROB[l.stage] ?? 0)) / 100), winFlag: l.stage === 'Won' ? 100 : 0 }
  },
  stats: [
    { label: 'Open pipeline', agg: 'sum', field: 'value', where: (r) => !['Won', 'Lost'].includes(r.stage), format: 'money' }, { label: 'Weighted forecast', agg: 'sum', field: 'weighted', where: (r) => !['Won', 'Lost'].includes(r.stage), format: 'money' },
    { label: 'Won', agg: 'sum', field: 'value', where: (r) => r.stage === 'Won', format: 'money' }, { label: 'At risk deals', agg: 'count', where: (r) => r.risk === 'High' && !['Won', 'Lost'].includes(r.stage) },
  ],
  seed: (r, get) => {
    const cs = get('customers')
    const live = LEADS.map((name, i) => {
      const stage = i < 3 ? 'New' : r.pick(STAGES)
      // Every fourth deal is repeat business from an existing customer, so Customer 360 shows deals too.
      const cu = i % 4 === 1 && cs.length ? cs[(i * 5) % cs.length] : null
      const row: Row = { id: '', name, contact: ['Mr. Gupta', 'Ms. Reddy', 'Mr. Khan', 'Ms. Joshi', 'Mr. Patel'][i % 5], phone: `+91 98${r.int(100, 999)} ${r.int(10000, 99999)}`, source: r.pick(['Website', 'Referral', 'IndiaMART', 'Trade Show', 'Cold Call', 'WhatsApp']), stage, value: r.money(40000, 1200000, 5000), owner: SALES_REPS[i % 3], lastActivity: r.day(-(stage === 'Won' || stage === 'Lost' ? r.int(10, 60) : r.int(0, 24))), expectedClose: r.dayBetween(5, 60) }
      const closed = stage === 'Won' || stage === 'Lost'
      if (closed) { row.closedOn = r.day(-((i * 7) % 40)); row.lastActivity = row.closedOn }
      if (stage === 'Lost') { row.lostReason = LOST_REASONS[i % LOST_REASONS.length]; row.lostAt = ['Qualified', 'Proposal', 'Negotiation', 'Contacted'][i % 4] }
      row.createdOn = r.day(-(daysBetween(row.closedOn ?? row.lastActivity, todayISO()) + 12 + ((i * 11) % 45)))
      row.stageSince = row.lastActivity
      return cu ? { ...row, name: cu.name, contact: cu.contact, phone: cu.phone, customer: cu.id, source: 'Existing customer' } : row
    })
    // Closed deals from the last four months, so win rates, lost reasons and sales cycle have history.
    const past = A(18).map((i) => {
      const won = i % 5 !== 1 && i % 5 !== 3, back = [2, 6, 5, 9, 9][i] ?? 8 + i * 6, closedOn = r.day(-back), cycle = 14 + ((i * 13) % 50)
      return { id: '', name: `${COMPANY_A[(i * 4 + 3) % COMPANY_A.length]} ${COMPANY_B[(i * 5 + 2) % COMPANY_B.length]}`, contact: ['Mr. Shah', 'Ms. Menon', 'Mr. Bose', 'Ms. Kulkarni'][i % 4], phone: `+91 97${300 + i * 17} ${40000 + i * 911}`, source: ['Referral', 'IndiaMART', 'Website', 'Trade Show', 'Existing customer', 'Cold Call'][i % 6], stage: won ? 'Won' : 'Lost', value: 60000 + ((i * 97000) % 900000), owner: SALES_REPS[i % 3], lastActivity: closedOn, closedOn, createdOn: r.day(-(back + cycle)), expectedClose: closedOn, stageSince: closedOn, ...(won ? {} : { lostReason: LOST_REASONS[(i * 2) % LOST_REASONS.length], lostAt: ['Proposal', 'Negotiation', 'Qualified'][i % 3] }) }
    })
    return [...live, ...past].map(({ id: _id, ...x }) => ({ ...x, stageSeen: x.stage }))
  },
}

const quotations: Entity = {
  key: 'quotations', label: 'Quotation', plural: 'Quotations', icon: 'file', printable: true, description: 'GST quotes with HSN-wise items. Convert accepted ones straight into invoices with the same items.',
  titleField: 'number', subtitleField: 'customer', autoCode: { field: 'number', prefix: 'QT-', pad: 4 }, defaultSort: { key: 'date', dir: 'desc' },
  actions: [
    { label: 'Send to customer', icon: 'send', tone: 'blue', toast: 'Marked as sent (demo: nothing left your browser)', when: (r) => r.status === 'Draft',
      form: { title: (r) => `Preview: email for ${r.number}`, submit: 'Mark as sent', note: 'This is the email the customer gets, with the printable quotation attached. In the demo nothing is sent.',
        fields: [{ key: 'body', label: 'Email', type: 'textarea', hint: 'preview' }], defaults: (r) => ({ body: quoteText(r) }) },
      patch: () => ({ status: 'Sent' }) },
    { label: 'Mark accepted', icon: 'check', tone: 'green', when: (r) => r.status === 'Sent', patch: () => ({ status: 'Accepted' }) },
    { label: 'Convert to invoice', icon: 'receipt', tone: 'green', toast: 'Invoice created from quotation', when: (r) => r.status === 'Accepted',
      run: (r, ctx) => { const d = new Date(); d.setDate(d.getDate() + 30); ctx.save('invoices', { customer: r.customer, date: todayISO(), dueDate: d.toISOString().slice(0, 10), lines: lineTotals(r).lines.map((l) => ({ ...l })), paid: 0 }) }, patch: () => ({ status: 'Invoiced' }) },
  ],
  fields: [f.code('number', 'Quote #'), f.ref('customer', 'Customer', 'customers', { required: true }), f.date('date', 'Date', { required: true }), f.date('validUntil', 'Valid until'), LINE_FIELDS.linesField,
    f.calc('amount', 'Taxable value', 'money', { hideInTable: true }), f.calc('cgst', 'CGST', 'money', { hideInTable: true }), f.calc('sgst', 'SGST', 'money', { hideInTable: true }), f.calc('igst', 'IGST', 'money', { hideInTable: true }), f.hidden('gst', 'GST', 'money'), f.calc('total', 'Total', 'money'),
    f.ref('owner', 'Owner', 'employees'), f.sel('status', 'Status', ['Draft', 'Sent', 'Accepted', 'Invoiced', 'Rejected', 'Expired'], { tabs: true })],
  compute: (v) => lineTotals(v),
  seed: (r) => A(18).map(() => ({ customer: id('customers', N.customers, r), date: r.day(-r.int(2, 90)), validUntil: r.dayBetween(-10, 30), lines: sampleLines(r, 30000, 600000), owner: id('employees', N.employees, r), status: r.pick(['Draft', 'Sent', 'Sent', 'Accepted', 'Accepted', 'Rejected', 'Expired']) })),
}

const followUps: Entity = {
  key: 'followUps', label: 'Follow-up', plural: 'Follow-ups', icon: 'bell', description: 'Every call, meeting and task on a deal. Overdue ones surface automatically, and stage automations book the next one for you.',
  titleField: 'title', subtitleField: 'lead', defaultSort: { key: 'dueDate', dir: 'asc' },
  actions: [
    { label: 'Mark done', icon: 'check', tone: 'green', when: (r) => r.status !== 'Done', patch: () => ({ status: 'Done', doneOn: todayISO() }) },
    { label: 'Move to tomorrow', icon: 'clock', tone: 'slate', when: (r) => r.status !== 'Done', patch: () => { const d = new Date(); d.setDate(d.getDate() + 1); return { dueDate: d.toISOString().slice(0, 10) } }, toast: 'Moved to tomorrow' },
  ],
  fields: [f.text('title', 'Activity', { required: true }), f.ref('lead', 'Deal', 'leads', { required: true }), f.sel('type', 'Type', ACT_TYPES, { filter: true }), f.date('dueDate', 'Due', { required: true }), f.ref('assignee', 'Assignee', 'employees'), f.sel('status', 'Status', ['Open', 'Done', 'Overdue'], { tabs: true }),
    f.calc('doneOn', 'Done on', 'date', { hideInTable: true }), f.sel('auto', 'Booked by automation', ['Yes', 'No'], { hideInTable: true, hideInForm: true })],
  compute: (x) => ({ status: x.status === 'Done' ? 'Done' : x.dueDate && daysBetween(x.dueDate, todayISO()) > 0 ? 'Overdue' : 'Open' }),
  stats: [{ label: 'Overdue', agg: 'count', where: (r) => r.status === 'Overdue' }, { label: 'Due today', agg: 'count', where: (r) => r.status !== 'Done' && r.dueDate === todayISO() }, { label: 'Booked by automation', agg: 'count', where: (r) => r.auto === 'Yes' }],
  seed: (r, get) => {
    const ls = get('leads').filter((l) => !['Won', 'Lost'].includes(l.stage))
    return A(20).map((i) => {
      const l = ls.length ? ls[r.int(0, ls.length - 1)] : null, dueDate = r.dayBetween(-8, 10), done = r.chance(0.35)
      return { title: ['Share revised quote', 'Call to confirm samples', 'Send product catalogue', 'Schedule factory visit', 'Negotiate payment terms', 'Follow up on PO'][i % 6], lead: l?.id ?? `leads-${(i % LEADS.length) + 1}`, type: r.pick(['Call', 'Meeting', 'WhatsApp', 'Email', 'Site Visit']), dueDate, assignee: l?.owner ?? id('employees', N.employees, r), status: done ? 'Done' : 'Open', doneOn: done ? (dueDate < todayISO() ? dueDate : todayISO()) : undefined, auto: i % 4 === 0 ? 'Yes' : 'No' }
    })
  },
}

export const sales: ModuleDef = {
  id: 'sales', name: 'Sales Workflow Automation', short: 'Sales', icon: 'trend', accent: "#C2410C", homeLabel: "Pipeline", quote: "Leads go quiet because nobody remembers to follow up.", proof: [{ big: "25–35%", label: "faster deal closure" }, { big: "+15%", label: "win rate" }],
  tagline: 'From lead to invoice on autopilot. Smart follow-ups, funnel analytics and deal-risk alerts close deals faster.',
  problem: 'Deals stuck in pipeline, lost opportunities', results: 'Close deals 25–35% faster | 15% increase in win rate',
  features: ['Deal board with stage totals, next steps on every card and won/lost drop zones', 'Stage automations that book the next step for the owner', 'Monthly targets per salesperson, win rate, sales cycle and why deals are lost', 'Customer 360: deals, quotes, invoices, payments and every call on one page', 'GST quotations that convert into invoices', 'Close-date forecast, weighted by stage'],
  entities: [leads, quotations, invoices, followUps, salesRules, salesTargets, activities, customers, employees],
  pages: [
    { path: 'board', label: 'Deal board', icon: 'layers', element: createElement(DealBoard) },
    { path: 'activities', label: 'Activities', icon: 'calendar', element: createElement(SalesActivities) },
    { path: 'insights', label: 'Insights & goals', icon: 'chart', element: createElement(SalesInsights) },
    { path: 'customer-360', label: 'Customer 360', icon: 'users', element: createElement(Customer360) },
  ],
  alerts: salesAlerts,
  dashboard: [
    { type: 'kpi', label: 'Open pipeline', entity: 'leads', agg: 'sum', field: 'value', where: (r) => !['Won', 'Lost'].includes(r.stage), format: 'money', icon: 'target', tone: 'blue', hint: 'Across all open deals' },
    { type: 'kpi', label: 'Win rate', entity: 'leads', agg: 'avg', field: 'winFlag', where: (r) => ['Won', 'Lost'].includes(r.stage), format: 'percent', icon: 'trend', tone: 'green', hint: 'Won ÷ closed deals' },
    { type: 'kpi', label: 'Deals at risk', entity: 'leads', agg: 'count', where: (r) => r.risk === 'High' && !['Won', 'Lost'].includes(r.stage), icon: 'alert', tone: 'red', hint: 'No activity for 14+ days' },
    { type: 'kpi', label: 'Overdue follow-ups', entity: 'followUps', agg: 'count', where: (r) => r.status === 'Overdue', icon: 'bell', tone: 'amber', hint: 'Reminders missed' },
    { type: 'chart', kind: 'hbar', title: 'Conversion funnel', subtitle: 'Pipeline value by stage', entity: 'leads', by: 'stage', agg: 'sum', field: 'value', money: true, span: 6 },
    { type: 'chart', kind: 'area', title: 'Invoiced revenue', subtitle: 'Lead-to-invoice, last 6 months', entity: 'invoices', by: 'date', bucket: 'month', agg: 'sum', field: 'total', money: true, span: 6 },
    { type: 'list', title: 'Deals going cold', entity: 'leads', where: (r) => r.risk === 'High' && !['Won', 'Lost'].includes(r.stage), sort: { key: 'value', dir: 'desc' }, primary: 'name', secondary: 'owner', value: 'value', badge: 'stage', span: 6 },
    { type: 'chart', kind: 'pie', title: 'Where leads come from', entity: 'leads', by: 'source', agg: 'count', span: 6 },
  ],
}

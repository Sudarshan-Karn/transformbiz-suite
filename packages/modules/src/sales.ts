import { salesAlerts } from './alerts'
import { createElement } from 'react'
import type { Entity, ModuleDef, Row } from '@tb/core'
import { daysBetween, todayISO, refLabel, money, fmtDate, getRows } from '@tb/core'
import { f, N, id, A } from './h'
import { employees, customers, invoices, products, CATALOG, LINE_FIELDS, lineTotals, sampleLines } from './common'
import { activities } from './crm-data'
import { Customer360 } from './crm360'
import { DealBoard } from './sales-board'
import { SalesForecast } from './sales-forecast'
import { salesTemplates } from './sales-templates'
import { dealsImport } from './sales-import'
import { SalesActivities } from './sales-activities'
import { SalesInsights } from './sales-insights'
import { salesRules, salesTargets, salesPipelines, runPlaybook, rotDaysOf, parseStages, reopenStage, isOpen, addDays, STAGES, PROB, PIPE, LOST_REASONS, ACT_TYPES, SALES_REPS } from './sales-playbook'
import { leadForms, SalesWebForms } from './sales-forms'
import { COMPANY_A, COMPANY_B } from '@tb/core'
import { leadNudge, toCustomer, toPerson } from './nudge'

/** The email a customer would receive with the quotation. */
function quoteText(q: Row) {
  const t = lineTotals(q), tax = t.igst ? `IGST ${money(t.igst)}` : `CGST ${money(t.cgst)} + SGST ${money(t.sgst)}`
  const items = t.lines.map((l) => `- ${l.item} (HSN ${l.hsn || '—'}): ${l.qty} ${l.unit ?? ''} × ${money(l.rate)} + ${l.gstRate}% GST`).join('\n')
  return `Subject: Quotation ${q.number ?? ''} from TransformBiz Demo Pvt. Ltd.\n\nDear ${refLabel('customers', q.customer)} team,\n\nThank you for your enquiry. Our quotation:\n\n${items}\n\nTaxable value ${money(t.amount)}, ${tax}, total ${money(t.total)}.${q.validUntil ? ` Prices are valid until ${fmtDate(q.validUntil)}.` : ''}\n\nRegards,\nSales, TransformBiz Demo Pvt. Ltd.`
}

const SOURCES = ['Website', 'Referral', 'IndiaMART', 'TradeIndia', 'JustDial', 'Trade Show', 'Cold Call', 'WhatsApp', 'Existing customer', 'Spreadsheet import']
const lostForm = {
  title: (r: Row) => `Why was ${r.name} lost?`, submit: 'Mark lost', note: 'The reason feeds the "Why we lose" chart on the Insights page.',
  fields: [{ key: 'lostReason', label: 'Reason', type: 'select' as const, options: LOST_REASONS, required: true }, { key: 'lostNote', label: 'Anything to remember (optional)', type: 'text' as const }],
  defaults: () => ({ lostReason: LOST_REASONS[0] }), validate: (i: Row) => (i.lostReason ? null : 'Pick a reason'),
}
/** A deal's products as quotation lines, so a quotation can be made from the deal in one step. */
const dealLines = (r: Row) => (Array.isArray(r.lines) ? r.lines : []).filter((l: Row) => String(l.item ?? '').trim() && +l.qty > 0)
/** Two catalogue items that add up to roughly `value` before GST, for sample deals. */
function seedLines(i: number, value: number) {
  return [[(i * 3) % CATALOG.length, 0.6], [(i * 7 + 5) % CATALOG.length, 0.4]].map(([k, share]) => {
    const [item, , unit, cost, hsn, gstRate] = CATALOG[k], rate = Math.round(cost * 1.3)
    return { item, product: `products-${k + 1}`, hsn, unit, rate, gstRate, qty: Math.max(1, Math.round((value * share) / rate)) }
  })
}
/** Seed deals were written for the five classic stages; place each at the same point of its own pipeline. */
const BASE = ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation']
const placeIn = (stage: string, st: string[]) => (st.includes(stage) ? stage : st[Math.round((Math.max(0, BASE.indexOf(stage)) * (st.length - 1)) / 4)])

const LEADS = ['Shree Polymers', 'Sai Enterprises', 'Kisan Agro Foods', 'Apex Packaging', 'Royal Textiles', 'Balaji Metals', 'Prime Logistics', 'Navjeevan Chemicals', 'Bharat Plastics', 'Om Engineering', 'Ganga Exports', 'Star Industries', 'Jai Traders', 'Mahalaxmi Foods', 'Rajesh Fabrics', 'Delta Auto Parts', 'Sunrise Ceramics', 'Metro Steel', 'Orient Dyes', 'Zenith Tools']

const leads: Entity = {
  key: 'leads', label: 'Lead', plural: 'Leads & Pipeline', icon: 'target', description: 'Drag deals across the board. Smart risk flags show which deals are going cold.',
  nudge: (r) => leadNudge(r),
  titleField: 'name', subtitleField: 'contact', autoCode: { field: 'code', prefix: 'LD-', pad: 3 }, kanban: 'stage', defaultSort: { key: 'value', dir: 'desc' },
  actions: [
    { label: 'Mark won', icon: 'check', tone: 'green', toast: 'Deal won 🎉', when: (r) => !['Won', 'Lost'].includes(r.stage), patch: () => ({ stage: 'Won', lastActivity: todayISO() }) },
    { label: 'Mark lost', icon: 'flag', tone: 'red', when: (r) => !['Won', 'Lost'].includes(r.stage), form: lostForm, patch: (_r, i) => ({ stage: 'Lost', lastActivity: todayISO(), lostReason: i.lostReason, notes: i.lostNote ? `${_r.notes ? _r.notes + '\n' : ''}Lost: ${i.lostNote}` : _r.notes }) },
    { label: 'Reopen', icon: 'target', tone: 'slate', when: (r) => ['Won', 'Lost'].includes(r.stage), patch: (r) => ({ stage: reopenStage(r) }), toast: 'Deal reopened' },
    { label: 'Make quotation', icon: 'file', tone: 'blue', toast: "Draft quotation made from the deal's products. Send it from Quotations.", when: (r) => isOpen(r) && dealLines(r).length > 0,
      form: { title: (r) => `Quotation for ${r.name}`, submit: 'Make draft quotation', note: "A draft quotation with this deal's products and prices, valid for 15 days.",
        fields: [{ key: 'customer', label: 'Customer', type: 'ref', ref: 'customers', required: true, hint: 'A new buyer needs adding under Customers first, so the quotation has their GSTIN and address.' }],
        defaults: (r) => ({ customer: r.customer }), validate: (i) => (i.customer ? null : 'Pick the customer') },
      run: (r, ctx, i) => ctx.save('quotations', { customer: i.customer, deal: r.id, date: todayISO(), validUntil: addDays(15), lines: dealLines(r).map((l: Row) => ({ ...l })), owner: r.owner, status: 'Draft' }),
      patch: (r, i) => ({ customer: r.customer || i.customer, lastActivity: todayISO() }) },
  ],
  afterWrite: runPlaybook,
  importer: dealsImport,
  fields: [
    f.code('code', 'ID'), f.text('name', 'Company', { required: true }), f.text('contact', 'Contact person'), f.phone('phone', 'Phone'),
    f.sel('source', 'Source', SOURCES, { filter: true, required: true }), f.ref('customer', 'Existing customer', 'customers', { hideInTable: true, hint: 'Set for repeat business, so the deal shows on the Customer 360 page' }),
    f.ref('pipeline', 'Pipeline', 'salesPipelines', { filter: true, hint: 'Each pipeline has its own stages; a deal moved to another pipeline starts at its first stage' }),
    f.sel('stage', 'Stage', STAGES, { tabs: true, required: true }), f.money('value', 'Deal value', { hint: 'Worked out from the products when you add them' }),
    { ...LINE_FIELDS.linesField, label: 'Products', required: false }, f.ref('owner', 'Owner', 'employees'), f.email('email', 'Email'),
    f.date('lastActivity', 'Last activity'), f.date('expectedClose', 'Expected close', { hideInTable: true }),
    f.calc('risk', 'Deal risk', 'select', { options: ['Low', 'Medium', 'High'], filter: true }), f.calc('weighted', 'Weighted value', 'money', { hideInTable: true }), f.hidden('winFlag', 'Win flag'),
    f.sel('lostReason', 'Lost reason', LOST_REASONS, { hideInTable: true, hint: 'Only for lost deals' }), f.area('notes', 'Notes'),
    f.calc('createdOn', 'Created', 'date', { hideInTable: true }), f.calc('closedOn', 'Closed on', 'date', { hideInTable: true }),
    f.ref('form', 'Website form', 'leadForms', { hideInTable: true, hideInForm: true }), f.hidden('stageSince', 'In stage since', 'date'), f.hidden('stageSeen', 'Stage seen', 'text'), f.hidden('lostAt', 'Lost at stage', 'text'),
  ],
  compute: (l) => {
    const ls = dealLines(l), value = ls.length ? lineTotals({ ...l, lines: ls }).amount : l.value
    l = { ...l, value }
    const open = !['Won', 'Lost'].includes(l.stage); const idle = l.lastActivity ? daysBetween(l.lastActivity, todayISO()) : 0, rot = rotDaysOf(l.pipeline)
    return { value, risk: !open ? 'Low' : idle > rot ? 'High' : idle > rot / 2 ? 'Medium' : 'Low', weighted: Math.round(((+l.value || 0) * (PROB[l.stage] ?? 0)) / 100), winFlag: l.stage === 'Won' ? 100 : 0 }
  },
  stats: [
    { label: 'Open pipeline', agg: 'sum', field: 'value', where: (r) => !['Won', 'Lost'].includes(r.stage), format: 'money' }, { label: 'Weighted forecast', agg: 'sum', field: 'weighted', where: (r) => !['Won', 'Lost'].includes(r.stage), format: 'money' },
    { label: 'Won', agg: 'sum', field: 'value', where: (r) => r.stage === 'Won', format: 'money' }, { label: 'At risk deals', agg: 'count', where: (r) => r.risk === 'High' && !['Won', 'Lost'].includes(r.stage) },
  ],
  seed: (r, get) => {
    const cs = get('customers'), pipes = get('salesPipelines'), stagesIn = (pid: string) => parseStages(pipes.find((p) => p.id === pid)?.stages)
    const pipeFor = (i: number, repeat: boolean) => (repeat ? PIPE.repeat : i % 5 === 2 || i % 7 === 3 ? PIPE.dealers : PIPE.newBiz)
    let dealerN = 0
    /** Give a seed deal its pipeline, a stage that pipeline has, products on some, and its web form if it came from the website. */
    const settle = (row: Row, i: number, withLines: boolean) => {
      const st = stagesIn(row.pipeline)
      if (st.length) {
        // Dealer deals are spread over all five of that pipeline's stages, so every column has something to show.
        if (!['Won', 'Lost'].includes(row.stage)) row.stage = row.pipeline === PIPE.dealers && i < 20 ? st[dealerN++ % st.length] : placeIn(row.stage, st)
        if (row.lostAt) row.lostAt = placeIn(row.lostAt, st)
      }
      if (withLines) row.lines = seedLines(i, +row.value)
      if (row.source === 'Website') row.form = row.pipeline === PIPE.dealers ? 'leadForms-2' : 'leadForms-1'
      return row
    }
    const live = LEADS.map((name, i) => {
      const stage = i < 3 ? 'New' : r.pick([...BASE, 'Won', 'Lost'])
      // Every fourth deal is repeat business from an existing customer, so Customer 360 shows deals too.
      const cu = i % 4 === 1 && cs.length ? cs[(i * 5) % cs.length] : null
      const row: Row = { id: '', name, contact: ['Mr. Gupta', 'Ms. Reddy', 'Mr. Khan', 'Ms. Joshi', 'Mr. Patel'][i % 5], phone: `+91 98${r.int(100, 999)} ${r.int(10000, 99999)}`, source: r.pick(['Website', 'Referral', 'IndiaMART', 'Trade Show', 'Cold Call', 'WhatsApp']), stage, value: r.money(40000, 1200000, 5000), owner: SALES_REPS[i % 3], lastActivity: r.day(-(stage === 'Won' || stage === 'Lost' ? r.int(10, 60) : r.int(0, 24))), expectedClose: r.dayBetween(5, 60) }
      const closed = stage === 'Won' || stage === 'Lost'
      if (closed) { row.closedOn = r.day(-((i * 7) % 40)); row.lastActivity = row.closedOn }
      if (stage === 'Lost') { row.lostReason = LOST_REASONS[i % LOST_REASONS.length]; row.lostAt = ['Qualified', 'Proposal', 'Negotiation', 'Contacted'][i % 4] }
      row.createdOn = r.day(-(daysBetween(row.closedOn ?? row.lastActivity, todayISO()) + 12 + ((i * 11) % 45)))
      row.stageSince = row.lastActivity
      const out = cu ? { ...row, name: cu.name, contact: cu.contact, phone: cu.phone, customer: cu.id, source: 'Existing customer' } : row
      return settle({ ...out, pipeline: pipeFor(i, !!cu) }, i, i % 2 === 0)
    })
    // Closed deals from the last four months, so win rates, lost reasons and sales cycle have history.
    const past = A(18).map((i) => {
      const won = i % 5 !== 1 && i % 5 !== 3, back = [2, 6, 5, 9, 9][i] ?? 8 + i * 6, closedOn = r.day(-back), cycle = 14 + ((i * 13) % 50)
      return settle({ id: '', pipeline: pipeFor(i + 1, i % 6 === 4), name: `${COMPANY_A[(i * 4 + 3) % COMPANY_A.length]} ${COMPANY_B[(i * 5 + 2) % COMPANY_B.length]}`, contact: ['Mr. Shah', 'Ms. Menon', 'Mr. Bose', 'Ms. Kulkarni'][i % 4], phone: `+91 97${300 + i * 17} ${40000 + i * 911}`, source: ['Referral', 'IndiaMART', 'Website', 'Trade Show', 'Existing customer', 'Cold Call'][i % 6], stage: won ? 'Won' : 'Lost', value: 60000 + ((i * 97000) % 900000), owner: SALES_REPS[i % 3], lastActivity: closedOn, closedOn, createdOn: r.day(-(back + cycle)), expectedClose: closedOn, stageSince: closedOn, ...(won ? {} : { lostReason: LOST_REASONS[(i * 2) % LOST_REASONS.length], lostAt: ['Proposal', 'Negotiation', 'Qualified'][i % 3] }) }, i + 20, i % 3 === 0)
    })
    return [...live, ...past].map(({ id: _id, ...x }) => ({ ...x, stageSeen: x.stage }))
  },
}

const quotations: Entity = {
  key: 'quotations', label: 'Quotation', plural: 'Quotations', icon: 'file', printable: true, description: 'GST quotes with HSN-wise items. Convert accepted ones straight into invoices with the same items.',
  nudge: (r) => toCustomer(r.customer, `Quotation ${r.number}`, `Following up on our quotation ${r.number} for ${money(+r.total || 0)}${r.validUntil ? `, valid until ${fmtDate(r.validUntil)}` : ''}. Shall we go ahead with the order, or is there anything you would like changed?`, `Quote ${r.number}`),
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
    f.ref('owner', 'Owner', 'employees'), f.ref('deal', 'Deal', 'leads', { hideInTable: true }), f.sel('status', 'Status', ['Draft', 'Sent', 'Accepted', 'Invoiced', 'Rejected', 'Expired'], { tabs: true })],
  compute: (v) => lineTotals(v),
  seed: (r) => A(18).map(() => ({ customer: id('customers', N.customers, r), date: r.day(-r.int(2, 90)), validUntil: r.dayBetween(-10, 30), lines: sampleLines(r, 30000, 600000), owner: id('employees', N.employees, r), status: r.pick(['Draft', 'Sent', 'Sent', 'Accepted', 'Accepted', 'Rejected', 'Expired']) })),
}

const followUps: Entity = {
  key: 'followUps', label: 'Follow-up', plural: 'Follow-ups', icon: 'bell', description: 'Every call, meeting and task on a deal. Overdue ones surface automatically, and stage automations book the next one for you.',
  nudge: (r) => leadNudge(getRows('leads').find((l) => l.id === r.lead), r.title),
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
  features: ['Deal board with stage totals, next steps on every card and won/lost drop zones', 'Several pipelines, each with its own stages and its own limit for when a quiet deal is going cold', 'Products on deals, with a quotation made from them in one step', 'Website enquiry forms that drop leads into a pipeline with an owner and a first call booked', 'Stage automations that book the next step for the owner', 'Monthly targets per salesperson, win rate, sales cycle and why deals are lost', 'Customer 360: deals, quotes, invoices, payments and every call on one page', 'GST quotations that convert into invoices', 'Import leads from IndiaMART, TradeIndia, JustDial or any spreadsheet, shared out with first calls booked', 'Spot duplicate deals by mobile, email or company name and merge them with their steps and quotations', 'WhatsApp and email templates for each stage, filled in from the deal and logged when sent', 'Forecast by close month against the monthly target; drag a deal to move its close date'],
  entities: [leads, quotations, invoices, followUps, salesPipelines, leadForms, salesRules, salesTargets, salesTemplates, products, activities, customers, employees],
  pages: [
    { path: 'board', label: 'Deal board', icon: 'layers', element: createElement(DealBoard) },
    { path: 'forecast', label: 'Forecast', icon: 'trend', element: createElement(SalesForecast) },
    { path: 'activities', label: 'Activities', icon: 'calendar', element: createElement(SalesActivities) },
    { path: 'insights', label: 'Insights & goals', icon: 'chart', element: createElement(SalesInsights) },
    { path: 'web-forms', label: 'Website forms', icon: 'inbox', element: createElement(SalesWebForms) },
    { path: 'customer-360', label: 'Customer 360', icon: 'users', element: createElement(Customer360) },
  ],
  alerts: salesAlerts,
  dashboard: [
    { type: 'kpi', label: 'Open pipeline', entity: 'leads', agg: 'sum', field: 'value', where: (r) => !['Won', 'Lost'].includes(r.stage), format: 'money', icon: 'target', tone: 'blue', hint: 'Across all open deals' },
    { type: 'kpi', label: 'Win rate', entity: 'leads', agg: 'avg', field: 'winFlag', where: (r) => ['Won', 'Lost'].includes(r.stage), format: 'percent', icon: 'trend', tone: 'green', hint: 'Won ÷ closed deals' },
    { type: 'kpi', label: 'Deals at risk', entity: 'leads', agg: 'count', where: (r) => r.risk === 'High' && !['Won', 'Lost'].includes(r.stage), icon: 'alert', tone: 'red', hint: 'No contact for longer than its pipeline allows' },
    { type: 'kpi', label: 'Overdue follow-ups', entity: 'followUps', agg: 'count', where: (r) => r.status === 'Overdue', icon: 'bell', tone: 'amber', hint: 'Reminders missed' },
    { type: 'chart', kind: 'hbar', title: 'Conversion funnel', subtitle: 'Pipeline value by stage', entity: 'leads', by: 'stage', agg: 'sum', field: 'value', money: true, span: 6 },
    { type: 'chart', kind: 'area', title: 'Invoiced revenue', subtitle: 'Lead-to-invoice, last 6 months', entity: 'invoices', by: 'date', bucket: 'month', agg: 'sum', field: 'total', money: true, span: 6 },
    { type: 'list', title: 'Deals going cold', entity: 'leads', where: (r) => r.risk === 'High' && !['Won', 'Lost'].includes(r.stage), sort: { key: 'value', dir: 'desc' }, primary: 'name', secondary: 'owner', value: 'value', badge: 'stage', span: 6 },
    { type: 'chart', kind: 'pie', title: 'Where leads come from', entity: 'leads', by: 'source', agg: 'count', span: 6 },
  ],
}

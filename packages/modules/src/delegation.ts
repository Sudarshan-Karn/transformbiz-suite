import type { Entity, ModuleDef, Alert } from '@tb/core'
import { daysBetween, todayISO, getRows } from '@tb/core'
import { f, N, id, A } from './h'
import { employees } from './common'

const TASKS = ['Approve Q3 vendor payments', 'Finalise GST return filing', 'Dispatch plan for Surat bulk order', 'Hire warehouse supervisor', 'Renew factory licence', 'Resolve complaint – Shree Traders', 'Update distributor price list', 'Machine maintenance schedule', 'Quarterly stock count audit', 'Sign off marketing budget', 'Onboard new distributor – Jaipur', 'Review export documentation', 'Negotiate packaging contract', 'Close pending credit notes', 'Set up WhatsApp order desk', 'Prepare board MIS pack', 'Fix invoice template (HSN codes)', 'Safety drill – Pune plant']
const DEPTS = ['Operations', 'Sales', 'Accounts', 'HR', 'Production', 'Warehouse']
const STATUS = ['Pending', 'In Progress', 'Awaiting Approval', 'Approved', 'Completed', 'Rejected']
const LEVEL = ['L1 Manager', 'L2 Director', 'L3 Owner']

const delegations: Entity = {
  key: 'delegations', label: 'Task', plural: 'Delegated Tasks', icon: 'tasks', description: 'Assign work, set approval levels and track every task to closure.',
  titleField: 'title', subtitleField: 'assignedTo', autoCode: { field: 'code', prefix: 'DLG-', pad: 3 }, kanban: 'status', defaultSort: { key: 'dueDate', dir: 'asc' },
  actions: [
    { label: 'Start', icon: 'play', tone: 'blue', when: (r) => r.status === 'Pending', patch: () => ({ status: 'In Progress', progress: 10 }) },
    { label: 'Mark complete', icon: 'check', tone: 'green', verb: 'completed', toast: 'Marked complete with your note',
      form: { title: (r) => `Complete: ${r.title}`, fields: [f.area('doneNote', 'What was done', { required: true, hint: 'One line the owner can read later, e.g. "Paid 4 vendors, ₹3.2 lakh, UTRs in the bank sheet".' })], submit: 'Mark complete', validate: (i) => (String(i.doneNote ?? '').trim().length < 3 ? 'Add a short note on what was done' : null) },
      when: (r) => ['Pending', 'In Progress', 'Awaiting Approval', 'Approved'].includes(r.status), patch: (_r, i) => ({ status: 'Completed', progress: 100, doneOn: todayISO(), doneNote: String(i.doneNote ?? '').trim() }) },
    { label: 'Reassign', icon: 'users', tone: 'slate', verb: 'reassigned', toast: 'Reassigned and logged',
      form: { title: (r) => `Reassign: ${r.title}`, fields: [f.ref('assignedTo', 'New owner', 'employees', { required: true })], defaults: (r) => ({ assignedTo: r.assignedTo }), submit: 'Reassign', validate: (i, r) => (!i.assignedTo ? 'Pick a person' : i.assignedTo === r.assignedTo ? 'Pick someone else' : null) },
      when: (r) => !['Completed', 'Rejected'].includes(r.status), patch: (_r, i) => ({ assignedTo: i.assignedTo }) },
    { label: 'Move due date', icon: 'calendar', tone: 'slate', verb: 'moved the due date of', toast: 'Due date moved; the change counts against on-time',
      form: { title: (r) => `Move due date: ${r.title}`, fields: [f.date('dueDate', 'New due date', { required: true }), f.text('reason', 'Why', { required: true })], defaults: (r) => ({ dueDate: r.dueDate }), note: 'Every move is counted, so the weekly review shows who keeps pushing dates.', submit: 'Move date', validate: (i, r) => (!i.dueDate ? 'Pick a date' : i.dueDate === r.dueDate ? 'Pick a different date' : !String(i.reason ?? '').trim() ? 'Say why' : null) },
      when: (r) => !['Completed', 'Approved', 'Rejected'].includes(r.status), patch: (r, i) => ({ originalDue: r.originalDue || r.dueDate, dueDate: i.dueDate, revisions: (+r.revisions || 0) + 1, lastReason: String(i.reason ?? '').trim() }) },
  ],
  fields: [
    f.code('code', 'ID'), f.text('title', 'Task', { required: true }), f.ref('assignedTo', 'Assigned to', 'employees', { required: true }), f.ref('assignedBy', 'Assigned by', 'employees', { hideInTable: true }),
    f.sel('department', 'Department', DEPTS, { filter: true }), f.sel('priority', 'Priority', ['Low', 'Medium', 'High', 'Urgent'], { filter: true, required: true }),
    f.date('dueDate', 'Due date', { required: true }), f.sel('level', 'Approval level', LEVEL, { hideInTable: true }), f.pct('progress', 'Progress'),
    f.sel('status', 'Status', STATUS, { tabs: true, required: true }), f.date('doneOn', 'Completed on', { hideInTable: true }), f.calc('timing', 'Timing', 'select', { options: ['On Time', 'Overdue', 'Done'] }),
    f.area('doneNote', 'Completion note', { hideInForm: true, hideInTable: false }), f.date('originalDue', 'First due date', { hideInForm: true, hideInTable: true }), f.calc('revisions', 'Due date moved', 'number', { hideInTable: true }), f.text('lastReason', 'Last reason for moving', { hideInForm: true, hideInTable: true }),
  ],
  compute: (t) => ({ timing: ['Completed', 'Approved', 'Rejected'].includes(t.status) ? 'Done' : t.dueDate && daysBetween(t.dueDate, todayISO()) > 0 ? 'Overdue' : 'On Time' }),
  seed: (r, get) => TASKS.map((title, i) => {
    const status = r.pick(STATUS); const done = status === 'Completed' || status === 'Approved'
    const to = id('employees', N.employees, r), dept = get('employees').find((e) => e.id === to)?.department ?? DEPTS[i % 6]
    const dueDate = r.dayBetween(done ? -20 : -6, 18)
    // finished work closes a few days either side of its due date, never in the future
    let doneOn = ''
    if (done) { const d = new Date(dueDate + 'T12:00:00'); d.setDate(d.getDate() + r.int(-3, 4)); doneOn = d.toISOString().slice(0, 10); if (doneOn > todayISO()) doneOn = todayISO() }
    const revisions = r.chance(0.3) ? r.int(1, 3) : 0, od = new Date(dueDate + 'T12:00:00'); od.setDate(od.getDate() - revisions * 4)
    return { title, assignedTo: to, assignedBy: `employees-${(i % 3) + 1}`, department: dept, priority: r.pick(['Low', 'Medium', 'Medium', 'High', 'Urgent']), dueDate, doneOn, level: r.pick(LEVEL), progress: done ? 100 : status === 'Pending' ? 0 : r.int(15, 85), status,
      revisions, originalDue: revisions ? od.toISOString().slice(0, 10) : '', lastReason: revisions ? r.pick(['Waiting on vendor quote', 'Owner asked to hold', 'Material not in stock', 'Needed CA input']) : '', doneNote: done ? r.pick(['Done and shared on the group', 'Filed; copy in the shared drive', 'Closed with the customer on call', 'Checked and signed off']) : '' }
  }),
}

/** Work that repeats on a fixed rhythm: the "checklist" half of a checklist-and-delegation system. */
const FREQ = ['Daily', 'Weekly', 'Monthly']
const RUNS: Record<string, number> = { Daily: 24, Weekly: 4, Monthly: 1 } // occurrences in the last four weeks (six-day weeks)
const GAP: Record<string, number> = { Daily: 1, Weekly: 7, Monthly: 30 }
const CHECKS: [string, string, string][] = [
  ['Cash and bank balance report', 'Accounts', 'Daily'], ['Update dispatch register', 'Warehouse', 'Daily'], ['Machine oiling checklist', 'Production', 'Daily'],
  ['Payment follow-up calls', 'Accounts', 'Daily'], ['Attendance register sign-off', 'HR', 'Daily'], ['Count fast-moving stock', 'Warehouse', 'Weekly'],
  ['Sales pipeline review', 'Sales', 'Weekly'], ['Vendor payment run', 'Accounts', 'Weekly'], ['Complaint log review', 'Sales', 'Weekly'],
  ['Send GST data to the CA', 'Accounts', 'Monthly'], ['Fire extinguisher check', 'Production', 'Monthly'], ['Shift roster for next week', 'Operations', 'Weekly'],
]
export const checklistState = (c: Record<string, any>) => {
  if (!c.lastDone) return 'Due'
  const since = daysBetween(c.lastDone, todayISO())
  return since >= (GAP[c.frequency ?? 'Daily'] ?? 1) ? 'Due' : 'Done'
}
const checklists: Entity = {
  key: 'checklists', label: 'Checklist task', plural: 'Checklists', icon: 'list', description: 'Recurring work — daily, weekly, monthly — with an on-time score for each person. Staff tick their own items.',
  titleField: 'task', subtitleField: 'doer', autoCode: { field: 'code', prefix: 'CHK-', pad: 3 }, defaultSort: { key: 'score', dir: 'asc' }, perms: { staff: ['view', 'edit'] },
  actions: [{ label: 'Mark done', icon: 'check', tone: 'green', verb: 'ticked off', toast: 'Ticked off for this cycle', when: (r) => r.state === 'Due', patch: (r) => ({ lastDone: todayISO(), planned: (+r.planned || 0) + 1, onTime: (+r.onTime || 0) + 1 }) }],
  fields: [
    f.code('code', 'ID'), f.text('task', 'Task', { required: true }), f.ref('doer', 'Doer', 'employees', { required: true }),
    f.sel('frequency', 'Repeats', FREQ, { filter: true, required: true }), f.sel('department', 'Department', DEPTS, { hideInTable: true }),
    f.date('lastDone', 'Last done'), f.num('planned', 'Due in last 4 weeks', { hideInTable: true }), f.num('onTime', 'Done on time', { hideInTable: true }), f.num('late', 'Done late', { hideInTable: true }),
    f.calc('score', 'On-time score', 'percent'), f.calc('state', 'This cycle', 'select', { options: ['Due', 'Done'], tabs: true }),
  ],
  compute: (c) => { const p = +c.planned || 0; return { score: p ? Math.round(((+c.onTime || 0) / p) * 100) : 100, state: checklistState(c) } },
  seed: (r, get) => CHECKS.map(([task, department, frequency], i) => {
    const pool = get('employees').filter((e) => e.department === department), doer = (pool[i % Math.max(1, pool.length)] ?? get('employees')[i])?.id
    const planned = RUNS[frequency], onTime = Math.round(planned * (0.55 + r.next() * 0.4)), late = Math.min(planned - onTime, r.int(0, Math.ceil(planned * 0.15)))
    const gap = GAP[frequency], lastDone = r.day(-(r.chance(0.6) ? r.int(0, gap - 1) : gap + r.int(0, 2)))
    return { task, doer, department, frequency, planned, onTime, late, lastDone }
  }),
}

/** Hours a decision took, counted in whole days since the request (same-day decisions count as 2 hours). */
const hoursSince = (d: string) => { const n = daysBetween(d, todayISO()); return n <= 0 ? 2 : n * 24 }
/** Who decides: the amount picks the level; anything still undecided after 48 hours moves one level up. */
export const ROUTING = [{ upTo: 40000, level: 'L1 Manager' }, { upTo: 150000, level: 'L2 Director' }, { upTo: Infinity, level: 'L3 Owner' }]
export const SLA_HOURS = 48
export const nextLevel = (lv: string) => LEVEL[Math.min(LEVEL.length - 1, LEVEL.indexOf(lv) + 1)]
const lvIdx = (lv: string) => Math.max(0, LEVEL.indexOf(lv))
/** The last level a request needs, from its amount. Smaller amounts stop at the manager. */
export const routeFor = (amount: number) => (ROUTING.find((x) => (amount || 0) <= x.upTo) ?? ROUTING[ROUTING.length - 1]).level
/** Levels this request passes through, manager first. */
export const chainOf = (r: Record<string, any>) => LEVEL.slice(0, lvIdx(r.finalLevel || routeFor(+r.amount || 0)) + 1)
const addTrail = (r: Record<string, any>, line: string) => [String(r.trail ?? '').trim(), `${todayISO()} · ${line}`].filter(Boolean).join('\n')
/** Approve at the current level: either hand on to the next level or close the request. Used by the list and the home page. */
export function approveStep(r: Record<string, any>) {
  const fin = r.finalLevel || routeFor(+r.amount || 0)
  if (lvIdx(r.level) < lvIdx(fin)) return { level: nextLevel(r.level), stepSince: todayISO(), trail: addTrail(r, `${r.level} approved, sent to ${nextLevel(r.level)}`) }
  return { status: 'Approved', decidedOn: todayISO(), hoursTaken: hoursSince(r.submittedOn), trail: addTrail(r, `${r.level} approved, request closed`) }
}
export const rejectStep = (r: Record<string, any>, why = '') => ({ status: 'Rejected', decidedOn: todayISO(), hoursTaken: hoursSince(r.submittedOn), trail: addTrail(r, `${r.level} rejected${why ? `: ${why}` : ''}`) })
export const escalateStep = (r: Record<string, any>) => ({ level: nextLevel(r.level), stepSince: todayISO(), trail: addTrail(r, `No decision from ${r.level} in 48 hours, moved to ${nextLevel(r.level)}`) })
/** Hours the request has sat at its current level. */
export const stepHours = (r: Record<string, any>) => daysBetween(r.stepSince || r.submittedOn, todayISO()) * 24
const approvals: Entity = {
  key: 'approvals', label: 'Approval request', plural: 'Approvals', icon: 'shield', description: 'Step-by-step approvals: the amount decides how many levels sign off, and each step is kept in the trail. Staff raise requests; managers decide.',
  titleField: 'title', subtitleField: 'requestedBy', autoCode: { field: 'code', prefix: 'APR-', pad: 3 }, defaultSort: { key: 'submittedOn', dir: 'desc' },
  actions: [
    { label: (r) => (lvIdx(r.level) < lvIdx(r.finalLevel) ? `Approve, send to ${nextLevel(r.level).slice(3)}` : 'Approve'), icon: 'check', tone: 'green', verb: 'approved', toast: 'Approved and logged in the trail', when: (r) => r.status === 'Pending', patch: (r) => approveStep(r) },
    { label: 'Send back', icon: 'history', tone: 'slate', verb: 'sent back', toast: 'Sent back to the requester with your question',
      form: { title: (r) => `Send back: ${r.title}`, fields: [f.text('ask', 'What do you need?', { required: true, hint: 'e.g. "Attach the second quote" or "Split this into two orders".' })], submit: 'Send back', validate: (i) => (!String(i.ask ?? '').trim() ? 'Say what is missing' : null) },
      when: (r) => r.status === 'Pending', patch: (r, i) => ({ status: 'Sent back', ask: String(i.ask ?? '').trim(), trail: addTrail(r, `${r.level} sent back: ${String(i.ask ?? '').trim()}`) }) },
    { label: 'Resubmit', icon: 'send', tone: 'blue', verb: 'resubmitted', toast: 'Back in the queue at the same level', when: (r) => r.status === 'Sent back', patch: (r) => ({ status: 'Pending', stepSince: todayISO(), trail: addTrail(r, 'Resubmitted with the details asked for') }) },
    { label: 'Reject', icon: 'flag', tone: 'red', verb: 'rejected', toast: 'Rejected and logged in the trail', when: (r) => r.status === 'Pending', patch: (r) => rejectStep(r) },
    { label: 'Escalate', icon: 'zap', tone: 'slate', verb: 'escalated', toast: 'Moved up one level and logged', when: (r) => r.status === 'Pending' && r.level !== 'L3 Owner' && stepHours(r) >= SLA_HOURS, patch: (r) => escalateStep(r) },
  ],
  perms: { staff: ['view', 'create'] },
  fields: [
    f.code('code', 'ID'), f.text('title', 'Request', { required: true }), f.sel('type', 'Type', ['Expense', 'Leave', 'Purchase Order', 'Discount', 'Hiring', 'Payment'], { filter: true, required: true }),
    f.ref('requestedBy', 'Requested by', 'employees', { required: true }), f.money('amount', 'Amount', { hint: 'Up to ₹40,000 the manager decides; up to ₹1.5 lakh it goes on to the director; above that, to the owner.' }),
    f.sel('level', 'With', LEVEL, { hideInForm: true }), f.calc('finalLevel', 'Final sign-off', 'select', { options: LEVEL, hideInTable: true }),
    f.date('submittedOn', 'Submitted on', { required: true }), f.date('stepSince', 'At this level since', { hideInForm: true, hideInTable: true }), f.date('decidedOn', 'Decided on', { hideInTable: true }), f.hidden('hoursTaken', 'Hours to decide'),
    f.text('ask', 'Question from approver', { hideInForm: true, hideInTable: true }), f.area('trail', 'Approval trail', { hideInForm: true }),
    f.sel('status', 'Decision', ['Pending', 'Sent back', 'Approved', 'Rejected'], { tabs: true, hideInForm: true }),
  ],
  compute: (r) => ({ finalLevel: routeFor(+r.amount || 0), level: r.level || 'L1 Manager', status: r.status || 'Pending', stepSince: r.stepSince || r.submittedOn }),
  seed: (r) => {
    const names: [string, string, number][] = [['Travel advance – Delhi trade fair', 'Expense', 28000], ['Casual leave – 3 days', 'Leave', 0], ['Purchase of 2 forklift batteries', 'Purchase Order', 184000], ['15% discount for Balaji Exports', 'Discount', 62000], ['Hire 2 machine operators', 'Hiring', 0], ['Courier vendor settlement', 'Payment', 47500], ['CNC tooling order', 'Purchase Order', 312000], ['Diwali bonus payout', 'Payment', 240000], ['Site visit expenses', 'Expense', 9400], ['Annual maintenance contract', 'Payment', 96000], ['Extra shift overtime', 'Expense', 36000], ['Sales commission – Q3', 'Payment', 128000], ['Sick leave – 2 days', 'Leave', 0], ['New ERP subscription', 'Purchase Order', 84000], ['Price override – Apex Metals', 'Discount', 24000], ['Warehouse racking', 'Purchase Order', 156000], ['Intern stipend', 'Payment', 18000], ['Customer gift hampers', 'Expense', 22000], ['Hire accountant', 'Hiring', 0], ['Packaging machine repair', 'Expense', 41000], ['Legal consultation fee', 'Payment', 35000], ['Earned leave – 5 days', 'Leave', 0]]
    return names.map(([title, type, amount], i) => {
      const status = i < 7 ? (i === 6 ? 'Sent back' : 'Pending') : r.pick(['Approved', 'Approved', 'Approved', 'Rejected'])
      const open = status === 'Pending' || status === 'Sent back'
      const sub = open ? r.day(-r.int(0, 4)) : r.day(-r.int(4, 170)), hrs = open ? undefined : r.int(2, 44)
      const dec = new Date(sub + 'T12:00:00'); dec.setDate(dec.getDate() + Math.floor((hrs ?? 0) / 24))
      const fin = routeFor(amount), chain = LEVEL.slice(0, lvIdx(fin) + 1)
      // open requests may already be part-way up the chain; each earlier level signed off a day apart
      const at = open ? r.int(0, Math.min(chain.length - 1, Math.max(0, -daysBetween(todayISO(), sub)))) : chain.length - 1
      const day = (n: number) => { const d = new Date(sub + 'T12:00:00'); d.setDate(d.getDate() + n); const x = d.toISOString().slice(0, 10); return x > todayISO() ? todayISO() : x }
      const lines = chain.slice(0, at).map((lv, k) => `${day(k)} · ${lv} approved, sent to ${chain[k + 1]}`)
      if (!open) lines.push(`${dec.toISOString().slice(0, 10)} · ${chain[at]} ${status === 'Approved' ? 'approved, request closed' : 'rejected'}`)
      if (status === 'Sent back') lines.push(`${day(at)} · ${chain[at]} sent back: Attach the second quote`)
      return { title, type, amount, requestedBy: id('employees', N.employees, r), level: chain[at], finalLevel: fin, submittedOn: sub, stepSince: day(at), decidedOn: open ? '' : dec.toISOString().slice(0, 10), hoursTaken: hrs, status, ask: status === 'Sent back' ? 'Attach the second quote' : '', trail: [`${sub} · Raised, needs ${chain.join(' → ')}`, ...lines].join('\n') }
    })
  },
}

export const delegation: ModuleDef = {
  id: 'delegation', name: 'Delegation System', short: 'Delegation', icon: 'tasks', accent: "#3B3FA0", homeLabel: "Decision desk", quote: "Approvals sit on someone's desk for days and nobody knows whose turn it is.", proof: [{ big: "24 hrs", label: "approvals, down from 3–5 days" }, { big: "15–20 hrs", label: "saved every month" }],
  tagline: 'Stop approval bottlenecks. Delegate tasks, route multi-level approvals and keep a complete audit trail.',
  problem: 'Approval bottlenecks blocking business operations', results: 'Reduce approval time from 3–5 days → 24 hours | Save 15–20 hrs/month',
  features: ['Step-by-step approvals by amount, each level kept in the trail', 'Undecided for 48 hours? It moves up a level', 'Send back with a question instead of rejecting', 'Daily, weekly and monthly checklists', 'Weekly on-time score for every person', 'WhatsApp nudges you preview before sending', 'Complete audit trail and role-based access'],
  entities: [delegations, checklists, approvals, employees],
  alerts: delegationAlerts,
  dashboard: [
    { type: 'kpi', label: 'Pending approvals', entity: 'approvals', agg: 'count', where: (r) => r.status === 'Pending', icon: 'shield', tone: 'amber', hint: 'Waiting on a decision' },
    { type: 'kpi', label: 'Overdue tasks', entity: 'delegations', agg: 'count', where: (r) => r.timing === 'Overdue', icon: 'alert', tone: 'red', hint: 'Past due date' },
    { type: 'kpi', label: 'Avg. approval time (hrs)', entity: 'approvals', agg: 'avg', field: 'hoursTaken', where: (r) => r.status !== 'Pending', icon: 'clock', tone: 'blue', hint: 'Target: under 24 hrs' },
    { type: 'kpi', label: 'Tasks completed', entity: 'delegations', agg: 'count', where: (r) => r.status === 'Completed', icon: 'check', tone: 'green', hint: 'Closed out this cycle' },
    { type: 'chart', kind: 'area', title: 'Approval requests over time', subtitle: 'Last 6 months', entity: 'approvals', by: 'submittedOn', bucket: 'month', agg: 'count', span: 8 },
    { type: 'chart', kind: 'pie', title: 'Decisions', entity: 'approvals', by: 'status', agg: 'count', span: 4 },
    { type: 'list', title: 'Waiting for your approval', entity: 'approvals', where: (r) => r.status === 'Pending', primary: 'title', secondary: 'requestedBy', value: 'amount', badge: 'level', span: 6, limit: 5 },
    { type: 'chart', kind: 'hbar', title: 'Open tasks by department', entity: 'delegations', by: 'department', agg: 'count', where: (r) => r.timing !== 'Done', span: 6 },
  ],
}

/** What needs the owner now: decisions past the 48-hour limit, work past due, checklists not done. */
export function delegationAlerts(): Alert[] {
  const today = todayISO(), name = (id: string) => String(getRows('employees').find((e) => e.id === id)?.name ?? 'Someone')
  const out: Alert[] = []
  getRows('approvals').filter((r) => r.status === 'Pending').forEach((r) => {
    const hrs = stepHours(r)
    if (hrs >= SLA_HOURS) out.push({ id: `apr-sla-${r.id}-${r.level}`, level: 'critical', title: `Decision overdue: ${r.title}`, detail: `with ${r.level} for ${Math.round(hrs / 24)} days`, due: r.submittedOn, to: '/m/delegation/e/approvals', module: 'Delegation' })
    else if (+r.amount >= 100000) out.push({ id: `apr-big-${r.id}`, level: 'warn', title: `Large request waiting: ${r.title}`, detail: `₹${Number(r.amount).toLocaleString('en-IN')}`, due: r.submittedOn, to: '/m/delegation/e/approvals', module: 'Delegation' })
  })
  getRows('delegations').filter((t) => !['Completed', 'Approved', 'Rejected'].includes(t.status) && t.dueDate && t.dueDate < today).forEach((t) => {
    const late = daysBetween(t.dueDate, today)
    out.push({ id: `task-late-${t.id}`, level: late > 7 ? 'critical' : 'warn', title: `${t.title} is ${late} days late`, detail: name(t.assignedTo), due: t.dueDate, to: '/m/delegation/e/delegations', module: 'Delegation' })
  })
  const back = getRows('approvals').filter((r) => r.status === 'Sent back')
  if (back.length) out.push({ id: `apr-back-${back.length}-${today}`, level: 'info', title: `${back.length} ${back.length === 1 ? 'request is' : 'requests are'} waiting for the requester's answer`, to: '/m/delegation/e/approvals', module: 'Delegation' })
  const due = getRows('checklists').filter((c) => checklistState(c) === 'Due')
  if (due.length) out.push({ id: `chk-due-${today}`, level: 'info', title: `${due.length} checklist ${due.length === 1 ? 'item is' : 'items are'} due today`, to: '/m/delegation/e/checklists', module: 'Delegation' })
  return out
}

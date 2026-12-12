import type { Entity, ModuleDef, Alert } from '@tb/core'
import { daysBetween, todayISO, getRows, fmtDate } from '@tb/core'
import { f, N, id, A } from './h'
import { employees } from './common'
import { taskNudge, toEmployee } from './nudge'

const TASKS = ['Approve Q3 vendor payments', 'Finalise GST return filing', 'Dispatch plan for Surat bulk order', 'Hire warehouse supervisor', 'Renew factory licence', 'Resolve complaint – Shree Traders', 'Update distributor price list', 'Machine maintenance schedule', 'Quarterly stock count audit', 'Sign off marketing budget', 'Onboard new distributor – Jaipur', 'Review export documentation', 'Negotiate packaging contract', 'Close pending credit notes', 'Set up WhatsApp order desk', 'Prepare board MIS pack', 'Fix invoice template (HSN codes)', 'Safety drill – Pune plant']
const DEPTS = ['Operations', 'Sales', 'Accounts', 'HR', 'Production', 'Warehouse']
const STATUS = ['Pending', 'In Progress', 'Awaiting Approval', 'Approved', 'Completed', 'Rejected']
const LEVEL = ['L1 Manager', 'L2 Director', 'L3 Owner']
const lvIdx = (lv: string) => Math.max(0, LEVEL.indexOf(lv))

/** Steps inside a task: one per line, "[x]" marks a done step. Progress follows the ticks. */
const stepLines = (steps: unknown) => String(steps ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
const isTicked = (l: string) => /^\[x\]/i.test(l)
const stepText = (l: string) => l.replace(/^\[( |x)?\]\s*/i, '')
export const nextStep = (r: Record<string, any>) => { const l = stepLines(r.steps).find((x) => !isTicked(x)); return l ? stepText(l) : undefined }
const tickNext = (steps: unknown) => { let done = false; return stepLines(steps).map((l) => (!done && !isTicked(l) ? ((done = true), `[x] ${stepText(l)}`) : isTicked(l) ? l : `[ ] ${stepText(l)}`)).join('\n') }
function stepProgress(t: Record<string, any>) {
  const ls = stepLines(t.steps)
  if (!ls.length) return { stepsDone: '' }
  const n = ls.filter(isTicked).length
  return { stepsDone: `${n} of ${ls.length}`, progress: ['Completed', 'Approved'].includes(t.status) ? 100 : Math.round((n / ls.length) * 100) }
}
const SAMPLE_STEPS: Record<string, string[]> = {
  'Finalise GST return filing': ['Collect purchase invoices', 'Match with GSTR-2B', 'Send the working to the CA', 'File and save the acknowledgement'],
  'Dispatch plan for Surat bulk order': ['Confirm quantities with the customer', 'Book two trucks', 'Pack and label', 'Share the LR copies'],
  'Hire warehouse supervisor': ['Write the job post', 'Shortlist five people', 'Two rounds of interviews', 'Send the offer letter'],
  'Renew factory licence': ['Get the fire NOC renewed', 'Fill the renewal form', 'Pay the fee', 'Collect the licence copy'],
  'Quarterly stock count audit': ['Freeze stock movement for the day', 'Count the fast movers', 'Count the rest', 'Post the differences'],
  'Onboard new distributor – Jaipur': ['Collect GST and KYC papers', 'Agree the price list', 'Open the account in Billing', 'First order placed'],
}
const seedSteps = (title: string, status: string, r: { int: (a: number, b: number) => number }) => {
  const ss = SAMPLE_STEPS[title]; if (!ss) return ''
  const n = ['Completed', 'Approved'].includes(status) ? ss.length : status === 'Pending' ? 0 : r.int(1, ss.length - 1)
  return ss.map((x, i) => `${i < n ? '[x]' : '[ ]'} ${x}`).join('\n')
}

const delegations: Entity = {
  key: 'delegations', label: 'Task', plural: 'Delegated Tasks', icon: 'tasks', description: 'Assign work, set approval levels and track every task to closure.',
  nudge: (r) => ['Completed', 'Rejected'].includes(r.status) ? undefined : taskNudge(r.assignedTo, r.title, r.dueDate, r.priority === 'Urgent' || r.priority === 'High' ? `It is marked ${String(r.priority).toLowerCase()} priority.` : undefined),
  titleField: 'title', subtitleField: 'assignedTo', autoCode: { field: 'code', prefix: 'DLG-', pad: 3 }, kanban: 'status', defaultSort: { key: 'dueDate', dir: 'asc' },
  actions: [
    { label: 'Start', icon: 'play', tone: 'blue', when: (r) => r.status === 'Pending', patch: () => ({ status: 'In Progress', progress: 10 }) },
    { label: 'Mark complete', icon: 'check', tone: 'green', verb: 'completed', toast: 'Marked complete with your note',
      form: { title: (r) => `Complete: ${r.title}`, fields: [f.area('doneNote', 'What was done', { required: true, hint: 'One line the owner can read later, e.g. "Paid 4 vendors, ₹3.2 lakh, UTRs in the bank sheet".' })], submit: 'Mark complete', validate: (i) => (String(i.doneNote ?? '').trim().length < 3 ? 'Add a short note on what was done' : null) },
      when: (r) => ['Pending', 'In Progress', 'Awaiting Approval', 'Approved'].includes(r.status), patch: (_r, i) => ({ status: 'Completed', progress: 100, doneOn: todayISO(), doneNote: String(i.doneNote ?? '').trim() }) },
    { label: (r) => `Done: ${String(nextStep(r) ?? '').slice(0, 34)}${String(nextStep(r) ?? '').length > 34 ? '…' : ''}`, icon: 'check', tone: 'blue', verb: 'ticked a step on', toast: 'Step ticked; progress updated',
      when: (r) => !!nextStep(r) && !['Completed', 'Rejected'].includes(r.status), patch: (r) => ({ steps: tickNext(r.steps), status: r.status === 'Pending' ? 'In Progress' : r.status }) },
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
      revisions, originalDue: revisions ? od.toISOString().slice(0, 10) : '', steps: seedSteps(title, status, r), lastReason: revisions ? r.pick(['Waiting on vendor quote', 'Owner asked to hold', 'Material not in stock', 'Needed CA input']) : '', doneNote: done ? r.pick(['Done and shared on the group', 'Filed; copy in the shared drive', 'Closed with the customer on call', 'Checked and signed off']) : '' }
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
  nudge: (r) => taskNudge(r.doer, r.task, undefined, `It repeats ${String(r.frequency || '').toLowerCase()} and is ${r.state === 'Due' ? 'due now' : 'done for this cycle'}. Your on-time score is ${r.score ?? 100}%.`),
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
const TYPES = ['Expense', 'Leave', 'Purchase Order', 'Discount', 'Hiring', 'Payment']
/** Starting limits for each request type. The owner changes them under Approval rules; these are used until then. */
export const DEFAULT_RULES: Record<string, { minLevel: string; managerUpTo: number; directorUpTo: number; slaHours: number; cosign?: string; cosignAbove?: number }> = {
  Expense: { minLevel: 'L1 Manager', managerUpTo: 40000, directorUpTo: 150000, slaHours: 48 },
  Leave: { minLevel: 'L1 Manager', managerUpTo: 40000, directorUpTo: 150000, slaHours: 24 },
  'Purchase Order': { minLevel: 'L1 Manager', managerUpTo: 40000, directorUpTo: 150000, slaHours: 48, cosign: 'Accounts', cosignAbove: 100000 },
  Discount: { minLevel: 'L1 Manager', managerUpTo: 25000, directorUpTo: 100000, slaHours: 24 },
  Hiring: { minLevel: 'L2 Director', managerUpTo: 0, directorUpTo: 150000, slaHours: 72, cosign: 'HR', cosignAbove: 0 },
  Payment: { minLevel: 'L1 Manager', managerUpTo: 40000, directorUpTo: 150000, slaHours: 48, cosign: 'Accounts', cosignAbove: 50000 },
}
/** The rule for a request type: the owner's own row if there is one, else the starting limits. */
export function ruleFor(type?: string) {
  const row = type ? getRows('approvalRules').find((x) => x.type === type) : undefined
  const d = DEFAULT_RULES[type ?? ''] ?? { minLevel: 'L1 Manager', managerUpTo: ROUTING[0].upTo, directorUpTo: ROUTING[1].upTo, slaHours: SLA_HOURS }
  if (!row) return d
  const n = (v: unknown, fb: number) => (v === '' || v == null || Number.isNaN(+v) ? fb : +v)
  const cosign = row.cosign === undefined ? d.cosign ?? '' : row.cosign === 'Nobody' ? '' : String(row.cosign)
  return { minLevel: row.minLevel || d.minLevel, managerUpTo: n(row.managerUpTo, d.managerUpTo), directorUpTo: n(row.directorUpTo, d.directorUpTo), slaHours: n(row.slaHours, d.slaHours) || SLA_HOURS, cosign, cosignAbove: n(row.cosignAbove, d.cosignAbove ?? 0) }
}
/** The last level a request needs, from its amount and type. Smaller amounts stop at the manager. */
export const routeFor = (amount: number, type?: string) => {
  const k = ruleFor(type), a = amount || 0
  const byAmount = a <= k.managerUpTo ? 'L1 Manager' : a <= k.directorUpTo ? 'L2 Director' : 'L3 Owner'
  return LEVEL[Math.max(lvIdx(byAmount), lvIdx(k.minLevel))]
}
/** Hours a request may wait at one level before it moves up. */
export const slaOf = (r: Record<string, any>) => ruleFor(r.type).slaHours
/** The department that must also agree, alongside the approval chain, or '' when nobody else is needed. */
export const cosignFor = (amount: number, type?: string) => { const k = ruleFor(type); return k.cosign && (amount || 0) >= (k.cosignAbove ?? 0) ? k.cosign : '' }
/** The head of a department: the first person in it, the one the sample data treats as its manager. */
export const headOf = (dept: string) => getRows('employees').find((e) => e.department === dept)

/** Who holds each approval level, and who covers while they are away. */
const isAway = (a: Record<string, any>, day = todayISO()) => !!a.awayFrom && a.awayFrom <= day && (!a.awayTo || a.awayTo >= day)
const empName = (id?: string) => String(getRows('employees').find((e) => e.id === id)?.name ?? '')
/** The person who decides at a level today: the holder, or their backup while the holder is away. */
export function deciderFor(level: string) {
  const a = getRows('approvers').find((x) => x.level === level)
  if (!a) return null
  const away = isAway(a)
  return { holder: a.person as string, acting: (away ? a.backup || '' : a.person) as string, away, until: a.awayTo as string, holderName: empName(a.person), actingName: empName(away ? a.backup : a.person) }
}
const byWhom = (level: string) => {
  const d = deciderFor(level)
  if (!d || !d.actingName) return ''
  return d.away ? ` by ${d.actingName}, covering for ${d.holderName}` : ` by ${d.holderName}`
}
/** Levels this request passes through, manager first. */
export const chainOf = (r: Record<string, any>) => LEVEL.slice(0, lvIdx(r.finalLevel || routeFor(+r.amount || 0, r.type)) + 1)
const addTrail = (r: Record<string, any>, line: string) => [String(r.trail ?? '').trim(), `${todayISO()} · ${line}`].filter(Boolean).join('\n')
/** Approve at the current level: either hand on to the next level or close the request. Used by the list and the home page. */
export function approveStep(r: Record<string, any>) {
  const fin = r.finalLevel || routeFor(+r.amount || 0, r.type)
  if (lvIdx(r.level) < lvIdx(fin)) return { level: nextLevel(r.level), stepSince: todayISO(), trail: addTrail(r, `${r.level} approved${byWhom(r.level)}, sent to ${nextLevel(r.level)}`) }
  if (r.cosignBy && r.cosignStatus !== 'Agreed') return { chainDone: 'Yes', trail: addTrail(r, `${r.level} approved${byWhom(r.level)}, waiting for ${r.cosignBy} to agree`) }
  return { status: 'Approved', decidedOn: todayISO(), hoursTaken: hoursSince(r.submittedOn), trail: addTrail(r, `${r.level} approved${byWhom(r.level)}, request closed`) }
}
/** The other department agrees. If the chain has already signed off, this closes the request. */
export function cosignStep(r: Record<string, any>) {
  const who = String(headOf(r.cosignBy)?.name ?? `${r.cosignBy} head`)
  if (r.chainDone === 'Yes') return { cosignStatus: 'Agreed', status: 'Approved', decidedOn: todayISO(), hoursTaken: hoursSince(r.submittedOn), trail: addTrail(r, `${r.cosignBy} agreed (${who}), request closed`) }
  return { cosignStatus: 'Agreed', trail: addTrail(r, `${r.cosignBy} agreed (${who}), still needs ${r.level.slice(3)}`) }
}
export const cosignRejectStep = (r: Record<string, any>, why = '') => ({ cosignStatus: 'Declined', status: 'Rejected', decidedOn: todayISO(), hoursTaken: hoursSince(r.submittedOn), trail: addTrail(r, `${r.cosignBy} did not agree${why ? `: ${why}` : ''}`) })
/** Whose move it is on a pending request, in words. */
export function waitingOn(r: Record<string, any>) {
  const chain = r.chainDone === 'Yes' ? '' : r.level.slice(3), co = r.cosignBy && r.cosignStatus !== 'Agreed' ? r.cosignBy : ''
  return [chain, co].filter(Boolean).join(' and ')
}
export const rejectStep = (r: Record<string, any>, why = '') => ({ status: 'Rejected', decidedOn: todayISO(), hoursTaken: hoursSince(r.submittedOn), trail: addTrail(r, `${r.level} rejected${byWhom(r.level)}${why ? `: ${why}` : ''}`) })
export const sendBackStep = (r: Record<string, any>, ask: string) => ({ status: 'Sent back', ask, trail: addTrail(r, `${r.level} sent back${byWhom(r.level)}: ${ask}`) })
export const escalateStep = (r: Record<string, any>) => ({ level: nextLevel(r.level), stepSince: todayISO(), trail: addTrail(r, `No decision from ${r.level} in ${slaOf(r)} hours, moved to ${nextLevel(r.level)}`) })
/** Hours the request has sat at its current level. */
export const stepHours = (r: Record<string, any>) => daysBetween(r.stepSince || r.submittedOn, todayISO()) * 24
/** Who holds each level in the sample data; the approvers list and the sample histories both use it. */
const headIn = (emp: Record<string, any>[], d: string) => (emp.filter((e) => e.department === d)[0] ?? emp[0])?.id as string | undefined
const SEAT: Record<string, (emp: Record<string, any>[]) => string | undefined> = { 'L1 Manager': (e) => headIn(e, 'Operations'), 'L2 Director': (e) => headIn(e, 'Accounts'), 'L3 Owner': (e) => headIn(e, 'Sales') }
const SAMPLE_ANSWERS: Record<string, string> = {
  'Travel advance – Delhi trade fair': 'What was it for?: Stall at the Delhi trade fair, 3 days\nPaid to: Travel desk advance\nWho else was there?: Two from sales',
  'Casual leave – 3 days': 'From: 15 Dec\nTo: 17 Dec\nWho covers your work?: Store keeper on the same shift',
  'Purchase of 2 forklift batteries': 'Supplier: Exide Industrial dealer, Pune\nQuotes compared (how many): 2\nNeeded by: Before the month-end dispatch',
  '15% discount for Balaji Exports': 'Customer: Balaji Exports\nNormal price: List price, 30 days credit\nWhy this customer gets it: Annual order of about 40 lakh',
  'Hire 2 machine operators': 'Role: CNC machine operator\nMonthly salary offered: 18,000 each\nReplacing someone?: No, new second shift',
  'Courier vendor settlement': 'Paid to: City courier vendor\nInvoice or bill number: Two November bills\nDue on: 15 Dec',
  'CNC tooling order': 'Supplier: Tooling distributor, Rajkot\nQuotes compared (how many): 1\nNeeded by: January',
}
const approvals: Entity = {
  key: 'approvals', label: 'Approval request', plural: 'Approvals', icon: 'shield', description: 'Step-by-step approvals: the amount decides how many levels sign off, and each step is kept in the trail. Staff raise requests; managers decide.',
  nudge: (r) => { if (r.status !== 'Pending') return undefined; const d = deciderFor(r.level); return toEmployee(d?.acting, `Approval needed: ${r.title}`, `"${r.title}"${+r.amount ? ` for ₹${Number(r.amount).toLocaleString('en-IN')}` : ''} is waiting for your decision. Please approve, send back or reject it today.`, r.title) },
  titleField: 'title', subtitleField: 'requestedBy', autoCode: { field: 'code', prefix: 'APR-', pad: 3 }, defaultSort: { key: 'submittedOn', dir: 'desc' },
  actions: [
    { label: (r) => (lvIdx(r.level) < lvIdx(r.finalLevel) ? `Approve, send to ${nextLevel(r.level).slice(3)}` : 'Approve'), icon: 'check', tone: 'green', verb: 'approved', toast: 'Approved and logged in the trail', when: (r) => r.status === 'Pending' && r.chainDone !== 'Yes', patch: (r) => approveStep(r) },
    { label: (r) => `Agree for ${r.cosignBy}`, icon: 'usercheck', tone: 'green', verb: 'agreed to', toast: 'Agreement recorded in the trail', when: (r) => r.status === 'Pending' && !!r.cosignBy && r.cosignStatus !== 'Agreed', patch: (r) => cosignStep(r) },
    { label: 'Send back', icon: 'history', tone: 'slate', verb: 'sent back', toast: 'Sent back to the requester with your question',
      form: { title: (r) => `Send back: ${r.title}`, fields: [f.text('ask', 'What do you need?', { required: true, hint: 'e.g. "Attach the second quote" or "Split this into two orders".' })], submit: 'Send back', validate: (i) => (!String(i.ask ?? '').trim() ? 'Say what is missing' : null) },
      when: (r) => r.status === 'Pending', patch: (r, i) => sendBackStep(r, String(i.ask ?? '').trim()) },
    { label: 'Add a note', icon: 'file', tone: 'slate', verb: 'added a note to', toast: 'Note added to the trail',
      form: { title: (r) => `Note on: ${r.title}`, fields: [f.text('note', 'Note', { required: true, hint: 'Visible to everyone on this request, e.g. "Checked with the supplier, price holds till Friday".' })], submit: 'Add note', validate: (i) => (!String(i.note ?? '').trim() ? 'Write the note' : null) },
      when: (r) => r.status === 'Pending' || r.status === 'Sent back', patch: (r, i) => ({ trail: addTrail(r, `Note: ${String(i.note ?? '').trim()}`) }) },
    { label: 'Resubmit', icon: 'send', tone: 'blue', verb: 'resubmitted', toast: 'Back in the queue at the same level', when: (r) => r.status === 'Sent back', patch: (r) => ({ status: 'Pending', stepSince: todayISO(), trail: addTrail(r, 'Resubmitted with the details asked for') }) },
    { label: 'Reject', icon: 'flag', tone: 'red', verb: 'rejected', toast: 'Rejected and logged in the trail', when: (r) => r.status === 'Pending', patch: (r) => rejectStep(r) },
    { label: 'Escalate', icon: 'zap', tone: 'slate', verb: 'escalated', toast: 'Moved up one level and logged', when: (r) => r.status === 'Pending' && r.chainDone !== 'Yes' && r.level !== 'L3 Owner' && stepHours(r) >= slaOf(r), patch: (r) => escalateStep(r) },
  ],
  perms: { staff: ['view', 'create'] },
  fields: [
    f.code('code', 'ID'), f.text('title', 'Request', { required: true }), f.sel('type', 'Type', TYPES, { filter: true, required: true }),
    f.ref('requestedBy', 'Requested by', 'employees', { required: true }), f.money('amount', 'Amount', { hint: 'The amount and type decide who signs off. Change the limits under Approval rules.' }),
    f.text('attachment', 'Bill or quote link', { hideInTable: true, hint: 'Paste a link to the bill, quote or photo, e.g. from Google Drive.' }), f.area('reason', 'Why it is needed', { hideInTable: true }),
    f.sel('level', 'With', LEVEL, { hideInForm: true }), f.calc('finalLevel', 'Final sign-off', 'select', { options: LEVEL, hideInTable: true }),
    f.date('submittedOn', 'Submitted on', { required: true }), f.date('stepSince', 'At this level since', { hideInForm: true, hideInTable: true }), f.date('decidedOn', 'Decided on', { hideInTable: true }), f.hidden('hoursTaken', 'Hours to decide'),
    f.calc('cosignBy', 'Also needs', 'text', { hideInTable: true }), f.sel('cosignStatus', 'Their answer', ['Waiting', 'Agreed', 'Declined'], { hideInForm: true, hideInTable: true }), f.hidden('chainDone', 'Chain signed off'),
    f.text('ask', 'Question from approver', { hideInForm: true, hideInTable: true }), f.area('answers', 'Form answers', { hideInTable: true, hint: 'One answer per line, e.g. "Supplier: Bharat Steels".' }), f.area('trail', 'Approval trail', { hideInForm: true }),
    f.sel('status', 'Decision', ['Pending', 'Sent back', 'Approved', 'Rejected'], { tabs: true, hideInForm: true }),
  ],
  compute: (r) => ({ finalLevel: routeFor(+r.amount || 0, r.type), cosignBy: r.status === 'Pending' || r.status === 'Sent back' || !r.status ? cosignFor(+r.amount || 0, r.type) : r.cosignBy || '', cosignStatus: r.cosignStatus || (cosignFor(+r.amount || 0, r.type) ? 'Waiting' : ''), level: r.level || 'L1 Manager', status: r.status || 'Pending', stepSince: r.stepSince || r.submittedOn }),
  seed: (r, get) => {
    const emp = get('employees'), awayFrom = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10) })(),
      nameOf = (id?: string) => emp.find((e) => e.id === id)?.name,
      // the sample director is away from yesterday (see the approvers list), so recent director steps were signed by the cover
      by = (lv: string, on = '') => { const n = nameOf(SEAT[lv]?.(emp)); if (lv === 'L2 Director' && on >= awayFrom) { const c = nameOf(headIn(emp, 'Sales')); return c && n ? ` by ${c}, covering for ${n}` : '' } return n ? ` by ${n}` : '' }
    const names: [string, string, number][] = [['Travel advance – Delhi trade fair', 'Expense', 28000], ['Casual leave – 3 days', 'Leave', 0], ['Purchase of 2 forklift batteries', 'Purchase Order', 184000], ['15% discount for Balaji Exports', 'Discount', 62000], ['Hire 2 machine operators', 'Hiring', 0], ['Courier vendor settlement', 'Payment', 47500], ['CNC tooling order', 'Purchase Order', 312000], ['Diwali bonus payout', 'Payment', 240000], ['Site visit expenses', 'Expense', 9400], ['Annual maintenance contract', 'Payment', 96000], ['Extra shift overtime', 'Expense', 36000], ['Sales commission – Q3', 'Payment', 128000], ['Sick leave – 2 days', 'Leave', 0], ['New ERP subscription', 'Purchase Order', 84000], ['Price override – Apex Metals', 'Discount', 24000], ['Warehouse racking', 'Purchase Order', 156000], ['Intern stipend', 'Payment', 18000], ['Customer gift hampers', 'Expense', 22000], ['Hire accountant', 'Hiring', 0], ['Packaging machine repair', 'Expense', 41000], ['Legal consultation fee', 'Payment', 35000], ['Earned leave – 5 days', 'Leave', 0]]
    return names.map(([title, type, amount], i) => {
      const status = i < 7 ? (i === 6 ? 'Sent back' : 'Pending') : r.pick(['Approved', 'Approved', 'Approved', 'Rejected'])
      const open = status === 'Pending' || status === 'Sent back'
      const sub = open ? r.day(-r.int(0, 4)) : r.day(-r.int(4, 170)), hrs = open ? undefined : r.int(2, 44)
      const dec = new Date(sub + 'T12:00:00'); dec.setDate(dec.getDate() + Math.floor((hrs ?? 0) / 24))
      const fin = routeFor(amount, type), chain = LEVEL.slice(0, lvIdx(fin) + 1)
      // open requests may already be part-way up the chain; each earlier level signed off a day apart
      const at = open ? r.int(0, Math.min(chain.length - 1, Math.max(0, -daysBetween(todayISO(), sub)))) : chain.length - 1
      const day = (n: number) => { const d = new Date(sub + 'T12:00:00'); d.setDate(d.getDate() + n); const x = d.toISOString().slice(0, 10); return x > todayISO() ? todayISO() : x }
      const lines = chain.slice(0, at).map((lv, k) => `${day(k)} · ${lv} approved${by(lv, day(k))}, sent to ${chain[k + 1]}`)
      if (!open) lines.push(`${dec.toISOString().slice(0, 10)} · ${chain[at]} ${status === 'Approved' ? `approved${by(chain[at], dec.toISOString().slice(0, 10))}, request closed` : `rejected${by(chain[at], dec.toISOString().slice(0, 10))}`}`)
      if (status === 'Sent back') lines.push(`${day(at)} · ${chain[at]} sent back${by(chain[at], day(at))}: Attach the second quote`)
      return { title, type, amount, requestedBy: id('employees', N.employees, r), level: chain[at], finalLevel: fin, submittedOn: sub, stepSince: day(at), decidedOn: open ? '' : dec.toISOString().slice(0, 10), hoursTaken: hrs, status, answers: open ? SAMPLE_ANSWERS[title] ?? '' : '', cosignBy: cosignFor(amount, type), cosignStatus: cosignFor(amount, type) ? (open ? (r.chance(0.4) ? 'Agreed' : 'Waiting') : status === 'Rejected' ? 'Declined' : 'Agreed') : '', ask: status === 'Sent back' ? 'Attach the second quote' : '', reason: open ? (type === 'Leave' ? 'Family function out of town' : type === 'Hiring' ? 'Second shift starts next month' : r.pick(['Needed before the month-end dispatch', 'Cheaper of the two quotes we got', 'Agreed with the customer last week', 'Old one failed during the night shift'])) : '', trail: [`${sub} · Raised, needs ${chain.join(' → ')}`, ...lines].join('\n') }
    })
  },
}

/** The owner's own approval limits, one row per request type: a simple, no-code way to set who signs off. */
const approvalRules: Entity = {
  key: 'approvalRules', label: 'Approval rule', plural: 'Approval rules', icon: 'branch', description: 'Your own limits for each kind of request: who signs off at what amount, and how long each level gets before it moves up.',
  titleField: 'type', subtitleField: 'minLevel', autoCode: { field: 'code', prefix: 'RUL-', pad: 2 }, perms: { manager: ['view'], staff: ['view'] },
  fields: [
    f.code('code', 'ID'), f.sel('type', 'Request type', TYPES, { required: true }), f.sel('minLevel', 'Always needs at least', LEVEL, { required: true, hint: 'e.g. every hire goes to the director, whatever the amount.' }),
    f.money('managerUpTo', 'Manager decides up to', { required: true }), f.money('directorUpTo', 'Director decides up to', { required: true, hint: 'Anything above this goes to the owner.' }),
    f.num('slaHours', 'Hours at each level', { required: true, hint: 'Undecided for this long? The request moves up a level.' }),
    f.sel('cosign', 'Also needs agreement from', ['Nobody', ...DEPTS], { hint: 'This department agrees alongside the chain, at the same time, e.g. Accounts on large payments.' }), f.money('cosignAbove', 'From this amount', { hideInTable: true }),
    f.calc('summary', 'Who signs off', 'text'),
  ],
  compute: (x) => {
    const r = (n: number) => (n >= 1e5 ? `₹${(n / 1e5).toLocaleString('en-IN', { maximumFractionDigits: 1 })} lakh` : `₹${Number(n || 0).toLocaleString('en-IN')}`)
    const from = lvIdx(x.minLevel || 'L1 Manager')
    const parts = [from === 0 && +x.managerUpTo > 0 ? `Manager up to ${r(+x.managerUpTo)}` : '', from <= 1 ? `Director up to ${r(+x.directorUpTo)}` : '', 'Owner above'].filter(Boolean)
    const co = x.cosign && x.cosign !== 'Nobody' ? `; ${x.cosign} also agrees${+x.cosignAbove ? ` from ${r(+x.cosignAbove)}` : ''}` : ''
    return { summary: (from === 2 ? 'Always the owner' : parts.join(', ')) + co }
  },
  seed: () => TYPES.map((type) => ({ type, ...DEFAULT_RULES[type], cosign: DEFAULT_RULES[type].cosign || 'Nobody', cosignAbove: DEFAULT_RULES[type].cosignAbove ?? 0 })),
}
/** The limits in force for every request type: the owner's own row where there is one, else the default. A new copy with no data still shows them. */
export const rulesInForce = () => TYPES.map((type) => {
  const own = getRows('approvalRules').find((x) => x.type === type)
  const x = own ?? { id: `default-${type}`, type, ...DEFAULT_RULES[type], cosign: DEFAULT_RULES[type].cosign || 'Nobody', cosignAbove: DEFAULT_RULES[type].cosignAbove ?? 0 }
  return { ...x, ...approvalRules.compute!(x as any), isDefault: !own } as Record<string, any>
})

/** The questions each kind of request asks, set by the owner without code. One question per line; a * at the start makes it required. */
export const DEFAULT_FORMS: Record<string, string> = {
  Expense: '*What was it for?\n*Paid to\nWho else was there?',
  Leave: '*From [date]\n*To [date]\nWho covers your work?',
  'Purchase Order': '*Supplier\n*Quotes compared (how many) [number]\nNeeded by [date]',
  Discount: '*Customer\n*Normal price [number]\nWhy this customer gets it',
  Hiring: '*Role\n*Monthly salary offered [number]\nReplacing someone? [Yes / No]',
  Payment: '*Paid to\n*Invoice or bill number\nDue on [date]',
}
/** One question on a request form. Stored as one line of plain text so the owner can also edit it by hand:
 *  "*Supplier" (required text), "Quantity [number]", "Needed by [date]", "Urgency [Low / Medium / High]" (pick one). */
export type FormQuestion = { q: string; required: boolean; kind: 'text' | 'number' | 'date' | 'choice'; options: string[] }
export function parseQuestion(line: string): FormQuestion {
  const t = line.trim(), required = t.startsWith('*'), body = t.replace(/^\*\s*/, '')
  const m = body.match(/^(.*?)\s*\[([^\]]*)\]\s*$/)
  if (!m) return { q: body, required, kind: 'text', options: [] }
  const tag = m[2].trim(), lower = tag.toLowerCase()
  if (lower === 'number' || lower === 'date') return { q: m[1].trim(), required, kind: lower, options: [] }
  const options = tag.split('/').map((x) => x.trim()).filter(Boolean)
  return options.length > 1 ? { q: m[1].trim(), required, kind: 'choice', options } : { q: body, required, kind: 'text', options: [] }
}
export const questionLine = (x: FormQuestion) => `${x.required ? '*' : ''}${x.q.trim()}${x.kind === 'number' || x.kind === 'date' ? ` [${x.kind}]` : x.kind === 'choice' && x.options.length > 1 ? ` [${x.options.join(' / ')}]` : ''}`
export const formText = (type: string) => String(getRows('requestForms').find((x) => x.type === type)?.questions ?? DEFAULT_FORMS[type] ?? '')
export const questionsFor = (type: string) => formText(type).split('\n').map((q) => q.trim()).filter(Boolean).map(parseQuestion)

const requestForms: Entity = {
  key: 'requestForms', label: 'Request form', plural: 'Request forms', icon: 'file', description: 'The questions each kind of request asks. Build them on the Build request forms page, or write one per line here: * in front makes it required, [number], [date] or [Low / High] at the end sets the answer.',
  titleField: 'type', subtitleField: 'count', autoCode: { field: 'code', prefix: 'FRM-', pad: 2 }, perms: { manager: ['view'], staff: ['view'] },
  fields: [
    f.code('code', 'ID'), f.sel('type', 'Request type', TYPES, { required: true }), f.area('questions', 'Questions, one per line', { required: true, hint: 'Put * in front to make it required. End with [number], [date] or choices like [Low / Medium / High], e.g. "*Urgency [Low / High]".' }),
    f.calc('count', 'Questions', 'text'),
  ],
  compute: (x) => { const qs = String(x.questions ?? '').split('\n').map((q) => q.trim()).filter(Boolean); return { count: `${qs.length} questions, ${qs.filter((q) => q.startsWith('*')).length} required` } },
  seed: () => TYPES.map((type) => ({ type, questions: DEFAULT_FORMS[type] })),
}

/** Who holds each approval level and who covers for them while they are away. */
const approvers: Entity = {
  key: 'approvers', label: 'Approver', plural: 'Approvers and cover', icon: 'users', description: 'Who decides at each level, and who decides for them while they are away. Requests go to the backup automatically, and the trail shows who signed.',
  titleField: 'level', subtitleField: 'person', autoCode: { field: 'code', prefix: 'APV-', pad: 2 }, perms: { staff: ['view'] },
  actions: [
    { label: 'Set away', icon: 'calendar', tone: 'blue', verb: 'set away', toast: 'Requests go to the backup while they are away',
      form: { title: (r) => `Set away: ${r.level.slice(3)}`, fields: [f.date('awayFrom', 'Away from', { required: true }), f.date('awayTo', 'Back on', { required: true }), f.ref('backup', 'Who decides meanwhile', 'employees', { required: true })], defaults: (r) => ({ awayFrom: todayISO(), awayTo: r.awayTo || todayISO(), backup: r.backup }), note: 'Nothing waits for them: requests at this level go to the backup until they are back.', submit: 'Set away',
        validate: (i, r) => (!i.awayFrom || !i.awayTo ? 'Pick both dates' : i.awayTo < i.awayFrom ? 'The return date is before the start' : !i.backup ? 'Pick a backup' : i.backup === r.person ? 'The backup has to be someone else' : null) },
      when: (r) => !isAway(r), patch: (_r, i) => ({ awayFrom: i.awayFrom, awayTo: i.awayTo, backup: i.backup }) },
    { label: 'Back now', icon: 'check', tone: 'green', verb: 'marked back', toast: 'Requests go back to them', when: (r) => isAway(r), patch: () => ({ awayFrom: '', awayTo: '' }) },
  ],
  fields: [
    f.code('code', 'ID'), f.sel('level', 'Level', LEVEL, { required: true }), f.ref('person', 'Decides', 'employees', { required: true }), f.ref('backup', 'Backup', 'employees', { hint: 'Decides while the person above is away.' }),
    f.date('awayFrom', 'Away from'), f.date('awayTo', 'Back on'), f.calc('cover', 'Today', 'select', { options: ['Here', 'Away, covered', 'Away, no cover'] }),
  ],
  compute: (a) => ({ cover: !isAway(a) ? 'Here' : a.backup ? 'Away, covered' : 'Away, no cover' }),
  seed: (r, get) => {
    const emp = get('employees'), pick = (d: string, k = 0) => emp.filter((e) => e.department === d)[k]?.id ?? emp[k]?.id
    return [
      { level: 'L1 Manager', person: pick('Operations'), backup: pick('HR') },
      { level: 'L2 Director', person: pick('Accounts'), backup: pick('Sales'), awayFrom: r.day(-1), awayTo: r.day(3) },
      { level: 'L3 Owner', person: pick('Sales'), backup: pick('Accounts') },
    ]
  },
}

export const delegation: ModuleDef = {
  id: 'delegation', name: 'Delegation System', short: 'Delegation', icon: 'tasks', accent: "#3B3FA0", homeLabel: "Decision desk", quote: "Approvals sit on someone's desk for days and nobody knows whose turn it is.", proof: [{ big: "24 hrs", label: "approvals, down from 3–5 days" }, { big: "15–20 hrs", label: "saved every month" }],
  tagline: 'Stop approval bottlenecks. Delegate tasks, route multi-level approvals and keep a complete audit trail.',
  problem: 'Approval bottlenecks blocking business operations', results: 'Reduce approval time from 3–5 days → 24 hours | Save 15–20 hrs/month',
  features: ['Step-by-step approvals by amount, each level kept in the trail', 'Set your own limits for each kind of request', 'Two sign-offs at once: Accounts agrees while the chain decides', 'Your own request forms: the questions each request asks, no code', 'Morning list for each approver on WhatsApp, with notes on every request', 'Steps inside each task, with progress that follows the ticks', 'Form builder: drag questions into order, pick text, number, date or a pick list', 'Approver away? Their backup decides, and the trail says so', 'Approve, send back or reject from a WhatsApp or email link', 'Undecided too long? It moves up a level', 'Send back with a question instead of rejecting', 'Daily, weekly and monthly checklists', 'Weekly on-time score for every person', 'WhatsApp nudges you preview before sending', 'Complete audit trail and role-based access'],
  entities: [delegations, checklists, approvals, approvalRules, requestForms, approvers, employees],
  alerts: delegationAlerts,
  dashboard: [
    { type: 'kpi', label: 'Pending approvals', entity: 'approvals', agg: 'count', where: (r) => r.status === 'Pending', icon: 'shield', tone: 'amber', hint: 'Waiting on a decision' },
    { type: 'kpi', label: 'Overdue tasks', entity: 'delegations', agg: 'count', where: (r) => r.timing === 'Overdue', icon: 'alert', tone: 'red', hint: 'Past due date' },
    { type: 'kpi', label: 'Avg. approval time (hrs)', entity: 'approvals', agg: 'avg', field: 'hoursTaken', where: (r) => r.status !== 'Pending', icon: 'clock', tone: 'blue', hint: 'Target: under 24 hrs' },
    { type: 'kpi', label: 'Tasks completed', entity: 'delegations', agg: 'count', where: (r) => r.status === 'Completed', icon: 'check', tone: 'green', hint: 'Closed out this cycle' },
    { type: 'chart', kind: 'area', title: 'Approval requests over time', subtitle: 'Last 6 months', entity: 'approvals', by: 'submittedOn', bucket: 'month', agg: 'count', span: 8 },
    { type: 'chart', kind: 'pie', title: 'Decisions', entity: 'approvals', by: 'status', agg: 'count', span: 4 },
    { type: 'list', title: 'Waiting for your approval', entity: 'approvals', where: (r) => r.status === 'Pending', primary: 'title', secondary: 'requestedBy', value: 'amount', badge: 'level', span: 6, limit: 5 },
    { type: 'chart', kind: 'hbar', title: 'Average hours to decide, by type', entity: 'approvals', by: 'type', agg: 'avg', field: 'hoursTaken', where: (r) => !!r.hoursTaken, span: 6 },
    { type: 'chart', kind: 'hbar', title: 'Open tasks by department', entity: 'delegations', by: 'department', agg: 'count', where: (r) => r.timing !== 'Done', span: 6 },
  ],
}

/** What needs the owner now: decisions past the 48-hour limit, work past due, checklists not done. */
export function delegationAlerts(): Alert[] {
  const today = todayISO(), name = (id: string) => String(getRows('employees').find((e) => e.id === id)?.name ?? 'Someone')
  const out: Alert[] = []
  getRows('approvals').filter((r) => r.status === 'Pending' && r.chainDone !== 'Yes').forEach((r) => {
    const hrs = stepHours(r)
    if (hrs >= slaOf(r)) out.push({ id: `apr-sla-${r.id}-${r.level}`, level: 'critical', title: `Decision overdue: ${r.title}`, detail: `with ${r.level.slice(3)} for ${hrs >= 48 ? `${Math.round(hrs / 24)} days` : `${hrs} hours`}, limit ${slaOf(r)} hours`, due: r.submittedOn, nudge: toEmployee(deciderFor(r.level)?.acting, `Approval overdue: ${r.title}`, `"${r.title}"${+r.amount ? ` for ₹${Number(r.amount).toLocaleString('en-IN')}` : ''} has waited ${hrs >= 48 ? `${Math.round(hrs / 24)} days` : `${hrs} hours`} for your decision, past the ${slaOf(r)}-hour limit. Please approve, send back or reject it now.`, r.title), to: '/m/delegation/e/approvals', module: 'Delegation' })
    else if (+r.amount >= 100000) out.push({ id: `apr-big-${r.id}`, level: 'warn', title: `Large request waiting: ${r.title}`, detail: `₹${Number(r.amount).toLocaleString('en-IN')}`, due: r.submittedOn, to: '/m/delegation/e/approvals', module: 'Delegation' })
  })
  getRows('delegations').filter((t) => !['Completed', 'Approved', 'Rejected'].includes(t.status) && t.dueDate && t.dueDate < today).forEach((t) => {
    const late = daysBetween(t.dueDate, today)
    out.push({ id: `task-late-${t.id}`, level: late > 7 ? 'critical' : 'warn', title: `${t.title} is ${late} days late`, detail: name(t.assignedTo), due: t.dueDate, nudge: taskNudge(t.assignedTo, t.title, t.dueDate), to: '/m/delegation/e/delegations', module: 'Delegation' })
  })
  getRows('approvers').filter((a) => isAway(a, today)).forEach((a) => {
    const waiting = getRows('approvals').filter((r) => r.status === 'Pending' && r.level === a.level).length
    if (!a.backup) { if (waiting) out.push({ id: `cover-none-${a.id}-${today}`, level: 'critical', title: `Nobody can decide ${waiting} ${waiting === 1 ? 'request' : 'requests'}`, detail: `${name(a.person)} (${a.level.slice(3)}) is away until ${fmtDate(a.awayTo)} with no backup`, to: '/m/delegation/e/approvers', module: 'Delegation' }) }
    else out.push({ id: `cover-${a.id}-${a.awayTo}`, level: 'info', title: `${name(a.backup)} is deciding for ${name(a.person)}`, detail: `${a.level.slice(3)} requests until ${fmtDate(a.awayTo)}${waiting ? `, ${waiting} waiting now` : ''}`, to: '/m/delegation/e/approvers', module: 'Delegation' })
  })
  getRows('approvals').filter((r) => r.status === 'Pending' && r.chainDone === 'Yes' && r.cosignStatus !== 'Agreed').forEach((r) => out.push({ id: `cosign-${r.id}`, level: 'warn', title: `Only ${r.cosignBy} left: ${r.title}`, detail: 'The approval chain has signed off', due: r.submittedOn, to: '/m/delegation/p/decide?r=' + r.id, module: 'Delegation' }))
  const back = getRows('approvals').filter((r) => r.status === 'Sent back')
  if (back.length) out.push({ id: `apr-back-${back.length}-${today}`, level: 'info', title: `${back.length} ${back.length === 1 ? 'request is' : 'requests are'} waiting for the requester's answer`, to: '/m/delegation/e/approvals', module: 'Delegation' })
  const due = getRows('checklists').filter((c) => checklistState(c) === 'Due')
  if (due.length) out.push({ id: `chk-due-${today}`, level: 'info', title: `${due.length} checklist ${due.length === 1 ? 'item is' : 'items are'} due today`, to: '/m/delegation/e/checklists', module: 'Delegation' })
  return out
}

// Steps sit on the task without touching its main field list, so other work on that list merges cleanly.
delegations.fields.splice(delegations.fields.findIndex((x) => x.key === 'doneNote'), 0,
  f.area('steps', 'Steps', { hideInTable: true, hint: 'One step per line. Start a line with [x] when it is done; progress follows the ticks.' }), f.calc('stepsDone', 'Steps done', 'text', { hideInTable: true }))
const baseTaskCompute = delegations.compute
delegations.compute = (t, ...rest) => ({ ...(baseTaskCompute ? (baseTaskCompute as any)(t, ...rest) : {}), ...stepProgress(t) })

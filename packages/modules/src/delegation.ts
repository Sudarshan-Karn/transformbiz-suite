import type { Entity, ModuleDef } from '@tb/core'
import { daysBetween, todayISO } from '@tb/core'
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
    { label: 'Mark complete', icon: 'check', tone: 'green', when: (r) => ['In Progress', 'Awaiting Approval', 'Approved'].includes(r.status), patch: () => ({ status: 'Completed', progress: 100 }) },
  ],
  fields: [
    f.code('code', 'ID'), f.text('title', 'Task', { required: true }), f.ref('assignedTo', 'Assigned to', 'employees', { required: true }), f.ref('assignedBy', 'Assigned by', 'employees', { hideInTable: true }),
    f.sel('department', 'Department', DEPTS, { filter: true }), f.sel('priority', 'Priority', ['Low', 'Medium', 'High', 'Urgent'], { filter: true, required: true }),
    f.date('dueDate', 'Due date', { required: true }), f.sel('level', 'Approval level', LEVEL, { hideInTable: true }), f.pct('progress', 'Progress'),
    f.sel('status', 'Status', STATUS, { tabs: true, required: true }), f.calc('timing', 'Timing', 'select', { options: ['On Time', 'Overdue', 'Done'] }),
  ],
  compute: (t) => ({ timing: ['Completed', 'Approved', 'Rejected'].includes(t.status) ? 'Done' : t.dueDate && daysBetween(t.dueDate, todayISO()) > 0 ? 'Overdue' : 'On Time' }),
  seed: (r, get) => TASKS.map((title, i) => {
    const status = r.pick(STATUS); const done = status === 'Completed' || status === 'Approved'
    const to = id('employees', N.employees, r), dept = get('employees').find((e) => e.id === to)?.department ?? DEPTS[i % 6]
    return { title, assignedTo: to, assignedBy: `employees-${(i % 3) + 1}`, department: dept, priority: r.pick(['Low', 'Medium', 'Medium', 'High', 'Urgent']), dueDate: r.dayBetween(done ? -20 : -6, 18), level: r.pick(LEVEL), progress: done ? 100 : status === 'Pending' ? 0 : r.int(15, 85), status }
  }),
}

/** Hours a decision took, counted in whole days since the request (same-day decisions count as 2 hours). */
const hoursSince = (d: string) => { const n = daysBetween(d, todayISO()); return n <= 0 ? 2 : n * 24 }
const approvals: Entity = {
  key: 'approvals', label: 'Approval request', plural: 'Approvals', icon: 'shield', description: 'Multi-level approvals with a complete audit trail. Managers approve — staff can only raise requests.',
  titleField: 'title', subtitleField: 'requestedBy', autoCode: { field: 'code', prefix: 'APR-', pad: 3 }, defaultSort: { key: 'submittedOn', dir: 'desc' },
  actions: [
    { label: 'Approve', icon: 'check', tone: 'green', verb: 'approved', toast: 'Approved and logged in the audit trail', when: (r) => r.status === 'Pending', patch: (r) => ({ status: 'Approved', decidedOn: todayISO(), hoursTaken: hoursSince(r.submittedOn) }) },
    { label: 'Reject', icon: 'flag', tone: 'red', verb: 'rejected', toast: 'Rejected and logged in the audit trail', when: (r) => r.status === 'Pending', patch: (r) => ({ status: 'Rejected', decidedOn: todayISO(), hoursTaken: hoursSince(r.submittedOn) }) },
  ],
  perms: { staff: ['view', 'create'] },
  fields: [
    f.code('code', 'ID'), f.text('title', 'Request', { required: true }), f.sel('type', 'Type', ['Expense', 'Leave', 'Purchase Order', 'Discount', 'Hiring', 'Payment'], { filter: true, required: true }),
    f.ref('requestedBy', 'Requested by', 'employees', { required: true }), f.money('amount', 'Amount'), f.sel('level', 'Approval level', LEVEL, { required: true }),
    f.date('submittedOn', 'Submitted on', { required: true }), f.date('decidedOn', 'Decided on', { hideInTable: true }), f.hidden('hoursTaken', 'Hours to decide'),
    f.sel('status', 'Decision', ['Pending', 'Approved', 'Rejected'], { tabs: true, required: true }),
  ],
  seed: (r) => {
    const names: [string, string, number][] = [['Travel advance – Delhi trade fair', 'Expense', 28000], ['Casual leave – 3 days', 'Leave', 0], ['Purchase of 2 forklift batteries', 'Purchase Order', 184000], ['15% discount for Balaji Exports', 'Discount', 62000], ['Hire 2 machine operators', 'Hiring', 0], ['Courier vendor settlement', 'Payment', 47500], ['CNC tooling order', 'Purchase Order', 312000], ['Diwali bonus payout', 'Payment', 240000], ['Site visit expenses', 'Expense', 9400], ['Annual maintenance contract', 'Payment', 96000], ['Extra shift overtime', 'Expense', 36000], ['Sales commission – Q3', 'Payment', 128000], ['Sick leave – 2 days', 'Leave', 0], ['New ERP subscription', 'Purchase Order', 84000], ['Price override – Apex Metals', 'Discount', 24000], ['Warehouse racking', 'Purchase Order', 156000], ['Intern stipend', 'Payment', 18000], ['Customer gift hampers', 'Expense', 22000], ['Hire accountant', 'Hiring', 0], ['Packaging machine repair', 'Expense', 41000], ['Legal consultation fee', 'Payment', 35000], ['Earned leave – 5 days', 'Leave', 0]]
    return names.map(([title, type, amount], i) => {
      const status = i < 7 ? 'Pending' : r.pick(['Approved', 'Approved', 'Approved', 'Rejected'])
      const sub = status === 'Pending' ? r.day(-r.int(0, 4)) : r.day(-r.int(4, 170)), hrs = status === 'Pending' ? undefined : r.int(2, 44)
      const dec = new Date(sub + 'T12:00:00'); dec.setDate(dec.getDate() + Math.floor((hrs ?? 0) / 24))
      return { title, type, amount, requestedBy: id('employees', N.employees, r), level: amount > 150000 ? 'L3 Owner' : amount > 40000 ? 'L2 Director' : 'L1 Manager', submittedOn: sub, decidedOn: status === 'Pending' ? '' : dec.toISOString().slice(0, 10), hoursTaken: hrs, status }
    })
  },
}

export const delegation: ModuleDef = {
  id: 'delegation', name: 'Delegation System', short: 'Delegation', icon: 'tasks', accent: "#3B3FA0", homeLabel: "Decision desk", quote: "Approvals sit on someone's desk for days and nobody knows whose turn it is.", proof: [{ big: "24 hrs", label: "approvals, down from 3–5 days" }, { big: "15–20 hrs", label: "saved every month" }],
  tagline: 'Stop approval bottlenecks. Delegate tasks, route multi-level approvals and keep a complete audit trail.',
  problem: 'Approval bottlenecks blocking business operations', results: 'Reduce approval time from 3–5 days → 24 hours | Save 15–20 hrs/month',
  features: ['Multi-level approval workflows', 'Task board with due-date tracking', 'Complete audit trail', 'Role-based access control'],
  entities: [delegations, approvals, employees],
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

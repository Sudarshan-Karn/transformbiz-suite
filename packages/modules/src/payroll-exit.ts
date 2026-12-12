// HR Payroll: people leaving (full and final settlement) and expense claims paid with salary.
import type { Entity, Row } from '@tb/core'
import { getRows, patchRow, todayISO, daysBetween } from '@tb/core'
import { f, A } from './h'
import { leaveBalance, recovered } from './payroll-tax'
import { addDays } from './payroll-time'
import { ptFor } from './payroll-policy'
import { toEmployee } from './nudge'

const basicOf = (salary: number) => Math.round((+salary || 0) * 0.5 / 100) * 100
/** Two working days after the last day (Sundays skipped): when the Code on Wages wants the final dues paid. */
export function dueBy(lastDay: string) { let d = lastDay, n = 0; while (n < 2) { d = addDays(d, 1); if (new Date(d + 'T12:00:00').getDay() !== 0) n++ } return d }

export type FnfLine = { label: string; amount: number; kind: 'pay' | 'less'; note?: string }
/** Full and final settlement for one exit: salary to the last day, leave encashment and gratuity, less PF, PT, notice shortfall and open advances. */
export function settlement(x: Row) {
  const e = getRows('employees').find((r) => r.id === x.employee)
  const full = +e?.salary || 0, basic = basicOf(full), last = String(x.lastDay || todayISO()), join = String(e?.joinDate || last)
  const years = Math.max(0, daysBetween(join, last) / 365.25), whole = Math.floor(years) + (years % 1 >= 0.5 ? 1 : 0)
  const gratuity = years >= 5 ? Math.min(2000000, Math.round((15 / 26) * basic * whole)) : 0
  const elb = leaveBalance(String(x.employee), last.slice(0, 4)).find((b) => b.type === 'Earned'), el = elb && elb.policy.encash === 'Yes' ? elb.left : 0
  const encash = Math.round((basic / 26) * el)
  const paidDays = Math.min(30, +last.slice(8, 10)), salary = Math.round((full / 30) * paidDays)
  const served = x.resignDate ? Math.max(0, daysBetween(String(x.resignDate), last)) : +x.noticeDays || 0
  const shortDays = Math.max(0, (+x.noticeDays || 0) - served), notice = x.noticeShort === 'Waive' ? 0 : Math.round((full / 30) * shortDays)
  const advances = getRows('loans').filter((l) => l.employee === x.employee && l.status !== 'Closed').reduce((a, l) => a + Math.max(0, (+l.amount || 0) - recovered(l)), 0)
  const pf = Math.round(Math.min(Math.round(basic * paidDays / 30), 15000) * 0.12), pt = ptFor(salary, last)
  const lines: FnfLine[] = [
    { label: `Salary for ${paidDays} ${paidDays === 1 ? 'day' : 'days'} of the last month`, amount: salary, kind: 'pay' },
    { label: `Earned leave encashed, ${el} ${el === 1 ? 'day' : 'days'}`, amount: encash, kind: 'pay', note: 'Basic ÷ 26 per day' },
    { label: years >= 5 ? `Gratuity, ${whole} years` : 'Gratuity', amount: gratuity, kind: 'pay', note: years >= 5 ? '15 days’ basic per year of service, ÷ 26' : `Not due: ${years.toFixed(1)} years of service, 5 needed` },
    { label: 'Provident fund (12%)', amount: pf, kind: 'less' }, { label: 'Professional tax', amount: pt, kind: 'less' },
    { label: shortDays ? `Notice not served, ${shortDays} days${x.noticeShort === 'Waive' ? ' (waived)' : ''}` : 'Notice period served in full', amount: notice, kind: 'less' },
    { label: 'Advances still open', amount: advances, kind: 'less' },
  ]
  const pay = lines.filter((l) => l.kind === 'pay').reduce((a, l) => a + l.amount, 0), less = lines.filter((l) => l.kind === 'less').reduce((a, l) => a + l.amount, 0)
  return { e, years, whole, gratuity, encash, salary, notice, advances, shortDays, lines, pay, less, net: pay - less, due: dueBy(last) }
}

export const exits: Entity = {
  key: 'exits', label: 'Exit', plural: 'Exits & Settlement', icon: 'send', seedAfter: ['employees', 'loans', 'leaves', 'payroll'], hideFrom: ['staff', 'viewer'], printable: true,
  nudge: (r) => toEmployee(r.employee, `Your full and final settlement ${r.code}`, `About your full and final settlement${r.lastDay ? ` after your last day on ${r.lastDay}` : ''}: it is ${String(r.status || 'in progress').toLowerCase()}. Please complete your handover and return company assets, so we can settle it on time.`, r.code),
  description: 'Full and final settlement for people leaving: salary to the last day, leave encashment and gratuity, less notice shortfall and open advances. Prints the settlement with a relieving and experience letter.',
  titleField: 'code', subtitleField: 'employee', autoCode: { field: 'code', prefix: 'FNF-', pad: 3 }, defaultSort: { key: 'lastDay', dir: 'asc' },
  actions: [{ label: 'Mark settled', icon: 'check', tone: 'green', verb: 'settled', when: (r) => r.status === 'Ready to settle', patch: () => ({ status: 'Settled', settledOn: todayISO() }) }],
  fields: [f.code('code', 'ID'), f.ref('employee', 'Employee', 'employees', { required: true }), f.sel('reason', 'Reason', ['Resigned', 'Retired', 'Contract ended', 'Terminated'], { filter: true, required: true }),
    f.date('resignDate', 'Notice given on', { required: true }), f.date('lastDay', 'Last working day', { required: true }), f.num('noticeDays', 'Notice period (days)', { hideInTable: true }),
    f.sel('noticeShort', 'Notice shortfall', ['Recover', 'Waive'], { hideInTable: true, hint: 'Recover a day’s pay for each day of notice not served, or waive it' }),
    f.calc('gratuity', 'Gratuity', 'money', { hideInTable: true }), f.calc('encash', 'Leave encashed', 'money', { hideInTable: true }), f.calc('net', 'Final settlement', 'money'), f.calc('dueBy', 'Pay by', 'date'),
    f.hidden('settledOn', 'Settled on', 'date'), f.sel('status', 'Status', ['Serving notice', 'Ready to settle', 'Settled'], { tabs: true })],
  compute: (x) => { const s = settlement(x); return { gratuity: s.gratuity, encash: s.encash, net: s.net, dueBy: s.due, status: x.status === 'Settled' ? 'Settled' : String(x.lastDay) > todayISO() ? 'Serving notice' : 'Ready to settle' } },
  afterWrite: (x) => { if (x.status === 'Settled') { const e = getRows('employees').find((r) => r.id === x.employee); if (e && e.status !== 'Resigned') patchRow('employees', e.id, { status: 'Resigned' }) } },
  stats: [{ label: 'Leaving', agg: 'count', where: (r) => r.status !== 'Settled' }, { label: 'To settle', agg: 'sum', field: 'net', format: 'money', where: (r) => r.status !== 'Settled' }],
  seed: () => [{ employee: 'employees-8', reason: 'Resigned', resignDate: addDays(todayISO(), -20), lastDay: addDays(todayISO(), 10), noticeDays: 30, noticeShort: 'Recover', status: 'Serving notice' }],
}

/* ---------------- expense claims ---------------- */
export const CLAIM_TYPES = ['Travel', 'Fuel', 'Food', 'Phone', 'Medical', 'Other']
/** Approved claims not yet paid, up to a pay date: added to that payslip's net pay (not to gross, so no PF, ESI or TDS). */
export const reimbDue = (emp: string, payDate: string) => getRows('claims').filter((c) => c.employee === emp && c.status === 'Approved' && String(c.date) <= String(payDate)).reduce((a, c) => a + (+c.amount || 0), 0)
export const payClaims = (emp: string, payDate: string) => getRows('claims').filter((c) => c.employee === emp && c.status === 'Approved' && String(c.date) <= String(payDate)).forEach((c) => patchRow('claims', c.id, { status: 'Paid', paidOn: payDate }))

export const claims: Entity = {
  key: 'claims', label: 'Expense claim', plural: 'Expense Claims', icon: 'receipt', seedAfter: ['employees'], perms: { staff: ['view', 'create'] },
  nudge: (r) => toEmployee(r.employee, `Your expense claim ${r.code}`, `About your expense claim ${r.code}${r.amount ? ` for ₹${Number(r.amount).toLocaleString('en-IN')}` : ''}: it is ${String(r.status || 'submitted').toLowerCase()}.${r.status === 'Submitted' ? ' Please send the bill or receipt if you have not attached it.' : ''}`, r.code),
  description: 'Staff claim travel, fuel, food and other expenses from their own login. Approved claims are paid with the next salary, outside PF, ESI and TDS.',
  titleField: 'code', subtitleField: 'employee', autoCode: { field: 'code', prefix: 'CLM-', pad: 3 }, defaultSort: { key: 'date', dir: 'desc' },
  actions: [
    { label: 'Approve', icon: 'check', tone: 'green', verb: 'approved', when: (r) => r.status === 'Submitted', patch: () => ({ status: 'Approved' }) },
    { label: 'Reject', icon: 'flag', tone: 'red', verb: 'rejected', when: (r) => r.status === 'Submitted', patch: () => ({ status: 'Rejected' }) },
  ],
  fields: [f.code('code', 'ID'), f.ref('employee', 'Employee', 'employees', { required: true }), f.date('date', 'Spent on', { required: true }), f.sel('type', 'Type', CLAIM_TYPES, { filter: true, required: true }),
    f.money('amount', 'Amount', { required: true }), f.text('note', 'What for', { required: true }), f.hidden('paidOn', 'Paid on', 'date'), f.sel('status', 'Status', ['Submitted', 'Approved', 'Rejected', 'Paid'], { tabs: true })],
  stats: [{ label: 'To approve', agg: 'count', where: (r) => r.status === 'Submitted' }, { label: 'Approved, unpaid', agg: 'sum', field: 'amount', format: 'money', where: (r) => r.status === 'Approved' }],
  seed: (r) => A(10).map((i) => {
    const ago = [44, 38, 33, 25, 18, 12, 9, 6, 4, 2][i], type = r.pick(CLAIM_TYPES.slice(0, 4))
    const note = { Travel: 'Client visit, train and auto', Fuel: 'Fuel for site visits', Food: 'Team lunch with a customer', Phone: 'Mobile bill, work share' }[type as 'Travel']
    return { employee: `employees-${[2, 7, 3, 11, 2, 5, 7, 3, 1, 11][i]}`, date: r.day(-ago), type, amount: r.money(400, 4500, 50), note, status: ago > 30 ? 'Paid' : ago > 8 ? (i === 4 ? 'Rejected' : 'Approved') : 'Submitted' }
  }),
}

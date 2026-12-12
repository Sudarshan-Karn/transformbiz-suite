// HR Payroll: salary revisions (appraisals, promotions) with arrears paid on the next payslip.
import type { Entity, Row } from '@tb/core'
import { getRows, patchRow, todayISO } from '@tb/core'
import { f } from './h'
import { addDays } from './payroll-time'

/** Same split as payroll's structureFromSalary: basic half of CTC, HRA 40% of basic, the rest allowances. */
const struct = (salary: number) => { const basic = Math.round((+salary || 0) * 0.5 / 100) * 100, hra = Math.round(basic * 0.4 / 100) * 100; return { basic, hra, allowances: Math.max(0, Math.round(((+salary || 0) - basic - hra) / 100) * 100) } }

/** What a revision owes for months already paid at the old salary: the difference for each paid payslip from the effective month, pro rata to the days paid, and the extra PF base (capped at ₹15,000 a month). */
export function arrearsFor(x: Row) {
  const from = String(x.effectiveFrom || todayISO()).slice(0, 7), oldS = +x.oldSalary || 0, newS = +x.newSalary || 0
  const months = getRows('payroll').filter((p) => p.employee === x.employee && p.status !== 'Draft' && String(p.payDate).slice(0, 7) >= from && !(+p.arrears > 0 && p.arrearsRef === x.id))
  let amount = 0, pfBase = 0
  months.forEach((p) => {
    const fac = (30 - Math.min(30, +p.lopDays || 0)) / 30
    amount += Math.round((newS - oldS) * fac)
    pfBase += Math.max(0, Math.min(Math.round(struct(newS).basic * fac), 15000) - Math.min(Math.round(struct(oldS).basic * fac), 15000))
  })
  return { amount: Math.max(0, amount), pfBase, months: months.length }
}

/** Put a revision into effect: the new salary on the employee, the new structure and the arrears on their draft payslips. Runs once (stops when the salary already matches). */
function apply(x: Row) {
  const e = getRows('employees').find((r) => r.id === x.employee)
  if (!e || +e.salary === +x.newSalary) return
  const a = arrearsFor(x)
  patchRow('employees', e.id, { salary: +x.newSalary })
  const drafts = getRows('payroll').filter((p) => p.employee === x.employee && p.status === 'Draft')
  drafts.forEach((p, i) => patchRow('payroll', p.id, { ...struct(+x.newSalary), ...(i === 0 ? { arrears: a.amount, arrearsPf: a.pfBase, arrearsRef: x.id } : {}) }))
}

export const revisions: Entity = {
  key: 'revisions', label: 'Salary revision', plural: 'Salary Revisions', icon: 'trend', seedAfter: ['employees', 'payroll'], hideFrom: ['staff', 'viewer'], printable: true,
  description: 'Appraisals and promotions. Approving a revision updates the salary, rebuilds draft payslips on the new structure and pays arrears for months already paid since it took effect. Prints a revision letter.',
  titleField: 'code', subtitleField: 'employee', autoCode: { field: 'code', prefix: 'REV-', pad: 3 }, defaultSort: { key: 'effectiveFrom', dir: 'desc' },
  actions: [
    { label: 'Approve and apply', icon: 'check', tone: 'green', verb: 'approved', when: (r) => r.status === 'Proposed', patch: () => ({ status: 'Applied', appliedOn: todayISO() }) },
    { label: 'Reject', icon: 'flag', tone: 'red', verb: 'rejected', when: (r) => r.status === 'Proposed', patch: () => ({ status: 'Rejected' }) },
  ],
  fields: [f.code('code', 'ID'), f.ref('employee', 'Employee', 'employees', { required: true }), f.sel('reason', 'Reason', ['Annual appraisal', 'Promotion', 'Market correction'], { filter: true, required: true }),
    f.date('effectiveFrom', 'Effective from', { required: true, hint: 'Can be in the past: months already paid get arrears on the next payslip' }),
    f.money('oldSalary', 'Current monthly CTC', { hint: 'Filled from the employee record' }), f.money('newSalary', 'New monthly CTC', { required: true }), f.text('newDesignation', 'New designation', { hideInTable: true, hint: 'For a promotion; leave blank to keep the current one' }),
    f.calc('increase', 'Increase %', 'number'), f.calc('arrears', 'Arrears', 'money'), f.hidden('appliedOn', 'Applied on', 'date'), f.sel('status', 'Status', ['Proposed', 'Applied', 'Rejected'], { tabs: true })],
  compute: (x) => {
    const e = getRows('employees').find((r) => r.id === x.employee)
    const oldSalary = +x.oldSalary || (x.status === 'Applied' ? 0 : +e?.salary || 0)
    const increase = oldSalary ? Math.round(((+x.newSalary - oldSalary) / oldSalary) * 1000) / 10 : 0
    const arrears = x.status === 'Proposed' || x.arrears == null ? (x.status === 'Rejected' ? 0 : arrearsFor({ ...x, oldSalary }).amount) : x.status === 'Rejected' ? 0 : +x.arrears || 0
    return { oldSalary, increase, arrears }
  },
  afterWrite: (x) => {
    if (x.status !== 'Applied') return
    apply(x)
    if (x.newDesignation) { const e = getRows('employees').find((r) => r.id === x.employee); if (e && e.designation !== x.newDesignation) patchRow('employees', e.id, { designation: x.newDesignation }) }
  },
  stats: [{ label: 'Waiting', agg: 'count', where: (r) => r.status === 'Proposed' }, { label: 'Arrears to pay', agg: 'sum', field: 'arrears', format: 'money', where: (r) => r.status === 'Proposed' }],
  seed: (_r, get) => {
    const e = get('employees'), first = (d: string) => d.slice(0, 8) + '01', two = first(addDays(todayISO().slice(0, 8) + '01', -45))
    const sal = (id: string) => +(e.find((x) => x.id === id)?.salary ?? 0)
    return [
      { employee: 'employees-4', reason: 'Annual appraisal', effectiveFrom: two, oldSalary: sal('employees-4'), newSalary: Math.round(sal('employees-4') * 1.12 / 500) * 500, status: 'Proposed' },
      { employee: 'employees-6', reason: 'Promotion', effectiveFrom: first(todayISO()), oldSalary: sal('employees-6'), newSalary: Math.round(sal('employees-6') * 1.2 / 500) * 500, newDesignation: 'Senior ' + String(e.find((x) => x.id === 'employees-6')?.designation ?? '').replace(/^Senior /, ''), status: 'Proposed' },
    ]
  },
}

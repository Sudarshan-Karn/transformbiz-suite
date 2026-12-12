import type { Entity, ModuleDef, Row, Alert } from '@tb/core'
import { daysBetween, todayISO, getRows, patchRow } from '@tb/core'
import { f, N, A } from './h'
import { employees } from './common'
import { pfEcr } from './filings'
import { bankFile, esiFile, registerFile } from './payroll-files'
import { CUR_FY, fyOf, monthlyTds, structureOf, bothRegimes, recovered, advanceDue } from './payroll-tax'
import { exits, claims, reimbDue, payClaims } from './payroll-exit'
import { revisions } from './payroll-revise'
import { leavepolicy, lwfFor, lwfDue, payState, ptFor } from './payroll-policy'
import { shifts, roster, holidays, shiftOf, shiftByCode, holidayOn, dayTime, toMin, hhmm, OFF, otFrom, otPayFor, latesIn, lateCut } from './payroll-time'
import { toEmployee } from './nudge'

const attendance: Entity = {
  key: 'attendance', label: 'Attendance', plural: 'Attendance', icon: 'calendar', seedAfter: ['employees', 'shifts', 'roster', 'holidays'],
  description: 'Daily attendance from the fingerprint machine or marked by hand. Late marks and overtime are worked out from each person’s shift; overtime is paid once approved.',
  titleField: 'employee', subtitleField: 'date', defaultSort: { key: 'date', dir: 'desc' },
  actions: [
    { label: 'Approve overtime', icon: 'check', tone: 'green', verb: 'approved overtime for', when: (r) => r.otStatus === 'Pending', patch: () => ({ otStatus: 'Approved' }) },
    { label: 'Reject overtime', icon: 'flag', tone: 'red', verb: 'rejected overtime for', when: (r) => r.otStatus === 'Pending', patch: () => ({ otStatus: 'Rejected' }) },
  ],
  fields: [f.date('date', 'Date', { required: true }), f.ref('employee', 'Employee', 'employees', { required: true }), f.sel('status', 'Status', ['Present', 'Absent', 'Half Day', 'Leave', 'WFH', 'Week off', 'Holiday'], { tabs: true, required: true }),
    f.text('checkIn', 'Check-in', { hint: '24-hour, e.g. 09:28' }), f.text('checkOut', 'Check-out', { hint: '24-hour, e.g. 18:45' }), f.calc('shift', 'Shift', 'text', { hideInTable: true }), f.calc('hours', 'Hours worked'),
    f.calc('lateMins', 'Late (min)'), f.calc('earlyMins', 'Left early (min)', 'number', { hideInTable: true }), f.calc('otHours', 'Overtime (h)'), f.sel('otStatus', 'Overtime approval', ['', 'Pending', 'Approved', 'Rejected'], { hideInTable: true, filter: true }),
    f.sel('source', 'Source', ['Device', 'Manual', 'Self'], { hideInTable: true, filter: true }), f.text('geo', 'Checked in from', { hideInTable: true, hint: 'Filled when staff check in from their phone: distance from the office' })],
  compute: (a) => {
    const code = shiftOf(a.employee, a.date), on = ['Present', 'WFH', 'Half Day'].includes(a.status)
    const t = on ? dayTime(a.checkIn, a.checkOut, code, a.date) : { worked: 0, lateMins: 0, earlyMins: 0, otHours: 0 }
    return { shift: shiftByCode(code)?.name ?? (code === OFF ? 'Week off' : code), hours: Math.round(t.worked / 6) / 10, lateMins: a.status === 'Half Day' ? 0 : t.lateMins, earlyMins: a.status === 'Half Day' ? 0 : t.earlyMins, otHours: t.otHours, otStatus: t.otHours > 0 ? (a.otStatus || 'Pending') : '' }
  },
  seed: (r) => A(14).flatMap((d) => A(N.employees).map((e) => {
    const date = r.day(-d), emp = `employees-${e + 1}`, code = shiftOf(emp, date), s = shiftByCode(code)
    let st = r.pick(['Present', 'Present', 'Present', 'Present', 'Present', 'Present', 'Present', 'Absent', 'Half Day', 'Leave', 'WFH'])
    const late = r.pick([-14, -10, -8, -5, -3, -1, 2, 4, 6, 8, 18]), stay = r.pick([2, 6, 10, 15, 20, 25, 35, 45, 70, 140])
    if (holidayOn(date)) st = 'Holiday'
    else if (code === OFF || !s) st = (e === 8 && d % 2 === 0) ? 'Present' : 'Week off'
    const on = ['Present', 'Half Day', 'WFH'].includes(st), sh = s ?? shiftByCode('G')!
    const a = toMin(sh.start) + late, b = st === 'Half Day' ? toMin(sh.start) + 240 : toMin(sh.end) + stay
    return { date, employee: emp, status: st, checkIn: on ? hhmm(a) : '', checkOut: on ? hhmm(b) : '', source: st === 'WFH' ? 'Self' : 'Device', otStatus: d > 3 ? (d % 5 === 0 ? 'Rejected' : 'Approved') : 'Pending' }
  })),
}

const leaves: Entity = {
  key: 'leaves', label: 'Leave request', plural: 'Leave Requests', icon: 'briefcase', description: 'Staff apply, managers approve. Balances update automatically.',
  nudge: (r) => toEmployee(r.employee, `Your leave request ${r.code}`, `About your ${String(r.type || '').toLowerCase()} leave request ${r.code}${r.from ? ` from ${r.from}${r.to && r.to !== r.from ? ` to ${r.to}` : ''}` : ''}: it is ${String(r.status || 'pending').toLowerCase()}. Please hand over any priority work before you go.`, r.code),
  titleField: 'code', subtitleField: 'employee', autoCode: { field: 'code', prefix: 'LV-', pad: 3 }, defaultSort: { key: 'from', dir: 'desc' }, perms: { staff: ['view', 'create'] },
  actions: [
    { label: 'Approve', icon: 'check', tone: 'green', verb: 'approved', when: (r) => r.status === 'Pending', patch: () => ({ status: 'Approved' }) },
    { label: 'Reject', icon: 'flag', tone: 'red', verb: 'rejected', when: (r) => r.status === 'Pending', patch: () => ({ status: 'Rejected' }) },
  ],
  fields: [f.code('code', 'ID'), f.ref('employee', 'Employee', 'employees', { required: true }), f.sel('type', 'Type', ['Casual', 'Sick', 'Earned', 'Unpaid'], { filter: true, required: true }), f.date('from', 'From', { required: true }), f.date('to', 'To', { required: true }), f.calc('days', 'Days'), f.text('reason', 'Reason', { hideInTable: true }), f.sel('status', 'Status', ['Pending', 'Approved', 'Rejected'], { tabs: true })],
  compute: (l) => ({ days: l.from && l.to ? Math.max(1, daysBetween(l.from, l.to) + 1) : 1 }),
  seed: (r) => A(14).map((i) => { const from = r.dayBetween(-40, 20); const d = new Date(from + 'T12:00:00'); d.setDate(d.getDate() + r.int(0, 3)); return { employee: `employees-${(i % N.employees) + 1}`, type: r.pick(['Casual', 'Sick', 'Earned', 'Casual']), from, to: d.toISOString().slice(0, 10), reason: r.pick(['Family function', 'Fever', 'Travel', 'Personal work', 'Medical appointment']), status: i < 5 ? 'Pending' : r.pick(['Approved', 'Approved', 'Rejected']) } }),
}

const CUR = todayISO().slice(0, 7)
/** Paid days in a payroll month. Salary is cut pro rata for unpaid days (absent, unpaid leave, half of a half day). */
export const MONTH_DAYS = 30
/** The monthly structure a CTC splits into: half basic, HRA at 40% of basic, the rest as allowances. */
export function structureFromSalary(salary: number) {
  const basic = Math.round((+salary || 0) * 0.5 / 100) * 100, hra = Math.round(basic * 0.4 / 100) * 100
  return { basic, hra, allowances: Math.max(0, Math.round(((+salary || 0) - basic - hra) / 100) * 100) }
}
/** Statutory split of one payslip. Employee shares are deducted; the employer adds its own PF and ESI share on top. TDS follows the person's tax regime and declaration. */
export function split(p: Row) {
  const lop = Math.min(MONTH_DAYS, Math.max(0, +p.lopDays || 0)), fac = (MONTH_DAYS - lop) / MONTH_DAYS
  const full = (+p.basic || 0) + (+p.hra || 0) + (+p.allowances || 0)
  const basic = Math.round((+p.basic || 0) * fac), paid = Math.round(full * fac), lopCut = full - paid, otPay = otPayFor(full, +p.otHours || 0), arrears = Math.max(0, +p.arrears || 0), bonus = Math.max(0, +p.bonus || 0), gross = paid + otPay + arrears + bonus
  const pf = Math.round(Math.min(basic, 15000) * 0.12) + Math.round(Math.max(0, +p.arrearsPf || 0) * 0.12), esiWage = gross - bonus, esi = esiWage <= 21000 ? Math.round(esiWage * 0.0075) : 0, pt = ptFor(gross, String(p.payDate ?? ''))
  const tds = Math.min(Math.max(0, gross - pf - esi - pt), monthlyTds(p.employee, structureOf(p), p.payDate))
  const lw = gross > 0 ? lwfFor(String(p.payDate)) : { ee: 0, er: 0 }, lwf = lw.ee
  const advance = Math.max(0, Math.min(+p.advance || 0, gross - pf - esi - pt - tds - lwf))
  const esiEmployer = esiWage <= 21000 ? Math.round(esiWage * 0.0325) : 0
  const reimb = Math.max(0, +p.reimb || 0)
  return { gross, pf, esi, pt, tds, lwf, lwfEmployer: lw.er, advance, reimb, bonus, net: gross - pf - esi - pt - tds - lwf - advance + reimb, esiEmployer, lopCut, otPay, arrears, ctc: gross + pf + esiEmployer + lw.er }
}
/** Unpaid days for one person in one month, from the attendance register. */
export function lopFrom(att: Row[], emp: string, month: string) {
  return att.filter((a) => a.employee === emp && String(a.date).startsWith(month)).reduce((n, a) => n + (a.status === 'Absent' ? 1 : a.status === 'Half Day' ? 0.5 : 0), 0) + lateCut(latesIn(att, emp, month))
}
export { otFrom, latesIn, lateCut }
/** Rough monthly cost of paying a return late: PF and ESI interest plus damages, TDS interest. Professional tax depends on the state. */
export const LATE_RATE: Record<string, number> = { PF: 0.17 / 12, ESI: 0.17 / 12, TDS: 0.015 }

/** Sample advances: given `ago` months back on the 5th, recovered from each later payslip. */
const SEED_LOANS = [
  { employee: 'employees-7', type: 'Salary advance', amount: 40000, emi: 8000, ago: 3, reason: 'Sister’s wedding' },
  { employee: 'employees-11', type: 'Loan', amount: 60000, emi: 6000, ago: 5, reason: 'Two-wheeler purchase' },
  { employee: 'employees-4', type: 'Salary advance', amount: 15000, emi: 5000, ago: 0, reason: 'Medical bills' },
]
const issuedOn = (ago: number) => { const d = new Date(); d.setDate(5); d.setMonth(d.getMonth() - ago); return d.toISOString().slice(0, 10) }

const payroll: Entity = {
  key: 'payroll', label: 'Payslip', plural: 'Payroll Runs', icon: 'wallet', printable: true, seedAfter: ['employees', 'attendance', 'taxdecl', 'claims'], hideFrom: ['staff', 'viewer'], description: 'Auto-calculated salaries with PF, ESI, PT, TDS by tax regime and advance recovery. Visible to Owner and Manager only; staff see their own payslips under My pay.',
  nudge: (r) => toEmployee(r.employee, `Your payslip for ${r.period}`, `Your payslip for ${r.period} is ${String(r.status || 'ready').toLowerCase()}${r.net ? `, with a net pay of ₹${Number(r.net).toLocaleString('en-IN')}` : ''}. Please check it and reply if anything looks wrong.`, `${r.code} · ${r.period}`),
  titleField: 'code', subtitleField: 'employee', autoCode: { field: 'code', prefix: 'PS-', pad: 4 }, defaultSort: { key: 'payDate', dir: 'desc' },
  exports: [bankFile, pfEcr, esiFile, registerFile],
  actions: [
    { label: 'Process', icon: 'zap', tone: 'blue', when: (r) => r.status === 'Draft', patch: (r) => ({ status: 'Processed', advance: advanceDue(r.employee, r.id), lopDays: lopFrom(getRows('attendance'), r.employee, String(r.payDate).slice(0, 7)), otHours: otFrom(getRows('attendance'), r.employee, String(r.payDate).slice(0, 7)), reimb: reimbDue(r.employee, r.payDate) }) },
    { label: 'Mark paid', icon: 'cash', tone: 'green', when: (r) => r.status === 'Processed', patch: () => ({ status: 'Paid' }) },
  ],
  fields: [f.code('code', 'Payslip'), f.ref('employee', 'Employee', 'employees', { required: true }), f.text('period', 'Period', { required: true, hint: 'e.g. Nov 2026' }), f.date('payDate', 'Pay date', { required: true }), f.money('basic', 'Basic', { required: true }), f.money('hra', 'HRA'), f.money('allowances', 'Allowances'),
    f.num('lopDays', 'Unpaid days', { hideInTable: true, hint: 'Filled from attendance: absent days, half of each half day, and half a day for every third late mark. Salary is cut pro rata over 30 days.' }), f.calc('lopCut', 'Cut for unpaid days', 'money', { hideInTable: true }),
    f.num('otHours', 'Overtime hours', { hideInTable: true, hint: 'Approved overtime from attendance, paid at twice the hourly rate.' }), f.calc('otPay', 'Overtime pay', 'money', { hideInTable: true }),
    f.money('arrears', 'Arrears', { hideInTable: true, hint: 'Back pay from a salary revision, for months already paid at the old salary. Part of gross, so PF, ESI and TDS apply.' }), f.hidden('arrearsPf', 'PF base on arrears', 'number'), f.hidden('arrearsRef', 'Revision', 'text'),
    f.money('bonus', 'Statutory bonus', { hideInTable: true, hint: 'Payment of Bonus Act bonus paid with this salary, from the Bonus page. Part of gross for TDS; no PF or ESI on it.' }),
    f.money('reimb', 'Expense claims', { hideInTable: true, hint: 'Approved claims paid with this salary. Not part of gross, so no PF, ESI or TDS.' }),
    f.money('advance', 'Advance recovery', { hideInTable: true, hint: 'Filled from open salary advances when the payslip is processed.' }),
    f.calc('gross', 'Gross', 'money'), f.calc('pf', 'PF (12%)', 'money', { hideInTable: true }), f.calc('esi', 'ESI', 'money', { hideInTable: true }), f.calc('pt', 'Prof. tax', 'money', { hideInTable: true }), f.calc('tds', 'TDS', 'money', { hideInTable: true }), f.calc('lwf', 'Labour welfare fund', 'money', { hideInTable: true }), f.calc('net', 'Net pay', 'money'), f.sel('status', 'Status', ['Draft', 'Processed', 'Paid'], { tabs: true })],
  compute: (p) => { const { gross, pf, esi, pt, tds, lwf, advance, net, lopCut, otPay, reimb } = split(p); return { gross, pf, esi, pt, tds, lwf, advance, net, lopCut, otPay, reimb } },
  afterWrite: (p) => { getRows('loans').filter((l) => l.employee === p.employee).forEach((l) => patchRow('loans', l.id, {})); if (p.status === 'Paid' && +p.reimb > 0) payClaims(p.employee, p.payDate) },
  stats: [{ label: 'Payslips', agg: 'count' }, { label: 'Gross payroll', agg: 'sum', field: 'gross', format: 'money' }, { label: 'Net payable', agg: 'sum', field: 'net', format: 'money' }, { label: 'TDS', agg: 'sum', field: 'tds', format: 'money' }],
  // Every month of the financial year so far (at least three), so Form 16 and the quarterly TDS return have real figures.
  seed: (r, get) => {
    const now = new Date(), back = Math.max(2, (now.getMonth() + 12 - 3) % 12)
    const months = Array.from({ length: back + 1 }, (_, i) => back - i)
    const paidBack: Record<string, number> = {}
    return months.flatMap((m) => {
      const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - m)
      const label = d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }), pay = m === 0 ? CUR + '-28' : new Date(d.getFullYear(), d.getMonth() + 1, 0, 12).toISOString().slice(0, 10)
      return get('employees').filter((e) => e.status !== 'Resigned').map((e) => {
        let advance = 0
        SEED_LOANS.filter((l) => l.employee === e.id && pay > issuedOn(l.ago)).forEach((l) => { const k = `${l.employee}${l.ago}`, done = paidBack[k] ?? 0, x = Math.min(l.emi, l.amount - done); if (x > 0) { advance += x; paidBack[k] = done + x } })
        return { employee: e.id, period: label, payDate: pay, ...structureFromSalary(e.salary), lopDays: m === 0 ? lopFrom(get('attendance'), e.id, CUR) : r.pick([0, 0, 0, 0, 0, 0, 1, 2]), reimb: m === 0 ? reimbDue(e.id, pay) : 0, otHours: m === 0 ? otFrom(get('attendance'), e.id, CUR) : ['employees-9', 'employees-11'].includes(e.id) ? [4, 6, 2, 8][m % 4] : 0, advance, status: m === 0 ? 'Draft' : 'Paid' }
      })
    })
  },
}

/** Investment declarations: each person picks a tax regime and declares what they invest; TDS follows. */
const taxdecl: Entity = {
  key: 'taxdecl', label: 'Tax declaration', plural: 'Tax Declarations', icon: 'calc', seedAfter: ['employees'], perms: { staff: ['view', 'create', 'edit'] },
  description: 'Each person picks the old or new tax regime and declares rent, 80C, 80D, home loan and NPS. TDS on every payslip follows. Staff fill in their own under My pay.',
  titleField: 'employee', subtitleField: 'fy', defaultSort: { key: 'fy', dir: 'desc' },
  actions: [{ label: 'Verify proofs', icon: 'check', tone: 'green', verb: 'verified', when: (r) => r.status !== 'Verified', patch: () => ({ status: 'Verified' }) }],
  fields: [f.ref('employee', 'Employee', 'employees', { required: true }), f.text('fy', 'Financial year', { required: true, hint: 'e.g. 2026-27' }), f.sel('regime', 'Tax regime', ['New', 'Old'], { filter: true, required: true }),
    f.money('rentPaid', 'Rent paid (year)', { hideInTable: true, hint: 'For the HRA exemption, old regime only' }), f.money('sec80C', '80C: PPF, ELSS, LIC, tuition (year)', { hideInTable: true, hint: 'Employee PF is added automatically; the cap is ₹1.5 lakh' }), f.money('sec80D', '80D: health insurance (year)', { hideInTable: true }), f.money('homeLoan', 'Home loan interest (year)', { hideInTable: true }),
    f.text('landlordName', 'Landlord name', { hideInTable: true }), f.text('landlordPan', 'Landlord PAN', { hideInTable: true, hint: 'Needed on Form 12BB when rent is above ₹1 lakh a year' }), f.text('lenderName', 'Home loan lender', { hideInTable: true }), f.money('nps', 'NPS 80CCD(1B) (year)', { hideInTable: true }),
    f.calc('taxNew', 'Tax, new regime', 'money'), f.calc('taxOld', 'Tax, old regime', 'money'), f.calc('saving', 'Saves by switching', 'money'), f.sel('status', 'Proofs', ['Declared', 'Proofs submitted', 'Verified'], { tabs: true })],
  compute: (d) => {
    const e = getRows('employees').find((x) => x.id === d.employee), t = bothRegimes(structureFromSalary(e?.salary ?? 0), d)
    const mine = d.regime === 'Old' ? t.Old.total : t.New.total, other = d.regime === 'Old' ? t.New.total : t.Old.total
    return { taxNew: t.New.total, taxOld: t.Old.total, saving: Math.max(0, mine - other) }
  },
  seed: (_r, get) => {
    const top = [...get('employees')].filter((e) => e.status !== 'Resigned').sort((a, b) => b.salary - a.salary).map((e) => e.id)
    return get('employees').filter((e) => e.status !== 'Resigned').map((e) => {
      const rank = top.indexOf(e.id), old = rank === 0 || rank === 1
      return { employee: e.id, fy: CUR_FY, regime: old ? 'Old' : 'New', rentPaid: old || rank === 2 ? (rank + 18) * 12000 : 0, sec80C: old ? 90000 - rank * 30000 : rank === 2 ? 50000 : 0, sec80D: old ? 18000 : 0, homeLoan: rank === 1 ? 120000 : 0, nps: rank === 0 ? 50000 : 0, landlordName: old || rank === 2 ? ['R. K. Malhotra', 'Sunita Iyer', 'Prakash Jain'][rank] : '', landlordPan: rank === 0 ? 'AAKPM4821Q' : '', lenderName: rank === 1 ? 'HDFC Bank' : '', status: rank < 3 ? 'Proofs submitted' : rank % 3 === 0 ? 'Verified' : 'Declared' }
    })
  },
}

/** Salary advances and staff loans, recovered in fixed amounts from each payslip. */
const loans: Entity = {
  key: 'loans', label: 'Salary advance', plural: 'Loans & Advances', icon: 'cash', seedAfter: ['payroll'], hideFrom: ['staff', 'viewer'],
  description: 'Advances and staff loans with a fixed monthly recovery. Processing a payslip takes the instalment off net pay and the balance here goes down.',
  titleField: 'code', subtitleField: 'employee', autoCode: { field: 'code', prefix: 'ADV-', pad: 3 }, defaultSort: { key: 'issued', dir: 'desc' },
  actions: [{ label: 'Close', icon: 'check', tone: 'slate', verb: 'closed', when: (r) => r.status !== 'Closed', patch: () => ({ status: 'Closed' }) }],
  fields: [f.code('code', 'ID'), f.ref('employee', 'Employee', 'employees', { required: true }), f.sel('type', 'Type', ['Salary advance', 'Loan'], { filter: true, required: true }), f.money('amount', 'Amount', { required: true }), f.money('emi', 'Monthly recovery', { required: true }), f.date('issued', 'Given on', { required: true }), f.text('reason', 'Reason', { hideInTable: true }),
    f.calc('recovered', 'Recovered', 'money'), f.calc('balance', 'Balance', 'money'), f.sel('status', 'Status', ['Active', 'Closed'], { tabs: true })],
  compute: (l) => { const rec = l.id ? recovered(l as Row) : 0, balance = Math.max(0, (+l.amount || 0) - rec); return { recovered: rec, balance, status: l.status === 'Closed' || (rec > 0 && balance === 0) ? 'Closed' : 'Active' } },
  stats: [{ label: 'Open', agg: 'count', where: (r) => r.status === 'Active' }, { label: 'Outstanding', agg: 'sum', field: 'balance', format: 'money' }],
  seed: () => SEED_LOANS.map(({ ago, ...l }) => ({ ...l, issued: issuedOn(ago), status: 'Active' })),
}

const statutory: Entity = {
  key: 'statutory', label: 'Filing', plural: 'Compliance (PF/ESI/TDS/24Q)', icon: 'shield', hideFrom: ['staff', 'viewer'], description: 'Never miss a statutory due date. Amounts add up from the payslips of the same month; late filings are flagged automatically.',
  seedAfter: ['payroll'],
  titleField: 'type', subtitleField: 'period', defaultSort: { key: 'dueDate', dir: 'desc' },
  actions: [{ label: 'Mark filed', icon: 'check', tone: 'green', toast: 'Return marked as filed', when: (r) => r.status !== 'Filed', patch: () => ({ status: 'Filed' }) }],
  fields: [f.sel('type', 'Return', ['PF', 'ESI', 'TDS', 'Professional Tax', 'Labour Welfare Fund', 'Form 24Q'], { filter: true, required: true }), f.text('period', 'Period', { required: true }), f.money('amount', 'Amount', { required: true, hint: 'PF and ESI include the employer share' }), f.date('dueDate', 'Due date', { required: true }), f.sel('status', 'Status', ['Pending', 'Filed', 'Late'], { tabs: true })],
  compute: (s) => ({ status: s.status === 'Filed' ? 'Filed' : s.dueDate && daysBetween(s.dueDate, todayISO()) > 0 ? 'Late' : 'Pending' }),
  seed: (_r, get) => [2, 1, 0].flatMap((m) => {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - m); const period = d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
    const slips = get('payroll').filter((p) => p.period === period).map(split), tot = (k: keyof ReturnType<typeof split>) => slips.reduce((a, x) => a + x[k], 0)
    const amounts: Record<string, number> = { PF: tot('pf') * 2, ESI: tot('esi') + tot('esiEmployer'), TDS: tot('tds'), 'Professional Tax': tot('pt'), 'Labour Welfare Fund': tot('lwf') + tot('lwfEmployer') }
    return ['PF', 'ESI', 'TDS', 'Professional Tax', 'Labour Welfare Fund'].filter((type) => amounts[type] > 0).map((type) => {
      if (type === 'Labour Welfare Fund') { const pd = get('payroll').find((p) => p.period === period)?.payDate; return { type, period: `${period} · ${payState()}`, amount: Math.round(amounts[type]), dueDate: lwfDue(String(pd)), status: m > 0 ? 'Filed' : 'Pending' } }
      const due = (type === 'Professional Tax' ? new Date(d.getFullYear(), d.getMonth() + 2, 0, 12) : new Date(d.getFullYear(), d.getMonth() + 1, type === 'TDS' ? 7 : 15, 12)).toISOString().slice(0, 10)
      return { type, period: type === 'Professional Tax' ? `${period} · ${payState()}` : period, amount: amounts[type], dueDate: due, status: m > 0 ? 'Filed' : 'Pending' }
    })
  }).concat(quarterly24Q(get('payroll'))),
}

/** Form 24Q, the quarterly TDS return on salaries: due 31 Jul, 31 Oct, 31 Jan and 31 May. */
function quarterly24Q(slips: Row[]) {
  const s = +CUR_FY.slice(0, 4), today = todayISO()
  return [[4, 5, 6], [7, 8, 9], [10, 11, 12], [1, 2, 3]].map((ms, q) => {
    const rows = slips.filter((p) => fyOf(String(p.payDate)) === CUR_FY && ms.includes(+String(p.payDate).slice(5, 7)))
    const due = [`${s}-07-31`, `${s}-10-31`, `${s + 1}-01-31`, `${s + 1}-05-31`][q]
    return rows.length ? { type: 'Form 24Q', period: `Q${q + 1} ${CUR_FY}`, amount: rows.reduce((a, p) => a + (+p.tds || 0), 0), dueDate: due, status: due < today ? 'Filed' : 'Pending' } : null
  }).filter((x): x is NonNullable<typeof x> => !!x)
}

export const payrollMod: ModuleDef = {
  id: 'payroll', name: 'HR Payroll Management', short: 'HR & Payroll', icon: 'usercheck', accent: "#8A5A00", homeLabel: "Payroll run", quote: "Payroll eats three days every month and one slip means a compliance notice.", proof: [{ big: "2 hrs", label: "for payroll, down from 3 days" }, { big: "100%", label: "payroll accuracy" }],
  tagline: 'Payroll in 2 hours, not 3 days. Automated salary calculation, PF/ESI/TDS compliance and attendance in one place.',
  problem: 'Manual payroll errors & compliance challenges', results: '100% payroll accuracy | Process in 2 hrs instead of 3 days | Save ₹5–10L/yr',
  features: ['Salaries worked out from attendance, with unpaid days cut automatically', 'Checks before you pay: undecided leave, missing UAN or bank details, big changes from last month', 'Process, download the bank transfer file and pay the whole team in three clicks', 'TDS from each person’s tax regime and declarations, with Form 16 and the quarterly 24Q', 'Staff self-service: payslips, leave balance, leave requests and tax declarations on their own login', 'PF ECR and ESI contribution files ready to upload, salary advances recovered automatically', 'Attendance from your fingerprint machine: eSSL, ZKTeco and others, as CSV, text or Excel', 'Shifts and a weekly roster, late marks by grace time, overtime approved and paid at double rate', 'Expense claims from the staff login, paid with salary', 'Salary revisions with arrears and a revision letter', 'Leave that builds up monthly and carries forward under your own policy', 'Statutory bonus under the Payment of Bonus Act', 'Labour Welfare Fund by state', 'Check-in from the phone with the distance from the office', 'Full and final settlement with gratuity and leave encashment, and a relieving letter'],
  entities: [employees, attendance, leaves, leavepolicy, shifts, holidays, payroll, taxdecl, loans, claims, revisions, exits, statutory, roster],
  alerts: payrollAlerts,
  dashboard: [
    { type: 'kpi', label: 'Headcount', entity: 'employees', agg: 'count', where: (r) => r.status !== 'Resigned', icon: 'users', tone: 'blue', hint: 'Active employees' },
    { type: 'kpi', label: 'Present today', entity: 'attendance', agg: 'count', where: (r) => r.date === todayISO() && ['Present', 'WFH', 'Half Day'].includes(r.status), icon: 'calendar', tone: 'green', hint: 'Checked in' },
    { type: 'kpi', label: 'Pending leave requests', entity: 'leaves', agg: 'count', where: (r) => r.status === 'Pending', icon: 'briefcase', tone: 'amber', hint: 'Awaiting approval' },
    { type: 'kpi', label: 'Net payroll (this month)', entity: 'payroll', agg: 'sum', field: 'net', where: (r) => String(r.payDate).startsWith(CUR), format: 'money', icon: 'wallet', tone: 'violet', hint: 'After all deductions' },
    { type: 'chart', kind: 'bar', title: 'Monthly payroll cost', subtitle: 'Net pay disbursed', entity: 'payroll', by: 'payDate', bucket: 'month', agg: 'sum', field: 'net', money: true, span: 8 },
    { type: 'chart', kind: 'pie', title: 'Headcount by department', entity: 'employees', by: 'department', agg: 'count', span: 4 },
    { type: 'list', title: 'Leave approvals', entity: 'leaves', where: (r) => r.status === 'Pending', primary: 'employee', secondary: 'reason', value: 'days', badge: 'type', span: 6 },
    { type: 'list', title: 'Statutory due dates', entity: 'statutory', where: (r) => r.status !== 'Filed', sort: { key: 'dueDate', dir: 'asc' }, primary: 'type', secondary: 'period', value: 'amount', badge: 'status', span: 6 },
  ],
}

/** Pay-day and compliance alerts for the bell. */
export function payrollAlerts(): Alert[] {
  const today = todayISO(), out: Alert[] = []
  getRows('statutory').filter((x) => x.status !== 'Filed').forEach((x) => {
    const d = daysBetween(today, x.dueDate)
    if (d < 0) out.push({ id: `stat-late-${x.id}`, level: 'critical', title: `${x.type} for ${x.period} is ${-d} days late`, detail: `₹${Number(x.amount).toLocaleString('en-IN')}`, due: x.dueDate, to: '/m/payroll/e/statutory', module: 'Payroll' })
    else if (d <= 5) out.push({ id: `stat-due-${x.id}`, level: 'warn', title: `${x.type} for ${x.period} is due`, detail: `₹${Number(x.amount).toLocaleString('en-IN')}`, due: x.dueDate, to: '/m/payroll/e/statutory', module: 'Payroll' })
  })
  const pend = getRows('leaves').filter((l) => l.status === 'Pending')
  if (pend.length) out.push({ id: `leave-pend-${pend.length}-${today}`, level: 'warn', title: `${pend.length} leave ${pend.length === 1 ? 'request needs' : 'requests need'} a decision`, detail: 'Unpaid days may change this month\'s salaries', to: '/m/payroll/e/leaves', module: 'Payroll' })
  const slips = getRows('payroll'), latest = [...slips].sort((a, b) => String(b.payDate).localeCompare(String(a.payDate)))[0]
  const draft = latest ? slips.filter((p) => p.period === latest.period && p.status !== 'Paid') : []
  if (draft.length && latest) out.push({ id: `run-${latest.period}`, level: daysBetween(today, latest.payDate) <= 3 ? 'warn' : 'info', title: `${latest.period} payroll: ${draft.length} ${draft.length === 1 ? 'payslip' : 'payslips'} not yet paid`, due: latest.payDate, to: '/m/payroll', module: 'Payroll' })
  const noUan = getRows('employees').filter((e) => e.status !== 'Resigned' && !String(e.uan ?? '').trim())
  if (noUan.length) out.push({ id: `uan-${noUan.length}`, level: 'warn', title: `${noUan.length} ${noUan.length === 1 ? 'person has' : 'people have'} no UAN`, detail: 'Needed for the PF return', to: '/m/payroll/e/employees', module: 'Payroll' })
  const noBank = getRows('employees').filter((e) => e.status !== 'Resigned' && (!String(e.bankAccount ?? '').trim() || !String(e.ifsc ?? '').trim()))
  if (noBank.length) out.push({ nudge: noBank.length === 1 ? toEmployee(noBank[0].id, 'Bank details for your salary', 'We do not have your salary bank account on file yet. Please send your bank name, account number and IFSC code today, so your salary can be paid by bank transfer this month.') : undefined, id: `bank-${noBank.length}`, level: 'warn', title: `${noBank.length} ${noBank.length === 1 ? 'person has' : 'people have'} no bank account on file`, detail: `${noBank.map((e) => e.name).slice(0, 2).join(', ')}: left out of the bank transfer file`, to: '/m/payroll/e/employees', module: 'Payroll' })
  const switchers = getRows('taxdecl').filter((d) => d.fy === CUR_FY && (+d.saving || 0) > 0)
  if (switchers.length) out.push({ id: `regime-${switchers.length}`, level: 'info', title: `${switchers.length} ${switchers.length === 1 ? 'person' : 'people'} would pay less tax on the other regime`, detail: `₹${switchers.reduce((a, d) => a + (+d.saving || 0), 0).toLocaleString('en-IN')} a year in total`, to: '/m/payroll/p/tax', module: 'Payroll' })
  const mo = +today.slice(5, 7), proofs = getRows('taxdecl').filter((d) => d.fy === CUR_FY && d.status !== 'Verified')
  if (mo >= 1 && mo <= 3 && proofs.length) out.push({ id: `proofs-${proofs.length}-${today.slice(0, 7)}`, level: 'warn', title: `${proofs.length} investment ${proofs.length === 1 ? 'proof is' : 'proofs are'} not verified`, detail: 'Verify before the March payroll so the year’s TDS is right', to: '/m/payroll/e/taxdecl', module: 'Payroll' })
  const rv = getRows('revisions').filter((x) => x.status === 'Proposed')
  if (rv.length) out.push({ id: `rev-${rv.length}-${today}`, level: 'info', title: `${rv.length} salary ${rv.length === 1 ? 'revision waits' : 'revisions wait'} for approval`, detail: `Arrears of ₹${rv.reduce((a, x) => a + (+x.arrears || 0), 0).toLocaleString('en-IN')} go on the next payslips once approved`, to: '/m/payroll/e/revisions', module: 'Payroll' })
  const cl = getRows('claims').filter((c) => c.status === 'Submitted')
  if (cl.length) out.push({ id: `claims-${cl.length}-${today}`, level: 'info', title: `${cl.length} expense ${cl.length === 1 ? 'claim needs' : 'claims need'} approval`, detail: `₹${cl.reduce((a, c) => a + (+c.amount || 0), 0).toLocaleString('en-IN')}; approved claims are paid with salary`, to: '/m/payroll/e/claims', module: 'Payroll' })
  getRows('exits').filter((x) => x.status === 'Ready to settle').forEach((x) => { const d = daysBetween(today, x.dueBy); out.push({ id: `fnf-${x.id}`, level: d < 0 ? 'critical' : 'warn', title: `Final settlement for ${getRows('employees').find((e) => e.id === x.employee)?.name ?? 'a leaver'} ${d < 0 ? `is ${-d} days late` : 'is due'}`, detail: +x.net < 0 ? `₹${Math.abs(+x.net).toLocaleString('en-IN')} to recover from them; settle within two working days of the last day` : `₹${Number(x.net).toLocaleString('en-IN')}; pay within two working days of the last day`, due: x.dueBy, to: '/m/payroll/e/exits', module: 'Payroll' }) })
  const att = getRows('attendance'), ot = att.filter((a) => a.otStatus === 'Pending')
  if (ot.length) out.push({ id: `ot-${ot.length}-${today}`, level: 'info', title: `${ot.length} overtime ${ot.length === 1 ? 'entry needs' : 'entries need'} approval`, detail: `${ot.reduce((n, a) => n + (+a.otHours || 0), 0)} hours; only approved overtime is paid`, to: '/m/payroll', module: 'Payroll' })
  const month = today.slice(0, 7), late = getRows('employees').filter((e) => e.status !== 'Resigned' && lateCut(latesIn(att, e.id, month)) > 0)
  if (late.length) out.push({ id: `late-${late.length}-${month}`, level: 'info', title: `${late.length} ${late.length === 1 ? 'person has' : 'people have'} 3 or more late marks this month`, detail: 'Half a day is cut for every third late mark', to: '/m/payroll/e/attendance', module: 'Payroll' })
  return out
}

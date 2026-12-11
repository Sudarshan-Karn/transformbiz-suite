import type { Entity, ModuleDef, Row, Alert } from '@tb/core'
import { daysBetween, todayISO, getRows } from '@tb/core'
import { f, N, A } from './h'
import { employees } from './common'
import { pfEcr } from './filings'

const attendance: Entity = {
  key: 'attendance', label: 'Attendance', plural: 'Attendance', icon: 'calendar', description: 'Daily attendance with check-in / check-out. Staff can mark and correct entries.',
  titleField: 'employee', subtitleField: 'date', defaultSort: { key: 'date', dir: 'desc' },
  fields: [f.date('date', 'Date', { required: true }), f.ref('employee', 'Employee', 'employees', { required: true }), f.sel('status', 'Status', ['Present', 'Absent', 'Half Day', 'Leave', 'WFH'], { tabs: true, required: true }), f.text('checkIn', 'Check-in'), f.text('checkOut', 'Check-out')],
  seed: (r) => A(14).flatMap((d) => A(N.employees).map((e) => { const st = r.pick(['Present', 'Present', 'Present', 'Present', 'Present', 'Present', 'Present', 'Absent', 'Half Day', 'Leave', 'WFH']); const p = ['Present', 'Half Day', 'WFH'].includes(st); return { date: r.day(-d), employee: `employees-${e + 1}`, status: st, checkIn: p ? `09:${String(r.int(0, 45)).padStart(2, '0')}` : '', checkOut: p ? (st === 'Half Day' ? '13:30' : `18:${String(r.int(0, 50)).padStart(2, '0')}`) : '' } })),
}

const leaves: Entity = {
  key: 'leaves', label: 'Leave request', plural: 'Leave Requests', icon: 'briefcase', description: 'Staff apply, managers approve. Balances update automatically.',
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
/** Statutory split of one payslip. Employee shares are deducted; the employer adds its own PF and ESI share on top. */
export function split(p: Row) {
  const lop = Math.min(MONTH_DAYS, Math.max(0, +p.lopDays || 0)), fac = (MONTH_DAYS - lop) / MONTH_DAYS
  const full = (+p.basic || 0) + (+p.hra || 0) + (+p.allowances || 0)
  const basic = Math.round((+p.basic || 0) * fac), gross = Math.round(full * fac), lopCut = full - gross
  const pf = Math.round(Math.min(basic, 15000) * 0.12), esi = gross <= 21000 ? Math.round(gross * 0.0075) : 0, pt = gross > 15000 ? 200 : 0, tds = gross > 60000 ? Math.round((gross - 60000) * 0.1) : 0
  const esiEmployer = gross <= 21000 ? Math.round(gross * 0.0325) : 0
  return { gross, pf, esi, pt, tds, net: gross - pf - esi - pt - tds, esiEmployer, lopCut, ctc: gross + pf + esiEmployer }
}
/** Unpaid days for one person in one month, from the attendance register. */
export function lopFrom(att: Row[], emp: string, month: string) {
  return att.filter((a) => a.employee === emp && String(a.date).startsWith(month)).reduce((n, a) => n + (a.status === 'Absent' ? 1 : a.status === 'Half Day' ? 0.5 : 0), 0)
}
/** Rough monthly cost of paying a return late: PF and ESI interest plus damages, TDS interest. Professional tax depends on the state. */
export const LATE_RATE: Record<string, number> = { PF: 0.17 / 12, ESI: 0.17 / 12, TDS: 0.015 }
const payroll: Entity = {
  key: 'payroll', label: 'Payslip', plural: 'Payroll Runs', icon: 'wallet', printable: true, seedAfter: ['employees', 'attendance'], hideFrom: ['staff', 'viewer'], description: 'Auto-calculated salaries with PF, ESI, PT and TDS. Visible to Owner and Manager only.',
  titleField: 'code', subtitleField: 'employee', autoCode: { field: 'code', prefix: 'PS-', pad: 4 }, defaultSort: { key: 'payDate', dir: 'desc' },
  exports: [pfEcr],
  actions: [
    { label: 'Process', icon: 'zap', tone: 'blue', when: (r) => r.status === 'Draft', patch: () => ({ status: 'Processed' }) },
    { label: 'Mark paid', icon: 'cash', tone: 'green', when: (r) => r.status === 'Processed', patch: () => ({ status: 'Paid' }) },
  ],
  fields: [f.code('code', 'Payslip'), f.ref('employee', 'Employee', 'employees', { required: true }), f.text('period', 'Period', { required: true, hint: 'e.g. Nov 2026' }), f.date('payDate', 'Pay date', { required: true }), f.money('basic', 'Basic', { required: true }), f.money('hra', 'HRA'), f.money('allowances', 'Allowances'),
    f.num('lopDays', 'Unpaid days', { hideInTable: true, hint: 'Filled from attendance: absent days, plus half of each half day. Salary is cut pro rata over 30 days.' }), f.calc('lopCut', 'Cut for unpaid days', 'money', { hideInTable: true }),
    f.calc('gross', 'Gross', 'money'), f.calc('pf', 'PF (12%)', 'money', { hideInTable: true }), f.calc('esi', 'ESI', 'money', { hideInTable: true }), f.calc('pt', 'Prof. tax', 'money', { hideInTable: true }), f.calc('tds', 'TDS', 'money', { hideInTable: true }), f.calc('net', 'Net pay', 'money'), f.sel('status', 'Status', ['Draft', 'Processed', 'Paid'], { tabs: true })],
  compute: (p) => { const { gross, pf, esi, pt, tds, net, lopCut } = split(p); return { gross, pf, esi, pt, tds, net, lopCut } },
  stats: [{ label: 'Payslips', agg: 'count' }, { label: 'Gross payroll', agg: 'sum', field: 'gross', format: 'money' }, { label: 'Net payable', agg: 'sum', field: 'net', format: 'money' }, { label: 'PF liability', agg: 'sum', field: 'pf', format: 'money' }],
  seed: (r, get) => [0, 1, 2].flatMap((m) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - m); const label = d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }); const pay = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12).toISOString().slice(0, 10)
    return get('employees').filter((e) => e.status !== 'Resigned').map((e) => { const basic = Math.round(e.salary * 0.5 / 100) * 100; return { employee: e.id, period: label, payDate: m === 0 ? CUR + '-28' : pay, basic, hra: Math.round(basic * 0.4 / 100) * 100, allowances: Math.round((e.salary - basic * 1.4) / 100) * 100, lopDays: m === 0 ? lopFrom(get('attendance'), e.id, CUR) : r.pick([0, 0, 0, 0, 1, 2]), status: m === 0 ? 'Draft' : 'Paid' } }) }),
}

const statutory: Entity = {
  key: 'statutory', label: 'Filing', plural: 'Compliance (PF/ESI/TDS)', icon: 'shield', hideFrom: ['staff', 'viewer'], description: 'Never miss a statutory due date. Amounts add up from the payslips of the same month; late filings are flagged automatically.',
  seedAfter: ['payroll'],
  titleField: 'type', subtitleField: 'period', defaultSort: { key: 'dueDate', dir: 'desc' },
  actions: [{ label: 'Mark filed', icon: 'check', tone: 'green', toast: 'Return marked as filed', when: (r) => r.status !== 'Filed', patch: () => ({ status: 'Filed' }) }],
  fields: [f.sel('type', 'Return', ['PF', 'ESI', 'TDS', 'Professional Tax'], { filter: true, required: true }), f.text('period', 'Period', { required: true }), f.money('amount', 'Amount', { required: true, hint: 'PF and ESI include the employer share' }), f.date('dueDate', 'Due date', { required: true }), f.sel('status', 'Status', ['Pending', 'Filed', 'Late'], { tabs: true })],
  compute: (s) => ({ status: s.status === 'Filed' ? 'Filed' : s.dueDate && daysBetween(s.dueDate, todayISO()) > 0 ? 'Late' : 'Pending' }),
  seed: (_r, get) => [2, 1, 0].flatMap((m) => {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - m); const period = d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
    const slips = get('payroll').filter((p) => p.period === period).map(split), tot = (k: keyof ReturnType<typeof split>) => slips.reduce((a, x) => a + x[k], 0)
    const amounts: Record<string, number> = { PF: tot('pf') * 2, ESI: tot('esi') + tot('esiEmployer'), TDS: tot('tds'), 'Professional Tax': tot('pt') }
    return ['PF', 'ESI', 'TDS', 'Professional Tax'].filter((type) => amounts[type] > 0).map((type) => {
      const due = (type === 'Professional Tax' ? new Date(d.getFullYear(), d.getMonth() + 2, 0, 12) : new Date(d.getFullYear(), d.getMonth() + 1, type === 'TDS' ? 7 : 15, 12)).toISOString().slice(0, 10)
      return { type, period, amount: amounts[type], dueDate: due, status: m > 0 ? 'Filed' : 'Pending' }
    })
  }),
}

export const payrollMod: ModuleDef = {
  id: 'payroll', name: 'HR Payroll Management', short: 'HR & Payroll', icon: 'usercheck', accent: "#8A5A00", homeLabel: "Payroll run", quote: "Payroll eats three days every month and one slip means a compliance notice.", proof: [{ big: "2 hrs", label: "for payroll, down from 3 days" }, { big: "100%", label: "payroll accuracy" }],
  tagline: 'Payroll in 2 hours, not 3 days. Automated salary calculation, PF/ESI/TDS compliance and attendance in one place.',
  problem: 'Manual payroll errors & compliance challenges', results: '100% payroll accuracy | Process in 2 hrs instead of 3 days | Save ₹5–10L/yr',
  features: ['Salaries worked out from attendance, with unpaid days cut automatically', 'Checks before you pay: undecided leave, missing UAN, big changes from last month', 'Process and pay the whole team in two clicks', 'PF, ESI, TDS and PT due dates, with what paying late would cost', 'PF ECR file ready to upload, unpaid days filled in'],
  entities: [employees, attendance, leaves, payroll, statutory],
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
  return out
}

// Numbers HR & Payroll offers to the KPI tracker. Add one here and it appears in the tracker's "From your modules" page.
import type { MetricDef } from '@tb/core'
import { inR, sum, lakh, pct } from './metric-kit'

export const PAYROLL_METRICS: MetricDef[] = [
  { id: 'payroll.headcount', label: 'Active employees', unit: 'People', category: 'HR', frequency: 'Monthly', flow: false, needs: ['employees'], hint: 'Employees who are active or on leave, leavers left out.',
    calc: (g) => g('employees').filter((e) => e.status !== 'Resigned').length },
  { id: 'payroll.attendance', label: 'Attendance rate', unit: '%', category: 'HR', frequency: 'Weekly', flow: true, needs: ['attendance'], hint: 'Days present (half days count half) out of working days in the period.',
    calc: (g, a, b) => { const rs = g('attendance').filter((x) => inR(x.date, a, b) && !['Week off', 'Holiday'].includes(x.status)); const here = rs.reduce((n, x) => n + (x.status === 'Present' || x.status === 'WFH' ? 1 : x.status === 'Half Day' ? 0.5 : 0), 0); return pct(here, rs.length) } },
  { id: 'payroll.overtime', label: 'Overtime hours', unit: 'Hours', low: true, category: 'HR', frequency: 'Weekly', flow: true, needs: ['attendance'], hint: 'Overtime hours recorded in the period.',
    calc: (g, a, b) => Math.round(sum(g('attendance').filter((x) => inR(x.date, a, b)), 'otHours') * 10) / 10 },
  { id: 'payroll.cost', label: 'Payroll cost', unit: '₹ Lakh', low: true, category: 'HR', frequency: 'Monthly', flow: true, needs: ['payroll'], hint: 'Gross pay on payslips paid in the period.',
    calc: (g, a, b) => lakh(sum(g('payroll').filter((p) => inR(p.payDate, a, b)), 'gross')) },
  { id: 'payroll.leaves', label: 'Leave requests waiting', unit: 'Requests', low: true, category: 'HR', frequency: 'Daily', flow: false, needs: ['leaves'], hint: 'Leave requests not yet approved or rejected.',
    calc: (g) => g('leaves').filter((x) => x.status === 'Pending').length },
  { id: 'payroll.lateFilings', label: 'Statutory filings late', unit: 'Filings', low: true, category: 'Finance', frequency: 'Monthly', flow: false, needs: ['statutory'], hint: 'PF, ESI, TDS and other filings marked late.',
    calc: (g) => g('statutory').filter((x) => x.status === 'Late').length },
]

// Payroll files a business hands to its bank and to ESIC, built from one month of payslips.
// Nothing is sent anywhere: each builder returns text that the page downloads.
import type { ExportDef, Row } from '@tb/core'
import { getRows } from '@tb/core'

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const tag = (m: string) => `${MON[+m.slice(5, 7) - 1]}_${m.slice(0, 4)}`
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n') + '\n'
const slashDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
const monthOf = (r: Row) => (r.payDate ? String(r.payDate).slice(0, 7) : undefined)

/** The account salaries are paid from. Transfers to the same bank go as internal transfers, the rest by NEFT. */
export const SALARY_ACCOUNT = { bank: 'HDFC Bank', ifscPrefix: 'HDFC' }

/** Payslips ready for the bank: processed (or already paid) with a net amount, and the people missing bank details. */
export function bankRows(rows: Row[]) {
  const emps = getRows('employees')
  const ready = rows.filter((p) => p.status !== 'Draft' && (+p.net || 0) > 0).map((p) => ({ p, e: emps.find((x) => x.id === p.employee) }))
  const ok = ready.filter((x) => x.e && String(x.e.bankAccount ?? '').trim() && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(x.e.ifsc ?? '')))
  return { ok, missing: ready.filter((x) => !ok.includes(x)), drafts: rows.filter((p) => p.status === 'Draft').length }
}

/** Bulk salary transfer sheet for net banking: one line per person, internal transfer or NEFT. */
export function bankCsv(rows: Row[], m: string) {
  const { ok } = bankRows(rows)
  const head = ['Transaction Type', 'Beneficiary Code', 'Beneficiary Account Number', 'Amount', 'Beneficiary Name', 'IFSC Code', 'Value Date', 'Narration', 'Beneficiary Email']
  const lines = ok.map(({ p, e }) => [String(e!.ifsc).startsWith(SALARY_ACCOUNT.ifscPrefix) ? 'I' : 'N', String(e!.code ?? ''), String(e!.bankAccount), (+p.net).toFixed(2), String(e!.name).toUpperCase().slice(0, 35), String(e!.ifsc), slashDate(String(p.payDate)), `SALARY ${String(p.period).toUpperCase()}`, String(e!.email ?? '')])
  return { name: `Salary_Transfer_${tag(m)}.csv`, text: csv([head, ...lines]), type: 'text/csv' }
}

export const bankFile: ExportDef = {
  label: 'Bank salary transfer (CSV)',
  hint: `One line per processed payslip with account number, IFSC and net pay, ready for your net-banking bulk upload. Same-bank accounts go as internal transfers (I), others by NEFT (N). Draft payslips and people without bank details are left out. Match the column names to your bank's template once.`,
  month: monthOf,
  build: bankCsv,
}

/** ESIC monthly contribution upload: IP number, days paid and wages for everyone covered (gross up to ₹21,000). */
export const esiFile: ExportDef = {
  label: 'ESI monthly contribution (CSV)',
  hint: 'The ESIC portal’s monthly contribution template: IP number, name, days paid and wages for everyone covered by ESI. Open it in Excel and save as .xls (Excel 97-2003) before uploading; the portal takes only that format.',
  month: monthOf,
  build: (rows, m) => {
    const emps = getRows('employees')
    const lines = rows.filter((p) => (+p.esi || 0) > 0).map((p) => {
      const e = emps.find((x) => x.id === p.employee), days = Math.max(0, 30 - (+p.lopDays || 0))
      return [String(e?.esiNo ?? ''), String(e?.name ?? p.employee), days, Math.round(+p.gross || 0), days === 0 ? 1 : '', '']
    })
    return { name: `ESI_Contribution_${tag(m)}.csv`, text: csv([['IP Number', 'IP Name', 'No of Days for which wages paid/payable during the month', 'Total Monthly Wages', 'Reason Code for Zero workings days', 'Last Working Day'], ...lines]), type: 'text/csv' }
  },
}

/** Register of wages for one month: every component of every payslip with a totals row. The record labour inspectors ask for (Form B under the Code on Wages rules, or your state's Shops Act register). */
export function salaryRegister(rows: Row[], m: string) {
  const emps = getRows('employees')
  const slips = rows.filter((p) => String(p.payDate ?? '').startsWith(m))
  const head = ['Emp ID', 'Name', 'Designation', 'Department', 'UAN', 'PAN', 'Days paid', 'Unpaid days', 'Basic', 'HRA', 'Other allowances', 'Overtime hours', 'Overtime pay', 'Arrears', 'Bonus', 'Gross', 'PF', 'ESI', 'Professional tax', 'TDS', 'Labour welfare fund', 'Advance recovery', 'Total deductions', 'Expense claims', 'Net pay', 'Bank account', 'Status']
  const num = (v: unknown) => Math.round(+(v as number) || 0)
  const lines = slips.map((p) => {
    const e = emps.find((x) => x.id === p.employee), lop = Math.min(30, +p.lopDays || 0), fac = (30 - lop) / 30
    const basic = Math.round((+p.basic || 0) * fac), hra = Math.round((+p.hra || 0) * fac), ot = num(p.otPay), arr = num(p.arrears), bon = num(p.bonus), gross = num(p.gross)
    const ded = num(p.pf) + num(p.esi) + num(p.pt) + num(p.tds) + num(p.lwf) + num(p.advance)
    return [String(e?.code ?? ''), String(e?.name ?? p.employee), String(e?.designation ?? ''), String(e?.department ?? ''), String(e?.uan ?? ''), String(e?.pan ?? ''), 30 - lop, lop, basic, hra, Math.max(0, gross - ot - arr - bon - basic - hra), num(p.otHours), ot, arr, bon, gross, num(p.pf), num(p.esi), num(p.pt), num(p.tds), num(p.lwf), num(p.advance), ded, num(p.reimb), num(p.net), e?.bankAccount ? `XX${String(e.bankAccount).slice(-4)}` : '', String(p.status ?? '')]
  })
  const total = head.map((_, i) => (i === 0 ? 'TOTAL' : i >= 8 && i <= 24 ? lines.reduce((a, l) => a + (+l[i] || 0), 0) : ''))
  return { name: `Salary_Register_${tag(m)}.csv`, text: csv([[`Register of wages: ${MON[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`], head, ...lines, total]), type: 'text/csv' }
}

export const registerFile: ExportDef = {
  label: 'Salary register (CSV)',
  hint: 'The month’s register of wages: days paid, every earning and deduction, net pay and a totals row for each payslip. Keep it on file for labour inspections and auditors. Bank accounts show the last four digits only.',
  month: monthOf,
  build: salaryRegister,
}

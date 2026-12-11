// Income tax on salary (TDS under section 192), Form 16 Part B, leave balances and salary advances.
// Slabs are the Finance Act 2025 ones (FY 2025-26 onward), assumed unchanged for the current year.
import type { Row } from '@tb/core'
import { getRows, todayISO } from '@tb/core'

/** '2026-12-11' -> '2026-27' (Indian financial year, April to March). */
export function fyOf(d: string) { const y = +d.slice(0, 4), m = +d.slice(5, 7); const s = m >= 4 ? y : y - 1; return `${s}-${String((s + 1) % 100).padStart(2, '0')}` }
export const fyRange = (fy: string) => { const s = +fy.slice(0, 4); return { from: `${s}-04-01`, to: `${s + 1}-03-31` } }
export const CUR_FY = fyOf(todayISO())

const bands = (income: number, b: [number, number][]) => { let tax = 0, lo = 0; for (const [hi, rate] of b) { if (income > lo) tax += (Math.min(income, hi) - lo) * rate; lo = hi } return tax }
const NEW_BANDS: [number, number][] = [[400000, 0], [800000, 0.05], [1200000, 0.1], [1600000, 0.15], [2000000, 0.2], [2400000, 0.25], [Infinity, 0.3]]
const OLD_BANDS: [number, number][] = [[250000, 0], [500000, 0.05], [1000000, 0.2], [Infinity, 0.3]]

/** Monthly salary structure as on the payslip, before any cut for unpaid days. */
export interface Structure { basic: number; hra: number; allowances: number }
export const structureOf = (p: Row): Structure => ({ basic: +p.basic || 0, hra: +p.hra || 0, allowances: +p.allowances || 0 })

/** One line of a tax computation, as printed on Form 16 Part B. */
export interface TaxLine { label: string; amount: number; kind?: 'add' | 'less' | 'total' }
export interface TaxCalc { regime: 'New' | 'Old'; gross: number; taxable: number; tax: number; rebate: number; cess: number; total: number; lines: TaxLine[] }

/** Tax for a year's salary. `d` is the employee's declaration (annual rupees); `pf` and `pt` are the year's employee PF and professional tax. */
export function taxFor(regime: 'New' | 'Old', gross: number, basic: number, hra: number, d: Row | undefined, pf: number, pt: number): TaxCalc {
  const lines: TaxLine[] = [{ label: 'Gross salary (section 17(1))', amount: gross, kind: 'total' }]
  let taxable: number
  if (regime === 'New') {
    lines.push({ label: 'Standard deduction (16(ia))', amount: 75000, kind: 'less' })
    taxable = Math.max(0, gross - 75000)
  } else {
    const rent = +(d?.rentPaid ?? 0) || 0
    const hraEx = Math.max(0, Math.min(hra, rent - 0.1 * basic, 0.5 * basic))
    const c80 = Math.min(150000, (+(d?.sec80C ?? 0) || 0) + pf), d80 = Math.min(25000, +(d?.sec80D ?? 0) || 0)
    const home = Math.min(200000, +(d?.homeLoan ?? 0) || 0), nps = Math.min(50000, +(d?.nps ?? 0) || 0)
    if (hraEx) lines.push({ label: 'HRA exempt (10(13A))', amount: Math.round(hraEx), kind: 'less' })
    lines.push({ label: 'Standard deduction (16(ia))', amount: 50000, kind: 'less' })
    if (pt) lines.push({ label: 'Professional tax (16(iii))', amount: pt, kind: 'less' })
    if (home) lines.push({ label: 'Home loan interest (24(b))', amount: home, kind: 'less' })
    if (c80) lines.push({ label: `80C (includes ₹${Math.round(pf).toLocaleString('en-IN')} employee PF)`, amount: Math.round(c80), kind: 'less' })
    if (d80) lines.push({ label: '80D health insurance', amount: d80, kind: 'less' })
    if (nps) lines.push({ label: '80CCD(1B) NPS', amount: nps, kind: 'less' })
    taxable = Math.max(0, gross - hraEx - 50000 - pt - home - c80 - d80 - nps)
  }
  taxable = Math.round(taxable / 10) * 10
  lines.push({ label: 'Taxable income', amount: taxable, kind: 'total' })
  const raw = bands(taxable, regime === 'New' ? NEW_BANDS : OLD_BANDS)
  // Section 87A: full rebate up to ₹12 lakh taxable (new) or ₹5 lakh (old); marginal relief just above ₹12 lakh on the new regime.
  let rebate = 0
  if (regime === 'New') rebate = taxable <= 1200000 ? raw : Math.max(0, raw - (taxable - 1200000))
  else if (taxable <= 500000) rebate = Math.min(raw, 12500)
  const after = Math.max(0, raw - rebate), cess = Math.round(after * 0.04), total = Math.round(after + cess)
  lines.push({ label: 'Tax on taxable income', amount: Math.round(raw) })
  if (rebate) lines.push({ label: 'Rebate (87A)', amount: Math.round(rebate), kind: 'less' })
  if (cess) lines.push({ label: 'Health and education cess (4%)', amount: cess, kind: 'add' })
  lines.push({ label: 'Tax payable for the year', amount: total, kind: 'total' })
  return { regime, gross, taxable, tax: Math.round(raw), rebate: Math.round(rebate), cess, total, lines }
}

const pfOf = (basic: number) => Math.round(Math.min(basic, 15000) * 0.12)
const ptOf = (gross: number) => (gross > 15000 ? 200 : 0)

/** The employee's declaration for a financial year, if any. */
export const declOf = (emp: string, fy = CUR_FY) => getRows('taxdecl').find((d) => d.employee === emp && d.fy === fy)

/** Projected tax for a full year on a monthly structure, under both regimes. */
export function bothRegimes(s: Structure, d: Row | undefined) {
  const gross = (s.basic + s.hra + s.allowances) * 12, pf = pfOf(s.basic) * 12, pt = ptOf(s.basic + s.hra + s.allowances) * 12
  return { New: taxFor('New', gross, s.basic * 12, s.hra * 12, d, pf, pt), Old: taxFor('Old', gross, s.basic * 12, s.hra * 12, d, pf, pt) }
}

/** TDS to deduct each month: the year's tax on the chosen regime spread over twelve months. */
export function monthlyTds(emp: string | undefined, s: Structure, payDate?: string) {
  const d = emp ? declOf(emp, payDate ? fyOf(payDate) : CUR_FY) : undefined
  const regime = d?.regime === 'Old' ? 'Old' : 'New'
  return Math.round(bothRegimes(s, d)[regime].total / 12)
}

/** Form 16 Part B for one employee: salary paid so far this year plus the months still to come at the current structure. */
export function form16(emp: string, fy = CUR_FY) {
  const { from, to } = fyRange(fy)
  const slips = getRows('payroll').filter((p) => p.employee === emp && p.payDate >= from && p.payDate <= to).sort((a, b) => String(a.payDate).localeCompare(String(b.payDate)))
  const paid = slips.filter((p) => p.status !== 'Draft'), last = slips[slips.length - 1]
  const lastMonth = last ? +String(last.payDate).slice(5, 7) : 3
  const left = last ? (lastMonth >= 4 ? 15 - lastMonth : 3 - lastMonth) : 0 // months after the latest payslip up to March
  const s = last ? structureOf(last) : { basic: 0, hra: 0, allowances: 0 }, full = s.basic + s.hra + s.allowances
  const tot = (k: string) => slips.reduce((a, p) => a + (+p[k] || 0), 0)
  const gross = tot('gross') + full * left, basic = slips.reduce((a, p) => a + Math.round((+p.basic || 0) * (30 - (+p.lopDays || 0)) / 30), 0) + s.basic * left
  const hra = slips.reduce((a, p) => a + Math.round((+p.hra || 0) * (30 - (+p.lopDays || 0)) / 30), 0) + s.hra * left
  const pf = tot('pf') + pfOf(s.basic) * left, pt = tot('pt') + ptOf(full) * left
  const d = declOf(emp, fy), regime = d?.regime === 'Old' ? 'Old' : 'New'
  const calc = taxFor(regime, gross, basic, hra, d, pf, pt)
  const deducted = paid.reduce((a, p) => a + (+p.tds || 0), 0)
  const quarters = [0, 1, 2, 3].map((q) => { const months = [[4, 5, 6], [7, 8, 9], [10, 11, 12], [1, 2, 3]][q]; const rows = paid.filter((p) => months.includes(+String(p.payDate).slice(5, 7))); return { q: `Q${q + 1}`, paid: rows.reduce((a, p) => a + (+p.gross || 0), 0), tds: rows.reduce((a, p) => a + (+p.tds || 0), 0) } })
  return { fy, months: slips.length, left, final: left === 0 && paid.length === slips.length && slips.length > 0, calc, deducted, balance: Math.max(0, calc.total - deducted), quarters, decl: d }
}

/* ---------------- leave balances ---------------- */
/** Yearly leave quota per type (calendar year). Unpaid leave has no quota. */
export const LEAVE_QUOTA: Record<string, number> = { Casual: 12, Sick: 7, Earned: 15 }
export function leaveBalance(emp: string, year = todayISO().slice(0, 4)) {
  const taken = (type: string, st: string) => getRows('leaves').filter((l) => l.employee === emp && l.type === type && l.status === st && String(l.from).startsWith(year)).reduce((a, l) => a + (+l.days || 0), 0)
  return Object.entries(LEAVE_QUOTA).map(([type, quota]) => { const used = taken(type, 'Approved'), pending = taken(type, 'Pending'); return { type, quota, used, pending, left: Math.max(0, quota - used) } })
}

/* ---------------- salary advances ---------------- */
/** Advance recovered so far on a loan, from payslips on or after the date it was given. Pass `skip` to leave one payslip out. */
export function recovered(loan: Row, skip?: string) {
  return getRows('payroll').filter((p) => p.employee === loan.employee && p.id !== skip && String(p.payDate) > String(loan.issued)).reduce((a, p) => a + (+p.advance || 0), 0)
}
/** What a payslip should recover this month across the person's open advances. */
export function advanceDue(emp: string, payslipId?: string) {
  return getRows('loans').filter((l) => l.employee === emp && l.status !== 'Closed').reduce((a, l) => a + Math.max(0, Math.min(+l.emi || 0, (+l.amount || 0) - recovered(l, payslipId))), 0)
}

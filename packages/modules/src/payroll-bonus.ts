// HR Payroll: statutory bonus under the Payment of Bonus Act, 1965.
import { getRows, todayISO } from '@tb/core'
import { fyRange } from './payroll-tax'

/** Staff with salary (basic, standing in for basic plus DA) up to ₹21,000 a month are covered; bonus is 8.33% to 20% of salary counted on at most ₹7,000 a month (or the state minimum wage if higher). */
export const BONUS = { ceiling: 21000, cap: 7000, min: 8.33, max: 20 }
const RATE_KEY = 'tb-payroll-bonus-rate'
export const bonusRate = () => { const v = typeof localStorage !== 'undefined' ? +(localStorage.getItem(RATE_KEY) ?? '') : NaN; return v >= BONUS.min && v <= BONUS.max ? v : BONUS.min }
export const setBonusRate = (v: number) => { if (typeof localStorage !== 'undefined') localStorage.setItem(RATE_KEY, String(Math.min(BONUS.max, Math.max(BONUS.min, v)))) }
/** Bonus is paid within eight months of the year's close: 30 November after a April–March year. */
export const bonusDueBy = (fy: string) => `${+fy.slice(0, 4) + 1}-11-30`

/** One person's bonus for a financial year so far, from payslips already processed or paid. */
export function bonusFor(emp: string, fy: string, rate = bonusRate()) {
  const { from, to } = fyRange(fy)
  const all = getRows('payroll').filter((p) => p.employee === emp && String(p.payDate) >= from && String(p.payDate) <= to)
  const done = all.filter((p) => p.status !== 'Draft'), draft = all.filter((p) => p.status === 'Draft')
  const latest = [...all].sort((a, b) => String(b.payDate).localeCompare(String(a.payDate)))[0]
  const days = done.reduce((a, p) => a + (30 - Math.min(30, +p.lopDays || 0)), 0)
  const eligible = !!latest && (+latest.basic || 0) <= BONUS.ceiling && days >= 30
  const base = done.reduce((a, p) => a + Math.min(Math.round((+p.basic || 0) * (30 - Math.min(30, +p.lopDays || 0)) / 30), BONUS.cap), 0)
  const earned = eligible ? Math.round((base * rate) / 100) : 0
  const paid = done.reduce((a, p) => a + (+p.bonus || 0), 0), onRun = draft.reduce((a, p) => a + (+p.bonus || 0), 0)
  return { eligible, months: done.length, days, base, earned, paid, onRun, due: Math.max(0, earned - paid - onRun), basic: +latest?.basic || 0 }
}
export const isBonusMonth = (d = todayISO()) => ['10', '11'].includes(d.slice(5, 7))

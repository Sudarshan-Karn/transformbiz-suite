import { getRows, refLabel, moneyCompact, fmtDate, todayISO } from '@tb/core'
import type { Alert } from '@tb/core'
import { payProfile } from './collect'

/** Alerts for the Sales and Payments modules. They feed the top-bar bell and each module's landing page. */

type R = Record<string, any>
const sum = (rows: R[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w + 's'}`
const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
const OPEN = (l: R) => !['Won', 'Lost'].includes(l.stage)

export function salesAlerts(): Alert[] {
  const today = todayISO(), ls = getRows('leads') as R[], fu = getRows('followUps') as R[], qs = getRows('quotations') as R[]
  const open = ls.filter(OPEN)
  const pending = new Set(fu.filter((f) => f.status !== 'Done').map((f) => f.lead))
  const out: Alert[] = []
  for (const l of open.filter((l) => l.stage === 'Negotiation' && !pending.has(l.id)))
    out.push({ id: `sales-nostep-${l.id}`, level: 'critical', title: `${l.name} is in Negotiation with no next step`, detail: moneyCompact(+l.value), to: l.customer ? `/m/sales/p/customer-360?c=${l.customer}` : '/m/sales/e/leads' })
  const slipped = open.filter((l) => l.expectedClose && l.expectedClose < today)
  if (slipped.length) out.push({ id: `sales-slipped-${today}`, level: 'critical', title: `${plural(slipped.length, 'deal')} passed the close date and still open`, detail: `${moneyCompact(sum(slipped, 'value'))} needs a new date`, to: '/m/sales/e/leads' })
  for (const q of qs.filter((q) => q.status === 'Sent' && q.validUntil && q.validUntil >= today && q.validUntil <= addDays(3)))
    out.push({ id: `sales-quote-exp-${q.id}`, level: 'warn', title: `Quote ${q.number} to ${refLabel('customers', q.customer)} expires without an answer`, due: q.validUntil, detail: moneyCompact(+q.total), to: `/m/sales/p/customer-360?c=${q.customer}` })
  const late = fu.filter((f) => f.status === 'Overdue')
  if (late.length) out.push({ id: `sales-fu-late-${today}`, level: 'warn', title: `${plural(late.length, 'follow-up')} overdue`, to: '/m/sales/e/followUps' })
  const month = today.slice(0, 7), target = sum((getRows('salesTargets') as R[]).filter((t) => t.month === month), 'target')
  if (target) {
    const d = new Date(), pace = (target * d.getDate()) / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
    const wonM = sum(ls.filter((l) => l.stage === 'Won' && String(l.closedOn ?? '').startsWith(month)), 'value')
    if (wonM < pace * 0.9) out.push({ id: `sales-pace-${today}`, level: 'warn', title: `Sales are ${moneyCompact(pace - wonM)} behind this month's target pace`, detail: `${moneyCompact(wonM)} won of ${moneyCompact(target)}`, to: '/m/sales/p/insights' })
  }
  const cold = open.filter((l) => l.risk === 'High')
  if (cold.length) out.push({ id: `sales-cold-${today}`, level: 'info', title: `${moneyCompact(sum(cold, 'value'))} in ${plural(cold.length, 'deal')} has had no contact for 14+ days`, to: '/m/sales' })
  return out
}

export function paymentsAlerts(): Alert[] {
  const today = todayISO(), inv = getRows('invoices') as R[], rem = getRows('reminders') as R[], bank = getRows('bankTxns') as R[], customers = getRows('customers') as R[]
  const owing = inv.filter((i) => +i.balance > 0)
  const out: Alert[] = []
  for (const r of rem.filter((r) => r.promisedOn && r.promisedOn < today)) {
    const i = inv.find((x) => x.id === r.invoice); if (!i || +i.balance <= 0) continue
    out.push({ id: `pay-broken-${r.id}`, level: 'critical', title: `${refLabel('customers', i.customer)} promised ${moneyCompact(+r.promisedAmount || +i.balance)} by ${fmtDate(r.promisedOn)} and hasn't paid`, due: r.promisedOn, to: `/m/payments/p/customer-360?c=${i.customer}` })
  }
  const ninety = owing.filter((i) => i.ageBucket === '90+')
  if (ninety.length) out.push({ id: `pay-90-${today}`, level: 'critical', title: `${moneyCompact(sum(ninety, 'balance'))} is over 90 days overdue`, detail: plural(ninety.length, 'invoice'), to: '/m/payments/e/invoices' })
  for (const c of customers) {
    if (!(+c.creditLimit > 0)) continue
    const p = payProfile(c.id, inv)
    if (p.outstanding > +c.creditLimit) out.push({ id: `pay-limit-${c.id}`, level: 'warn', title: `${c.name} is over its ${moneyCompact(+c.creditLimit)} credit limit`, detail: 'Hold new orders until it pays', to: `/m/payments/p/customer-360?c=${c.id}` })
  }
  const review = bank.filter((b) => b.status !== 'Matched')
  if (review.length) out.push({ id: `pay-bank-${today}`, level: 'warn', title: `${plural(review.length, 'bank entry')} could not be matched to an invoice`, to: '/m/payments/e/bankTxns' })
  const failed = rem.filter((r) => r.status === 'Failed')
  if (failed.length) out.push({ id: `pay-failed-${today}`, level: 'info', title: `${plural(failed.length, 'reminder')} failed to deliver`, detail: 'Check the phone number or email', to: '/m/payments/e/reminders' })
  return out
}

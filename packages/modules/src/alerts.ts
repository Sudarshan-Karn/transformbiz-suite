import { getRows, refLabel, moneyCompact, fmtDate, todayISO } from '@tb/core'
import type { Alert } from '@tb/core'
import { payProfile, planStep } from './collect'
import { leadNudge, toCustomer, customerDuesNudge } from './nudge'

/** Alerts for the Sales and Payments modules. They feed the top-bar bell and each module's landing page. */

type R = Record<string, any>
const sum = (rows: R[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w + 's'}`
const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
/** Form 16A for a quarter (Indian FY) is due from the customer by these dates. */
export function form16aDue(paidOn: string) {
  const y = +paidOn.slice(0, 4), m = +paidOn.slice(5, 7)
  return m <= 3 ? `${y}-06-15` : m <= 6 ? `${y}-08-15` : m <= 9 ? `${y}-11-15` : `${y + 1}-02-15`
}
const OPEN = (l: R) => !['Won', 'Lost'].includes(l.stage)

export function salesAlerts(): Alert[] {
  const today = todayISO(), ls = getRows('leads') as R[], fu = getRows('followUps') as R[], qs = getRows('quotations') as R[]
  const open = ls.filter(OPEN)
  const pending = new Set(fu.filter((f) => f.status !== 'Done').map((f) => f.lead))
  const out: Alert[] = []
  for (const l of open.filter((l) => l.stage === 'Negotiation' && !pending.has(l.id)))
    out.push({ id: `sales-nostep-${l.id}`, level: 'critical', title: `${l.name} is in Negotiation with no next step`, detail: moneyCompact(+l.value), nudge: leadNudge(l, 'the next step on our discussion'), to: l.customer ? `/m/sales/p/customer-360?c=${l.customer}` : '/m/sales/e/leads' })
  const slipped = open.filter((l) => l.expectedClose && l.expectedClose < today)
  if (slipped.length) out.push({ id: `sales-slipped-${today}`, level: 'critical', title: `${plural(slipped.length, 'deal')} passed the close date and still open`, detail: `${moneyCompact(sum(slipped, 'value'))} needs a new date`, to: '/m/sales/e/leads' })
  for (const q of qs.filter((q) => q.status === 'Sent' && q.validUntil && q.validUntil >= today && q.validUntil <= addDays(3)))
    out.push({ id: `sales-quote-exp-${q.id}`, level: 'warn', title: `Quote ${q.number} to ${refLabel('customers', q.customer)} expires without an answer`, due: q.validUntil, detail: moneyCompact(+q.total), nudge: toCustomer(q.customer, `Quotation ${q.number}`, `Our quotation ${q.number} for ${moneyCompact(+q.total)} is valid until ${fmtDate(q.validUntil)}. Shall we confirm the order before it lapses, or is there anything you would like changed?`, `Quote ${q.number} expires ${fmtDate(q.validUntil)}`), to: `/m/sales/p/customer-360?c=${q.customer}` })
  const web = open.filter((l) => l.form && (l.createdOn ?? '') >= addDays(-1) && !fu.some((f) => f.lead === l.id && f.status === 'Done'))
  if (web.length) out.push({ id: `sales-web-${today}-${web.length}`, level: 'warn', title: `${web.length} website ${web.length === 1 ? 'enquiry' : 'enquiries'} waiting for a first call`, detail: web.slice(0, 3).map((l) => l.name).join(', '), to: '/m/sales/p/web-forms' })
  const late = fu.filter((f) => f.status === 'Overdue')
  if (late.length) out.push({ id: `sales-fu-late-${today}`, level: 'warn', title: `${plural(late.length, 'follow-up')} overdue`, to: '/m/sales/e/followUps' })
  const month = today.slice(0, 7), target = sum((getRows('salesTargets') as R[]).filter((t) => t.month === month), 'target')
  if (target) {
    const d = new Date(), pace = (target * d.getDate()) / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
    const wonM = sum(ls.filter((l) => l.stage === 'Won' && String(l.closedOn ?? '').startsWith(month)), 'value')
    if (wonM < pace * 0.9) out.push({ id: `sales-pace-${today}`, level: 'warn', title: `Sales are ${moneyCompact(pace - wonM)} behind this month's target pace`, detail: `${moneyCompact(wonM)} won of ${moneyCompact(target)}`, to: '/m/sales/p/insights' })
  }
  const cold = open.filter((l) => l.risk === 'High')
  if (cold.length) out.push({ id: `sales-cold-${today}`, level: 'info', title: `${moneyCompact(sum(cold, 'value'))} in ${plural(cold.length, 'deal')} has gone quiet for longer than its pipeline allows`, to: '/m/sales' })
  return out
}

export function paymentsAlerts(): Alert[] {
  const today = todayISO(), inv = getRows('invoices') as R[], rem = getRows('reminders') as R[], bank = getRows('bankTxns') as R[], customers = getRows('customers') as R[]
  const owing = inv.filter((i) => +i.balance > 0)
  const out: Alert[] = []
  for (const r of rem.filter((r) => r.promisedOn && r.promisedOn < today)) {
    const i = inv.find((x) => x.id === r.invoice); if (!i || +i.balance <= 0) continue
    out.push({ id: `pay-broken-${r.id}`, level: 'critical', title: `${refLabel('customers', i.customer)} promised ${moneyCompact(+r.promisedAmount || +i.balance)} by ${fmtDate(r.promisedOn)} and hasn't paid`, due: r.promisedOn, nudge: toCustomer(i.customer, `Payment promised for ${fmtDate(r.promisedOn)}: invoice ${i.number}`, `You had kindly promised to pay ${moneyCompact(+r.promisedAmount || +i.balance)} against invoice ${i.number} by ${fmtDate(r.promisedOn)}, and we have not received it yet. Could you please confirm when the payment will be made? If it has already gone, please share the reference.`, `Promise of ${fmtDate(r.promisedOn)} missed`), to: `/m/payments/p/customer-360?c=${i.customer}` })
  }
  const ninety = owing.filter((i) => i.ageBucket === '90+')
  if (ninety.length) out.push({ id: `pay-90-${today}`, level: 'critical', title: `${moneyCompact(sum(ninety, 'balance'))} is over 90 days overdue`, detail: plural(ninety.length, 'invoice'), nudge: new Set(ninety.map((i) => i.customer)).size === 1 ? customerDuesNudge(ninety[0].customer) : undefined, to: '/m/payments/e/invoices' })
  for (const c of customers) {
    if (!(+c.creditLimit > 0)) continue
    const p = payProfile(c.id, inv)
    if (p.outstanding > +c.creditLimit) out.push({ id: `pay-limit-${c.id}`, level: 'warn', title: `${c.name} is over its ${moneyCompact(+c.creditLimit)} credit limit`, detail: 'Hold new orders until it pays', nudge: customerDuesNudge(c.id), to: `/m/payments/p/customer-360?c=${c.id}` })
  }
  const review = bank.filter((b) => b.status !== 'Matched')
  if (review.length) out.push({ id: `pay-bank-${today}`, level: 'warn', title: `${review.length} bank ${review.length === 1 ? 'entry' : 'entries'} could not be matched to an invoice`, to: '/m/payments/e/bankTxns' })
  const plan = owing.filter((i) => planStep(i, rem))
  if (plan.length) out.push({ id: `pay-plan-${today}`, level: 'warn', title: `${plural(plan.length, 'reminder')} due today by your reminder plan`, detail: `${moneyCompact(sum(plan, 'balance'))} across ${plural(plan.length, 'invoice')}. Queue them from the desk`, to: '/m/payments' })
  const queued = rem.filter((r) => r.status === 'Scheduled' && r.scheduledOn && r.scheduledOn <= today)
  if (queued.length) out.push({ id: `pay-queued-${today}`, level: 'info', title: `${plural(queued.length, 'reminder')} queued and waiting for you to send`, to: '/m/payments' })
  const raise = (getRows('repeatBilling') as R[]).filter((b) => b.status === 'Active' && b.nextOn && b.nextOn <= today)
  if (raise.length) out.push({ id: `pay-repeat-${today}`, level: 'warn', title: `${plural(raise.length, 'repeat invoice')} to raise`, detail: `${moneyCompact(raise.reduce((a, b) => a + (+b.amount || 0) * (1 + (parseFloat(b.gstRate) || 0) / 100), 0))} incl. GST`, due: raise.map((b) => b.nextOn).sort()[0], to: '/m/payments/e/repeatBilling' })
  const tds = (getRows('payments') as R[]).filter((p) => +p.tds > 0 && p.form16a !== 'Received' && form16aDue(p.date) < today)
  if (tds.length) out.push({ id: `pay-16a-${today}`, level: sum(tds, 'tds') >= 5000 ? 'warn' : 'info', title: `${plural(tds.length, 'Form 16A')} overdue from customers`, detail: `${moneyCompact(sum(tds, 'tds'))} of TDS you can claim only once it shows in your 26AS`, to: '/m/payments/e/payments' })
  const advUnused = (getRows('advances') as R[]).filter((a) => +a.left > 0.5 && owing.some((i) => i.customer === a.customer))
  if (advUnused.length) out.push({ id: `pay-adv-${today}`, level: 'warn', title: `${plural(advUnused.length, 'customer advance')} can be set against open invoices`, detail: `${moneyCompact(sum(advUnused, 'left'))} paid in advance while the same customers show money due`, to: '/m/payments' })
  const chq = getRows('cheques') as R[]
  for (const q of chq.filter((q) => q.status === 'Bounced' && q.noticeBy && q.noticeBy >= today)) out.push({ id: `pay-bounce-${q.id}`, level: 'critical', title: `Cheque ${q.number} from ${refLabel('customers', q.customer)} bounced`, detail: `${moneyCompact(+q.amount)}. A Section 138 legal notice must be sent by ${fmtDate(q.noticeBy)}, 30 days from the bank memo`, due: q.noticeBy, nudge: toCustomer(q.customer, `Cheque ${q.number} returned unpaid`, `Your cheque ${q.number} for ${moneyCompact(+q.amount)} was returned unpaid by the bank. Please arrange the payment by bank transfer or UPI at the earliest and confirm once done.`, `Cheque ${q.number} bounced`), to: '/m/payments/e/cheques' })
  const toDeposit = chq.filter((q) => q.status === 'Held' && q.chequeDate <= today)
  if (toDeposit.length) out.push({ id: `pay-chq-${today}`, level: 'warn', title: `${plural(toDeposit.length, 'cheque')} to deposit today`, detail: `${moneyCompact(sum(toDeposit, 'amount'))}. Post-dated cheques that have reached their date`, to: '/m/payments/e/cheques' })
  const slow = chq.filter((q) => q.status === 'Deposited' && q.depositedOn && q.depositedOn <= addDays(-3))
  if (slow.length) out.push({ id: `pay-chqslow-${today}`, level: 'info', title: `${plural(slow.length, 'cheque')} deposited 3 or more days ago and not yet confirmed`, detail: 'Check your bank and mark each one cleared or bounced', to: '/m/payments/e/cheques' })
  // Section 269ST: ₹2 lakh or more in cash from one customer in one day, in the last 30 days.
  const cashDay = new Map<string, number>()
  for (const p of (getRows('payments') as R[]).filter((p) => p.mode === 'Cash' && p.date >= addDays(-30))) { const k = `${p.date}|${inv.find((i) => i.id === p.invoice)?.customer ?? ''}`; cashDay.set(k, (cashDay.get(k) ?? 0) + (+p.amount || 0)) }
  for (const a of (getRows('advances') as R[]).filter((a) => a.mode === 'Cash' && a.date >= addDays(-30))) { const k = `${a.date}|${a.customer}`; cashDay.set(k, (cashDay.get(k) ?? 0) + (+a.amount || 0)) }
  for (const [k, amt] of cashDay) if (amt >= 200000) { const [d, c] = k.split('|'); out.push({ id: `pay-269st-${k}`, level: 'critical', title: `${refLabel('customers', c)} paid ${moneyCompact(amt)} in cash on ${fmtDate(d)}`, detail: 'Section 269ST bars ₹2 lakh or more in cash from one person in a day; the penalty equals the amount. Talk to your CA', to: '/m/payments/p/collections' }) }
  // Paid all but a small amount (up to ₹500 and 5% of the invoice): usually bank charges or rounding to write off.
  const small = owing.filter((i) => +i.paid > 0 && +i.balance > 0.5 && +i.balance <= 500 && +i.balance <= 0.05 * (+i.total || 0))
  if (small.length) out.push({ id: `pay-small-${today}`, level: 'info', title: `${plural(small.length, 'invoice')} paid except for a small amount`, detail: `${moneyCompact(sum(small, 'balance'))} left in all. Write it off from the desk or ask the customer`, to: '/m/payments' })
  const soon = owing.filter((i) => i.status !== 'Overdue' && i.dueDate >= today && i.dueDate <= addDays(3))
  if (soon.length) out.push({ id: `pay-soon-${today}`, level: 'info', title: `${moneyCompact(sum(soon, 'balance'))} falls due in the next 3 days`, detail: plural(soon.length, 'invoice'), to: '/m/payments' })
  const failed = rem.filter((r) => r.status === 'Failed')
  if (failed.length) out.push({ id: `pay-failed-${today}`, level: 'info', title: `${plural(failed.length, 'reminder')} failed to deliver`, detail: 'Check the phone number or email', to: '/m/payments/e/reminders' })
  return out
}

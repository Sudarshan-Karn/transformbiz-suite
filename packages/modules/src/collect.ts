import { todayISO, daysBetween, refLabel, money, fmtDate } from '@tb/core'
import type { Row } from '@tb/core'

/** Shown in the demo; at setup it becomes the client's own UPI ID. */
export const UPI_ID = 'yourbusiness@upi'

type R = Record<string, any>
const sum = (rows: R[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null)

/** The text a customer would receive, so the owner sees exactly what goes out. */
export function reminderText(inv: R, channel: string, tone: string) {
  const who = refLabel('customers', inv.customer), late = Math.max(0, daysBetween(inv.dueDate, todayISO()))
  const open = tone === 'Final notice' ? `This is a final reminder that` : tone === 'Firm' ? `A reminder that` : `Hope you are well. Just a gentle reminder that`
  const pay = `Pay by UPI to ${UPI_ID} (amount ${money(inv.balance)}, note ${inv.number}), or by NEFT to the account on the invoice, and share the UTR once done.`
  const body = `${open} invoice ${inv.number} for ${money(inv.balance)} was due on ${fmtDate(inv.dueDate)}${late ? ` (${late} days ago)` : ''}. ${pay}`
  return channel === 'Email'
    ? `Subject: Payment reminder – ${inv.number}\n\nDear ${who} team,\n\n${body}\n\nThank you,\nAccounts, TransformBiz Demo Pvt. Ltd.`
    : `Hello ${who}. ${body} Thank you – Accounts, TransformBiz Demo`
}

/** A statement of every open invoice, the way it would go out on WhatsApp. */
export function statementText(customerId: string, invoices: R[]) {
  const who = refLabel('customers', customerId)
  const open = invoices.filter((i) => i.customer === customerId && +i.balance > 0).sort((a, b) => String(a.date).localeCompare(String(b.date)))
  const lines = open.map((i) => {
    const late = daysBetween(i.dueDate, todayISO())
    return `• ${i.number} of ${fmtDate(i.date)}: ${money(i.balance)}${late > 0 ? ` (${late} days overdue)` : ` (due ${fmtDate(i.dueDate)})`}`
  }).join('\n')
  return `Hello ${who}. Your account statement as of ${fmtDate(todayISO())}:\n\n${lines || 'Nothing outstanding. Thank you!'}\n\nTotal due: ${money(sum(open, 'balance'))}.${open.length ? ` Pay by UPI to ${UPI_ID} or by NEFT to the account on the invoice, and share the UTR once done.` : ''}\n\nAccounts, TransformBiz Demo Pvt. Ltd.`
}

/** How a customer buys and pays, worked out from their invoices. */
export function payProfile(customerId: string, invoices: R[]) {
  const mine = invoices.filter((i) => i.customer === customerId)
  const paid = mine.filter((i) => +i.collectDays > 0)
  const open = mine.filter((i) => +i.balance > 0), overdue = open.filter((i) => i.status === 'Overdue')
  const worst = overdue.reduce((m, i) => Math.max(m, daysBetween(i.dueDate, todayISO())), 0)
  const last = mine.map((i) => String(i.date)).sort().pop()
  return {
    invoices: mine.length, billed: sum(mine, 'total'), outstanding: sum(open, 'balance'), overdue: sum(overdue, 'balance'), overdueCount: overdue.length, worstLate: worst,
    /** average days from invoice to full payment */
    collect: avg(paid.map((i) => +i.collectDays)),
    /** average days paid after the due date (negative = early) */
    late: avg(paid.map((i) => +i.collectDays - daysBetween(i.date, i.dueDate))),
    lastInvoice: last, quietDays: last ? daysBetween(last, todayISO()) : null,
  }
}
export type PayProfile = ReturnType<typeof payProfile>

/** A 0–100 health score with the reasons behind it, so a manager can trust it. */
export function health(p: PayProfile, creditLimit: number, openDeals: number) {
  let score = 100; const why: string[] = []
  if (p.overdue > 0) { const d = Math.min(35, 10 + Math.round(p.worstLate / 3)); score -= d; why.push(`${money(p.overdue)} overdue, oldest ${p.worstLate} days`) }
  if (p.late != null && p.late > 30) { score -= 25; why.push(`usually pays ${p.late} days late`) } else if (p.late != null && p.late > 10) { score -= 12; why.push(`usually pays ${p.late} days late`) }
  const use = creditLimit > 0 ? p.outstanding / creditLimit : 0
  if (use > 1) { score -= 20; why.push(`over credit limit (${Math.round(use * 100)}% used)`) } else if (use > 0.8) { score -= 10; why.push(`${Math.round(use * 100)}% of credit limit used`) }
  if (p.quietDays != null && p.quietDays > 75) { score -= 15; why.push(`no order for ${p.quietDays} days`) }
  if (openDeals > 0) { score += 5; why.push(`${openDeals} open deal${openDeals === 1 ? '' : 's'}`) }
  if (!why.length) why.push('pays on time, within credit limit')
  score = Math.max(0, Math.min(100, score))
  return { score, label: score >= 75 ? 'Healthy' : score >= 50 ? 'Watch' : 'At risk', tone: (score >= 75 ? 'good' : score >= 50 ? 'warn' : 'bad') as 'good' | 'warn' | 'bad', why }
}

/** When an open invoice is likely to be paid: a promise if there is one, else the due date plus the customer's usual delay. */
export function expectedOn(inv: Row, p: PayProfile, promise?: string) {
  const today = todayISO()
  if (promise && promise >= today) return { date: promise, why: 'promised' as const }
  const od = daysBetween(inv.dueDate, today)
  if (od > 90) return { date: null, why: 'doubtful' as const }
  const d = new Date(inv.dueDate + 'T12:00:00'); d.setDate(d.getDate() + Math.max(0, p.late ?? 5))
  const iso = d.toISOString().slice(0, 10)
  return { date: iso < today ? (() => { const t = new Date(); t.setDate(t.getDate() + 7); return t.toISOString().slice(0, 10) })() : iso, why: iso < today ? 'chasing' as const : 'pattern' as const }
}

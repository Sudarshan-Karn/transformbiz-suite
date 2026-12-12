import { getRows, money, fmtDate, todayISO, daysBetween } from '@tb/core'
import type { Nudge, Row } from '@tb/core'

/* Who to message about a record, and what to say. Each module puts these on its alerts and
   record drawers; the shared MessageButton opens the user's own WhatsApp or mail app with the
   message typed in. Greeting and sign-off (sender and business name) are added by the dialog. */

const find = (entity: string, id?: string): Row | undefined => (id ? getRows(entity).find((r) => r.id === id) : undefined)
const party = (r: Record<string, any> | undefined) => ({ name: String(r?.contact || r?.name || ''), phone: r?.phone, email: r?.email })

export function toCustomer(id: string | undefined, subject: string, body: string, about?: string): Nudge | undefined {
  const c = find('customers', id); return c ? { to: party(c), kind: 'customer', subject, body, about: about ?? c.name } : undefined
}
export function toSupplier(id: string | undefined, subject: string, body: string, about?: string): Nudge | undefined {
  const v = find('vendors', id); return v ? { to: party(v), kind: 'supplier', subject, body, about: about ?? v.name } : undefined
}
export function toEmployee(id: string | undefined, subject: string, body: string, about?: string): Nudge | undefined {
  const e = find('employees', id); return e ? { to: { name: e.name, phone: e.phone, email: e.email }, kind: 'employee', subject, body, about } : undefined
}
/** An employee picked by name (some registers keep the name, not a link). */
export function employeeIdByName(name?: string) {
  const n = String(name ?? '').trim().toLowerCase(); return n ? getRows('employees').find((e) => String(e.name).toLowerCase() === n)?.id : undefined
}

/* ---------------- ready-made messages ---------------- */

/** Payment reminder for an invoice with money still due. */
export function invoiceNudge(i: Row): Nudge | undefined {
  const bal = +i.balance || 0
  if (bal <= 0) return toCustomer(i.customer, `Invoice ${i.number}`, `This is about invoice ${i.number} dated ${fmtDate(i.date)} for ${money(+i.total || 0)}.`, `Invoice ${i.number}`)
  const late = i.dueDate ? daysBetween(i.dueDate, todayISO()) : 0
  const when = late > 0 ? `was due on ${fmtDate(i.dueDate)} and is now ${late} day${late === 1 ? '' : 's'} overdue` : i.dueDate ? `falls due on ${fmtDate(i.dueDate)}` : 'is still open'
  return toCustomer(i.customer, `Payment ${late > 0 ? 'overdue' : 'reminder'}: invoice ${i.number}`,
    `A balance of ${money(bal)} on invoice ${i.number} ${when}. Could you please arrange the payment, or let me know the date we can expect it? If you have already paid, please share the payment reference and I will update our records.`,
    `Invoice ${i.number}: ${money(bal)} ${late > 0 ? `${late} days overdue` : 'due'}`)
}

/** All open invoices for one customer, as a statement-style reminder. */
export function customerDuesNudge(customerId: string): Nudge | undefined {
  const open = getRows('invoices').filter((i) => i.customer === customerId && +i.balance > 0).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))
  if (!open.length) return toCustomer(customerId, 'Following up', 'I wanted to follow up with you. Is there anything you need from us at the moment?')
  const total = open.reduce((a, i) => a + (+i.balance || 0), 0), t = todayISO()
  const lines = open.slice(0, 8).map((i) => `• ${i.number}: ${money(+i.balance)}, ${i.dueDate && i.dueDate < t ? `overdue since ${fmtDate(i.dueDate)}` : `due ${fmtDate(i.dueDate)}`}`).join('\n')
  return toCustomer(customerId, `Payment reminder: ${money(total)} due`, `As per our records, ${money(total)} is due from you:\n${lines}${open.length > 8 ? `\n• and ${open.length - 8} more` : ''}\n\nCould you please arrange the payment or share the date we can expect it? If you have already paid, please send the reference so I can update our records.`, `${open.length} open invoice${open.length > 1 ? 's' : ''}, ${money(total)}`)
}

/** Chase a purchase order with the supplier: delivery, or confirmation if it was just sent. */
export function poNudge(p: Row): Nudge | undefined {
  const items = String(p.items || 'the items ordered'), t = todayISO()
  const late = p.expected && p.expected < t && p.status === 'Ordered'
  const body = late
    ? `Our purchase order ${p.number} (${items}) was expected on ${fmtDate(p.expected)} and has not reached us yet. Please share the dispatch status and the date we can expect delivery.`
    : p.status === 'Draft' || p.status === 'Approved'
      ? `We have a purchase requirement for ${items}. Please confirm the price, availability and the earliest delivery date so we can place the order (${p.number}).`
      : `This is about our purchase order ${p.number} (${items})${p.expected ? `, expected on ${fmtDate(p.expected)}` : ''}. Please confirm it is on schedule.`
  return toSupplier(p.supplier, `${late ? 'Delivery overdue' : 'Purchase order'}: ${p.number}`, body, `${p.number}${late ? `, due ${fmtDate(p.expected)}` : ''}`)
}

/** Remind an employee about a task before (or after) it slips. */
export function taskNudge(employeeId: string | undefined, task: string, due?: string, extra?: string): Nudge | undefined {
  const t = todayISO(), late = due ? daysBetween(due, t) : 0
  const when = !due ? '' : late > 0 ? ` was due on ${fmtDate(due)} and is ${late} day${late === 1 ? '' : 's'} late` : late === 0 ? ' is due today' : ` is due on ${fmtDate(due)}`
  return toEmployee(employeeId, `${late > 0 ? 'Overdue' : 'Reminder'}: ${task}`, `${due ? `A reminder that "${task}"${when}.` : `A reminder about "${task}".`} ${late > 0 ? 'Please finish it as a priority, or tell me what is holding it up.' : 'Please keep it on your priority list, and tell me early if anything could delay it.'}${extra ? ` ${extra}` : ''}`, `${task}${due ? `, ${late > 0 ? `${late} days late` : `due ${fmtDate(due)}`}` : ''}`)
}

/** Someone whose phone and email sit on the record itself, e.g. a sales lead or a customer contact. */
export function toPerson(r: Record<string, any> | undefined, kind: Nudge['kind'], subject: string, body: string, about?: string): Nudge | undefined {
  return r ? { to: party(r), kind, subject, body, about } : undefined
}
/** Follow up on an open deal with the lead's contact person. */
export function leadNudge(l: Record<string, any> | undefined, step?: string): Nudge | undefined {
  if (!l) return undefined
  return toPerson(l, 'customer', `Following up${l.name ? `: ${l.name}` : ''}`,
    step ? `I am following up on our last conversation (next step: ${step.charAt(0).toLowerCase() + step.slice(1)}). Could you let me know a convenient time to talk, or share where things stand on your side?` : 'I am following up on our recent discussion. Could you let me know where things stand on your side, and a good time to talk next?', `${l.name}${l.stage ? `, ${l.stage}` : ''}`)
}

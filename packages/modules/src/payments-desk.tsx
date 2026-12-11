import { useState, type ReactNode } from 'react'
import {
  useRows, getEntity, refLabel, save, useAuth, permsFor, Link, PageHeader, Panel, Brief, Hl, BarRows, SegBar, Modal, Button, C,
  waLink, mailLink, MetricRow, WorkArea, AlertList, Timeline, money, moneyCompact, fmtDate, daysBetween, todayISO,
} from '@tb/core'
import type { TimelineItem } from '@tb/core'
import { paymentsAlerts } from './alerts'
import { reminderText, statementText, payProfile, expectedOn } from './collect'

type R = Record<string, any>
const sum = (rows: R[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w + 's'}`
const Item = ({ children, last }: { children: ReactNode; last?: boolean }) => <li className={`flex items-center gap-3 py-3 ${last ? '' : 'border-b border-line'}`}>{children}</li>
const Mini = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button onClick={onClick} data-action className="rounded-md border border-line2 bg-surface px-2.5 py-1 text-[12.5px] font-medium transition hover:border-accent hover:text-accent-ink">{children}</button>
)
const Nothing = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-[13.5px] text-mute">{children}</p>
const more = (to: string, label: string) => <Link to={to} className="text-accent-ink underline-offset-2 hover:underline">{label}</Link>
const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

/** Collections desk: what is owed, what will come in and when, who promised, and who to chase today. */
export function CollectionsDesk() {
  const inv = useRows('invoices'), pay = useRows('payments'), rem = useRows('reminders'), customers = useRows('customers')
  const { user } = useAuth()
  const [msg, setMsg] = useState('')
  const can = (k: string) => { const e = getEntity(k); return !!e && !!user && permsFor(e, user.role).includes('create') }
  const today = todayISO()
  const owing = inv.filter((i) => +i.balance > 0), overdue = owing.filter((i) => i.status === 'Overdue').sort((a, b) => b.balance - a.balance)
  const paid = inv.filter((i) => +i.collectDays > 0), dso = paid.length ? Math.round(sum(paid, 'collectDays') / paid.length) : 0
  const prof = new Map(customers.map((c) => [c.id, payProfile(c.id, inv)]))
  const promiseOf = (invId: string) => rem.filter((r) => r.invoice === invId && r.promisedOn).map((r) => r.promisedOn as string).sort().pop()

  // When the money will come in: a promise if there is one, else each customer's own payment habit.
  const weeks = [{ label: 'This week', to: addDays(6) }, { label: 'Next week', to: addDays(13) }, { label: 'In 3 weeks', to: addDays(20) }, { label: 'In 4 weeks', to: addDays(27) }]
  const fc = weeks.map((w) => ({ ...w, value: 0, n: 0 })); let later = 0, doubtful = 0, promised = 0
  for (const i of owing) {
    const p = prof.get(i.customer); if (!p) continue
    const e = expectedOn(i, p, promiseOf(i.id))
    if (!e.date) { doubtful += +i.balance; continue }
    if (e.why === 'promised') promised += +i.balance
    const slot = fc.find((w) => e.date! <= w.to)
    if (slot) { slot.value += +i.balance; slot.n++ } else later += +i.balance
  }
  const in4 = fc.reduce((a, w) => a + w.value, 0)

  const promises = rem.filter((r) => r.promisedOn).map((r) => ({ r, i: inv.find((x) => x.id === r.invoice) })).filter((x) => x.i && +x.i.balance > 0)
  const upcoming = promises.filter((x) => x.r.promisedOn >= today).sort((a, b) => a.r.promisedOn.localeCompare(b.r.promisedOn))
  const bucket = (b: string) => sum(owing.filter((i) => i.ageBucket === b), 'balance')
  const collectedM = sum(pay.filter((p) => String(p.date).startsWith(today.slice(0, 7))), 'amount')

  const alerts = paymentsAlerts()
  const c360 = (id?: string) => (id ? `/m/payments/p/customer-360?c=${id}` : undefined)
  const custOf = (invId: string) => inv.find((i) => i.id === invId)?.customer
  const events: TimelineItem[] = [
    ...pay.filter((p) => p.date <= today).map((p) => ({ id: `p-${p.id}`, at: p.date, title: <>{refLabel('customers', custOf(p.invoice))} paid {moneyCompact(+p.amount)}</>, detail: p.mode, tone: 'green' as const, to: c360(custOf(p.invoice)) })),
    ...rem.filter((r) => r.status !== 'Scheduled' && r.scheduledOn <= today).map((r) => ({ id: `r-${r.id}`, at: r.scheduledOn, title: <>{r.channel} reminder for {refLabel('invoices', r.invoice)}</>, detail: `${r.status}${r.promisedOn ? `, promised ${fmtDate(r.promisedOn)}` : ''}`, tone: r.status === 'Failed' ? 'red' as const : 'amber' as const, to: c360(custOf(r.invoice)) })),
    ...inv.filter((i) => i.date <= today).map((i) => ({ id: `i-${i.id}`, at: i.date, title: <>Invoice {i.number} to {refLabel('customers', i.customer)}</>, detail: moneyCompact(+i.total), tone: 'blue' as const, to: c360(i.customer) })),
  ]

  const [draft, setDraft] = useState<{ title: string; body: string; save?: R; to?: R; channel?: string } | null>(null)
  const chase = (i: R, channel: string) => {
    const late = daysBetween(i.dueDate, today), tone = late > 45 ? 'Final notice' : late > 20 ? 'Firm' : 'Gentle'
    const body = reminderText(i, channel, tone)
    setDraft({ title: `${channel} reminder to ${refLabel('customers', i.customer)}`, body, channel, to: customers.find((c) => c.id === i.customer), save: { message: `${tone} reminder for ${i.number}`, invoice: i.id, channel, tone, scheduledOn: today, status: 'Sent' } })
  }
  const send = () => {
    if (!draft) return
    const c = draft.to
    const url = draft.channel === 'Email' ? (c?.email ? mailLink(c.email, draft.title, draft.body) : '') : c?.phone ? waLink(c.phone, draft.body) : ''
    if (url) window.open(url, '_blank', 'noopener')
    if (draft.save) save(getEntity('reminders')!, { ...draft.save, body: draft.body }, user!.name)
    setMsg(url ? 'Opened with the message ready. Press send there.' : draft.save ? 'Reminder marked as sent' : 'Statement marked as shared'); setTimeout(() => setMsg(''), 2400)
    setDraft(null)
  }

  return (
    <div>
      <PageHeader kicker="Customer Payment Manager" title="Collections desk" />
      {msg && <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-2.5 text-[13px] text-paper shadow-lg">{msg}</div>}
      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft?.title ?? ''}
        footer={<><Button onClick={() => setDraft(null)}>Cancel</Button><Button variant="primary" onClick={send}>{draft?.channel === 'Email' ? 'Open in mail' : 'Open in WhatsApp'}</Button></>}>
        <p className="mb-2 text-[12.5px]">This is the exact message the customer gets, with your UPI ID. You can edit it. The button opens your own WhatsApp or mail with it typed in, and you press send there.</p>
        <textarea value={draft?.body ?? ''} onChange={(e) => draft && setDraft({ ...draft, body: e.target.value })} rows={9} className="input !text-[13px]" />
      </Modal>

      <Brief kicker="Receivables">
        <Hl>{moneyCompact(sum(owing, 'balance'))}</Hl> is owed to you and <Hl tone="bad">{moneyCompact(sum(overdue, 'balance'))}</Hl> of it is overdue.{' '}
        Expect about <Hl tone="good">{moneyCompact(in4)}</Hl> in the next four weeks.
      </Brief>

      <MetricRow className="mb-5" metrics={[
        { label: 'Outstanding', value: moneyCompact(sum(owing, 'balance')), sub: plural(owing.length, 'open invoice'), icon: 'receipt', to: '/m/payments/e/invoices' },
        { label: 'Overdue', value: moneyCompact(sum(overdue, 'balance')), sub: `${plural(overdue.length, 'invoice')} past due`, icon: 'alert', tone: overdue.length ? 'red' : undefined, to: '/m/payments/e/invoices' },
        { label: 'Expected in 4 weeks', value: moneyCompact(in4), sub: promised ? `${moneyCompact(promised)} of it promised` : 'From each customer’s payment habit', icon: 'cash', tone: 'green' },
        { label: 'Days to collect', value: `${dso}d`, sub: `Goal 45 · ${moneyCompact(collectedM)} in this month`, icon: 'clock', tone: dso <= 45 ? 'green' : 'amber' },
      ]} />

      <WorkArea aside={<>
          <Panel title="Alerts" kicker={alerts.length ? `${alerts.length} open` : 'All clear'} pad={false}><AlertList alerts={alerts} limit={5} /></Panel>
          <Panel title="Promises to pay" kicker={upcoming.length ? `${moneyCompact(upcoming.reduce((a, x) => a + (+x.r.promisedAmount || +x.i!.balance), 0))} promised` : 'None open'} action={more('/m/payments/e/reminders', 'Log one →')} pad={false}>
            {upcoming.length === 0 ? <Nothing>No open promises. Log one from a reminder when a customer replies.</Nothing> : (
              <ul className="px-5">
                {upcoming.slice(0, 5).map(({ r, i }, k, a) => (
                  <Item key={r.id} last={k === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{refLabel('customers', i!.customer)}</p><p className="text-[12px] text-mute">{i!.number} · by {fmtDate(r.promisedOn)}</p></div>
                    <span className="mono text-[13px]">{moneyCompact(+r.promisedAmount || +i!.balance)}</span>
                  </Item>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Collections timeline" kicker="Latest first" pad={false} action={more('/m/payments/p/customer-360', 'Customer 360 →')}><Timeline items={events} limit={9} /></Panel>
        </>}>
          <Panel title="Chase list" kicker="Biggest overdue first" action={more('/m/payments/e/invoices', 'All invoices →')} pad={false}>
            {overdue.length === 0 ? <Nothing>No overdue invoices.</Nothing> : (
              <ul className="px-5">
                {overdue.slice(0, 6).map((i, k, a) => { const p = prof.get(i.customer); return (
                  <Item key={i.id} last={k === a.length - 1}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium"><Link to={`/m/payments/p/customer-360?c=${i.customer}`} className="hover:underline">{refLabel('customers', i.customer)}</Link></p>
                      <p className="text-[12.5px] text-mute">{i.number} · <span style={{ color: C.bad }}>{daysBetween(i.dueDate, today)}d overdue</span>{p?.late != null ? ` · usually pays ${p.late > 0 ? `${p.late}d late` : 'on time'}` : ''}</p>
                    </div>
                    <span className="mono text-[13.5px]">{money(i.balance)}</span>
                    {can('reminders') && <div className="flex gap-1.5"><Mini onClick={() => chase(i, 'WhatsApp')}>WhatsApp</Mini><Mini onClick={() => chase(i, 'Email')}>Email</Mini></div>}
                  </Item>) })}
              </ul>
            )}
          </Panel>
          <Panel title="When the money will come in" kicker="Next four weeks, from promises and each customer’s habit">
            <BarRows format={moneyCompact} color={C.good} rows={[...fc.map((w) => ({ label: w.label, value: w.value, right: <>{moneyCompact(w.value)} <span className="text-faint">· {w.n}</span></> })),
              { label: 'Later', value: later, color: C.mute }, { label: 'Doubtful (90+ days)', value: doubtful, color: C.bad }]} />
          </Panel>
          <Panel title="Who owes you, and for how long" kicker="Ageing">
            <SegBar format={moneyCompact} parts={[
              { label: 'Not yet due', value: bucket('Current'), color: C.good }, { label: '1–30 days', value: bucket('1-30'), color: '#b8a24a' },
              { label: '31–60 days', value: bucket('31-60'), color: C.warn }, { label: '61–90 days', value: bucket('61-90'), color: '#c4501c' }, { label: '90+ days', value: bucket('90+'), color: C.bad },
            ]} />
          </Panel>
          {overdue[0] && <button onClick={() => setDraft({ title: `Statement for ${refLabel('customers', overdue[0].customer)}`, body: statementText(overdue[0].customer, inv), channel: 'WhatsApp', to: customers.find((c) => c.id === overdue[0].customer) })} className="card block w-full p-4 text-left transition hover:border-accent">
            <p className="kicker !text-accent-ink">Account statement</p>
            <p className="mt-1 text-[14px] font-semibold">Send {refLabel('customers', overdue[0].customer)} every open invoice in one message</p>
            <p className="mt-1 text-[12.5px] text-mute">Preview the WhatsApp statement before it goes.</p>
          </button>}
      </WorkArea>
    </div>
  )
}

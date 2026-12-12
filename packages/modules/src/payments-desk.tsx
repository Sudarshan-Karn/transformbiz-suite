import { useState, type ReactNode } from 'react'
import {
  useRows, getEntity, refLabel, save, useAuth, permsFor, Link, PageHeader, Panel, Brief, Hl, BarRows, SegBar, Modal, Button, C,
  waLink, mailLink, MetricRow, WorkArea, AlertList, Timeline, money, moneyCompact, fmtDate, daysBetween, todayISO, download, lastMonths,
} from '@tb/core'
import type { TimelineItem } from '@tb/core'
import { paymentsAlerts } from './alerts'
import { reminderText, statementText, payProfile, expectedOn, planStep, planReminder } from './collect'
import { repeatInvoice, nextAfterRaise, quarterOf, advanceLeft, lateInterest, smallLeft } from './payments'

type R = Record<string, any>
const sum = (rows: R[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w + 's'}`
const Item = ({ children, last }: { children: ReactNode; last?: boolean }) => <li className={`flex items-center gap-3 py-3 ${last ? '' : 'border-b border-line'}`}>{children}</li>
const Mini = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button onClick={onClick} data-action className="rounded-md border border-line2 bg-surface px-2.5 py-1 text-[12.5px] font-medium transition hover:border-accent hover:text-accent-ink">{children}</button>
)
const Nothing = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-[13.5px] text-mute">{children}</p>
const more = (to: string, label: string) => <Link to={to} className="text-accent-ink underline-offset-2 hover:underline">{label}</Link>
const PLAN_TEXT = '3 days before due, on the day, then 7, 21 and 45 days late'
const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

/** Collections desk: what is owed, what will come in and when, who promised, and who to chase today. */
export function CollectionsDesk() {
  const inv = useRows('invoices'), pay = useRows('payments'), rem = useRows('reminders'), customers = useRows('customers'), repeat = useRows('repeatBilling'), cns = useRows('creditNotes'), dns = useRows('debitNotes'), adv = useRows('advances'), chq = useRows('cheques')
  const { user } = useAuth()
  const [msg, setMsg] = useState('')
  const can = (k: string) => { const e = getEntity(k); return !!e && !!user && permsFor(e, user.role).includes('create') }
  const today = todayISO()
  const custOf = (invId: string) => inv.find((i) => i.id === invId)?.customer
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
  // Cash in = receipts against invoices + advances received (money set off from an advance is not counted twice).
  const cash = [...pay, ...adv]
  const collectedM = sum(cash.filter((p) => String(p.date).startsWith(today.slice(0, 7))), 'amount')
  const months = lastMonths(6), byMonth = months.map((m) => sum(cash.filter((p) => String(p.date).startsWith(m.key)), 'amount'))
  // Same days of last month, so the comparison is fair early in the month.
  const lmKey = months[months.length - 2]?.key ?? '', dayNo = today.slice(8, 10)
  const lastSoFar = sum(cash.filter((p) => String(p.date).startsWith(lmKey) && String(p.date).slice(8, 10) <= dayNo), 'amount')
  const collDelta = lastSoFar > 0 ? ((collectedM - lastSoFar) / lastSoFar) * 100 : undefined

  // Reminder plan: invoices that reached a step today with no reminder yet, and reminders queued but not sent.
  const custOfInv = (i: R) => customers.find((c) => c.id === i.customer)
  const planDue = owing.map((i) => ({ i, step: planStep(i, rem) })).filter((x) => x.step).sort((a, b) => b.i.balance - a.i.balance)
  const queued = rem.filter((r) => r.status === 'Scheduled' && r.scheduledOn && r.scheduledOn <= today)
  const toRaise = repeat.filter((b) => b.status === 'Active' && b.nextOn && b.nextOn <= today)
  const tdsOpen = pay.filter((p) => +p.tds > 0 && p.form16a !== 'Received')
  const tdsByCust = [...tdsOpen.reduce((m, p) => { const c = custOf(p.invoice) ?? ''; const x = m.get(c) ?? { c, amt: 0, n: 0, q: new Set<string>() }; x.amt += +p.tds; x.n++; x.q.add(quarterOf(p.date)); return m.set(c, x) }, new Map<string, { c: string; amt: number; n: number; q: Set<string> }>()).values()].sort((a, b) => b.amt - a.amt)

  // Advances still with you, and the oldest open invoice of the same customer to set each one against.
  const advOpen = adv.map((a) => ({ a, left: advanceLeft(a), inv: owing.filter((i) => i.customer === a.customer).sort((x, y) => String(x.date).localeCompare(String(y.date)))[0] })).filter((x) => x.left > 0.5).sort((x, y) => Number(!!y.inv) - Number(!!x.inv) || y.left - x.left)
  const advMatch = advOpen.filter((x) => x.inv)
  // Late-payment interest at 18% a year on invoices over 30 days late that have not been charged interest yet.
  const charged = new Set(dns.filter((d) => d.reason === 'Interest on late payment').map((d) => d.invoice))
  const interest = overdue.filter((i) => daysBetween(i.dueDate, today) > 30 && !charged.has(i.id)).map((i) => ({ i, ...lateInterest(i) })).filter((x) => x.amount >= 100).sort((a, b) => b.amount - a.amount)
  const setOff = (a: R, i: R, left: number) => {
    const e = getEntity('advances'); if (!e || !user) return
    const amount = Math.round(Math.min(left, +i.balance) * 100) / 100
    save(e, { ...a, uses: [...(a.uses ?? []), { invoice: i.id, amount, date: today }] }, user.name, 'set off')
    flash(`${money(amount)} of ${a.code} set against ${i.number}`)
  }
  const chargeInterest = (x: { i: R; days: number; amount: number }) => {
    const e = getEntity('debitNotes'); if (!e || !user) return
    const rate = String((x.i.lines ?? [])[0]?.gstRate ?? 18)
    save(e, { invoice: x.i.id, customer: x.i.customer, date: today, reason: 'Interest on late payment', taxable: x.amount, gstRate: ['0', '5', '18', '40'].includes(rate) ? rate : '18', note: `Interest at 18% a year for ${x.days} days past the due date of ${x.i.number}.` }, user.name)
    flash(`Debit note raised on ${x.i.number}. Share it with the customer from Debit Notes.`)
  }

  // Invoices paid except for a small amount (bank charges, rounding): close them with a write-off.
  const small = owing.filter(smallLeft).sort((a, b) => +b.balance - +a.balance)
  const writeOff = (i: R) => {
    const e = getEntity('writeOffs'); if (!e || !user) return
    const amount = Math.round(+i.balance * 100) / 100
    save(e, { invoice: i.id, customer: i.customer, date: today, amount, reason: amount < 10 ? 'Rounding' : 'Bank charges', note: `Left unpaid after the customer’s payment on ${i.number}.` }, user.name)
    flash(`${money(amount)} written off. ${i.number} now shows as paid.`)
  }

  // Cheques in hand: deposit the ones that have reached their date, confirm the ones in the bank, watch bounces.
  const chqDeposit = chq.filter((q) => q.status === 'Held' && q.chequeDate <= today), chqWaiting = chq.filter((q) => q.status === 'Deposited'), chqBounced = chq.filter((q) => q.status === 'Bounced' && q.noticeBy >= today)
  const chqLater = chq.filter((q) => q.status === 'Held' && q.chequeDate > today).sort((a, b) => a.chequeDate.localeCompare(b.chequeDate))
  const chqRows = [...chqBounced.map((q) => ({ q, tag: `Bounced · notice by ${fmtDate(q.noticeBy)}`, color: C.bad })), ...chqDeposit.map((q) => ({ q, tag: 'Deposit today', color: C.warn })),
    ...chqWaiting.map((q) => ({ q, tag: `In bank since ${fmtDate(q.depositedOn)}`, color: C.mute })), ...chqLater.map((q) => ({ q, tag: `Dated ${fmtDate(q.chequeDate)}`, color: C.good }))]

  const alerts = paymentsAlerts()
  const c360 = (id?: string) => (id ? `/m/payments/p/customer-360?c=${id}` : undefined)
  const events: TimelineItem[] = [
    ...pay.filter((p) => p.date <= today).map((p) => ({ id: `p-${p.id}`, at: p.date, title: <>{refLabel('customers', custOf(p.invoice))} paid {moneyCompact(+p.amount)}</>, detail: p.mode, tone: 'green' as const, to: c360(custOf(p.invoice)) })),
    ...rem.filter((r) => r.status !== 'Scheduled' && r.scheduledOn <= today).map((r) => ({ id: `r-${r.id}`, at: r.scheduledOn, title: <>{r.channel} reminder for {refLabel('invoices', r.invoice)}</>, detail: `${r.status}${r.promisedOn ? `, promised ${fmtDate(r.promisedOn)}` : ''}`, tone: r.status === 'Failed' ? 'red' as const : 'amber' as const, to: c360(custOf(r.invoice)) })),
    ...inv.filter((i) => i.date <= today).map((i) => ({ id: `i-${i.id}`, at: i.date, title: <>Invoice {i.number} to {refLabel('customers', i.customer)}</>, detail: moneyCompact(+i.total), tone: 'blue' as const, to: c360(i.customer) })),
    ...dns.filter((d) => d.date <= today).map((d) => ({ id: `d-${d.id}`, at: d.date, title: <>Debit note {d.number} to {refLabel('customers', d.customer)}</>, detail: `${d.reason}, ${moneyCompact(+d.total)}`, tone: 'amber' as const, to: c360(d.customer) })),
    ...adv.filter((a) => a.date <= today).map((a) => ({ id: `a-${a.id}`, at: a.date, title: <>{refLabel('customers', a.customer)} paid {moneyCompact(+a.amount)} in advance</>, detail: `${a.mode}, ${a.status}`, tone: 'green' as const, to: c360(a.customer) })),
    ...cns.filter((c) => c.date <= today).map((c) => ({ id: `c-${c.id}`, at: c.date, title: <>Credit note {c.number} to {refLabel('customers', c.customer)}</>, detail: `${c.reason}, ${moneyCompact(+c.total)}`, tone: 'violet' as const, to: c360(c.customer) })),
  ]

  const [draft, setDraft] = useState<{ title: string; body: string; save?: R; to?: R; channel?: string; existing?: R } | null>(null)
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 2600) }
  const queueAll = () => {
    const e = getEntity('reminders'); if (!e || !user) return
    for (const { i, step } of planDue) save(e, planReminder(i, step!, custOfInv(i)), user.name, 'queued')
    flash(`${plural(planDue.length, 'reminder')} queued for today. Open each one below to send it.`)
  }
  const raiseAll = () => {
    const ie = getEntity('invoices'), be = getEntity('repeatBilling'); if (!ie || !be || !user) return
    for (const b of toRaise) { save(ie, repeatInvoice(b), user.name); save(be, { ...b, ...nextAfterRaise(b) }, user.name, 'raised') }
    flash(`${plural(toRaise.length, 'invoice')} raised from repeat billing. They are in Invoices.`)
  }
  const openQueued = (r: R) => {
    const i = inv.find((x) => x.id === r.invoice); if (!i) return
    setDraft({ title: `${r.channel} reminder to ${refLabel('customers', i.customer)}`, body: r.body || reminderText(i, r.channel, r.tone), channel: r.channel, to: custOfInv(i), existing: r })
  }
  const ageingCsv = () => {
    const B = ['Current', '1-30', '31-60', '61-90', '90+'], q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const rows = customers.map((c) => { const mine = owing.filter((i) => i.customer === c.id); return { c, b: B.map((k) => sum(mine.filter((i) => i.ageBucket === k), 'balance')), t: sum(mine, 'balance'), n: mine.length } }).filter((x) => x.t > 0).sort((a, b) => b.t - a.t)
    const out = [['Customer', 'GSTIN', 'Open invoices', 'Not yet due', '1-30 days', '31-60 days', '61-90 days', '90+ days', 'Total due'], ...rows.map((x) => [x.c.name, x.c.gstin, x.n, ...x.b.map((v) => v.toFixed(2)), x.t.toFixed(2)]),
      ['Total', '', owing.length, ...B.map((k) => bucket(k).toFixed(2)), sum(owing, 'balance').toFixed(2)]]
    download(`Receivables_ageing_${today}.csv`, out.map((r) => r.map(q).join(',')).join('\n'))
    flash('Ageing report downloaded')
  }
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
    if (draft.existing) save(getEntity('reminders')!, { ...draft.existing, body: draft.body, status: 'Sent', scheduledOn: today }, user!.name, 'sent')
    flash(url ? 'Opened with the message ready. Press send there.' : draft.save || draft.existing ? 'No phone or email on file, so it is marked as sent. Add the contact in Customers.' : 'Statement marked as shared')
    setDraft(null)
  }

  return (
    <div>
      <PageHeader kicker="Customer Payment Manager" title="Collections desk" actions={<>
        <Button onClick={ageingCsv} icon="sheet">Ageing report</Button>
        {toRaise.length > 0 && can('invoices') && <Button onClick={raiseAll} icon="history">Raise {plural(toRaise.length, 'repeat invoice')}</Button>}
        {planDue.length > 0 && can('reminders') && <Button variant="primary" onClick={queueAll} icon="send">Queue today’s {plural(planDue.length, 'reminder')}</Button>}
      </>} />
      {msg && <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-2.5 text-[13px] text-paper shadow-lg">{msg}</div>}
      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft?.title ?? ''}
        footer={<><Button onClick={() => setDraft(null)}>Cancel</Button><Button variant="primary" onClick={send}>{draft?.channel === 'Email' ? 'Open in mail' : 'Open in WhatsApp'}</Button></>}>
        <p className="mb-2 text-[12.5px]">This is the exact message the customer gets, with your UPI ID. You can edit it. The button opens your own WhatsApp or mail with it typed in, and you press send there.</p>
        <textarea value={draft?.body ?? ''} onChange={(e) => draft && setDraft({ ...draft, body: e.target.value })} rows={9} className="input !text-[13px]" />
      </Modal>

      <Brief kicker="Receivables">
        <Hl>{moneyCompact(sum(owing, 'balance'))}</Hl> is owed to you and <Hl tone="bad">{moneyCompact(sum(overdue, 'balance'))}</Hl> of it is overdue.{' '}
        Expect about <Hl tone="good">{moneyCompact(in4)}</Hl> in the next four weeks.
        {planDue.length > 0 && <> Your reminder plan has <Hl tone="warn">{plural(planDue.length, 'reminder')}</Hl> due today.</>}
        {toRaise.length > 0 && <> {plural(toRaise.length, 'repeat invoice')} {toRaise.length === 1 ? 'is' : 'are'} ready to raise.</>}
        {advMatch.length > 0 && <> <Hl tone="warn">{moneyCompact(advMatch.reduce((a, x) => a + Math.min(x.left, +x.inv!.balance), 0))}</Hl> of customer advances can be set against open invoices.</>}
      </Brief>

      <MetricRow className="mb-5" metrics={[
        { label: 'Outstanding', value: moneyCompact(sum(owing, 'balance')), sub: plural(owing.length, 'open invoice'), icon: 'receipt', to: '/m/payments/e/invoices' },
        { label: 'Overdue', value: moneyCompact(sum(overdue, 'balance')), sub: `${plural(overdue.length, 'invoice')} past due`, icon: 'alert', tone: overdue.length ? 'red' : undefined, to: '/m/payments/e/invoices' },
        { label: 'Expected in 4 weeks', value: moneyCompact(in4), sub: promised ? `${moneyCompact(promised)} of it promised` : 'From each customer’s payment habit', icon: 'cash', tone: 'green' },
        { label: 'Collected this month', value: moneyCompact(collectedM), delta: collDelta, deltaLabel: 'vs same days last month', spark: byMonth, icon: 'wallet', to: '/m/payments/p/collections' },
        { label: 'Days to collect', value: `${dso}d`, sub: 'Goal 45 days', icon: 'clock', tone: dso <= 45 ? 'green' : 'amber' },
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
          <Panel title="TDS certificates to collect" kicker={tdsOpen.length ? `${moneyCompact(sum(tdsOpen, 'tds'))} of TDS` : 'All received'} action={more('/m/payments/e/payments', 'Receipts →')} pad={false}>
            {tdsByCust.length === 0 ? <Nothing>Every customer who deducted TDS has sent the Form 16A.</Nothing> : (
              <ul className="px-5">
                {tdsByCust.slice(0, 4).map((x, k, a) => (
                  <Item key={x.c} last={k === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{refLabel('customers', x.c)}</p><p className="text-[12px] text-mute">Form 16A for {[...x.q].join(', ')}</p></div>
                    <span className="mono text-[13px]">{money(x.amt)}</span>
                  </Item>))}
              </ul>
            )}
          </Panel>
          {chqRows.length > 0 && <Panel title="Cheques in hand" kicker={`${moneyCompact(sum(chq.filter((q) => q.status === 'Held'), 'amount'))} held`} action={more('/m/payments/e/cheques', 'All cheques →')} pad={false}>
            <ul className="px-5">
              {chqRows.slice(0, 5).map(({ q, tag, color }, k, a) => (
                <Item key={q.id} last={k === a.length - 1}>
                  <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{refLabel('customers', q.customer)}</p><p className="text-[12px]" style={{ color }}>{tag}</p></div>
                  <span className="mono text-[13px]">{moneyCompact(+q.amount)}</span>
                </Item>))}
            </ul>
          </Panel>}
          {small.length > 0 && <Panel title="Small balances left" kicker={`${small.length} invoice${small.length === 1 ? '' : 's'}, ${money(sum(small, 'balance'))}`} action={more('/m/payments/e/writeOffs', 'Write-offs →')} pad={false}>
            <ul className="px-5">
              {small.slice(0, 4).map((i, k, a) => (
                <Item key={i.id} last={k === a.length - 1}>
                  <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{refLabel('customers', i.customer)}</p><p className="text-[12px] text-mute">{i.number} · paid all but this</p></div>
                  <span className="mono text-[13px]">{money(+i.balance)}</span>
                  {can('writeOffs') && <Mini onClick={() => writeOff(i)}>Write off</Mini>}
                </Item>))}
              <p className="pb-3 text-[12px] text-mute">Usually bank charges or rounding. Writing off closes the invoice; ask the customer instead if the amount matters.</p>
            </ul>
          </Panel>}
          <Panel title="Collections timeline" kicker="Latest first" pad={false} action={more('/m/payments/p/customer-360', 'Customer 360 →')}><Timeline items={events} limit={9} /></Panel>
        </>}>
          <Panel title="Today’s reminders" kicker={`Plan: ${PLAN_TEXT}`} action={more('/m/payments/e/reminders', 'All reminders →')} pad={false}>
            {planDue.length === 0 && queued.length === 0 ? <Nothing>Every reminder your plan calls for today has gone out.</Nothing> : (
              <ul className="px-5">
                {queued.slice(0, 6).map((r, k, a) => { const i = inv.find((x) => x.id === r.invoice); return i && (
                  <Item key={r.id} last={k === a.length - 1 && planDue.length === 0}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium">{refLabel('customers', i.customer)}</p><p className="text-[12.5px] text-mute">{i.number} · {r.tone} · {r.channel} · queued</p></div>
                    <span className="mono text-[13.5px]">{money(i.balance)}</span>
                    <Mini onClick={() => openQueued(r)}>Preview and send</Mini>
                  </Item>) })}
                {planDue.slice(0, Math.max(0, 6 - Math.min(6, queued.length))).map(({ i, step }, k, a) => (
                  <Item key={i.id} last={k === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium">{refLabel('customers', i.customer)}</p><p className="text-[12.5px] text-mute">{i.number} · {step!.label} · {step!.tone}</p></div>
                    <span className="mono text-[13.5px]">{money(i.balance)}</span>
                    <span className="tag"><i style={{ background: C.warn }} />Due today</span>
                  </Item>))}
              </ul>
            )}
          </Panel>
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
          {(advOpen.length > 0 || interest.length > 0) && <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Customer advances" kicker={advOpen.length ? `${moneyCompact(advOpen.reduce((a, x) => a + x.left, 0))} still with you` : 'All used'} action={more('/m/payments/e/advances', 'All advances →')} pad={false}>
              {advOpen.length === 0 ? <Nothing>Every advance has been set against an invoice or refunded.</Nothing> : (
                <ul className="px-5">
                  {advOpen.slice(0, 4).map(({ a, left, inv: i }, k, arr) => (
                    <Item key={a.id} last={k === arr.length - 1}>
                      <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{refLabel('customers', a.customer)}</p><p className="text-[12px] text-mute">{a.code} · {i ? `${i.number} has ${moneyCompact(+i.balance)} due` : 'No open invoice yet'}</p></div>
                      <span className="mono text-[13px]">{moneyCompact(left)}</span>
                      {i && can('advances') && <Mini onClick={() => setOff(a, i, left)}>Set against {i.number}</Mini>}
                    </Item>))}
                </ul>
              )}
            </Panel>
            <Panel title="Late-payment interest" kicker="18% a year, over 30 days late" action={more('/m/payments/e/debitNotes', 'Debit notes →')} pad={false}>
              {interest.length === 0 ? <Nothing>No invoice over 30 days late is waiting for an interest charge.</Nothing> : (
                <ul className="px-5">
                  {interest.slice(0, 4).map((x, k, arr) => (
                    <Item key={x.i.id} last={k === arr.length - 1}>
                      <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{refLabel('customers', x.i.customer)}</p><p className="text-[12px] text-mute">{x.i.number} · {x.days} days late</p></div>
                      <span className="mono text-[13px]">{money(x.amount)}</span>
                      {can('debitNotes') && <Mini onClick={() => chargeInterest(x)}>Raise debit note</Mini>}
                    </Item>))}
                  <p className="pb-3 text-[12px] text-mute">Plus GST at the invoice rate. Charge it where your terms or the MSME rules allow, and talk to the customer first if the relationship matters more.</p>
                </ul>
              )}
            </Panel>
          </div>}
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
            <p className="mt-1 text-[12.5px] text-mute">Preview the WhatsApp statement before it goes, or open the <Link to={`/m/payments/p/ledger?c=${overdue[0].customer}`} onClick={(e) => e.stopPropagation()} className="text-accent-ink hover:underline">full ledger</Link>.</p>
          </button>}
      </WorkArea>
    </div>
  )
}

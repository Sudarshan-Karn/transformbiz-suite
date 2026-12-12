import { useMemo, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { useRows, useAuth, getEntity, isModuleOn, permsFor, save, Link, Panel, Brief, Hl, C, moneyCompact, todayISO, daysBetween, fmtDate, MetricRow, WorkArea, AlertList, Timeline } from '@tb/core'
import type { Alert, TimelineItem } from '@tb/core'
import { ALL_MODULES } from './index'
import { payProfile, health } from './collect'
import { duplicatePairs } from './crm-merge'
import { customerDuesNudge } from './nudge'

type R = Record<string, any>
const sum = (rows: R[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w + 's'}`
const OPEN = (l: R) => !['Won', 'Lost'].includes(l.stage)
const TONE = { good: C.good, warn: C.warn, bad: C.bad }

/** The 360° CRM landing page: the whole business in one look, with what needs a human today. */
export function CrmHome() {
  const { user } = useAuth()
  const approvals = useRows('approvals'), invoices = useRows('invoices'), products = useRows('products'), leaves = useRows('leaves')
  const kpis = useRows('kpis'), follow = useRows('followUps'), pos = useRows('purchaseOrders'), runs = useRows('runs'), fil = useRows('statutory')
  const customers = useRows('customers'), leads = useRows('leads'), payments = useRows('payments'), log = useRows('_activity')
  const quotes = useRows('quotations'), reminders = useRows('reminders')
  const [flash, setFlash] = useState('')
  const today = todayISO()
  const pend = approvals.filter((r) => r.status === 'Pending'), over = invoices.filter((r) => r.status === 'Overdue')
  const owing = invoices.filter((r) => +r.balance > 0), reorder = products.filter((r) => r.status && r.status !== 'In Stock')
  const open = leads.filter(OPEN), cold = open.filter((r) => r.risk === 'High'), missed = follow.filter((r) => r.status === 'Overdue')
  const offKpi = kpis.filter((r) => r.status === 'Off Track'), drafts = pos.filter((r) => r.status === 'Draft'), failed = runs.filter((r) => r.status === 'Failed')
  const filings = fil.filter((r) => r.status !== 'Filed'), leaveReq = leaves.filter((r) => r.status === 'Pending')
  const month = today.slice(0, 7), collected = sum(payments.filter((p) => String(p.date).startsWith(month)), 'amount')

  const scored = useMemo(() => customers.filter((c) => c.status !== 'Inactive').map((c) => {
    const p = payProfile(c.id, invoices); return { c, p, h: health(p, +c.creditLimit || 0, leads.filter((l) => l.customer === c.id && OPEN(l)).length) }
  }).sort((a, b) => a.h.score - b.h.score), [customers, invoices, leads])
  const risky = scored.filter((s) => s.h.label !== 'Healthy')

  const todo = [
    { m: 'delegation', t: `${plural(pend.length, 'approval')} waiting for a decision`, v: sum(pend, 'amount'), to: '/m/delegation', n: pend.length },
    { m: 'payments', t: `${plural(over.length, 'invoice')} past due`, v: sum(over, 'balance'), to: '/m/payments', n: over.length },
    { m: 'sales', t: `${plural(missed.length, 'follow-up')} missed, ${plural(cold.length, 'deal')} going cold`, v: sum(cold, 'value'), to: '/m/sales', n: missed.length + cold.length },
    { m: 'inventory', t: `${plural(reorder.length, 'item')} at or below reorder level`, v: 0, to: '/m/inventory', n: reorder.length },
    { m: 'procurement', t: `${plural(drafts.length, 'purchase order')} in draft`, v: sum(drafts, 'amount'), to: '/m/procurement', n: drafts.length },
    { m: 'kpi', t: `${plural(offKpi.length, 'KPI')} off target`, v: 0, to: '/m/kpi', n: offKpi.length },
    { m: 'payroll', t: `${plural(leaveReq.length, 'leave request')}, ${plural(filings.length, 'statutory filing')} open`, v: 0, to: '/m/payroll', n: leaveReq.length + filings.length },
    { m: 'workflow', t: `${plural(failed.length, 'automation run')} failed`, v: 0, to: '/m/workflow', n: failed.length },
  ].filter((x) => x.n > 0)

  // Every module's own alerts, plus customers whose health has dropped.
  const alerts: Alert[] = [
    ...risky.filter((s) => s.h.label === 'At risk').map((s) => ({ id: `crm-risk-${s.c.id}`, level: 'warn' as const, title: `${s.c.name} is at risk`, detail: s.h.why[0], module: 'CRM', nudge: customerDuesNudge(s.c.id), to: `/m/sales/p/customer-360?c=${s.c.id}` })),
  ]
  for (const d of duplicatePairs(customers).slice(0, 5)) alerts.push({ id: `crm-dup-${d.a.id}-${d.b.id}`, level: 'info', title: `${d.a.name} and ${d.b.name} may be the same customer`, detail: `Both have the ${d.why.replace('same ', '')}. Merge them on Customer 360.`, module: 'CRM', to: `/m/sales/p/customer-360?c=${d.a.id}` })
  for (const m of ALL_MODULES.filter((x) => isModuleOn(x.id))) { if (!m.alerts) continue; try { for (const a of m.alerts()) alerts.push({ module: m.short, ...a }) } catch { /* one module's bug must not break the page */ } }
  const custName = (invId: string) => customers.find((c) => c.id === invoices.find((i) => i.id === invId)?.customer)?.name
  const events: TimelineItem[] = [
    ...log.slice(0, 40).map((a, k) => ({ id: `log-${k}-${a.at}`, at: String(a.at), title: <>{a.user} {a.action} {String(a.entity).toLowerCase()} {a.label}</>, tone: a.action === 'deleted' ? 'red' as const : a.action === 'approved' ? 'green' as const : undefined })),
    ...payments.filter((p) => p.date <= today).map((p) => ({ id: `pay-${p.id}`, at: p.date, title: <>{custName(p.invoice) ?? 'A customer'} paid {moneyCompact(+p.amount)}</>, detail: p.mode, tone: 'green' as const, to: '/m/payments' })),
  ]
  // Your day: the calls, promises and quotes that land today, overdue first.
  const tmr = new Date(); tmr.setDate(tmr.getDate() + 1); const tomorrow = tmr.toISOString().slice(0, 10)
  const c360 = (id?: string) => (id ? `/m/sales/p/customer-360?c=${id}` : '/m/sales/p/customer-360')
  const leadOf = (id: string) => leads.find((l) => l.id === id)
  const canDone = (() => { const e = getEntity('followUps'); return !!e && !!user && permsFor(e, user.role).includes('edit') })()
  type Day = { id: string; when: string; kind: string; title: string; sub: string; to: string; done?: () => void; late: boolean }
  const day: Day[] = [
    ...follow.filter((x) => x.status !== 'Done' && x.dueDate <= today).map((x) => { const l = leadOf(x.lead), late = x.dueDate < today; return {
      id: `f-${x.id}`, when: x.dueDate, kind: x.type || 'Call', title: x.title, sub: `${l?.name ?? 'Lead'}${late ? ` · ${daysBetween(x.dueDate, today)}d late` : ' · today'}`, to: l?.customer ? c360(l.customer) : '/m/sales/e/followUps', late,
      done: canDone ? () => { save(getEntity('followUps')!, { ...x, status: 'Done' }, user!.name); setFlash(`Done: ${x.title}`); setTimeout(() => setFlash(''), 2000) } : undefined } }),
    ...reminders.filter((r) => r.promisedOn && r.promisedOn <= today).flatMap((r) => { const i = invoices.find((v) => v.id === r.invoice); if (!i || +i.balance <= 0) return []; const late = r.promisedOn < today; return [{
      id: `p-${r.id}`, when: r.promisedOn, kind: 'Payment', title: `${customers.find((c) => c.id === i.customer)?.name ?? 'Customer'} promised ${moneyCompact(+r.promisedAmount || +i.balance)}`, sub: late ? `Promised for ${fmtDate(r.promisedOn)}, not paid` : 'Due in today', to: c360(i.customer), late }] }),
    ...quotes.filter((x) => x.status === 'Sent' && x.validUntil && x.validUntil >= today && x.validUntil <= tomorrow).map((x) => ({
      id: `q-${x.id}`, when: x.validUntil, kind: 'Quote', title: `Quote ${x.number} expires ${x.validUntil === today ? 'today' : 'tomorrow'}`, sub: `${customers.find((c) => c.id === x.customer)?.name ?? ''} · ${moneyCompact(+x.total)}`, to: c360(x.customer), late: false })),
  ].sort((a, b) => Number(b.late) - Number(a.late) || a.when.localeCompare(b.when))
  const [allDay, setAllDay] = useState(false)
  const first = user!.name.split(' ')[0]

  return (
    <div className="fade-in">
      {flash && <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-2.5 text-[13px] text-paper shadow-lg">{flash}</div>}
      <Brief kicker={`Command centre · ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}`}>
        {first}, <Hl>{plural(pend.length, 'approval')}</Hl> {pend.length === 1 ? 'is' : 'are'} waiting on you and customers owe <Hl tone="bad">{moneyCompact(sum(over, 'balance'))}</Hl> past due.{' '}
        {risky.length ? <><Hl tone="warn">{plural(risky.length, 'customer')}</Hl> need{risky.length === 1 ? 's' : ''} attention.</> : 'Every customer is in good standing.'}
      </Brief>

      <MetricRow className="mb-5" metrics={[
        { label: 'Owed to you', value: moneyCompact(sum(owing, 'balance')), sub: <><span style={{ color: C.bad }}>{moneyCompact(sum(over, 'balance'))} overdue</span> · {moneyCompact(collected)} in this month</>, icon: 'receipt', to: '/m/payments' },
        { label: 'Open pipeline', value: moneyCompact(sum(open, 'value')), sub: `${plural(open.length, 'deal')} · ${moneyCompact(sum(cold, 'value'))} going cold`, icon: 'target', to: '/m/sales' },
        { label: 'Waiting on you', value: pend.length + leaveReq.length, sub: `${plural(pend.length, 'approval')}, ${plural(leaveReq.length, 'leave request')}`, icon: 'clock', tone: pend.length ? 'amber' : undefined, to: '/m/delegation' },
        { label: 'Customers at risk', value: `${scored.filter((s) => s.h.label === 'At risk').length} of ${scored.length}`, sub: `${scored.filter((s) => s.h.label === 'Watch').length} more to watch`, icon: 'users', tone: risky.length ? 'red' : 'green', to: '/m/sales/p/customer-360' },
      ]} />

      <WorkArea aside={<>
          <Panel title="Alerts" kicker="Every module" pad={false}><AlertList alerts={alerts} limit={6} showModule /></Panel>
          <Panel title="What happened lately" kicker="Your team's changes and payments" pad={false} action={<Link to="/activity" className="text-accent-ink hover:underline">Full log →</Link>}><Timeline items={events} limit={10} /></Panel>
        </>}>
          <Panel title="Your day" kicker={day.length ? `${day.length} to do · ${day.filter((d) => d.late).length} overdue` : 'Nothing due'} pad={false} action={<Link to="/m/sales/e/followUps" className="text-accent-ink hover:underline">All follow-ups →</Link>}>
            {day.length === 0 ? <p className="py-6 text-center text-[13.5px] text-mute">No calls, promises or expiring quotes today.</p> : (
              <ul className="divide-y divide-line">
                {(allDay ? day : day.slice(0, 6)).map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-5 py-3">
                    <span className="w-[68px] shrink-0 text-[11.5px] font-semibold uppercase tracking-wide" style={{ color: d.late ? C.bad : C.info }}>{d.kind}</span>
                    <Link to={d.to} className="min-w-0 flex-1 hover:text-accent-ink"><p className="truncate text-[14px] font-medium">{d.title}</p><p className="truncate text-[12.5px] text-mute">{d.sub}</p></Link>
                    {d.done && <button onClick={d.done} className="rounded-md border border-line2 bg-surface px-2.5 py-1 text-[12.5px] font-medium transition hover:border-accent hover:text-accent-ink">Done</button>}
                  </li>
                ))}
              </ul>
            )}
            {day.length > 6 && <button onClick={() => setAllDay(!allDay)} className="w-full border-t border-line px-5 py-2.5 text-left text-[12.5px] font-semibold text-accent-ink hover:bg-paper">{allDay ? 'Show fewer' : `Show all ${day.length}`}</button>}
          </Panel>
          <Panel title="Waiting across the business" kicker="Every module" pad={false}>
            <ul className="divide-y divide-line">
              {todo.map((it) => { const m = ALL_MODULES.find((x) => x.id === it.m && isModuleOn(x.id)); return m ? (
                <li key={it.m}><Link to={it.to} className="group flex items-center gap-4 px-5 py-3.5 transition hover:bg-paper/70">
                  <i className="h-8 w-[3px] shrink-0 rounded-full" style={{ background: m.accent }} />
                  <div className="min-w-0 flex-1"><p className="kicker !text-[10.5px]">{m.short}</p><p className="truncate text-[14px] font-medium">{it.t}</p></div>
                  {it.v > 0 && <span className="mono text-[13px] text-mute">{moneyCompact(it.v)}</span>}
                  <ArrowUpRight size={16} className="text-faint transition group-hover:text-ink" />
                </Link></li>) : null })}
            </ul>
          </Panel>
          <Panel title="Customers that need attention" kicker="Worst health first" action={<Link to="/m/sales/p/customer-360" className="text-accent-ink hover:underline">Customer 360 →</Link>} pad={false}>
            {risky.length === 0 ? <p className="py-6 text-center text-[13.5px] text-mute">Every customer is in good standing.</p> : (
              <ul className="divide-y divide-line">
                {risky.slice(0, 5).map(({ c, p, h }) => (
                  <li key={c.id}><Link to={`/m/sales/p/customer-360?c=${c.id}`} className="flex items-center gap-4 px-5 py-3 transition hover:bg-paper/70">
                    <span className="mono w-9 text-[15px] font-semibold" style={{ color: TONE[h.tone] }}>{h.score}</span>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium">{c.name}</p><p className="truncate text-[12.5px] text-mute">{h.why.slice(0, 2).join('; ')}</p></div>
                    <span className="mono text-[13px]">{moneyCompact(p.outstanding)}</span>
                  </Link></li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="The eight modules" kicker="Open any one" pad={false}>
            <ul className="grid divide-line sm:grid-cols-2">
              {ALL_MODULES.filter((x) => isModuleOn(x.id)).map((m) => (
                <li key={m.id} className="border-b border-line sm:odd:border-r"><Link to={`/m/${m.id}`} className="group flex items-center gap-3 px-5 py-3.5 transition hover:bg-paper/70">
                  <i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: m.accent }} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{m.name}</span><span className="block truncate text-[12px] text-mute">{m.homeLabel}</span></span>
                  <ArrowUpRight size={15} className="text-faint group-hover:text-ink" />
                </Link></li>
              ))}
            </ul>
          </Panel>
      </WorkArea>
    </div>
  )
}

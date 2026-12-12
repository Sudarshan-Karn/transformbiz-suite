import { useState, type ReactNode } from 'react'
import {
  useRows, getEntity, refLabel, save, useAuth, permsFor, Link, PageHeader, Panel, Brief, Hl, BarRows, C,
  MetricRow, WorkArea, AlertList, Timeline, money, moneyCompact, daysBetween, todayISO,
} from '@tb/core'
import type { TimelineItem } from '@tb/core'
import { salesAlerts } from './alerts'
import { DealDrawer, StepModal } from './sales-ui'
import { PROB, OPEN_STAGES } from './sales-playbook'

type R = Record<string, any>
const sum = (rows: R[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w + 's'}`
const OPEN = (l: R) => !['Won', 'Lost'].includes(l.stage)

function useAct() {
  const { user } = useAuth()
  const [msg, setMsg] = useState('')
  const can = (key: string, a: 'create' | 'edit') => { const e = getEntity(key); return !!e && !!user && permsFor(e, user.role).includes(a) }
  const run = (key: string, row: R, toast: string) => { save(getEntity(key)!, row, user!.name); setMsg(toast); setTimeout(() => setMsg(''), 2200) }
  const say = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 3200) }
  const toast = msg ? <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-2.5 text-[13px] text-paper shadow-lg">{msg}</div> : null
  return { can, run, toast, say }
}
const Item = ({ children, last }: { children: ReactNode; last?: boolean }) => <li className={`flex items-center gap-3 py-3 ${last ? '' : 'border-b border-line'}`}>{children}</li>
const Mini = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button onClick={onClick} data-action className="rounded-md border border-line2 bg-surface px-2.5 py-1 text-[12.5px] font-medium transition hover:border-accent hover:text-accent-ink">{children}</button>
)
const Nothing = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-[13.5px] text-mute">{children}</p>
const more = (to: string, label: string) => <Link to={to} className="text-accent-ink underline-offset-2 hover:underline">{label}</Link>

/** Sales home: what will close and when, which deals have no next step, and what to do about it. */
export function SalesDesk() {
  const ls = useRows('leads'), fu = useRows('followUps'), qs = useRows('quotations'), acts = useRows('activities'), targets = useRows('salesTargets'), { can, run, toast, say } = useAct()
  const [deal, setDeal] = useState<string | null>(null), [plan, setPlan] = useState<R | null>(null)
  const today = todayISO(), thisM = today.slice(0, 7)
  const nm = new Date(); nm.setDate(1); nm.setMonth(nm.getMonth() + 1); const nextM = nm.toISOString().slice(0, 7)
  const open = ls.filter(OPEN)
  const w = (l: R) => Math.round(((+l.value || 0) * (PROB[l.stage] ?? 0)) / 100)
  const inMonth = (m: string) => open.filter((l) => String(l.expectedClose ?? '').startsWith(m))
  const slipped = open.filter((l) => l.expectedClose && l.expectedClose < today)
  const fcThis = inMonth(thisM).reduce((a, l) => a + w(l), 0), fcNext = inMonth(nextM).reduce((a, l) => a + w(l), 0)
  const cold = open.filter((l) => l.risk === 'High').sort((a, b) => b.value - a.value)
  const pending = new Set(fu.filter((f) => f.status !== 'Done').map((f) => f.lead))
  const noStep = open.filter((l) => !pending.has(l.id)).sort((a, b) => b.value - a.value)
  const won = ls.filter((l) => l.stage === 'Won'), lost = ls.filter((l) => l.stage === 'Lost')
  const rate = won.length + lost.length ? Math.round((won.length / (won.length + lost.length)) * 100) : 0
  const due = fu.filter((f) => f.status !== 'Done' && f.dueDate <= today).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))
  const waiting = qs.filter((q) => q.status === 'Sent' && daysBetween(q.date, today) >= 5).sort((a, b) => b.total - a.total)
  const STAGES = [...OPEN_STAGES, 'Won'].filter((s) => ls.some((l) => l.stage === s))
  const c360 = (id: string) => `/m/sales/p/customer-360?c=${id}`
  const wonM = ls.filter((l) => l.stage === 'Won' && String(l.closedOn ?? '').startsWith(thisM)), wonV = sum(wonM, 'value')
  const target = sum(targets.filter((t) => t.month === thisM), 'target')
  const dNow = new Date(), dim = new Date(dNow.getFullYear(), dNow.getMonth() + 1, 0).getDate(), pace = target * dNow.getDate() / dim
  const alerts = salesAlerts()
  const events: TimelineItem[] = [
    ...ls.filter((l) => l.lastActivity && l.lastActivity <= today).map((l) => ({ id: `l-${l.id}`, at: l.lastActivity, title: <>{l.name} {l.stage === 'Won' ? 'won' : l.stage === 'Lost' ? 'lost' : `moved to ${l.stage}`}</>, detail: moneyCompact(+l.value), tone: l.stage === 'Won' ? 'green' as const : l.stage === 'Lost' ? 'red' as const : undefined, to: l.customer ? c360(l.customer) : undefined })),
    ...qs.filter((q) => q.date <= today).map((q) => ({ id: `q-${q.id}`, at: q.date, title: <>Quote {q.number} to {refLabel('customers', q.customer)}</>, detail: `${q.status} · ${moneyCompact(+q.total)}`, tone: 'blue' as const, to: c360(q.customer) })),
    ...acts.filter((x) => x.date <= today).map((x) => ({ id: `a-${x.id}`, at: x.date, title: <>{x.type} with {refLabel('customers', x.customer)}</>, detail: x.note, who: x.by, tone: 'slate' as const, to: c360(x.customer) })),
  ]

  return (
    <div>
      <PageHeader kicker="Sales Workflow Automation" title="Pipeline" actions={<>
        <Link to="/m/sales/p/activities" className="btn btn-ghost">Activities</Link>
        <Link to="/m/sales/p/forecast" className="btn btn-ghost">Forecast</Link>
        <Link to="/m/sales/p/insights" className="btn btn-ghost">Insights & goals</Link>
        <Link to="/m/sales/p/web-forms" className="btn btn-ghost">Website forms</Link>
        <Link to="/m/sales/p/board" className="btn btn-primary">Open deal board</Link>
      </>} />
      {toast}
      <Brief kicker="This month">
        <Hl>{moneyCompact(fcThis)}</Hl> is likely to close by month end, out of {moneyCompact(sum(open, 'value'))} open.{' '}
        {noStep.length ? <><Hl tone="warn">{plural(noStep.length, 'deal')}</Hl> {noStep.length === 1 ? 'has' : 'have'} no next step</> : 'Every deal has a next step'}
        {cold.length ? <>, and <Hl tone="bad">{moneyCompact(sum(cold, 'value'))}</Hl> is going cold.</> : '.'}
      </Brief>

      <MetricRow className="mb-5" metrics={[
        { label: 'Open pipeline', value: moneyCompact(sum(open, 'value')), sub: `${plural(open.length, 'deal')} · ${moneyCompact(open.reduce((a, l) => a + w(l), 0))} weighted`, icon: 'target', to: '/m/sales/e/leads' },
        { label: 'Forecast this month', value: moneyCompact(fcThis), sub: `Weighted by stage · next month ${moneyCompact(fcNext)}`, icon: 'trend', tone: 'green' },
        { label: 'Won this month', value: moneyCompact(wonV), sub: target ? `${Math.round((wonV / target) * 100)}% of ${moneyCompact(target)} team target${wonV < pace ? ` · ${moneyCompact(pace - wonV)} behind pace` : ' · on track'}` : `${won.length} won, ${lost.length} lost · win rate ${rate}%`, icon: 'check', tone: !target || wonV >= pace ? 'green' : 'amber', to: '/m/sales/p/insights' },
        { label: 'Close date passed', value: slipped.length, sub: slipped.length ? `${moneyCompact(sum(slipped, 'value'))} needs a new date` : 'All close dates are ahead', icon: 'clock', tone: slipped.length ? 'red' : undefined, to: '/m/sales/e/leads' },
      ]} />

      <WorkArea aside={<>
          <Panel title="Alerts" kicker={alerts.length ? `${alerts.length} open` : 'All clear'} pad={false}><AlertList alerts={alerts} limit={5} /></Panel>
          <Panel title="Follow-ups due" kicker="Today and earlier" action={more('/m/sales/e/followUps', 'All →')} pad={false}>
            {due.length === 0 ? <Nothing>Nothing due.</Nothing> : (
              <ul className="px-5">
                {due.slice(0, 6).map((f, i, a) => { const late = daysBetween(f.dueDate, today); return (
                  <Item key={f.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[13.5px]">{f.title}</p><p className="text-[12px] text-mute">{f.type} · <span style={{ color: late > 0 ? C.bad : undefined }}>{late > 0 ? `${late}d late` : 'today'}</span></p></div>
                    {can('followUps', 'edit') && <Mini onClick={() => run('followUps', { ...f, status: 'Done', doneOn: today }, 'Marked done')}>Done</Mini>}
                  </Item>) })}
              </ul>
            )}
          </Panel>
          <Panel title="Quotes waiting for an answer" kicker="Sent 5+ days ago" action={more('/m/sales/e/quotations', 'All →')} pad={false}>
            {waiting.length === 0 ? <Nothing>No quote is waiting long.</Nothing> : (
              <ul className="px-5">
                {waiting.slice(0, 5).map((q, i, a) => (
                  <Item key={q.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium"><Link to={c360(q.customer)} className="hover:underline">{refLabel('customers', q.customer)}</Link></p><p className="text-[12px] text-mute">{q.number} · sent {daysBetween(q.date, today)}d ago</p></div>
                    <span className="mono text-[13px]">{money(q.total)}</span>
                  </Item>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Sales timeline" kicker="Latest first" pad={false} action={more('/m/sales/p/customer-360', 'Customer 360 →')}><Timeline items={events} limit={9} /></Panel>
        </>}>
          <Panel title="Deals with no next step" kicker="Biggest first" pad={false} action={more('/m/sales/e/leads', 'Open board →')}>
            {noStep.length === 0 ? <Nothing>Every open deal has a follow-up booked.</Nothing> : (
              <ul className="px-5">
                {noStep.slice(0, 5).map((l, i, a) => (
                  <Item key={l.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium"><button onClick={() => setDeal(l.id)} className="text-left hover:underline">{l.name}</button></p><p className="text-[12.5px] text-mute">{l.stage} · {refLabel('employees', l.owner)} · last touch {l.lastActivity ? `${daysBetween(l.lastActivity, today)}d ago` : '—'}</p></div>
                    <span className="mono text-[13px]">{moneyCompact(l.value)}</span>
                    {can('followUps', 'create') && <Mini onClick={() => setPlan(l)}>Plan next step</Mini>}
                  </Item>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Where the money sits" kicker="Pipeline by stage">
            <BarRows format={moneyCompact} rows={STAGES.map((s) => { const g = ls.filter((l) => l.stage === s); return { label: s, value: sum(g, 'value'), color: s === 'Won' ? C.good : undefined, right: <>{moneyCompact(sum(g, 'value'))} <span className="text-faint">· {g.length}</span></> } })} />
          </Panel>
          <Panel title="Going cold" kicker="No contact for longer than the pipeline allows" pad={false}>
            {cold.length === 0 ? <Nothing>No deals at risk.</Nothing> : (
              <ul className="px-5">
                {cold.slice(0, 5).map((l, i, a) => (
                  <Item key={l.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium"><button onClick={() => setDeal(l.id)} className="text-left hover:underline">{l.name}</button></p><p className="text-[12.5px] text-mute">{l.stage} · quiet for {daysBetween(l.lastActivity, today)}d</p></div>
                    <span className="mono text-[13px]">{moneyCompact(l.value)}</span>
                    {can('followUps', 'create') && <Mini onClick={() => run('followUps', { title: `Re-engage ${l.name}`, lead: l.id, type: 'Call', dueDate: today, assignee: l.owner, status: 'Open' }, `Follow-up created for ${l.name}`)}>Nudge</Mini>}
                  </Item>
                ))}
              </ul>
            )}
          </Panel>
          <Link to="/m/sales/p/customer-360" className="card block p-4 transition hover:border-accent">
            <p className="kicker !text-accent-ink">New · Customer 360</p>
            <p className="display mt-1 text-[17px] font-semibold">See any customer on one page</p>
            <p className="mt-1 text-[12.5px] text-mute">Deals, quotes, invoices, payments, calls and a health score, with the next best step.</p>
          </Link>
      </WorkArea>
      <DealDrawer id={deal} onClose={() => setDeal(null)} />
      {plan && <StepModal lead={plan} onClose={() => setPlan(null)} onDone={say} />}
    </div>
  )
}

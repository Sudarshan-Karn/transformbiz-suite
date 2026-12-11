import { useRows, refLabel, Panel, Brief, Hl, Bullet, Dumbbell, Dot, Badge, C, money, moneyCompact, daysBetween, todayISO, WorkArea, useDataVersion, type TimelineItem } from '@tb/core'
import { Page, Li, Mini, Nothing, KeyNumbers, Rail, more, useDesk, useHashScroll, sum, by, plural, type R } from './desk'
import { OWNER_LIMIT, matchOf, isHeld, isLate, bestQuote, award, procurementAlerts } from './procurement'

const tierColor = (t: string) => t === 'Preferred' ? C.good : t === 'Watchlist' ? C.bad : C.warn

export function ProcurementHome() {
  const bm = useRows('priceBenchmarks'), po = useRows('purchaseOrders'), vs = useRows('vendors'), qs = useRows('quotes')
  const { can, put, say, toast, user } = useDesk()
  const vendor = (id: string) => vs.find((v) => v.id === id)
  const over = by(bm.filter((b) => b.verdict === 'Overpaying'), (b) => -b.potentialSaving)
  const drafts = by(po.filter((p) => p.status === 'Draft'), (p) => -p.amount)
  const held = po.filter(isHeld)
  const short = po.filter((p) => p.status === 'Received' && matchOf(p) === 'Short delivery')
  const late = by(po.filter(isLate), (p) => +new Date(p.expected))
  const stages = ['Draft', 'Approved', 'Ordered', 'Received', 'Invoiced', 'Paid']
  const rfqs = [...new Set(qs.filter((q) => q.status === 'Open').map((q) => q.rfq))]
  const heldGap = held.reduce((a, p) => a + Math.max(0, +p.billAmount - Math.min(+p.amount, +p.receivedValue || +p.amount)), 0)

  const mayApprove = (p: R) => can('purchaseOrders', 'edit') && (user?.role === 'owner' || (user?.role === 'manager' && +p.amount < OWNER_LIMIT))
  const approve = (p: R) => { put('purchaseOrders', { ...p, status: 'Approved' }, 'approved'); say(`${p.number} approved. Send it to ${refLabel('vendors', p.supplier)} next.`) }
  const reject = (p: R) => { put('purchaseOrders', { ...p, status: 'Cancelled' }, 'rejected'); say(`${p.number} rejected`) }
  const doAward = (q: R) => { award(q, (k, row) => put(k, row)); say(`Awarded to ${refLabel('vendors', q.supplier)}. A draft PO is waiting for approval.`) }
  const revised = (p: R) => { put('purchaseOrders', { ...p, billAmount: Math.min(+p.amount, +p.receivedValue || +p.amount) }, 'recorded a revised bill on'); say(`${p.number}: revised bill matches. It can be paid now.`) }

  const spend = sum(po.filter((p) => p.status !== 'Cancelled'), 'amount')
  const open = po.filter((p) => ['Draft', 'Approved', 'Ordered'].includes(p.status))
  const avgScore = vs.length ? Math.round(sum(vs, 'score') / vs.length) : 0
  const watch = vs.filter((v) => v.tier === 'Watchlist' && open.some((p) => p.supplier === v.id))
  const soon = qs.filter((q) => q.status === 'Open' && q.dueBy && daysBetween(todayISO(), q.dueBy) <= 7)

  useDataVersion(); useHashScroll()
  const alerts = procurementAlerts()

  const events: TimelineItem[] = [
    ...po.flatMap((p): TimelineItem[] => {
      const who = refLabel('vendors', p.supplier), out: TimelineItem[] = [{ id: `r-${p.id}`, at: p.date, title: `${p.number} raised: ${p.items}`, detail: `${who} · ${money(p.amount)}`, tone: p.status === 'Cancelled' ? 'slate' : 'blue' }]
      if (p.receivedOn) out.push({ id: `g-${p.id}`, at: p.receivedOn, title: `Goods received on ${p.number}`, detail: `${who} · ${money(p.receivedValue)}${matchOf(p) === 'Short delivery' ? ' · short' : ''}`, tone: matchOf(p) === 'Short delivery' ? 'amber' : 'green' })
      return out
    }).filter((e) => e.at <= todayISO()),
    ...late.map((p): TimelineItem => ({ id: `l-${p.id}`, at: p.expected, title: `${p.number} was due and hasn’t arrived`, detail: refLabel('vendors', p.supplier), tone: 'red' })),
  ]

  return (
    <Page title="Buying desk" kicker="Purchase & Supplier Management" toast={toast}
      actions={drafts.length ? <a href="#approvals" className="btn btn-primary">Review {plural(drafts.length, 'approval')}</a> : <a href="#quotes" className="btn btn-primary">Compare quotes</a>}>
      <Brief kicker="This month">
        You can save <Hl tone="good">{moneyCompact(sum(over, 'potentialSaving'))} a month</Hl> on {plural(over.length, 'item')}.{' '}
        {drafts.length ? <><Hl>{plural(drafts.length, 'order')}</Hl> {drafts.length === 1 ? 'waits' : 'wait'} for approval</> : 'Nothing waits for approval'}
        {held.length ? <>, and <Hl tone="bad">{plural(held.length, 'bill')}</Hl> {held.length === 1 ? 'doesn’t' : 'don’t'} match what arrived.</> : '.'}
      </Brief>

      <KeyNumbers
        hero={{ label: 'Savings on the table', value: <>{moneyCompact(sum(over, 'potentialSaving'))}<span className="text-[16px] font-medium text-mute"> /month</span></>, tone: 'good', sub: <>Where you pay above market. Biggest: {over[0] ? `${over[0].item}, ${money(over[0].potentialSaving)}` : 'none'}</>, to: '/m/procurement/e/priceBenchmarks' }}
        metrics={[
          { label: 'Waiting approval', value: drafts.length, sub: `${moneyCompact(sum(drafts, 'amount'))} in orders`, tone: drafts.length ? 'amber' : undefined, icon: 'check' },
          { label: 'Open orders', value: open.length, sub: late.length ? `${late.length} late` : 'none late', tone: late.length ? 'amber' : undefined, icon: 'truck', to: '/m/procurement/e/purchaseOrders' },
          { label: 'Bills on hold', value: moneyCompact(heldGap), sub: held.length ? `overbilled on ${plural(held.length, 'bill')}` : 'every bill matches', tone: held.length ? 'red' : undefined, icon: 'receipt' },
          { label: 'Supplier score', value: avgScore, sub: `avg · spend ${moneyCompact(spend)} in 6 months`, icon: 'flag', to: '/m/procurement/e/vendors' },
        ]} />

      <WorkArea aside={<Rail alerts={alerts} timeline={events} title="Buying timeline">
          <Panel title="Supplier scorecard" kicker="On-time and quality" action={more('/m/procurement/e/vendors', 'All →')} pad={false}>
            <ul className="px-5">
              {by(vs, (v) => -v.score).slice(0, 7).map((v, i, a) => (
                <Li key={v.id} last={i === a.length - 1}>
                  <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{v.name}</p><p className="text-[12px] text-faint">{v.category} · {v.onTime}% on time</p></div>
                  <div className="w-14"><Bullet value={+v.score} max={100} color={tierColor(v.tier)} h={6} /></div><span className="mono w-8 text-right text-[12.5px]">{Math.round(v.score)}</span>
                </Li>
              ))}
            </ul>
          </Panel>
      </Rail>}>
          <div id="approvals" className="scroll-mt-6"><Panel title="Waiting for your approval" kicker={`Orders of ${moneyCompact(OWNER_LIMIT)} or more need the owner`} action={more('/m/procurement/e/purchaseOrders', 'All orders →')} pad={false}>
            {drafts.length === 0 ? <Nothing>No orders are waiting. New requests and awarded quotes land here.</Nothing> : (
              <ul className="px-5">
                {drafts.slice(0, 5).map((p, i, a) => { const v = vendor(p.supplier); const age = daysBetween(p.date, todayISO()); return (
                  <Li key={p.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium">{p.items} <span className="font-normal text-faint">· {p.number}</span></p>
                      <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-faint"><span className="flex items-center gap-1.5"><Dot color={tierColor(v?.tier)} />{refLabel('vendors', p.supplier)} · score {v ? Math.round(v.score) : '—'}</span><span>· {p.requestedBy || 'Purchase team'}, {age <= 0 ? 'today' : `${age}d ago`}</span></p>
                    </div>
                    <div className="text-right"><p className="mono text-[13.5px] font-medium">{money(p.amount)}</p>{+p.amount >= OWNER_LIMIT && <p className="text-[11px] font-semibold uppercase tracking-wide text-accent-ink">Owner</p>}</div>
                    <div className="flex gap-1.5">
                      <Mini onClick={() => approve(p)} disabled={!mayApprove(p)} title={mayApprove(p) ? undefined : +p.amount >= OWNER_LIMIT ? 'Orders this size need the owner' : 'Your role can’t approve orders'}>Approve</Mini>
                      <Mini tone="no" onClick={() => reject(p)} disabled={!mayApprove(p)}>Reject</Mini>
                    </div>
                  </Li>
                ) })}
              </ul>
            )}
          </Panel></div>

          <div id="bills" className="scroll-mt-6">
            <Panel title="Bills to check before paying" kicker="PO, goods received and bill compared" pad={false}>
              {held.length + short.length === 0 ? <Nothing>Every bill matches. Nothing is on hold.</Nothing> : (
                <ul className="px-5">
                  {[...held, ...short].slice(0, 5).map((p, i, a) => { const m = matchOf(p), base = Math.min(+p.amount, +p.receivedValue || +p.amount), gap = +p.billAmount - base; return (
                    <Li key={p.id} last={i === a.length - 1}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-medium">{refLabel('vendors', p.supplier)} <span className="font-normal text-faint">· {p.number}</span></p>
                        <p className="text-[12px] leading-snug text-mute">{m === 'Short delivery' ? <>Only {money(p.receivedValue)} of {money(p.amount)} arrived. Pay for what came.</> : <>Billed {money(p.billAmount)} for goods worth {money(base)}: <span style={{ color: C.bad }}>{money(gap)} extra</span></>}</p>
                      </div>
                      {m !== 'Short delivery' && can('purchaseOrders', 'edit') ? <Mini onClick={() => revised(p)} title="The supplier sent a corrected bill">Revised bill in</Mini> : <Badge value={m} />}
                    </Li>
                  ) })}
                </ul>
              )}
            </Panel>
          </div>

          <div id="quotes" className="scroll-mt-6"><Panel title="Compare quotes, then award" kicker="Requests for quotation" action={more('/m/procurement/e/quotes', 'All quotes →')} pad={false}>
            {rfqs.length === 0 ? <Nothing>No open requests. Add quotes from two or three suppliers to compare them here.</Nothing> : rfqs.slice(0, 2).map((rfq, k) => {
              const g = by(qs.filter((q) => q.rfq === rfq && q.status === 'Open'), (q) => q.total), best = bestQuote(g), dear = Math.max(...g.map((q) => q.total))
              return (
                <div key={rfq} className={k ? 'border-t border-line' : ''}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pb-1 pt-4"><p className="text-[14px] font-semibold">{rfq}</p>{best && <p className="text-[12.5px] text-mute">Best value saves <span className="font-semibold" style={{ color: C.good }}>{money(dear - best.total)}</span> against the dearest quote</p>}</div>
                  <div className="overflow-x-auto px-2 pb-2"><table className="tbl w-full"><thead><tr><th>Supplier</th><th className="num">Rate</th><th className="num">Delivery</th><th>Terms</th><th className="num">Total</th><th /></tr></thead><tbody>
                    {g.map((q) => { const v = vendor(q.supplier); const isBest = q.id === best?.id; return (
                      <tr key={q.id} style={isBest ? { background: 'color-mix(in srgb, #16803c 7%, transparent)' } : undefined}>
                        <td><p className="font-medium">{refLabel('vendors', q.supplier)}{isBest && <span className="ml-2 rounded bg-emerald-700 px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-white">Best value</span>}</p><p className="flex items-center gap-1.5 text-[11.5px] text-faint"><Dot color={tierColor(v?.tier)} />score {v ? Math.round(v.score) : '—'} · {v?.onTime ?? '—'}% on time</p></td>
                        <td className="num mono">₹{q.rate}</td><td className="num">{q.leadDays} days</td><td className="text-mute">{q.terms}</td><td className="num mono font-medium">{money(q.total)}</td>
                        <td className="text-right">{can('quotes', 'edit') && <Mini tone={isBest ? 'go' : undefined} onClick={() => doAward(q)}>Award</Mini>}</td>
                      </tr>
                    ) })}
                  </tbody></table></div>
                </div>
              )
            })}
            {rfqs.length > 0 && <p className="border-t border-line px-5 py-2.5 text-[12px] text-faint">Best value is the lowest total from a supplier scoring 80 or more on delivery and quality. Awarding raises a draft PO for approval.</p>}
          </Panel></div>

          <Panel title="What you pay vs the market" kicker="Biggest gaps" action={more('/m/procurement/e/priceBenchmarks', 'All price checks →')}>
            {over.length === 0 ? <Nothing>You are at or below market on every tracked item.</Nothing> : <Dumbbell aLabel="Our price" bLabel="Market price" rows={over.slice(0, 5).map((b) => ({ label: b.item, sub: refLabel('vendors', b.supplier), a: +b.ourPrice, b: +b.marketPrice }))} />}
          </Panel>

          <Panel title="Orders in motion" kicker="From request to payment" action={more('/m/procurement/e/purchaseOrders', 'Order board →')} pad={false}>
            <div className="grid grid-cols-3 gap-px bg-line sm:grid-cols-6">
              {stages.map((s) => { const g = po.filter((p) => p.status === s); return (
                <div key={s} className="bg-surface p-3"><p className="kicker">{s}</p><p className="display mt-1 text-[26px] font-semibold leading-none">{g.length}</p><p className="mono mt-1 text-[11.5px] text-faint">{moneyCompact(sum(g, 'amount'))}</p></div>
              ) })}
            </div>
          </Panel>
      </WorkArea>
    </Page>
  )
}

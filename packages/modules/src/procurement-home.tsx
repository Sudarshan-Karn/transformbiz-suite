import { useState } from 'react'
import { useRows, refLabel, Panel, Brief, Hl, Bullet, Dumbbell, Dot, Badge, Modal, Button, C, money, moneyCompact, fmtDate, num, daysBetween, todayISO, WorkArea, useDataVersion, waLink, mailLink, type TimelineItem } from '@tb/core'
import { Page, Li, Mini, Nothing, KeyNumbers, Rail, more, useDesk, useHashScroll, sum, by, plural, type R } from './desk'
import { OWNER_LIMIT, matchOf, isHeld, isLate, isPayable, dueIn, bestQuote, award, procurementAlerts, poMessage, rfqMessage, backorderOf, supplierStats, priceGapOf, atListPrices, cheapestList, listPrice, receiptOf, isImport, curOf, fmtCur, contractUse, contractState, callOffOf, debitOf, returnedQty, paidPatch, vsLastPaid, priceCreep, priceHistory, tdsOf, tdsDueOf } from './procurement'

const tierColor = (t: string) => t === 'Preferred' ? C.good : t === 'Watchlist' ? C.bad : C.warn
const MODES = ['NEFT', 'RTGS', 'UPI', 'Cheque', 'Cash']
/** "3 days overdue", "due today", "due in 5 days" */
const dueText = (n: number) => n < 0 ? `${-n} day${n === -1 ? '' : 's'} overdue` : n === 0 ? 'due today' : `due in ${n} day${n === 1 ? '' : 's'}`
const Ext = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noreferrer" data-action className="shrink-0 rounded-md border border-line2 bg-surface px-2.5 py-1 text-[12.5px] font-medium transition hover:border-ink">{children}</a>
)

export function ProcurementHome() {
  const pl = useRows('priceLists'), ags = useRows('agreements'), bm = useRows('priceBenchmarks'), po = useRows('purchaseOrders'), vs = useRows('vendors'), qs = useRows('quotes'), rq = useRows('requisitions')
  const { can, put, say, toast, user } = useDesk()
  const [pay, setPay] = useState<{ p: R; paidOn: string; mode: string; ref: string; err?: string } | null>(null)
  const [rfqFor, setRfqFor] = useState<string | null>(null)
  const [tdsFor, setTdsFor] = useState<{ due: string; rows: R[]; challan: string; on: string; err?: string } | null>(null)
  const vendor = (id: string) => vs.find((v) => v.id === id)
  const over = by(bm.filter((b) => b.verdict === 'Overpaying'), (b) => -b.potentialSaving)
  const drafts = by(po.filter((p) => p.status === 'Draft'), (p) => -p.amount)
  const asks = by(rq.filter((q) => q.status === 'Requested'), (q) => +new Date(q.neededBy))
  const approvedReqs = rq.filter((q) => ['Approved', 'Quotes asked'].includes(q.status))
  const toSend = po.filter((p) => p.status === 'Approved')
  const held = po.filter(isHeld)
  const short = po.filter((p) => ['Received', 'Invoiced', 'Paid'].includes(p.status) && !p.backorder && (+p.receivedValue || 0) < (+p.amount || 0) * 0.98)
  const late = by(po.filter(isLate), (p) => +new Date(p.expected))
  const payables = by(po.filter(isPayable), (p) => dueIn(p))
  const overdue = payables.filter((p) => dueIn(p) < 0), fortnight = payables.filter((p) => dueIn(p) <= 14)
  const stages = ['Draft', 'Approved', 'Ordered', 'Received', 'Invoiced', 'Paid']
  const rfqs = [...new Set(qs.filter((q) => q.status === 'Open').map((q) => q.rfq))]
  const heldGap = held.reduce((a, p) => a + Math.max(0, +p.billAmount - Math.min(+p.amount, +p.receivedValue || +p.amount)), 0)
  const stats = supplierStats(po), top = stats[0]

  const mayApprove = (p: R) => can('purchaseOrders', 'edit') && (user?.role === 'owner' || (user?.role === 'manager' && +p.amount < OWNER_LIMIT))
  const mayReview = can('requisitions', 'edit') && (user?.role === 'owner' || user?.role === 'manager')
  const approve = (p: R) => { put('purchaseOrders', { ...p, status: 'Approved' }, 'approved'); say(`${p.number} approved. Send it to ${refLabel('vendors', p.supplier)} next.`) }
  const reprice = (p: R) => { const g = priceGapOf(p); put('purchaseOrders', { ...p, lines: atListPrices(p) }, 'repriced at list on'); say(`${p.number} repriced at ${refLabel('vendors', p.supplier)}’s list: ${money(g)} saved before GST.`) }
  const reject = (p: R) => { put('purchaseOrders', { ...p, status: 'Cancelled' }, 'rejected'); say(`${p.number} rejected`) }
  const doAward = (q: R) => { award(q, (k, row) => put(k, row)); say(`Awarded to ${refLabel('vendors', q.supplier)}. A draft PO is waiting for approval.`) }
  const revised = (p: R) => { put('purchaseOrders', { ...p, billAmount: Math.min(+p.amount, +p.receivedValue || +p.amount) }, 'recorded a revised bill on'); say(`${p.number}: revised bill matches. It can be paid now.`) }
  const sent = (p: R) => { put('purchaseOrders', { ...p, status: 'Ordered', orderedOn: todayISO() }, 'sent to the supplier'); say(`${p.number} marked as sent. It now counts as on order.`) }
  const backorder = (p: R) => { put('purchaseOrders', backorderOf(p), `raised a backorder from ${p.number}`); put('purchaseOrders', { ...p, backorder: true }, 'raised a backorder from'); say(`Backorder raised with ${refLabel('vendors', p.supplier)} for what didn’t arrive on ${p.number}.`) }
  const review = (q: R, ok: boolean) => { put('requisitions', { ...q, status: ok ? 'Approved' : 'Rejected' }, ok ? 'approved' : 'rejected'); say(ok ? `${q.number} approved. Ask for quotes or raise the PO.` : `${q.number} rejected`) }
  const asked = (q: R) => { put('requisitions', { ...q, status: 'Quotes asked', quotesAskedOn: todayISO() }, 'asked suppliers to quote on'); setRfqFor(null); say(`${q.number} is out for quotes. Add the prices under Quotes as they come in.`) }
  const savePay = () => {
    if (!pay) return
    if (!pay.paidOn) return setPay({ ...pay, err: 'Pick the date you paid.' })
    if (pay.mode !== 'Cash' && !pay.ref.trim()) return setPay({ ...pay, err: 'Add the UTR or cheque number.' })
    put('purchaseOrders', { ...pay.p, ...paidPatch({ paidOn: pay.paidOn, payMode: pay.mode, payRef: pay.ref }, pay.p) }, 'recorded a payment on')
    const tx = tdsOf(pay.p).amount
    say(`Payment of ${money(Math.max(0, (pay.p.toPay ?? pay.p.billTotal) - tx))} to ${refLabel('vendors', pay.p.supplier)} recorded${tx ? `, with ${money(tx)} TDS to deposit by ${fmtDate(tdsDueOf(pay.paidOn))}` : ''}.`); setPay(null)
  }
  const tdsOpen = by(po.filter((p) => p.tdsStatus === 'To deposit'), (p) => +new Date(p.tdsDueOn))
  const tdsGroups = [...new Set(tdsOpen.map((p) => p.tdsDueOn as string))].map((due) => ({ due, rows: tdsOpen.filter((p) => p.tdsDueOn === due) }))
  const tdsDone = by(po.filter((p) => p.tdsStatus === 'Deposited'), (p) => -+new Date(p.tdsDepositedOn))
  const saveTds = () => {
    if (!tdsFor) return
    if (!tdsFor.challan.trim()) return setTdsFor({ ...tdsFor, err: 'Add the challan number.' })
    if (!tdsFor.on) return setTdsFor({ ...tdsFor, err: 'Pick the date it was deposited.' })
    for (const p of tdsFor.rows) put('purchaseOrders', { ...p, tdsChallan: tdsFor.challan.trim(), tdsDepositedOn: tdsFor.on }, 'recorded the TDS deposit on')
    say(`TDS of ${money(sum(tdsFor.rows, 'tds'))} marked deposited on challan ${tdsFor.challan.trim()}.`); setTdsFor(null)
  }

  const spend = sum(po.filter((p) => p.status !== 'Cancelled'), 'amount')
  const open = po.filter((p) => ['Draft', 'Approved', 'Ordered'].includes(p.status))
  const avgScore = vs.length ? Math.round(sum(vs, 'score') / vs.length) : 0
  const waiting = drafts.length + asks.length
  /** Who to ask for a price: suppliers with a list price for the item first, then the best-scoring ones. */
  const rfqSuppliers = (q: R) => { const lt = todayISO(), listed = [...new Set(pl.filter((l) => l.product && l.product === q.product && (!l.validTo || l.validTo >= lt)).map((l) => l.supplier))]; return [...listed.map((id) => vendor(id)).filter(Boolean) as R[], ...by(vs, (v) => -v.score).filter((v) => !listed.includes(v.id))].slice(0, 3) }
  const live = by(ags.filter((a) => ['Active', 'Ending soon'].includes(contractState(a))), (a) => +new Date(a.validTo))
  const callOff = (a: R) => { const u = contractUse(a), q = Math.min(u.left, +a.callOffQty || u.left), row = callOffOf(a, q); put('purchaseOrders', row, `called off ${a.number} with`); say(`${num(q)} ${a.unit ?? ''} of ${a.item} called off ${a.number} at the contract rate. ${row.status === 'Draft' ? 'It waits for the owner’s approval.' : 'It’s approved: send it to the supplier next.'}`.replace('  ', ' ')) }
  const returned = by(po.filter((p) => Array.isArray(p.returns) && p.returns.length), (p) => -+new Date(p.returns[p.returns.length - 1].on))
  const owed = returned.filter((p) => p.debitNote === 'To recover')
  const creep = priceCreep(5)
  const advOpen = po.filter((p) => ['Approved', 'Ordered', 'Received'].includes(p.status) && +p.advancePaid > 0)
  const settle = (p: R) => { put('purchaseOrders', { ...p, debitSettled: true }, 'settled the debit note on'); say(`Debit note on ${p.number} marked settled.`) }
  const parts = po.filter((p) => receiptOf(p) === 'Part received'), imports = po.filter((p) => isImport(p) && ['Approved', 'Ordered'].includes(p.status))

  useDataVersion(); useHashScroll()
  const alerts = procurementAlerts()

  const events: TimelineItem[] = [
    ...po.flatMap((p): TimelineItem[] => {
      const who = refLabel('vendors', p.supplier), out: TimelineItem[] = [{ id: `r-${p.id}`, at: p.date, title: `${p.number} raised: ${p.items}`, detail: `${who} · ${money(p.amount)} + GST`, tone: p.status === 'Cancelled' ? 'slate' : 'blue' }]
      if (p.receivedOn) out.push({ id: `g-${p.id}`, at: p.receivedOn, title: `Goods received on ${p.number}`, detail: `${who} · ${money(p.receivedValue)}${matchOf(p) === 'Short delivery' ? ' · short' : ''}`, tone: matchOf(p) === 'Short delivery' ? 'amber' : 'green' })
      if (p.billDate) out.push({ id: `b-${p.id}`, at: p.billDate, title: `Bill ${p.billNo} entered on ${p.number}`, detail: `${who} · ${money(p.billTotal)}${isHeld(p) ? ' · on hold' : ''}`, tone: isHeld(p) ? 'red' : 'slate' })
      if (p.paidOn) out.push({ id: `p-${p.id}`, at: p.paidOn, title: `Paid ${who}`, detail: `${p.number} · ${money(p.billTotal)} · ${p.payRef ?? ''}`, tone: 'green' })
      return out
    }),
    ...rq.map((q): TimelineItem => ({ id: `q-${q.id}`, at: q.date, title: `${q.requestedBy} asked for ${q.item}`, detail: `${q.number} · ${num(q.qty)}${q.unit ? ` ${q.unit}` : ''} · ${q.status}`, who: q.requestedBy, tone: q.status === 'Rejected' ? 'slate' : 'violet' })),
    ...late.map((p): TimelineItem => ({ id: `l-${p.id}`, at: p.expected, title: `${p.number} was due and hasn’t arrived`, detail: refLabel('vendors', p.supplier), tone: 'red' })),
  ].filter((e) => e.at && e.at <= todayISO())

  const primary = waiting ? <a href="#approvals" className="btn btn-primary">Review {plural(waiting, 'approval')}</a>
    : overdue.length ? <a href="#payables" className="btn btn-primary">Pay {plural(overdue.length, 'overdue bill')}</a>
    : toSend.length ? <a href="#send" className="btn btn-primary">Send {plural(toSend.length, 'order')}</a>
    : <a href="#quotes" className="btn btn-primary">Compare quotes</a>

  return (
    <Page title="Buying desk" kicker="Purchase & Supplier Management" toast={toast} actions={primary}>
      <Brief kicker="This month">
        You can save <Hl tone="good">{moneyCompact(sum(over, 'potentialSaving'))} a month</Hl> on {plural(over.length, 'item')}.{' '}
        {waiting ? <><Hl>{plural(waiting, 'order or request', 'orders and requests')}</Hl> {waiting === 1 ? 'waits' : 'wait'} for approval</> : 'Nothing waits for approval'}
        {held.length ? <>, and <Hl tone="bad">{plural(held.length, 'bill')}</Hl> {held.length === 1 ? 'doesn’t' : 'don’t'} match what arrived</> : ''}.{' '}
        Suppliers are owed <Hl tone={overdue.length ? 'bad' : 'warn'}>{moneyCompact(sum(fortnight, 'toPay'))}</Hl> in the next 14 days{overdue.length ? <>, of which <Hl tone="bad">{moneyCompact(sum(overdue, 'toPay'))}</Hl> is already late</> : ''}.
      </Brief>

      <KeyNumbers
        hero={{ label: 'Savings on the table', value: <>{moneyCompact(sum(over, 'potentialSaving'))}<span className="text-[16px] font-medium text-mute"> /month</span></>, tone: 'good', sub: <>Where you pay above market. Biggest: {over[0] ? `${over[0].item}, ${money(over[0].potentialSaving)}` : 'none'}</>, to: '/m/procurement/e/priceBenchmarks' }}
        metrics={[
          { label: 'Waiting approval', value: waiting, sub: `${plural(drafts.length, 'order')} · ${plural(asks.length, 'request')}`, tone: waiting ? 'amber' : undefined, icon: 'check', to: '/m/procurement#approvals' },
          { label: 'Open orders', value: open.length, sub: late.length ? `${late.length} late · ${toSend.length} to send` : `none late · ${toSend.length} to send`, tone: late.length ? 'amber' : undefined, icon: 'truck', to: '/m/procurement/e/purchaseOrders' },
          { label: 'To pay in 14 days', value: moneyCompact(sum(fortnight, 'toPay')), sub: overdue.length ? `${moneyCompact(sum(overdue, 'toPay'))} overdue` : 'nothing overdue', tone: overdue.length ? 'red' : undefined, icon: 'cash', to: '/m/procurement#payables' },
          { label: 'Bills on hold', value: moneyCompact(heldGap), sub: held.length ? `overbilled on ${plural(held.length, 'bill')}` : 'every bill matches', tone: held.length ? 'red' : undefined, icon: 'receipt', to: '/m/procurement#bills' },
        ]} />

      <WorkArea aside={<Rail alerts={alerts} timeline={events} title="Buying timeline">
          <Panel title="Supplier scorecard" kicker={`On-time and quality · average ${avgScore}`} action={more('/m/procurement/e/vendors', 'All →')} pad={false}>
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
            {waiting === 0 ? <Nothing>No orders or requests are waiting. New requests and awarded quotes land here.</Nothing> : (
              <ul className="px-5">
                {drafts.slice(0, 4).map((p, i, a) => { const v = vendor(p.supplier); const age = daysBetween(p.date, todayISO()); return (
                  <Li key={p.id} last={i === a.length - 1 && !asks.length}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium">{p.items} <span className="font-normal text-faint">· {p.number}</span></p>
                      <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-faint"><span className="flex items-center gap-1.5"><Dot color={tierColor(v?.tier)} />{refLabel('vendors', p.supplier)} · score {v ? Math.round(v.score) : '—'}</span><span>· {p.requestedBy || 'Purchase team'}, {age <= 0 ? 'today' : `${age}d ago`}</span>{priceGapOf(p) > 0 && <span style={{ color: C.warn }}>· {money(priceGapOf(p))} above the supplier’s price list</span>}{isImport(p) && <span>· import in {curOf(p)}</span>}{(() => { const x = vsLastPaid(p).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))[0]; return x && Math.abs(x.pct) >= 2 ? <span style={{ color: x.pct >= 5 ? C.warn : x.pct < 0 ? C.good : undefined }}>· {x.pct > 0 ? `${x.pct}% more` : `${-x.pct}% less`} than the last {fmtCur('INR', x.last.rate)} for {x.l.item}</span> : null })()}</p>
                    </div>
                    <div className="text-right"><p className="mono text-[13.5px] font-medium">{money(p.amount)}</p><p className="text-[11px] text-faint">{+p.amount >= OWNER_LIMIT ? <span className="font-semibold uppercase tracking-wide text-accent-ink">Owner</span> : `+ GST ${money(p.gst)}`}</p></div>
                    <div className="flex gap-1.5">
                      {priceGapOf(p) > 0 && can('purchaseOrders', 'edit') && <Mini onClick={() => reprice(p)} title="Set the lines to the supplier’s own list price">Use list price</Mini>}
                      <Mini onClick={() => approve(p)} disabled={!mayApprove(p)} title={mayApprove(p) ? undefined : +p.amount >= OWNER_LIMIT ? 'Orders this size need the owner' : 'Your role can’t approve orders'}>Approve</Mini>
                      <Mini tone="no" onClick={() => reject(p)} disabled={!mayApprove(p)}>Reject</Mini>
                    </div>
                  </Li>
                ) })}
                {asks.slice(0, 4).map((q, i, a) => { const soon = daysBetween(todayISO(), q.neededBy) <= 7; return (
                  <Li key={q.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium">{q.item} × {num(q.qty)}{q.unit ? ` ${q.unit}` : ''} <span className="font-normal text-faint">· {q.number} · request</span></p>
                      <p className="truncate text-[12px] text-faint">{q.requestedBy}, {q.department} · <span style={soon ? { color: C.warn } : undefined}>needed by {fmtDate(q.neededBy)}</span>{q.reason ? ` · ${q.reason}` : ''}</p>
                    </div>
                    <p className="mono text-right text-[13.5px] font-medium">~{money(q.estValue)}</p>
                    <div className="flex gap-1.5">
                      <Mini onClick={() => review(q, true)} disabled={!mayReview} title={mayReview ? undefined : 'Managers and the owner review requests'}>Approve</Mini>
                      <Mini tone="no" onClick={() => review(q, false)} disabled={!mayReview}>Reject</Mini>
                    </div>
                  </Li>
                ) })}
              </ul>
            )}
          </Panel></div>

          <div id="send" className="scroll-mt-6"><Panel title="Ready to buy" kicker="Approved orders to send, and approved requests to price" action={more('/m/procurement/e/requisitions', 'All requests →')} pad={false}>
            {toSend.length + approvedReqs.length === 0 ? <Nothing>Nothing approved is waiting to go out.</Nothing> : (
              <ul className="px-5">
                {toSend.map((p, i) => { const v = vendor(p.supplier), m = poMessage(p); return (
                  <Li key={p.id} last={i === toSend.length - 1 && !approvedReqs.length}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium">{p.number} to {refLabel('vendors', p.supplier)}</p>
                      <p className="truncate text-[12px] text-faint">{p.items} · {isImport(p) ? `${fmtCur(curOf(p), p.fcyValue)}, import` : `${money(p.total)} incl. GST`} · deliver by {fmtDate(p.expected)}{priceGapOf(p) > 0 ? ` · ${money(priceGapOf(p))} above list` : ''}</p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {v?.phone && <Ext href={waLink(v.phone, m.body)}>WhatsApp</Ext>}
                      {v?.email && <Ext href={mailLink(v.email, m.subject, m.body)}>Email</Ext>}
                      {can('purchaseOrders', 'edit') && <Mini tone="go" onClick={() => sent(p)} title="After you have sent it">Mark sent</Mini>}
                    </div>
                  </Li>
                ) })}
                {approvedReqs.map((q, i) => (
                  <li key={q.id} className={`py-3 ${i === approvedReqs.length - 1 ? '' : 'border-b border-line'}`}>
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-medium">{q.item} × {num(q.qty)}{q.unit ? ` ${q.unit}` : ''} <span className="font-normal text-faint">· {q.number}</span></p>
                        <p className="truncate text-[12px] text-faint">{q.status === 'Quotes asked' ? `Quotes asked ${q.quotesAskedOn ? fmtDate(q.quotesAskedOn) : ''}; add prices under Quotes, or raise the PO` : `Approved · needed by ${fmtDate(q.neededBy)} · ~${money(q.estValue)}${(() => { const b = cheapestList(q.product, +q.qty, q.neededBy); return b ? ` · best list price ${fmtCur(b.row.currency || 'INR', +b.row.price)} from ${refLabel('vendors', b.row.supplier)}` : '' })()}`}</p>
                      </div>
                      {q.status === 'Approved' && can('requisitions', 'edit') && <Mini onClick={() => setRfqFor(rfqFor === q.id ? null : q.id)}>{rfqFor === q.id ? 'Close' : 'Ask for quotes'}</Mini>}
                      {more('/m/procurement/e/requisitions', 'Raise PO →')}
                    </div>
                    {rfqFor === q.id && (
                      <div className="mt-2.5 rounded-md border border-line bg-paper/60 p-3">
                        <p className="mb-2 text-[12.5px] text-mute">Send the request from your own WhatsApp or mail to three suppliers (those with a price for this item first), then mark it as out for quotes.</p>
                        <ul className="space-y-1.5">
                          {rfqSuppliers(q).map((v) => { const m = rfqMessage(q, v.id), lp = listPrice(v.id, q.product, +q.qty, v.currency || 'INR'); return (
                            <li key={v.id} className="flex items-center gap-2 text-[13px]"><Dot color={tierColor(v.tier)} /><span className="min-w-0 flex-1 truncate">{v.name} <span className="text-faint">· score {Math.round(v.score)}{lp ? ` · list ${fmtCur(lp.currency || 'INR', +lp.price)}` : ''}</span></span>{v.phone && <Ext href={waLink(v.phone, m.body)}>WhatsApp</Ext>}{v.email && <Ext href={mailLink(v.email, m.subject, m.body)}>Email</Ext>}</li>
                          ) })}
                        </ul>
                        <div className="mt-2.5 text-right"><Mini tone="go" onClick={() => asked(q)}>Mark as out for quotes</Mini></div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel></div>

          <div id="bills" className="scroll-mt-6">
            <Panel title="Bills to check before paying" kicker="PO, goods received and bill compared" pad={false}>
              {held.length + short.length === 0 ? <Nothing>Every bill matches. Nothing is on hold.</Nothing> : (
                <ul className="px-5">
                  {[...held, ...short.filter((p) => !held.includes(p))].slice(0, 5).map((p, i, a) => { const m = matchOf(p), base = Math.min(+p.amount, +p.receivedValue || +p.amount), gap = +p.billAmount - base, isShort = (+p.receivedValue || 0) < +p.amount * 0.98; return (
                    <Li key={p.id} last={i === a.length - 1}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-medium">{refLabel('vendors', p.supplier)} <span className="font-normal text-faint">· {p.number}</span></p>
                        <p className="text-[12px] leading-snug text-mute">{isHeld(p) ? <>Billed {money(p.billAmount)} for goods worth {money(base)}: <span style={{ color: C.bad }}>{money(gap)} extra</span></> : <>Only {money(p.receivedValue)} of {money(p.amount)} arrived. Pay for what came{p.status === 'Received' ? '' : '; the bill matches that'}.</>}</p>
                      </div>
                      <div className="flex gap-1.5">
                        {isHeld(p) && can('purchaseOrders', 'edit') ? <Mini onClick={() => revised(p)} title="The supplier sent a corrected bill">Revised bill in</Mini> : !isShort ? <Badge value={m} /> : null}
                        {isShort && can('purchaseOrders', 'create') && <Mini onClick={() => backorder(p)} title="Order what didn’t arrive from the same supplier">Backorder the rest</Mini>}
                      </div>
                    </Li>
                  ) })}
                </ul>
              )}
            </Panel>
          </div>

          {returned.length > 0 && <div id="returns" className="scroll-mt-6"><Panel title="Goods sent back" kicker={owed.length ? `${money(sum(owed, 'debitTotal'))} to recover from suppliers` : 'Debit notes on returns'} action={more('/m/procurement/e/purchaseOrders', 'All orders →')} pad={false}>
            <ul className="px-5">
              {returned.slice(0, 4).map((p, i, a) => { const x = p.returns[p.returns.length - 1], back = returnedQty(p), what = p.lines.map((l: R, k: number) => (back[k] ? `${l.item} × ${num(back[k])}` : '')).filter(Boolean).join(', '); return (
                <Li key={p.id} last={i === a.length - 1}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium">{refLabel('vendors', p.supplier)} <span className="font-normal text-faint">· {x.number} · {p.number}</span></p>
                    <p className="truncate text-[12px] text-faint">{what} · {x.reason.toLowerCase()} · {fmtDate(x.on)}</p>
                  </div>
                  <p className="mono text-right text-[13px]">{money(debitOf(p).total)}<span className="block text-[11px] font-sans" style={{ color: p.debitNote === 'To recover' ? C.warn : undefined }}>{p.debitNote === 'Deduct from bill' ? 'off the bill' : p.debitNote?.toLowerCase()}</span></p>
                  {p.debitNote === 'To recover' && can('purchaseOrders', 'edit') && <Mini onClick={() => settle(p)} title="The supplier refunded it or took it off a later bill">Settled</Mini>}
                </Li>
              ) })}
            </ul>
            <p className="border-t border-line px-5 py-2.5 text-[12px] text-faint">Use “Return goods to supplier” on a received order. Before you pay, the debit note comes off the bill; after, it’s money to get back.</p>
          </Panel></div>}

          {(tdsOpen.length > 0 || tdsDone.length > 0) && <div id="tds" className="scroll-mt-6"><Panel title="TDS to deposit" kicker={tdsOpen.length ? `${money(sum(tdsOpen, 'tds'))} deducted from supplier payments, not yet with the government` : 'Tax deducted from supplier payments'} action={more('/m/procurement/e/purchaseOrders', 'All orders →')} pad={false}>
            {tdsGroups.length === 0 ? <Nothing>All TDS deducted so far has been deposited. Latest challan {tdsDone[0]?.tdsChallan} on {fmtDate(tdsDone[0]?.tdsDepositedOn)}.</Nothing> : (
              <ul className="px-5">
                {tdsGroups.map((g, i, a) => { const n = daysBetween(todayISO(), g.due); return (
                  <Li key={g.due} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium">Due {fmtDate(g.due)} <span className="font-normal text-faint">· {plural(g.rows.length, 'payment')}</span></p>
                      <p className="truncate text-[12px] text-faint">{g.rows.map((p) => `${refLabel('vendors', p.supplier)} ${money(+p.tds)} (${String(p.tdsKind ?? '').toLowerCase()})`).join(', ')}</p>
                    </div>
                    <p className="mono text-right text-[13px]">{money(sum(g.rows, 'tds'))}<span className="block text-[11px] font-sans" style={{ color: n < 0 ? C.bad : n <= 7 ? C.warn : undefined }}>{dueText(n)}</span></p>
                    {can('purchaseOrders', 'edit') && <Mini onClick={() => setTdsFor({ due: g.due, rows: g.rows, challan: '', on: todayISO() })} title="Record the challan once you have paid it at the bank or online">Deposited</Mini>}
                  </Li>
                ) })}
              </ul>
            )}
            <p className="border-t border-line px-5 py-2.5 text-[12px] text-faint">TDS is worked out when you record a payment, from each supplier’s kind of work and this year’s total. The monthly CSV under Purchase orders is for the challan, the quarterly return and Form 16A.</p>
          </Panel></div>}

          <div id="payables" className="scroll-mt-6"><Panel title="Bills due to pay" kicker="Checked bills, by due date, including GST" action={more('/m/procurement/e/purchaseOrders', 'All bills →')} pad={false}>
            {payables.length === 0 ? <Nothing>No checked bills are waiting to be paid.</Nothing> : (
              <>
                <ul className="px-5">
                  {payables.slice(0, 6).map((p, i, a) => { const n = dueIn(p); return (
                    <Li key={p.id} last={i === a.length - 1}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-medium">{refLabel('vendors', p.supplier)} <span className="font-normal text-faint">· bill {p.billNo} · {p.number}</span></p>
                        <p className="text-[12px] text-faint"><span style={{ color: n < 0 ? C.bad : n <= 7 ? C.warn : undefined }}>{dueText(n)}</span> · {fmtDate(p.dueOn)} · {p.terms}</p>
                      </div>
                      <p className="mono text-right text-[13.5px] font-medium">{money(p.toPay ?? p.billTotal)}{+p.debitTotal || +p.advancePaid ? <span className="block text-[11px] font-normal text-faint">after {[+p.debitTotal ? `${money(+p.debitTotal)} debit note` : '', +p.advancePaid ? `${money(+p.advancePaid)} advance` : ''].filter(Boolean).join(' and ')}</span> : null}</p>
                      {can('purchaseOrders', 'edit') && <Mini onClick={() => setPay({ p, paidOn: todayISO(), mode: 'NEFT', ref: '' })}>Record payment</Mini>}
                    </Li>
                  ) })}
                </ul>
                <p className="border-t border-line px-5 py-2.5 text-[12px] text-faint">Pay from your bank as usual, then record it here with the UTR. Bills on hold are left out until they match.{advOpen.length ? ` ${money(sum(advOpen, 'advancePaid'))} is already paid in advance on ${plural(advOpen.length, 'order')} not yet billed (${advOpen.map((p) => p.number).join(', ')}); it comes off those bills.` : ''}</p>
              </>
            )}
          </Panel></div>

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
            {rfqs.length > 0 && <p className="border-t border-line px-5 py-2.5 text-[12px] text-faint">Best value is the lowest total from a supplier scoring 80 or more on delivery and quality. Awarding raises a draft PO with GST lines for approval.</p>}
          </Panel></div>

          <div id="contracts" className="scroll-mt-6"><Panel title="Supplier contracts" kicker="Agreed rates, called off as you need them" action={more('/m/procurement/e/agreements', 'All contracts →')} pad={false}>
            {live.length === 0 ? <Nothing>No live rate contracts. Agree one with a regular supplier to fix the rate for the months ahead, then call off orders against it.</Nothing> : (
              <>
                <ul className="px-5">
                  {live.slice(0, 4).map((a, i, arr) => { const u = contractUse(a), d = daysBetween(todayISO(), a.validTo), behind = d <= 30 && u.left > +a.qty * 0.2; return (
                    <Li key={a.id} last={i === arr.length - 1}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-medium">{a.item} <span className="font-normal text-faint">· {refLabel('vendors', a.supplier)} · {a.number}</span></p>
                        <div className="mt-1 flex items-center gap-2"><div className="w-28"><Bullet value={u.used} max={100} h={6} /></div><span className="text-[12px] text-faint">{num(u.taken)} of {num(+a.qty)} {a.unit ?? ''} taken · <span style={{ color: behind ? C.warn : undefined }}>ends {fmtDate(a.validTo)}{behind ? `, ${num(u.left)} left` : ''}</span></span></div>
                      </div>
                      <p className="mono text-right text-[13px]">{fmtCur(a.currency || 'INR', +a.rate)}<span className="block text-[11px] text-faint">per {a.unit ?? 'unit'}</span></p>
                      {can('purchaseOrders', 'create') && <Mini onClick={() => callOff(a)} title={`Raise a PO for ${num(Math.min(u.left, +a.callOffQty || u.left))} at the contract rate`}>Call off</Mini>}
                    </Li>
                  ) })}
                </ul>
                <p className="border-t border-line px-5 py-2.5 text-[12px] text-faint">A call-off raises a PO at the agreed rate for the usual order size. Change the quantity from the contract’s own page.</p>
              </>
            )}
          </Panel></div>

          {creep.length > 0 && <div id="prices" className="scroll-mt-6"><Panel title="Prices going up" kicker="Average price paid, last 3 months against the 3 before" pad={false}>
            <ul className="px-5">
              {creep.slice(0, 4).map((x, i, a) => { const h = priceHistory(x.prod.id), last = h[0]; return (
                <Li key={x.prod.id} last={i === a.length - 1}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium">{x.prod.name}</p>
                    <p className="truncate text-[12px] text-faint">{fmtCur('INR', x.before)} → {fmtCur('INR', x.now)} per {x.prod.unit ?? 'unit'}{last ? ` · last ${fmtCur('INR', last.rate)} from ${refLabel('vendors', last.supplier)}, ${fmtDate(last.date)}` : ''}</p>
                  </div>
                  <p className="mono text-right text-[13.5px] font-medium" style={{ color: C.warn }}>+{x.pct}%</p>
                </Li>
              ) })}
            </ul>
            <p className="border-t border-line px-5 py-2.5 text-[12px] text-faint">From your own orders, in rupees, imports included at their order rate. Ask two or three suppliers to quote, or fix the rate with a contract. The full six-month view is in the purchase analysis download.</p>
          </Panel></div>}

          <Panel title="What you pay vs the market" kicker="Biggest gaps" action={more('/m/procurement/e/priceBenchmarks', 'All price checks →')}>
            {over.length === 0 ? <Nothing>You are at or below market on every tracked item.</Nothing> : <Dumbbell aLabel="Our price" bLabel="Market price" rows={over.slice(0, 5).map((b) => ({ label: b.item, sub: refLabel('vendors', b.supplier), a: +b.ourPrice, b: +b.marketPrice }))} />}
          </Panel>

          <Panel title="Where the money goes" kicker={`Spend by supplier · ${moneyCompact(spend)} in 6 months, before GST`} action={more('/m/procurement/e/vendors', 'Suppliers →')} pad={false}>
            <div className="overflow-x-auto px-2"><table className="tbl w-full"><thead><tr><th>Supplier</th><th>Share of spend</th><th className="num">Spend</th><th className="num">On time</th><th className="num hidden 2xl:table-cell">Avg. lead</th></tr></thead><tbody>
              {stats.filter((s) => s.spend > 0).slice(0, 6).map((s) => (
                <tr key={s.v.id}>
                  <td><p className="font-medium">{s.v.name}</p><p className="text-[11.5px] text-faint">{plural(s.orders, 'order')} · {s.v.category}</p></td>
                  <td><div className="flex items-center gap-2"><div className="w-24"><Bullet value={s.share * 100} max={100} h={6} /></div><span className="mono text-[12px]">{Math.round(s.share * 100)}%</span></div></td>
                  <td className="num mono">{moneyCompact(s.spend)}</td>
                  <td className="num mono" style={{ color: s.onTime == null ? undefined : s.onTime >= 85 ? C.good : s.onTime >= 65 ? C.warn : C.bad }}>{s.onTime == null ? '—' : `${s.onTime}%`}</td>
                  <td className="num mono hidden 2xl:table-cell">{s.lead == null ? '—' : `${s.lead} days`}</td>
                </tr>
              ))}
            </tbody></table></div>
            <p className="border-t border-line px-5 py-2.5 text-[12px] text-faint">{top && top.share > 0.3 ? <>{top.v.name} takes {Math.round(top.share * 100)}% of your spend. A second approved supplier for its items lowers the risk if it slips.</> : <>No single supplier takes more than 30% of spend. On time is worked out from your own goods receipts against the PO’s expected date.</>}</p>
          </Panel>

          <Panel title="Orders in motion" kicker="From request to payment" action={more('/m/procurement/e/purchaseOrders', 'Order board →')} pad={false}>
            <div className="grid grid-cols-3 gap-px bg-line sm:grid-cols-6">
              {stages.map((s) => { const g = po.filter((p) => p.status === s); return (
                <div key={s} className="bg-surface p-3"><p className="kicker">{s}</p><p className="display mt-1 text-[26px] font-semibold leading-none">{g.length}</p><p className="mono mt-1 text-[11.5px] text-faint">{moneyCompact(sum(g, 'amount'))}</p></div>
              ) })}
            </div>
            {(parts.length > 0 || imports.length > 0) && <p className="border-t border-line px-5 py-2.5 text-[12px] text-faint">{parts.length ? `${plural(parts.length, 'order')} part received, waiting for the rest (${parts.map((p) => p.number).join(', ')}). ` : ''}{imports.length ? `${plural(imports.length, 'import')} on order, priced in ${[...new Set(imports.map(curOf))].join(', ')}.` : ''}</p>}
          </Panel>
      </WorkArea>

      <Modal open={!!pay} onClose={() => setPay(null)} title={pay ? `Pay ${refLabel('vendors', pay.p.supplier)}` : ''}
        footer={<><Button onClick={() => setPay(null)}>Cancel</Button><Button variant="primary" onClick={savePay}>Record payment</Button></>}>
        {pay && (
          <div className="space-y-3">
            <p className="text-[13px] text-mute">Bill {pay.p.billNo} on {pay.p.number}: <b className="mono text-ink">{money(pay.p.toPay ?? pay.p.billTotal)}</b> including GST{+pay.p.debitTotal || +pay.p.advancePaid ? ` (bill ${money(pay.p.billTotal)} less ${[+pay.p.debitTotal ? `debit note ${money(+pay.p.debitTotal)}` : '', +pay.p.advancePaid ? `advance ${money(+pay.p.advancePaid)}` : ''].filter(Boolean).join(' and ')})` : ''}, {dueText(dueIn(pay.p))}. This records a payment you made from your bank; nothing is paid from here.</p>
            {(() => { const tx = tdsOf(pay.p); return tx.amount ? <p className="text-[13px] text-mute">Deduct TDS of <b className="mono text-ink">{money(tx.amount)}</b> ({tx.rate}% of {money(tx.base)}, {tx.kind.toLowerCase()}) and send <b className="mono text-ink">{money(Math.max(0, (pay.p.toPay ?? pay.p.billTotal) - tx.amount))}</b> to the supplier. Deposit it with the government by {fmtDate(tdsDueOf(pay.paidOn || todayISO()))}.{tx.note ? ` ${tx.note}` : ''}</p> : null })()}
            <label className="block text-[12.5px] font-semibold">Paid on<input type="date" className="input mt-1" value={pay.paidOn} onChange={(e: { target: { value: string } }) => setPay({ ...pay, err: undefined, paidOn: e.target.value })} /></label>
            <label className="block text-[12.5px] font-semibold">Mode<select className="input mt-1" value={pay.mode} onChange={(e: { target: { value: string } }) => setPay({ ...pay, err: undefined, mode: e.target.value })}>{MODES.map((m) => <option key={m}>{m}</option>)}</select></label>
            {pay.mode !== 'Cash' && <label className="block text-[12.5px] font-semibold">UTR / cheque no.<input className="input mt-1" value={pay.ref} onChange={(e: { target: { value: string } }) => setPay({ ...pay, err: undefined, ref: e.target.value })} /></label>}
            {pay.err && <p className="text-[12.5px] text-red-700">{pay.err}</p>}
          </div>
        )}
      </Modal>
      <Modal open={!!tdsFor} onClose={() => setTdsFor(null)} title={tdsFor ? `TDS deposit due ${fmtDate(tdsFor.due)}` : ''}
        footer={<><Button onClick={() => setTdsFor(null)}>Cancel</Button><Button variant="primary" onClick={saveTds}>Mark deposited</Button></>}>
        {tdsFor && (
          <div className="space-y-3">
            <p className="text-[13px] text-mute"><b className="mono text-ink">{money(sum(tdsFor.rows, 'tds'))}</b> deducted from {plural(tdsFor.rows.length, 'supplier payment')} ({tdsFor.rows.map((p) => p.number).join(', ')}). This only records a deposit you made; nothing is paid from here.</p>
            <label className="block text-[12.5px] font-semibold">Challan no. (BSR code and serial)<input className="input mt-1" value={tdsFor.challan} onChange={(e: { target: { value: string } }) => setTdsFor({ ...tdsFor, err: undefined, challan: e.target.value })} /></label>
            <label className="block text-[12.5px] font-semibold">Deposited on<input type="date" className="input mt-1" value={tdsFor.on} onChange={(e: { target: { value: string } }) => setTdsFor({ ...tdsFor, err: undefined, on: e.target.value })} /></label>
            {tdsFor.err && <p className="text-[12.5px] text-red-700">{tdsFor.err}</p>}
          </div>
        )}
      </Modal>
    </Page>
  )
}

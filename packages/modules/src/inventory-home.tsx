import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useRows, refLabel, Panel, Brief, Hl, Bullet, SegBar, BarRows, Badge, Modal, Button, C, money, moneyCompact, fmtDate, daysBetween, todayISO, WorkArea, useDataVersion, type TimelineItem } from '@tb/core'
import { Page, Li, Mini, Nothing, KeyNumbers, Rail, more, useDesk, useHashScroll, sum, by, plural, type R } from './desk'
import { addDays } from './procurement'
import { paceMap, openPOFor, inventoryAlerts, locationStock, LOC } from './inventory'

const OPEN = ['Draft', 'Approved', 'Ordered']
const ago = (d: string) => daysBetween(d, todayISO())

/** Pace per item, recomputed when products or movements change. */
function usePace() {
  const ps = useRows('products'), mv = useRows('stockMovements')
  return useMemo(() => paceMap(ps, mv), [ps, mv])
}

/** Suggested order: enough to bring stock to 2.5× the reorder level, at least one reorder level's worth. */
const suggestQty = (p: R) => Math.max(+p.reorderLevel || 1, Math.round((+p.reorderLevel || 1) * 2.5 - (+p.stock || 0)))

export function InventoryHome() {
  const ps = useRows('products'), sl = useRows('stockLevels'), mv = useRows('stockMovements'), pos = useRows('purchaseOrders'), vs = useRows('vendors'), trf = useRows('transfers'), sns = useRows('serials')
  const go = useNavigate()
  const where = useMemo(() => locationStock(ps, trf, mv), [ps, trf, mv])
  const [shift, setShift] = useState<{ p: R; from: string; to: string; qty: number } | null>(null)
  const { can, put, say, toast, user } = useDesk()
  const pace = usePace()
  const [ask, setAsk] = useState<{ p: R; qty: number; supplier: string } | null>(null)
  const [askAll, setAskAll] = useState(false)
  const [code, setCode] = useState(''), [hit, setHit] = useState<R | null>(null), [moveQty, setMoveQty] = useState(1), [sn, setSn] = useState<R | null>(null)

  const openPO = (p: R) => openPOFor(pos, p)
  useDataVersion(); useHashScroll()
  const need = by(ps.filter((p) => p.status !== 'In Stock'), (p) => (+p.stock || 0) / (+p.reorderLevel || 1))
  const out = ps.filter((p) => p.status === 'Out of Stock')
  const noPO = need.filter((p) => !openPO(p))
  const slow = by(ps.filter((p) => +p.stock > 0 && (!pace.get(p.id)?.lastOut || ago(pace.get(p.id)!.lastOut!) > 90)), (p) => -p.stockValue)
  const slowValue = sum(slow, 'stockValue'), stockValue = sum(ps, 'stockValue')
  const expiring = by(sl.filter((s) => s.expiryStatus === 'Expiring' || s.expiryStatus === 'Expired'), (s) => +new Date(s.expiry))
  const costOf = (pid: string) => +(ps.find((p) => p.id === pid)?.cost ?? 0)
  const expValue = expiring.reduce((a, s) => a + (+s.qty || 0) * costOf(s.product), 0)
  // Sales you could lose in the next 7 days: days without stock × daily sales × sale price, for items not already on order.
  const atRisk = (p: R) => { const k = pace.get(p.id); if (!k || k.daily <= 0) return 0; const short = Math.max(0, 7 - (k.cover ?? 0)); return short * k.daily * (+p.price || +p.cost || 0) }
  const riskValue = sum(noPO.map((p) => ({ v: atRisk(p) })), 'v')
  const turns = (() => { const cogs = sum(mv.filter((x) => x.type === 'Outbound' && ago(x.date) <= 60).map((x) => ({ v: (+x.qty || 0) * costOf(x.product) })), 'v') * 6; return stockValue ? cogs / stockValue : 0 })()

  const vendorFor = (p: R) => by(vs.filter((v) => v.category === p.category), (v) => -v.score)[0] ?? by(vs, (v) => -v.score)[0]
  const raise = (p: R, qty: number, supplier: string) => {
    const lead = 7
    const row = put('purchaseOrders', { supplier, product: p.id, items: `${p.name} × ${qty} ${p.unit || ''}`.trim(), date: todayISO(), expected: addDays(todayISO(), lead), amount: Math.round(qty * (+p.cost || 0)), status: 'Draft', requestedBy: `Reorder alert · ${user?.name ?? ''}` }, 'raised from a reorder alert')
    return row?.number as string | undefined
  }
  const raiseAll = () => { const n = noPO.map((p) => raise(p, suggestQty(p), vendorFor(p)?.id)).filter(Boolean); setAskAll(false); say(`${plural(n.length, 'draft PO')} raised for approval`) }

  const find = (q: string) => { const t = q.trim().toLowerCase(); if (!t) return null; return ps.find((p) => String(p.sku).toLowerCase() === t) ?? ps.find((p) => String(p.name).toLowerCase().includes(t) || String(p.sku).toLowerCase().includes(t)) ?? null }
  const move = (type: 'Inbound' | 'Outbound') => {
    if (!hit) return
    const q = Math.max(1, Math.round(moveQty || 0)), cur = ps.find((p) => p.id === hit.id) ?? hit
    if (type === 'Outbound' && q > +cur.stock) { say(`Only ${cur.stock} in stock. Check the count before issuing more.`); return }
    put('stockMovements', { date: todayISO(), product: cur.id, type, qty: q, location: cur.location, reference: 'Quick scan', by: user?.name })
    const next = put('products', { ...cur, stock: (+cur.stock || 0) + (type === 'Inbound' ? q : -q) })
    if (next) setHit(next)
    say(`${type === 'Inbound' ? 'Received' : 'Issued'} ${q} × ${cur.name}. Stock now ${(+cur.stock || 0) + (type === 'Inbound' ? q : -q)}.`)
  }
  const onHand = (pid: string, loc: string) => where.get(pid)?.at[loc] ?? 0
  const startShift = (p: R) => { const from = LOC.reduce((a, l) => (onHand(p.id, l) > onHand(p.id, a) ? l : a), p.location || LOC[0]); setShift({ p, from, to: LOC.find((l) => l !== from)!, qty: 1 }) }
  const shiftErr = !shift ? null : shift.from === shift.to ? 'Pick two different locations.' : !(shift.qty > 0) ? 'Enter how many units to move.' : shift.qty > onHand(shift.p.id, shift.from) ? `Only ${onHand(shift.p.id, shift.from)} on hand at ${shift.from}.` : null
  const saveShift = (now: boolean) => {
    if (!shift || shiftErr) return
    const t = put('transfers', { date: todayISO(), product: shift.p.id, from: shift.from, to: shift.to, qty: Math.round(shift.qty), status: now ? 'In transit' : 'Draft', dispatched: now ? todayISO() : '', by: user?.name }, now ? 'dispatched' : 'raised')
    if (now && t) put('stockMovements', { date: todayISO(), product: shift.p.id, type: 'Transfer', qty: Math.round(shift.qty), location: shift.from, reference: `${t.code} out to ${shift.to}`, by: user?.name })
    setShift(null); say(now ? `${t?.code ?? 'Transfer'} is on its way to ${shift.to}` : `${t?.code ?? 'Transfer'} saved. Dispatch it from Transfer Orders when it leaves.`)
  }
  const receive = (t: R) => {
    put('transfers', { ...t, status: 'Received', received: todayISO() }, 'received')
    put('stockMovements', { date: todayISO(), product: t.product, type: 'Transfer', qty: +t.qty, location: t.to, reference: `${t.code} in from ${t.from}`, by: user?.name })
    say(`${t.code} received at ${t.to}`)
  }
  const moving = by(trf.filter((t) => t.status === 'In transit' || t.status === 'Draft'), (t) => (t.status === 'In transit' ? 0 : 1))
  const transitValue = sum([...where.entries()].map(([pid, s]) => ({ v: s.transit * costOf(pid) })), 'v')
  const liveHit = hit ? ps.find((p) => p.id === hit.id) ?? hit : null

  const alerts = inventoryAlerts()

  const events: TimelineItem[] = [
    ...mv.filter((m) => ago(m.date) <= 21).map((m): TimelineItem => ({ id: m.id, at: m.date, title: `${m.type === 'Inbound' ? 'Received' : m.type === 'Outbound' ? 'Issued' : m.type === 'Transfer' ? 'Moved' : 'Adjusted'} ${m.qty} × ${refLabel('products', m.product)}`, detail: `${m.location} · ${m.reference}`, who: m.by, tone: m.type === 'Inbound' ? 'green' : m.type === 'Outbound' ? 'blue' : 'slate' })),
    ...trf.filter((t) => t.status === 'Draft').map((t): TimelineItem => ({ id: t.id, at: t.date, title: `${t.code} waiting to go: ${t.qty} × ${refLabel('products', t.product)}`, detail: `${t.from} to ${t.to}`, who: t.by, tone: 'amber', to: '/m/inventory/e/transfers' })),
    ...pos.filter((o) => o.product && OPEN.includes(o.status)).map((o): TimelineItem => ({ id: o.id, at: o.date, title: `${o.number} raised for ${refLabel('products', o.product)}`, detail: `${refLabel('vendors', o.supplier)} · ${o.status}`, tone: 'amber' })),
  ]

  return (
    <Page title="Stock room" kicker="Inventory Management System" toast={toast}
      actions={<>
        <Button icon="list" onClick={() => go('/m/inventory/p/labels')}>Print labels</Button>
        {noPO.length && can('purchaseOrders', 'create') ? <Button variant="primary" icon="cart" onClick={() => setAskAll(true)}>Raise POs for {plural(noPO.length, 'low item')}</Button> : null}
      </>}>
      <Brief kicker="On the shelves">
        <Hl tone={need.length ? 'warn' : 'good'}>{plural(need.length, 'item')}</Hl> {need.length === 1 ? 'needs' : 'need'} reordering{out.length ? <>, <Hl tone="bad">{out.length} out of stock</Hl></> : null}.{' '}
        <Hl>{moneyCompact(slowValue)}</Hl> is stuck in stock that hasn’t sold in 90 days.
      </Brief>

      <KeyNumbers
        hero={{ label: 'Sales at risk this week', value: moneyCompact(riskValue), tone: riskValue ? 'bad' : 'good', sub: noPO.length ? <>From {plural(noPO.length, 'low item')} with nothing on order, at today’s sales pace</> : 'Every low item is already on order', to: '/m/inventory#reorder' }}
        metrics={[
          { label: 'Reorder alerts', value: need.length, sub: `${need.length - noPO.length} already on order`, tone: need.length ? 'amber' : undefined, icon: 'cart', to: '/m/inventory/e/products' },
          { label: 'Stock value', value: moneyCompact(stockValue), sub: `at cost · turns ${turns.toFixed(1)}× a year`, icon: 'package', to: '/m/inventory/e/products' },
          { label: 'Cash in slow stock', value: moneyCompact(slowValue), sub: `${Math.round((slowValue / (stockValue || 1)) * 100)}% of stock, unsold 90 days`, tone: slowValue ? 'amber' : undefined, icon: 'clock', to: '/m/inventory#slow' },
          { label: 'Expiring stock', value: moneyCompact(expValue), sub: plural(expiring.length, 'batch', 'batches'), tone: expValue ? 'amber' : undefined, icon: 'flag', to: '/m/inventory/e/stockLevels' },
        ]} />

      <WorkArea aside={<Rail alerts={alerts} timeline={events} title="Stock timeline">
          <Panel title="Where your stock money sits" kicker="Stock value by health and place" action={more('/m/inventory/e/transfers', 'Transfers →')}>
            <SegBar height={22} format={moneyCompact} parts={[
              { label: 'Selling well', value: sum(ps.filter((p) => p.status === 'In Stock' && !slow.includes(p)), 'stockValue'), color: C.good },
              { label: 'Below reorder', value: sum(ps.filter((p) => p.status !== 'In Stock' && !slow.includes(p)), 'stockValue'), color: C.warn },
              { label: 'Unsold 90 days', value: slowValue, color: C.bad },
            ]} />
            <div className="mt-5"><BarRows format={moneyCompact} rows={[...LOC.map((l) => ({ label: l, value: ps.reduce((a, p) => a + Math.max(0, onHand(p.id, l)) * (+p.cost || 0), 0) })), ...(transitValue ? [{ label: 'On the road', value: transitValue }] : [])]} /></div>
          </Panel>
      </Rail>}>
          <section className="card p-4">
            <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const t = code.trim().toLowerCase(), s = t ? sns.find((x) => String(x.serial).toLowerCase() === t) ?? null : null, p = s ? ps.find((x) => x.id === s.product) ?? null : find(code); setSn(s); setHit(p); setMoveQty(1); if (!p) say(`No item or serial matches “${code}”`) }}>
              <label htmlFor="scan" className="kicker w-full">Scan a barcode or type a SKU, name or serial</label>
              <input id="scan" className="input min-w-0 flex-1" placeholder="e.g. SKU-0003, Bearing or a serial number" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
              <Button type="submit">Find</Button>
            </form>
            {liveHit ? (
              <div className="fade-in mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg bg-paper px-4 py-3">
                <div className="min-w-0 flex-1"><p className="text-[14.5px] font-semibold">{liveHit.name}</p><p className="text-[12px] text-faint">{liveHit.sku} · {liveHit.location} · reorder at {liveHit.reorderLevel}</p></div>
                <div className="text-right"><p className="mono text-[20px] font-semibold leading-none">{liveHit.stock}</p><Badge value={liveHit.status} /></div>
                {can('stockMovements', 'create') && <div className="flex items-center gap-1.5">
                  <input type="number" min={1} aria-label="Quantity" className="input w-20 py-1" value={moveQty} onChange={(e) => setMoveQty(+e.target.value)} />
                  <Mini onClick={() => move('Inbound')}>Stock in</Mini><Mini onClick={() => move('Outbound')}>Stock out</Mini>
                </div>}
                {sn && sn.product === liveHit.id && (() => { const s = sns.find((x) => x.id === sn.id) ?? sn, live = s.warrantyTill && s.warrantyTill >= todayISO(); return (
                  <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2 text-[12.5px]">
                    <span className="mono font-medium">{s.serial}</span><Badge value={s.status} tone={s.status === 'In stock' ? 'green' : s.status === 'Sold' ? 'blue' : s.status === 'Returned' ? 'amber' : 'slate'} />
                    <span className="text-mute">{s.status === 'In stock' ? `at ${s.location}` : s.soldTo ? `sold to ${s.soldTo}${s.soldOn ? ` on ${fmtDate(s.soldOn)}` : ''}` : ''}{s.warrantyTill ? `, warranty ${live ? 'until' : 'ended'} ${fmtDate(s.warrantyTill)}` : ''}</span>
                    <Link className="ml-auto text-accent-ink hover:underline" to="/m/inventory/e/serials">All serials</Link>
                  </div>
                ) })()}
                <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-2 text-[12px] text-mute">
                  {LOC.map((l) => <span key={l}>{l} <b className="mono text-ink">{Math.max(0, onHand(liveHit.id, l))}</b></span>)}
                  {(where.get(liveHit.id)?.transit ?? 0) > 0 && <span>on the road <b className="mono text-ink">{where.get(liveHit.id)!.transit}</b></span>}
                  <span className="ml-auto flex gap-3">
                    {can('transfers', 'create') && <button className="text-accent-ink hover:underline" onClick={() => startShift(liveHit)}>Move to another site</button>}
                    <Link className="text-accent-ink hover:underline" to={`/m/inventory/p/labels?sku=${encodeURIComponent(liveHit.sku)}`}>Print label</Link>
                  </span>
                </div>
              </div>
            ) : <p className="mt-2 text-[12px] text-faint">Any USB or Bluetooth barcode scanner types the code into this box. Stock in and out are logged with your name.</p>}
            <nav aria-label="Stock jobs" className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 sm:grid-cols-4">
              {[['/m/inventory/p/pick', 'Pick an order', 'by bin, oldest first'], ['/m/inventory/p/count', 'Count stock', 'post the difference'], ['/m/inventory/e/transfers', 'Transfers', `${moving.length} open`], ['/m/inventory/p/labels', 'Print labels', 'barcodes for SKUs']].map(([to, t, sub]) => (
                <Link key={to} to={to} className="rounded-md border border-line px-3 py-2 transition hover:border-ink"><p className="text-[13px] font-medium">{t}</p><p className="text-[11.5px] text-faint">{sub}</p></Link>
              ))}
            </nav>
          </section>

          <div id="reorder" className="scroll-mt-6"><Panel title="Reorder now" kicker="Stock against reorder level" action={more('/m/inventory/e/products', 'All items →')} pad={false}>
            {need.length === 0 ? <Nothing>Everything is above its reorder level.</Nothing> : (
              <ul className="px-5">
                {need.slice(0, 7).map((p, i, a) => { const k = pace.get(p.id), o = openPO(p); return (
                  <Li key={p.id} last={i === a.length - 1}>
                    <div className="w-[34%] min-w-0"><p className="truncate text-[14px] font-medium">{p.name}</p><p className="text-[12px] text-faint">{p.sku} · {p.location}</p></div>
                    <div className="hidden flex-1 sm:block"><Bullet value={+p.stock} max={(+p.reorderLevel || 1) * 2.5} target={+p.reorderLevel} color={p.status === 'Out of Stock' ? C.bad : C.warn} /></div>
                    <div className="w-[92px] text-right"><p className="mono text-[13px]">{p.stock} <span className="text-faint">/ {p.reorderLevel}</span></p><p className="text-[11.5px] text-faint">{!k || k.cover === null ? 'no recent sales' : k.cover === 0 ? 'no cover' : `~${k.cover}d cover`}</p></div>
                    <div className="w-[104px] text-right">{o ? <span className="text-[12px] text-mute">{o.number}<br /><span className="text-faint">{o.status}</span></span> : can('purchaseOrders', 'create') ? <Mini onClick={() => setAsk({ p, qty: suggestQty(p), supplier: vendorFor(p)?.id })}>Raise PO</Mini> : null}</div>
                  </Li>
                ) })}
              </ul>
            )}
          </Panel></div>

          {moving.length > 0 && <Panel title="Stock on the move" kicker="Between your sites" action={more('/m/inventory/e/transfers', 'All transfers →')} pad={false}>
            <ul className="px-5">
              {moving.slice(0, 5).map((t, i, a) => { const late = t.status === 'In transit' && t.dispatched && ago(t.dispatched) > 5; return (
                <Li key={t.id} last={i === a.length - 1}>
                  <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium">{t.qty} × {refLabel('products', t.product)}</p><p className="text-[12px] text-faint">{t.code} · {t.from} → {t.to}</p></div>
                  <div className="w-[120px] text-right"><Badge value={t.status} /><p className="mt-0.5 text-[11.5px]" style={late ? { color: C.bad } : undefined}>{t.status === 'In transit' ? `${ago(t.dispatched || t.date)} days on the road` : `raised ${fmtDate(t.date)}`}</p></div>
                  <div className="w-[84px] text-right">{t.status === 'In transit' && can('transfers', 'edit') ? <Mini onClick={() => receive(t)}>Receive</Mini> : t.status === 'Draft' ? more('/m/inventory/e/transfers', 'Dispatch') : null}</div>
                </Li>
              ) })}
            </ul>
          </Panel>}

          <Panel title="Batches to watch" kicker="Sell or move these first" action={more('/m/inventory/e/stockLevels', 'All batches →')} pad={false}>
            {expiring.length === 0 ? <Nothing>No batches near expiry.</Nothing> : (
              <ul className="px-5">
                {expiring.slice(0, 5).map((s, i, a) => (
                  <Li key={s.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px]">{refLabel('products', s.product)}</p><p className="text-[12px] text-faint">{s.batch} · {s.location}{s.bin ? ` bin ${s.bin}` : ''} · {s.qty} units · {money((+s.qty || 0) * costOf(s.product))}</p></div>
                    <div className="text-right"><p className="mono text-[12.5px]">{fmtDate(s.expiry)}</p><Badge value={s.expiryStatus} /></div>
                  </Li>
                ))}
              </ul>
            )}
          </Panel>

          <div id="slow" className="scroll-mt-6"><Panel title="Cash stuck in slow stock" kicker="No sale in 90 days" action={more('/m/inventory/p/abc', 'ABC and ageing →')} pad={false}>
            {slow.length === 0 ? <Nothing>Every item has sold in the last 90 days.</Nothing> : (
              <ul className="px-5">
                {slow.slice(0, 5).map((p, i, a) => { const last = pace.get(p.id)?.lastOut; return (
                  <Li key={p.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium">{p.name}</p><p className="text-[12px] text-faint">{p.stock} {p.unit} · last sold {last ? `${ago(last)} days ago` : 'never'}</p></div>
                    <span className="mono text-[13px] font-medium" style={{ color: C.warn }}>{money(p.stockValue)}</span>
                  </Li>
                ) })}
              </ul>
            )}
          </Panel></div>
      </WorkArea>

      <Modal open={!!ask} onClose={() => setAsk(null)} title={ask ? `Raise a PO for ${ask.p.name}` : ''}
        footer={<><Button onClick={() => setAsk(null)}>Cancel</Button><Button variant="primary" disabled={!ask || !(ask.qty > 0) || !ask.supplier} onClick={() => { if (!ask) return; const n = raise(ask.p, ask.qty, ask.supplier); setAsk(null); say(`${n ?? 'PO'} drafted for approval`) }}>Raise draft PO</Button></>}>
        {ask && <div className="space-y-3 text-ink">
          <p className="text-mute">In stock {ask.p.stock}, reorder level {ask.p.reorderLevel}{pace.get(ask.p.id)?.daily ? `, selling about ${pace.get(ask.p.id)!.daily.toFixed(1)} a day` : ''}. The suggested quantity brings stock to 2.5× the reorder level.</p>
          <div><label className="mb-1 block text-[12.5px] font-semibold">Quantity ({ask.p.unit})</label><input type="number" min={1} className="input" value={ask.qty} onChange={(e) => setAsk({ ...ask, qty: +e.target.value })} /></div>
          <div><label className="mb-1 block text-[12.5px] font-semibold">Supplier</label><select className="input" value={ask.supplier} onChange={(e) => setAsk({ ...ask, supplier: e.target.value })}>{by(vs, (v) => -v.score).map((v) => <option key={v.id} value={v.id}>{v.name} · score {Math.round(v.score)}{v.category === ask.p.category ? ' · same category' : ''}</option>)}</select></div>
          <p className="text-[13px]">Estimated value <b className="mono">{money(ask.qty * (+ask.p.cost || 0))}</b> at the last cost of {money(ask.p.cost)}. It goes to the buying desk as a draft for approval.</p>
        </div>}
      </Modal>
      <Modal open={!!shift} onClose={() => setShift(null)} title={shift ? `Move ${shift.p.name}` : ''}
        footer={<><Button onClick={() => setShift(null)}>Cancel</Button><Button disabled={!!shiftErr} onClick={() => saveShift(false)}>Save for later</Button><Button variant="primary" disabled={!!shiftErr} onClick={() => saveShift(true)}>Dispatch now</Button></>}>
        {shift && <div className="space-y-3 text-ink">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="mb-1 block text-[12.5px] font-semibold">From</label><select className="input" value={shift.from} onChange={(e) => setShift({ ...shift, from: e.target.value })}>{LOC.map((l) => <option key={l} value={l}>{l} · {Math.max(0, onHand(shift.p.id, l))} on hand</option>)}</select></div>
            <div><label className="mb-1 block text-[12.5px] font-semibold">To</label><select className="input" value={shift.to} onChange={(e) => setShift({ ...shift, to: e.target.value })}>{LOC.map((l) => <option key={l} value={l}>{l}</option>)}</select></div>
          </div>
          <div><label className="mb-1 block text-[12.5px] font-semibold">Quantity ({shift.p.unit})</label><input type="number" min={1} className="input" value={shift.qty} onChange={(e) => setShift({ ...shift, qty: +e.target.value })} /></div>
          {shiftErr ? <p className="text-[13px]" style={{ color: C.bad }}>{shiftErr}</p> : <p className="text-[13px] text-mute">Dispatch now takes the units off {shift.from} straight away. They count at {shift.to} once someone there marks them received.</p>}
        </div>}
      </Modal>
      <Modal open={askAll} onClose={() => setAskAll(false)} title={`Raise ${plural(noPO.length, 'draft PO')}?`}
        footer={<><Button onClick={() => setAskAll(false)}>Cancel</Button><Button variant="primary" onClick={raiseAll}>Raise {plural(noPO.length, 'draft')}</Button></>}>
        <p>One draft per item, each at the suggested quantity, to the best-scoring supplier in that category. Total about <b className="mono text-ink">{money(noPO.reduce((a, p) => a + suggestQty(p) * (+p.cost || 0), 0))}</b>. Nothing is sent to suppliers until the drafts are approved.</p>
      </Modal>
    </Page>
  )
}

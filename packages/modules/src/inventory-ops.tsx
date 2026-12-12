import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useRows, Panel, Button, Modal, Badge, C, money, moneyCompact, fmtDate, todayISO } from '@tb/core'
import { Page, Nothing, Mini, useDesk, plural, type R } from './desk'
import { locationStock, LOC } from './inventory'

/** Stock per location, recomputed when products, transfers or movements change. */
export function useWhere() {
  const ps = useRows('products'), trf = useRows('transfers'), mv = useRows('stockMovements')
  return useMemo(() => locationStock(ps, trf, mv), [ps, trf, mv])
}
export const LocPicker = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Location">
    {LOC.map((l) => <button key={l} role="radio" aria-checked={value === l} onClick={() => onChange(l)} className={`rounded-full border px-3 py-1 text-[12.5px] font-medium transition ${value === l ? 'border-ink bg-ink text-paper' : 'border-line2 bg-surface hover:border-ink'}`}>{l}</button>)}
  </div>
)
/** Sort bins the way people walk them: aisle, then rack, then shelf. Items with no bin go last. */
const binKey = (b: string) => (b ? b.replace(/\d+/g, (n) => n.padStart(4, '0')) : '~')

type Step = { pid: string; name: string; sku: string; bin: string; batch: string; expiry: string; qty: number; batchId?: string }

/** Build a pick route for an order at one location: oldest expiry first from each item's batches, loose stock after, then walk the bins in order. */
export function PickPage() {
  const ps = useRows('products'), sl = useRows('stockLevels')
  const where = useWhere()
  const { can, put, say, toast, user } = useDesk()
  const [loc, setLoc] = useState(LOC[0]), [forWhom, setForWhom] = useState('')
  const [lines, setLines] = useState<{ pid: string; qty: number }[]>([])
  const [add, setAdd] = useState(''), [addQty, setAddQty] = useState(1)
  const [done, setDone] = useState<Record<number, boolean>>({}), [confirm, setConfirm] = useState(false), [ship, setShip] = useState(true)
  const onHand = (pid: string) => Math.max(0, where.get(pid)?.at[loc] ?? 0)

  const plan = useMemo(() => {
    const steps: Step[] = [], short: { name: string; need: number; have: number }[] = []
    for (const l of lines) {
      const p = ps.find((x) => x.id === l.pid); if (!p) continue
      const have = onHand(p.id)
      if (l.qty > have) short.push({ name: p.name, need: l.qty, have })
      let left = Math.min(l.qty, have)
      const lots = sl.filter((b) => b.product === p.id && b.location === loc && +b.qty > 0 && b.expiryStatus !== 'Expired')
        .sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'))
      for (const b of lots) { if (left <= 0) break; const take = Math.min(left, +b.qty); steps.push({ pid: p.id, name: p.name, sku: p.sku, bin: b.bin || '', batch: b.batch, expiry: b.expiry || '', qty: take, batchId: b.id }); left -= take }
      if (left > 0) steps.push({ pid: p.id, name: p.name, sku: p.sku, bin: '', batch: '', expiry: '', qty: left })
    }
    steps.sort((a, b) => binKey(a.bin).localeCompare(binKey(b.bin)))
    return { steps, short }
  }, [lines, ps, sl, loc, where])

  const addLine = () => {
    const t = add.trim().toLowerCase(); if (!t) return
    const p = ps.find((x) => String(x.sku).toLowerCase() === t) ?? ps.find((x) => String(x.name).toLowerCase().includes(t) || String(x.sku).toLowerCase().includes(t))
    if (!p) { say(`No item matches “${add}”`); return }
    const q = Math.max(1, Math.round(addQty || 1))
    setLines((ls) => ls.some((l) => l.pid === p.id) ? ls.map((l) => (l.pid === p.id ? { ...l, qty: l.qty + q } : l)) : [...ls, { pid: p.id, qty: q }])
    setAdd(''); setAddQty(1); setDone({})
  }
  const units = plan.steps.reduce((a, s) => a + s.qty, 0)

  const issue = () => {
    const ref = put('pickLists', { date: todayISO(), location: loc, forWhom: forWhom.trim() || 'Walk-in', units, by: user?.name, status: 'Picked',
      route: plan.steps.map((s) => `${s.bin || 'no bin'} · ${s.name} × ${s.qty}${s.batch ? ` (batch ${s.batch})` : ''}`).join('\n') }, 'picked')
    for (const s of plan.steps) if (s.batchId) { const b = sl.find((x) => x.id === s.batchId); if (b) put('stockLevels', { ...b, qty: Math.max(0, +b.qty - s.qty) }) }
    for (const l of lines) {
      const p = ps.find((x) => x.id === l.pid); if (!p) continue
      const q = Math.min(l.qty, onHand(p.id)); if (q <= 0) continue
      put('stockMovements', { date: todayISO(), product: p.id, type: 'Outbound', qty: q, location: loc, reference: `${ref?.code ?? 'Pick'}${forWhom.trim() ? ` for ${forWhom.trim()}` : ''}`, by: user?.name, site: true })
      put('products', { ...p, stock: Math.max(0, (+p.stock || 0) - q) })
    }
    const sh = ship ? put('shipments', { date: todayISO(), forWhom: forWhom.trim() || 'Walk-in', pick: ref?.code ?? '', location: loc, packages: 1, status: 'Packed' }, 'packed') : undefined
    say(`${ref?.code ?? 'Pick list'} done: ${plural(units, 'unit')} issued from ${loc}${sh ? `, ${sh.code ?? 'shipment'} ready to ship` : ''}`)
    setConfirm(false); setLines([]); setForWhom(''); setDone({})
  }

  return (
    <Page title="Pick an order" kicker="Inventory Management System" toast={toast}
      actions={<>
        <Button icon="file" disabled={!plan.steps.length} onClick={() => window.print()}>Print pick list</Button>
        {can('stockMovements', 'create') && <Button variant="primary" icon="check" disabled={!plan.steps.length || plan.short.length > 0} onClick={() => setConfirm(true)}>Picked, issue stock</Button>}
      </>}>
      <style>{`@media print { @page { margin: 10mm } body * { visibility: hidden !important } #pick-sheet, #pick-sheet * { visibility: visible !important } #pick-sheet { position: absolute; left: 0; top: 0; width: 100%; box-shadow: none !important; border: 0 !important } #pick-sheet .no-print { display: none !important } }`}</style>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="space-y-4">
          <section className="card space-y-3 p-4">
            <p className="kicker">Pick from</p>
            <LocPicker value={loc} onChange={(l) => { setLoc(l); setDone({}) }} />
            <div><label htmlFor="pk-for" className="mb-1 block text-[12.5px] font-semibold">For</label><input id="pk-for" className="input" placeholder="Customer name or order number" value={forWhom} onChange={(e) => setForWhom(e.target.value)} /></div>
          </section>
          <Panel title="Items to pick" kicker={lines.length ? `${plural(lines.length, 'item')} · ${plural(lines.reduce((a, l) => a + l.qty, 0), 'unit')}` : 'Scan or type each item'} pad={false}>
            <form className="flex gap-2 px-5 pt-4" onSubmit={(e) => { e.preventDefault(); addLine() }}>
              <input className="input min-w-0 flex-1" placeholder="SKU or name" value={add} onChange={(e) => setAdd(e.target.value)} list="pk-items" aria-label="Item" autoComplete="off" />
              <datalist id="pk-items">{ps.map((p) => <option key={p.id} value={p.sku}>{p.name}</option>)}</datalist>
              <input type="number" min={1} className="input w-16" value={addQty} onChange={(e) => setAddQty(+e.target.value)} aria-label="Quantity" />
              <Button type="submit">Add</Button>
            </form>
            {lines.length === 0 ? <Nothing>Add the items on the order. A scanner works here too.</Nothing> : (
              <ul className="mt-2 px-5">
                {lines.map((l, i) => { const p = ps.find((x) => x.id === l.pid); const have = onHand(l.pid); return (
                  <li key={l.pid} className={`flex items-center gap-3 py-2.5 ${i === lines.length - 1 ? '' : 'border-b border-line'}`}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{p?.name}</p><p className="text-[11.5px]" style={l.qty > have ? { color: C.bad } : undefined}>{have} on hand at {loc}</p></div>
                    <input type="number" min={1} className="input w-16 py-1 text-right" value={l.qty} onChange={(e) => setLines((ls) => ls.map((x) => (x.pid === l.pid ? { ...x, qty: Math.max(1, Math.round(+e.target.value) || 1) } : x)))} aria-label={`Quantity of ${p?.name}`} />
                    <Mini tone="no" onClick={() => setLines((ls) => ls.filter((x) => x.pid !== l.pid))}>Remove</Mini>
                  </li>
                ) })}
              </ul>
            )}
          </Panel>
        </div>

        <section id="pick-sheet" className="card p-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div><h2 className="text-[17px] font-semibold">Pick list · {loc}</h2><p className="text-[12.5px] text-mute">{forWhom.trim() || 'No customer set'} · {fmtDate(todayISO())} · {plural(units, 'unit')}</p></div>
            <p className="no-print text-[12px] text-faint">Walk the bins top to bottom. Oldest expiry is picked first.</p>
          </div>
          {plan.short.length > 0 && <div className="mb-3 rounded-md px-3 py-2 text-[13px]" style={{ background: 'color-mix(in srgb, ' + C.bad + ' 10%, transparent)', color: C.bad }}>
            Short at {loc}: {plan.short.map((s) => `${s.name} (need ${s.need}, have ${s.have})`).join('; ')}. Lower the quantity or <Link to="/m/inventory/e/transfers" className="underline">move stock here</Link> first.
          </div>}
          {plan.steps.length === 0 ? <Nothing>The route appears here once you add items.</Nothing> : (
            <table className="w-full text-[13.5px]">
              <thead><tr className="border-b border-line text-left text-[11.5px] uppercase tracking-wide text-faint"><th className="py-2 pr-2">✓</th><th className="pr-3">Bin</th><th className="pr-3">Item</th><th className="pr-3">Batch</th><th className="pr-3">Expiry</th><th className="text-right">Qty</th></tr></thead>
              <tbody>
                {plan.steps.map((s, i) => (
                  <tr key={i} className={`border-b border-line ${done[i] ? 'text-faint line-through' : ''}`}>
                    <td className="py-2.5 pr-2"><input type="checkbox" checked={!!done[i]} onChange={(e) => setDone((d) => ({ ...d, [i]: e.target.checked }))} aria-label={`Picked ${s.name} from ${s.bin || 'loose stock'}`} /></td>
                    <td className="mono pr-3 font-semibold">{s.bin || <span className="font-normal text-mute">no bin</span>}</td>
                    <td className="pr-3"><p className="font-medium">{s.name}</p><p className="mono text-[11.5px] text-faint">{s.sku}</p></td>
                    <td className="mono pr-3 text-[12.5px]">{s.batch || '—'}</td>
                    <td className="pr-3 text-[12.5px]">{s.expiry ? fmtDate(s.expiry) : '—'}</td>
                    <td className="mono text-right text-[15px] font-semibold">{s.qty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {plan.steps.some((s) => !s.bin) && <p className="no-print mt-3 text-[12px] text-mute">Lines marked “no bin” come from stock that isn’t booked to a batch. Give batches a bin on <Link to="/m/inventory/e/stockLevels" className="text-accent-ink underline">Batches & Expiry</Link> to route them.</p>}
        </section>
      </div>

      <Modal open={confirm} onClose={() => setConfirm(false)} title={`Issue ${plural(units, 'unit')} from ${loc}?`}
        footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" onClick={issue}>Issue stock</Button></>}>
        <p>This takes the picked units off stock at {loc}, lowers the batch quantities shown and saves the pick list{forWhom.trim() ? ` for ${forWhom.trim()}` : ''}. It can’t be undone from here; a wrong pick is fixed with a stock count.</p>
        {can('shipments', 'create') && <label className="mt-3 flex items-center gap-2 text-[13.5px] text-ink"><input type="checkbox" checked={ship} onChange={(e) => setShip(e.target.checked)} />Also make a shipment to pack and send</label>}
      </Modal>
    </Page>
  )
}

/** Count what's on the shelves at one location and post the difference as stock adjustments. */
export function CountPage() {
  const ps = useRows('products'), mv = useRows('stockMovements')
  const where = useWhere()
  const { can, put, say, toast, user } = useDesk()
  const [loc, setLoc] = useState(LOC[0]), [cat, setCat] = useState('All'), [q, setQ] = useState('')
  const [counted, setCounted] = useState<Record<string, string>>({}), [confirm, setConfirm] = useState(false)
  const sys = (pid: string) => Math.max(0, where.get(pid)?.at[loc] ?? 0)
  const cats = ['All', ...new Set(ps.map((p) => String(p.category)))]
  const lastCount = (pid: string) => mv.filter((m) => m.product === pid && m.location === loc && String(m.reference).startsWith('Stock count')).reduce<string | null>((a, m) => (!a || m.date > a ? m.date : a), null)
  const list = ps.filter((p) => (cat === 'All' || p.category === cat) && (!q.trim() || `${p.name} ${p.sku}`.toLowerCase().includes(q.trim().toLowerCase())) && (sys(p.id) > 0 || p.location === loc))
    .slice().sort((a, b) => String(a.name).localeCompare(String(b.name)))
  const diffs = ps.filter((p) => counted[p.id] !== undefined && counted[p.id] !== '').map((p) => ({ p, d: Math.round(+counted[p.id]) - sys(p.id) }))
  const off = diffs.filter((x) => x.d !== 0)
  const net = off.reduce((a, x) => a + x.d * (+x.p.cost || 0), 0)

  const post = () => {
    for (const { p, d } of off) {
      put('stockMovements', { date: todayISO(), product: p.id, type: 'Adjustment', qty: d, location: loc, reference: `Stock count: ${d > 0 ? `${d} more` : `${-d} short`} than the books`, by: user?.name, site: true }, 'counted')
      put('products', { ...p, stock: Math.max(0, (+p.stock || 0) + d) })
    }
    say(`${plural(off.length, 'adjustment')} posted at ${loc}`)
    setCounted({}); setConfirm(false)
  }

  return (
    <Page title="Stock count" kicker="Inventory Management System" toast={toast}
      actions={can('stockMovements', 'create') ? <Button variant="primary" icon="check" disabled={!diffs.length} onClick={() => setConfirm(true)}>{off.length ? `Post ${plural(off.length, 'difference')}` : diffs.length ? 'Counts match' : 'Post differences'}</Button> : undefined}>
      <div className="grid gap-4 sm:grid-cols-3">
        <section className="card p-4"><p className="kicker">Counted</p><p className="mono mt-1 text-[26px] font-semibold">{diffs.length}<span className="text-[15px] text-faint"> / {list.length}</span></p><p className="text-[12px] text-mute">items at {loc}</p></section>
        <section className="card p-4"><p className="kicker">Don’t match</p><p className="mono mt-1 text-[26px] font-semibold" style={off.length ? { color: C.warn } : undefined}>{off.length}</p><p className="text-[12px] text-mute">{diffs.length ? `${Math.round(((diffs.length - off.length) / diffs.length) * 100)}% of counts match the books` : 'enter counts below'}</p></section>
        <section className="card p-4"><p className="kicker">Net difference</p><p className="mono mt-1 text-[26px] font-semibold" style={net ? { color: net < 0 ? C.bad : C.good } : undefined}>{net < 0 ? '−' : net > 0 ? '+' : ''}{moneyCompact(Math.abs(net))}</p><p className="text-[12px] text-mute">at cost</p></section>
      </div>

      <section className="card mt-5 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <LocPicker value={loc} onChange={(l) => { setLoc(l); setCounted({}) }} />
          <select className="input w-auto py-1" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">{cats.map((c) => <option key={c}>{c}</option>)}</select>
          <input className="input min-w-0 flex-1 py-1" placeholder="Find an item" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find an item" />
        </div>
        <p className="mt-2 text-[12px] text-faint">Count each shelf and type what you see. Leave an item blank to skip it. Only items you count are adjusted.</p>
      </section>

      <Panel className="mt-5" title={`Count sheet · ${loc}`} kicker={cat === 'All' ? 'All categories' : cat} pad={false}>
        {list.length === 0 ? <Nothing>No items held at {loc}{cat !== 'All' ? ` in ${cat}` : ''}.</Nothing> : (
          <table className="w-full text-[13.5px]">
            <thead><tr className="border-b border-line text-left text-[11.5px] uppercase tracking-wide text-faint"><th className="px-5 py-2">Item</th><th className="text-right">Books</th><th className="w-28 text-right">Counted</th><th className="text-right">Difference</th><th className="hidden px-5 text-right md:table-cell">Last counted</th></tr></thead>
            <tbody>
              {list.map((p) => { const v = counted[p.id] ?? '', d = v === '' ? null : Math.round(+v) - sys(p.id), lc = lastCount(p.id); return (
                <tr key={p.id} className="border-b border-line last:border-0">
                  <td className="px-5 py-2.5"><p className="font-medium">{p.name}</p><p className="mono text-[11.5px] text-faint">{p.sku} · {p.unit}</p></td>
                  <td className="mono text-right">{sys(p.id)}</td>
                  <td className="text-right"><input type="number" min={0} inputMode="numeric" className="input ml-auto w-24 py-1 text-right" value={v} onChange={(e) => setCounted((c) => ({ ...c, [p.id]: e.target.value }))} aria-label={`Counted ${p.name}`} /></td>
                  <td className="mono text-right">{d === null ? <span className="text-faint">—</span> : d === 0 ? <Badge value="Match" tone="green" /> : <span style={{ color: d < 0 ? C.bad : C.warn }}>{d > 0 ? '+' : ''}{d} · {money(Math.abs(d) * (+p.cost || 0))}</span>}</td>
                  <td className="hidden px-5 text-right text-[12.5px] text-mute md:table-cell">{lc ? fmtDate(lc) : 'never'}</td>
                </tr>
              ) })}
            </tbody>
          </table>
        )}
      </Panel>

      <Modal open={confirm} onClose={() => setConfirm(false)} title={off.length ? `Post ${plural(off.length, 'difference')} at ${loc}?` : 'Every count matches'}
        footer={off.length ? <><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" onClick={post}>Post adjustments</Button></> : <Button variant="primary" onClick={() => { setCounted({}); setConfirm(false); say(`All ${plural(diffs.length, 'count')} at ${loc} match the books`) }}>Done</Button>}>
        {off.length ? <div className="space-y-2">
          <ul className="space-y-1 text-[13.5px] text-ink">{off.slice(0, 8).map(({ p, d }) => <li key={p.id} className="flex justify-between gap-3"><span className="truncate">{p.name}</span><span className="mono">{d > 0 ? '+' : ''}{d}</span></li>)}{off.length > 8 && <li className="text-mute">and {off.length - 8} more</li>}</ul>
          <p>The books change to what you counted, a net {net < 0 ? 'loss' : 'gain'} of <b className="mono text-ink">{money(Math.abs(net))}</b> at cost. Each change is logged as an adjustment with your name.</p>
        </div> : <p>Nothing to post. The books already match what’s on the shelves.</p>}
      </Modal>
    </Page>
  )
}

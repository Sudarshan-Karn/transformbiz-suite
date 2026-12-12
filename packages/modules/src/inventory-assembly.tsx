import { useState } from 'react'
import { useRows, Panel, Button, Modal, Badge, C, money, fmtDate, todayISO } from '@tb/core'
import { Page, Nothing, Mini, useDesk, plural, type R } from './desk'
import { useWhere, LocPicker } from './inventory-ops'
import { LOC } from './inventory'

type Part = { product: string; qty: number }
const partsOf = (b: R | undefined): Part[] => (Array.isArray(b?.parts) ? b!.parts : []).filter((x: Part) => x && x.product && +x.qty > 0)

/** Kits and assemblies: keep a recipe of parts per finished item, see how many you can build at a site, and build them. */
export function AssemblyPage() {
  const ps = useRows('products'), bs = useRows('boms'), done = useRows('builds')
  const where = useWhere()
  const { can, put, say, toast, user } = useDesk()
  const [pick, setPick] = useState<string>(''), [loc, setLoc] = useState(LOC[0]), [qty, setQty] = useState('1')
  const [confirm, setConfirm] = useState(false)
  const [edit, setEdit] = useState<{ id?: string; product: string; parts: { product: string; qty: string }[]; note: string } | null>(null)
  const may = can('stockMovements', 'create')
  const prod = (id: string) => ps.find((p) => p.id === id)
  const at = (id: string) => Math.max(0, where.get(id)?.at[loc] ?? 0)
  const canBuild = (b: R) => { const parts = partsOf(b); return parts.length ? Math.min(...parts.map((x) => Math.floor(at(x.product) / x.qty))) : 0 }
  const cur = bs.find((b) => b.id === pick) ?? bs[0]
  const parts = partsOf(cur), n = Math.max(0, Math.floor(+qty || 0)), max = cur ? canBuild(cur) : 0
  const short = parts.filter((x) => x.qty * n > at(x.product))
  const unitCost = parts.reduce((a, x) => a + x.qty * (+(prod(x.product)?.cost ?? 0)), 0)
  const finished = cur ? prod(cur.product) : undefined

  const build = () => {
    if (!cur || !finished || !n || short.length) return
    const ref = `Assembly: ${n} × ${finished.name}`
    for (const x of parts) {
      const p = prod(x.product); if (!p) continue
      put('stockMovements', { date: todayISO(), product: p.id, type: 'Adjustment', qty: -(x.qty * n), location: loc, reference: `${ref} (part used)`, by: user?.name, site: true }, 'used')
      put('products', { ...p, stock: Math.max(0, (+p.stock || 0) - x.qty * n) })
    }
    put('stockMovements', { date: todayISO(), product: finished.id, type: 'Adjustment', qty: n, location: loc, reference: `${ref} (built)`, by: user?.name, site: true }, 'built')
    put('products', { ...finished, stock: (+finished.stock || 0) + n })
    put('builds', { date: todayISO(), product: finished.id, qty: n, location: loc, used: parts.map((x) => `${x.qty * n} ${prod(x.product)?.name ?? ''}`).join('\n'), cost: unitCost * n, by: user?.name }, 'built')
    say(`Built ${n} ${finished.name} at ${loc}`); setConfirm(false); setQty('1')
  }

  const saveRecipe = () => {
    if (!edit) return
    const clean = edit.parts.filter((x) => x.product && +x.qty > 0 && x.product !== edit.product).map((x) => ({ product: x.product, qty: Math.round(+x.qty * 100) / 100 }))
    if (!edit.product || !clean.length) return
    const base = edit.id ? bs.find((b) => b.id === edit.id) : undefined
    const row = put('boms', { ...(base ?? {}), product: edit.product, parts: clean, note: edit.note }, edit.id ? 'updated' : 'created')
    if (row?.id) setPick(row.id)
    say(edit.id ? 'Recipe saved' : `Recipe added for ${prod(edit.product)?.name ?? 'the item'}`); setEdit(null)
  }
  const editErr = edit && (!edit.product ? 'Pick the item this recipe builds.' : !edit.parts.some((x) => x.product && +x.qty > 0 && x.product !== edit.product) ? 'Add at least one part with a quantity.' : null)

  return (
    <Page title="Kits and assembly" kicker="Inventory Management System" toast={toast}
      actions={may ? <Button variant="primary" icon="layers" onClick={() => setEdit({ product: '', parts: [{ product: '', qty: '1' }], note: '' })}>New recipe</Button> : undefined}>
      <section className="card p-4"><LocPicker value={loc} onChange={setLoc} /><p className="mt-2 text-[12px] text-faint">Parts are taken from stock at this site, and the built items are added there.</p></section>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <Panel title="Recipes" kicker={plural(bs.length, 'kit')} pad={false}>
          {bs.length === 0 ? <Nothing>No recipes yet. Add one to start building kits.</Nothing> : (
            <ul>
              {bs.map((b) => { const k = canBuild(b), on = cur?.id === b.id; return (
                <li key={b.id}><button type="button" onClick={() => setPick(b.id)} aria-pressed={on} className={`w-full border-b border-line px-5 py-3 text-left transition last:border-0 ${on ? 'bg-[var(--surface-2,#f5f5f4)]' : 'hover:bg-[var(--surface-2,#f5f5f4)]'}`}>
                  <p className="text-[13.5px] font-medium">{prod(b.product)?.name ?? 'Item removed'}</p>
                  <p className="text-[12px] text-mute">{plural(partsOf(b).length, 'part')} · <span style={{ color: k ? C.good : C.bad }}>{k ? `can build ${k}` : 'short of parts'}</span> at {loc}</p>
                </button></li>
              ) })}
            </ul>
          )}
        </Panel>

        {cur && finished ? (
          <Panel title={`Build ${finished.name}`} kicker={`${cur.code ?? 'Recipe'}${cur.note ? ` · ${cur.note}` : ''}`} action={may ? <Mini onClick={() => setEdit({ id: cur.id, product: cur.product, parts: parts.map((x) => ({ product: x.product, qty: String(x.qty) })), note: cur.note ?? '' })}>Edit recipe</Mini> : undefined} pad={false}>
            <div className="flex flex-wrap items-end gap-4 border-b border-line px-5 py-4">
              <label className="text-[12px] text-mute">Units to build<input type="number" min={1} inputMode="numeric" className="input mt-1 block w-28 py-1 text-right" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
              <div><p className="kicker">Most you can build</p><p className="mono text-[22px] font-semibold" style={{ color: max ? undefined : C.bad }}>{max}</p></div>
              <div><p className="kicker">Parts cost</p><p className="mono text-[22px] font-semibold">{money(unitCost * (n || 1))}</p><p className="text-[11.5px] text-faint">{money(unitCost)} a unit, item cost {money(+finished.cost || 0)}</p></div>
              {may && <Button variant="primary" icon="factory" className="ml-auto" disabled={!n || short.length > 0} onClick={() => setConfirm(true)}>{short.length ? `Short of ${plural(short.length, 'part')}` : `Build ${n || ''}`}</Button>}
            </div>
            <table className="w-full text-[13.5px]">
              <thead><tr className="border-b border-line text-left text-[11.5px] uppercase tracking-wide text-faint"><th className="px-5 py-2">Part</th><th className="text-right">Per unit</th><th className="text-right">Needed</th><th className="text-right">On hand</th><th className="px-5 text-right">Status</th></tr></thead>
              <tbody>
                {parts.map((x) => { const p = prod(x.product), need = x.qty * n, have = at(x.product); return (
                  <tr key={x.product} className="border-b border-line last:border-0">
                    <td className="px-5 py-2.5"><p className="font-medium">{p?.name ?? 'Item removed'}</p><p className="mono text-[11.5px] text-faint">{p?.sku} · {p?.unit}</p></td>
                    <td className="mono text-right">{x.qty}</td><td className="mono text-right">{need}</td><td className="mono text-right">{have}</td>
                    <td className="px-5 text-right">{need > have ? <Badge value={`${need - have} short`} tone="red" /> : <Badge value="Enough" tone="green" />}</td>
                  </tr>
                ) })}
              </tbody>
            </table>
          </Panel>
        ) : <Panel title="Build"><Nothing>Pick a recipe on the left.</Nothing></Panel>}
      </div>

      <Panel className="mt-5" title="Recent builds" kicker="Newest first" pad={false}>
        {done.length === 0 ? <Nothing>Nothing built yet.</Nothing> : (
          <ul>{done.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 6).map((d, i, a) => (
            <li key={d.id} className={`flex items-center gap-3 px-5 py-3 ${i < a.length - 1 ? 'border-b border-line' : ''}`}>
              <span className="mono text-[12px] text-faint">{d.code}</span>
              <span className="min-w-0 flex-1 truncate text-[13.5px]">{d.qty} {prod(d.product)?.name ?? ''} at {d.location}</span>
              <span className="text-[12.5px] text-mute">{fmtDate(d.date)}{d.by ? ` · ${d.by}` : ''}</span>
            </li>
          ))}</ul>
        )}
      </Panel>

      <Modal open={confirm} onClose={() => setConfirm(false)} title={`Build ${n} ${finished?.name ?? ''} at ${loc}?`}
        footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" onClick={build}>Build and update stock</Button></>}>
        <ul className="space-y-1 text-[13.5px] text-ink">{parts.map((x) => <li key={x.product} className="flex justify-between gap-3"><span className="truncate">{prod(x.product)?.name}</span><span className="mono">−{x.qty * n}</span></li>)}</ul>
        <p className="mt-2">Stock of {finished?.name} goes up by {n}. Each part used and the built units are logged with your name.</p>
      </Modal>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit recipe' : 'New kit recipe'}
        footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" disabled={!!editErr} onClick={saveRecipe}>Save recipe</Button></>}>
        {edit && <div className="space-y-3">
          <label className="block text-[12px] text-mute">Item this builds
            <select className="input mt-1 w-full" value={edit.product} onChange={(e) => setEdit({ ...edit, product: e.target.value })}><option value="">Pick an item</option>{ps.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select>
          </label>
          <div>
            <p className="text-[12px] text-mute">Parts for one unit</p>
            {edit.parts.map((x, i) => (
              <div key={i} className="mt-1.5 flex gap-2">
                <select className="input min-w-0 flex-1 py-1" value={x.product} aria-label={`Part ${i + 1}`} onChange={(e) => setEdit({ ...edit, parts: edit.parts.map((y, j) => (j === i ? { ...y, product: e.target.value } : y)) })}><option value="">Pick a part</option>{ps.filter((p) => p.id !== edit.product).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <input type="number" min={0} step="any" className="input w-20 py-1 text-right" value={x.qty} aria-label={`Quantity of part ${i + 1}`} onChange={(e) => setEdit({ ...edit, parts: edit.parts.map((y, j) => (j === i ? { ...y, qty: e.target.value } : y)) })} />
                <Mini tone="no" onClick={() => setEdit({ ...edit, parts: edit.parts.filter((_, j) => j !== i) })} title="Remove this part">Remove</Mini>
              </div>
            ))}
            <div className="mt-2"><Mini onClick={() => setEdit({ ...edit, parts: [...edit.parts, { product: '', qty: '1' }] })}>Add a part</Mini></div>
          </div>
          <label className="block text-[12px] text-mute">Note<input className="input mt-1 w-full" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></label>
          {editErr && <p className="text-[12.5px]" style={{ color: C.warn }}>{editErr}</p>}
        </div>}
      </Modal>
    </Page>
  )
}

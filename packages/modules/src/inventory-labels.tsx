import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useRows, Panel, Button, money } from '@tb/core'
import { Page, Nothing, Mini, plural, type R } from './desk'
import { code128 } from './barcode'

/** Label sizes most Indian shops and warehouses print on: thermal rolls and A4 sticker sheets. */
const SIZES = [
  { id: '50x25', label: '50 × 25 mm thermal roll', w: 50, h: 25 },
  { id: '38x25', label: '38 × 25 mm thermal roll', w: 38, h: 25 },
  { id: '100x50', label: '100 × 50 mm shelf or carton label', w: 100, h: 50 },
  { id: 'a4-65', label: 'A4 sheet, 65 per page (38 × 21 mm)', w: 38.1, h: 21.2 },
]
const MAX = 300

/** A Code 128 barcode drawn as crisp SVG bars that scale to the label. */
export function Barcode({ value, height }: { value: string; height: string }) {
  let widths: number[] = []
  try { widths = code128(value) } catch { return <p className="text-[9px] text-red-700">Can’t encode “{value}”</p> }
  const quiet = 10, total = widths.reduce((a, w) => a + w, 0) + quiet * 2
  let x = quiet
  const bars = widths.map((w, i) => { const at = x; x += w; return i % 2 ? null : <rect key={i} x={at} y={0} width={w} height={1} /> })
  return <svg viewBox={`0 0 ${total} 1`} preserveAspectRatio="none" style={{ width: '100%', height, display: 'block' }} aria-label={`Barcode ${value}`} role="img"><g fill="#000">{bars}</g></svg>
}

function Label({ p, w, h, showName, showPrice }: { p: R; w: number; h: number; showName: boolean; showPrice: boolean }) {
  const big = h >= 40
  return (
    <div className="label flex flex-col overflow-hidden bg-white text-black" style={{ width: `${w}mm`, height: `${h}mm`, padding: '1.5mm 2mm', border: '0.2mm dashed #bbb', breakInside: 'avoid' }}>
      {showName && <p className="truncate font-semibold leading-tight" style={{ fontSize: big ? '11pt' : '7pt' }}>{p.name}</p>}
      <div className="flex min-h-0 flex-1 flex-col justify-center"><Barcode value={String(p.sku)} height={big ? '20mm' : `${Math.max(7, h - (showName ? 12 : 8))}mm`} /></div>
      <div className="flex items-baseline justify-between gap-1 leading-none" style={{ fontSize: big ? '10pt' : '6.5pt' }}>
        <span className="mono tracking-wide">{p.sku}</span>
        {showPrice && +p.price > 0 && <span className="font-semibold">{money(p.price)}</span>}
      </div>
    </div>
  )
}

export function LabelsPage() {
  const ps = useRows('products')
  const [params] = useSearchParams()
  const first = params.get('sku')
  const [counts, setCounts] = useState<Record<string, number>>(() => { const p = first ? ps.find((x) => x.sku === first) : null; return p ? { [p.id]: 1 } : {} })
  const [q, setQ] = useState(''), [size, setSize] = useState(SIZES[0].id), [showName, setShowName] = useState(true), [showPrice, setShowPrice] = useState(true), [bulk, setBulk] = useState(1)
  const S = SIZES.find((s) => s.id === size) ?? SIZES[0]
  const list = useMemo(() => { const t = q.trim().toLowerCase(); return ps.filter((p) => !t || String(p.name).toLowerCase().includes(t) || String(p.sku).toLowerCase().includes(t)).slice().sort((a, b) => String(a.name).localeCompare(String(b.name))) }, [ps, q])
  const picked = ps.filter((p) => (counts[p.id] ?? 0) > 0)
  const total = picked.reduce((a, p) => a + counts[p.id], 0)
  const labels = picked.flatMap((p) => Array.from({ length: counts[p.id] }, (_, i) => ({ p, k: `${p.id}-${i}` }))).slice(0, MAX)
  const set = (id: string, n: number) => setCounts((c) => ({ ...c, [id]: Math.max(0, Math.min(MAX, Math.round(n) || 0)) }))

  return (
    <Page title="Barcode labels" kicker="Inventory Management System"
      actions={<Button variant="primary" icon="file" disabled={!labels.length} onClick={() => window.print()}>Print {plural(labels.length, 'label')}</Button>}>
      <style>{`@media print { @page { margin: 5mm } body * { visibility: hidden !important } #label-sheet, #label-sheet * { visibility: visible !important } #label-sheet { position: absolute; left: 0; top: 0; padding: 0 !important; border: 0 !important; box-shadow: none !important; background: #fff !important; -webkit-print-color-adjust: exact; print-color-adjust: exact } #label-sheet .label { border-color: transparent !important } }`}</style>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <Panel title="Pick items" kicker={total ? `${plural(picked.length, 'item')} · ${plural(total, 'label')}` : 'How many labels of each'} pad={false}>
          <div className="space-y-3 px-5 pt-4">
            <input className="input" placeholder="Search by name or SKU" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" />
            <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <span className="text-mute">Set</span>
              <input type="number" min={1} className="input w-16 py-1" value={bulk} onChange={(e) => setBulk(+e.target.value)} aria-label="Labels each" />
              <Mini onClick={() => list.forEach((p) => set(p.id, bulk))}>for all shown</Mini>
              <Mini onClick={() => ps.filter((p) => p.status !== 'In Stock').forEach((p) => set(p.id, bulk))}>for low items</Mini>
              <Mini tone="no" onClick={() => setCounts({})}>Clear</Mini>
            </div>
          </div>
          {list.length === 0 ? <Nothing>No item matches “{q}”.</Nothing> : (
            <ul className="mt-2 max-h-[560px] overflow-y-auto px-5">
              {list.map((p, i) => (
                <li key={p.id} className={`flex items-center gap-3 py-2.5 ${i === list.length - 1 ? '' : 'border-b border-line'}`}>
                  <input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={(counts[p.id] ?? 0) > 0} onChange={(e) => set(p.id, e.target.checked ? Math.max(1, bulk) : 0)} aria-label={`Print labels for ${p.name}`} />
                  <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{p.name}</p><p className="text-[11.5px] text-faint">{p.sku} · {p.stock} {p.unit} in stock</p></div>
                  <input type="number" min={0} className="input w-16 py-1 text-right" value={counts[p.id] ?? 0} onChange={(e) => set(p.id, +e.target.value)} aria-label={`Labels for ${p.name}`} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="min-w-0 space-y-4">
          <section className="card flex flex-wrap items-center gap-x-5 gap-y-3 p-4 text-[13px]">
            <label className="flex items-center gap-2"><span className="text-mute">Size</span>
              <select className="input py-1" value={size} onChange={(e) => setSize(e.target.value)}>{SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} />Item name</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />Sale price</label>
            <p className="w-full text-[12px] text-faint">Code 128 barcodes of the SKU. Any USB or Bluetooth scanner reads them into the scan box on the stock room. In the print dialog, set margins to none and scale to 100% so the sizes stay exact.</p>
          </section>
          <section id="label-sheet" className="card min-h-[240px] p-4">
            {labels.length === 0 ? <Nothing>Tick items on the left to see their labels here.</Nothing> : (
              <div className="flex flex-wrap content-start gap-[1mm]">{labels.map(({ p, k }) => <Label key={k} p={p} w={S.w} h={S.h} showName={showName} showPrice={showPrice} />)}</div>
            )}
            {total > MAX && <p className="mt-3 text-[12px] text-mute">Showing the first {MAX} of {total}. Print these, then the rest.</p>}
          </section>
        </div>
      </div>
    </Page>
  )
}

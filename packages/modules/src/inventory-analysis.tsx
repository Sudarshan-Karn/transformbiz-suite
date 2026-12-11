import { useMemo, useState } from 'react'
import { useRows, Panel, Badge, C, money, moneyCompact, daysBetween, todayISO } from '@tb/core'
import { Page, Nothing, plural, type R } from './desk'
import { paceMap } from './inventory'

/** How many days back the ABC split counts sales. */
const WINDOW = 90
/** Ageing buckets by days since the item last went out. */
const AGE = [
  { label: '0–30 days', max: 30, tone: C.good },
  { label: '31–60 days', max: 60, tone: C.accent },
  { label: '61–90 days', max: 90, tone: C.warn },
  { label: 'Over 90 days', max: Infinity, tone: C.bad },
  { label: 'Never sold', max: -1, tone: C.bad },
] as const
type Cls = 'A' | 'B' | 'C'
const CLS_TONE: Record<Cls, 'green' | 'blue' | 'slate'> = { A: 'green', B: 'blue', C: 'slate' }
const CLS_NOTE: Record<Cls, string> = { A: 'Top 80% of sales. Count often, never run out.', B: 'Next 15%. Count monthly, keep normal cover.', C: 'Last 5%. Order small, watch for dead stock.' }

type Line = { p: R; sales: number; value: number; age: number | null; bucket: number; cls: Cls; cover: number | null }

/** ABC classification by sales value and stock ageing by days since the last sale. */
export function AnalysisPage() {
  const ps = useRows('products'), mv = useRows('stockMovements')
  const [show, setShow] = useState<'All' | Cls>('All')
  const lines = useMemo<Line[]>(() => {
    const t = todayISO(), pace = paceMap(ps, mv)
    const sold = new Map<string, number>()
    for (const x of mv) if (x.type === 'Outbound' && daysBetween(x.date, t) <= WINDOW) sold.set(x.product, (sold.get(x.product) ?? 0) + (+x.qty || 0))
    const base = ps.map((p) => {
      const k = pace.get(p.id), last = k?.lastOut ?? null, age = last ? daysBetween(last, t) : null
      const bucket = age === null ? 4 : AGE.findIndex((b) => b.max >= age)
      return { p, sales: (sold.get(p.id) ?? 0) * (+p.price || +p.cost || 0), value: +p.stockValue || (+p.stock || 0) * (+p.cost || 0), age, bucket, cover: k?.cover ?? null }
    }).sort((a, b) => b.sales - a.sales)
    const total = base.reduce((a, l) => a + l.sales, 0) || 1
    let run = 0
    return base.map((l) => { const before = run / total; run += l.sales; const cls: Cls = l.sales > 0 && before < 0.8 ? 'A' : l.sales > 0 && before < 0.95 ? 'B' : 'C'; return { ...l, cls } })
  }, [ps, mv])

  const stockValue = lines.reduce((a, l) => a + l.value, 0) || 1
  const salesTotal = lines.reduce((a, l) => a + l.sales, 0) || 1
  const classes = (['A', 'B', 'C'] as Cls[]).map((c) => { const g = lines.filter((l) => l.cls === c); return { c, n: g.length, sales: g.reduce((a, l) => a + l.sales, 0), value: g.reduce((a, l) => a + l.value, 0) } })
  const buckets = AGE.map((b, i) => { const g = lines.filter((l) => l.bucket === i && l.value > 0); return { ...b, n: g.length, value: g.reduce((a, l) => a + l.value, 0) } })
  const stuck = buckets[3].value + buckets[4].value
  const list = lines.filter((l) => show === 'All' || l.cls === show)

  return (
    <Page title="ABC and stock ageing" kicker="Inventory Management System">
      <div className="grid gap-4 sm:grid-cols-3">
        {classes.map((k) => (
          <button key={k.c} type="button" onClick={() => setShow(show === k.c ? 'All' : k.c)} className={`card p-4 text-left transition ${show === k.c ? 'ring-2 ring-[var(--accent)]' : ''}`} aria-pressed={show === k.c}>
            <div className="flex items-center justify-between"><p className="kicker">Class {k.c}</p><Badge value={plural(k.n, 'item')} tone={CLS_TONE[k.c]} /></div>
            <p className="mono mt-1 text-[26px] font-semibold">{Math.round((k.sales / salesTotal) * 100)}%<span className="text-[13px] font-normal text-mute"> of sales</span></p>
            <p className="text-[12px] text-mute">{moneyCompact(k.value)} in stock, {Math.round((k.value / stockValue) * 100)}% of stock value</p>
            <p className="mt-2 text-[12px] text-faint">{CLS_NOTE[k.c]}</p>
          </button>
        ))}
      </div>

      <Panel className="mt-5" title="Stock ageing" kicker={`By days since the last sale · ${moneyCompact(stuck)} unsold for 90 days or more`}>
        <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--line)]" role="img" aria-label="Stock value by age">
          {buckets.map((b) => b.value > 0 && <div key={b.label} style={{ width: `${(b.value / stockValue) * 100}%`, background: b.tone, opacity: b.max === -1 ? 0.6 : 1 }} title={`${b.label}: ${money(b.value)}`} />)}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-5">
          {buckets.map((b) => (
            <div key={b.label}>
              <p className="flex items-center gap-1.5 text-[12px] text-mute"><span className="inline-block h-2 w-2 rounded-full" style={{ background: b.tone, opacity: b.max === -1 ? 0.6 : 1 }} />{b.label}</p>
              <p className="mono mt-0.5 text-[17px] font-semibold">{moneyCompact(b.value)}</p>
              <p className="text-[11.5px] text-faint">{plural(b.n, 'item')}</p>
            </div>
          ))}
        </div>
      </Panel>

      <Panel className="mt-5" title={show === 'All' ? 'Every item' : `Class ${show} items`} kicker={`Sales value over the last ${WINDOW} days`} pad={false}>
        {list.length === 0 ? <Nothing>No items in this class.</Nothing> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13.5px]">
              <thead><tr className="border-b border-line text-left text-[11.5px] uppercase tracking-wide text-faint"><th className="px-5 py-2">Item</th><th>Class</th><th className="text-right">Sales, {WINDOW} days</th><th className="text-right">In stock</th><th className="text-right">Last sale</th><th className="px-5 text-right">Cover</th></tr></thead>
              <tbody>
                {list.map((l) => (
                  <tr key={l.p.id} className="border-b border-line last:border-0">
                    <td className="px-5 py-2.5"><p className="font-medium">{l.p.name}</p><p className="mono text-[11.5px] text-faint">{l.p.sku}</p></td>
                    <td><Badge value={l.cls} tone={CLS_TONE[l.cls]} /></td>
                    <td className="mono text-right">{l.sales ? money(l.sales) : <span className="text-faint">—</span>}</td>
                    <td className="mono text-right">{money(l.value)}</td>
                    <td className="text-right text-[12.5px]" style={{ color: l.age === null || l.age > 90 ? C.bad : l.age > 60 ? C.warn : undefined }}>{l.age === null ? 'never' : l.age === 0 ? 'today' : l.age === 1 ? 'yesterday' : `${l.age} days ago`}</td>
                    <td className="mono px-5 text-right text-[12.5px]">{l.cover === null ? <span className="text-faint">—</span> : l.cover === 1 ? '1 day' : `${l.cover} days`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </Page>
  )
}

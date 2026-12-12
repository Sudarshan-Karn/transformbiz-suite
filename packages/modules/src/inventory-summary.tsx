import { useMemo, useState } from 'react'
import { useRows, Panel, Button, C, money, moneyCompact, fmtDate, todayISO } from '@tb/core'
import { Page, Nothing, type R } from './desk'

/** Signed change to total stock from one movement. Transfers only move stock between sites, so they don't change the total. */
const delta = (x: R) => (x.type === 'Inbound' ? +x.qty || 0 : x.type === 'Outbound' ? -(+x.qty || 0) : x.type === 'Adjustment' ? +x.qty || 0 : 0)
const shift = (d: string, days: number) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + days); return x.toISOString().slice(0, 10) }
const monthStart = (d: string, back = 0) => { const x = new Date(d + 'T00:00:00'); x.setDate(1); x.setMonth(x.getMonth() - back); return x.toISOString().slice(0, 10) }

type Line = { p: R; open: number; inQ: number; outQ: number; adj: number; close: number; value: number }

/** Stock summary for a period: opening, received, issued, adjusted and closing per item, worked back from today's stock and the movement log. */
export function SummaryPage() {
  const ps = useRows('products'), mv = useRows('stockMovements')
  const t = todayISO()
  const [from, setFrom] = useState(monthStart(t)), [to, setTo] = useState(t), [cat, setCat] = useState('All'), [moving, setMoving] = useState(false)
  const presets: [string, string, string][] = [['This month', monthStart(t), t], ['Last month', monthStart(t, 1), shift(monthStart(t), -1)], ['Last 90 days', shift(t, -89), t]]
  const cats = ['All', ...new Set(ps.map((p) => String(p.category)))]

  const lines = useMemo<Line[]>(() => ps.filter((p) => cat === 'All' || p.category === cat).map((p) => {
    const own = mv.filter((x) => x.product === p.id)
    const after = own.filter((x) => x.date > to).reduce((a, x) => a + delta(x), 0)
    const close = Math.max(0, (+p.stock || 0) - after)
    const inside = own.filter((x) => x.date >= from && x.date <= to)
    const inQ = inside.filter((x) => x.type === 'Inbound').reduce((a, x) => a + (+x.qty || 0), 0)
    const outQ = inside.filter((x) => x.type === 'Outbound').reduce((a, x) => a + (+x.qty || 0), 0)
    const adj = inside.filter((x) => x.type === 'Adjustment').reduce((a, x) => a + (+x.qty || 0), 0)
    return { p, open: Math.max(0, close - inQ + outQ - adj), inQ, outQ, adj, close, value: close * (+p.cost || 0) }
  }).filter((l) => !moving || l.inQ || l.outQ || l.adj).sort((a, b) => b.value - a.value), [ps, mv, from, to, cat, moving])

  const tot = (k: keyof Omit<Line, 'p'>) => lines.reduce((a, l) => a + (l[k] as number), 0)
  const openValue = lines.reduce((a, l) => a + l.open * (+l.p.cost || 0), 0), closeValue = tot('value')
  const bad = from > to

  const csv = () => {
    const rows = [['SKU', 'Item', 'Unit', 'Opening', 'Received', 'Issued', 'Adjusted', 'Closing', 'Closing value'], ...lines.map((l) => [l.p.sku, l.p.name, l.p.unit, l.open, l.inQ, l.outQ, l.adj, l.close, Math.round(l.value)])]
    const body = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type: 'text/csv' })); a.download = `stock-summary-${from}-to-${to}.csv`; a.click(); URL.revokeObjectURL(a.href)
  }

  return (
    <Page title="Stock summary" kicker="Inventory Management System"
      actions={<Button variant="primary" icon="sheet" disabled={!lines.length || bad} onClick={csv}>Download CSV</Button>}>
      <section className="card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Period">
            {presets.map(([l, a, b]) => <button key={l} type="button" onClick={() => { setFrom(a); setTo(b) }} aria-pressed={from === a && to === b} className={`rounded-full border px-3 py-1 text-[12.5px] font-medium transition ${from === a && to === b ? 'border-ink bg-ink text-paper' : 'border-line2 bg-surface hover:border-ink'}`}>{l}</button>)}
          </div>
          <label className="text-[12px] text-mute">From<input type="date" className="input mt-1 block py-1" value={from} max={t} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="text-[12px] text-mute">To<input type="date" className="input mt-1 block py-1" value={to} max={t} onChange={(e) => setTo(e.target.value)} /></label>
          <select className="input w-auto py-1" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">{cats.map((c) => <option key={c}>{c}</option>)}</select>
          <label className="flex items-center gap-1.5 text-[12.5px] text-mute"><input type="checkbox" checked={moving} onChange={(e) => setMoving(e.target.checked)} />Only items that moved</label>
        </div>
        {bad && <p className="mt-2 text-[12.5px]" style={{ color: C.warn }}>The start date is after the end date.</p>}
      </section>

      <div className="mt-5 grid gap-4 sm:grid-cols-4">
        {[['Opening value', moneyCompact(openValue), `on ${fmtDate(from)}`], ['Received', tot('inQ').toLocaleString('en-IN'), 'units in'], ['Issued', tot('outQ').toLocaleString('en-IN'), 'units out'], ['Closing value', moneyCompact(closeValue), `on ${fmtDate(to)}`]].map(([k, v, s]) => (
          <section key={k} className="card p-4"><p className="kicker">{k}</p><p className="mono mt-1 text-[24px] font-semibold">{v}</p><p className="text-[12px] text-mute">{s}</p></section>
        ))}
      </div>

      <Panel className="mt-5" title={`${fmtDate(from)} to ${fmtDate(to)}`} kicker={`${cat === 'All' ? 'All categories' : cat} · all locations · value at cost`} pad={false}>
        {bad || lines.length === 0 ? <Nothing>{bad ? 'Pick a start date before the end date.' : 'No items moved in this period.'}</Nothing> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13.5px]">
              <thead><tr className="border-b border-line text-left text-[11.5px] uppercase tracking-wide text-faint"><th className="px-5 py-2">Item</th><th className="text-right">Opening</th><th className="text-right">Received</th><th className="text-right">Issued</th><th className="text-right">Adjusted</th><th className="text-right">Closing</th><th className="px-5 text-right">Value</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.p.id} className="border-b border-line">
                    <td className="px-5 py-2.5"><p className="font-medium">{l.p.name}</p><p className="mono text-[11.5px] text-faint">{l.p.sku} · {l.p.unit}</p></td>
                    <td className="mono text-right">{l.open}</td>
                    <td className="mono text-right">{l.inQ ? `+${l.inQ}` : <span className="text-faint">—</span>}</td>
                    <td className="mono text-right">{l.outQ ? `−${l.outQ}` : <span className="text-faint">—</span>}</td>
                    <td className="mono text-right" style={l.adj < 0 ? { color: C.bad } : undefined}>{l.adj ? `${l.adj > 0 ? '+' : '−'}${Math.abs(l.adj)}` : <span className="text-faint">—</span>}</td>
                    <td className="mono text-right font-semibold">{l.close}</td>
                    <td className="mono px-5 text-right">{money(l.value)}</td>
                  </tr>
                ))}
                <tr className="text-[12.5px] font-semibold"><td className="px-5 py-2.5">Total</td><td className="mono text-right">{tot('open')}</td><td className="mono text-right">+{tot('inQ')}</td><td className="mono text-right">−{tot('outQ')}</td><td className="mono text-right">{tot('adj')}</td><td className="mono text-right">{tot('close')}</td><td className="mono px-5 text-right">{money(closeValue)}</td></tr>
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </Page>
  )
}

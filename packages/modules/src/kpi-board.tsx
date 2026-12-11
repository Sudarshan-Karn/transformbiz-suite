// KPI tracker: a dashboard each person arranges for themselves, saved on their device, with ready-made layouts to start from.
import { useEffect, useMemo, useState } from 'react'
import { useRows, refLabel, Link, Badge, Panel, Spark, Bullet, C, Button, AlertList, moneyCompact, useDataVersion, type Row } from '@tb/core'
import { Page, Nothing, useDesk, plural, type R } from './desk'
import { impactOf, readingsOf, trendOf, dueOf, unusual, kpiAlerts, goalProgress } from './kpi'
import { TrendChart, fmtK, colOf, explore } from './kpi-pages'

type Kind = 'metric' | 'chart' | 'health' | 'misses' | 'alerts' | 'due' | 'goals'
type Tile = { id: string; kind: Kind; kpi?: string; wide?: boolean }
const WIDGETS: { kind: Kind; label: string }[] = [
  { kind: 'health', label: 'Health by area' }, { kind: 'misses', label: 'What the misses cost' }, { kind: 'alerts', label: 'Alerts' },
  { kind: 'due', label: 'Numbers due' }, { kind: 'goals', label: 'Company goals' },
]
const LAYOUTS = ['Owner overview', 'Sales', 'Finance', 'Operations', 'HR', 'Customer']
let seq = 0
const tid = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`

/** A starting layout: the owner's overview leads with health and the worst misses; an area layout leads with that area's metrics. */
function layout(name: string, ks: R[]): Tile[] {
  const worst = [...ks].sort((a, b) => +a.attainment - +b.attainment)
  if (name === 'Owner overview') return [
    { id: tid(), kind: 'health', wide: true }, { id: tid(), kind: 'misses', wide: true },
    ...worst.slice(0, 4).map((k) => ({ id: tid(), kind: 'metric' as Kind, kpi: k.id })),
    { id: tid(), kind: 'chart', kpi: (ks.find((k) => k.name === 'Monthly revenue') ?? worst[0])?.id, wide: true }, { id: tid(), kind: 'alerts', wide: true },
  ]
  const mine = ks.filter((k) => k.category === name)
  return [
    ...(mine[0] ? [{ id: tid(), kind: 'chart' as Kind, kpi: mine[0].id, wide: true }] : []), { id: tid(), kind: 'due', wide: true },
    ...mine.map((k) => ({ id: tid(), kind: 'metric' as Kind, kpi: k.id })),
  ]
}

function useBoard(key: string, ks: R[]) {
  const read = (): Tile[] | null => { try { const v = JSON.parse(localStorage.getItem(key) ?? 'null'); return Array.isArray(v) ? v : null } catch { return null } }
  const [tiles, setTiles] = useState<Tile[]>(() => read() ?? [])
  useEffect(() => { const v = read(); setTiles(v ?? (ks.length ? layout('Owner overview', ks) : [])) }, [key, ks.length > 0]) // eslint-disable-line react-hooks/exhaustive-deps
  const keep = (t: Tile[]) => { setTiles(t); try { localStorage.setItem(key, JSON.stringify(t)) } catch { /* storage full: the layout lasts until the page closes */ } }
  return [tiles, keep] as const
}

export function BoardPage() {
  const ks = useRows('kpis'), rd = useRows('kpiReadings'), gs = useRows('kpiGoals')
  const { user, say, toast } = useDesk()
  useDataVersion()
  const [tiles, keep] = useBoard(`tb-kpi-board:${user?.name ?? 'guest'}`, ks)
  const [arrange, setArrange] = useState(false)
  const [drag, setDrag] = useState<number | null>(null)
  const [add, setAdd] = useState<{ kind: Kind; kpi: string }>({ kind: 'metric', kpi: '' })

  const move = (from: number, to: number) => { if (to < 0 || to >= tiles.length || from === to) return; const t = [...tiles]; const [x] = t.splice(from, 1); t.splice(to, 0, x); keep(t) }
  const drop = (i: number) => (e: { preventDefault(): void }) => { e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null) }
  const addTile = () => {
    const needsMetric = add.kind === 'metric' || add.kind === 'chart'
    const kpi = needsMetric ? add.kpi || ks[0]?.id : undefined
    keep([...tiles, { id: tid(), kind: add.kind, kpi, wide: add.kind !== 'metric' }]); say('Added to your dashboard')
  }
  const applyLayout = (name: string) => { if (!name) return; keep(layout(name, ks)); say(`Started from the ${name} layout`) }

  const label = (t: Tile) => (t.kpi ? ks.find((k) => k.id === t.kpi)?.name ?? 'Metric' : WIDGETS.find((w) => w.kind === t.kind)?.label)

  return (
    <Page title="My dashboard" kicker="KPI Metrics & Tracker" toast={toast}
      actions={<>
        {arrange && <select aria-label="Start from a layout" className="input !w-auto" value="" onChange={(e) => applyLayout(e.target.value)}>
          <option value="">Start from a layout…</option>{LAYOUTS.map((l) => <option key={l}>{l}</option>)}</select>}
        <Button variant={arrange ? 'primary' : 'ghost'} icon={arrange ? 'check' : 'dashboard'} onClick={() => setArrange(!arrange)}>{arrange ? 'Done arranging' : 'Arrange'}</Button>
      </>}>
      <p className="mb-4 text-[13px] text-mute">{arrange ? 'Drag tiles to reorder them, or use the arrows. Your layout is saved for you on this device.' : `Your own view of the numbers, ${plural(tiles.length, 'tile')}. Choose Arrange to add, move or resize tiles.`}</p>

      {arrange && (
        <div className="card mb-4 flex flex-wrap items-end gap-2.5 px-4 py-3">
          <label className="text-[12.5px] font-medium">Add<select className="input mt-1 !w-auto" value={add.kind} onChange={(e) => setAdd({ ...add, kind: e.target.value as Kind })}>
            <option value="metric">A metric's number</option><option value="chart">A metric's trend chart</option>{WIDGETS.map((w) => <option key={w.kind} value={w.kind}>{w.label}</option>)}</select></label>
          {(add.kind === 'metric' || add.kind === 'chart') && <label className="text-[12.5px] font-medium">Metric<select className="input mt-1 !w-auto" value={add.kpi || ks[0]?.id} onChange={(e) => setAdd({ ...add, kpi: e.target.value })}>
            {ks.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>}
          <Button variant="primary" icon="check" onClick={addTile}>Add tile</Button>
        </div>
      )}

      <div className="grid grid-flow-dense gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t, i) => (
          <div key={t.id} className={`min-w-0 ${t.wide ? 'sm:col-span-2' : ''} ${arrange ? 'cursor-move rounded-lg outline-dashed outline-1 outline-offset-4 outline-line2' : ''} ${drag === i ? 'opacity-40' : ''}`}
            draggable={arrange} onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)} onDragOver={(e) => arrange && e.preventDefault()} onDrop={drop(i)}>
            {arrange && (
              <div className="mb-1.5 flex items-center gap-1 text-[12px] text-mute">
                <span className="mr-auto truncate font-medium">{label(t)}</span>
                <button className="rounded px-1.5 hover:bg-line" aria-label="Move earlier" onClick={() => move(i, i - 1)}>←</button>
                <button className="rounded px-1.5 hover:bg-line" aria-label="Move later" onClick={() => move(i, i + 1)}>→</button>
                <button className="rounded px-1.5 hover:bg-line" onClick={() => keep(tiles.map((x) => (x.id === t.id ? { ...x, wide: !x.wide } : x)))}>{t.wide ? 'Narrow' : 'Wide'}</button>
                <button className="rounded px-1.5 hover:bg-line hover:text-red-700" onClick={() => keep(tiles.filter((x) => x.id !== t.id))}>Remove</button>
              </div>
            )}
            <TileView t={t} ks={ks} rd={rd} gs={gs} />
          </div>
        ))}
      </div>
      {!tiles.length && <Panel><Nothing>Your dashboard is empty. Choose Arrange, then add tiles or start from a layout.</Nothing></Panel>}
    </Page>
  )
}

function TileView({ t, ks, rd, gs }: { t: Tile; ks: Row[]; rd: Row[]; gs: Row[] }) {
  const k = t.kpi ? ks.find((x) => x.id === t.kpi) : undefined
  const rs = useMemo(() => (k ? readingsOf(k.id, rd) : []), [k, rd])
  if ((t.kind === 'metric' || t.kind === 'chart') && !k) return <Panel><Nothing>This metric was removed.</Nothing></Panel>

  if (t.kind === 'metric' && k) {
    const tr = trendOf(k, rs), change = +k.actual - +k.previous
    return (
      <Link to={explore(k.id)} className="card block h-full px-4 py-3.5 transition hover:shadow-md">
        <div className="flex items-start justify-between gap-2"><p className="text-[13px] font-medium">{k.name}</p><Badge value={k.status} /></div>
        <p className="display mono mt-2 text-[28px] font-semibold leading-none" style={{ color: colOf(k.status) }}>{fmtK(k, +k.actual)}</p>
        <p className="mt-1 text-[12px] text-faint">goal {fmtK(k, +k.target)} · {change === 0 ? 'no change' : `${change > 0 ? '+' : ''}${Math.round(change * 10) / 10} since last`}</p>
        <div className="mt-2"><Spark data={rs.map((x) => +x.value)} w={220} h={34} color={colOf(k.status)} /></div>
        <Bullet value={Math.min(150, +k.attainment)} max={120} target={100} color={colOf(k.status)} />
        {tr && <p className="mt-1 text-[11.5px] text-mute">{tr.verdict}{tr.next[0] !== undefined ? `, next month about ${fmtK(k, tr.next[0])}` : ''}</p>}
      </Link>
    )
  }
  if (t.kind === 'chart' && k) {
    const tr = trendOf(k, rs)
    return <Panel title={k.name} kicker={`${tr?.verdict ?? 'Trend'} · goal ${fmtK(k, +k.target)}`} action={<Link to={explore(k.id)} className="text-[12.5px] text-accent-ink">Deep dive</Link>}><TrendChart k={k} rs={rs} odd={unusual(rs)} next={tr?.next ?? []} /></Panel>
  }
  if (t.kind === 'health') {
    const cats = [...new Set(ks.map((x) => x.category))].map((c) => { const m = ks.filter((x) => x.category === c); return { c, avg: Math.round(m.reduce((a, x) => a + Math.min(100, +x.attainment || 0), 0) / (m.length || 1)), on: m.filter((x) => x.status === 'On Track').length, n: m.length } })
    return (
      <Panel title="Health by area" kicker={`${ks.filter((x) => x.status === 'On Track').length} of ${ks.length} metrics on goal`}>
        <ul className="space-y-2.5">{cats.map((x) => (
          <li key={x.c} className="flex items-center gap-3 text-[13px]"><span className="w-24 shrink-0">{x.c}</span><span className="flex-1"><Bullet value={x.avg} max={100} target={95} color={x.avg >= 95 ? C.good : x.avg >= 80 ? C.warn : C.bad} /></span><span className="mono w-12 text-right">{x.avg}%</span><span className="w-12 text-right text-[12px] text-faint">{x.on}/{x.n}</span></li>
        ))}</ul>
      </Panel>
    )
  }
  if (t.kind === 'misses') {
    const ms = ks.map((x) => ({ x, i: impactOf(x, ks) })).filter((m) => m.i && m.i.amount > 0).sort((a, b) => b.i!.amount - a.i!.amount)
    const total = ms.reduce((a, m) => a + m.i!.amount, 0)
    return (
      <Panel title="What the misses cost" kicker="A month, in rupees">
        <p className="display mono text-[30px] font-semibold leading-none" style={{ color: total ? C.bad : C.good }}>{total ? moneyCompact(total) : '₹0'}</p>
        <ul className="mt-3 space-y-1.5 text-[13px]">{ms.slice(0, 3).map((m) => <li key={m.x.id} className="flex justify-between gap-3"><Link to={explore(m.x.id)} className="truncate hover:text-accent-ink">{m.x.name}</Link><span className="mono" style={{ color: C.bad }}>{moneyCompact(m.i!.amount)}</span></li>)}</ul>
        {!ms.length && <p className="mt-2 text-[13px] text-mute">Nothing is costing money right now.</p>}
      </Panel>
    )
  }
  if (t.kind === 'alerts') return <Panel title="Alerts" pad={false}><AlertList alerts={kpiAlerts()} limit={5} /></Panel>
  if (t.kind === 'due') {
    const due = ks.map((x) => ({ x, d: dueOf(x, rd) })).filter((m) => m.d && m.d.late > 0).sort((a, b) => b.d!.late - a.d!.late)
    return (
      <Panel title="Numbers due" kicker={due.length ? `${due.length} waiting` : 'All entered'} action={due.length ? <Link to="/m/kpi?enter=1" className="text-[12.5px] text-accent-ink">Enter them</Link> : undefined}>
        <ul className="space-y-1.5 text-[13px]">{due.slice(0, 6).map((m) => <li key={m.x.id} className="flex justify-between gap-3"><span className="truncate">{m.x.name}</span><span className="text-[12px]" style={{ color: C.warn }}>{plural(m.d!.late, 'day')} late</span></li>)}</ul>
        {!due.length && <p className="text-[13px] text-mute">Every number is up to date.</p>}
      </Panel>
    )
  }
  if (t.kind === 'goals') {
    const tops = gs.filter((g) => !g.parent)
    return (
      <Panel title="Company goals" action={<Link to="/m/kpi/p/cascade" className="text-[12.5px] text-accent-ink">Cascade</Link>}>
        <ul className="space-y-2.5">{tops.map((g) => { const p = goalProgress(g, ks); return (
          <li key={g.id} className="text-[13px]"><div className="flex justify-between gap-3"><span className="truncate">{g.name}</span><span className="mono" style={{ color: colOf(p.status) }}>{p.attainment}%</span></div>
            <Bullet value={Math.min(150, p.attainment)} max={120} target={100} color={colOf(p.status)} /><p className="text-[11.5px] text-faint">{g.owner ? refLabel('employees', g.owner) : 'No owner'}</p></li>) })}</ul>
        {!tops.length && <p className="text-[13px] text-mute">No company goals yet.</p>}
      </Panel>
    )
  }
  return null
}

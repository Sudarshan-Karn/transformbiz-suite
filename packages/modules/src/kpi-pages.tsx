// KPI tracker pages beyond the home: one metric in depth, the team league table, TV mode and the monthly report.
import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  useRows, refLabel, Link, Badge, Panel, Brief, Hl, Spark, Bullet, C, Modal, Button, MetricRow, WorkArea,
  moneyCompact, fmtDate, todayISO, daysBetween, download, SELLER, useDataVersion,
} from '@tb/core'
import { Page, Mini, Nothing, useDesk, by, plural, type R } from './desk'
import { useLinkedSync } from './kpi-sync'
import { linkedWords } from './kpi-sources'
import { isAuto, impactOf, recordReading, readingsOf, trendOf, dueOf, unusual, refsOf, greenAt, amberAt, breakdownOf } from './kpi'

/** "₹112 Lakh", "24%", "4.3 /5", "58 Days". */
export const fmtK = (k: R, v: number) => (String(k.unit).startsWith('₹') ? `₹${Number(v).toLocaleString('en-IN')}${String(k.unit).slice(1)}` : `${Number(v).toLocaleString('en-IN')}${k.unit ? (k.unit === '%' ? '%' : ' ' + k.unit) : ''}`)
export const colOf = (s: string) => (s === 'On Track' ? C.good : s === 'At Risk' ? C.warn : C.bad)
export const explore = (id: string) => `/m/kpi/p/explore?k=${id}`
const r1 = (n: number) => Math.round(n * 10) / 10
const monthName = (iso: string) => new Date(iso.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })

/* ───────────── Chart: readings, goal line, forecast ───────────── */

export function TrendChart({ k, rs, odd, next }: { k: R; rs: R[]; odd: Set<string>; next: number[] }) {
  const W = 720, H = 260, P = { l: 52, r: 18, t: 16, b: 34 }
  if (rs.length < 2) return <Nothing>Two readings are needed to draw a trend.</Nothing>
  const t0 = +new Date(rs[0].date), last = +new Date(rs[rs.length - 1].date)
  const fc = next.map((v, i) => ({ t: last + (i + 1) * 30 * 864e5, v }))
  const tMax = fc.length ? fc[fc.length - 1].t : last
  const ys = [...rs.map((x) => +x.value), +k.target, ...next]
  let lo = Math.min(...ys), hi = Math.max(...ys); const pad = (hi - lo || Math.abs(hi) || 1) * 0.15; lo -= pad; hi += pad
  const X = (t: number) => P.l + ((t - t0) / (tMax - t0 || 1)) * (W - P.l - P.r)
  const Y = (v: number) => P.t + (1 - (v - lo) / (hi - lo || 1)) * (H - P.t - P.b)
  const pts = rs.map((x) => ({ x: X(+new Date(x.date)), y: Y(+x.value), r: x }))
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const fline = [pts[pts.length - 1], ...fc.map((f) => ({ x: X(f.t), y: Y(f.v) }))].map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const ticks = [lo + (hi - lo) * 0.1, (lo + hi) / 2, hi - (hi - lo) * 0.1]
  const col = colOf(k.status)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${k.name} over time against the goal`}>
      {ticks.map((v) => <g key={v}><line x1={P.l} x2={W - P.r} y1={Y(v)} y2={Y(v)} stroke="#e6e9f0" /><text x={P.l - 8} y={Y(v) + 4} textAnchor="end" fontSize="11" fill="#98a2b3">{r1(v)}</text></g>)}
      <line x1={P.l} x2={W - P.r} y1={Y(+k.target)} y2={Y(+k.target)} stroke={C.good} strokeDasharray="5 4" strokeWidth={1.5} />
      <text x={W - P.r} y={Y(+k.target) - 6} textAnchor="end" fontSize="11" fill={C.good}>Goal {fmtK(k, +k.target)}</text>
      <path d={fline} fill="none" stroke={col} strokeWidth={2} strokeDasharray="3 5" opacity={0.7} />
      <path d={line} fill="none" stroke={col} strokeWidth={2.5} strokeLinejoin="round" />
      {pts.map((p) => (
        <g key={p.r.id}>
          {odd.has(p.r.id) && <circle cx={p.x} cy={p.y} r={9} fill="none" stroke={C.info} strokeWidth={2} />}
          <circle cx={p.x} cy={p.y} r={p.r.note ? 5 : 3.5} fill={p.r.note ? '#fff' : col} stroke={col} strokeWidth={2}><title>{`${fmtDate(p.r.date)}: ${fmtK(k, +p.r.value)}${p.r.note ? ` · ${p.r.note}` : ''}${odd.has(p.r.id) ? ' · unusual' : ''}`}</title></circle>
          <text x={p.x} y={H - 12} textAnchor="middle" fontSize="10.5" fill="#98a2b3">{new Date(p.r.date + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</text>
        </g>
      ))}
      {fc.map((f, i) => <g key={i}><circle cx={X(f.t)} cy={Y(f.v)} r={3} fill="#fff" stroke={col} strokeWidth={1.5}><title>{`Forecast: ${fmtK(k, f.v)}`}</title></circle>{i === fc.length - 1 && <text x={X(f.t)} y={H - 12} textAnchor="end" fontSize="10.5" fill="#98a2b3">forecast</text>}</g>)}
    </svg>
  )
}

/* ───────────── One metric in depth ───────────── */

export function ExplorePage() {
  const ks = useRows('kpis'), rd = useRows('kpiReadings'), al = useRows('kpiAlerts'), sp = useRows('kpiSplits')
  const { can, put, say, toast, user } = useDesk()
  useLinkedSync()
  const [params, setParams] = useSearchParams()
  const k = ks.find((x) => x.id === params.get('k')) ?? by(ks, (x) => +x.attainment)[0]
  const [upd, setUpd] = useState<{ v: string; note: string } | null>(null)
  const [noteFor, setNoteFor] = useState<{ r: R; text: string } | null>(null)
  if (!k) return <Page title="Metric deep dive" kicker="KPI Metrics & Tracker"><Nothing>No metrics yet.</Nothing></Page>

  const rs = readingsOf(k.id, rd), t = trendOf(k, rs), odd = unusual(rs), d = dueOf(k, rd), imp = impactOf(k, ks)
  const mine = by(al.filter((a) => a.kpi === k.id && a.status !== 'Resolved'), (a) => -+new Date(a.raisedOn))
  const inputs = refsOf(k.formula).map((n) => ks.find((x) => x.name === n)).filter(Boolean) as R[]
  const usedBy = ks.filter((x) => refsOf(x.formula).includes(k.name))
  const notes = by(rs.filter((x) => x.note), (x) => -+new Date(x.date)).slice(0, 4)
  const low = k.direction === 'Lower'
  const thr = (p: number) => fmtK(k, r1(low ? +k.target / (p / 100) : (+k.target * p) / 100))
  const canEdit = can('kpis', 'edit') && can('kpiReadings', 'create'), canNote = can('kpiReadings', 'edit')
  const save = () => { if (!upd || upd.v === '' || isNaN(+upd.v)) return; recordReading(k, +upd.v, (key, row) => put(key, row), upd.note, user?.name); say(`${k.name} updated to ${fmtK(k, +upd.v)}`); setUpd(null) }

  const bd = breakdownOf(k, sp)
  const causes: ReactNode[] = []
  if (bd?.worst && bd.prevMonth) causes.push(<><span className="font-medium">{bd.worst.segment}</span> moved the wrong way most, {bd.worst.change! > 0 ? 'up' : 'down'} {fmtK(k, Math.abs(bd.worst.change!))} since {monthName(bd.prevMonth + '-15')}, the biggest change by {bd.by.toLowerCase()}.</>)
  if (inputs.length) inputs.forEach((x) => causes.push(<><Link to={explore(x.id)} className="font-medium hover:text-accent-ink">{x.name}</Link> is {fmtK(x, +x.actual)} against {fmtK(x, +x.target)} <Badge value={x.status} /></>))
  const lastOdd = rs.filter((x) => odd.has(x.id)).at(-1)
  if (lastOdd) causes.push(<>The {fmtDate(lastOdd.date)} reading of {fmtK(k, +lastOdd.value)} is far from its usual range{lastOdd.note ? <>: “{lastOdd.note}”</> : '. Check it was typed right.'}</>)
  notes.filter((x) => x !== lastOdd).slice(0, 2).forEach((x) => causes.push(<>{fmtDate(x.date)}: “{x.note}”{x.by ? <span className="text-faint"> · {String(x.by).split(' ')[0]}</span> : null}</>))
  if (t && !t.improving && Math.abs(t.pct) >= 1) causes.push(<>The last {rs.slice(-6).length} readings move the wrong way, about {r1(Math.abs(t.perMonth))} {k.unit === '%' ? 'points' : k.unit} a month.</>)

  return (
    <Page title={k.name} kicker={`Metric deep dive · ${k.category}`} toast={toast} actions={<>
      <select aria-label="Pick a metric" className="input !w-auto" value={k.id} onChange={(e) => setParams({ k: e.target.value })}>
        {[...new Set(ks.map((x) => x.category))].map((c) => <optgroup key={c} label={c}>{ks.filter((x) => x.category === c).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}
      </select>
      {canEdit && !isAuto(k) && <Button variant="primary" onClick={() => setUpd({ v: String(k.actual), note: '' })}>Update number</Button>}
    </>}>
      <Modal open={!!upd} onClose={() => setUpd(null)} title={`Update ${k.name}`} footer={<><Button onClick={() => setUpd(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save number</Button></>}>
        <p className="mb-3 text-[12.5px] text-mute">Goal {fmtK(k, +k.target)}. A slip off target raises an alert for {refLabel('employees', k.owner)}.</p>
        <input autoFocus type="number" inputMode="decimal" aria-label="Latest value" className="input" value={upd?.v ?? ''} onChange={(e) => upd && setUpd({ ...upd, v: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <input type="text" aria-label="Note" placeholder="Note (optional): what happened" className="input mt-2" value={upd?.note ?? ''} onChange={(e) => upd && setUpd({ ...upd, note: e.target.value })} />
      </Modal>
      <Modal open={!!noteFor} onClose={() => setNoteFor(null)} title={noteFor ? `Note on ${fmtDate(noteFor.r.date)}` : ''} footer={<><Button onClick={() => setNoteFor(null)}>Cancel</Button><Button variant="primary" onClick={() => { if (noteFor) { put('kpiReadings', { ...noteFor.r, note: noteFor.text.trim() || undefined }); say('Note saved'); setNoteFor(null) } }}>Save note</Button></>}>
        <p className="mb-2 text-[12.5px] text-mute">Say what happened, so anyone reading the trend later knows why it moved.</p>
        <input autoFocus aria-label="Note" className="input" value={noteFor?.text ?? ''} onChange={(e) => noteFor && setNoteFor({ ...noteFor, text: e.target.value })} />
      </Modal>

      <Brief kicker={k.formula ? 'Calculated metric' : `${linkedWords(k) ?? `${k.frequency} metric`} · ${refLabel('employees', k.owner)}`}>
        {k.name} is <Hl tone={k.status === 'On Track' ? 'good' : k.status === 'At Risk' ? 'warn' : 'bad'}>{fmtK(k, +k.actual)}</Hl> against a goal of {fmtK(k, +k.target)}.{' '}
        {t ? <>{t.verdict === 'Holding steady' ? 'It is holding steady.' : <>It is <Hl tone={t.improving ? 'good' : 'bad'}>{t.verdict.toLowerCase()}</Hl> by about {r1(Math.abs(t.perMonth))}{k.unit === '%' ? ' points' : ''} a month.</>}{' '}
          {t.onGoal ? (t.hitsNext ? 'At this pace it stays on goal.' : 'At this pace it may slip next month.') : t.monthsToGoal ? <>At this pace it reaches the goal in about <Hl>{plural(t.monthsToGoal, 'month')}</Hl>.</> : 'At this pace it will not reach the goal.'}</> : null}
        {imp ? <> The gap costs about <Hl tone="bad">{moneyCompact(imp.amount)}</Hl> a month.</> : null}
      </Brief>

      <MetricRow className="mb-5" metrics={[
        { label: 'Now', icon: 'target', value: fmtK(k, +k.actual), tone: k.status === 'On Track' ? 'green' : k.status === 'At Risk' ? 'amber' : 'red', sub: `Goal ${fmtK(k, +k.target)} · ${k.attainment}%` },
        { label: 'Since last time', icon: 'trend', value: `${(+k.actual - +k.previous) >= 0 ? '+' : ''}${r1(+k.actual - +k.previous)}`, tone: ((+k.actual - +k.previous) * (low ? -1 : 1)) >= 0 ? 'green' : 'red', sub: `Was ${fmtK(k, +k.previous)}` },
        { label: 'Next month', icon: 'chart', value: t ? fmtK(k, t.next[0]) : '—', tone: t ? (t.hitsNext ? 'green' : 'red') : undefined, sub: t ? (t.hitsNext ? 'On goal at this pace' : 'Short of goal at this pace') : 'Needs two readings' },
        { label: isAuto(k) ? 'Updates' : 'Next number due', icon: 'clock', value: isAuto(k) ? 'Auto' : d ? (d.late > 0 ? `${d.late}d late` : d.late === 0 ? 'Today' : fmtDate(d.due)) : '—', tone: d && d.late > 0 ? 'amber' : undefined, sub: k.formula ? 'When its inputs change' : k.source ? 'When the module\'s records change' : `Reviewed ${String(k.frequency).toLowerCase()}` },
      ]} />

      <WorkArea aside={<>
        <Panel title="Why it moved" kicker="Likely causes">
          {causes.length ? <ul className="space-y-2.5 text-[13px] leading-snug">{causes.map((c, i) => <li key={i} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /><span>{c}</span></li>)}</ul> : <p className="text-[13px] text-mute">Nothing unusual. Add a note to a reading to record what happened.</p>}
        </Panel>
        <Panel title="Alerts on this metric" kicker={mine.length ? `${mine.length} open` : 'All clear'} pad={false}>
          {mine.length ? <ul className="px-5">{mine.slice(0, 4).map((a, i, arr) => (
            <li key={a.id} className={`py-3 ${i < arr.length - 1 ? 'border-b border-line' : ''}`}>
              <div className="flex items-center justify-between gap-2"><Badge value={a.severity} /><span className="text-[12px] text-faint">{fmtDate(a.raisedOn)}</span></div>
              <p className="mt-1.5 text-[13px] leading-snug">{a.message}</p>
              {can('kpiAlerts', 'edit') && <div className="mt-2 flex gap-1.5">{a.status === 'Open' && <Mini onClick={() => { put('kpiAlerts', { ...a, status: 'Acknowledged' }); say('Alert acknowledged') }}>Acknowledge</Mini>}<Mini onClick={() => { put('kpiAlerts', { ...a, status: 'Resolved' }); say('Alert resolved') }}>Resolve</Mini></div>}
            </li>))}</ul> : <Nothing>No open alerts.</Nothing>}
        </Panel>
        <Panel title="How the status is set" kicker="Thresholds">
          <dl className="space-y-1.5 text-[13px]">
            <div className="flex justify-between"><dt style={{ color: C.good }}>On track</dt><dd className="mono">{low ? 'at or under' : 'at or over'} {thr(greenAt(k))}</dd></div>
            <div className="flex justify-between"><dt style={{ color: C.warn }}>At risk</dt><dd className="mono">{low ? 'up to' : 'from'} {thr(amberAt(k))}</dd></div>
            <div className="flex justify-between"><dt style={{ color: C.bad }}>Off track</dt><dd className="mono">{low ? 'over' : 'under'} {thr(amberAt(k))}</dd></div>
          </dl>
          <p className="mt-2.5 text-[12px] text-faint">{greenAt(k)}% and {amberAt(k)}% of goal{greenAt(k) !== 95 || amberAt(k) !== 80 ? ', set for this metric' : ', the defaults'}. Change them on the metric in the scorecard register.</p>
        </Panel>
        {(k.formula || usedBy.length > 0) && (
          <Panel title={k.formula ? 'Formula' : 'Feeds into'} kicker="Calculated metrics">
            {k.formula && <p className="mono rounded-md bg-paper px-2.5 py-2 text-[12.5px]">{k.formula}</p>}
            {usedBy.length > 0 && <p className="mt-2 text-[13px]">{usedBy.map((x, i) => <span key={x.id}>{i ? ', ' : ''}<Link to={explore(x.id)} className="text-accent-ink hover:underline">{x.name}</Link></span>)} {usedBy.length === 1 ? 'is' : 'are'} worked out from this number and update by themselves.</p>}
          </Panel>
        )}
      </>}>
        <Panel title="History and forecast" kicker={`${rs.length} readings · dashed line is the next 3 months at this pace`}>
          <TrendChart k={k} rs={rs} odd={odd} next={t?.next ?? []} />
          <div className="mt-2 flex flex-wrap gap-4 text-[11.5px] text-mute">
            <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-full border-2 bg-white" style={{ borderColor: colOf(k.status) }} />has a note</span>
            <span className="inline-flex items-center gap-1.5"><i className="inline-block h-3 w-3 rounded-full border-2" style={{ borderColor: C.info }} />unusual reading</span>
            <span className="inline-flex items-center gap-1.5"><i className="inline-block h-0 w-4 border-t-2 border-dashed" style={{ borderColor: C.good }} />goal</span>
          </div>
        </Panel>
        <SplitPanel k={k} bd={bd} />
        <Panel title="Every reading" kicker="Newest first" pad={false}>
          <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Date</th><th className="num">Value</th><th className="hidden sm:table-cell">Against goal</th><th>Note</th>{canNote && <th />}</tr></thead><tbody>
            {[...rs].reverse().map((x) => {
              const a = Math.min(150, Math.round((low ? +k.target / (+x.value || 1) : +x.value / (+k.target || 1)) * 100))
              return (
                <tr key={x.id}>
                  <td className="whitespace-nowrap">{fmtDate(x.date)}<p className="text-[11.5px] text-faint">{x.by ?? ''}</p></td>
                  <td className="num"><span className="mono">{fmtK(k, +x.value)}</span>{odd.has(x.id) && <p className="text-[11.5px]" style={{ color: C.info }}>unusual</p>}</td>
                  <td className="hidden sm:table-cell"><div className="w-28"><Bullet value={Math.min(a, 120)} max={120} target={100} color={a >= greenAt(k) ? C.good : a >= amberAt(k) ? C.warn : C.bad} /></div></td>
                  <td className="text-[12.5px] text-mute">{x.note ?? ''}</td>
                  {canNote && <td className="text-right"><Mini onClick={() => setNoteFor({ r: x, text: x.note ?? '' })}>{x.note ? 'Edit note' : 'Add note'}</Mini></td>}
                </tr>
              )
            })}
            {!rs.length && <tr><td colSpan={5}><Nothing>No readings yet.</Nothing></td></tr>}
          </tbody></table></div>
        </Panel>
      </WorkArea>
    </Page>
  )
}

/* ───────────── Breakdown of one metric ───────────── */

type Split = ReturnType<typeof breakdownOf>
function SplitPanel({ k, bd }: { k: R; bd: Split }) {
  const { can, put, say, toast } = useDesk()
  const [add, setAdd] = useState<{ segment: string; value: string; date: string; note: string } | null>(null)
  const [setup, setSetup] = useState<string | null>(null)
  const canAdd = can('kpiSplits', 'create'), canSet = can('kpis', 'edit')
  const save = () => {
    if (!add || !add.segment.trim() || add.value === '' || isNaN(+add.value)) return
    put('kpiSplits', { kpi: k.id, segment: add.segment.trim(), value: +add.value, date: add.date || todayISO(), note: add.note.trim() || undefined })
    say(`${add.segment.trim()} saved`); setAdd(null)
  }
  const saveSetup = () => { if (setup === null || !setup.trim()) return; put('kpis', { ...k, breakdownBy: setup.trim() }, 'set up a breakdown'); say(`${k.name} can now be split by ${setup.trim().toLowerCase()}`); setSetup(null) }
  const by = String(k.breakdownBy || bd?.by || '')
  const low = k.direction === 'Lower'
  const max = Math.max(1, ...(bd?.rows ?? []).map((x) => Math.abs(x.value)))

  const modals = <>
    <Modal open={!!add} onClose={() => setAdd(null)} title={`Add a number by ${by.toLowerCase() || 'part'}`}
      footer={<><Button onClick={() => setAdd(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
      {add && <div className="space-y-2.5">
        <p className="text-[12.5px] text-mute">{bd?.sums ? `The parts should add up to ${k.name}. ` : ''}The metric's own number doesn't change.</p>
        <label className="block text-[12.5px] font-medium">{by || 'Part'}<input autoFocus list={`parts-${k.id}`} className="input mt-1" value={add.segment} onChange={(e) => setAdd({ ...add, segment: e.target.value })} /></label>
        <datalist id={`parts-${k.id}`}>{(bd?.rows ?? []).map((x) => <option key={x.segment} value={x.segment} />)}</datalist>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block text-[12.5px] font-medium">Value ({k.unit})<input type="number" inputMode="decimal" className="input mt-1" value={add.value} onChange={(e) => setAdd({ ...add, value: e.target.value })} /></label>
          <label className="block text-[12.5px] font-medium">Date<input type="date" className="input mt-1" value={add.date} onChange={(e) => setAdd({ ...add, date: e.target.value })} /></label>
        </div>
        <input aria-label="Note" placeholder="Note (optional)" className="input" value={add.note} onChange={(e) => setAdd({ ...add, note: e.target.value })} />
      </div>}
    </Modal>
    <Modal open={setup !== null} onClose={() => setSetup(null)} title={`Split ${k.name}`}
      footer={<><Button onClick={() => setSetup(null)}>Cancel</Button><Button variant="primary" onClick={saveSetup}>Save</Button></>}>
      <p className="mb-3 text-[12.5px] text-mute">What should this metric be split by? Then add a number for each part, or import them from a spreadsheet in the Breakdowns register.</p>
      <input autoFocus aria-label="Split by" placeholder="e.g. Region, Product line or Branch" className="input" value={setup ?? ''} onChange={(e) => setSetup(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveSetup()} />
    </Modal>
    {toast}
  </>

  if (!bd) {
    if (!canSet || k.formula) return null
    return <Panel title="Breakdown" kicker="Not split yet">{modals}
      <p className="text-[13px] text-mute">{k.breakdownBy ? `No numbers by ${String(k.breakdownBy).toLowerCase()} yet.` : 'Split this metric by region, product line or branch to see which part moves it.'}</p>
      <div className="mt-3">{k.breakdownBy ? (canAdd && <Button onClick={() => setAdd({ segment: '', value: '', date: todayISO(), note: '' })}>Add a number</Button>) : <Button onClick={() => setSetup('')}>Split this metric</Button>}</div>
    </Panel>
  }
  return (
    <Panel title={`By ${by.toLowerCase()}`} kicker={`${monthName(bd.month + '-15')}${bd.prevMonth ? ` against ${monthName(bd.prevMonth + '-15')}` : ''}`}
      action={canAdd ? <button className="text-[12.5px] text-accent-ink hover:underline" onClick={() => setAdd({ segment: '', value: '', date: todayISO(), note: '' })}>Add a number</button> : undefined} pad={false}>
      {modals}
      <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>{by}</th><th className="hidden w-[30%] sm:table-cell">{bd.sums ? 'Share' : 'Size'}</th><th className="num">Now</th><th className="num">Change</th><th className="hidden md:table-cell">Trend</th></tr></thead><tbody>
        {bd.rows.map((x) => {
          const bad = x.change !== null && (low ? x.change > 0 : x.change < 0), col = x === bd.worst ? C.bad : x === bd.best ? C.good : undefined
          return (
            <tr key={x.segment}>
              <td className="font-medium">{x.segment}{x === bd.worst ? <p className="text-[11.5px]" style={{ color: C.bad }}>moved the wrong way most</p> : x === bd.best ? <p className="text-[11.5px]" style={{ color: C.good }}>improved most</p> : null}</td>
              <td className="hidden sm:table-cell"><div className="flex items-center gap-2"><div className="h-2 flex-1 rounded-full bg-line"><div className="h-2 rounded-full" style={{ width: `${(Math.abs(x.value) / (bd.sums && bd.total ? bd.total : max)) * 100}%`, background: col ?? 'var(--accent)' }} /></div>{bd.sums && bd.total ? <span className="mono w-10 text-right text-[12px] text-faint">{Math.round((x.value / bd.total) * 100)}%</span> : null}</div></td>
              <td className="num mono">{fmtK(k, x.value)}</td>
              <td className="num mono" style={{ color: x.change ? (bad ? C.bad : C.good) : undefined }}>{x.change === null ? '—' : `${x.change > 0 ? '+' : ''}${x.change}`}</td>
              <td className="hidden md:table-cell"><Spark data={x.series} w={90} h={24} color={col ?? 'var(--accent)'} /></td>
            </tr>
          )
        })}
      </tbody></table></div>
      {bd.sums && bd.total !== null && Math.abs(bd.total - +k.actual) > 0.05 * Math.abs(+k.actual || 1) && <p className="border-t border-line px-5 py-2.5 text-[12px]" style={{ color: C.warn }}>The parts add up to {fmtK(k, bd.total)}, not the {fmtK(k, +k.actual)} on the scorecard. A part may be missing.</p>}
    </Panel>
  )
}

/* ───────────── Team league table ───────────── */

export function TeamPage() {
  const ks = useRows('kpis'), rd = useRows('kpiReadings')
  const { user } = useDesk()
  const people = by([...new Set(ks.map((k) => k.owner))].map((o) => {
    const m = ks.filter((k) => k.owner === o)
    const avg = Math.round(m.reduce((a, k) => a + Math.min(100, +k.attainment || 0), 0) / (m.length || 1))
    const late = m.filter((k) => (dueOf(k, rd)?.late ?? 0) > 0).length
    const cost = m.reduce((a, k) => a + (impactOf(k, ks)?.amount ?? 0), 0)
    return { o, name: refLabel('employees', o), m, avg, on: m.filter((k) => k.status === 'On Track').length, late, cost }
  }), (x) => -x.avg * 1000 + x.late)
  const best = people[0], worst = people[people.length - 1]
  return (
    <Page title="Team league table" kicker="KPI Metrics & Tracker">
      <Brief kicker="Who is hitting their numbers">
        {best ? <><Hl tone="good">{best.name}</Hl> leads with {best.avg}% of goal across {plural(best.m.length, 'metric')}.</> : 'No owners yet.'}{' '}
        {worst && worst !== best ? <><Hl tone="bad">{worst.name}</Hl> is furthest behind at {worst.avg}%{worst.cost ? <>, with misses worth {moneyCompact(worst.cost)} a month</> : null}.</> : null}
      </Brief>
      <Panel title="Ranked by share of goal reached" kicker="Each person's metrics, capped at 100% so one big win can't hide a miss" pad={false}>
        <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th className="w-10">#</th><th>Owner</th><th className="hidden w-[24%] md:table-cell">Share of goal</th><th className="num">On goal</th><th className="num hidden sm:table-cell">Late numbers</th><th className="num hidden lg:table-cell">Misses cost</th></tr></thead><tbody>
          {people.map((p, i) => (
            <tr key={p.o} className={p.name === user?.name ? 'bg-accent-soft/40' : undefined}>
              <td className="mono text-faint">{i + 1}</td>
              <td><p className="font-medium">{p.name}{p.name === user?.name ? <span className="ml-1.5 text-[11.5px] text-accent-ink">you</span> : null}</p>
                <p className="text-[12px] text-faint">{p.m.map((k, j) => <span key={k.id}>{j ? ' · ' : ''}<Link to={explore(k.id)} className="hover:text-accent-ink" style={{ color: k.status === 'On Track' ? undefined : colOf(k.status) }}>{k.name}</Link></span>)}</p></td>
              <td className="hidden md:table-cell"><div className="flex items-center gap-2"><div className="flex-1"><Bullet value={p.avg} max={100} target={95} color={p.avg >= 95 ? C.good : p.avg >= 80 ? C.warn : C.bad} /></div><span className="mono w-10 text-right text-[12.5px]">{p.avg}%</span></div></td>
              <td className="num mono">{p.on} / {p.m.length}</td>
              <td className="num mono hidden sm:table-cell" style={{ color: p.late ? C.warn : undefined }}>{p.late}</td>
              <td className="num mono hidden lg:table-cell" style={{ color: p.cost ? C.bad : undefined }}>{p.cost ? moneyCompact(p.cost) : '—'}</td>
            </tr>
          ))}
          {!people.length && <tr><td colSpan={6}><Nothing>No metrics have owners yet.</Nothing></td></tr>}
        </tbody></table></div>
      </Panel>
      <p className="mt-3 text-[12px] text-faint">Staff who sign in see their own metrics first on the scorecard, with a switch to see everyone's.</p>
    </Page>
  )
}

/* ───────────── TV mode ───────────── */

export function TvPage() {
  const ks = useRows('kpis'), rd = useRows('kpiReadings')
  useDataVersion()
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t) }, [])
  const health = ks.length ? Math.round(ks.reduce((a, k) => a + Math.min(100, +k.attainment || 0), 0) / ks.length) : 0
  const sorted = by(ks, (k) => ['Off Track', 'At Risk', 'On Track'].indexOf(k.status) * 1000 + +k.attainment)
  const cost = ks.reduce((a, k) => a + (impactOf(k, ks)?.amount ?? 0), 0)
  const full = () => { const el = document.documentElement; if (document.fullscreenElement) void document.exitFullscreen(); else if (el.requestFullscreen) void el.requestFullscreen() }
  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto px-6 py-5 text-white" style={{ background: '#0b1428' }}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-[12px] uppercase tracking-[.14em] text-white/50">{SELLER.name} · KPI wall</p>
          <p className="display mt-1 text-[30px] font-semibold leading-none">{now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} <span className="text-white/50">{now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span></p></div>
        <div className="flex items-end gap-8">
          <div className="text-right"><p className="text-[12px] uppercase tracking-[.14em] text-white/50">Health</p><p className="mono text-[44px] font-semibold leading-none" style={{ color: health >= 95 ? '#4ade80' : health >= 85 ? '#fbbf24' : '#f87171' }}>{health}</p></div>
          <div className="text-right"><p className="text-[12px] uppercase tracking-[.14em] text-white/50">On goal</p><p className="mono text-[44px] font-semibold leading-none">{ks.filter((k) => k.status === 'On Track').length}<span className="text-[22px] text-white/50">/{ks.length}</span></p></div>
          {cost > 0 && <div className="text-right"><p className="text-[12px] uppercase tracking-[.14em] text-white/50">Misses / month</p><p className="mono text-[44px] font-semibold leading-none text-[#f87171]">{moneyCompact(cost)}</p></div>}
          <div className="flex gap-2 pb-1"><button onClick={full} className="rounded-md border border-white/20 px-3 py-1.5 text-[13px] hover:bg-white/10">Full screen</button><Link to="/m/kpi" className="rounded-md border border-white/20 px-3 py-1.5 text-[13px] hover:bg-white/10">Exit</Link></div>
        </div>
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
        {sorted.map((k) => {
          const c = k.status === 'On Track' ? '#4ade80' : k.status === 'At Risk' ? '#fbbf24' : '#f87171'
          return (
            <div key={k.id} className="rounded-xl border border-white/10 bg-white/[.04] px-4 py-3" style={{ borderLeft: `5px solid ${c}` }}>
              <p className="truncate text-[13px] text-white/70">{k.name}</p>
              <div className="mt-1 flex items-end justify-between gap-2">
                <p className="mono text-[30px] font-semibold leading-none" style={{ color: c }}>{fmtK(k, +k.actual)}</p>
                <Spark data={readingsOf(k.id, rd).map((x) => +x.value)} w={70} h={26} color={c} />
              </div>
              <p className="mt-1.5 text-[12px] text-white/50">goal {fmtK(k, +k.target)} · {refLabel('employees', k.owner).split(' ')[0]}</p>
            </div>
          )
        })}
      </div>
      <p className="mt-5 text-[12px] text-white/40">Worst first. Updates the moment a number is entered anywhere. Put it on the office or shop-floor screen.</p>
    </div>
  )
}

/* ───────────── Monthly report ───────────── */

export function ReportPage() {
  const ks = useRows('kpis'), rd = useRows('kpiReadings')
  const { say, toast } = useDesk()
  const [mail, setMail] = useState(false)
  const month = todayISO().slice(0, 7)
  const health = ks.length ? Math.round(ks.reduce((a, k) => a + Math.min(100, +k.attainment || 0), 0) / ks.length) : 0
  const on = ks.filter((k) => k.status === 'On Track')
  const costs = by(ks.map((k) => ({ k, imp: impactOf(k, ks) })).filter((x) => x.imp) as { k: R; imp: { amount: number; text: string } }[], (x) => -x.imp.amount)
  const cost = costs.reduce((a, x) => a + x.imp.amount, 0)
  const better = ks.filter((k) => (+k.actual - +k.previous) * (k.direction === 'Lower' ? -1 : 1) > 0)
  const notes = by(rd.filter((x) => x.note && daysBetween(x.date, todayISO()) <= 60), (x) => -+new Date(x.date)).slice(0, 6)
  const late = ks.filter((k) => (dueOf(k, rd)?.late ?? 0) > 0)
  const csv = () => {
    const esc = (v: any) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
    const lines = [['Category', 'KPI', 'Owner', 'This period', 'Last period', 'Goal', 'Unit', 'Attainment %', 'Status'].join(','), ...ks.map((k) => [k.category, k.name, refLabel('employees', k.owner), k.actual, k.previous, k.target, k.unit, k.attainment, k.status].map(esc).join(','))]
    download(`kpi-report-${month}.csv`, lines.join('\n')); say('Report downloaded as CSV')
  }
  const mailText = [`Subject: KPI report, ${monthName(month)}`, '', `Health score ${health}/100. ${on.length} of ${ks.length} metrics on goal, ${better.length} better than last period.`, cost ? `The misses cost about ${moneyCompact(cost)} a month, mostly ${costs.slice(0, 2).map((x) => x.k.name).join(' and ')}.` : 'No miss is costing money.', '', 'The full report is attached as a PDF.'].join('\n')
  return (
    <Page title="Monthly report" kicker="KPI Metrics & Tracker" toast={toast} actions={<>
      <Button onClick={() => setMail(true)}>Email schedule</Button>
      <Button onClick={csv}>Download CSV</Button>
      <Button variant="primary" onClick={() => window.print()}>Print or save PDF</Button>
    </>}>
      <Modal open={mail} onClose={() => setMail(false)} title="Preview: report email on the 1st" footer={<Button onClick={() => setMail(false)}>Close</Button>}>
        <p className="mb-2 text-[12.5px] text-mute">Goes to the owner and every metric owner on the 1st of each month at 9 AM, with this report as a PDF. In the demo nothing is sent.</p>
        <pre className="whitespace-pre-wrap border border-line2 bg-paper p-3 font-sans text-[13px] text-ink">{mailText}</pre>
      </Modal>
      <div id="print-sheet" className="card bg-white p-6 sm:p-8">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div><p className="kicker">{SELLER.name}</p><h2 className="display mt-1 text-[24px] font-semibold">KPI report, {monthName(month)}</h2><p className="text-[12.5px] text-mute">Prepared {fmtDate(todayISO())} from the live scorecard</p></div>
          <div className="flex gap-6 text-right">
            <div><p className="kicker">Health</p><p className="mono text-[28px] font-semibold" style={{ color: health >= 95 ? C.good : health >= 85 ? C.warn : C.bad }}>{health}</p></div>
            <div><p className="kicker">On goal</p><p className="mono text-[28px] font-semibold">{on.length}/{ks.length}</p></div>
            <div><p className="kicker">Misses / month</p><p className="mono text-[28px] font-semibold" style={{ color: cost ? C.bad : C.good }}>{moneyCompact(cost)}</p></div>
          </div>
        </div>
        <p className="mb-5 text-[14px] leading-relaxed">{on.length} of {ks.length} metrics met their goal and {better.length} moved the right way since last period. {costs.length ? <>The biggest miss is <b>{costs[0].k.name}</b> at {fmtK(costs[0].k, +costs[0].k.actual)} against {fmtK(costs[0].k, +costs[0].k.target)}, worth about {moneyCompact(costs[0].imp.amount)} a month.</> : null} {late.length ? <>{plural(late.length, 'number was', 'numbers were')} not updated on time.</> : 'Every number was updated on time.'}</p>
        {[...new Set(ks.map((k) => k.category))].map((c) => (
          <div key={c} className="mb-5 break-inside-avoid">
            <p className="kicker mb-1.5">{c}</p>
            <table className="tbl w-full"><thead><tr><th>Metric</th><th className="hidden sm:table-cell">Owner</th><th className="num">This period</th><th className="num">Last</th><th className="num">Goal</th><th>Status</th></tr></thead><tbody>
              {ks.filter((k) => k.category === c).map((k) => {
                const up = (+k.actual - +k.previous) * (k.direction === 'Lower' ? -1 : 1)
                return <tr key={k.id}><td>{k.name}</td><td className="hidden text-mute sm:table-cell">{refLabel('employees', k.owner)}</td><td className="num mono">{fmtK(k, +k.actual)} <span style={{ color: up > 0 ? C.good : up < 0 ? C.bad : C.mute }}>{up > 0 ? '▲' : up < 0 ? '▼' : '•'}</span></td><td className="num mono text-mute">{fmtK(k, +k.previous)}</td><td className="num mono text-mute">{fmtK(k, +k.target)}</td><td><Badge value={k.status} /></td></tr>
              })}
            </tbody></table>
          </div>
        ))}
        {notes.length > 0 && (
          <div className="break-inside-avoid border-t border-line pt-4">
            <p className="kicker mb-2">What the team noted</p>
            <ul className="space-y-1.5 text-[13px]">{notes.map((x) => { const k = ks.find((q) => q.id === x.kpi); return <li key={x.id}><b>{k?.name}</b>, {fmtDate(x.date)}: {x.note}</li> })}</ul>
          </div>
        )}
      </div>
    </Page>
  )
}


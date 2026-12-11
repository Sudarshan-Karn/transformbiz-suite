// Insights and goals: is each salesperson on track for the month, where deals leak out of the
// funnel, why they are lost, and which lead sources actually close.
import { useState } from 'react'
import { useRows, refLabel, PageHeader, Panel, Brief, Hl, MetricRow, WorkArea, BarRows, Bullet, Avatar, C, Link, lastMonths, money, moneyCompact, daysBetween, todayISO } from '@tb/core'
import { SALES_REPS, LOST_REASONS, isOpen, weighted, addDays, pipeStages } from './sales-playbook'
import { useSales, Mini, Nothing, Item, sum, plural, dealLines, type R } from './sales-ui'

/** How far a deal got in its pipeline: Won counts as past the last stage; a lost deal counts as far as the stage it was lost at. */
const reach = (l: R, st: string[]) => (l.stage === 'Won' ? st.length : l.stage === 'Lost' ? Math.max(0, st.indexOf(l.lostAt ?? st[0])) : st.indexOf(l.stage))

export function SalesInsights() {
  const ls = useRows('leads'), targets = useRows('salesTargets'), pipes = useRows('salesPipelines')
  const { can, put, say, toast } = useSales()
  const [edit, setEdit] = useState<string | null>(null), [val, setVal] = useState(''), [fp, setFp] = useState('')
  const today = todayISO(), month = today.slice(0, 7), since = addDays(-90)
  const d = new Date(), dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), dom = d.getDate()
  const monthName = d.toLocaleDateString('en-IN', { month: 'long' })
  const won = ls.filter((l) => l.stage === 'Won'), lost = ls.filter((l) => l.stage === 'Lost')
  const wonM = won.filter((l) => String(l.closedOn ?? '').startsWith(month))
  const won90 = won.filter((l) => (l.closedOn ?? '') >= since), lost90 = lost.filter((l) => (l.closedOn ?? '') >= since)
  const rate = won90.length + lost90.length ? won90.length / (won90.length + lost90.length) : 0
  const avgWon = won90.length ? sum(won90, 'value') / won90.length : 0
  const cycles = won90.filter((l) => l.createdOn && l.closedOn).map((l) => Math.max(1, daysBetween(l.createdOn, l.closedOn)))
  const cycle = cycles.length ? Math.round(cycles.reduce((a, b) => a + b, 0) / cycles.length) : 0
  const open = ls.filter(isOpen)
  const velocity = cycle ? (open.length * avgWon * rate) / cycle : 0
  const tOf = (o: string) => +(targets.find((t) => t.owner === o && t.month === month)?.target ?? 0)
  const reps = Array.from(new Set([...SALES_REPS, ...targets.filter((t) => t.month === month).map((t) => t.owner), ...wonM.map((l) => l.owner)].filter(Boolean)))
  const team = reps.map((o) => {
    const w = sum(wonM.filter((l) => l.owner === o), 'value'), t = tOf(o)
    const likely = open.filter((l) => l.owner === o && String(l.expectedClose ?? '').startsWith(month)).reduce((a, l) => a + weighted(l), 0)
    const pace = t ? (t * dom) / dim : 0
    return { o, w, t, likely, pace, gap: Math.max(0, t - w) }
  }).sort((a, b) => (b.t ? b.w / b.t : 0) - (a.t ? a.w / a.t : 0))
  const teamT = sum(team, 't'), teamW = sum(wonM, 'value'), teamPace = teamT * dom / dim, teamLikely = sum(team, 'likely')
  const behind = team.filter((x) => x.t && x.w < x.pace)

  // Funnel, per pipeline: of the deals that reached a stage, how many went on to the next one.
  const fpipe = pipes.find((p) => p.id === fp)?.id ?? pipes[0]?.id, STEP = [...pipeStages(fpipe), 'Won']
  const inF = ls.filter((l) => (l.pipeline ?? pipes[0]?.id) === fpipe)
  const reached = STEP.map((_, i) => inF.filter((l) => reach(l, STEP.slice(0, -1)) >= i).length)
  const conv = STEP.slice(0, -1).map((s, i) => ({ from: s, to: STEP[i + 1], pct: reached[i] ? Math.round((reached[i + 1] / reached[i]) * 100) : 0, n: reached[i] }))
  const leak = [...conv].filter((c) => c.n >= 3).sort((a, b) => a.pct - b.pct)[0]
  const reasons = LOST_REASONS.map((r) => { const g = lost.filter((l) => l.lostReason === r); return { r, n: g.length, v: sum(g, 'value') } }).filter((x) => x.n).sort((a, b) => b.v - a.v)
  const noReason = lost.filter((l) => !l.lostReason).length
  const sources = Array.from(new Set(ls.map((l) => l.source).filter(Boolean))).map((s) => {
    const w = won.filter((l) => l.source === s).length, c = w + lost.filter((l) => l.source === s).length
    return { s, w, c, pct: c ? Math.round((w / c) * 100) : 0, v: sum(won.filter((l) => l.source === s), 'value') }
  }).filter((x) => x.c > 0).sort((a, b) => b.pct - a.pct || b.v - a.v)
  // What sells: products on open deals and on deals won in the last 90 days.
  const prodMap = new Map<string, { open: number; won: number }>()
  const addP = (l: R, k: 'open' | 'won') => dealLines(l).forEach((x) => { const m = prodMap.get(x.item) ?? { open: 0, won: 0 }; m[k] += (+x.qty || 0) * (+x.rate || 0); prodMap.set(x.item, m) })
  open.forEach((l) => addP(l, 'open')); won90.forEach((l) => addP(l, 'won'))
  const prods = Array.from(prodMap, ([item, m]) => ({ item, ...m })).sort((a, b) => b.won + b.open - (a.won + a.open)).slice(0, 6)
  const months = lastMonths(6).map((m) => ({ ...m, v: sum(won.filter((l) => String(l.closedOn ?? '').startsWith(m.key)), 'value') }))

  const saveTarget = (o: string) => {
    const n = Math.round(+String(val).replace(/[^\d.]/g, ''))
    if (!(n > 0)) return say('Enter the target in rupees')
    const row = targets.find((t) => t.owner === o && t.month === month)
    put('salesTargets', row ? { ...row, target: n } : { owner: o, month, target: n })
    setEdit(null); say(`${monthName} target for ${refLabel('employees', o)} set to ${money(n)}`)
  }

  return (
    <div className="fade-in">
      <PageHeader kicker="Sales Workflow Automation" title="Insights & goals" subtitle={`${monthName}: day ${dom} of ${dim}. Targets are set per salesperson; win rate, deal size and cycle use the last 90 days.`} />
      <Brief kicker={`${monthName} so far`}>
        The team has won <Hl tone={teamW >= teamPace ? 'good' : 'warn'}>{moneyCompact(teamW)}</Hl>{teamT ? <> of its {moneyCompact(teamT)} target</> : null}
        {teamT ? (teamW >= teamPace ? ', ahead of pace.' : <>, <Hl tone="warn">{moneyCompact(teamPace - teamW)}</Hl> behind where it should be today.</>) : '.'}{' '}
        {teamLikely > 0 && <>Deals due to close this month add about {moneyCompact(teamLikely)} more.</>}
        {leak ? <> The biggest leak{pipes.length > 1 ? ` in ${refLabel('salesPipelines', fpipe)}` : ''} is <Hl tone="bad">{leak.from} → {leak.to}</Hl>, where only {leak.pct}% move on.</> : null}
      </Brief>

      <MetricRow className="mb-5" metrics={[
        { label: `Won in ${monthName}`, value: moneyCompact(teamW), sub: teamT ? `${Math.round((teamW / teamT) * 100)}% of ${moneyCompact(teamT)} target` : `${plural(wonM.length, 'deal')}`, icon: 'check', tone: teamW >= teamPace ? 'green' : 'amber' },
        { label: 'Win rate', value: `${Math.round(rate * 100)}%`, sub: `${won90.length} won, ${lost90.length} lost in 90 days`, icon: 'trend', tone: rate >= 0.4 ? 'green' : 'amber' },
        { label: 'Average won deal', value: moneyCompact(avgWon), sub: 'Last 90 days', icon: 'rupee' },
        { label: 'Sales cycle', value: `${cycle} days`, sub: 'From first contact to won', icon: 'clock' },
        { label: 'Sales velocity', value: `${moneyCompact(velocity)}/day`, sub: 'Open deals × deal size × win rate ÷ cycle', icon: 'zap' },
      ]} />

      <WorkArea aside={<>
        <Panel title="What sells" kicker="Products on deals">
          {prods.length === 0 ? <Nothing>Add products to deals to see which ones sell.</Nothing> : <BarRows format={moneyCompact} rows={prods.map((x) => ({ label: x.item, value: x.won + x.open, right: <>{moneyCompact(x.won)} won <span className="text-faint">· {moneyCompact(x.open)} open</span></> }))} />}
          <p className="mt-3 text-[12px] text-mute">Won covers the last 90 days; open is the value still in play.</p>
        </Panel>
        <Panel title="Win rate by lead source" kicker="All closed deals">
          {sources.length === 0 ? <Nothing>No closed deals yet.</Nothing> : <BarRows format={(n) => `${n}%`} rows={sources.map((x) => ({ label: x.s, value: x.pct, color: x.pct >= 50 ? C.good : undefined, right: <>{x.pct}% <span className="text-faint">· {x.w}/{x.c}</span></> }))} />}
        </Panel>
        <Panel title="Won by month" kicker="Last 6 months">
          <BarRows format={moneyCompact} rows={months.map((m) => ({ label: m.label, value: m.v, color: m.key === month ? 'var(--accent)' : C.mute, right: moneyCompact(m.v) }))} />
        </Panel>
        <Panel title="Stage automations" kicker="Next steps booked on every move" action={<Link to="/m/sales/e/salesRules" className="text-accent-ink underline-offset-2 hover:underline">Edit →</Link>}>
          <p className="text-[13px] text-mute">When a deal enters a stage, its next step is booked for the owner, so nobody has to remember. Switch rules on or off on the Activities page.</p>
        </Panel>
      </>}>
        <Panel title={`Team goals for ${monthName}`} kicker={teamT ? `${moneyCompact(teamW)} of ${moneyCompact(teamT)}` : 'Set a target to track progress'} pad={false}>
          <ul className="px-5">
            {team.map((x, i, a) => {
              const ok = !x.t || x.w >= x.pace
              return (
                <Item key={x.o} last={i === a.length - 1}>
                  <Avatar name={refLabel('employees', x.o)} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-[14px] font-medium">{refLabel('employees', x.o)}</p>
                      <p className="mono shrink-0 text-[13px]">{moneyCompact(x.w)}{x.t ? <span className="text-mute"> / {moneyCompact(x.t)}</span> : null}</p>
                    </div>
                    {x.t ? <Bullet value={x.w} max={Math.max(x.t, x.w) * 1.05} target={x.pace} color={ok ? C.good : C.warn} /> : null}
                    <p className="text-[12px] text-mute">
                      {x.t ? (ok ? <span style={{ color: C.good }}>On track</span> : <span style={{ color: C.warn }}>{moneyCompact(x.pace - x.w)} behind pace</span>) : 'No target set'}
                      {x.likely ? ` · about ${moneyCompact(x.likely)} more likely this month` : ''}
                      {x.t && x.gap ? ` · needs ${moneyCompact(x.gap)} more` : x.t ? ' · target met' : ''}
                    </p>
                    {edit === x.o && (
                      <div className="mt-2 flex items-center gap-2">
                        <input className="input !w-40" value={val} onChange={(e) => setVal(e.target.value)} inputMode="numeric" placeholder="₹ target" autoFocus aria-label="Target" onKeyDown={(e) => e.key === 'Enter' && saveTarget(x.o)} />
                        <Mini tone="go" onClick={() => saveTarget(x.o)}>Save</Mini><Mini onClick={() => setEdit(null)}>Cancel</Mini>
                      </div>
                    )}
                  </div>
                  {can('salesTargets', 'create') && edit !== x.o && <Mini onClick={() => { setEdit(x.o); setVal(String(x.t || '')) }}>{x.t ? 'Change' : 'Set target'}</Mini>}
                </Item>
              )
            })}
          </ul>
          {behind.length > 0 && <p className="border-t border-line px-5 py-3 text-[12.5px] text-mute">The black tick on each bar is where they should be by today.</p>}
        </Panel>

        <Panel title="Where deals drop out" kicker="Share that moves to the next stage"
          action={pipes.length > 1 ? <select className="input !h-8 !w-auto !py-0 text-[13px]" value={fpipe ?? ''} onChange={(e) => setFp(e.target.value)} aria-label="Pipeline">{pipes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : undefined}>
          <BarRows format={(n) => `${n}%`} rows={conv.map((c) => ({ label: `${c.from} → ${c.to}`, value: c.pct, color: leak && c.from === leak.from ? C.bad : undefined, right: <>{c.pct}% <span className="text-faint">· of {c.n}</span></> }))} />
        </Panel>

        <Panel title="Why we lose" kicker={`${plural(lost.length, 'lost deal')} · ${moneyCompact(sum(lost, 'value'))}`}>
          {reasons.length === 0 ? <Nothing>No lost deals with a reason yet.</Nothing> : <BarRows format={moneyCompact} rows={reasons.map((x) => ({ label: x.r, value: x.v, color: C.bad, right: <>{moneyCompact(x.v)} <span className="text-faint">· {x.n}</span></> }))} />}
          {noReason > 0 && <p className="mt-3 text-[12.5px] text-mute">{plural(noReason, 'lost deal')} had no reason recorded.</p>}
        </Panel>
      </WorkArea>
      {toast}
    </div>
  )
}

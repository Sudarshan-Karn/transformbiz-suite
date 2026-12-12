import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  useRows, refLabel, Link, Badge, Panel, Brief, Hl, Spark, Bullet, BarRows, C, Modal, Button,
  moneyCompact, fmtDate, todayISO, WorkArea, useDataVersion, type TimelineItem, type Tone,
} from '@tb/core'
import { Page, Li, Mini, Nothing, KeyNumbers, Rail, more, useDesk, by, plural, type R } from './desk'
import { isAuto, impactOf, recordReading, attain, readingsOf, trendOf, dueOf, unusual, kpiAlerts, goalProgress } from './kpi'
import { ExplorePage, TeamPage, TvPage, ReportPage, fmtK, colOf, explore } from './kpi-pages'
import { CascadePage, TargetsPage } from './kpi-plan'
import { BoardPage } from './kpi-board'
import { AskPage, AskBox } from './kpi-ask-page'
import { LibraryPage } from './kpi-library'
import { LinkedPage } from './kpi-linked'
import { useLinkedSync } from './kpi-sync'
import { linkedWords } from './kpi-sources'
import { ActionsPage, OkrPage } from './kpi-plans'
import { YtdPage } from './kpi-ytd-page'

export const KPI_PAGES = [
  { path: 'board', label: 'My dashboard', icon: 'dashboard', element: <BoardPage /> },
  { path: 'explore', label: 'Metric deep dive', icon: 'radar', element: <ExplorePage /> },
  { path: 'ask', label: 'Ask your numbers', icon: 'list', element: <AskPage /> },
  { path: 'actions', label: 'Action plans', icon: 'check', element: <ActionsPage /> },
  { path: 'okrs', label: 'Objectives (OKRs)', icon: 'target', element: <OkrPage /> },
  { path: 'cascade', label: 'Goal cascade', icon: 'target', element: <CascadePage /> },
  { path: 'targets', label: 'Goals by month', icon: 'calendar', element: <TargetsPage /> },
  { path: 'linked', label: 'From your modules', icon: 'plug', element: <LinkedPage /> },
  { path: 'library', label: 'Metric library', icon: 'list', element: <LibraryPage /> },
  { path: 'team', label: 'Team league table', icon: 'users', element: <TeamPage /> },
  { path: 'ytd', label: 'Year to date', icon: 'calendar', element: <YtdPage /> },
  { path: 'report', label: 'Monthly report', icon: 'file', element: <ReportPage /> },
  { path: 'tv', label: 'TV mode', icon: 'activity', element: <TvPage /> },
]

const btn = 'btn btn-ghost'

/** Entry rows for the "enter numbers" sheet: due and late first, calculated metrics left out. */
function useEntry() {
  const ks = useRows('kpis'), rd = useRows('kpiReadings')
  return useMemo(() => by(ks.filter((k) => !isAuto(k)).map((k) => ({ k, d: dueOf(k, rd) })), (x) => -(x.d?.late ?? -99) * 100 + +x.k.attainment / 1000), [ks, rd])
}

export function KpiHome() {
  const allKs = useRows('kpis'), rd = useRows('kpiReadings'), al = useRows('kpiAlerts'), gls = useRows('kpiGoals')
  const { can, put, say, toast, user } = useDesk()
  useDataVersion()
  useLinkedSync()
  const [params, setParams] = useSearchParams()

  // Staff see their own numbers first; anyone who owns metrics can switch.
  const me = allKs.find((k) => refLabel('employees', k.owner) === user?.name) ? user!.name : null
  const [mine, setMine] = useState(user?.role === 'staff' && !!me)
  const ks = mine && me ? allKs.filter((k) => refLabel('employees', k.owner) === me) : allKs

  const off = ks.filter((k) => k.status === 'Off Track'), risk = ks.filter((k) => k.status === 'At Risk'), ok = ks.filter((k) => k.status === 'On Track')
  const series = (id: string) => readingsOf(id, rd).map((x) => +x.value)
  const cats = [...new Set(ks.map((k) => k.category))]
  const alerts = kpiAlerts()
  const healthTrend = (() => { const dates = [...new Set(rd.map((x) => String(x.date)))].sort(); return dates.map((d) => { const xs = rd.filter((x) => x.date === d); return xs.reduce((a, x) => { const k = allKs.find((y) => y.id === x.kpi); return a + (k ? Math.min(100, attain(+k.target, +x.value, k.direction === 'Lower')) : 0) }, 0) / (xs.length || 1) }) })()
  const health = ks.length ? Math.round(ks.reduce((a, k) => a + Math.min(100, +k.attainment || 0), 0) / ks.length) : 0
  const costs = by(ks.map((k) => ({ k, imp: impactOf(k, allKs) })).filter((x) => x.imp) as { k: R; imp: { amount: number; text: string } }[], (x) => -x.imp.amount)
  const atStake = costs.reduce((a, x) => a + x.imp.amount, 0)
  const top = costs[0]
  const dues = ks.map((k) => ({ k, d: dueOf(k, rd) })).filter((x) => x.d && x.d.late >= 0)
  const late = dues.filter((x) => x.d!.late > 0)
  const owners = by([...new Set(allKs.map((k) => k.owner))].map((o) => { const m = allKs.filter((k) => k.owner === o); return { o, n: m.length, bad: m.filter((k) => k.status !== 'On Track').length } }), (x) => -x.bad).filter((x) => x.bad > 0)
  const canEnter = can('kpiReadings', 'create') && can('kpis', 'edit')

  /* one number */
  const [upd, setUpd] = useState<{ k: R; v: string; note: string } | null>(null)
  const saveUpd = () => {
    if (!upd || upd.v === '' || isNaN(+upd.v)) return
    recordReading(upd.k, +upd.v, (key, row) => put(key, row), upd.note, user?.name)
    say(`${upd.k.name} updated to ${fmtK(upd.k, +upd.v)}`); setUpd(null)
  }

  /* all the week's numbers on one screen */
  const entry = useEntry()
  const [sheet, setSheet] = useState<Record<string, { v: string; note: string }> | null>(null)
  const [showAll, setShowAll] = useState(false)
  useEffect(() => { if (params.get('enter') && canEnter) { setSheet({}); params.delete('enter'); setParams(params, { replace: true }) } }, [params]) // eslint-disable-line react-hooks/exhaustive-deps
  const rows = showAll ? entry : entry.filter((x) => (x.d?.late ?? -1) >= 0)
  const filled = Object.entries(sheet ?? {}).filter(([, x]) => x.v !== '' && !isNaN(+x.v))
  const saveSheet = () => {
    const saved: string[] = []
    for (const [id, x] of filled) { const k = allKs.find((q) => q.id === id); if (!k) continue; recordReading(k, +x.v, (key, row) => put(key, row), x.note, user?.name); saved.push(k.name) }
    setSheet(null); say(saved.length ? `${plural(saved.length, 'number')} saved. Trends, statuses and calculated metrics are up to date.` : 'Nothing to save')
  }

  const [digest, setDigest] = useState<string | null>(null)
  const openDigest = () => setDigest([
    `Good morning. Your business this week, in one minute:`, ``,
    `${ok.length} of ${ks.length} metrics are on goal. Health score ${health}/100.`,
    atStake ? `The misses cost about ${moneyCompact(atStake)} a month.` : `No miss is costing money right now.`, ``,
    ...[...off, ...risk].slice(0, 4).map((k) => `• ${k.name}: ${fmtK(k, +k.actual)} against ${fmtK(k, +k.target)} (${refLabel('employees', k.owner)})`), ``,
    late.length ? `${plural(late.length, 'number')} not updated on time: ${late.slice(0, 3).map((x) => x.k.name).join(', ')}.` : 'Every number was updated on time.',
    `${plural(alerts.length, 'alert')} still open. Open the scorecard to see the rest.`,
  ].join('\n'))

  const timeline: TimelineItem[] = [
    ...al.map((a) => ({ id: `a-${a.id}`, at: String(a.raisedOn ?? ''), title: <>Alert: {a.message}</>, tone: (a.status === 'Resolved' ? 'green' : a.severity === 'Critical' || a.severity === 'High' ? 'red' : 'amber') as Tone, to: explore(a.kpi) })),
    ...by(rd, (x) => -+new Date(x.date)).slice(0, 14).map((x) => { const k = allKs.find((q) => q.id === x.kpi); return { id: `r-${x.id}`, at: String(x.date), title: <>{k?.name ?? 'Metric'} recorded at {k ? fmtK(k, +x.value) : x.value}</>, detail: x.note, who: x.by ? String(x.by).split(' ')[0] : undefined, tone: 'blue' as Tone, to: k ? explore(k.id) : undefined } }),
  ].filter((x) => x.at)

  const goalsTop = gls.filter((g) => !g.parent).map((g) => ({ g, p: goalProgress(g, allKs) }))

  return (
    <Page title="Scorecard" kicker="KPI Metrics & Tracker" toast={toast} actions={<>
      <Link to="/m/kpi/p/board" className={btn}>My dashboard</Link>
      <Link to="/m/kpi/p/tv" className={btn}>TV mode</Link>
      <Link to="/m/kpi/p/report" className={btn}>Monthly report</Link>
      {canEnter && <Button variant="primary" onClick={() => setSheet({})}>Enter numbers{dues.length ? ` (${dues.length} due)` : ''}</Button>}
    </>}>
      <Modal open={!!upd} onClose={() => setUpd(null)} title={upd ? `Update ${upd.k.name}` : ''}
        footer={<><Button onClick={() => setUpd(null)}>Cancel</Button><Button variant="primary" onClick={saveUpd}>Save number</Button></>}>
        <p className="mb-3 text-[12.5px] text-mute">Goal {upd ? fmtK(upd.k, +upd.k.target) : ''}. The trend line and status update at once, and a slip off target raises an alert for the owner.</p>
        <input autoFocus type="number" inputMode="decimal" aria-label="Latest value" className="input" value={upd?.v ?? ''} onChange={(e) => upd && setUpd({ ...upd, v: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && saveUpd()} />
        <input type="text" aria-label="Note" placeholder="Note (optional): what happened" className="input mt-2" value={upd?.note ?? ''} onChange={(e) => upd && setUpd({ ...upd, note: e.target.value })} />
      </Modal>

      <Modal open={!!sheet} onClose={() => setSheet(null)} title="Enter this period's numbers"
        footer={<><Button onClick={() => setSheet(null)}>Cancel</Button><Button variant="primary" disabled={!filled.length} onClick={saveSheet}>Save {filled.length || ''} {filled.length === 1 ? 'number' : 'numbers'}</Button></>}>
        <p className="mb-3 text-[12.5px] text-mute">{rows.length ? `${plural(rows.length, 'metric')} due today or late.` : 'Nothing is due right now.'} Leave a box empty to skip it. Calculated metrics work themselves out.{' '}
          <button className="text-accent-ink underline underline-offset-2" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show only due' : 'Show every metric'}</button></p>
        <div className="max-h-[52vh] space-y-2 overflow-y-auto pr-1">
          {rows.map(({ k, d }) => {
            const cell = sheet?.[k.id] ?? { v: '', note: '' }
            const set = (p: Partial<{ v: string; note: string }>) => setSheet({ ...(sheet ?? {}), [k.id]: { ...cell, ...p } })
            return (
              <div key={k.id} className="rounded-lg border border-line px-3 py-2">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{k.name}</p>
                    <p className="text-[11.5px] text-faint">Last {fmtK(k, +k.actual)} · goal {fmtK(k, +k.target)} · {d && d.late > 0 ? <span style={{ color: C.warn }}>{d.late} {d.late === 1 ? 'day' : 'days'} late</span> : d && d.late === 0 ? 'due today' : `due ${fmtDate(d?.due)}`}</p></div>
                  <input type="number" inputMode="decimal" aria-label={`${k.name} value`} className="input !w-28 text-right" value={cell.v} onChange={(e) => set({ v: e.target.value })} />
                </div>
                {cell.v !== '' && <input type="text" aria-label={`${k.name} note`} placeholder="Note (optional)" className="input mt-2 !py-1 text-[12.5px]" value={cell.note} onChange={(e) => set({ note: e.target.value })} />}
              </div>
            )
          })}
          {!rows.length && <Nothing>Every number is up to date.</Nothing>}
        </div>
      </Modal>

      <Modal open={digest !== null} onClose={() => setDigest(null)} title="Preview: Monday summary" footer={<Button onClick={() => setDigest(null)}>Close</Button>}>
        <p className="mb-2 text-[12.5px] text-mute">What lands on your WhatsApp or email every Monday at 9 AM. In the demo nothing is sent.</p>
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap border border-line2 bg-paper p-3 font-sans text-[13px] text-ink">{digest}</pre>
      </Modal>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <Brief kicker={mine ? 'Your numbers' : 'This period'}>
            <Hl tone="good">{ok.length} of {ks.length}</Hl> metrics are on goal.{' '}
            {atStake ? <>The misses cost about <Hl tone="bad">{moneyCompact(atStake)}</Hl> a month{top ? <>, most of it from <Hl>{top.k.name}</Hl>.</> : '.'}</> : off.length ? <><Hl tone="bad">{plural(off.length, 'metric')}</Hl> {off.length === 1 ? 'has' : 'have'} slipped off goal.</> : 'Nothing has slipped off goal.'}{' '}
            {late.length ? <><Hl tone="warn">{plural(late.length, 'number')}</Hl> {late.length === 1 ? 'is' : 'are'} late for an update.</> : null}
          </Brief>
        </div>
        {me && (
          <div className="flex overflow-hidden rounded-md border border-line2 text-[12.5px]" role="group" aria-label="Whose numbers">
            <button onClick={() => setMine(false)} className={`px-3 py-1.5 ${!mine ? 'bg-accent text-white' : 'bg-surface text-mute'}`}>Everyone</button>
            <button onClick={() => setMine(true)} className={`px-3 py-1.5 ${mine ? 'bg-accent text-white' : 'bg-surface text-mute'}`}>Mine</button>
          </div>
        )}
      </div>

      <KeyNumbers
        hero={{ label: 'Cost of the misses', value: moneyCompact(atStake), tone: atStake ? 'bad' : 'good', sub: top ? <>A month, biggest from {top.k.name}. <Link to={explore(top.k.id)} className="text-accent-ink underline-offset-2 hover:underline">See why →</Link></> : 'No miss maps to money right now' }}
        metrics={[
          { label: 'Health score', icon: 'gauge', spark: healthTrend, value: <>{health}<span className="text-[16px] text-mute"> / 100</span></>, tone: health >= 95 ? 'green' : health >= 85 ? 'amber' : 'red', sub: 'Every metric against its goal' },
          { label: 'On goal', icon: 'target', to: '/m/kpi/e/kpis', value: <>{ok.length}<span className="text-[16px] text-mute"> / {ks.length}</span></>, sub: `${risk.length} drifting · ${off.length} off` },
          { label: 'Numbers due', icon: 'clock', to: '/m/kpi?enter=1', value: dues.length, tone: late.length ? 'amber' : 'green', sub: late.length ? `${late.length} late` : 'All on time' },
          { label: 'Open alerts', icon: 'bell', to: '/m/kpi/e/kpiAlerts', value: alerts.length, tone: alerts.length ? 'amber' : 'green', sub: alerts.length ? `${al.filter((a) => a.status === 'Open').length} not yet seen` : 'All handled' },
        ]} />

      <WorkArea aside={
        <Rail alerts={alerts} timeline={timeline} title="What happened lately">
          <AskBox />
          <Panel title="Monday summary" kicker="Every week, 9 AM">
            <p className="text-[13px] text-mute">A one-minute note with the score, the misses in rupees, late numbers and who owns each one, on WhatsApp or email.</p>
            <div className="mt-3"><Button onClick={openDigest}>Preview this week's note</Button></div>
          </Panel>
          {goalsTop.length > 0 && (
            <Panel title="Company goals" kicker="Shared out to teams and people" action={more('/m/kpi/p/cascade', 'Cascade →')}>
              <ul className="space-y-2.5">{goalsTop.map(({ g, p }) => (
                <li key={g.id} className="text-[13px]"><div className="flex justify-between gap-3"><Link to="/m/kpi/p/cascade" className="truncate hover:text-accent-ink">{g.name}</Link><span className="mono" style={{ color: colOf(p.status) }}>{p.attainment}%</span></div>
                  <Bullet value={Math.min(150, p.attainment)} max={120} target={100} color={colOf(p.status)} /></li>))}</ul>
            </Panel>
          )}
          {owners.length > 0 && (
            <Panel title="Who owns the misses" kicker="Metrics off or drifting" action={more('/m/kpi/p/team', 'League table →')}>
              <BarRows rows={owners.slice(0, 6).map((x) => ({ label: refLabel('employees', x.o), value: x.bad, color: C.warn, right: <>{x.bad} of {x.n}</> }))} />
            </Panel>
          )}
        </Rail>
      }>
        {costs.length > 0 && (
          <Panel title="What the misses cost" kicker="Rupees per month, biggest first" pad={false}>
            <ul className="px-5">
              {costs.slice(0, 4).map(({ k, imp }, i, a) => (
                <Li key={k.id} last={i === a.length - 1}>
                  <div className="min-w-0 flex-1"><Link to={explore(k.id)} className="block truncate text-[14px] font-medium hover:text-accent-ink">{k.name}</Link><p className="text-[12.5px] text-mute">{fmtK(k, +k.actual)} against {fmtK(k, +k.target)} · {refLabel('employees', k.owner)}</p></div>
                  <div className="shrink-0 text-right"><p className="mono text-[14px] font-semibold" style={{ color: C.bad }}>{moneyCompact(imp.amount)}</p><p className="text-[11.5px] text-faint">{imp.text}</p></div>
                </Li>
              ))}
            </ul>
          </Panel>
        )}
        {cats.map((c) => (
          <Panel key={c} title={c} kicker="Metrics" pad={false}>
            <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Metric</th><th className="hidden md:table-cell">Trend</th><th className="hidden w-[20%] 2xl:table-cell">Against goal</th><th className="num">Actual</th><th className="hidden sm:table-cell">Next month</th><th>Status</th>{canEnter && <th />}</tr></thead><tbody>
              {by(ks.filter((k) => k.category === c), (k) => +k.attainment).map((k) => {
                const rs = readingsOf(k.id, rd), up = (+k.actual - +k.previous) * (k.direction === 'Lower' ? -1 : 1) >= 0, t = trendOf(k, rs), d = dueOf(k, rd)
                const odd = rs.length > 0 && unusual(rs).has(rs[rs.length - 1].id)
                return (
                  <tr key={k.id}>
                    <td><Link to={explore(k.id)} className="font-medium hover:text-accent-ink">{k.name}</Link>
                      <p className="text-[12px] text-faint">{refLabel('employees', k.owner)} · {k.formula ? 'Calculated' : linkedWords(k) ?? k.frequency}{d && d.late > 0 ? <span style={{ color: C.warn }}> · {d.late}d late</span> : null}{odd ? <span style={{ color: C.info }}> · check last number</span> : null}</p></td>
                    <td className="hidden md:table-cell"><Spark data={series(k.id)} w={84} color={colOf(k.status)} /></td>
                    <td className="hidden 2xl:table-cell"><Bullet value={Math.min(+k.attainment, 120)} max={120} target={100} color={colOf(k.status)} /></td>
                    <td className="num"><span className="mono">{fmtK(k, +k.actual)}</span><p className="text-[11.5px] text-faint">goal {fmtK(k, +k.target)} · <span style={{ color: up ? C.good : C.bad }}>{up ? '▲' : '▼'}</span></p></td>
                    <td className="hidden sm:table-cell">{t ? <span className="text-[12.5px]" style={{ color: t.hitsNext ? C.good : C.bad }}>{t.onGoal ? (t.hitsNext ? 'Stays on goal' : 'May slip') : t.hitsNext ? 'Back on goal' : t.monthsToGoal ? `On goal in ~${t.monthsToGoal} mo` : 'Still short'}</span> : <span className="text-faint">—</span>}</td>
                    <td><Badge value={k.status} /></td>
                    {canEnter && <td className="text-right">{isAuto(k) ? <span className="text-[11.5px] text-faint">auto</span> : <Mini onClick={() => setUpd({ k, v: String(k.actual), note: '' })}>Update</Mini>}</td>}
                  </tr>
                )
              })}
            </tbody></table></div>
          </Panel>
        ))}
        {!ks.length && <Panel><Nothing>No metrics yet. Add one from the scorecard register.</Nothing></Panel>}
        <p className="text-[12px] text-faint">Updated {fmtDate(todayISO())}. Click a metric for its full history, forecast and unusual readings.</p>
      </WorkArea>
    </Page>
  )
}

// KPI tracker: the financial year so far, month by month, with each metric rolled up the way its number works.
import { useState } from 'react'
import { useRows, Panel, Brief, Hl, Badge, Link, download, refLabel } from '@tb/core'
import { Page, Nothing, useDesk, plural, type R } from './desk'
import { explore, fmtK } from './kpi-fmt'
import { fyOf, fyWords, ytdOf, rollupOf, ROLLUPS, ROLLUP_WORDS, type Rollup } from './kpi-ytd'

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const mon = (m: string) => MON[+m.slice(5, 7) - 1]
const dot = (s: string | null) => (s === 'On Track' ? 'text-emerald-700' : s === 'At Risk' ? 'text-amber-700' : s === 'Off Track' ? 'text-red-700' : 'text-faint')

export function YtdPage() {
  const ks = useRows('kpis'), rd = useRows('kpiReadings'), ts = useRows('kpiTargets')
  const { can, put, say, toast } = useDesk()
  const now = fyOf()
  const [fy, setFy] = useState(now)
  const [cat, setCat] = useState('All')
  const cats = ['All', ...new Set(ks.map((k) => String(k.category)))]
  const rows = ks.filter((k) => cat === 'All' || k.category === cat).map((k) => ({ k, y: ytdOf(k, rd, ts, fy) }))
  const months = rows[0]?.y.months.map((m) => m.month) ?? []
  const scored = rows.filter((x) => x.y.status)
  const on = scored.filter((x) => x.y.status === 'On Track').length
  const behind = scored.filter((x) => x.y.status === 'Off Track')
  const gaps = rows.reduce((a, x) => a + x.y.missing, 0)
  const canEdit = can('kpis', 'edit')
  const setRollup = (k: R, v: Rollup) => { put('kpis', { ...k, rollup: v }, 'roll-up changed'); say(`${k.name} now rolls up as ${ROLLUP_WORDS[v].toLowerCase()}`) }
  const show = (k: R, v: number | null) => (v === null ? '—' : fmtK(k, v))

  const csv = () => {
    const esc = (v: any) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
    const head = ['Category', 'KPI', 'Owner', 'Unit', 'Rolled up as', ...months.map((m) => `${mon(m)} ${m.slice(0, 4)}`), 'Year to date', 'Goal to date', 'Attainment %', 'Status', 'Same months last year']
    const lines = [head.join(','), ...rows.map(({ k, y }) => [k.category, k.name, refLabel('employees', k.owner), k.unit, ROLLUP_WORDS[y.rollup], ...y.months.map((m) => m.actual ?? ''), y.actual ?? '', y.target ?? '', y.attainment ?? '', y.status ?? '', y.lastYear ?? ''].map(esc).join(','))]
    download(`kpi-year-to-date-${fyWords(fy).replace(/\s/g, '-')}.csv`, lines.join('\n')); say('Year to date downloaded as CSV')
  }

  return (
    <Page title="Year to date" kicker="KPI Metrics & Tracker" toast={toast} actions={<button className="btn btn-ghost" onClick={csv}>Download CSV</button>}>
      <Brief kicker={`${fyWords(fy)}, April to March`}>
        {scored.length ? <><Hl tone="good">{on} of {scored.length}</Hl> metrics are on goal for the year so far{behind.length ? <>; <Hl tone="bad">{plural(behind.length, 'metric')}</Hl> {behind.length === 1 ? 'is' : 'are'} off track</> : ''}.</> : 'No numbers entered for this year yet.'}
        {gaps > 0 && <> {plural(gaps, 'month')} {gaps === 1 ? 'has' : 'have'} no number and {gaps === 1 ? 'is' : 'are'} left out of the totals.</>}
      </Brief>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {[now, now - 1].map((y) => <button key={y} onClick={() => setFy(y)} className={`rounded-full border px-3 py-1 text-[12.5px] transition ${fy === y ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line2 hover:border-ink'}`}>{fyWords(y)}</button>)}
        <span className="mx-1 h-4 w-px bg-line2" />
        {cats.map((c) => <button key={c} onClick={() => setCat(c)} className={`rounded-full border px-3 py-1 text-[12.5px] transition ${cat === c ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line2 hover:border-ink'}`}>{c}</button>)}
      </div>
      <Panel title="Month by month" kicker="Coloured against each month's goal. Money that flows in is added up, rates are averaged, balances take the latest month." pad={false}>
        {rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-[12.5px]">
          <thead><tr className="border-b border-line text-left text-[11.5px] uppercase tracking-wide text-faint">
            <th className="px-4 py-2 font-medium">Metric</th>
            {months.map((m) => <th key={m} className="px-2 py-2 text-right font-medium">{mon(m)}</th>)}
            <th className="px-3 py-2 text-right font-medium">Year to date</th><th className="px-3 py-2 text-right font-medium">Goal</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 text-right font-medium">Last year</th>
          </tr></thead>
          <tbody>{rows.map(({ k, y }, i) => (
            <tr key={k.id} className={i < rows.length - 1 ? 'border-b border-line' : ''}>
              <td className="px-4 py-2.5"><Link to={explore(k.id)} className="font-medium hover:underline">{k.name}</Link>
                <div className="text-[11.5px] text-faint">{canEdit
                  ? <select aria-label={`How ${k.name} rolls up`} className="bg-transparent text-[11.5px] text-faint hover:text-ink" value={rollupOf(k)} onChange={(e) => setRollup(k, e.target.value as Rollup)}>{ROLLUPS.map((r) => <option key={r} value={r}>{ROLLUP_WORDS[r]}</option>)}</select>
                  : ROLLUP_WORDS[y.rollup]}</div></td>
              {y.months.map((m) => <td key={m.month} className={`mono px-2 py-2.5 text-right ${dot(m.status)}`} title={`Goal ${fmtK(k, m.target)}`}>{m.actual === null ? '·' : Number(m.actual).toLocaleString('en-IN')}</td>)}
              <td className="mono px-3 py-2.5 text-right font-medium">{show(k, y.actual)}</td>
              <td className="mono px-3 py-2.5 text-right text-mute">{show(k, y.target)}</td>
              <td className="px-3 py-2.5">{y.status ? <Badge value={y.status} /> : <span className="text-faint">No numbers</span>}</td>
              <td className="mono px-3 py-2.5 text-right text-mute">{show(k, y.lastYear)}</td>
            </tr>))}</tbody>
        </table></div> : <Nothing>No metrics yet.</Nothing>}
      </Panel>
      <p className="mt-3 text-[12px] text-faint">This month counts its latest number so far. Months with no number are left out of both the total and its goal, so a missed entry doesn't read as a zero month. Change how a metric rolls up under its name.</p>
    </Page>
  )
}

// KPI tracker planning pages: goals that cascade from company to team to person, and goals set month by month.
import { useState, type ReactNode } from 'react'
import { useRows, refLabel, Link, Badge, Panel, Brief, Hl, Bullet, C, Modal, Button, useDataVersion } from '@tb/core'
import { Page, Mini, Nothing, useDesk, plural, type R } from './desk'
import { goalProgress, addsUp, LEVELS, ym, addMonths, targetFor, hasPlan, monthActual, monthStatus } from './kpi'
import { fmtK, colOf, explore } from './kpi-pages'

const r1 = (n: number) => Math.round(n * 10) / 10
const monthLabel = (m: string) => new Date(m + '-15T12:00:00').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
const num = (v: string) => v !== '' && !isNaN(+v)

/* ───────────── Goal cascade ───────────── */

type Draft = { id?: string; parent?: R; level: string; name: string; kpi: string; owner: string; team: string; target: string }

export function CascadePage() {
  const gs = useRows('kpiGoals'), ks = useRows('kpis'), emps = useRows('employees')
  const { can, put, say, toast, user } = useDesk()
  useDataVersion()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [upd, setUpd] = useState<{ g: R; v: string } | null>(null)
  const [mine, setMine] = useState(false)
  const edit = can('kpiGoals', 'edit'), create = can('kpiGoals', 'create')
  const me = emps.find((e) => e.name === user?.name)?.id

  const kids = (id: string) => gs.filter((g) => g.parent === id)
  const tops = gs.filter((g) => !g.parent || !gs.some((p) => p.id === g.parent))
  const prog = (g: R) => goalProgress(g, ks)
  /** A money goal whose teams' goals add up to less than it: part of the goal has no owner. */
  const gapOf = (g: R) => {
    const k = ks.find((x) => x.id === g.kpi), cs = kids(g.id)
    if (!k || !addsUp(k.unit) || !cs.length) return null
    const planned = cs.reduce((a, c) => a + (+c.target || 0), 0)
    return planned < +g.target - 0.05 ? { k, gap: r1(+g.target - planned), planned: r1(planned) } : null
  }
  const owns = (g: R): boolean => g.owner === me || kids(g.id).some(owns)
  const shown = mine && me ? tops.filter(owns) : tops

  const company = tops.map((g) => ({ g, ...prog(g) }))
  const onGoal = company.filter((x) => x.status === 'On Track').length
  const gaps = gs.map((g) => ({ g, gap: gapOf(g) })).filter((x) => x.gap)
  const behind = gs.filter((g) => g.level !== 'Company').map((g) => ({ g, ...prog(g) })).sort((a, b) => a.attainment - b.attainment)[0]

  const saveDraft = () => {
    if (!draft || !draft.name.trim() || !num(draft.target) || !draft.kpi) return
    put('kpiGoals', { id: draft.id, name: draft.name.trim(), level: draft.level, parent: draft.parent?.id, kpi: draft.kpi, owner: draft.owner || undefined, team: draft.team || undefined, target: +draft.target, actual: draft.level === 'Company' ? undefined : 0 })
    say(draft.parent ? `Goal added under ${draft.parent.name}` : 'Company goal added'); setDraft(null)
  }
  const saveUpd = () => { if (!upd || !num(upd.v)) return; put('kpiGoals', { ...upd.g, actual: +upd.v }, 'updated progress'); say('Progress saved'); setUpd(null) }
  const addUnder = (p: R) => {
    const k = ks.find((x) => x.id === p.kpi), cs = kids(p.id)
    // suggest the share nobody owns yet for money goals, or the parent's own goal for rates
    const left = k && addsUp(k.unit) ? Math.max(0, r1(+p.target - cs.reduce((a, c) => a + (+c.target || 0), 0))) : +p.target
    setDraft({ parent: p, level: LEVELS[Math.min(2, LEVELS.indexOf(p.level) + 1)], name: '', kpi: p.kpi, owner: '', team: p.level === 'Team' ? p.team ?? p.name : '', target: String(left || '') })
  }

  const Row = ({ g, depth }: { g: R; depth: number }): ReactNode => {
    const { k, actual, attainment, status } = prog(g), gap = gapOf(g), cs = kids(g.id)
    const isMe = g.owner && g.owner === me
    return (
      <>
        <li className={`flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-3 pr-4 ${isMe ? 'bg-accent-soft/40' : ''}`} style={{ paddingLeft: 16 + depth * 26 }}>
          <div className="min-w-[200px] flex-1">
            <p className="font-medium">{depth ? <span className="mr-1.5 text-faint">↳</span> : null}{g.name}{isMe ? <span className="ml-1.5 text-[11.5px] text-accent-ink">you</span> : null}</p>
            <p className="text-[12px] text-faint">{g.level}{g.owner ? ` · ${refLabel('employees', g.owner)}` : ''}{g.team && g.level !== 'Team' ? ` · ${g.team}` : ''}
              {k ? <> · measured by <Link to={explore(k.id)} className="hover:text-accent-ink">{k.name}</Link></> : null}</p>
            {gap && <p className="mt-0.5 text-[12px]" style={{ color: C.warn }}>Its parts add up to {fmtK(gap.k, gap.planned)}, so {fmtK(gap.k, gap.gap)} has no owner yet.</p>}
          </div>
          <div className="hidden w-[22%] md:block"><Bullet value={Math.min(150, attainment)} max={120} target={100} color={colOf(status)} /></div>
          <p className="mono w-36 text-right text-[13px]">{k ? fmtK(k, actual) : actual} <span className="text-faint">/ {k ? fmtK(k, +g.target) : g.target}</span></p>
          <span className="w-20"><Badge value={status} /></span>
          <span className="flex w-[170px] justify-end gap-1.5">
            {edit && g.level !== 'Company' && <Mini onClick={() => setUpd({ g, v: String(actual) })}>Update</Mini>}
            {create && g.level !== 'Person' && <Mini onClick={() => addUnder(g)}>Add under</Mini>}
          </span>
        </li>
        {cs.map((c) => <Row key={c.id} g={c} depth={depth + 1} />)}
      </>
    )
  }

  return (
    <Page title="Goal cascade" kicker="KPI Metrics & Tracker" toast={toast}
      actions={<>
        {me && <button className="btn btn-ghost" onClick={() => setMine(!mine)}>{mine ? 'Show every goal' : 'Only goals I own'}</button>}
        {create && <Button variant="primary" icon="target" onClick={() => setDraft({ level: 'Company', name: '', kpi: ks[0]?.id ?? '', owner: '', team: '', target: String(ks[0]?.target ?? '') })}>Add a company goal</Button>}
      </>}>
      <Brief kicker="Company to team to person">
        <Hl tone={onGoal === company.length ? 'good' : 'warn'}>{onGoal} of {company.length}</Hl> company goals are on track.{' '}
        {gaps.length ? <>{plural(gaps.length, 'goal')} {gaps.length === 1 ? 'is' : 'are'} not fully shared out, so <Hl tone="bad">part of the target has no owner</Hl>.{' '}</> : <>Every money goal is fully shared out between teams.{' '}</>}
        {behind && behind.status !== 'On Track' ? <><Hl tone="bad">{behind.g.name}</Hl> is furthest behind at {behind.attainment}%.</> : null}
      </Brief>

      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft?.parent ? `Add a goal under ${draft.parent.name}` : 'Add a company goal'}
        footer={<><Button onClick={() => setDraft(null)}>Cancel</Button><Button variant="primary" disabled={!draft?.name.trim() || !num(draft?.target ?? '')} onClick={saveDraft}>Save goal</Button></>}>
        {draft && <div className="space-y-2.5">
          <p className="text-[12.5px] text-mute">{draft.parent ? `A ${draft.level.toLowerCase()} goal that feeds "${draft.parent.name}". ${addsUp(ks.find((k) => k.id === draft.kpi)?.unit) ? 'The amount filled in is the part of the bigger goal nobody owns yet.' : ''}` : 'A goal for the whole business, read straight from one of your metrics.'}</p>
          <label className="block text-[12.5px] font-medium">Goal<input autoFocus className="input mt-1" placeholder={draft.parent ? 'e.g. Western region sales' : 'e.g. Reach ₹150 Lakh revenue a month'} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          {!draft.parent && <label className="block text-[12.5px] font-medium">Measured by<select className="input mt-1" value={draft.kpi} onChange={(e) => setDraft({ ...draft, kpi: e.target.value, target: String(ks.find((k) => k.id === e.target.value)?.target ?? '') })}>
            {ks.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block text-[12.5px] font-medium">Owner<select className="input mt-1" value={draft.owner} onChange={(e) => setDraft({ ...draft, owner: e.target.value })}>
              <option value="">Nobody yet</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <label className="block text-[12.5px] font-medium">Goal ({ks.find((k) => k.id === draft.kpi)?.unit ?? ''})<input type="number" inputMode="decimal" className="input mt-1" value={draft.target} onChange={(e) => setDraft({ ...draft, target: e.target.value })} /></label>
          </div>
          {draft.level === 'Team' && <label className="block text-[12.5px] font-medium">Team name<input className="input mt-1" value={draft.team} onChange={(e) => setDraft({ ...draft, team: e.target.value })} /></label>}
        </div>}
      </Modal>

      <Modal open={!!upd} onClose={() => setUpd(null)} title={upd ? `Update ${upd.g.name}` : ''}
        footer={<><Button onClick={() => setUpd(null)}>Cancel</Button><Button variant="primary" onClick={saveUpd}>Save progress</Button></>}>
        <p className="mb-3 text-[12.5px] text-mute">Where this goal stands so far. The bigger goal above it reads from the company metric.</p>
        <input autoFocus type="number" inputMode="decimal" aria-label="So far" className="input" value={upd?.v ?? ''} onChange={(e) => upd && setUpd({ ...upd, v: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && saveUpd()} />
      </Modal>

      <div className="space-y-5">
        {shown.map((g) => (
          <Panel key={g.id} title={g.name} kicker={(() => { const p = prog(g); return `${p.attainment}% of goal · ${plural(gs.filter((x) => x !== g && x.kpi === g.kpi).length, 'team or personal goal')}` })()} pad={false}>
            <ul><Row g={g} depth={0} /></ul>
          </Panel>
        ))}
        {!shown.length && <Panel><Nothing>{mine ? 'You own no goals yet.' : 'No goals yet. Add a company goal, then share it out between teams and people.'}</Nothing></Panel>}
      </div>
      <p className="mt-3 text-[12px] text-faint">Company goals read their number from the metric itself. Team and personal goals are updated by their owners, so everyone sees how their share feeds the company number.</p>
    </Page>
  )
}

/* ───────────── Goals by month ───────────── */

export function TargetsPage() {
  const ks = useRows('kpis'), rd = useRows('kpiReadings'), ts = useRows('kpiTargets')
  const { can, put, say, toast } = useDesk()
  useDataVersion()
  const now = ym(), months = [-3, -2, -1, 0, 1, 2].map((o) => addMonths(now, o))
  const [cell, setCell] = useState<{ k: R; m: string; v: string } | null>(null)
  const [plan, setPlan] = useState<{ k: R; step: string } | null>(null)
  const edit = can('kpiTargets', 'create') && can('kpis', 'edit')

  const past = months.filter((m) => m < now)
  const scored = ks.flatMap((k) => past.map((m) => { const a = monthActual(k, m, rd); return a === null ? null : monthStatus(k, a, targetFor(k, m, ts)) })).filter(Boolean) as string[]
  const hit = scored.filter((s) => s === 'On Track').length
  const nextM = addMonths(now, 1), unplanned = ks.filter((k) => !hasPlan(k, nextM, ts))

  const setTarget = (k: R, m: string, v: number) => {
    const old = ts.find((x) => x.kpi === k.id && x.month === m)
    if (m === now) put('kpis', { ...k, target: v }, 'changed the goal')
    put('kpiTargets', { ...(old ?? {}), kpi: k.id, month: m, target: v }, old ? 'changed the goal' : 'set a goal')
  }
  const saveCell = () => { if (!cell || !num(cell.v)) return; setTarget(cell.k, cell.m, +cell.v); say(`Goal for ${monthLabel(cell.m)} saved`); setCell(null) }
  const planned = (k: R, step: number) => [1, 2, 3].map((i) => ({ m: addMonths(now, i), v: r1(+k.target * (1 + (k.direction === 'Lower' ? -1 : 1) * (step / 100) * i)) }))
  const savePlan = () => { if (!plan || !num(plan.step)) return; planned(plan.k, +plan.step).forEach((p) => setTarget(plan.k, p.m, p.v)); say(`Next three months planned for ${plan.k.name}`); setPlan(null) }

  const cats = [...new Set(ks.map((k) => k.category))]
  return (
    <Page title="Goals by month" kicker="KPI Metrics & Tracker" toast={toast}>
      <Brief kicker="Targets by period">
        Over the last three months, <Hl tone={hit / (scored.length || 1) >= 0.7 ? 'good' : 'warn'}>{hit} of {scored.length}</Hl> monthly goals were met.{' '}
        {unplanned.length ? <><Hl tone="warn">{plural(unplanned.length, 'metric')}</Hl> {unplanned.length === 1 ? 'has' : 'have'} no goal planned for {monthLabel(nextM)} yet, so {unplanned.length === 1 ? 'it carries' : 'they carry'} this month's goal forward.</> : <>Every metric has a goal planned for {monthLabel(nextM)}.</>}
      </Brief>

      <Modal open={!!cell} onClose={() => setCell(null)} title={cell ? `${cell.k.name}: goal for ${monthLabel(cell.m)}` : ''}
        footer={<><Button onClick={() => setCell(null)}>Cancel</Button><Button variant="primary" onClick={saveCell}>Save goal</Button></>}>
        {cell && <p className="mb-3 text-[12.5px] text-mute">{cell.m === now ? 'This becomes the metric\'s goal now, and its status and alerts follow it.' : cell.m < now ? 'Changing a past goal re-scores that month.' : 'This month\'s goal takes over when the month starts.'} {cell.k.direction === 'Lower' ? 'Lower is better for this metric.' : ''}</p>}
        <input autoFocus type="number" inputMode="decimal" aria-label="Goal" className="input" value={cell?.v ?? ''} onChange={(e) => cell && setCell({ ...cell, v: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && saveCell()} />
      </Modal>

      <Modal open={!!plan} onClose={() => setPlan(null)} title={plan ? `Plan ${plan.k.name} ahead` : ''}
        footer={<><Button onClick={() => setPlan(null)}>Cancel</Button><Button variant="primary" onClick={savePlan}>Save three months</Button></>}>
        {plan && <>
          <p className="mb-3 text-[12.5px] text-mute">Step the goal {plan.k.direction === 'Lower' ? 'down' : 'up'} by a share of this month's goal ({fmtK(plan.k, +plan.k.target)}) each month. Use 0 to keep it flat.</p>
          <label className="block text-[12.5px] font-medium">Change each month (%)<input autoFocus type="number" inputMode="decimal" className="input mt-1" value={plan.step} onChange={(e) => setPlan({ ...plan, step: e.target.value })} /></label>
          {num(plan.step) && <ul className="mt-3 space-y-1 text-[13px]">{planned(plan.k, +plan.step).map((p) => <li key={p.m} className="flex justify-between"><span>{monthLabel(p.m)}</span><span className="mono">{fmtK(plan.k, p.v)}</span></li>)}</ul>}
        </>}
      </Modal>

      <div className="mb-3 flex flex-wrap gap-4 text-[12px] text-mute">
        {[['On Track', 'met the goal'], ['At Risk', 'close'], ['Off Track', 'missed']].map(([s, t]) => <span key={s} className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: colOf(s) }} />{t}</span>)}
        <span>Grey months are planned goals still to come.{edit ? ' Click a month to change its goal.' : ''}</span>
      </div>

      <div className="space-y-5">
        {cats.map((c) => (
          <Panel key={c} title={c} pad={false}>
            <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Metric</th>
              {months.map((m) => <th key={m} className={`num ${m === now ? 'text-accent-ink' : ''}`}>{m === now ? 'This month' : monthLabel(m)}</th>)}
              {edit && <th />}</tr></thead><tbody>
              {ks.filter((k) => k.category === c).map((k) => (
                <tr key={k.id}>
                  <td><Link to={explore(k.id)} className="font-medium hover:text-accent-ink">{k.name}</Link><p className="text-[11.5px] text-faint">{k.unit}{k.direction === 'Lower' ? ' · lower is better' : ''}</p></td>
                  {months.map((m) => {
                    const t = targetFor(k, m, ts), a = m === now ? +k.actual : m < now ? monthActual(k, m, rd) : null
                    const s = a === null ? null : monthStatus(k, a, t), set = hasPlan(k, m, ts)
                    const body = (
                      <span className="block rounded-md px-2 py-1" style={{ background: s ? colOf(s) + '1f' : undefined }}>
                        {a !== null ? <span className="mono block text-[13px]" style={{ color: s ? colOf(s) : undefined }}>{r1(a)}</span> : null}
                        <span className={`mono block text-[11.5px] ${a === null ? 'text-mute' : 'text-faint'}`}>{a !== null ? 'goal ' : ''}{set ? r1(t) : <span title="No goal planned: this month's goal carries forward">{r1(t)}*</span>}</span>
                      </span>
                    )
                    return <td key={m} className="num">{edit ? <button className="w-full text-right hover:opacity-80" title={`Set the goal for ${monthLabel(m)}`} onClick={() => setCell({ k, m, v: String(t) })}>{body}</button> : body}</td>
                  })}
                  {edit && <td className="num"><Mini onClick={() => setPlan({ k, step: k.category === 'Sales' ? '2.5' : '1' })}>Plan ahead</Mini></td>}
                </tr>
              ))}
            </tbody></table></div>
          </Panel>
        ))}
      </div>
      <p className="mt-3 text-[12px] text-faint">* No goal planned for that month, so this month's goal is shown. A past month is scored on its last reading against that month's goal.</p>
    </Page>
  )
}

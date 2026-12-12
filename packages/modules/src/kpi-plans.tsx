// KPI tracker: action plans on metrics that slip, and quarterly objectives with key results.
import { useState } from 'react'
import { useRows, Panel, Brief, Hl, Badge, Modal, Button, Link, refLabel, todayISO, fmtDate } from '@tb/core'
import { Page, Mini, Nothing, useDesk, plural, by, type R } from './desk'
import { explore, fmtK } from './kpi-fmt'
import { needsPlan, lateBy, actionsOf, quarterOf, quarterWords, nextQuarters, elapsed, krProgress, krCurrent, objectiveProgress } from './kpi-okr'

const inDays = (n: number) => { const d = new Date(todayISO() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const Bar = ({ v, tone }: { v: number; tone?: string }) => (
  <div className="h-1.5 w-full overflow-hidden rounded-full bg-line"><div className={`h-full rounded-full ${tone === 'Off Track' ? 'bg-red-700' : tone === 'At Risk' ? 'bg-amber-600' : 'bg-accent'}`} style={{ width: `${Math.max(0, Math.min(100, v))}%` }} /></div>
)
const num = (v: string) => v !== '' && !isNaN(+v)

/* ───────────── Add an action (shared by the metric page and the action plans page) ───────────── */

type ActDraft = { kpi: R; title: string; owner: string; dueDate: string }
function ActionModal({ draft, setDraft, onSaved }: { draft: ActDraft | null; setDraft: (d: ActDraft | null) => void; onSaved: (t: string) => void }) {
  const emps = useRows('employees')
  const { put } = useDesk()
  const ok = !!draft && !!draft.title.trim() && !!draft.owner && !!draft.dueDate
  const save = () => { if (!draft || !ok) return; put('kpiActions', { kpi: draft.kpi.id, title: draft.title.trim(), owner: draft.owner, dueDate: draft.dueDate, status: 'Open' }); onSaved(`Action added to ${draft.kpi.name}`); setDraft(null) }
  return (
    <Modal open={!!draft} onClose={() => setDraft(null)} title={draft ? `Action for ${draft.kpi.name}` : ''}
      footer={<><Button onClick={() => setDraft(null)}>Cancel</Button><Button variant="primary" disabled={!ok} onClick={save}>Add action</Button></>}>
      {draft && <div className="space-y-2.5">
        <p className="text-[12.5px] text-mute">It reads {fmtK(draft.kpi, +draft.kpi.actual)} against a goal of {fmtK(draft.kpi, +draft.kpi.target)}. One clear step with an owner and a date.</p>
        <label className="block text-[12.5px] font-medium">What will be done<input autoFocus className="input mt-1" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="e.g. Call the 15 largest overdue accounts" /></label>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block text-[12.5px] font-medium">Owner<select className="input mt-1" value={draft.owner} onChange={(e) => setDraft({ ...draft, owner: e.target.value })}>
            <option value="">Pick someone</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <label className="block text-[12.5px] font-medium">Due<input type="date" className="input mt-1" value={draft.dueDate} onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })} /></label>
        </div>
      </div>}
    </Modal>
  )
}
export const newAction = (k: R): ActDraft => ({ kpi: k, title: '', owner: k.owner ?? '', dueDate: inDays(7) })

function ActionRow({ a, last, showKpi }: { a: R; last?: boolean; showKpi?: boolean }) {
  const ks = useRows('kpis')
  const { can, put, say } = useDesk()
  const late = lateBy(a), k = ks.find((x) => x.id === a.kpi)
  return (
    <li className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-3 ${last ? '' : 'border-b border-line'}`}>
      <div className="min-w-[200px] flex-1">
        <p className={`text-[13px] font-medium ${a.status !== 'Open' ? 'text-mute line-through decoration-line2' : ''}`}>{a.title}</p>
        <p className="text-[12px] text-faint">{showKpi && k ? <><Link to={explore(k.id)} className="hover:underline">{k.name}</Link> · </> : null}{refLabel('employees', a.owner)} · {a.status === 'Done' ? `done ${fmtDate(a.doneOn ?? a.dueDate)}` : a.status === 'Dropped' ? 'dropped' : `due ${fmtDate(a.dueDate)}`}{a.result ? ` · ${a.result}` : ''}</p>
      </div>
      {late > 0 && <Badge value={`${late}d late`} tone="red" />}
      {a.status === 'Open' && can('kpiActions', 'edit') && <span className="flex gap-1.5">
        <Mini tone="go" onClick={() => { put('kpiActions', { ...a, status: 'Done', doneOn: todayISO() }); say('Action marked done') }}>Done</Mini>
        <Mini tone="no" onClick={() => { put('kpiActions', { ...a, status: 'Dropped' }); say('Action dropped') }}>Drop</Mini>
      </span>}
    </li>
  )
}

/** On a metric's deep dive: what is being done about it. */
export function ActionPanel({ k, onSaved }: { k: R; onSaved: (t: string) => void }) {
  const acts = useRows('kpiActions')
  const { can } = useDesk()
  const [draft, setDraft] = useState<ActDraft | null>(null)
  const mine = actionsOf(k.id, acts).filter((a) => a.status === 'Open' || String(a.doneOn ?? '') >= inDays(-30)).slice(0, 5)
  const missing = needsPlan(k, acts), canAdd = can('kpiActions', 'create')
  return (
    <Panel title="Action plan" kicker={missing ? 'Off track, no plan yet' : `${plural(mine.filter((a) => a.status === 'Open').length, 'open action')}`}
      action={canAdd ? <Mini tone="go" onClick={() => setDraft(newAction(k))}>Add action</Mini> : undefined}>
      <ActionModal draft={draft} setDraft={setDraft} onSaved={onSaved} />
      {missing && <p className="mb-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-800">This metric is off track and nobody has a step to fix it. Add one action with an owner and a date.</p>}
      {mine.length ? <ul>{mine.map((a, i) => <ActionRow key={a.id} a={a} last={i === mine.length - 1} />)}</ul> : !missing && <p className="text-[13px] text-mute">No actions. Add one when the number slips.</p>}
    </Panel>
  )
}

/* ───────────── Action plans page ───────────── */

export function ActionsPage() {
  const ks = useRows('kpis'), acts = useRows('kpiActions')
  const { can, say, toast } = useDesk()
  const [draft, setDraft] = useState<ActDraft | null>(null)
  const gaps = by(ks.filter((k) => needsPlan(k, acts)), (k) => +k.attainment)
  const open = acts.filter((a) => a.status === 'Open').sort((a, b) => String(a.dueDate ?? '9999').localeCompare(String(b.dueDate ?? '9999')))
  const late = open.filter((a) => lateBy(a) > 0)
  const done = by(acts.filter((a) => a.status === 'Done' && String(a.doneOn ?? '') >= inDays(-30)), (a) => -+new Date(a.doneOn ?? 0))
  const canAdd = can('kpiActions', 'create')
  return (
    <Page title="Action plans" kicker="KPI Metrics & Tracker" toast={toast}>
      <ActionModal draft={draft} setDraft={setDraft} onSaved={say} />
      <Brief kicker="What is being done about each miss">
        {gaps.length ? <><Hl tone="bad">{plural(gaps.length, 'off-track metric')}</Hl> {gaps.length === 1 ? 'has' : 'have'} no plan yet. </> : <>Every off-track metric has a plan. </>}
        <Hl tone="accent">{plural(open.length, 'action')}</Hl> open{late.length ? <>, <Hl tone="warn">{late.length} late</Hl></> : ''}.
      </Brief>

      {gaps.length > 0 && <Panel title="Off track with no plan" kicker="Furthest from goal first" pad={false} className="mb-5">
        <ul>{gaps.map((k, i) => (
          <li key={k.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 ${i < gaps.length - 1 ? 'border-b border-line' : ''}`}>
            <div className="min-w-[200px] flex-1"><Link to={explore(k.id)} className="font-medium hover:underline">{k.name}</Link><p className="text-[12.5px] text-mute">{fmtK(k, +k.actual)} against {fmtK(k, +k.target)} · {refLabel('employees', k.owner)}</p></div>
            <Badge value={k.status} />
            {canAdd && <Mini tone="go" onClick={() => setDraft(newAction(k))}>Add a plan</Mini>}
          </li>))}</ul>
      </Panel>}

      <Panel title="Open actions" kicker="Soonest due first" className="mb-5">
        {open.length ? <ul>{open.map((a, i) => <ActionRow key={a.id} a={a} showKpi last={i === open.length - 1} />)}</ul> : <Nothing>No open actions.</Nothing>}
      </Panel>
      {done.length > 0 && <Panel title="Done in the last 30 days" kicker="And what changed">
        <ul>{done.map((a, i) => <ActionRow key={a.id} a={a} showKpi last={i === done.length - 1} />)}</ul>
      </Panel>}
    </Page>
  )
}

/* ───────────── Objectives and key results ───────────── */

type ObjDraft = { id?: string; name: string; owner: string; quarter: string; why: string }
type KrDraft = { objective: R; name: string; kpi: string; start: string; target: string; current: string; unit: string; owner: string }

export function OkrPage() {
  const os = useRows('kpiObjectives'), krs = useRows('kpiKeyResults'), ks = useRows('kpis'), emps = useRows('employees')
  const { can, put, say, toast } = useDesk()
  const quarters = [...new Set([...nextQuarters(2), ...os.map((o) => String(o.quarter))])].filter(Boolean).sort()
  const [q, setQ] = useState(quarterOf())
  const [obj, setObj] = useState<ObjDraft | null>(null)
  const [kr, setKr] = useState<KrDraft | null>(null)
  const [upd, setUpd] = useState<{ kr: R; v: string } | null>(null)
  const list = os.filter((o) => o.quarter === q).map((o) => ({ o, ...objectiveProgress(o, krs, ks) }))
  const avg = list.length ? Math.round(list.reduce((a, x) => a + x.progress, 0) / list.length) : 0
  const behind = list.filter((x) => x.status === 'Off Track' || x.status === 'At Risk').length
  const canObj = can('kpiObjectives', 'create'), canKr = can('kpiKeyResults', 'create'), canEditKr = can('kpiKeyResults', 'edit')

  const saveObj = () => { if (!obj?.name.trim()) return; put('kpiObjectives', { name: obj.name.trim(), owner: obj.owner || undefined, quarter: obj.quarter, why: obj.why.trim() || undefined }); say('Objective added'); setObj(null) }
  const krOk = !!kr && !!kr.name.trim() && num(kr.start) && num(kr.target) && (!!kr.kpi || kr.current === '' || num(kr.current))
  const saveKr = () => {
    if (!kr || !krOk) return
    put('kpiKeyResults', { objective: kr.objective.id, name: kr.name.trim(), kpi: kr.kpi || undefined, start: +kr.start, target: +kr.target, current: kr.kpi ? undefined : kr.current === '' ? +kr.start : +kr.current, unit: kr.unit || undefined, owner: kr.owner || undefined })
    say('Key result added'); setKr(null)
  }
  const pickKpi = (id: string) => { if (!kr) return; const k = ks.find((x) => x.id === id); setKr({ ...kr, kpi: id, start: k ? String(k.actual) : kr.start, target: k ? String(k.target) : kr.target, unit: k ? String(k.unit ?? '') : kr.unit, name: kr.name || (k ? `${k.name} to ${fmtK(k, +k.target)}` : '') }) }

  return (
    <Page title="Objectives and key results" kicker="KPI Metrics & Tracker" toast={toast}
      actions={canObj ? <button className="btn btn-primary" onClick={() => setObj({ name: '', owner: '', quarter: q, why: '' })}>Add objective</button> : undefined}>
      <Brief kicker={quarterWords(q)}>
        {list.length ? <><Hl tone="accent">{plural(list.length, 'objective')}</Hl>, {avg}% of the way with {elapsed(q)}% of the quarter gone{behind ? <>; <Hl tone="warn">{behind} behind pace</Hl></> : ''}. Key results linked to a metric move by themselves.</> : 'No objectives for this quarter yet. Set two or three, each with a few numbers that show it was met.'}
      </Brief>
      <div className="mb-4 flex flex-wrap gap-2">{quarters.map((x) => (
        <button key={x} onClick={() => setQ(x)} className={`rounded-full border px-3 py-1 text-[12.5px] transition ${q === x ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line2 hover:border-ink'}`}>{quarterWords(x)}</button>))}</div>

      <Modal open={!!obj} onClose={() => setObj(null)} title="New objective"
        footer={<><Button onClick={() => setObj(null)}>Cancel</Button><Button variant="primary" disabled={!obj?.name.trim()} onClick={saveObj}>Add objective</Button></>}>
        {obj && <div className="space-y-2.5">
          <label className="block text-[12.5px] font-medium">What do you want to achieve<input autoFocus className="input mt-1" value={obj.name} onChange={(e) => setObj({ ...obj, name: e.target.value })} placeholder="e.g. Get paid faster" /></label>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block text-[12.5px] font-medium">Quarter<select className="input mt-1" value={obj.quarter} onChange={(e) => setObj({ ...obj, quarter: e.target.value })}>{nextQuarters(3).map((x) => <option key={x} value={x}>{quarterWords(x)}</option>)}</select></label>
            <label className="block text-[12.5px] font-medium">Owner<select className="input mt-1" value={obj.owner} onChange={(e) => setObj({ ...obj, owner: e.target.value })}><option value="">Nobody yet</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          </div>
          <label className="block text-[12.5px] font-medium">Why it matters (optional)<input className="input mt-1" value={obj.why} onChange={(e) => setObj({ ...obj, why: e.target.value })} /></label>
        </div>}
      </Modal>

      <Modal open={!!kr} onClose={() => setKr(null)} title={kr ? `Key result for ${kr.objective.name}` : ''}
        footer={<><Button onClick={() => setKr(null)}>Cancel</Button><Button variant="primary" disabled={!krOk} onClick={saveKr}>Add key result</Button></>}>
        {kr && <div className="space-y-2.5">
          <label className="block text-[12.5px] font-medium">Moves with a metric (optional)<select className="input mt-1" value={kr.kpi} onChange={(e) => pickKpi(e.target.value)}><option value="">No, we'll update it</option>{ks.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
          <label className="block text-[12.5px] font-medium">Key result<input className="input mt-1" value={kr.name} onChange={(e) => setKr({ ...kr, name: e.target.value })} placeholder="e.g. Sign 25 new dealers" /></label>
          <div className="grid grid-cols-3 gap-2.5">
            <label className="block text-[12.5px] font-medium">Start<input type="number" inputMode="decimal" className="input mt-1" value={kr.start} onChange={(e) => setKr({ ...kr, start: e.target.value })} /></label>
            <label className="block text-[12.5px] font-medium">Target<input type="number" inputMode="decimal" className="input mt-1" value={kr.target} onChange={(e) => setKr({ ...kr, target: e.target.value })} /></label>
            {!kr.kpi && <label className="block text-[12.5px] font-medium">Now<input type="number" inputMode="decimal" className="input mt-1" value={kr.current} onChange={(e) => setKr({ ...kr, current: e.target.value })} placeholder={kr.start} /></label>}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block text-[12.5px] font-medium">Unit<input className="input mt-1" value={kr.unit} onChange={(e) => setKr({ ...kr, unit: e.target.value })} placeholder="e.g. dealers, %, ₹ Lakh" /></label>
            <label className="block text-[12.5px] font-medium">Owner<select className="input mt-1" value={kr.owner} onChange={(e) => setKr({ ...kr, owner: e.target.value })}><option value="">Nobody yet</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          </div>
          <p className="text-[12px] text-faint">A target below the start counts down, as in cutting downtime from 7% to 4%.</p>
        </div>}
      </Modal>

      <Modal open={!!upd} onClose={() => setUpd(null)} title={upd ? `Update ${upd.kr.name}` : ''}
        footer={<><Button onClick={() => setUpd(null)}>Cancel</Button><Button variant="primary" disabled={!upd || !num(upd.v)} onClick={() => { if (!upd || !num(upd.v)) return; put('kpiKeyResults', { ...upd.kr, current: +upd.v }); say('Key result updated'); setUpd(null) }}>Save</Button></>}>
        {upd && <label className="block text-[12.5px] font-medium">Where it stands now{upd.kr.unit ? ` (${upd.kr.unit})` : ''}<input autoFocus type="number" inputMode="decimal" className="input mt-1" value={upd.v} onChange={(e) => setUpd({ ...upd, v: e.target.value })} /></label>}
      </Modal>

      <div className="space-y-5">
        {list.map(({ o, krs: mine, progress, status }) => (
          <Panel key={o.id} title={o.name} kicker={`${refLabel('employees', o.owner)}${o.why ? ` · ${o.why}` : ''}`}
            action={<span className="flex items-center gap-2"><span className="mono text-[13px]">{progress}%</span><Badge value={status} /></span>}>
            <Bar v={progress} tone={status} />
            {mine.length ? <ul className="mt-3">{mine.map((x, i) => {
              const p = krProgress(x, ks), k = x.kpi ? ks.find((y) => y.id === x.kpi) : undefined, cur = krCurrent(x, ks)
              const show = (v: number) => (k ? fmtK(k, v) : `${Number(v).toLocaleString('en-IN')}${x.unit ? (x.unit === '%' ? '%' : ` ${x.unit}`) : ''}`)
              return (
                <li key={x.id} className={`grid grid-cols-[minmax(0,1fr)_120px_auto] items-center gap-x-4 gap-y-1 py-2.5 ${i < mine.length - 1 ? 'border-b border-line' : ''}`}>
                  <div className="min-w-0"><p className="text-[13px] font-medium">{x.name}</p>
                    <p className="text-[12px] text-faint">{show(+x.start)} → {show(+x.target)} · now {show(cur)}{k ? <> · moves with <Link to={explore(k.id)} className="hover:underline">{k.name}</Link></> : ''}{x.owner ? ` · ${refLabel('employees', x.owner)}` : ''}</p></div>
                  <div className="flex items-center gap-2"><Bar v={p} tone={p >= 100 ? 'Done' : undefined} /><span className="mono w-9 text-right text-[12px]">{p}%</span></div>
                  <span className="w-16 text-right">{!k && canEditKr && <Mini onClick={() => setUpd({ kr: x, v: String(cur) })}>Update</Mini>}</span>
                </li>)
            })}</ul> : <p className="mt-3 text-[13px] text-mute">No key results yet. Add two to four numbers that would prove this was met.</p>}
            {canKr && <button className="mt-2 text-[12.5px] text-accent-ink hover:underline" onClick={() => setKr({ objective: o, name: '', kpi: '', start: '', target: '', current: '', unit: '', owner: o.owner ?? '' })}>+ Add a key result</button>}
          </Panel>
        ))}
        {!list.length && <Panel><Nothing>No objectives for {quarterWords(q)}.</Nothing></Panel>}
      </div>
    </Page>
  )
}

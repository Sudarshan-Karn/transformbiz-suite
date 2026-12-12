import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, Copy, CornerDownRight, Play, Plus, Save, Trash2, CheckCircle2, Loader2, XCircle, MinusCircle, AlertTriangle, Sparkles, History, Webhook, CalendarClock, Search } from 'lucide-react'
import { Badge, Button, PageHeader, saveRow, useAuth, useRows, getEntity, permsFor, cn, fmtDate, refLabel, Link } from '@tb/core'
import {
  PRESET, ACTION_GROUPS, STEP_STYLE, PLACEHOLDERS, TRIGGER_GROUPS, appOfAction, appOfTrigger, appOn, RECIPES, AREAS, takesText, triggerKind, newStepId, parseSteps, parseVersions, sampleFor, simulate, verdictOf, canSkip, describeToSteps, diffSteps, exportWorkflow, importWorkflow,
  type Step, type StepType, type Outcome, type Recipe, type Version,
} from './workflow-data'
import { ScheduleEditor } from './workflow-schedule'

const ent = () => getEntity('workflows')!
const VERDICT: Record<string, { text: string; cls: string }> = {
  ok: { text: 'Goes through', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  branch: { text: 'Takes the “if no” path', cls: 'bg-sky-50 text-sky-800 ring-sky-200' },
  stop: { text: 'Stopped by a condition', cls: 'bg-amber-50 text-amber-900 ring-amber-200' },
  warn: { text: 'Goes through, one step skipped', cls: 'bg-orange-50 text-orange-900 ring-orange-200' },
  fail: { text: 'Would fail', cls: 'bg-red-50 text-red-800 ring-red-200' },
}

/** Make a draft workflow from a recipe and return its id. */
export function draftFromRecipe(r: Recipe, user: string) {
  const v: Version = { at: new Date().toISOString(), by: user, note: 'Created from the recipe', trigger: r.trigger, stepsJson: JSON.stringify(r.steps) }
  return saveRow(ent(), { name: r.name, trigger: r.trigger, owner: 'employees-1', runs: 0, successRate: 0, hoursSaved: r.saves, status: 'Draft', autoRetry: true, notifyOnFail: 'Bell only', stepsJson: JSON.stringify(r.steps), versionsJson: JSON.stringify([v]) }, user, 'created from a recipe').id as string
}

/** Swap a step anywhere in the tree (top level or inside an "if no" path). */
const mapSteps = (list: Step[], f: (s: Step) => Step | null): Step[] => list.flatMap((s) => { const n = f(s); return n ? [{ ...n, ...(n.otherwise ? { otherwise: mapSteps(n.otherwise, f) } : {}) }] : [] })

function OutcomeNote({ o }: { o?: Outcome }) {
  if (!o || o.state === 'skip') return null
  return <p className={cn('mt-2 rounded-md px-2.5 py-1.5 text-[12.5px] leading-snug', o.state === 'ok' ? 'bg-emerald-50 text-emerald-900' : o.state === 'branch' ? 'bg-sky-50 text-sky-900' : o.state === 'stop' ? 'bg-amber-50 text-amber-900' : o.state === 'warn' ? 'bg-orange-50 text-orange-900' : 'bg-red-50 text-red-900')}>{o.text}{o.fix && <span className="mt-0.5 block font-medium">Fix: {o.fix}</span>}</p>
}
function StateIcon({ o, busy }: { o?: Outcome; busy?: boolean }) {
  if (busy) return <Loader2 size={18} className="shrink-0 animate-spin text-accent" />
  if (!o) return null
  if (o.state === 'ok') return <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />
  if (o.state === 'branch') return <CornerDownRight size={18} className="shrink-0 text-sky-600" />
  if (o.state === 'fail') return <XCircle size={18} className="shrink-0 text-red-600" />
  if (o.state === 'stop') return <MinusCircle size={18} className="shrink-0 text-amber-600" />
  if (o.state === 'warn') return <AlertTriangle size={18} className="shrink-0 text-orange-600" />
  return null
}

/** The workflow a "Run another workflow" step hands the record to: any saved workflow except drafts. */
function RunPicker({ s, editable, onChange }: { s: Step; editable: boolean; onChange: (patch: Partial<Step>) => void }) {
  const names = useRows('workflows').filter((w) => w.status !== 'Draft').map((w) => String(w.name))
  return (
    <select aria-label="Workflow to run" disabled={!editable} className="input mt-1.5 !py-1.5 text-[13px]" value={s.detail} onChange={(e) => onChange({ detail: e.target.value })}>
      {!names.includes(s.detail) && <option value={s.detail}>{s.detail} (not found)</option>}
      {names.map((n) => <option key={n}>{n}</option>)}
    </select>
  )
}

/** Label picker, detail box and the {placeholder} chips for one step. */
function StepFields({ s, n, editable, onChange }: { s: Step; n: string; editable: boolean; onChange: (patch: Partial<Step>) => void }) {
  const St = STEP_STYLE[s.type]
  return (
    <>
      <select aria-label={`${n} type`} disabled={!editable} className="mt-0.5 w-full bg-transparent text-sm font-semibold outline-none" value={s.label}
        onChange={(e) => { const p = PRESET[s.type].find((x) => x.label === e.target.value); onChange({ label: e.target.value, detail: p?.detail ?? s.detail }) }}>
        {s.type === 'action' ? ACTION_GROUPS.map((g) => <optgroup key={g.app} label={g.app}>{g.items.map((x) => <option key={x.label}>{x.label}</option>)}</optgroup>)
          : [...new Set(PRESET[s.type].map((p) => p.label))].map((l) => <option key={l}>{l}</option>)}
        {!PRESET[s.type].some((p) => p.label === s.label) && <option>{s.label}</option>}
      </select>
      {s.type === 'action' && appOfAction(s.label) && !appOn(appOfAction(s.label)!) && <p className="mt-1 text-[12px] font-medium text-red-700">{appOfAction(s.label)} isn’t connected, so this step would fail. <Link to={`/m/workflow/p/apps?app=${encodeURIComponent(appOfAction(s.label)!)}`} className="underline">Connect it</Link></p>}
      {s.label === 'Run another workflow' ? <RunPicker s={s} editable={editable} onChange={onChange} /> : takesText(s) ? <textarea disabled={!editable} aria-label={`${n} message`} rows={2} className="input mt-1.5 !py-1.5 text-[13px] leading-snug" value={s.detail} placeholder={St.hint} onChange={(e) => onChange({ detail: e.target.value })} />
        : <input disabled={!editable} aria-label={`${n} detail`} className="input mt-1.5 !py-1.5 text-[13px]" value={s.detail} placeholder={St.hint} onChange={(e) => onChange({ detail: e.target.value })} />}
      {canSkip(s) && <label className="mt-1.5 flex items-center gap-1.5 text-[12px] text-mute">If this step fails:
        <select aria-label={`${n} if it fails`} disabled={!editable} value={s.onFail ?? 'stop'} onChange={(e) => onChange({ onFail: e.target.value === 'skip' ? 'skip' : undefined })} className={cn('rounded border border-line2 bg-paper px-1 py-0.5 text-[12px]', s.onFail && 'font-semibold text-orange-800')}>
          <option value="stop">stop the workflow</option><option value="skip">skip it and carry on</option>
        </select></label>}
      {takesText(s) && editable && <div className="mt-1.5 flex flex-wrap items-center gap-1"><span className="text-[11px] text-faint">Insert:</span>{PLACEHOLDERS.map((p) => <button key={p.tag} type="button" title={p.label} onClick={() => onChange({ detail: `${s.detail}${s.detail.endsWith(' ') || !s.detail ? '' : ' '}${p.tag}` })} className="rounded border border-line2 bg-paper px-1.5 py-0.5 font-mono text-[11px] text-mute hover:border-accent hover:text-accent-ink">{p.tag}</button>)}</div>}
    </>
  )
}

export function Builder() {
  const rows = useRows('workflows'); const runs = useRows('runs'); const { user, can } = useAuth()
  const [params] = useSearchParams(); const nav = useNavigate()
  const [sel, setSel] = useState(params.get('wf') ?? rows[0]?.id)
  const wf = rows.find((r) => r.id === sel) ?? rows[0]
  const [steps, setSteps] = useState<Step[] | null>(null)
  const [trigger, setTrigger] = useState<string | null>(null)
  const [name, setName] = useState<string | null>(null)
  const [sample, setSample] = useState(0)
  const [result, setResult] = useState<Outcome[] | null>(null)
  const [matrix, setMatrix] = useState<string[] | null>(null)
  const [running, setRunning] = useState(-1)
  const [note, setNote] = useState('')
  const [describe, setDescribe] = useState(''); const [showDescribe, setShowDescribe] = useState(false)
  const editable = !!user && !!wf && permsFor(ent(), user.role).includes('edit')
  const canCreate = !!user && permsFor(ent(), user.role).includes('create')
  const saved = parseSteps(wf?.stepsJson)
  const cur: Step[] = steps ?? saved
  const trg: string = trigger ?? wf?.trigger
  const title: string = name ?? wf?.name ?? ''
  const dirty = steps !== null || trigger !== null || name !== null
  const samples = sampleFor(trg)
  const si = Math.min(sample, samples.length - 1)
  const versions = useMemo(() => parseVersions(wf?.versionsJson), [wf?.versionsJson])
  const myRuns = runs.filter((r) => r.workflow === wf?.id).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))).slice(0, 5)

  const reset = () => { setSteps(null); setTrigger(null); setName(null); setResult(null); setMatrix(null); setSample(0); setNote('') }
  const pick = (wid: string) => { setSel(wid); reset() }
  useEffect(() => { const p = params.get('wf'); if (p && p !== sel) pick(p) }, [params])
  const upd = (s: Step[]) => { setSteps(s); setResult(null); setMatrix(null); setNote('') }
  const patch = (sid: string, p: Partial<Step>) => upd(mapSteps(cur, (x) => (x.id === sid ? { ...x, ...p } : x)))
  const remove = (sid: string) => upd(mapSteps(cur, (x) => (x.id === sid ? null : x)))
  const add = (type: StepType) => upd([...cur, { id: newStepId(), type, ...PRESET[type][0], ...(type === 'loop' ? { otherwise: [{ id: newStepId() + 'b', type: 'action' as StepType, label: 'Create task', detail: 'Check {item} ({qty}) on {name}' }] } : {}) }])
  const addBranch = (cid: string, type: StepType) => upd(mapSteps(cur, (x) => (x.id === cid ? { ...x, otherwise: [...(x.otherwise ?? []), { id: newStepId(), type, ...(PRESET[type].find((x) => x.label === (type !== 'action' ? '' : cur.some((c) => c.id === cid && c.type === 'loop') ? 'Create task' : 'Send email')) ?? PRESET[type][0]) }] } : x)))
  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= cur.length) return; const n = [...cur]; [n[i], n[j]] = [n[j], n[i]]; upd(n) }
  const dup = (i: number) => { const c = (s: Step): Step => ({ ...s, id: newStepId() + Math.random().toString(36).slice(2, 4), ...(s.otherwise ? { otherwise: s.otherwise.map(c) } : {}) }); upd([...cur.slice(0, i + 1), c(cur[i]), ...cur.slice(i + 1)]) }

  const test = async (idx = si) => {
    const res = simulate(cur, samples[idx]); setResult(null)
    for (let i = 0; i < cur.length; i++) { setRunning(i); await new Promise((r) => setTimeout(r, 320)); if (res[i].state !== 'ok' && res[i].state !== 'warn') break }
    setRunning(-1); setResult(res)
  }
  const testAll = () => { setMatrix(samples.map((s) => verdictOf(simulate(cur, s)))); setResult(null) }
  const save = () => {
    if (!wf || !user) return
    const prev = versions[0]
    const v: Version = { at: new Date().toISOString(), by: user.name, note: diffSteps(parseSteps(prev?.stepsJson ?? wf.stepsJson), cur, prev?.trigger ?? wf.trigger, trg), trigger: trg, stepsJson: JSON.stringify(cur) }
    saveRow(ent(), { ...wf, name: title.trim() || wf.name, trigger: trg, stepsJson: JSON.stringify(cur), versionsJson: JSON.stringify([v, ...versions].slice(0, 12)) }, user.name)
    reset(); setNote('Saved. The change is in the version history on the right.')
  }
  const blank = () => { if (!user) return; const r = saveRow(ent(), { name: 'New workflow', trigger: 'New Lead Created', owner: 'employees-1', runs: 0, successRate: 0, hoursSaved: 0, status: 'Draft', autoRetry: true, notifyOnFail: 'Bell only', stepsJson: '[]', versionsJson: JSON.stringify([{ at: new Date().toISOString(), by: user.name, note: 'Created blank', trigger: 'New Lead Created', stepsJson: '[]' }]) }, user.name); nav(`/m/workflow/p/builder?wf=${r.id}`); pick(r.id); setShowDescribe(true) }
  const download = () => {
    if (!wf) return
    const blob = new Blob([exportWorkflow({ ...wf, name: title, trigger: trg, stepsJson: JSON.stringify(cur) })], { type: 'application/json' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${(title || 'workflow').replace(/[^\w-]+/g, '-').toLowerCase()}.workflow.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    setNote('Downloaded. Load it on another TransformBiz account with “Load from file”. It carries the steps and settings, not the run history.')
  }
  const upload = async (file?: File) => {
    if (!file || !user) return
    if (file.size > 200_000) { setNote('That file is too big to be a workflow file.'); return }
    const r = importWorkflow(await file.text())
    if (!r.ok) { setNote(r.why); return }
    const row = saveRow(ent(), { name: `${r.name} (loaded)`, trigger: r.trigger, owner: 'employees-1', runs: 0, successRate: 0, hoursSaved: 0, status: 'Draft', autoRetry: r.autoRetry, notifyOnFail: r.notifyOnFail, stepsJson: JSON.stringify(r.steps), versionsJson: JSON.stringify([{ at: new Date().toISOString(), by: user.name, note: `Loaded from ${file.name}`, trigger: r.trigger, stepsJson: JSON.stringify(r.steps) }]) }, user.name, 'loaded from a file')
    nav(`/m/workflow/p/builder?wf=${row.id}`); pick(row.id)
    setNote(`Loaded as a draft with ${r.steps.length} step${r.steps.length === 1 ? '' : 's'}. Test it, then switch it on.${r.notes.length ? ' ' + r.notes.join(' ') : ''}`)
  }
  const copyWf = () => { if (!user || !wf) return; const { id: _id, code: _c, ...rest } = wf; const r = saveRow(ent(), { ...rest, name: `${wf.name} (copy)`, status: 'Draft', runs: 0, successRate: 0, versionsJson: JSON.stringify([{ at: new Date().toISOString(), by: user.name, note: `Copied from ${wf.name}`, trigger: wf.trigger, stepsJson: wf.stepsJson }]) }, user.name, 'copied'); nav(`/m/workflow/p/builder?wf=${r.id}`); pick(r.id) }
  const build = () => {
    const d = describeToSteps(describe)
    if (!d.steps.length) { setNote('I couldn’t turn that into steps. Try naming the actions, e.g. “send a WhatsApp, wait 3 days, then email”.'); return }
    upd(d.steps); if (d.trigger) setTrigger(d.trigger)
    setNote(`Built ${d.steps.length} step${d.steps.length > 1 ? 's' : ''}${d.trigger ? ` that start on “${d.trigger}”` : ''}. Check each one, test it, then save.${d.unread.length ? ` Not placed: “${d.unread.slice(0, 2).join('”, “')}”.` : ''}`)
  }
  const setting = (p: Record<string, any>, msg: string) => { if (wf && user) { saveRow(ent(), { ...wf, ...p }, user.name, 'changed settings'); setNote(msg) } }
  const restore = (v: Version) => { setSteps(parseSteps(v.stepsJson)); setTrigger(v.trigger); setResult(null); setMatrix(null); setNote(`Loaded the version from ${fmtDate(v.at)} by ${v.by}. Save to make it live again.`) }

  if (!wf) return <div className="fade-in"><PageHeader kicker="Custom Workflow Automation" title="Workflow builder" actions={canCreate ? <Button variant="primary" onClick={blank}><Plus size={16} />New workflow</Button> : undefined} /><p className="text-sm text-mute">No workflows yet.</p></div>
  const verdict = result && verdictOf(result)
  const kind = triggerKind(trg)
  return (
    <div className="fade-in">
      <PageHeader kicker="Custom Workflow Automation" title="Workflow builder" subtitle="Pick what starts it, then chain conditions, actions, waits, approvals and repeats. Give a condition an “if no” path, or repeat steps for each line. Test on real-looking records before it goes live."
        actions={<>{canCreate && <Button onClick={blank}><Plus size={16} />New workflow</Button>}<Button onClick={() => test()} icon="play" disabled={running >= 0 || !cur.length}>Test on sample</Button><Button variant="primary" disabled={!editable || !dirty} onClick={save}><Save size={16} />{dirty ? 'Save workflow' : 'Saved'}</Button></>} />
      {!editable && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-800 ring-1 ring-amber-200">Your role can view this workflow but not change it. Switch to Manager or Owner to edit.</p>}
      {note && <p role="status" className="fade-in mb-4 rounded-lg bg-accent-soft px-4 py-2.5 text-[13.5px] font-medium text-accent-ink">{note}</p>}
      <div className="grid gap-5 lg:grid-cols-[230px_minmax(0,1fr)] 2xl:grid-cols-[230px_minmax(0,1fr)_300px]">
        <div className="card h-fit p-2">
          <p className="kicker px-3 py-2">Your workflows</p>
          {rows.map((w) => <button key={w.id} onClick={() => { pick(w.id); nav(`/m/workflow/p/builder?wf=${w.id}`) }} className={cn('flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition', w.id === wf.id ? 'bg-accent-soft' : 'hover:bg-paper')}><span className="min-w-0"><span className="block truncate text-[13.5px] font-medium">{w.name}</span><span className="block truncate text-xs text-mute">{w.trigger}</span></span><Badge value={w.status} /></button>)}
        </div>

        <div className="card min-w-0 p-5 sm:p-8" style={{ backgroundImage: 'radial-gradient(#e3e7ef 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
          <div className="mx-auto max-w-xl">
            <input aria-label="Workflow name" disabled={!editable} value={title} onChange={(e) => setName(e.target.value)} className="display mb-3 w-full rounded-md bg-transparent px-1 text-[20px] font-semibold outline-none focus:bg-surface focus:ring-1 focus:ring-line2" />

            {editable && <div className="mb-4 rounded-lg bg-surface ring-1 ring-line">
              <button onClick={() => setShowDescribe(!showDescribe)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] font-semibold text-accent-ink"><Sparkles size={15} />Describe it in plain words and I’ll draft the steps<span className="ml-auto text-faint">{showDescribe ? '−' : '+'}</span></button>
              {showDescribe && <div className="border-t border-line px-3 pb-3 pt-2">
                <textarea aria-label="Describe the workflow" rows={3} className="input text-[13px] leading-snug" value={describe} onChange={(e) => setDescribe(e.target.value)} placeholder="e.g. When an invoice is 7 days overdue, send a WhatsApp, wait 3 days, then send an email and ask the manager to approve a call" />
                <div className="mt-2 flex items-center justify-between gap-2"><p className="text-[11.5px] text-faint">Matches your words to steps. It replaces the steps below until you save.</p><Button onClick={build} disabled={!describe.trim()}>Draft the steps</Button></div>
              </div>}
            </div>}

            <div className="mb-4 rounded-lg bg-surface px-3 py-2 ring-1 ring-line">
              <div className="flex flex-wrap items-center gap-2">
                <span className="kicker">Test with</span>
                <select aria-label="Sample record" className="min-w-0 flex-1 bg-transparent text-[13px] font-medium outline-none" value={si} onChange={(e) => { setSample(+e.target.value); setResult(null) }}>{samples.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}</select>
                {samples.length > 1 && <button onClick={testAll} disabled={!cur.length} className="text-[12.5px] font-medium text-accent-ink hover:underline disabled:opacity-40">Test every sample</button>}
              </div>
              {matrix && <ul className="mt-2 space-y-1 border-t border-line pt-2">{samples.map((s, i) => <li key={s.label}><button onClick={() => { setSample(i); test(i) }} className="flex w-full items-center justify-between gap-2 rounded px-1 py-0.5 text-left text-[12.5px] hover:bg-paper"><span className="truncate">{s.label}</span><span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ring-1', VERDICT[matrix[i]].cls)}>{VERDICT[matrix[i]].text}</span></button></li>)}</ul>}
            </div>

            <div className="rounded-xl border-2 border-line2 bg-surface p-4 shadow-sm">
              <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-lg bg-emerald-50 text-emerald-700">{kind === 'schedule' ? <CalendarClock size={18} /> : kind === 'webhook' ? <Webhook size={18} /> : <Play size={18} />}</div>
                <div className="flex-1"><p className="kicker !text-emerald-700">{kind === 'schedule' ? 'On this schedule' : kind === 'webhook' ? 'When another system calls in' : 'When this happens'}</p>
                  <select aria-label="Trigger" disabled={!editable} className="mt-0.5 w-full bg-transparent text-sm font-semibold outline-none" value={trg} onChange={(e) => { setTrigger(e.target.value); setResult(null); setMatrix(null); setSample(0) }}>
                    {TRIGGER_GROUPS.map((g) => <optgroup key={g.name} label={g.name}>{g.items.map((t) => <option key={t}>{t}</option>)}</optgroup>)}
                    {!TRIGGER_GROUPS.some((g) => g.items.includes(trg)) && <optgroup label="Your schedule"><option>{trg}</option></optgroup>}
                  </select>
                  {appOfTrigger(trg) && <p className={cn('mt-1 text-[12px]', appOn(appOfTrigger(trg)!) ? 'text-mute' : 'font-medium text-red-700')}>{appOn(appOfTrigger(trg)!) ? `Comes from ${appOfTrigger(trg)}, which is connected.` : `${appOfTrigger(trg)} isn’t connected, so this workflow can’t start yet. `}{!appOn(appOfTrigger(trg)!) && <Link to={`/m/workflow/p/apps?app=${encodeURIComponent(appOfTrigger(trg)!)}`} className="underline">Connect it</Link>}</p>}
                  {kind === 'schedule' && <ScheduleEditor key={trg} value={trg} editable={editable} onChange={(t) => { setTrigger(t); setResult(null); setMatrix(null); setSample(0) }} />}
                  {kind === 'webhook' && <p className="mt-1 break-all font-mono text-[11.5px] text-mute">POST https://hooks.transformbiz.in/demo/{wf.code ?? wf.id} <span className="font-sans text-faint">(example address in this demo)</span></p>}
                </div>
                {result && <CheckCircle2 size={18} className="text-emerald-600" />}</div>
            </div>

            {cur.map((s, i) => { const St = STEP_STYLE[s.type]; const o = result?.[i]; const isRun = running === i; const idle = editable && !result && running < 0; return (
              <div key={s.id}>
                <div className="flex justify-center py-1.5"><ArrowDown size={18} className="text-faint" /></div>
                <div className={cn('group rounded-xl border-2 bg-surface p-4 shadow-sm transition', isRun ? 'border-accent' : o?.state === 'fail' ? 'border-red-300' : o?.state === 'stop' ? 'border-amber-300' : o?.state === 'warn' ? 'border-orange-300' : o?.state === 'branch' ? 'border-sky-300' : 'border-line2', o?.state === 'skip' && 'opacity-50')}>
                  <div className="flex items-start gap-3">
                    <div className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-lg ring-1 ring-inset', St.cls)}><St.icon size={18} /></div>
                    <div className="min-w-0 flex-1"><p className="kicker">{St.name} · step {i + 1}</p>
                      <StepFields s={s} n={`Step ${i + 1}`} editable={editable} onChange={(p) => patch(s.id, p)} />
                      <OutcomeNote o={o} />
                    </div>
                    <StateIcon o={o} busy={isRun} />
                    {idle && <div className="flex flex-col gap-0.5 opacity-60 transition group-hover:opacity-100">
                      <button aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-faint hover:bg-paper hover:text-ink disabled:opacity-30"><ArrowUp size={14} /></button>
                      <button aria-label="Move down" disabled={i === cur.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-faint hover:bg-paper hover:text-ink disabled:opacity-30"><ArrowDown size={14} /></button>
                      <button aria-label="Duplicate step" onClick={() => dup(i)} className="rounded p-1 text-faint hover:bg-paper hover:text-ink"><Copy size={14} /></button>
                      <button aria-label="Remove step" onClick={() => remove(s.id)} className="rounded p-1 text-faint hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>
                    </div>}
                  </div>
                  {s.type === 'loop' && (
                    <div className="ml-6 mt-3 rounded-lg border-2 border-dashed border-teal-200 bg-teal-50/40 p-3">
                      <p className="kicker mb-2 flex items-center gap-1 !text-teal-700"><CornerDownRight size={13} />For each one, do this. Use {'{item}'}, {'{qty}'} and {'{amount}'} for that line</p>
                      {(s.otherwise ?? []).map((b, j) => { const bo = o?.branch?.[j]; const BS = STEP_STYLE[b.type]; return (
                        <div key={b.id} className={cn('mb-2 flex items-start gap-2 rounded-lg bg-surface p-2.5 ring-1 ring-line', bo?.state === 'fail' && 'ring-red-300', bo?.state === 'warn' && 'ring-orange-300')}>
                          <div className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-md ring-1 ring-inset', BS.cls)}><BS.icon size={15} /></div>
                          <div className="min-w-0 flex-1"><StepFields s={b} n={`Repeat, step ${j + 1}`} editable={editable} onChange={(p) => patch(b.id, p)} /><OutcomeNote o={bo} /></div>
                          <StateIcon o={bo} />
                          {idle && <button aria-label="Remove step" onClick={() => remove(b.id)} className="rounded p-1 text-faint hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>}
                        </div>) })}
                      {idle && <div className="flex gap-2">{(['condition', 'action', 'delay', 'approval'] as StepType[]).map((t) => <button key={t} onClick={() => addBranch(s.id, t)} className={cn('flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold ring-1 ring-inset', STEP_STYLE[t].cls)}><Plus size={12} />{STEP_STYLE[t].name}</button>)}</div>}
                    </div>
                  )}
                  {s.type === 'condition' && (s.otherwise?.length ? (
                    <div className="ml-6 mt-3 rounded-lg border-2 border-dashed border-sky-200 bg-sky-50/40 p-3">
                      <p className="kicker mb-2 flex items-center gap-1 !text-sky-700"><CornerDownRight size={13} />If no, do this instead (then stop)</p>
                      {s.otherwise.map((b, j) => { const bo = o?.branch?.[j]; const BS = STEP_STYLE[b.type]; return (
                        <div key={b.id} className={cn('mb-2 flex items-start gap-2 rounded-lg bg-surface p-2.5 ring-1 ring-line', bo?.state === 'fail' && 'ring-red-300', bo?.state === 'warn' && 'ring-orange-300')}>
                          <div className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-md ring-1 ring-inset', BS.cls)}><BS.icon size={15} /></div>
                          <div className="min-w-0 flex-1"><StepFields s={b} n={`If no, step ${j + 1}`} editable={editable} onChange={(p) => patch(b.id, p)} /><OutcomeNote o={bo} /></div>
                          <StateIcon o={bo} />
                          {idle && <button aria-label="Remove step" onClick={() => remove(b.id)} className="rounded p-1 text-faint hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>}
                        </div>) })}
                      {idle && <div className="flex gap-2">{(['action', 'delay', 'approval'] as StepType[]).map((t) => <button key={t} onClick={() => addBranch(s.id, t)} className={cn('flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold ring-1 ring-inset', STEP_STYLE[t].cls)}><Plus size={12} />{STEP_STYLE[t].name}</button>)}</div>}
                    </div>
                  ) : idle && <button onClick={() => addBranch(s.id, 'action')} className="ml-6 mt-2 flex items-center gap-1 text-[12.5px] font-medium text-sky-700 hover:underline"><CornerDownRight size={13} />Add an “if no” path</button>)}
                </div>
              </div>) })}
            {editable && (<><div className="flex justify-center py-1.5"><ArrowDown size={18} className="text-faint" /></div>
              <div className="rounded-xl border-2 border-dashed border-line2 bg-surface/70 p-3"><p className="mb-2 text-center text-xs font-semibold text-mute">Add a step</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">{(Object.keys(STEP_STYLE) as StepType[]).map((t) => { const St = STEP_STYLE[t]; return <button key={t} onClick={() => add(t)} className={cn('flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ring-1 ring-inset transition hover:brightness-95', St.cls)}><Plus size={14} />{St.name}</button> })}</div></div></>)}
            {verdict && <div role="status" className={cn('fade-in mt-4 rounded-lg px-4 py-3 text-center text-sm font-semibold ring-1', VERDICT[verdict].cls)}>
              {verdict === 'ok' ? '✓ Every step works for this record.' : verdict === 'branch' ? '✓ This record took the “if no” path, and every step on it works.' : verdict === 'stop' ? 'The condition stopped this record, so nothing was sent. Pick another sample to see the full path.' : verdict === 'warn' ? 'This record goes through, but a step marked in orange would fail and be skipped. You’d get the failure alert.' : 'This record would fail. Fix the step marked in red, or add a condition before it.'}
              <span className="mt-1 block text-[12.5px] font-normal">Test only: no messages were sent and no records changed.</span></div>}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-2 2xl:col-span-1">
          <section className="card p-4">
            <p className="kicker mb-2">Settings</p>
            <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" disabled={!editable} checked={!!wf.autoRetry} onChange={(e) => setting({ autoRetry: e.target.checked }, e.target.checked ? 'Failed runs will be retried up to 3 times.' : 'Automatic retries are off.')} className="mt-0.5 h-4 w-4 accent-[var(--accent)]" /><span><span className="font-medium">Retry failed runs automatically</span><span className="block text-[12px] text-mute">Up to 3 tries, 5, 15 and 60 minutes apart. Only for problems a retry can fix, like a slow WhatsApp reply.</span></span></label>
            <label className="mt-3 block text-[13px] font-medium">When a run fails, tell me
              <select disabled={!editable} value={wf.notifyOnFail ?? 'Bell only'} onChange={(e) => setting({ notifyOnFail: e.target.value }, `Failures will reach you by ${e.target.value === 'Bell only' ? 'the bell' : e.target.value.replace(' me', '')}.`)} className="input mt-1 !py-1.5 text-[13px]"><option>Bell only</option><option>WhatsApp me</option><option>Email me</option></select></label>
            <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-[12.5px]"><span className="text-mute">Status: <Badge value={wf.status} /></span>{canCreate && <button onClick={copyWf} className="font-medium text-accent-ink hover:underline">Make a copy</button>}</div>
            <div className="mt-2 flex items-center justify-between text-[12.5px]"><button onClick={download} disabled={!cur.length} className="font-medium text-accent-ink hover:underline disabled:opacity-40">Download as file</button>{canCreate && <label className="cursor-pointer font-medium text-accent-ink hover:underline">Load from file<input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} /></label>}</div>
          </section>

          <section className="card p-4">
            <p className="kicker mb-2 flex items-center gap-1.5"><History size={13} />Version history</p>
            {versions.length === 0 ? <p className="text-[12.5px] text-mute">Changes show here once you save.</p> : (
              <ol className="relative ml-1 space-y-3 border-l border-line2 pl-4">
                {versions.slice(0, 6).map((v, i) => (
                  <li key={v.at + i} className="relative">
                    <span className={cn('absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-surface', i === 0 ? 'bg-accent' : 'bg-line2')} />
                    <p className="text-[12.5px] font-medium leading-snug">{i === 0 ? 'Live now' : fmtDate(v.at)} · {v.by}</p>
                    <p className="text-[12px] leading-snug text-mute">{i === 0 ? `${fmtDate(v.at)}: ` : ''}{v.note}</p>
                    {i > 0 && editable && <button onClick={() => restore(v)} className="mt-0.5 text-[12px] font-medium text-accent-ink hover:underline">Restore this version</button>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="card p-4">
            <div className="mb-2 flex items-baseline justify-between"><p className="kicker">Recent runs</p><Link to={`/m/workflow/p/history?wf=${wf.id}`} className="text-[12px] text-accent-ink hover:underline">Run log →</Link></div>
            {myRuns.length === 0 ? <p className="text-[12.5px] text-mute">Not run yet. Test it, then switch it on.</p> : (
              <ul className="space-y-1.5">{myRuns.map((r) => <li key={r.id}><Link to={`/m/workflow/p/history?run=${r.id}`} className="flex items-center gap-2 rounded px-1 py-0.5 text-[12.5px] hover:bg-paper"><i className={cn('inline-block h-2 w-2 shrink-0 rounded-full', r.status === 'Failed' ? 'bg-red-600' : r.status === 'Resolved' ? 'bg-amber-500' : 'bg-emerald-600')} /><span className="mono text-faint">{r.code}</span><span className="min-w-0 flex-1 truncate">{String(r.detail)}</span><span className="text-faint">{fmtDate(r.startedAt)}</span></Link></li>)}</ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

/** Recipe gallery page: every ready-made automation, with search and area filters, one click to a draft. */
export function Recipes() {
  const { user } = useAuth(); const nav = useNavigate()
  const [q, setQ] = useState(''); const [area, setArea] = useState('All')
  const canCreate = !!user && permsFor(ent(), user.role).includes('create')
  const list = RECIPES.filter((r) => (area === 'All' || r.area === area) && (!q || `${r.name} ${r.why} ${r.trigger} ${r.apps.join(' ')}`.toLowerCase().includes(q.toLowerCase())))
  return (
    <div className="fade-in">
      <PageHeader kicker="Custom Workflow Automation" title="Ready-made recipes" subtitle={`${RECIPES.length} automations Indian businesses use every day. Pick one, adjust the details, test it on a sample record, then switch it on.`} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative"><Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" /><input aria-label="Search recipes" className="input !w-64 !py-1.5 !pl-8 text-[13px]" placeholder="Search: WhatsApp, Tally, overdue…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {['All', ...AREAS].map((a) => <button key={a} onClick={() => setArea(a)} className={cn('rounded-full px-3 py-1 text-[12.5px] font-medium ring-1 transition', area === a ? 'bg-accent text-white ring-accent' : 'bg-surface text-mute ring-line2 hover:text-ink')}>{a}</button>)}
      </div>
      {list.length === 0 ? <p className="text-sm text-mute">No recipe matches. Start a blank workflow in the builder, or describe it in plain words there.</p>
        : <RecipeCards recipes={list} onUse={canCreate && user ? (r) => nav(`/m/workflow/p/builder?wf=${draftFromRecipe(r, user.name)}`) : undefined} />}
    </div>
  )
}

export function RecipeCards({ onUse, limit, recipes = RECIPES }: { onUse?: (r: Recipe) => void; limit?: number; recipes?: Recipe[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
      {recipes.slice(0, limit ?? recipes.length).map((r) => (
        <div key={r.name} className="card flex flex-col p-4">
          <p className="kicker !text-accent-ink">{r.area} · saves about {r.saves} hrs a month</p>
          <p className="mt-1 text-[15px] font-semibold leading-snug">{r.name}</p>
          <p className="mt-1 text-[12.5px] leading-snug text-mute">{r.why}</p>
          <div className="mt-3 flex flex-wrap items-center gap-1">{r.steps.map((s) => { const St = STEP_STYLE[s.type]; return <span key={s.id} title={`${s.label}: ${s.detail}${s.otherwise ? ' (with an “if no” path)' : ''}`} className={cn('grid h-6 w-6 place-items-center rounded-md ring-1 ring-inset', St.cls)}><St.icon size={13} /></span> })}<span className="ml-1 text-[11.5px] text-faint">{triggerKind(r.trigger) === 'schedule' ? r.trigger.toLowerCase() : `when ${r.trigger.toLowerCase()}`}</span></div>
          <p className="mt-2 text-[11.5px] text-faint">Uses {r.apps.join(', ')}</p>
          {onUse && <div className="mt-auto pt-3"><Button onClick={() => onUse(r)} className="w-full justify-center">Use this recipe</Button></div>}
        </div>
      ))}
    </div>
  )
}

/** Name of a workflow for lists elsewhere. */
export const wfName = (wid: string) => refLabel('workflows', wid)

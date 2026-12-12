import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CheckCircle2, XCircle, MinusCircle, ChevronDown, ChevronRight, CornerDownRight, AlertTriangle } from 'lucide-react'
import { Badge, Button, PageHeader, useRows, useAuth, getEntity, permsFor, saveRow, refLabel, fmtDate, daysBetween, todayISO, cn, demoOnly } from '@tb/core'
import { STEP_STYLE, causeOf, retryRun, traceRun, type TraceStep } from './workflow-data'

const TABS = ['All', 'Failed', 'Resolved', 'Success'] as const
const dot = (s: string) => (s === 'Failed' ? 'bg-red-600' : s === 'Resolved' ? 'bg-amber-500' : 'bg-emerald-600')

function TraceRow({ t, i }: { t: TraceStep; i: number }) {
  const [open, setOpen] = useState(t.state === 'fail' || t.state === 'warn')
  const St = STEP_STYLE[t.step.type]
  return (
    <li className={cn('rounded-lg border bg-surface p-3', t.state === 'fail' ? 'border-red-300' : t.state === 'warn' ? 'border-orange-300' : 'border-line', t.state === 'skip' && 'opacity-50')}>
      <div className="flex items-start gap-3">
        <div className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-md ring-1 ring-inset', St.cls)}><St.icon size={15} /></div>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold leading-snug">{i + 1}. {t.step.label} <span className="font-normal text-mute">· {t.step.detail}</span></p>
          <p className={cn('mt-0.5 text-[12.5px] leading-snug', t.state === 'fail' ? 'text-red-800' : t.state === 'warn' ? 'text-orange-800' : 'text-mute')}>{t.text}</p>
          {(t.sent || t.got) && <button onClick={() => setOpen(!open)} className="mt-1 flex items-center gap-1 text-[12px] font-medium text-accent-ink">{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}Data sent and reply</button>}
          {open && (t.sent || t.got) && <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
            {t.sent && <div><p className="kicker !text-[10px]">Sent</p><pre className="overflow-x-auto rounded bg-paper p-2 font-mono text-[11px] leading-snug text-ink">{t.sent}</pre></div>}
            {t.got && <div><p className="kicker !text-[10px]">Reply</p><pre className={cn('overflow-x-auto rounded p-2 font-mono text-[11px] leading-snug', t.state === 'fail' ? 'bg-red-50 text-red-900' : 'bg-paper text-ink')}>{t.got}</pre></div>}
          </div>}
        </div>
        <span className="mono shrink-0 text-[11.5px] text-faint">{t.state === 'skip' ? '' : t.ms >= 1000 ? `${(t.ms / 1000).toFixed(1)}s` : `${t.ms}ms`}</span>
        {t.state === 'ok' ? <CheckCircle2 size={16} className="shrink-0 text-emerald-600" /> : t.state === 'fail' ? <XCircle size={16} className="shrink-0 text-red-600" /> : t.state === 'warn' ? <AlertTriangle size={16} className="shrink-0 text-orange-600" /> : <MinusCircle size={16} className="shrink-0 text-faint" />}
      </div>
    </li>
  )
}

/** Run log: every run, and for the one you pick, each step with what it did, how long it took and the data that went out and came back. */
export function RunLog() {
  const runs = useRows('runs'), wfs = useRows('workflows'); const { user } = useAuth(); const nav = useNavigate()
  const [params] = useSearchParams()
  const [tab, setTab] = useState<(typeof TABS)[number]>('All')
  const [wf, setWf] = useState(params.get('wf') ?? '')
  const [sel, setSel] = useState(params.get('run') ?? '')
  const [msg, setMsg] = useState('')
  useEffect(() => { const r = params.get('run'); if (r) { setSel(r); setTab('All') } const w = params.get('wf'); if (w) setWf(w) }, [params])
  const t = todayISO()
  const list = [...runs].filter((r) => (tab === 'All' || r.status === tab) && (!wf || r.workflow === wf)).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)) || String(b.code).localeCompare(String(a.code)))
  const run = runs.find((r) => r.id === sel) ?? list[0]
  const w = wfs.find((x) => x.id === run?.workflow)
  const trace = run ? traceRun(run, w) : null
  const last30 = runs.filter((r) => daysBetween(r.startedAt, t) <= 30)
  const open = runs.filter((r) => r.status === 'Failed').length
  const avg = last30.length ? last30.reduce((a, r) => a + (+r.durationSec || 0), 0) / last30.length : 0
  const canRetry = !!user && permsFor(getEntity('runs')!, user.role).includes('create')
  const retry = () => { if (!run || !user) return; const res = retryRun(run, (k, row) => saveRow(getEntity(k)!, row, user.name, 'retried')); setMsg(res.why) }
  const cause = run && run.status !== 'Success' ? causeOf(run.detail) : undefined

  return (
    <div className="fade-in">
      <PageHeader kicker="Custom Workflow Automation" title="Run log" subtitle="Every run, step by step: what each step did with the record, how long it took, and what went out and came back." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[['Runs, last 30 days', String(last30.length)], ['Went through', `${Math.round((last30.filter((r) => r.status !== 'Failed').length / (last30.length || 1)) * 100)}%`], ['Failed, still open', String(open)], ['Average run time', `${avg.toFixed(1)}s`]].map(([l, v]) => (
          <div key={l} className="card px-4 py-3"><p className="kicker">{l}</p><p className={cn('mono mt-1 text-[22px] font-semibold', l.startsWith('Failed') && open ? 'text-red-700' : '')}>{v}</p></div>
        ))}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line p-3">
            {TABS.map((x) => <button key={x} onClick={() => setTab(x)} className={cn('rounded-full px-2.5 py-0.5 text-[12px] font-medium ring-1', tab === x ? 'bg-accent text-white ring-accent' : 'bg-surface text-mute ring-line2')}>{x}{x !== 'All' && ` ${runs.filter((r) => r.status === x && (!wf || r.workflow === wf)).length}`}</button>)}
            <select aria-label="Workflow" value={wf} onChange={(e) => setWf(e.target.value)} className="ml-auto max-w-[150px] truncate bg-transparent text-[12px] text-mute outline-none"><option value="">All workflows</option>{wfs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          </div>
          <ul className="max-h-[620px] overflow-y-auto">
            {list.length === 0 && <li className="p-5 text-center text-[13px] text-mute">No runs here.</li>}
            {list.slice(0, 80).map((r) => (
              <li key={r.id}><button onClick={() => { setSel(r.id); setMsg('') }} className={cn('flex w-full items-start gap-2.5 border-b border-line px-3 py-2.5 text-left transition', run?.id === r.id ? 'bg-accent-soft' : 'hover:bg-paper')}>
                <i className={cn('mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full', dot(r.status))} />
                <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{refLabel('workflows', r.workflow)}</span><span className="block truncate text-[12px] text-mute">{r.detail}</span></span>
                <span className="shrink-0 text-right text-[11.5px] text-faint"><span className="mono block">{r.code}</span>{fmtDate(r.startedAt)}</span>
              </button></li>
            ))}
          </ul>
        </section>

        {run && trace ? (
          <section className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0"><p className="kicker">{run.code} · {fmtDate(run.startedAt)} · {run.durationSec}s</p><h2 className="display text-[20px] font-semibold leading-tight">{w?.name ?? refLabel('workflows', run.workflow)}</h2>
                <p className="mt-1 text-[12.5px] text-mute">Started by <span className="font-medium text-ink">{w?.trigger ?? 'its trigger'}</span> for <span className="font-medium text-ink">{trace.sample.label}</span></p></div>
              <div className="flex items-center gap-2"><Badge value={run.status} />
                {w && <Button onClick={() => nav(`/m/workflow/p/builder?wf=${w.id}`)}>Open in builder</Button>}
                {run.status === 'Failed' && canRetry && <Button variant="primary" onClick={retry}>Retry run</Button>}</div>
            </div>
            {run.status !== 'Success' && cause && <p className={cn('mt-3 rounded-lg px-3 py-2 text-[13px] ring-1', run.status === 'Failed' ? 'bg-red-50 text-red-900 ring-red-200' : 'bg-amber-50 text-amber-900 ring-amber-200')}><span className="font-semibold">{run.status === 'Failed' ? 'Why it failed: ' : 'Failed, then fixed: '}</span>{String(run.detail).split(' · ')[0]}. {cause.fix}{run.status === 'Failed' && w?.autoRetry && cause.retry === 'ok' ? ' It was tried again 3 times automatically.' : ''}{run.status === 'Failed' && cause.retry !== 'ok' ? ' A plain retry won’t work until that’s fixed.' : ''}</p>}
            {msg && <p role="status" className="fade-in mt-3 rounded-lg bg-accent-soft px-3 py-2 text-[13px] font-medium text-accent-ink">{msg}</p>}
            <p className="kicker mb-2 mt-5">Step by step</p>
            {trace.steps.length === 0 ? <p className="text-[13px] text-mute">This workflow has no steps.</p> : (
              <ol className="space-y-2">{trace.steps.map((s, i) => <TraceRow key={`${run.id}-${s.step.id}`} t={s} i={i} />)}</ol>
            )}
            {run.status === 'Success' && trace.steps.some((s) => s.step.otherwise?.length) && <p className="mt-3 flex items-center gap-1 text-[12px] text-faint"><CornerDownRight size={12} />This record answered yes at every condition, so no “if no” path ran.</p>}
            {demoOnly('x') && <p className="mt-4 text-[11.5px] text-faint">Demo data: the step log is rebuilt from the workflow and a sample record.</p>}
          </section>
        ) : <section className="card p-8 text-center text-[13px] text-mute">Pick a run to see its steps.</section>}
      </div>
    </div>
  )
}

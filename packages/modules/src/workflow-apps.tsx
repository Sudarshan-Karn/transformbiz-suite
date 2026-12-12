import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Search, Webhook, Zap, Play } from 'lucide-react'
import { Badge, Button, PageHeader, useRows, useAuth, getEntity, permsFor, saveRow, fmtDate, todayISO, cn, demoOnly } from '@tb/core'
import { APPS, RECIPES, usesApp, type AppDef } from './workflow-data'
import { draftFromRecipe } from './workflow-builder'

const CATS = ['All', ...new Set(APPS.map((a) => a.cat))]

function Mark({ app, size = 36 }: { app: AppDef; size?: number }) {
  return <span className="grid shrink-0 place-items-center rounded-lg font-mono text-[12px] font-semibold text-white" style={{ background: app.color, width: size, height: size }}>{app.mark}</span>
}

/** Apps: every app a workflow can use, what it can start, what it can do, how it connects and which workflows lean on it. */
export function AppsPage() {
  const ig = useRows('integrations'), wfs = useRows('workflows'); const { user } = useAuth(); const nav = useNavigate()
  const [params] = useSearchParams()
  const [q, setQ] = useState(''); const [cat, setCat] = useState('All')
  const [sel, setSel] = useState(params.get('app') ?? APPS[0].name)
  const [msg, setMsg] = useState('')
  useEffect(() => { const a = params.get('app'); if (a) setSel(a) }, [params])
  const row = (name: string) => ig.find((g) => g.name === name)
  const on = (name: string) => row(name)?.status === 'Connected'
  const live = wfs.filter((w) => w.status !== 'Draft')
  const list = APPS.filter((a) => (cat === 'All' || a.cat === cat) && (!q || `${a.name} ${a.cat} ${a.triggers.join(' ')} ${a.actions.map((x) => x.label).join(' ')}`.toLowerCase().includes(q.toLowerCase())))
  const app = APPS.find((a) => a.name === sel) ?? APPS[0]
  const g = row(app.name)
  const using = wfs.filter((w) => usesApp(w, app.name))
  const recipes = RECIPES.filter((r) => r.apps.includes(app.name))
  const canEdit = !!user && permsFor(getEntity('integrations')!, user.role).includes('edit')
  const canCreate = !!user && permsFor(getEntity('workflows')!, user.role).includes('create')
  const toggle = () => {
    if (!g || !user) return
    const next = g.status === 'Connected' ? { ...g, status: 'Disconnected' } : { ...g, status: 'Connected', lastSync: todayISO(), account: g.account || demoOnly('ops@demo.transformbiz.in') }
    saveRow(getEntity('integrations')!, next, user.name, next.status === 'Connected' ? 'connected' : 'disconnected')
    const hit = using.filter((w) => w.status !== 'Draft').length
    setMsg(next.status === 'Connected' ? `${app.name} marked as connected.${demoOnly(' In this demo no data moves yet.')}` : hit ? `${app.name} disconnected. ${hit} live workflow${hit > 1 ? 's' : ''} will fail at the ${app.name} step until you connect it again.` : `${app.name} disconnected.`)
  }
  const triggers = APPS.reduce((n, a) => n + a.triggers.length, 0), actions = APPS.reduce((n, a) => n + a.actions.length, 0)
  const broken = ig.filter((x) => x.status !== 'Connected' && live.some((w) => usesApp(w, x.name)))

  return (
    <div className="fade-in">
      <PageHeader kicker="Custom Workflow Automation" title="Apps" subtitle="The tools your business already runs on. Each app can start a workflow, do something in a workflow, or both." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[['Connected', `${ig.filter((x) => x.status === 'Connected').length} of ${APPS.length}`], ['Starts a workflow', `${triggers} events`], ['Steps you can add', `${actions + 2} actions`], ['Disconnected but needed', String(broken.length)]].map(([l, v]) => (
          <div key={l} className="card px-4 py-3"><p className="kicker">{l}</p><p className={cn('mono mt-1 text-[22px] font-semibold', l.startsWith('Disconnected') && broken.length ? 'text-red-700' : '')}>{v}</p></div>
        ))}
      </div>
      {broken.length > 0 && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-[13px] text-red-900">{broken.map((b) => b.name).join(', ')} {broken.length > 1 ? 'are' : 'is'} disconnected while live workflows use {broken.length > 1 ? 'them' : 'it'}. Those runs fail at that step until you connect again.</div>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative"><Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" /><input aria-label="Search apps" className="input !w-64 !py-1.5 !pl-8 text-[13px]" placeholder="Search: Tally, invoice, order…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {CATS.map((c) => <button key={c} onClick={() => setCat(c)} className={cn('rounded-full px-3 py-1 text-[12.5px] font-medium ring-1 transition', cat === c ? 'bg-accent text-white ring-accent' : 'bg-surface text-mute ring-line2 hover:text-ink')}>{c}</button>)}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div>
          {list.length === 0 ? <p className="text-sm text-mute">No app matches. Any software that can send or receive a web request can still join in through Webhooks.</p> : (
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {list.map((a) => {
                const n = wfs.filter((w) => usesApp(w, a.name)).length
                return (
                  <button key={a.name} onClick={() => { setSel(a.name); setMsg('') }} className={cn('card flex items-start gap-3 p-3.5 text-left transition hover:border-accent', sel === a.name && 'ring-2 ring-accent')}>
                    <Mark app={a} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-semibold">{a.name}</p>
                      <p className="text-[12px] text-mute">{a.cat}</p>
                      <p className="mt-1.5 text-[11.5px] text-faint">{a.triggers.length} start{a.triggers.length === 1 ? 's' : ''} · {a.actions.length} action{a.actions.length === 1 ? '' : 's'}{n ? ` · in ${n} workflow${n > 1 ? 's' : ''}` : ''}</p>
                    </div>
                    <Badge value={on(a.name) ? 'Connected' : 'Off'} tone={on(a.name) ? 'green' : 'slate'} />
                  </button>
                )
              })}
            </div>
          )}
          <div className="card mt-4 flex items-start gap-3 p-4">
            <Webhook size={18} className="mt-0.5 shrink-0 text-accent-ink" />
            <div className="text-[13px] leading-snug"><p className="font-semibold">Don’t see your app?</p><p className="mt-0.5 text-mute">Your website, ERP or any custom software can start a workflow by posting to its webhook address, and a workflow can call back with the “Call webhook” step. Pick “Webhook Received” as the trigger in the builder to get the address.</p></div>
          </div>
        </div>

        <aside className="card h-fit p-4 lg:sticky lg:top-4">
          <div className="flex items-center gap-3">
            <Mark app={app} size={44} />
            <div className="min-w-0 flex-1"><p className="text-[16px] font-semibold leading-tight">{app.name}</p><p className="text-[12.5px] text-mute">{app.cat}</p></div>
            <Badge value={on(app.name) ? 'Connected' : 'Not connected'} tone={on(app.name) ? 'green' : 'slate'} />
          </div>
          {g && on(app.name) && <p className="mt-2 text-[12px] text-mute">{g.account ? `As ${g.account}` : 'Connected'}{g.lastSync ? ` · last synced ${fmtDate(g.lastSync)}` : ''}</p>}
          <p className="kicker mt-4">How it connects</p>
          <p className="mt-1 text-[13px] leading-snug">{app.how}</p>
          {canEdit && <div className="mt-3 flex items-center gap-2"><Button variant={on(app.name) ? 'ghost' : 'primary'} onClick={toggle}>{on(app.name) ? 'Disconnect' : 'Connect'}</Button>{demoOnly('x') && <span className="text-[11.5px] text-faint">Demo: marks the status only</span>}</div>}
          {msg && <p className="mt-2 rounded-md bg-paper px-3 py-2 text-[12.5px]">{msg}</p>}

          {app.triggers.length > 0 && <><p className="kicker mt-4">Can start a workflow when</p><ul className="mt-1 space-y-1">{app.triggers.map((t) => <li key={t} className="flex items-center gap-2 text-[13px]"><Play size={13} className="text-accent-ink" />{t}</li>)}</ul></>}
          {app.actions.length > 0 && <><p className="kicker mt-4">Steps it can do</p><ul className="mt-1 space-y-1">{app.actions.map((x) => <li key={x.label} className="flex items-start gap-2 text-[13px]"><Zap size={13} className="mt-0.5 text-sky-700" /><span>{x.label} <span className="text-faint">· e.g. {x.detail}</span></span></li>)}</ul></>}
          {app.name.startsWith('Webhooks') && <p className="mt-3 rounded-md bg-paper px-3 py-2 font-mono text-[11.5px]">POST https://hooks.transformbiz.in/demo/WF-0001</p>}

          <p className="kicker mt-4">Workflows using it</p>
          {using.length === 0 ? <p className="mt-1 text-[12.5px] text-mute">None yet.</p> : <ul className="mt-1 space-y-1">{using.map((w) => <li key={w.id}><button onClick={() => nav(`/m/workflow/p/builder?wf=${w.id}`)} className="flex w-full items-center justify-between gap-2 text-left text-[13px] hover:text-accent-ink"><span className="truncate">{w.name}</span><span className="shrink-0 text-[11.5px] text-faint">{w.status}</span></button></li>)}</ul>}

          {recipes.length > 0 && <><p className="kicker mt-4">Recipes with {app.name}</p><ul className="mt-1 space-y-1.5">{recipes.slice(0, 5).map((r) => <li key={r.name} className="flex items-center justify-between gap-2 text-[13px]"><span className="min-w-0 leading-snug">{r.name}</span>{canCreate && user && <button onClick={() => nav(`/m/workflow/p/builder?wf=${draftFromRecipe(r, user.name)}`)} className="shrink-0 text-[12px] font-medium text-accent-ink">Use →</button>}</li>)}</ul></>}
        </aside>
      </div>
    </div>
  )
}

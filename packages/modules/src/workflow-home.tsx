import { useNavigate } from 'react-router-dom'
import { useRows, refLabel, Panel, Brief, Hl, Bullet, Badge, Dot, Button, C, daysBetween, todayISO, WorkArea, useDataVersion, type TimelineItem } from '@tb/core'
import { Page, Li, Mini, Nothing, KeyNumbers, Rail, more, useDesk, useHashScroll, sum, by, plural, type R } from './desk'
import { FAILURES, retryRun, workflowAlerts, RecipeCards, draftFromRecipe, type Recipe } from './workflow'

/** Rupees per hour of staff time, used to put a value on hours saved. Shown on screen so the owner can judge it. */
const RATE = 300

export function WorkflowHome() {
  const wf = useRows('workflows'), rn = useRows('runs'), ig = useRows('integrations')
  const { can, put, say, toast, user } = useDesk()
  const nav = useNavigate()
  useDataVersion(); useHashScroll()
  const t = todayISO()
  const active = wf.filter((w) => w.status === 'Active')
  const hours = sum(active, 'hoursSaved')
  const recent = by(rn, (r) => -new Date(r.startedAt))
  const last30 = rn.filter((r) => daysBetween(r.startedAt, t) <= 30)
  const ok30 = last30.filter((r) => r.status !== 'Failed').length
  const failed = recent.filter((r) => r.status === 'Failed')
  const connected = ig.filter((g) => g.status === 'Connected').length
  const alerts = workflowAlerts()
  const spark = Array.from({ length: 14 }, (_, i) => rn.filter((r) => daysBetween(r.startedAt, t) === 13 - i).length)
  const offApps = ig.filter((g) => g.status !== 'Connected')

  const retry = (r: R) => { const res = retryRun(r, (k, row) => put(k, row, 'retried')); say(res.why) }
  const toggle = (w: R) => { put('workflows', { ...w, status: w.status === 'Active' ? 'Paused' : 'Active' }, w.status === 'Active' ? 'paused' : 'switched on'); say(`${w.name} ${w.status === 'Active' ? 'paused' : 'is live'}`) }
  const use = (r: Recipe) => nav(`/m/workflow/p/builder?wf=${draftFromRecipe(r, user!.name)}`)

  const events: TimelineItem[] = recent.filter((r) => daysBetween(r.startedAt, t) <= 21).map((r) => ({
    id: r.id, at: r.startedAt, title: `${refLabel('workflows', r.workflow)}${r.status === 'Failed' ? ' failed' : r.status === 'Resolved' ? ' failed, then fixed' : ''}`,
    detail: String(r.detail), tone: r.status === 'Failed' ? 'red' : r.status === 'Resolved' ? 'amber' : 'green', to: `/m/workflow/p/history?run=${r.id}`,
  }))

  return (
    <Page title="Automation room" kicker="Custom Workflow Automation" toast={toast}
      actions={can('workflows', 'create') ? <Button variant="primary" icon="sparkles" onClick={() => nav('/m/workflow/p/recipes')}>Start from a recipe</Button> : undefined}>
      <Brief kicker="Running now">
        <Hl>{plural(active.length, 'automation')}</Hl> {active.length === 1 ? 'is' : 'are'} live, giving your team back <Hl tone="good">{hours} hours</Hl> a month.{' '}
        {failed.length ? <><Hl tone="bad">{plural(failed.length, 'run')}</Hl> failed and {failed.length === 1 ? 'needs' : 'need'} a look.</> : 'Nothing has failed.'}
      </Brief>

      <KeyNumbers
        hero={{ label: 'Staff time given back', value: <>₹{(hours * RATE).toLocaleString('en-IN')}<span className="text-[16px] font-medium text-mute"> /month</span></>, tone: 'good', sub: <>{hours} hours a month at ₹{RATE} an hour of staff time</> }}
        metrics={[
          { label: 'Live automations', value: active.length, sub: `${wf.length - active.length} paused or draft`, icon: 'workflow', to: '/m/workflow#automations' },
          { label: 'Runs, last 30 days', value: last30.length, sub: `${Math.round((ok30 / (last30.length || 1)) * 100)}% went through`, icon: 'zap', spark, to: '/m/workflow/p/history' },
          { label: 'Need a look', value: failed.length, sub: failed.length ? 'failed runs to fix' : 'no failed runs', tone: failed.length ? 'red' : undefined, icon: 'alert', to: '/m/workflow#failures' },
          { label: 'Connected apps', value: `${connected}/${ig.length}`, sub: offApps.length ? `${offApps.slice(0, 2).map((g) => g.name).join(', ')}${offApps.length > 2 ? ` +${offApps.length - 2}` : ''} off` : 'all connected', icon: 'plug', to: '/m/workflow/e/integrations' },
        ]} />

      <WorkArea aside={<Rail alerts={alerts} timeline={events} title="Run timeline">
        <Panel title="Connected apps" kicker="Integrations" action={more('/m/workflow/e/integrations', 'Manage →')}>
          <div className="flex flex-wrap gap-2">{ig.filter((g) => g.status === 'Connected').map((g) => <span key={g.id} className="flex items-center gap-2 rounded-md border border-line2 bg-surface px-2.5 py-1 text-[12.5px]"><Dot color={C.good} />{g.name}</span>)}{offApps.length > 0 && <span className="flex items-center gap-2 rounded-md border border-dashed border-line2 px-2.5 py-1 text-[12.5px] text-mute"><Dot color={C.mute} />{offApps.length} more ready to connect</span>}</div>
        </Panel>
      </Rail>}>
        <div id="failures" className="scroll-mt-6"><Panel title="Failed runs to fix" kicker="Why it failed and what fixes it" action={more('/m/workflow/p/history', 'Run log →')} pad={false}>
          {failed.length === 0 ? <Nothing>Every recent run went through.</Nothing> : (
            <ul className="px-5">
              {failed.slice(0, 5).map((r, i, a) => (
                <Li key={r.id} last={i === a.length - 1}>
                  <Dot color={C.bad} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium">{refLabel('workflows', r.workflow)} <span className="font-normal text-faint">· {r.code}</span></p>
                    <p className="text-[12px] leading-snug text-mute">{r.detail}. {FAILURES[r.detail]?.fix}{r.workflow && wf.find((w) => w.id === r.workflow)?.autoRetry && FAILURES[r.detail]?.retry === 'ok' ? ' Already tried 3 times automatically.' : ''}</p>
                  </div>
                  <Mini onClick={() => nav(`/m/workflow/p/history?run=${r.id}`)}>Steps</Mini>{can('runs', 'create') && <Mini onClick={() => retry(r)}>Retry</Mini>}
                </Li>
              ))}
            </ul>
          )}
        </Panel></div>

        <div id="automations" className="scroll-mt-6"><Panel title="Your automations" kicker="Library" action={<span className="flex gap-4">{more('/m/workflow/p/builder', 'Open builder →')}{more('/m/workflow/e/workflows', 'Manage →')}</span>} pad={false}>
          <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Automation</th><th className="w-[22%]">Success</th><th className="num">Saves</th><th>Status</th><th /></tr></thead><tbody>
            {by(wf, (w) => (w.status === 'Active' ? 0 : 1) * 1000 - w.hoursSaved).map((w) => (
              <tr key={w.id}>
                <td><button className="text-left font-medium hover:text-accent-ink" onClick={() => nav(`/m/workflow/p/builder?wf=${w.id}`)}>{w.name}</button><p className="text-[11.5px] text-faint">when {String(w.trigger).toLowerCase()}</p></td>
                <td>{w.status === 'Draft' ? <span className="text-[12px] text-faint">not run yet</span> : <div className="flex items-center gap-2"><div className="flex-1"><Bullet value={+w.successRate} max={100} color={+w.successRate >= 95 ? C.good : C.warn} h={6} /></div><span className="mono text-[12px]">{w.successRate}%</span></div>}</td>
                <td className="num">{w.hoursSaved} hrs</td><td><Badge value={w.status} /></td>
                <td className="text-right">{can('workflows', 'edit') && (w.status === 'Draft' ? <Mini onClick={() => nav(`/m/workflow/p/builder?wf=${w.id}`)}>Test</Mini> : <Mini onClick={() => toggle(w)}>{w.status === 'Active' ? 'Pause' : 'Switch on'}</Mini>)}</td>
              </tr>
            ))}
          </tbody></table></div>
        </Panel></div>

        <section>
          <div className="mb-3 flex items-baseline justify-between"><div><p className="kicker">Ready-made</p><h2 className="display text-[19px] font-semibold leading-tight">Recipes to start from</h2></div>{more('/m/workflow/p/recipes', 'All recipes →')}</div>
          <RecipeCards limit={4} onUse={can('workflows', 'create') ? use : undefined} />
        </section>
      </WorkArea>
    </Page>
  )
}

import { useMemo, useState } from 'react'
import { ArrowDown, GitBranch, Hourglass, Play, Plus, Save, ShieldCheck, Trash2, Zap, CheckCircle2, Loader2 } from 'lucide-react'
import type { Entity, ModuleDef } from '@tb/core'
import { Badge, Button, PageHeader, saveRow, useAuth, useRows, cn, todayISO } from '@tb/core'
import { f, N, A, id } from './h'
import { employees } from './common'

type Step = { id: string; type: 'condition' | 'action' | 'delay' | 'approval'; label: string; detail: string }
const TRIGGERS = ['New Lead Created', 'Invoice Overdue', 'Stock Below Reorder', 'Leave Requested', 'PO Created', 'Approval Pending', 'Form Submitted']
const PRESET: Record<Step['type'], { label: string; detail: string }[]> = {
  condition: [{ label: 'If amount is above', detail: '₹50,000' }, { label: 'If customer type is', detail: 'Distributor' }, { label: 'If days overdue exceed', detail: '15 days' }],
  action: [{ label: 'Send WhatsApp message', detail: 'Template: payment_reminder' }, { label: 'Create task', detail: 'Assign to Sales Manager' }, { label: 'Send email', detail: 'To: accounts team' }, { label: 'Update record', detail: 'Set status = In Review' }, { label: 'Push to Tally', detail: 'Voucher sync' }],
  delay: [{ label: 'Wait', detail: '24 hours' }, { label: 'Wait', detail: '3 days' }],
  approval: [{ label: 'Request approval', detail: 'L2 Director' }, { label: 'Request approval', detail: 'L1 Manager' }],
}
const STEP_STYLE: Record<Step['type'], { icon: any; cls: string; name: string }> = {
  condition: { icon: GitBranch, cls: 'bg-amber-50 text-amber-600 ring-amber-200', name: 'Condition' },
  action: { icon: Zap, cls: 'bg-sky-50 text-sky-600 ring-sky-200', name: 'Action' },
  delay: { icon: Hourglass, cls: 'bg-slate-100 text-slate-600 ring-slate-200', name: 'Delay' },
  approval: { icon: ShieldCheck, cls: 'bg-violet-50 text-violet-600 ring-violet-200', name: 'Approval' },
}
const DEFAULT_STEPS: Record<string, Step[]> = {
  'Invoice Overdue': [{ id: 's1', type: 'condition', label: 'If days overdue exceed', detail: '7 days' }, { id: 's2', type: 'action', label: 'Send WhatsApp message', detail: 'Template: payment_reminder' }, { id: 's3', type: 'delay', label: 'Wait', detail: '3 days' }, { id: 's4', type: 'action', label: 'Send email', detail: 'Firm reminder to customer' }, { id: 's5', type: 'approval', label: 'Request approval', detail: 'L1 Manager — escalate' }],
}
const parse = (s?: string): Step[] => { try { return JSON.parse(s ?? '[]') } catch { return [] } }

function Builder() {
  const rows = useRows('workflows'); const { user, can } = useAuth()
  const ent = useMemo(() => workflows, [])
  const [sel, setSel] = useState(rows[0]?.id)
  const wf = rows.find((r) => r.id === sel) ?? rows[0]
  const [steps, setSteps] = useState<Step[] | null>(null)
  const [trigger, setTrigger] = useState<string | null>(null)
  const [run, setRun] = useState<number>(-1)
  const [saved, setSaved] = useState(false)
  const editable = can(ent, 'edit')
  const cur: Step[] = steps ?? parse(wf?.stepsJson)
  const trg = trigger ?? wf?.trigger
  const pick = (id_: string) => { setSel(id_); setSteps(null); setTrigger(null); setRun(-1) }
  const upd = (s: Step[]) => { setSteps(s); setSaved(false) }
  const add = (type: Step['type']) => upd([...cur, { id: 's' + Date.now().toString(36), type, ...PRESET[type][0] }])
  const test = async () => { setRun(0); for (let i = 0; i <= cur.length + 1; i++) { await new Promise((r) => setTimeout(r, 520)); setRun(i + 1) } }
  if (!wf) return null
  return (
    <div className="fade-in">
      <PageHeader icon="branch" title="Workflow Builder" subtitle="Design your own automations — no code. Pick a trigger, then chain conditions, actions, delays and approvals."
        actions={<><Button onClick={test} icon="play">Dry run</Button><Button variant="primary" disabled={!editable} onClick={() => { saveRow(ent, { ...wf, trigger: trg, stepsJson: JSON.stringify(cur) }, user!.name); setSaved(true) }}><Save size={16} />{saved ? 'Saved ✓' : 'Save workflow'}</Button></>} />
      {!editable && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-700 ring-1 ring-amber-200">Your role can view this workflow but not change it. Switch to Manager or Owner to edit.</p>}
      <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
        <div className="card h-fit p-2">
          <p className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Your workflows</p>
          {rows.map((w) => <button key={w.id} onClick={() => pick(w.id)} className={cn('flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition', w.id === wf.id ? 'bg-accent-soft' : 'hover:bg-slate-50')}><span className="min-w-0"><span className="block truncate text-sm font-semibold">{w.name}</span><span className="block truncate text-xs text-slate-500">{w.trigger}</span></span><Badge value={w.status} /></button>)}
        </div>
        <div className="card bg-[radial-gradient(#e6e9f3_1px,transparent_1px)] p-6 [background-size:18px_18px] sm:p-10">
          <div className="mx-auto max-w-md">
            <div className={cn('rounded-2xl border-2 bg-white p-4 shadow-sm transition', run === 0 ? 'border-accent' : 'border-slate-200')}>
              <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-50 text-emerald-600"><Play size={18} /></div>
                <div className="flex-1"><p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">Trigger</p>
                  <select disabled={!editable} className="mt-0.5 w-full bg-transparent text-sm font-semibold outline-none" value={trg} onChange={(e) => { setTrigger(e.target.value); setSaved(false) }}>{TRIGGERS.map((t) => <option key={t}>{t}</option>)}</select></div>
                {run > 0 && <CheckCircle2 size={18} className="text-emerald-500" />}</div>
            </div>
            {cur.map((s, i) => { const S = STEP_STYLE[s.type]; const state = run < 0 ? 'idle' : run > i + 1 ? 'done' : run === i + 1 ? 'running' : 'wait'; return (
              <div key={s.id}>
                <div className="flex justify-center py-1.5"><ArrowDown size={18} className="text-slate-300" /></div>
                <div className={cn('group rounded-2xl border-2 bg-white p-4 shadow-sm transition', state === 'running' ? 'border-accent' : 'border-slate-200')}>
                  <div className="flex items-start gap-3">
                    <div className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl ring-1 ring-inset', S.cls)}><S.icon size={18} /></div>
                    <div className="min-w-0 flex-1"><p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{S.name} · step {i + 1}</p>
                      <select disabled={!editable} className="mt-0.5 w-full bg-transparent text-sm font-semibold outline-none" value={s.label + '|' + s.detail} onChange={(e) => { const [label, detail] = e.target.value.split('|'); upd(cur.map((x) => (x.id === s.id ? { ...x, label, detail } : x))) }}>
                        {PRESET[s.type].map((p) => <option key={p.label + p.detail} value={p.label + '|' + p.detail}>{p.label} — {p.detail}</option>)}
                        {!PRESET[s.type].some((p) => p.label === s.label && p.detail === s.detail) && <option value={s.label + '|' + s.detail}>{s.label} — {s.detail}</option>}
                      </select></div>
                    {state === 'running' && <Loader2 size={18} className="animate-spin text-accent" />}{state === 'done' && <CheckCircle2 size={18} className="text-emerald-500" />}
                    {editable && state === 'idle' && <button onClick={() => upd(cur.filter((x) => x.id !== s.id))} className="rounded-lg p-1.5 text-slate-300 opacity-0 transition hover:bg-rose-50 hover:text-rose-500 group-hover:opacity-100"><Trash2 size={16} /></button>}
                  </div>
                </div>
              </div>) })}
            {editable && (<><div className="flex justify-center py-1.5"><ArrowDown size={18} className="text-slate-300" /></div>
              <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white/70 p-3"><p className="mb-2 text-center text-xs font-semibold text-slate-500">Add a step</p>
                <div className="grid grid-cols-2 gap-2">{(Object.keys(STEP_STYLE) as Step['type'][]).map((t) => { const S = STEP_STYLE[t]; return <button key={t} onClick={() => add(t)} className={cn('flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ring-1 ring-inset transition hover:brightness-95', S.cls)}><Plus size={14} />{S.name}</button> })}</div></div></>)}
            {run > cur.length && <div className="fade-in mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-center text-sm font-semibold text-emerald-700 ring-1 ring-emerald-200">✓ Dry run finished: all {cur.length} steps are set up in order.<span className="mt-1 block text-[12.5px] font-normal">This is a walkthrough. No messages were sent and no records changed.</span></div>}
          </div>
        </div>
      </div>
    </div>
  )
}

const workflows: Entity = {
  key: 'workflows', label: 'Workflow', plural: 'Workflows', icon: 'workflow', description: 'Your automations, with run counts, success rates and time saved.',
  titleField: 'name', subtitleField: 'trigger', autoCode: { field: 'code', prefix: 'WF-', pad: 3 },
  actions: [
    { label: 'Pause', icon: 'clock', tone: 'slate', when: (r) => r.status === 'Active', patch: () => ({ status: 'Paused' }) },
    { label: 'Activate', icon: 'play', tone: 'green', toast: 'Workflow is live', when: (r) => r.status !== 'Active', patch: () => ({ status: 'Active' }) },
  ],
  fields: [f.code('code', 'ID'), f.text('name', 'Workflow name', { required: true }), f.sel('trigger', 'Trigger', TRIGGERS, { filter: true, required: true }), f.ref('owner', 'Owner', 'employees'), f.num('runs', 'Total runs'), f.pct('successRate', 'Success rate'), f.num('hoursSaved', 'Hours saved / month'), f.date('lastRun', 'Last run'), f.sel('status', 'Status', ['Active', 'Paused', 'Draft'], { tabs: true }), f.hidden('stepsJson', 'Steps', 'text')],
  seed: (r) => ([['Auto-remind overdue invoices', 'Invoice Overdue'], ['Welcome & assign new leads', 'New Lead Created'], ['Reorder alert to purchase team', 'Stock Below Reorder'], ['Leave approval routing', 'Leave Requested'], ['PO above ₹1L needs director approval', 'PO Created'], ['Escalate stuck approvals', 'Approval Pending'], ['Customer onboarding form → CRM', 'Form Submitted'], ['Quarterly price review nudge', 'PO Created']] as const).map(([name, trigger], i) => ({
    name, trigger, owner: id('employees', N.employees, r), runs: r.int(40, 1800), successRate: r.int(91, 100), hoursSaved: r.int(6, 38), lastRun: r.day(-r.int(0, 5)), status: i === 7 ? 'Draft' : i === 5 ? 'Paused' : 'Active',
    stepsJson: JSON.stringify(DEFAULT_STEPS[trigger] ?? [{ id: 's1', type: 'action', label: 'Create task', detail: 'Assign to Sales Manager' }, { id: 's2', type: 'condition', label: 'If amount is above', detail: '₹50,000' }, { id: 's3', type: 'approval', label: 'Request approval', detail: 'L2 Director' }, { id: 's4', type: 'action', label: 'Send email', detail: 'To: accounts team' }]),
  })),
}

const runs: Entity = {
  key: 'runs', label: 'Run', plural: 'Run History', icon: 'activity', description: 'Every execution, with outcome and duration — fully auditable.',
  titleField: 'code', subtitleField: 'workflow', autoCode: { field: 'code', prefix: 'RUN-', pad: 4 }, defaultSort: { key: 'startedAt', dir: 'desc' },
  fields: [f.code('code', 'Run'), f.ref('workflow', 'Workflow', 'workflows', { required: true }), f.date('startedAt', 'Date', { required: true }), f.sel('status', 'Outcome', ['Success', 'Failed', 'Running'], { tabs: true }), f.num('durationSec', 'Duration (s)'), f.text('detail', 'Detail')],
  seed: (r) => A(44).map(() => { const fail = r.chance(0.12); return { workflow: id('workflows', 8, r), startedAt: r.day(-r.int(0, 170)), status: fail ? 'Failed' : 'Success', durationSec: r.int(1, 14), detail: fail ? r.pick(['WhatsApp API timeout', 'Tally connection refused', 'Missing customer phone number']) : r.pick(['All steps completed', '3 reminders sent', 'Task created & assigned', 'Approval routed to L2']) } }),
}

const integrations: Entity = {
  key: 'integrations', label: 'Integration', plural: 'Integrations', icon: 'plug', description: 'Connect the tools you already use. Your workflows can read from and write to them.',
  titleField: 'name', subtitleField: 'category', defaultSort: { key: 'status', dir: 'asc' },
  actions: [
    { label: 'Disconnect', icon: 'plug', tone: 'slate', when: (r) => r.status === 'Connected', patch: () => ({ status: 'Disconnected' }) },
    { label: 'Connect', icon: 'plug', tone: 'green', toast: 'Marked as connected (demo: no data moves yet)', when: (r) => r.status !== 'Connected', patch: () => ({ status: 'Connected', lastSync: todayISO() }) },
  ],
  fields: [f.text('name', 'App', { required: true }), f.sel('category', 'Category', ['Messaging', 'Accounting', 'Payments', 'Email', 'Spreadsheet', 'Storage'], { filter: true }), f.sel('status', 'Status', ['Connected', 'Disconnected'], { tabs: true }), f.date('lastSync', 'Last sync'), f.text('account', 'Account')],
  seed: (r) => [['WhatsApp Business', 'Messaging'], ['Tally Prime', 'Accounting'], ['Zoho Books', 'Accounting'], ['Razorpay', 'Payments'], ['Gmail', 'Email'], ['Google Sheets', 'Spreadsheet'], ['Google Drive', 'Storage'], ['Slack', 'Messaging']].map(([name, category], i) => ({ name, category, status: i === 2 || i === 7 ? 'Disconnected' : 'Connected', lastSync: r.day(-r.int(0, 3)), account: i % 2 ? 'accounts@demo.transformbiz.in' : 'ops@demo.transformbiz.in' })),
}

export const workflow: ModuleDef = {
  id: 'workflow', name: 'Custom Workflow Automation', short: 'Workflows', icon: 'workflow', accent: "#4B6B12", homeLabel: "Automation room", quote: "Half my team's day is copying data between sheets and chasing people.", proof: [{ big: "40–60%", label: "less manual work" }, { big: "Yours", label: "built around your business" }],
  tagline: "Software that fits your business — not the other way round. Build no-code workflows and connect the tools you already use.",
  problem: "Off-the-shelf software doesn't match your unique processes", results: '40–60% reduction in manual work | Built specifically for YOUR business',
  features: ['No-code workflow builder', 'Full customization capability', 'Integration with your tools', 'Scales with your business'],
  entities: [workflows, runs, integrations, employees],
  pages: [{ path: 'builder', label: 'Workflow Builder', icon: 'branch', element: <Builder /> }],
  dashboard: [
    { type: 'kpi', label: 'Active workflows', entity: 'workflows', agg: 'count', where: (r) => r.status === 'Active', icon: 'workflow', tone: 'blue', hint: 'Running right now' },
    { type: 'kpi', label: 'Automated runs', entity: 'workflows', agg: 'sum', field: 'runs', icon: 'zap', tone: 'violet', hint: 'Lifetime executions' },
    { type: 'kpi', label: 'Hours saved / month', entity: 'workflows', agg: 'sum', field: 'hoursSaved', where: (r) => r.status === 'Active', icon: 'clock', tone: 'green', hint: 'Manual work removed' },
    { type: 'kpi', label: 'Avg. success rate', entity: 'workflows', agg: 'avg', field: 'successRate', format: 'percent', icon: 'check', tone: 'teal', hint: 'Across all workflows' },
    { type: 'chart', kind: 'bar', title: 'Automation runs', subtitle: 'Outcome by month', entity: 'runs', by: 'startedAt', bucket: 'month', split: 'status', agg: 'count', span: 8 },
    { type: 'chart', kind: 'pie', title: 'Workflows by trigger', entity: 'workflows', by: 'trigger', agg: 'count', span: 4 },
    { type: 'list', title: 'Recent failures to review', entity: 'runs', where: (r) => r.status === 'Failed', sort: { key: 'startedAt', dir: 'desc' }, primary: 'workflow', secondary: 'detail', badge: 'status', span: 6 },
    { type: 'list', title: 'Connected apps', entity: 'integrations', primary: 'name', secondary: 'category', badge: 'status', limit: 6, span: 6 },
  ],
}

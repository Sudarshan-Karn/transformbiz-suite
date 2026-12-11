import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowDown, GitBranch, Hourglass, Play, Plus, Save, ShieldCheck, Trash2, Zap, CheckCircle2, Loader2, XCircle, MinusCircle } from 'lucide-react'
import type { Entity, ModuleDef, Alert } from '@tb/core'
import { Badge, Button, PageHeader, saveRow, useAuth, useRows, getRows, cn, todayISO, daysBetween, money } from '@tb/core'
import { f, N, A, id } from './h'
import { employees } from './common'

export type Step = { id: string; type: 'condition' | 'action' | 'delay' | 'approval'; label: string; detail: string }
const TRIGGERS = ['New Lead Created', 'Invoice Overdue', 'Stock Below Reorder', 'Leave Requested', 'PO Created', 'Approval Pending', 'Form Submitted']
const PRESET: Record<Step['type'], { label: string; detail: string }[]> = {
  condition: [{ label: 'If amount is above', detail: '₹50,000' }, { label: 'If customer type is', detail: 'Distributor' }, { label: 'If days overdue exceed', detail: '15 days' }],
  action: [{ label: 'Send WhatsApp message', detail: 'Template: payment_reminder' }, { label: 'Create task', detail: 'Assign to Sales Manager' }, { label: 'Send email', detail: 'To: accounts team' }, { label: 'Update record', detail: 'Set status = In Review' }, { label: 'Push to Tally', detail: 'Voucher sync' }],
  delay: [{ label: 'Wait', detail: '24 hours' }, { label: 'Wait', detail: '3 days' }],
  approval: [{ label: 'Request approval', detail: 'L2 Director' }, { label: 'Request approval', detail: 'L1 Manager' }],
}
export const STEP_STYLE: Record<Step['type'], { icon: any; cls: string; name: string; hint: string }> = {
  condition: { icon: GitBranch, cls: 'bg-amber-50 text-amber-700 ring-amber-200', name: 'Condition', hint: 'e.g. ₹50,000, 7 days, Distributor' },
  action: { icon: Zap, cls: 'bg-sky-50 text-sky-700 ring-sky-200', name: 'Action', hint: 'Template, person or field to set' },
  delay: { icon: Hourglass, cls: 'bg-slate-100 text-slate-600 ring-slate-200', name: 'Delay', hint: 'e.g. 24 hours, 3 days' },
  approval: { icon: ShieldCheck, cls: 'bg-violet-50 text-violet-700 ring-violet-200', name: 'Approval', hint: 'Who approves' },
}
const S = (sid: string, type: Step['type'], label: string, detail: string): Step => ({ id: sid, type, label, detail })

export type Recipe = { name: string; trigger: string; area: string; saves: number; why: string; steps: Step[] }
/** Ready-made automations for Indian SMEs. One click makes a draft the owner can adjust in the builder. */
export const RECIPES: Recipe[] = [
  { name: 'Chase overdue invoices on WhatsApp', trigger: 'Invoice Overdue', area: 'Collections', saves: 18, why: 'A polite WhatsApp at 7 days, a firmer email 3 days later, then a manager calls.',
    steps: [S('s1', 'condition', 'If days overdue exceed', '7 days'), S('s2', 'action', 'Send WhatsApp message', 'Template: payment_reminder'), S('s3', 'delay', 'Wait', '3 days'), S('s4', 'action', 'Send email', 'Firm reminder to customer'), S('s5', 'approval', 'Request approval', 'L1 Manager: call the customer')] },
  { name: 'Reorder alert to the purchase team', trigger: 'Stock Below Reorder', area: 'Stock', saves: 9, why: 'A task and a WhatsApp to purchase the moment an item hits its reorder level.',
    steps: [S('s1', 'action', 'Create task', 'Assign to Purchase Manager'), S('s2', 'action', 'Update record', 'Set status = Reorder raised'), S('s3', 'action', 'Send WhatsApp message', 'Template: reorder_alert')] },
  { name: 'Big POs need the director', trigger: 'PO Created', area: 'Purchase', saves: 6, why: 'Orders above ₹1,00,000 wait for the director; smaller ones go straight through.',
    steps: [S('s1', 'condition', 'If amount is above', '₹1,00,000'), S('s2', 'approval', 'Request approval', 'L2 Director'), S('s3', 'action', 'Send email', 'To: supplier with the PO')] },
  { name: 'Welcome and assign every new lead', trigger: 'New Lead Created', area: 'Sales', saves: 12, why: 'The lead gets a WhatsApp hello in minutes and a salesperson gets the follow-up.',
    steps: [S('s1', 'action', 'Send WhatsApp message', 'Template: welcome_lead'), S('s2', 'action', 'Create task', 'Assign to Sales Manager'), S('s3', 'delay', 'Wait', '24 hours'), S('s4', 'action', 'Create task', 'Follow-up call if no reply')] },
  { name: 'Leave approval routing', trigger: 'Leave Requested', area: 'HR', saves: 5, why: 'Manager approves, HR is told and the record updates. Nobody forwards emails.',
    steps: [S('s1', 'approval', 'Request approval', 'L1 Manager'), S('s2', 'action', 'Update record', 'Set status = Approved'), S('s3', 'action', 'Send email', 'To: HR team')] },
  { name: 'Send paid invoices to Tally', trigger: 'Invoice Overdue', area: 'Accounts', saves: 10, why: 'Receipts reach Tally as vouchers, so the books match the bank.',
    steps: [S('s1', 'condition', 'If amount is above', '₹0'), S('s2', 'action', 'Push to Tally', 'Receipt voucher')] },
]
const EXTRA: Recipe[] = [
  { name: 'Escalate stuck approvals', trigger: 'Approval Pending', area: 'Ops', saves: 7, why: '', steps: [S('s1', 'delay', 'Wait', '24 hours'), S('s2', 'action', 'Send WhatsApp message', 'Template: approval_nudge'), S('s3', 'approval', 'Request approval', 'L2 Director')] },
  { name: 'Customer onboarding form → CRM', trigger: 'Form Submitted', area: 'Sales', saves: 8, why: '', steps: [S('s1', 'action', 'Update record', 'Create customer in CRM'), S('s2', 'action', 'Send email', 'Welcome pack to customer')] },
]

/** Sample records for a test run. Some pass every step, some stop at a condition, one fails, so the test shows what would really happen. */
type Sample = { label: string; name: string; party: string; amount: number; daysOverdue?: number; customerType?: string; phone?: string; email?: string }
const SAMPLES: Record<string, Sample[]> = {
  'Invoice Overdue': [
    { label: 'INV-0042 · Balaji Traders · 12 days late', name: 'INV-0042', party: 'Balaji Traders', amount: 48500, daysOverdue: 12, customerType: 'Distributor', phone: '+91 98201 44120', email: 'accounts@balajitraders.example' },
    { label: 'INV-0051 · Om Textiles · 4 days late', name: 'INV-0051', party: 'Om Textiles', amount: 126000, daysOverdue: 4, customerType: 'Retailer', phone: '+91 99300 21877', email: 'om@omtextiles.example' },
    { label: 'INV-0038 · Sai Polymers · no phone on file', name: 'INV-0038', party: 'Sai Polymers', amount: 73250, daysOverdue: 21, customerType: 'Distributor', phone: '', email: 'billing@saipolymers.example' },
  ],
  'PO Created': [
    { label: 'PO-0031 · Prime Packaging · ₹1,48,000', name: 'PO-0031', party: 'Prime Packaging', amount: 148000, phone: '+91 98111 20456', email: 'sales@primepack.example' },
    { label: 'PO-0032 · Star Metals · ₹42,000', name: 'PO-0032', party: 'Star Metals', amount: 42000, phone: '+91 97690 33110', email: 'orders@starmetals.example' },
  ],
  'Stock Below Reorder': [{ label: 'Bearing 6205 · 18 left, reorder at 40', name: 'Bearing 6205', party: 'Purchase team', amount: 12600, phone: '+91 98200 11223', email: 'purchase@demo.example' }],
  'New Lead Created': [
    { label: 'Ganga Agro · from IndiaMART', name: 'Lead: Ganga Agro', party: 'Ganga Agro', amount: 250000, customerType: 'Distributor', phone: '+91 90040 88123', email: 'info@gangaagro.example' },
    { label: 'Royal Foods · website form, no phone', name: 'Lead: Royal Foods', party: 'Royal Foods', amount: 80000, customerType: 'Retailer', phone: '', email: 'hello@royalfoods.example' },
  ],
}
const sampleFor = (t: string): Sample[] => SAMPLES[t] ?? [{ label: `${t} · sample record`, name: 'Sample record', party: 'Neha Kapoor', amount: 60000, daysOverdue: 0, customerType: 'Staff', phone: '+91 98765 43210', email: 'neha@demo.example' }]
const firstNum = (s: string) => +(s.replace(/,/g, '').match(/\d+(\.\d+)?/)?.[0] ?? 0)
const tallyOn = () => getRows('integrations').find((i) => i.name === 'Tally Prime')?.status === 'Connected'

type Outcome = { state: 'ok' | 'stop' | 'fail' | 'skip'; text: string; fix?: string }
/** Work out what each step would do with the sample record, without sending anything. */
function simulate(steps: Step[], s: Sample): Outcome[] {
  const out: Outcome[] = []; let halted = false
  for (const st of steps) {
    if (halted) { out.push({ state: 'skip', text: 'Not reached' }); continue }
    let o: Outcome
    if (st.type === 'condition') {
      const n = firstNum(st.detail)
      const isAmt = /amount/i.test(st.label), isDays = /overdue/i.test(st.label), isType = /type/i.test(st.label)
      const pass = isAmt ? s.amount > n : isDays ? (s.daysOverdue ?? 0) > n : isType ? (s.customerType ?? '').toLowerCase() === st.detail.trim().toLowerCase() : true
      const val = isAmt ? money(s.amount) : isDays ? `${s.daysOverdue ?? 0} days overdue` : s.customerType ?? 'no type'
      o = pass ? { state: 'ok', text: `Yes: ${val}. Carries on.` } : { state: 'stop', text: `No: ${val}. The automation stops here and does nothing more, which is right for this record.` }
    } else if (st.type === 'action') {
      if (/whatsapp/i.test(st.label)) o = s.phone ? { state: 'ok', text: `WhatsApp to ${s.party} (${s.phone}): “Hello ${s.party}, ${s.name} for ${money(s.amount)}${s.daysOverdue ? ` is ${s.daysOverdue} days overdue` : ''}. You can pay by UPI or bank transfer, or reply here to talk to us.”` } : { state: 'fail', text: `Can’t send: ${s.party} has no phone number.`, fix: `Add a mobile number to ${s.party}, or add a condition before this step that skips records without one.` }
      else if (/email/i.test(st.label)) o = s.email ? { state: 'ok', text: `Email to ${s.email}: ${st.detail}.` } : { state: 'fail', text: `Can’t send: no email address for ${s.party}.`, fix: 'Add an email address to the record.' }
      else if (/tally/i.test(st.label)) o = tallyOn() ? { state: 'ok', text: `${st.detail} for ${money(s.amount)} goes to Tally Prime.` } : { state: 'fail', text: 'Tally Prime is not connected.', fix: 'Connect Tally Prime under Integrations, then test again.' }
      else if (/task/i.test(st.label)) o = { state: 'ok', text: `Task “${st.detail}” for ${s.name}.` }
      else o = { state: 'ok', text: `${st.detail} on ${s.name}.` }
    } else if (st.type === 'delay') o = { state: 'ok', text: `Waits ${st.detail}. Skipped in a test so you see the rest now.` }
    else o = { state: 'ok', text: `${st.detail} is asked to approve ${s.name} (${money(s.amount)}). Later steps wait for a yes.` }
    if (o.state === 'stop' || o.state === 'fail') halted = true
    out.push(o)
  }
  return out
}

const parse = (s?: string): Step[] => { try { return JSON.parse(s ?? '[]') } catch { return [] } }

function Builder() {
  const rows = useRows('workflows'); const { user, can } = useAuth()
  const [params] = useSearchParams()
  const ent = useMemo(() => workflows, [])
  const [sel, setSel] = useState(params.get('wf') ?? rows[0]?.id)
  const wf = rows.find((r) => r.id === sel) ?? rows[0]
  const [steps, setSteps] = useState<Step[] | null>(null)
  const [trigger, setTrigger] = useState<string | null>(null)
  const [sample, setSample] = useState(0)
  const [result, setResult] = useState<Outcome[] | null>(null)
  const [running, setRunning] = useState(-1)
  const [saved, setSaved] = useState(false)
  const editable = can(ent, 'edit')
  const cur: Step[] = steps ?? parse(wf?.stepsJson)
  const trg = trigger ?? wf?.trigger
  const samples = sampleFor(trg)
  const si = Math.min(sample, samples.length - 1)
  const pick = (wid: string) => { setSel(wid); setSteps(null); setTrigger(null); setResult(null); setSample(0) }
  const upd = (s: Step[]) => { setSteps(s); setSaved(false); setResult(null) }
  const add = (type: Step['type']) => upd([...cur, { id: 's' + Date.now().toString(36), type, ...PRESET[type][0] }])
  const test = async () => {
    const res = simulate(cur, samples[si]); setResult(null)
    for (let i = 0; i < cur.length; i++) { setRunning(i); await new Promise((r) => setTimeout(r, 360)); if (res[i].state !== 'ok') break }
    setRunning(-1); setResult(res)
  }
  if (!wf) return null
  const verdict = result && (result.some((o) => o.state === 'fail') ? 'fail' : result.some((o) => o.state === 'stop') ? 'stop' : 'ok')
  return (
    <div className="fade-in">
      <PageHeader kicker="Custom Workflow Automation" title="Workflow builder" subtitle="Pick what starts it, then chain conditions, actions, waits and approvals. Test it on a real-looking record before it goes live."
        actions={<><Button onClick={test} icon="play" disabled={running >= 0}>Test on sample</Button><Button variant="primary" disabled={!editable} onClick={() => { saveRow(ent, { ...wf, trigger: trg, stepsJson: JSON.stringify(cur) }, user!.name); setSaved(true) }}><Save size={16} />{saved ? 'Saved ✓' : 'Save workflow'}</Button></>} />
      {!editable && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-800 ring-1 ring-amber-200">Your role can view this workflow but not change it. Switch to Manager or Owner to edit.</p>}
      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <div className="card h-fit p-2">
          <p className="kicker px-3 py-2">Your workflows</p>
          {rows.map((w) => <button key={w.id} onClick={() => pick(w.id)} className={cn('flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition', w.id === wf.id ? 'bg-accent-soft' : 'hover:bg-paper')}><span className="min-w-0"><span className="block truncate text-[13.5px] font-medium">{w.name}</span><span className="block truncate text-xs text-mute">{w.trigger}</span></span><Badge value={w.status} /></button>)}
        </div>
        <div className="card p-5 sm:p-8" style={{ backgroundImage: 'radial-gradient(#e3e7ef 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
          <div className="mx-auto max-w-xl">
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-surface px-3 py-2 ring-1 ring-line">
              <span className="kicker">Test with</span>
              <select aria-label="Sample record" className="min-w-0 flex-1 bg-transparent text-[13px] font-medium outline-none" value={si} onChange={(e) => { setSample(+e.target.value); setResult(null) }}>{samples.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}</select>
            </div>
            <div className="rounded-xl border-2 border-line2 bg-surface p-4 shadow-sm">
              <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-lg bg-emerald-50 text-emerald-700"><Play size={18} /></div>
                <div className="flex-1"><p className="kicker !text-emerald-700">When this happens</p>
                  <select aria-label="Trigger" disabled={!editable} className="mt-0.5 w-full bg-transparent text-sm font-semibold outline-none" value={trg} onChange={(e) => { setTrigger(e.target.value); setSaved(false); setResult(null); setSample(0) }}>{TRIGGERS.map((t) => <option key={t}>{t}</option>)}</select></div>
                {result && <CheckCircle2 size={18} className="text-emerald-600" />}</div>
            </div>
            {cur.map((s, i) => { const St = STEP_STYLE[s.type]; const o = result?.[i]; const isRun = running === i; return (
              <div key={s.id}>
                <div className="flex justify-center py-1.5"><ArrowDown size={18} className="text-faint" /></div>
                <div className={cn('group rounded-xl border-2 bg-surface p-4 shadow-sm transition', isRun ? 'border-accent' : o?.state === 'fail' ? 'border-red-300' : o?.state === 'stop' ? 'border-amber-300' : 'border-line2', o?.state === 'skip' && 'opacity-50')}>
                  <div className="flex items-start gap-3">
                    <div className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-lg ring-1 ring-inset', St.cls)}><St.icon size={18} /></div>
                    <div className="min-w-0 flex-1"><p className="kicker">{St.name} · step {i + 1}</p>
                      <select aria-label={`Step ${i + 1}`} disabled={!editable} className="mt-0.5 w-full bg-transparent text-sm font-semibold outline-none" value={s.label} onChange={(e) => { const p = PRESET[s.type].find((x) => x.label === e.target.value); upd(cur.map((x) => (x.id === s.id ? { ...x, label: e.target.value, detail: p?.detail ?? x.detail } : x))) }}>
                        {[...new Set(PRESET[s.type].map((p) => p.label))].map((l) => <option key={l}>{l}</option>)}
                        {!PRESET[s.type].some((p) => p.label === s.label) && <option>{s.label}</option>}
                      </select>
                      <input disabled={!editable} aria-label={`Step ${i + 1} detail`} className="input mt-1.5 !py-1.5 text-[13px]" value={s.detail} placeholder={St.hint} onChange={(e) => upd(cur.map((x) => (x.id === s.id ? { ...x, detail: e.target.value } : x)))} />
                      {o && o.state !== 'skip' && <p className={cn('mt-2 rounded-md px-2.5 py-1.5 text-[12.5px] leading-snug', o.state === 'ok' ? 'bg-emerald-50 text-emerald-900' : o.state === 'stop' ? 'bg-amber-50 text-amber-900' : 'bg-red-50 text-red-900')}>{o.text}{o.fix && <span className="mt-0.5 block font-medium">Fix: {o.fix}</span>}</p>}
                    </div>
                    {isRun && <Loader2 size={18} className="animate-spin text-accent" />}
                    {o?.state === 'ok' && <CheckCircle2 size={18} className="text-emerald-600" />}{o?.state === 'fail' && <XCircle size={18} className="text-red-600" />}{o?.state === 'stop' && <MinusCircle size={18} className="text-amber-600" />}
                    {editable && !result && running < 0 && <button aria-label="Remove step" onClick={() => upd(cur.filter((x) => x.id !== s.id))} className="rounded-md p-1.5 text-faint opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 focus:opacity-100"><Trash2 size={16} /></button>}
                  </div>
                </div>
              </div>) })}
            {editable && (<><div className="flex justify-center py-1.5"><ArrowDown size={18} className="text-faint" /></div>
              <div className="rounded-xl border-2 border-dashed border-line2 bg-surface/70 p-3"><p className="mb-2 text-center text-xs font-semibold text-mute">Add a step</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{(Object.keys(STEP_STYLE) as Step['type'][]).map((t) => { const St = STEP_STYLE[t]; return <button key={t} onClick={() => add(t)} className={cn('flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ring-1 ring-inset transition hover:brightness-95', St.cls)}><Plus size={14} />{St.name}</button> })}</div></div></>)}
            {verdict && <div role="status" className={cn('fade-in mt-4 rounded-lg px-4 py-3 text-center text-sm font-semibold ring-1', verdict === 'ok' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : verdict === 'stop' ? 'bg-amber-50 text-amber-900 ring-amber-200' : 'bg-red-50 text-red-800 ring-red-200')}>
              {verdict === 'ok' ? '✓ Every step works for this record.' : verdict === 'stop' ? 'The condition stopped this record, so nothing was sent. Pick another sample to see the full path.' : 'This record would fail. Fix the step marked in red, or add a condition before it.'}
              <span className="mt-1 block text-[12.5px] font-normal">Test only: no messages were sent and no records changed.</span></div>}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Make a draft workflow from a recipe and return its id. */
export function draftFromRecipe(r: Recipe, user: string) {
  return saveRow(workflows, { name: r.name, trigger: r.trigger, owner: 'employees-1', runs: 0, successRate: 0, hoursSaved: r.saves, status: 'Draft', stepsJson: JSON.stringify(r.steps) }, user, 'created from a recipe').id as string
}

/** Recipe gallery page: every ready-made automation, one click to a draft. */
function Recipes() {
  const { user, can } = useAuth(); const nav = useNavigate()
  return (
    <div className="fade-in">
      <PageHeader kicker="Custom Workflow Automation" title="Ready-made recipes" subtitle="Automations Indian businesses use every day. Pick one, adjust the details, test it on a sample record, then switch it on." />
      <RecipeCards onUse={can(workflows, 'create') ? (r) => nav(`/m/workflow/p/builder?wf=${draftFromRecipe(r, user!.name)}`) : undefined} />
    </div>
  )
}
export function RecipeCards({ onUse, limit }: { onUse?: (r: Recipe) => void; limit?: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
      {RECIPES.slice(0, limit ?? RECIPES.length).map((r) => (
        <div key={r.name} className="card flex flex-col p-4">
          <p className="kicker !text-accent-ink">{r.area} · saves about {r.saves} hrs a month</p>
          <p className="mt-1 text-[15px] font-semibold leading-snug">{r.name}</p>
          <p className="mt-1 text-[12.5px] leading-snug text-mute">{r.why}</p>
          <div className="mt-3 flex flex-wrap items-center gap-1">{r.steps.map((s) => { const St = STEP_STYLE[s.type]; return <span key={s.id} title={`${s.label}: ${s.detail}`} className={cn('grid h-6 w-6 place-items-center rounded-md ring-1 ring-inset', St.cls)}><St.icon size={13} /></span> })}<span className="ml-1 text-[11.5px] text-faint">when {r.trigger.toLowerCase()}</span></div>
          {onUse && <div className="mt-auto pt-3"><Button onClick={() => onUse(r)} className="w-full justify-center">Use this recipe</Button></div>}
        </div>
      ))}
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
  seed: (r) => [...RECIPES, ...EXTRA].map((x, i) => ({
    name: x.name, trigger: x.trigger, owner: id('employees', N.employees, r), runs: r.int(40, 1800), successRate: r.int(91, 100), hoursSaved: x.saves + r.int(0, 8), lastRun: r.day(-r.int(0, 5)),
    status: i === 7 ? 'Draft' : i === 5 ? 'Paused' : 'Active', stepsJson: JSON.stringify(x.steps),
  })),
}

/** Why a run failed, what fixes it, and whether a plain retry can work. */
export const FAILURES: Record<string, { fix: string; retry: 'ok' | 'data' | 'tally' }> = {
  'WhatsApp API timeout': { fix: 'WhatsApp was slow to answer. A retry usually goes through.', retry: 'ok' },
  'Tally connection refused': { fix: 'Tally Prime has to be open on the office PC with the connector running, and connected here.', retry: 'tally' },
  'Missing customer phone number': { fix: 'Add a mobile number to the customer, then retry.', retry: 'data' },
}
/** Retry a failed run honestly: it only succeeds when the cause is gone. */
export function retryRun(r: Record<string, any>, save: (key: string, row: Record<string, any>) => void): { ok: boolean; why: string } {
  const cause = FAILURES[String(r.detail).split(' · ')[0]]
  if (cause?.retry === 'data') return { ok: false, why: 'Still failing: the customer has no phone number. Add one, then retry.' }
  if (cause?.retry === 'tally' && !tallyOn()) return { ok: false, why: 'Still failing: Tally Prime isn’t connected. Connect it under Integrations first.' }
  save('runs', { workflow: r.workflow, startedAt: todayISO(), status: 'Success', durationSec: 4, detail: `Retry of ${r.code}: all steps completed` })
  save('runs', { ...r, status: 'Resolved', detail: `${r.detail} · fixed by retry` })
  return { ok: true, why: 'Retried, and the run went through.' }
}

const runs: Entity = {
  key: 'runs', label: 'Run', plural: 'Run History', icon: 'activity', description: 'Every execution, with outcome, reason and duration: fully auditable.',
  titleField: 'code', subtitleField: 'workflow', autoCode: { field: 'code', prefix: 'RUN-', pad: 4 }, defaultSort: { key: 'startedAt', dir: 'desc' },
  fields: [f.code('code', 'Run'), f.ref('workflow', 'Workflow', 'workflows', { required: true }), f.date('startedAt', 'Date', { required: true }), f.sel('status', 'Outcome', ['Success', 'Failed', 'Resolved', 'Running'], { tabs: true }), f.num('durationSec', 'Duration (s)'), f.text('detail', 'Detail')],
  seed: (r) => A(60).map((i) => {
    const age = i < 26 ? r.int(0, 29) : r.int(30, 170)
    const forced = i === 2 ? 'Missing customer phone number' : i === 5 ? 'WhatsApp API timeout' : i === 9 ? 'Tally connection refused' : ''
    const fail = !!forced || r.chance(0.08)
    const err = forced || r.pick(Object.keys(FAILURES))
    const wf = i === 2 || i === 5 ? 'workflows-1' : i === 9 ? 'workflows-6' : id('workflows', 8, r)
    return { workflow: wf, startedAt: r.day(-(forced ? [0, 1, 2][[2, 5, 9].indexOf(i)] : age)), status: fail ? (age > 14 && !forced ? 'Resolved' : 'Failed') : 'Success', durationSec: r.int(1, 14), detail: fail ? err : r.pick(['All steps completed', '3 reminders sent', 'Task created & assigned', 'Approval routed to L2']) }
  }),
}

const integrations: Entity = {
  key: 'integrations', label: 'Integration', plural: 'Integrations', icon: 'plug', description: 'Connect the tools you already use. Your workflows can read from and write to them.',
  titleField: 'name', subtitleField: 'category', defaultSort: { key: 'status', dir: 'asc' },
  actions: [
    { label: 'Disconnect', icon: 'plug', tone: 'slate', when: (r) => r.status === 'Connected', patch: () => ({ status: 'Disconnected' }) },
    { label: 'Connect', icon: 'plug', tone: 'green', toast: 'Marked as connected (demo: no data moves yet)', when: (r) => r.status !== 'Connected', patch: () => ({ status: 'Connected', lastSync: todayISO() }) },
  ],
  fields: [f.text('name', 'App', { required: true }), f.sel('category', 'Category', ['Messaging', 'Accounting', 'Payments', 'Email', 'Spreadsheet', 'Storage'], { filter: true }), f.sel('status', 'Status', ['Connected', 'Disconnected'], { tabs: true }), f.date('lastSync', 'Last sync'), f.text('account', 'Account')],
  seed: (r) => [['WhatsApp Business', 'Messaging'], ['Tally Prime', 'Accounting'], ['Zoho Books', 'Accounting'], ['Razorpay', 'Payments'], ['Gmail', 'Email'], ['Google Sheets', 'Spreadsheet'], ['Google Drive', 'Storage'], ['Slack', 'Messaging']].map(([name, category], i) => ({ name, category, status: i === 1 || i === 2 || i === 7 ? 'Disconnected' : 'Connected', lastSync: r.day(-r.int(0, 3)), account: i % 2 ? 'accounts@demo.transformbiz.in' : 'ops@demo.transformbiz.in' })),
}

const wname = (wid: string) => getRows('workflows').find((w) => w.id === wid)?.name ?? 'A workflow'
/** What needs the automation owner today. Feeds the top-bar bell and the alerts panel on the automation room. */
export function workflowAlerts(): Alert[] {
  const out: Alert[] = [], t = todayISO()
  for (const r of getRows('runs').filter((r) => r.status === 'Failed' && daysBetween(r.startedAt, t) <= 14)) out.push({ id: `wf-fail-${r.id}`, level: FAILURES[r.detail]?.retry === 'ok' ? 'warn' : 'critical', title: `${wname(r.workflow)} failed: ${String(r.detail).toLowerCase()}`, detail: FAILURES[r.detail]?.fix, due: r.startedAt, to: '/m/workflow#failures' })
  const tally = getRows('integrations').find((i) => i.name === 'Tally Prime')
  const usesTally = getRows('workflows').filter((w) => w.status !== 'Draft' && /Push to Tally/.test(w.stepsJson ?? ''))
  if (tally?.status !== 'Connected' && usesTally.length) out.push({ id: 'wf-tally-off', level: 'warn', title: `Tally Prime is disconnected and ${usesTally.length} workflow${usesTally.length > 1 ? 's' : ''} need${usesTally.length > 1 ? '' : 's'} it`, to: '/m/workflow/e/integrations' })
  for (const w of getRows('workflows').filter((w) => w.status === 'Paused')) out.push({ id: `wf-paused-${w.id}`, level: 'info', title: `${w.name} is paused`, detail: `it saved about ${w.hoursSaved} hrs a month when on`, to: '/m/workflow#automations' })
  for (const w of getRows('workflows').filter((w) => w.status === 'Draft')) out.push({ id: `wf-draft-${w.id}`, level: 'info', title: `${w.name} is a draft`, detail: 'test it, then switch it on', to: `/m/workflow/p/builder?wf=${w.id}` })
  return out
}

export const workflow: ModuleDef = {
  id: 'workflow', name: 'Custom Workflow Automation', short: 'Workflows', icon: 'workflow', accent: "#4B6B12", homeLabel: "Automation room", quote: "Half my team's day is copying data between sheets and chasing people.", proof: [{ big: "40–60%", label: "less manual work" }, { big: "Yours", label: "built around your business" }],
  tagline: 'Software that fits your business, not the other way round. Start from ready recipes, test on real-looking records, and connect the tools you already use.',
  problem: "Off-the-shelf software doesn't match your unique processes", results: '40–60% reduction in manual work | Built specifically for YOUR business',
  features: ['Ready-made recipes for Indian SMEs', 'No-code builder with conditions and approvals', 'Test on sample records before going live', 'Failed runs explained, with a fix', 'WhatsApp, Tally, Zoho, Razorpay and Google'],
  entities: [workflows, runs, integrations, employees],
  alerts: workflowAlerts,
  pages: [{ path: 'builder', label: 'Workflow Builder', icon: 'branch', element: <Builder /> }, { path: 'recipes', label: 'Recipes', icon: 'sparkles', element: <Recipes /> }],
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

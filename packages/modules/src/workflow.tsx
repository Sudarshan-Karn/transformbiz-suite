import type { Entity, ModuleDef, Alert } from '@tb/core'
import { getRows, todayISO, daysBetween, demoOnly } from '@tb/core'
import { f, N, A, id } from './h'
import { employees } from './common'
import { TRIGGERS, FAILURES, APPS, RECIPES, causeOf, sampleFor, seedWorkflows, usesApp } from './workflow-data'
import { Builder, Recipes } from './workflow-builder'
import { RunLog } from './workflow-runs'
import { AppsPage } from './workflow-apps'
import { toEmployee } from './nudge'

// Shared pieces live in workflow-data (no screens) and workflow-builder (builder, recipe cards); re-exported here for other modules.
export { RECIPES, STEP_STYLE, FAILURES, retryRun, simulate, traceRun, type Recipe, type Step } from './workflow-data'
export { RecipeCards, draftFromRecipe } from './workflow-builder'

const workflows: Entity = {
  key: 'workflows', label: 'Workflow', plural: 'Workflows', icon: 'workflow', description: 'Your automations, with run counts, success rates and time saved. Open one in the builder to change or test it.',
  nudge: (r) => toEmployee(r.owner, `Workflow: ${r.name}`, `About the workflow "${r.name}" you own: it is ${String(r.status || 'live').toLowerCase()}. Please check it today and tell me if anything needs fixing or switching on.`, r.name),
  titleField: 'name', subtitleField: 'trigger', autoCode: { field: 'code', prefix: 'WF-', pad: 3 },
  actions: [
    { label: 'Pause', icon: 'clock', tone: 'slate', when: (r) => r.status === 'Active', patch: () => ({ status: 'Paused' }) },
    { label: 'Activate', icon: 'play', tone: 'green', toast: 'Workflow is live', when: (r) => r.status !== 'Active', patch: () => ({ status: 'Active' }) },
  ],
  fields: [
    f.code('code', 'ID'), f.text('name', 'Workflow name', { required: true }), f.sel('trigger', 'Starts when', TRIGGERS, { filter: true, required: true }), f.ref('owner', 'Owner', 'employees'),
    f.num('runs', 'Total runs'), f.pct('successRate', 'Success rate'), f.num('hoursSaved', 'Hours saved / month'), f.date('lastRun', 'Last run'),
    f.sel('status', 'Status', ['Active', 'Paused', 'Draft'], { tabs: true }),
    { key: 'autoRetry', label: 'Retry failed runs automatically', type: 'boolean', hideInTable: true, hint: 'Up to 3 tries, 5, 15 and 60 minutes apart' },
    f.sel('notifyOnFail', 'When a run fails, tell me', ['Bell only', 'WhatsApp me', 'Email me'], { hideInTable: true }),
    f.hidden('stepsJson', 'Steps', 'text'), f.hidden('versionsJson', 'Versions', 'text'),
  ],
  seed: (r) => seedWorkflows(r, () => id('employees', N.employees, r)),
}

const runs: Entity = {
  key: 'runs', label: 'Run', plural: 'Run History', icon: 'activity', description: 'Every execution, with outcome, reason and duration. Open the run log to see each step and the data it sent.',
  nudge: (r) => { const w = getRows('workflows').find((x) => x.id === r.workflow); return r.status === 'Failed' && w ? toEmployee(w.owner, `Workflow failed: ${w.name}`, `The workflow "${w.name}" failed${r.record ? ` on ${r.record}` : ''}: ${String(r.detail || 'no reason given').toLowerCase()}. Please fix it and run it again today, so nothing is missed.`, w.name) : undefined },
  titleField: 'code', subtitleField: 'workflow', autoCode: { field: 'code', prefix: 'RUN-', pad: 4 }, defaultSort: { key: 'startedAt', dir: 'desc' },
  fields: [f.code('code', 'Run'), f.ref('workflow', 'Workflow', 'workflows', { required: true }), f.date('startedAt', 'Date', { required: true }), f.text('record', 'Record'), f.sel('status', 'Outcome', ['Success', 'Failed', 'Resolved', 'Running'], { tabs: true }), f.num('durationSec', 'Duration (s)'), f.text('detail', 'Detail')],
  seed: (r, get) => A(60).map((i) => {
    const age = i < 26 ? r.int(0, 29) : r.int(30, 170)
    const forced = i === 2 ? 'Missing customer phone number' : i === 5 ? 'WhatsApp API timeout' : i === 9 ? 'Tally connection refused' : ''
    const fail = !!forced || r.chance(0.08)
    const err = forced || r.pick(Object.keys(FAILURES))
    const wf = i === 2 || i === 5 ? 'workflows-1' : i === 9 ? 'workflows-6' : i % 6 === 1 ? r.pick(['workflows-9', 'workflows-10']) : id('workflows', 7, r)
    const trig = get('workflows').find((w) => w.id === wf)?.trigger ?? ''
    const pool = sampleFor(trig).filter((s) => s.phone !== '')
    const rec = i === 2 ? sampleFor(trig).find((s) => s.phone === '') ?? pool[0] : pool[r.int(0, Math.max(0, pool.length - 1))]
    return { workflow: wf, record: rec?.label ?? '', startedAt: r.day(-(forced ? [0, 1, 2][[2, 5, 9].indexOf(i)] : age)), status: fail ? (age > 14 && !forced ? 'Resolved' : 'Failed') : 'Success', durationSec: r.int(1, 14), detail: fail ? (age > 14 && !forced ? `${err} · fixed by retry` : err) : r.pick(['All steps completed', '3 reminders sent', 'Task created & assigned', 'Approval routed to L2']) }
  }),
}

/** Which apps start connected in the demo. Tally is off on purpose, so the owner sees what a broken connection looks like. */
const ON = new Set(['WhatsApp Business', 'Zoho Books', 'Google Sheets', 'Gmail', 'Shopify', 'Razorpay', 'IndiaMART', 'Shiprocket', 'Exotel', 'Google Calendar', 'Google Drive', 'Webhooks (any system)'])
const integrations: Entity = {
  key: 'integrations', label: 'Integration', plural: 'Integrations', icon: 'plug', description: 'Connect the tools you already use. Your workflows can read from and write to them.' + demoOnly(' In this demo, Connect only marks an app as connected; no data moves.'),
  titleField: 'name', subtitleField: 'category', defaultSort: { key: 'status', dir: 'asc' },
  actions: [
    { label: 'Disconnect', icon: 'plug', tone: 'slate', when: (r) => r.status === 'Connected', patch: () => ({ status: 'Disconnected' }) },
    { label: 'Connect', icon: 'plug', tone: 'green', toast: demoOnly('x') ? 'Marked as connected (demo: no data moves yet)' : 'Marked as connected', when: (r) => r.status !== 'Connected', patch: () => ({ status: 'Connected', lastSync: todayISO() }) },
  ],
  fields: [f.text('name', 'App', { required: true }), f.sel('category', 'Category', [...new Set(APPS.map((a) => a.cat))], { filter: true }), f.sel('status', 'Status', ['Connected', 'Disconnected'], { tabs: true }), f.date('lastSync', 'Last sync'), f.text('account', 'Account')],
  seed: (r) => APPS.map(({ name, cat: category }, i) => {
    const on = ON.has(name)
    return { name, category, status: on ? 'Connected' : 'Disconnected', lastSync: on ? r.day(-r.int(0, 3)) : '', account: on ? (i % 2 ? 'accounts@demo.transformbiz.in' : 'ops@demo.transformbiz.in') : '' }
  }),
}

const wname = (wid: string) => getRows('workflows').find((w) => w.id === wid)?.name ?? 'A workflow'
/** What needs the automation owner today. Feeds the top-bar bell and the alerts panel on the automation room. */
export function workflowAlerts(): Alert[] {
  const out: Alert[] = [], t = todayISO()
  for (const r of getRows('runs').filter((r) => r.status === 'Failed' && daysBetween(r.startedAt, t) <= 14)) {
    const c = causeOf(r.detail), w = getRows('workflows').find((x) => x.id === r.workflow)
    const tried = c?.retry === 'ok' && w?.autoRetry ? ' Tried again 3 times automatically.' : ''
    out.push({ id: `wf-fail-${r.id}`, level: c?.retry === 'ok' ? 'warn' : 'critical', title: `${wname(r.workflow)} failed: ${String(r.detail).toLowerCase()}`, detail: (c?.fix ?? '') + tried, due: r.startedAt, nudge: w ? toEmployee(w.owner, `Workflow failed: ${w.name}`, `The workflow "${w.name}" failed${r.record ? ` on ${r.record}` : ''}: ${String(r.detail).toLowerCase()}.${c?.fix ? ` ${c.fix}` : ''} Please fix it and run it again today.`, w.name) : undefined, to: `/m/workflow/p/history?run=${r.id}` })
  }
  const live = getRows('workflows').filter((w) => w.status !== 'Draft')
  for (const g of getRows('integrations').filter((i) => i.status !== 'Connected')) {
    const uses = live.filter((w) => usesApp(w, g.name))
    if (uses.length) out.push({ id: `wf-off-${g.name}`, level: 'warn', title: `${g.name} is disconnected and ${uses.length} workflow${uses.length > 1 ? 's' : ''} need${uses.length > 1 ? '' : 's'} it`, detail: uses.map((w) => w.name).slice(0, 2).join(', '), to: `/m/workflow/p/apps?app=${encodeURIComponent(g.name)}` })
  }
  for (const w of getRows('workflows').filter((w) => w.status === 'Paused')) out.push({ id: `wf-paused-${w.id}`, level: 'info', title: `${w.name} is paused`, detail: `it saved about ${w.hoursSaved} hrs a month when on`, to: '/m/workflow#automations' })
  for (const w of getRows('workflows').filter((w) => w.status === 'Draft')) out.push({ id: `wf-draft-${w.id}`, level: 'info', title: `${w.name} is a draft`, detail: 'test it, then switch it on', to: `/m/workflow/p/builder?wf=${w.id}` })
  return out
}

export const workflow: ModuleDef = {
  id: 'workflow', name: 'Custom Workflow Automation', short: 'Workflows', icon: 'workflow', accent: "#4B6B12", homeLabel: "Automation room", quote: "Half my team's day is copying data between sheets and chasing people.", proof: [{ big: "40–60%", label: "less manual work" }, { big: "Yours", label: "built around your business" }],
  tagline: 'Software that fits your business, not the other way round. Describe it in plain words or start from a recipe, test on real-looking records, and connect the tools you already use.',
  problem: "Off-the-shelf software doesn't match your unique processes", results: '40–60% reduction in manual work | Built specifically for YOUR business',
  features: [`Describe it in plain words, or start from ${RECIPES.length} recipes for Indian SMEs`, 'No-code builder with yes / no paths, waits, approvals and repeats for each line item', 'One workflow can run another, so shared steps are built once', 'Starts on app events, a webhook, or any schedule you set: every few hours, chosen days at a time, or a day each month', 'Test on sample records before going live', 'Every run logged step by step, with honest retry', 'Choose per step whether a failure stops the workflow or is skipped', 'Version history with one-click restore', 'Calculate GST or interest, work out dates and look up customers, with no code', 'Download a workflow as a file and load it on another account', `${APPS.length} apps with their own triggers and actions: WhatsApp, Tally, Zoho Books, Shopify, Gmail, Google Sheets and more`],
  entities: [workflows, runs, integrations, employees],
  alerts: workflowAlerts,
  pages: [
    { path: 'builder', label: 'Workflow Builder', icon: 'branch', element: <Builder /> },
    { path: 'history', label: 'Run Log', icon: 'history', element: <RunLog /> },
    { path: 'recipes', label: 'Recipes', icon: 'sparkles', element: <Recipes /> },
    { path: 'apps', label: 'Apps', icon: 'plug', element: <AppsPage /> },
  ],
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

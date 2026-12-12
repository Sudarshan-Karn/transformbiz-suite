import { getRows, getEntity, saveRow, patchRow, todayISO } from '@tb/core'
import type { Entity, Row } from '@tb/core'
import { f } from './h'

/**
 * The sales playbook: when a deal enters a stage, book that stage's next step for the deal owner.
 * Runs from the deals register's afterWrite, so it works from the board, the register, Customer 360
 * and the quick actions alike. A hidden `stageSeen` field on each deal tells a real stage change
 * apart from an ordinary edit.
 */

/** Every stage any pipeline can use, in order. Each pipeline picks its own open stages from these; Won and Lost close every pipeline. */
export const STAGES = ['New', 'Contacted', 'Qualified', 'Sample sent', 'Proposal', 'Negotiation', 'Trial order', 'Won', 'Lost']
export const OPEN_STAGES = STAGES.slice(0, 7)
export const PROB: Record<string, number> = { New: 10, Contacted: 20, Qualified: 40, 'Sample sent': 50, Proposal: 60, Negotiation: 80, 'Trial order': 85, Won: 100, Lost: 0 }
export const LOST_REASONS = ['Price too high', 'Went with a competitor', 'No budget now', 'No reply', 'Delivery time too long', 'Need not real']
export const ACT_TYPES = ['Call', 'Meeting', 'WhatsApp', 'Email', 'Site Visit', 'Task']
/** The people who own deals in the demo: the two sales staff and the operations manager. */
export const SALES_REPS = ['employees-2', 'employees-8', 'employees-1']
export const isOpen = (l: Row) => !['Won', 'Lost'].includes(l.stage)
export const weighted = (l: Row) => Math.round(((+l.value || 0) * (PROB[l.stage] ?? 0)) / 100)
export const addDays = (n: number, from?: string) => { const d = from ? new Date(from + 'T12:00:00') : new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

/** The pipelines a demo business starts with. Owners can add more or change the stages in the Pipelines register. */
const DEFAULT_PIPELINES = [
  { name: 'New business', stages: 'New, Contacted, Qualified, Proposal, Negotiation', purpose: 'First orders from new buyers', rotDays: 14 },
  { name: 'Dealers & distributors', stages: 'New, Contacted, Sample sent, Negotiation, Trial order', purpose: 'Signing up dealers: sample, terms, then a trial order', rotDays: 21 },
  { name: 'Repeat orders', stages: 'Qualified, Proposal, Negotiation', purpose: 'Fresh orders from existing customers', rotDays: 10 },
]
const PIPE_KEYS = ['salesPipelines-1', 'salesPipelines-2', 'salesPipelines-3']
export const PIPE = { newBiz: PIPE_KEYS[0], dealers: PIPE_KEYS[1], repeat: PIPE_KEYS[2] }

/** Reads a pipeline's stage list ("New, Contacted, …") into known open stages, in the order given. */
export function parseStages(text?: string) {
  const out: string[] = []
  for (const p of String(text ?? '').split(/[,>→\n]+/)) { const s = OPEN_STAGES.find((x) => x.toLowerCase() === p.trim().toLowerCase()); if (s && !out.includes(s)) out.push(s) }
  return out
}
export const defaultPipelineId = () => getRows('salesPipelines')[0]?.id as string | undefined
/** The open stages of a pipeline; falls back to the first pipeline, then to the classic five. */
export function pipeStages(pipelineId?: string) {
  const ps = getRows('salesPipelines'), p = ps.find((x) => x.id === pipelineId) ?? ps[0]
  const st = parseStages(p?.stages)
  return st.length ? st : ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation']
}
/** Days without contact before a deal in this pipeline counts as going cold. */
export const rotDaysOf = (pipelineId?: string) => +(getRows('salesPipelines').find((p) => p.id === pipelineId) ?? getRows('salesPipelines')[0])?.rotDays || 14
export const stagesOfDeal = (l: Record<string, any>) => pipeStages(l.pipeline)
/** Where a closed deal goes back to when it is reopened: the stage it was lost at, if its pipeline has it. */
export const reopenStage = (l: Record<string, any>) => { const st = stagesOfDeal(l); return l.lostAt && st.includes(l.lostAt) ? l.lostAt : st[Math.min(2, st.length - 1)] }

export const salesPipelines: Entity = {
  key: 'salesPipelines', label: 'Pipeline', plural: 'Pipelines', icon: 'layers',
  description: 'Separate boards for different kinds of selling, each with its own stages. Won and Lost close every pipeline.',
  titleField: 'name', subtitleField: 'purpose',
  perms: { owner: ['view', 'create', 'edit', 'delete'], manager: ['view', 'create', 'edit'], staff: ['view'], viewer: ['view'] },
  fields: [
    f.text('name', 'Pipeline', { required: true }), f.text('purpose', 'What it is for'),
    f.text('stages', 'Stages, in order', { required: true, hint: `Separate with commas. Choose from: ${STAGES.slice(0, 7).join(', ')}` }),
    f.num('rotDays', 'Goes cold after (days)', { hint: 'A deal with no contact for longer is flagged as going cold. Leave empty for 14 days.' }),
    f.num('count', 'Stages used', { hideInForm: true }),
  ],
  compute: (p) => ({ stages: parseStages(p.stages).join(', ') || p.stages, count: parseStages(p.stages).length }),
  // A new limit for going cold applies to the pipeline's deals straight away.
  afterWrite: () => getRows('leads').forEach((l) => patchRow('leads', l.id, {})),
  seed: () => DEFAULT_PIPELINES,
}

const DEFAULT_RULES: Record<string, any>[] = [
  { stage: 'New', step: 'First call: understand the need', type: 'Call', days: 0 },
  { stage: 'Contacted', step: 'Confirm budget and decision maker', type: 'Call', days: 2 },
  { stage: 'Qualified', step: 'Send the quotation', type: 'Email', days: 1 },
  { stage: 'Proposal', step: 'Follow up on the quotation', type: 'Call', days: 3 },
  { stage: 'Negotiation', step: 'Agree terms and ask for the PO', type: 'Meeting', days: 2 },
  { stage: 'Won', step: 'Hand over to accounts and raise the invoice', type: 'Task', days: 0 },
  { stage: 'Sample sent', step: 'Check the sample arrived and ask for feedback', type: 'Call', days: 4, pipeline: PIPE_KEYS[1] },
  { stage: 'Trial order', step: 'Confirm the trial delivery and agree the reorder date', type: 'Call', days: 7, pipeline: PIPE_KEYS[1] },
]

/** One automation per stage. Owners and managers can switch them off or change the step and timing. */
export const salesRules: Entity = {
  key: 'salesRules', label: 'Automation', plural: 'Stage automations', icon: 'zap',
  description: 'When a deal enters a stage, its next step is booked for the deal owner. Switch a rule off or change the step and timing here.',
  titleField: 'step', subtitleField: 'stage', defaultSort: { key: 'order', dir: 'asc' },
  perms: { owner: ['view', 'create', 'edit', 'delete'], manager: ['view', 'create', 'edit'], staff: ['view'], viewer: ['view'] },
  actions: [
    { label: 'Switch off', icon: 'flag', tone: 'red', when: (r) => r.active === 'On', patch: () => ({ active: 'Off' }), toast: 'Automation switched off' },
    { label: 'Switch on', icon: 'zap', tone: 'green', when: (r) => r.active !== 'On', patch: () => ({ active: 'On' }), toast: 'Automation switched on' },
  ],
  fields: [
    f.sel('stage', 'When a deal enters', STAGES.filter((s) => s !== 'Lost'), { required: true }), f.ref('pipeline', 'In pipeline', 'salesPipelines', { hint: 'Leave empty for every pipeline' }), f.text('step', 'Book this next step', { required: true }),
    f.sel('type', 'As a', ACT_TYPES, { required: true }), f.num('days', 'Due after (days)', { required: true, hint: '0 means the same day' }),
    f.sel('active', 'Status', ['On', 'Off'], { tabs: true, required: true }), f.num('fired', 'Times it ran', { hideInForm: true }), f.hidden('order', 'Order'),
  ],
  compute: (r) => ({ order: STAGES.indexOf(r.stage) }),
  seed: () => DEFAULT_RULES.map((x, i) => ({ ...x, active: 'On', fired: [6, 9, 7, 11, 5, 4, 3, 2][i] })),
}

/** Called after any deal is saved or deleted. */
export function runPlaybook(l: Row) {
  let live = getRows('leads').find((x) => x.id === l.id)
  if (!live) return
  // Keep every deal in a pipeline, at a stage that pipeline has (a new deal, or one moved to another pipeline).
  const fix: Row = { id: live.id }
  if (!live.pipeline && defaultPipelineId()) fix.pipeline = defaultPipelineId()
  const st = pipeStages(fix.pipeline ?? live.pipeline)
  if (isOpen(live) && !st.includes(live.stage)) fix.stage = st[0]
  if (Object.keys(fix).length > 1) { patchRow('leads', live.id, fix); live = getRows('leads').find((x) => x.id === l.id)! }
  if (live.stageSeen === live.stage) return
  const today = todayISO(), from = live.stageSeen as string | undefined
  const patch: Row = { id: live.id, stageSeen: live.stage, stageSince: today }
  if (from !== undefined) patch.lastActivity = today
  if (isOpen(live)) { patch.closedOn = undefined; patch.lostReason = undefined; patch.lostAt = undefined }
  else patch.closedOn = today
  if (live.stage === 'Lost') patch.lostAt = from && OPEN_STAGES.includes(from) ? from : live.lostAt || st[0]
  if (!live.createdOn) patch.createdOn = today
  patchRow('leads', live.id, patch)

  const rule = ruleFor(live, true)
  const fu = getEntity('followUps'), re = getEntity('salesRules')
  if (!rule || !fu) return
  const dup = getRows('followUps').some((x) => x.lead === live.id && x.status !== 'Done' && x.title === rule.step)
  if (dup) return
  saveRow(fu, { title: rule.step, lead: live.id, type: rule.type, dueDate: addDays(+rule.days || 0), assignee: live.owner, status: 'Open', auto: 'Yes' }, 'Sales automation', 'booked')
  if (re) patchRow('salesRules', rule.id, { fired: (+rule.fired || 0) + 1 })
}

/** The automation for a deal's stage: one set for its own pipeline wins over one for every pipeline. */
export function ruleFor(l: Record<string, any>, activeOnly = false) {
  const rs = getRows('salesRules').filter((r) => r.stage === l.stage && (!activeOnly || r.active === 'On') && (!r.pipeline || r.pipeline === l.pipeline))
  return rs.find((r) => r.pipeline) ?? rs[0]
}

/** The step booked by the last automation for this deal, for a toast after a move. */
export function lastAutoStep(leadId: string) {
  return getRows('followUps').find((x) => x.lead === leadId && x.auto === 'Yes' && x.status !== 'Done')
}

/** Monthly sales targets per owner, edited on the Insights page or in this register. */
export const salesTargets: Entity = {
  key: 'salesTargets', label: 'Sales target', plural: 'Sales targets', icon: 'gauge',
  description: 'How much each person should win in a month. Progress shows on the Pipeline and Insights pages.',
  titleField: 'owner', subtitleField: 'month', defaultSort: { key: 'month', dir: 'desc' },
  perms: { owner: ['view', 'create', 'edit', 'delete'], manager: ['view', 'create', 'edit'], staff: ['view'], viewer: ['view'] },
  fields: [f.ref('owner', 'Salesperson', 'employees', { required: true }), f.text('month', 'Month (YYYY-MM)', { required: true, hint: 'For example 2026-12' }), f.money('target', 'Won value target', { required: true })],
  seed: () => {
    const m = todayISO().slice(0, 7), d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); const pm = d.toISOString().slice(0, 7)
    return SALES_REPS.flatMap((o, i) => [{ owner: o, month: m, target: [1500000, 1200000, 900000][i] }, { owner: o, month: pm, target: [1400000, 1100000, 900000][i] }])
  },
}

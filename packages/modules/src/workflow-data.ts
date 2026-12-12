// Workflow automation: steps, recipes, test runs, run traces and versions. No screens here, so the builder,
// the run log and the home can all share it without import cycles.
import { GitBranch, Hourglass, ShieldCheck, Zap, Repeat } from 'lucide-react'
import { getRows, money } from '@tb/core'

export type StepType = 'condition' | 'action' | 'delay' | 'approval' | 'loop'
/** One box in a workflow. `otherwise` is the inner lane: for a condition, the "if no" path; for a repeat (loop), the steps run once per item.
 *  `onFail` is what happens when an action or repeat fails: stop the run (the default) or skip that step and carry on. */
export type Step = { id: string; type: StepType; label: string; detail: string; otherwise?: Step[]; onFail?: 'skip' }
/** Only actions and repeats can be set to carry on; a condition, wait or approval failing means the record isn't ready. */
export const canSkip = (s: Step) => s.type === 'action' || s.type === 'loop'

/** The apps a workflow can talk to: what each can start, what each can do, and how it connects. Statuses live in the integrations register. */
export type AppDef = { name: string; cat: string; mark: string; color: string; how: string; triggers: string[]; actions: { label: string; detail: string }[] }
export const APPS: AppDef[] = [
  { name: 'WhatsApp Business', cat: 'Messaging', mark: 'WA', color: '#1f9d55', how: 'Your WhatsApp Business API number through Meta. Messages use templates Meta has approved.', triggers: ['WhatsApp Reply Received'],
    actions: [{ label: 'Send WhatsApp message', detail: 'Hello {party}, {name} for {amount} is due. You can pay by UPI or reply here.' }, { label: 'Send WhatsApp document', detail: 'Invoice PDF for {name} to {party}' }, { label: 'Send me a summary', detail: 'WhatsApp to the owner' }] },
  { name: 'Tally Prime', cat: 'Accounting', mark: 'TP', color: '#1d4ed8', how: 'A small connector on the office PC talks to Tally over its local port (9000). Tally must be open.', triggers: ['Tally Voucher Saved'],
    actions: [{ label: 'Push to Tally', detail: 'Receipt voucher' }, { label: 'Create sales voucher in Tally', detail: 'Sales voucher for {name}' }, { label: 'Create party ledger in Tally', detail: 'Ledger for {party} under Sundry Debtors' }] },
  { name: 'Zoho Books', cat: 'Accounting', mark: 'ZB', color: '#c2410c', how: 'Sign in with your Zoho account (.in data centre). We only read and write what your workflows use.', triggers: ['Zoho Books Invoice Created', 'Zoho Books Payment Recorded'],
    actions: [{ label: 'Create invoice in Zoho Books', detail: 'Invoice for {party}, {amount}' }, { label: 'Record payment in Zoho Books', detail: '{amount} against {name}' }, { label: 'Create contact in Zoho Books', detail: 'Customer {party}' }] },
  { name: 'Google Sheets', cat: 'Spreadsheet', mark: 'GS', color: '#15803d', how: 'Sign in with Google and pick the sheets workflows may use.', triggers: ['Google Sheet Row Added'],
    actions: [{ label: 'Add row to Google Sheet', detail: 'Sheet: Daily log' }, { label: 'Update row in Google Sheet', detail: 'Sheet: Orders, find {name}' }, { label: 'Look up row in Google Sheet', detail: 'Sheet: Price list, find {name}' }] },
  { name: 'Gmail', cat: 'Email', mark: 'GM', color: '#b91c1c', how: 'Sign in with Google. Emails go from your own address, so replies come back to you.', triggers: ['Email Received (Gmail)'],
    actions: [{ label: 'Send email', detail: 'To: accounts team' }, { label: 'Send email with attachment', detail: 'Invoice PDF for {name} to {party}' }] },
  { name: 'Shopify', cat: 'E-commerce', mark: 'SH', color: '#4d7c0f', how: 'Install the TransformBiz app from your Shopify admin.', triggers: ['Shopify Order Placed', 'Shopify Order Cancelled'],
    actions: [{ label: 'Mark Shopify order fulfilled', detail: 'With the tracking number' }, { label: 'Add tag to Shopify order', detail: 'Tag: COD confirmed' }] },
  { name: 'Razorpay', cat: 'Payments', mark: 'RP', color: '#1e40af', how: 'Paste your Razorpay API key; payments come in by webhook.', triggers: ['Payment Received (Razorpay)'], actions: [{ label: 'Create Razorpay payment link', detail: '{amount} for {name}' }] },
  { name: 'IndiaMART', cat: 'Leads', mark: 'IM', color: '#7c2d12', how: 'Paste your IndiaMART CRM key from the seller panel. New enquiries arrive within minutes.', triggers: ['IndiaMART Lead Received'], actions: [] },
  { name: 'JustDial', cat: 'Leads', mark: 'JD', color: '#ea580c', how: 'Forward JustDial lead emails to your TransformBiz address.', triggers: ['JustDial Lead Received'], actions: [] },
  { name: 'Shiprocket', cat: 'Shipping', mark: 'SR', color: '#6d28d9', how: 'Paste your Shiprocket API user. Courier status comes back automatically.', triggers: ['Shipment Delivered (Shiprocket)'], actions: [{ label: 'Create Shiprocket shipment', detail: 'Ship {name} to {party}' }] },
  { name: 'Cashfree', cat: 'Payments', mark: 'CF', color: '#0f766e', how: 'Paste your Cashfree app ID and secret.', triggers: ['Payment Received (Cashfree)'], actions: [{ label: 'Create Cashfree payment link', detail: '{amount} for {name}' }] },
  { name: 'Exotel', cat: 'Calls', mark: 'EX', color: '#0369a1', how: 'Paste your Exotel SID and token; calls go out from your ExoPhone.', triggers: ['Missed Call (Exotel)'], actions: [{ label: 'Call customer (Exotel)', detail: 'Connect {party} to the sales desk' }] },
  { name: 'Google Calendar', cat: 'Calendar', mark: 'GC', color: '#2563eb', how: 'Sign in with Google.', triggers: [], actions: [{ label: 'Add calendar event', detail: 'Follow-up call with {party} tomorrow 11 AM' }] },
  { name: 'Google Drive', cat: 'Storage', mark: 'GD', color: '#ca8a04', how: 'Sign in with Google.', triggers: [], actions: [{ label: 'Save file to Google Drive', detail: 'Folder: Invoices / {name}.pdf' }] },
  { name: 'Microsoft Outlook', cat: 'Email', mark: 'OL', color: '#0e7490', how: 'Sign in with Microsoft 365.', triggers: [], actions: [{ label: 'Send Outlook email', detail: 'To: {party}' }] },
  { name: 'Slack', cat: 'Messaging', mark: 'SL', color: '#7e22ce', how: 'Add the TransformBiz app to your Slack workspace.', triggers: [], actions: [{ label: 'Post to Slack', detail: 'Channel: #sales' }] },
  { name: 'Busy Accounting', cat: 'Accounting', mark: 'BU', color: '#9f1239', how: 'Runs through the connector on the PC where Busy is installed.', triggers: [], actions: [{ label: 'Create voucher in Busy', detail: 'Sales voucher for {name}' }] },
  { name: 'Webhooks (any system)', cat: 'Developer', mark: '{}', color: '#334155', how: 'Any software that can send or receive an HTTP request: your website, ERP or a custom app.', triggers: ['Webhook Received'], actions: [{ label: 'Call webhook', detail: 'POST https://your-erp.example/hooks/transformbiz' }] },
]
/** Built-in steps that need no outside app. */
const CORE_ACTIONS = [{ label: 'Create task', detail: 'Assign to Sales Manager' }, { label: 'Update record', detail: 'Set status = In Review' }]
/** Steps that work out a value for later steps: the answer is available as {result}. Like Zoho Flow's formatter and custom functions, without code. */
export const LOGIC_ACTIONS = [
  { label: 'Calculate value', detail: '{amount} * 1.18' }, { label: 'Format date', detail: 'Today + 7 days' }, { label: 'Look up customer in CRM', detail: 'Find {party}' },
]
/** Hand the record to another saved workflow, so a shared routine (say, "send the invoice") is built once and reused. */
export const FLOW_ACTIONS = [{ label: 'Run another workflow', detail: 'Send Zoho Books invoices on WhatsApp' }]
export const appOfAction = (label: string) => APPS.find((a) => a.actions.some((x) => x.label === label))?.name
export const appOfTrigger = (t: string) => APPS.find((a) => a.triggers.includes(t))?.name
/** Workflows (rows) that use an app, by trigger or by any step, "if no" paths included. */
export const usesApp = (w: Record<string, any>, app: string) => appOfTrigger(w.trigger ?? '') === app || flat(parseSteps(w.stepsJson)).some((s) => appOfAction(s.label) === app)
const flat = (l: Step[]): Step[] => l.flatMap((s) => [s, ...flat(s.otherwise ?? [])])

/** What starts a workflow: something happening in TransformBiz or another app, a clock, or another system calling in. */
export const TRIGGER_GROUPS: { kind: 'app' | 'schedule' | 'webhook'; name: string; items: string[] }[] = [
  { kind: 'app', name: 'In TransformBiz', items: ['New Lead Created', 'Invoice Overdue', 'Stock Below Reorder', 'Leave Requested', 'PO Created', 'Approval Pending', 'Form Submitted'] },
  { kind: 'app', name: 'In your apps', items: APPS.flatMap((a) => a.triggers).filter((t) => t !== 'Webhook Received') },
  { kind: 'schedule', name: 'On a schedule', items: ['Every Hour', 'Every Day at 9 AM', 'Every Day at 6 PM', 'Every Monday at 10 AM', 'On the 5th of Every Month', 'Month End'] },
  { kind: 'webhook', name: 'From another system', items: ['Webhook Received'] },
]
export const TRIGGERS = TRIGGER_GROUPS.flatMap((g) => g.items)
export const triggerKind = (t: string) => TRIGGER_GROUPS.find((g) => g.items.includes(t))?.kind ?? (parseSchedule(t) ? 'schedule' : 'app')

/** A schedule the owner sets: every few hours, chosen days at a time, or one day each month. Days are 0 = Sunday … 6 = Saturday. All times are India time. */
export type Schedule = { every: 'hours'; n: number } | { every: 'days'; days: number[]; h: number; m: number; preset?: 'day' | 'weekday' } | { every: 'month'; dom: number | 'last'; h: number; m: number }
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const T_RE = /at (\d{1,2})(?::(\d{2}))? ?(am|pm)$/i
const timeOf = (t: string): { h: number; m: number } | null => { const x = t.match(T_RE); if (!x || +x[1] < 1 || +x[1] > 12 || +(x[2] ?? 0) > 59) return null; return { h: (+x[1] % 12) + (/pm/i.test(x[3]) ? 12 : 0), m: +(x[2] ?? 0) } }
export const fmtTime = (h: number, m: number) => `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`
const ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`
/** Read a schedule trigger, preset or custom. Returns null when the text isn't a schedule. */
export function parseSchedule(t: string): Schedule | null {
  const x = String(t ?? '').trim()
  if (/^every hour$/i.test(x)) return { every: 'hours', n: 1 }
  const hrs = x.match(/^every (\d{1,2}) hours$/i); if (hrs && +hrs[1] >= 2 && +hrs[1] <= 12) return { every: 'hours', n: +hrs[1] }
  if (/^month end$/i.test(x)) return { every: 'month', dom: 'last', h: 18, m: 0 }
  const mo = x.match(/^on the (\d{1,2})(?:st|nd|rd|th) of every month(?: at .+)?$/i)
  if (mo && +mo[1] >= 1 && +mo[1] <= 28) { const tm = / at /i.test(x) ? timeOf(x) : { h: 10, m: 0 }; return tm ? { every: 'month', dom: +mo[1], ...tm } : null }
  if (/^on the last day of every month at /i.test(x)) { const tm = timeOf(x); return tm ? { every: 'month', dom: 'last', ...tm } : null }
  const tm = timeOf(x); if (!tm) return null
  if (/^every day at /i.test(x)) return { every: 'days', days: [1, 2, 3, 4, 5, 6], ...tm, preset: 'day' }
  if (/^every weekday at /i.test(x)) return { every: 'days', days: [1, 2, 3, 4, 5], ...tm, preset: 'weekday' }
  const dn = x.match(/^every (.+?) at /i); if (!dn) return null
  const names = dn[1].split(/,\s*|\s+and\s+/i).map((w) => DAY_NAMES.findIndex((d) => d.toLowerCase() === w.trim().toLowerCase()))
  if (!names.length || names.some((i) => i < 0)) return null
  return { every: 'days', days: [...new Set(names)].sort(), ...tm }
}
/** Write a schedule as the trigger text, so presets come out exactly as the preset names. */
export function formatSchedule(sc: Schedule): string {
  if (sc.every === 'hours') return sc.n === 1 ? 'Every Hour' : `Every ${sc.n} Hours`
  const at = `at ${fmtTime(sc.h, sc.m)}`
  if (sc.every === 'month') return sc.dom === 'last' ? (sc.h === 18 && !sc.m ? 'Month End' : `On the Last Day of Every Month ${at}`) : sc.dom === 5 && sc.h === 10 && !sc.m ? 'On the 5th of Every Month' : `On the ${ord(sc.dom)} of Every Month ${at}`
  const d = [...new Set(sc.days)].sort()
  if (d.join() === '1,2,3,4,5,6' || sc.preset === 'day') return `Every Day ${at}`
  if (d.join() === '1,2,3,4,5') return `Every Weekday ${at}`
  const n = d.map((i) => DAY_NAMES[i]); return `Every ${n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0] ?? 'Monday'} ${at}`
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** The next few times a schedule runs, in India time. Every-few-hours runs go from 9 AM to 8 PM, Monday to Saturday, like the hourly preset. */
export function nextRuns(t: string, now = new Date(), count = 3): string[] {
  const sc = parseSchedule(t); if (!sc) return []
  const IST = 330 * 60000, base = new Date(now.getTime() + IST) // read with getUTC* as India wall-clock
  const out: string[] = []
  const label = (d: Date, h: number, m: number) => `${DAY_NAMES[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${fmtTime(h, m)}`
  const nowMin = base.getUTCHours() * 60 + base.getUTCMinutes()
  for (let i = 0; i < 400 && out.length < count; i++) {
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + i))
    const later = (h: number, m: number) => i > 0 || h * 60 + m > nowMin
    if (sc.every === 'hours') { if (d.getUTCDay() === 0) continue; for (let h = 9; h <= 20 && out.length < count; h += sc.n) if (later(h, 0)) out.push(label(d, h, 0)) }
    else if (sc.every === 'days') { if (sc.days.includes(d.getUTCDay()) && later(sc.h, sc.m)) out.push(label(d, sc.h, sc.m)) }
    else { const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); if (d.getUTCDate() === (sc.dom === 'last' ? last : sc.dom) && later(sc.h, sc.m)) out.push(label(d, sc.h, sc.m)) }
  }
  return out
}
/** A custom schedule named in plain words ("every Saturday at 5 pm", "every 2 hours", "on the 15th"), or undefined. */
function scheduleFromText(t: string): string | undefined {
  const hrs = t.match(/every (\d{1,2}) hours?/); if (hrs && +hrs[1] >= 2 && +hrs[1] <= 12) return `Every ${+hrs[1]} Hours`
  const tm = t.match(/\bat (\d{1,2})(?::(\d{2}))? ?(am|pm)\b/), at = tm ? ` at ${tm[1]}${tm[2] ? `:${tm[2]}` : ''} ${tm[3].toUpperCase()}` : ''
  const mo = t.match(/on the (\d{1,2})(st|nd|rd|th)\b/); if (mo && +mo[1] >= 1 && +mo[1] <= 28) { const sc = parseSchedule(`On the ${mo[1]}${mo[2]} of Every Month${at}`); return sc ? formatSchedule(sc) : undefined }
  if (!at) return undefined
  const days = DAY_NAMES.filter((d) => new RegExp(`\\b${d.toLowerCase()}s?\\b`).test(t))
  const raw = /weekday/.test(t) ? `Every Weekday${at}` : days.length ? `Every ${days.join(' and ')}${at}` : /every day|daily|each (day|morning|evening)/.test(t) ? `Every Day${at}` : undefined
  const sc = raw ? parseSchedule(raw) : null; return sc ? formatSchedule(sc) : undefined
}
/** Action choices for the step picker, grouped by app. */
export const ACTION_GROUPS: { app: string; items: { label: string; detail: string }[] }[] = [{ app: 'TransformBiz', items: CORE_ACTIONS }, { app: 'Work out a value', items: LOGIC_ACTIONS }, { app: 'Flow', items: FLOW_ACTIONS }, ...APPS.filter((a) => a.actions.length).map((a) => ({ app: a.name, items: a.actions }))]

export const PRESET: Record<StepType, { label: string; detail: string }[]> = {
  condition: [
    { label: 'If amount is above', detail: '₹50,000' }, { label: 'If customer type is', detail: 'Distributor' }, { label: 'If days overdue exceed', detail: '15 days' },
    { label: 'Only during business hours', detail: '9 AM to 8 PM' }, { label: 'If phone number is on file', detail: 'Customer mobile' }, { label: 'If payment mode is', detail: 'COD' },
  ],
  action: [APPS[0].actions[0], ...CORE_ACTIONS, ...LOGIC_ACTIONS, ...FLOW_ACTIONS, ...APPS.slice(1).flatMap((a) => a.actions), APPS[0].actions[1], APPS[0].actions[2]].filter((x, i, arr) => arr.findIndex((y) => y.label === x.label) === i),
  delay: [{ label: 'Wait', detail: '24 hours' }, { label: 'Wait', detail: '3 days' }, { label: 'Wait until', detail: '9 AM next working day' }],
  approval: [{ label: 'Request approval', detail: 'L2 Director' }, { label: 'Request approval', detail: 'L1 Manager' }],
  loop: [{ label: 'For each line item', detail: 'Lines on {name}' }, { label: 'For each row in the sheet', detail: 'Sheet: Orders, today’s rows' }, { label: 'For each open invoice of the customer', detail: 'Unpaid invoices of {party}' }],
}
export const STEP_STYLE: Record<StepType, { icon: any; cls: string; name: string; hint: string }> = {
  condition: { icon: GitBranch, cls: 'bg-amber-50 text-amber-700 ring-amber-200', name: 'Condition', hint: 'e.g. ₹50,000, 7 days, Distributor' },
  action: { icon: Zap, cls: 'bg-sky-50 text-sky-700 ring-sky-200', name: 'Action', hint: 'Message, person or field to set. Use {party}, {amount}…' },
  delay: { icon: Hourglass, cls: 'bg-slate-100 text-slate-600 ring-slate-200', name: 'Delay', hint: 'e.g. 24 hours, 3 days' },
  approval: { icon: ShieldCheck, cls: 'bg-violet-50 text-violet-700 ring-violet-200', name: 'Approval', hint: 'Who approves' },
  loop: { icon: Repeat, cls: 'bg-teal-50 text-teal-700 ring-teal-200', name: 'Repeat', hint: 'Which list: lines, rows or invoices' },
}
/** Fields a message can pull from the record that started the run. */
export const PLACEHOLDERS: { tag: string; label: string }[] = [
  { tag: '{party}', label: 'Customer / party' }, { tag: '{name}', label: 'Document no.' }, { tag: '{amount}', label: 'Amount' }, { tag: '{days}', label: 'Days overdue' }, { tag: '{owner}', label: 'Your name' }, { tag: '{result}', label: 'Answer from a calculate, date or look-up step' }, { tag: '{item}', label: 'Inside a repeat: the line, row or invoice' }, { tag: '{qty}', label: 'Inside a repeat: quantity' },
]
export const takesText = (s: Step) => s.type === 'action' && /whatsapp|email|summary|task/i.test(s.label)

const S = (sid: string, type: StepType, label: string, detail: string, otherwise?: Step[]): Step => ({ id: sid, type, label, detail, ...(otherwise ? { otherwise } : {}) })
export const newStepId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
export const parseSteps = (s?: string): Step[] => { try { const v = JSON.parse(s ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }

export type Recipe = { name: string; trigger: string; area: string; saves: number; why: string; apps: string[]; steps: Step[] }
/** Ready-made automations for Indian SMEs. One click makes a draft the owner can adjust in the builder. The first six are also seeded as live workflows. */
export const RECIPES: Recipe[] = [
  { name: 'Chase overdue invoices on WhatsApp', trigger: 'Invoice Overdue', area: 'Collections', saves: 18, apps: ['WhatsApp Business', 'Gmail'], why: 'A polite WhatsApp at 7 days, a firmer email 3 days later, then a manager calls. Smaller dues just get an email.',
    steps: [S('s1', 'condition', 'If days overdue exceed', '7 days'), S('s2', 'condition', 'If amount is above', '₹25,000', [S('s2n', 'action', 'Send email', 'Gentle reminder to customer')]), S('s3', 'action', 'Send WhatsApp message', 'Hello {party}, {name} for {amount} is {days} days overdue. You can pay by UPI or bank transfer, or reply here to talk to us.'), S('s4', 'delay', 'Wait', '3 days'), S('s5', 'action', 'Send email', 'Firm reminder to customer'), S('s6', 'approval', 'Request approval', 'L1 Manager: call the customer')] },
  { name: 'Reorder alert to the purchase team', trigger: 'Stock Below Reorder', area: 'Stock', saves: 9, apps: ['WhatsApp Business'], why: 'A task and a WhatsApp to purchase the moment an item hits its reorder level.',
    steps: [S('s1', 'action', 'Create task', 'Assign to Purchase Manager'), S('s2', 'action', 'Update record', 'Set status = Reorder raised'), S('s3', 'action', 'Send WhatsApp message', 'Stock alert: {name} is below its reorder level. Please raise a PO today.')] },
  { name: 'Big POs need the director', trigger: 'PO Created', area: 'Purchase', saves: 6, apps: ['Gmail'], why: 'Orders above ₹1,00,000 wait for the director; smaller ones go straight to the supplier.',
    steps: [S('s1', 'condition', 'If amount is above', '₹1,00,000', [S('s1n', 'action', 'Send email', 'To: supplier with the PO')]), S('s2', 'approval', 'Request approval', 'L2 Director'), S('s3', 'action', 'Send email', 'To: supplier with the PO')] },
  { name: 'Welcome and assign every new lead', trigger: 'New Lead Created', area: 'Sales', saves: 12, apps: ['WhatsApp Business'], why: 'The lead gets a WhatsApp hello in minutes and a salesperson gets the follow-up. No phone? It goes by email.',
    steps: [S('s1', 'condition', 'If phone number is on file', 'Customer mobile', [S('s1n', 'action', 'Send email', 'Welcome note to {party}'), S('s2n', 'action', 'Create task', 'Assign to Sales Manager: call back')]), S('s2', 'action', 'Send WhatsApp message', 'Namaste {party}, thanks for your enquiry. Our team will call you today.'), S('s3', 'action', 'Create task', 'Assign to Sales Manager'), S('s4', 'delay', 'Wait', '24 hours'), S('s5', 'action', 'Create task', 'Follow-up call if no reply')] },
  { name: 'Leave approval routing', trigger: 'Leave Requested', area: 'HR', saves: 5, apps: ['Gmail'], why: 'Manager approves, HR is told and the record updates. Nobody forwards emails.',
    steps: [S('s1', 'approval', 'Request approval', 'L1 Manager'), S('s2', 'action', 'Update record', 'Set status = Approved'), S('s3', 'action', 'Send email', 'To: HR team')] },
  { name: 'Send paid invoices to Tally', trigger: 'Payment Received (Razorpay)', area: 'Accounts', saves: 10, apps: ['Razorpay', 'Tally Prime'], why: 'Receipts reach Tally as vouchers the moment Razorpay confirms them, so the books match the bank.',
    steps: [S('s1', 'action', 'Update record', 'Set invoice status = Paid'), S('s2', 'action', 'Push to Tally', 'Receipt voucher')] },
  { name: 'IndiaMART enquiries straight to sales', trigger: 'IndiaMART Lead Received', area: 'Sales', saves: 14, apps: ['IndiaMART', 'WhatsApp Business'], why: 'Every IndiaMART buyer lands in the CRM and hears from you within minutes, not the next morning.',
    steps: [S('s1', 'action', 'Update record', 'Create lead in CRM'), S('s2', 'condition', 'Only during business hours', '9 AM to 8 PM'), S('s3', 'action', 'Send WhatsApp message', 'Namaste {party}, thank you for your enquiry on IndiaMART. Sharing our price list now.'), S('s4', 'action', 'Create task', 'Call within 2 hours')] },
  { name: 'Owner’s 9 AM WhatsApp summary', trigger: 'Every Day at 9 AM', area: 'Owner', saves: 6, apps: ['WhatsApp Business'], why: 'Cash due today, overdue invoices and stuck approvals, on your phone before the day starts.',
    steps: [S('s1', 'action', 'Send me a summary', 'Today: {amount} due across {name}. Reply 1 for the overdue list.')] },
  { name: 'Thank customers when they pay', trigger: 'Payment Received (Razorpay)', area: 'Collections', saves: 4, apps: ['Razorpay', 'WhatsApp Business'], why: 'A receipt and a thank-you on WhatsApp builds goodwill and cuts “did you get my payment?” calls.',
    steps: [S('s1', 'action', 'Send WhatsApp message', 'Thank you {party}, we have received {amount} against {name}. Receipt attached.'), S('s2', 'action', 'Update record', 'Set invoice status = Paid')] },
  { name: 'Month-end GST and TDS reminder', trigger: 'Month End', area: 'Accounts', saves: 3, apps: ['Gmail'], why: 'Your accountant gets the sales register and a checklist on the last day, ahead of GSTR-1 on the 11th.',
    steps: [S('s1', 'action', 'Send email', 'To: CA with sales register for {name}'), S('s2', 'action', 'Create task', 'Accounts: file GSTR-1 by the 11th')] },
  { name: 'Website orders into your sheet', trigger: 'Webhook Received', area: 'Ops', saves: 8, apps: ['Google Sheets'], why: 'Your website or Shopify posts each order here; it lands in Google Sheets and the dispatch team gets a task.',
    steps: [{ ...S('s1', 'action', 'Add row to Google Sheet', 'Sheet: Orders'), onFail: 'skip' }, S('s2', 'action', 'Create task', 'Dispatch: pack {name}')] },
  { name: 'Weekly sales review pack', trigger: 'Every Monday at 10 AM', area: 'Sales', saves: 5, apps: ['Gmail'], why: 'Pipeline, wins and deals with no next step land in every salesperson’s inbox before the Monday meeting.',
    steps: [S('s1', 'action', 'Send email', 'To: sales team with last week’s pipeline'), S('s2', 'action', 'Create task', 'Manager: review deals with no next step')] },
  { name: 'Escalate stuck approvals', trigger: 'Approval Pending', area: 'Ops', saves: 7, apps: ['WhatsApp Business'], why: 'If nobody acts in a day, the approver gets a WhatsApp nudge and the director is looped in.',
    steps: [S('s1', 'delay', 'Wait', '24 hours'), S('s2', 'action', 'Send WhatsApp message', 'Reminder: {name} ({amount}) is waiting for your approval.'), S('s3', 'approval', 'Request approval', 'L2 Director')] },
  { name: 'Customer onboarding form → CRM', trigger: 'Form Submitted', area: 'Sales', saves: 8, apps: ['Gmail'], why: 'A new customer form becomes a CRM record and a welcome pack, with no retyping.',
    steps: [S('s1', 'action', 'Update record', 'Create customer in CRM'), S('s2', 'action', 'Send email', 'Welcome pack to {party}')] },
  { name: 'Confirm COD orders on WhatsApp before dispatch', trigger: 'Shopify Order Placed', area: 'E-commerce', saves: 11, apps: ['Shopify', 'WhatsApp Business', 'Shiprocket'], why: 'Cash-on-delivery buyers confirm on WhatsApp before you ship, which cuts returned parcels. Prepaid orders ship straight away.',
    steps: [S('s1', 'condition', 'If payment mode is', 'COD', [S('s1n', 'action', 'Create Shiprocket shipment', 'Ship {name} to {party}')]), S('s2', 'action', 'Send WhatsApp message', 'Hi {party}, please reply 1 to confirm your cash-on-delivery order {name} for {amount}.'), S('s3', 'delay', 'Wait', '24 hours'), S('s4', 'action', 'Add tag to Shopify order', 'Tag: COD confirmed'), S('s5', 'action', 'Create Shiprocket shipment', 'Ship {name} to {party}')] },
  { name: 'Send Zoho Books invoices on WhatsApp', trigger: 'Zoho Books Invoice Created', area: 'Collections', saves: 9, apps: ['Zoho Books', 'WhatsApp Business', 'Gmail', 'Google Drive'], why: 'The invoice PDF reaches the customer on WhatsApp the minute it is made, and a copy is filed in Drive. No phone? It goes by email.',
    steps: [S('s1', 'condition', 'If phone number is on file', 'Customer mobile', [S('s1n', 'action', 'Send email with attachment', 'Invoice PDF for {name} to {party}')]), S('s2', 'action', 'Send WhatsApp document', 'Invoice PDF for {name} to {party}'), S('s3', 'action', 'Save file to Google Drive', 'Folder: Invoices / {name}.pdf')] },
  { name: 'Zoho Books payments into Tally', trigger: 'Zoho Books Payment Recorded', area: 'Accounts', saves: 8, apps: ['Zoho Books', 'Tally Prime', 'WhatsApp Business'], why: 'Billing in Zoho Books but books in Tally? Each payment becomes a Tally receipt and the customer gets a thank-you.',
    steps: [S('s1', 'action', 'Push to Tally', 'Receipt voucher'), S('s2', 'action', 'Send WhatsApp message', 'Thank you {party}, we have received {amount} against {name}.')] },
  { name: 'Tally sales bills to customers on WhatsApp', trigger: 'Tally Voucher Saved', area: 'Collections', saves: 7, apps: ['Tally Prime', 'WhatsApp Business'], why: 'Save a sales voucher in Tally and the bill goes to the customer on WhatsApp, with a reminder task if it is large.',
    steps: [S('s1', 'action', 'Send WhatsApp document', 'Bill {name} for {amount} to {party}'), S('s2', 'condition', 'If amount is above', '₹50,000'), S('s3', 'action', 'Create task', 'Accounts: confirm {party} received {name}')] },
  { name: 'Field visit sheet → CRM and Zoho Books', trigger: 'Google Sheet Row Added', area: 'Sales', saves: 6, apps: ['Google Sheets', 'Zoho Books'], why: 'Your team keeps logging visits in the Google Sheet they know; each row becomes a CRM lead, a Zoho Books contact and a follow-up.',
    steps: [S('s1', 'action', 'Update record', 'Create lead in CRM'), S('s2', 'action', 'Create contact in Zoho Books', 'Customer {party}'), S('s3', 'action', 'Create task', 'Follow up with {party} in 3 days')] },
  { name: 'Purchase orders by email → sales team', trigger: 'Email Received (Gmail)', area: 'Sales', saves: 9, apps: ['Gmail', 'Google Drive'], why: 'A customer PO in your inbox is filed in Drive, acknowledged and handed to sales as a task, so none sits unread.',
    steps: [S('s1', 'action', 'Save file to Google Drive', 'Folder: Customer POs / {name}.pdf'), S('s2', 'action', 'Send email', 'Thank {party} and confirm we received {name}'), S('s3', 'action', 'Create task', 'Sales: enter order {name} from {party}')] },
  { name: 'Route WhatsApp replies to the right person', trigger: 'WhatsApp Reply Received', area: 'Collections', saves: 6, apps: ['WhatsApp Business'], why: 'When a customer answers a reminder, accounts gets a task with the reply and you get a heads-up for big amounts.',
    steps: [S('s1', 'action', 'Create task', 'Accounts: {party} replied about {name}'), S('s2', 'condition', 'If amount is above', '₹25,000'), S('s3', 'action', 'Send me a summary', '{party} replied about {name} ({amount}).')] },
  { name: 'Call back every missed call', trigger: 'Missed Call (Exotel)', area: 'Sales', saves: 8, apps: ['Exotel', 'WhatsApp Business'], why: 'In working hours the caller is rung back through your sales desk; after hours they get a WhatsApp saying when you’ll call.',
    steps: [S('s1', 'condition', 'Only during business hours', '9 AM to 8 PM', [S('s1n', 'action', 'Send WhatsApp message', 'Sorry we missed your call, {party}. We will call you back after 9 AM.')]), S('s2', 'action', 'Call customer (Exotel)', 'Connect {party} to the sales desk'), S('s3', 'action', 'Update record', 'Create lead in CRM')] },
  { name: 'Ask for a review after delivery', trigger: 'Shipment Delivered (Shiprocket)', area: 'E-commerce', saves: 4, apps: ['Shiprocket', 'WhatsApp Business'], why: 'Two days after the courier delivers, the buyer gets a short WhatsApp asking how it went.',
    steps: [S('s1', 'delay', 'Wait', '2 days'), S('s2', 'action', 'Send WhatsApp message', 'Hi {party}, your order {name} was delivered. How was it? Reply with a rating from 1 to 5.')] },
  { name: 'JustDial enquiries into the CRM', trigger: 'JustDial Lead Received', area: 'Sales', saves: 7, apps: ['JustDial', 'WhatsApp Business'], why: 'JustDial leads land in the CRM with an owner and a WhatsApp hello, instead of sitting in an email.',
    steps: [S('s1', 'action', 'Update record', 'Create lead in CRM'), S('s2', 'action', 'Send WhatsApp message', 'Namaste {party}, thanks for finding us on JustDial. We will call you shortly.'), S('s3', 'action', 'Create task', 'Call {party} within 2 hours')] },
  { name: 'Cancelled Shopify orders off the dispatch sheet', trigger: 'Shopify Order Cancelled', area: 'E-commerce', saves: 3, apps: ['Shopify', 'Google Sheets'], why: 'A cancelled order is struck off the dispatch sheet and the packer is told, so it never ships by mistake.',
    steps: [S('s1', 'action', 'Update row in Google Sheet', 'Sheet: Orders, find {name}'), S('s2', 'action', 'Create task', 'Dispatch: do not pack {name}')] },
  { name: 'Interest on long-overdue invoices', trigger: 'Invoice Overdue', area: 'Collections', saves: 5, apps: ['WhatsApp Business'], why: 'Past 30 days, the reminder works out interest at 18% a year for the days late and states it, so the customer sees the cost of waiting.',
    steps: [S('s1', 'condition', 'If days overdue exceed', '30 days'), S('s2', 'action', 'Calculate value', '{amount} * 18% * {days} / 365'), S('s3', 'action', 'Send WhatsApp message', 'Hello {party}, {name} for {amount} is {days} days overdue. As per our terms, interest of {result} now applies. Please pay by UPI or bank transfer.')] },
  { name: 'Follow up on new invoices before they fall due', trigger: 'Zoho Books Invoice Created', area: 'Collections', saves: 4, apps: ['Zoho Books'], why: 'Works out the due date and puts a follow-up task on it, so a polite call happens before the invoice is late.',
    steps: [S('s1', 'action', 'Format date', 'Today + 25 days'), S('s2', 'action', 'Create task', 'Call {party} about {name} on {result}')] },  { name: 'Each invoice line into the stock sheet', trigger: 'Zoho Books Invoice Created', area: 'Stock', saves: 6, apps: ['Zoho Books', 'Google Sheets'], why: 'Every line on a Zoho Books invoice becomes a row in your stock-out sheet, so the stores team sees exactly what was billed.',
    steps: [S('s1', 'loop', 'For each line item', 'Lines on {name}', [S('s1a', 'action', 'Add row to Google Sheet', 'Sheet: Stock out, {qty} × {item}')]), S('s2', 'action', 'Create task', 'Stores: pick {name} for {party}')] },
  { name: 'Overdue chase that reuses your invoice workflow', trigger: 'Invoice Overdue', area: 'Collections', saves: 4, apps: ['WhatsApp Business', 'Zoho Books'], why: 'When a big invoice is 15 days late, it reruns your “send the invoice on WhatsApp” workflow instead of building those steps again.',
    steps: [S('s1', 'condition', 'If days overdue exceed', '15 days'), S('s2', 'action', 'Run another workflow', 'Send Zoho Books invoices on WhatsApp'), S('s3', 'action', 'Create task', 'Accounts: call {party} about {name}')] },
]
/** The live workflows in the demo, in a fixed order so seeded run history points at the right ones. */
const SEEDED: Recipe[] = [...RECIPES.slice(0, 6), RECIPES[12], RECIPES[13], RECIPES[14], RECIPES[15]]
export const AREAS = [...new Set(RECIPES.map((r) => r.area))]

/** Sample records for a test run. Some pass every step, some stop at a condition, one fails, so the test shows what would really happen. */
export type Sample = { label: string; name: string; party: string; amount: number; daysOverdue?: number; customerType?: string; phone?: string; email?: string; hour?: number; paymentMode?: string; result?: string; item?: string; qty?: number; items?: { item: string; qty?: number; amount: number }[] }
const SAMPLES: Record<string, Sample[]> = {
  'Invoice Overdue': [
    { label: 'INV-0042 · Balaji Traders · 12 days late', name: 'INV-0042', party: 'Balaji Traders', amount: 48500, daysOverdue: 12, customerType: 'Distributor', phone: '+91 98201 44120', email: 'accounts@balajitraders.example' },
    { label: 'INV-0047 · Jai Foods · ₹9,800, 10 days late', name: 'INV-0047', party: 'Jai Foods', amount: 9800, daysOverdue: 10, customerType: 'Retailer', phone: '+91 98670 55102', email: 'jai@jaifoods.example' },
    { label: 'INV-0051 · Om Textiles · 4 days late', name: 'INV-0051', party: 'Om Textiles', amount: 126000, daysOverdue: 4, customerType: 'Retailer', phone: '+91 99300 21877', email: 'om@omtextiles.example' },
    { label: 'INV-0038 · Sai Polymers · no phone on file', name: 'INV-0038', party: 'Sai Polymers', amount: 73250, daysOverdue: 21, customerType: 'Distributor', phone: '', email: 'billing@saipolymers.example' },    { label: 'INV-0029 · Shree Agro · ₹2,15,000, 41 days late', name: 'INV-0029', party: 'Shree Agro', amount: 215000, daysOverdue: 41, customerType: 'Distributor', phone: '+91 98500 42420', email: 'shree@shreeagro.example' },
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
  'IndiaMART Lead Received': [
    { label: 'Kisan Agro · 200 kg enquiry at 11:20 AM', name: 'IM-88213', party: 'Kisan Agro', amount: 64000, phone: '+91 94140 22781', email: 'buy@kisanagro.example', hour: 11 },
    { label: 'Apex Chemicals · enquiry at 10:45 PM', name: 'IM-88240', party: 'Apex Chemicals', amount: 180000, phone: '+91 98250 66340', email: 'purchase@apexchem.example', hour: 22 },
  ],
  'Payment Received (Razorpay)': [
    { label: 'Balaji Traders paid ₹48,500 on Razorpay', name: 'INV-0042', party: 'Balaji Traders', amount: 48500, phone: '+91 98201 44120', email: 'accounts@balajitraders.example' },
    { label: 'Mahalaxmi Exports paid ₹2,10,000', name: 'INV-0055', party: 'Mahalaxmi Exports', amount: 210000, phone: '+91 99870 41233', email: 'ap@mahalaxmi.example' },
  ],
  'Shopify Order Placed': [
    { label: '#1187 · Prepaid ₹2,340 · Pune', name: '#1187', party: 'Ritika Sharma', amount: 2340, paymentMode: 'Prepaid', phone: '+91 98220 11870', email: 'ritika@example.com' },
    { label: '#1188 · COD ₹1,890 · Lucknow', name: '#1188', party: 'Aman Verma', amount: 1890, paymentMode: 'COD', items: [{ item: 'Cotton kurta (M)', qty: 1, amount: 1290 }, { item: 'Dupatta', qty: 1, amount: 600 }], phone: '+91 94150 31188', email: 'aman.v@example.com' },
  ],
  'Shopify Order Cancelled': [{ label: '#1179 cancelled · ₹3,120', name: '#1179', party: 'Kavya Iyer', amount: 3120, phone: '+91 99620 11790', email: 'kavya@example.com' }],
  'Zoho Books Invoice Created': [{ label: 'INV-00918 · Star Metals · ₹86,400', name: 'INV-00918', party: 'Star Metals', amount: 86400, items: [{ item: 'MS angle 40mm', qty: 120, amount: 50400 }, { item: 'MS flat 25mm', qty: 80, amount: 28800 }, { item: 'Cutting charges', qty: 1, amount: 7200 }], phone: '+91 97690 33110', email: 'accounts@starmetals.example' }],
  'Zoho Books Payment Recorded': [{ label: 'Prime Packaging paid ₹1,48,000 in Zoho Books', name: 'INV-00902', party: 'Prime Packaging', amount: 148000, phone: '+91 98111 20456', email: 'sales@primepack.example' }],
  'Google Sheet Row Added': [{ label: 'Row 42 in “Field visits” · Shree Agro', name: 'Visit row 42', party: 'Shree Agro', amount: 0, phone: '+91 98500 42420', email: 'shree@shreeagro.example' }],
  'Email Received (Gmail)': [{ label: 'PO email from Om Textiles with a PDF', name: 'PO OT/221', party: 'Om Textiles', amount: 126000, phone: '+91 99300 21877', email: 'om@omtextiles.example' }],
  'WhatsApp Reply Received': [{ label: 'Balaji Traders replied “1”', name: 'Reply: 1', party: 'Balaji Traders', amount: 48500, phone: '+91 98201 44120', email: 'accounts@balajitraders.example' }],
  'Tally Voucher Saved': [{ label: 'Sales voucher 3341 · Jai Foods · ₹54,000', name: 'Voucher 3341', party: 'Jai Foods', amount: 54000, phone: '+91 98670 55102', email: 'jai@jaifoods.example' }],
  'JustDial Lead Received': [{ label: 'Navjeevan Clinic · AMC enquiry', name: 'JD-5521', party: 'Navjeevan Clinic', amount: 45000, phone: '+91 98111 55210', email: 'admin@navjeevan.example' }],
  'Shipment Delivered (Shiprocket)': [{ label: '#1187 delivered · Pune', name: '#1187', party: 'Ritika Sharma', amount: 2340, phone: '+91 98220 11870', email: 'ritika@example.com' }],
  'Payment Received (Cashfree)': [{ label: 'Sai Polymers paid ₹73,250 on Cashfree', name: 'INV-0038', party: 'Sai Polymers', amount: 73250, phone: '+91 98330 73250', email: 'billing@saipolymers.example' }],
  'Missed Call (Exotel)': [{ label: 'Missed call from +91 90040 88123', name: 'Missed call', party: 'Ganga Agro', amount: 0, phone: '+91 90040 88123', email: 'info@gangaagro.example' }],
  'Every Day at 9 AM': [{ label: 'Today’s run · 6 invoices due', name: '6 invoices', party: 'Sudarshan Karn', amount: 340000, phone: '+91 98765 00001', email: 'owner@demo.transformbiz.in' }],
  'Every Monday at 10 AM': [{ label: 'This Monday · 14 open deals', name: '14 open deals', party: 'Sales team', amount: 1860000, email: 'sales@demo.transformbiz.in' }],
  'Every Hour': [{ label: '11 AM check · 3 new orders', name: '3 new orders', party: 'Dispatch team', amount: 18400, phone: '+91 98765 00002', email: 'dispatch@demo.transformbiz.in' }],
  'Every Day at 6 PM': [{ label: 'Today’s close · ₹2,14,000 collected', name: 'Day close', party: 'Sudarshan Karn', amount: 214000, phone: '+91 98765 00001', email: 'owner@demo.transformbiz.in' }],
  'On the 5th of Every Month': [{ label: 'December rent and EMI run', name: 'December dues', party: 'Accounts team', amount: 185000, email: 'accounts@demo.transformbiz.in' }],
  'Month End': [{ label: 'December close · 182 invoices', name: 'December 2026', party: 'Your CA', amount: 4120000, email: 'ca@demo.example' }],
  'Webhook Received': [{ label: 'Order #1042 posted by your website', name: 'Order #1042', party: 'Neha Kapoor', amount: 3450, phone: '+91 98765 43210', email: 'neha@demo.example' }],
  'Leave Requested': [{ label: 'Rohan Mehta · 2 days casual leave', name: 'Leave LR-118', party: 'Rohan Mehta', amount: 0, customerType: 'Staff', phone: '+91 98765 43211', email: 'rohan@demo.example' }],
}
const schedSample = (t: string) => { const sc = parseSchedule(t); return sc ? SAMPLES[sc.every === 'hours' ? 'Every Hour' : sc.every === 'month' ? 'Month End' : 'Every Day at 9 AM'] : undefined }
export const sampleFor = (t: string): Sample[] => SAMPLES[t] ?? schedSample(t) ?? [{ label: `${t} · sample record`, name: 'Sample record', party: 'Neha Kapoor', amount: 60000, daysOverdue: 0, customerType: 'Staff', phone: '+91 98765 43210', email: 'neha@demo.example' }]

const firstNum = (s: string) => +(s.replace(/,/g, '').match(/\d+(\.\d+)?/)?.[0] ?? 0)
export const appOn = (name: string) => getRows('integrations').find((i) => i.name === name)?.status === 'Connected'
export const tallyOn = () => appOn('Tally Prime')
/** Put the record's values into a message. */
export const fill = (t: string, s: Sample, owner = 'Sudarshan') => t.replace(/\{party\}/g, s.party).replace(/\{name\}/g, s.name).replace(/\{amount\}/g, money(s.amount)).replace(/\{days\}/g, String(s.daysOverdue ?? 0)).replace(/\{owner\}/g, owner).replace(/\{result\}/g, s.result ?? '{result}').replace(/\{item\}/g, s.item ?? '{item}').replace(/\{qty\}/g, String(s.qty ?? '{qty}'))

/** The list a repeat walks through. Samples carry real-looking lines; anything else gets two plain lines so a test still shows the shape. */
export const itemsOf = (s: Sample) => s.items?.length ? s.items : [{ item: `${s.name}, line 1`, qty: 1, amount: Math.round(s.amount * 0.6) }, { item: `${s.name}, line 2`, qty: 1, amount: s.amount - Math.round(s.amount * 0.6) }]
export type Outcome = { state: 'ok' | 'stop' | 'fail' | 'skip' | 'branch' | 'warn'; text: string; fix?: string; branch?: Outcome[]; result?: string }

/** Arithmetic on numbers only (+ - * / and brackets), so a formula can never run code. Returns NaN when the text isn't a sum. */
export function calc(expr: string): number {
  const t = expr.replace(/[₹,\s]/g, '').replace(/×/g, '*').replace(/÷/g, '/')
  if (!/^[\d.+\-*/()%]+$/.test(t)) return NaN
  let i = 0
  const num = (): number => {
    if (t[i] === '(') { i++; const v = sum(); if (t[i] !== ')') throw 0; i++; return v }
    if (t[i] === '-') { i++; return -num() }
    const m = t.slice(i).match(/^\d+(\.\d+)?%?/); if (!m) throw 0; i += m[0].length
    return m[0].endsWith('%') ? parseFloat(m[0]) / 100 : parseFloat(m[0])
  }
  const prod = (): number => { let v = num(); while (t[i] === '*' || t[i] === '/') { const o = t[i++]; const r = num(); v = o === '*' ? v * r : v / r } return v }
  const sum = (): number => { let v = prod(); while (t[i] === '+' || t[i] === '-') { const o = t[i++]; const r = prod(); v = o === '+' ? v + r : v - r } return v }
  try { const v = sum(); return i === t.length && isFinite(v) ? v : NaN } catch { return NaN }
}
const raw = (t: string, s: Sample) => t.replace(/\{amount\}/g, String(s.amount)).replace(/\{days\}/g, String(s.daysOverdue ?? 0))
/** "Today + 7 days", "Due date + 30 days", "End of month": the date a later step can use. */
export function dateFrom(detail: string, s: Sample, today = new Date()): Date {
  const d = new Date(today)
  if (/due/i.test(detail) && s.daysOverdue) d.setDate(d.getDate() - s.daysOverdue)
  if (/end of (the )?month/i.test(detail)) return new Date(d.getFullYear(), d.getMonth() + 1, 0)
  const m = detail.match(/([+-])\s*(\d+)\s*(day|week|month)/i)
  if (m) { const n = +m[2] * (m[1] === '-' ? -1 : 1); if (/month/i.test(m[3])) d.setMonth(d.getMonth() + n); else d.setDate(d.getDate() + n * (/week/i.test(m[3]) ? 7 : 1)) }
  return d
}
const fmtD = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

function condition(st: Step, s: Sample): { pass: boolean; val: string; wait?: boolean } {
  const n = firstNum(st.detail)
  if (/business hours/i.test(st.label)) { const h = s.hour ?? 11; const inside = h >= 9 && h < 20; return { pass: true, wait: !inside, val: inside ? `arrived at ${h > 12 ? h - 12 : h} ${h >= 12 ? 'PM' : 'AM'}, inside hours` : `arrived at ${h > 12 ? h - 12 : h} ${h >= 12 ? 'PM' : 'AM'}` } }
  if (/phone number/i.test(st.label)) return { pass: !!s.phone, val: s.phone ? `${s.party} has a phone number` : `${s.party} has no phone number` }
  if (/amount/i.test(st.label)) return { pass: s.amount > n, val: money(s.amount) }
  if (/overdue/i.test(st.label)) return { pass: (s.daysOverdue ?? 0) > n, val: `${s.daysOverdue ?? 0} days overdue` }
  if (/payment mode/i.test(st.label)) return { pass: (s.paymentMode ?? 'Prepaid').toLowerCase() === st.detail.trim().toLowerCase(), val: s.paymentMode ?? 'Prepaid' }
  if (/type/i.test(st.label)) return { pass: (s.customerType ?? '').toLowerCase() === st.detail.trim().toLowerCase(), val: s.customerType ?? 'no type' }
  return { pass: true, val: 'no rule to check' }
}

/** What one action, wait or approval does with this record, or why it can't. */
function act(st: Step, s: Sample, depth = 0): Outcome {
  const msg = /^template:/i.test(st.detail) ? `Hello ${s.party}, ${s.name} for ${money(s.amount)}${s.daysOverdue ? ` is ${s.daysOverdue} days overdue` : ''}. You can pay by UPI or bank transfer, or reply here to talk to us.` : fill(st.detail, s)
  if (st.type === 'delay') return { state: 'ok', text: /until/i.test(st.label) ? `Waits until ${st.detail}. Skipped in a test so you see the rest now.` : `Waits ${st.detail}. Skipped in a test so you see the rest now.` }
  if (st.type === 'approval') return { state: 'ok', text: `${st.detail} is asked to approve ${s.name}${s.amount ? ` (${money(s.amount)})` : ''}. Later steps wait for a yes; a no ends the run.` }
  if (st.label === 'Run another workflow') {
    const w = getRows('workflows').find((x) => String(x.name).trim().toLowerCase() === st.detail.trim().toLowerCase())
    if (!w) return { state: 'fail', text: `No saved workflow is called “${st.detail}”.`, fix: 'Pick one from the list in this step.' }
    if (depth >= 2) return { state: 'fail', text: `“${w.name}” would start a third workflow in a row.`, fix: 'Keep it to two levels so a loop of workflows can’t run forever.' }
    if (w.status === 'Draft') return { state: 'fail', text: `“${w.name}” is still a draft.`, fix: 'Test it and switch it on first.' }
    const r = simulate(parseSteps(w.stepsJson), s, depth + 1), v = verdictOf(r)
    const bad = r.find((x) => x.state === 'fail')
    return v === 'fail' ? { state: 'fail', text: `Runs “${w.name}”, which would fail: ${bad?.text.replace(/^Runs “[^”]+”, which would fail: /, '')}`, fix: bad?.fix ?? `Fix it in “${w.name}”.` }
      : { state: 'ok', text: `Runs “${w.name}” with this record (${r.length} step${r.length === 1 ? '' : 's'}${v === 'stop' ? '; its own condition stops it for this record' : v === 'branch' ? '; it takes its “if no” path' : ', all go through'}).` }
  }
  if (st.label === 'Calculate value') {
    const v = calc(raw(st.detail, s))
    if (isNaN(v)) return { state: 'fail', text: `Can’t work out “${st.detail}”.`, fix: 'Use numbers, {amount} or {days} with + − × ÷ and brackets, e.g. {amount} * 1.18 or {amount} * 2%.' }
    const r = money(Math.round(v * 100) / 100)
    return { state: 'ok', text: `${fill(st.detail, s)} = ${r}. Later steps can use it as {result}.`, result: r }
  }
  if (st.label === 'Format date') { const r = fmtD(dateFrom(st.detail, s)); return { state: 'ok', text: `${st.detail} = ${r}. Later steps can use it as {result}.`, result: r } }
  if (st.label === 'Look up customer in CRM') return s.party ? { state: 'ok', text: `Found ${s.party} in the CRM${s.phone ? `: ${s.phone}` : ', no phone on file'}${s.email ? `, ${s.email}` : ''}. Later steps can use the details.`, result: s.party } : { state: 'fail', text: 'No customer name on this record to look up.', fix: 'Start from a trigger that carries a customer.' }
  const app = appOfAction(st.label)
  if (app && !appOn(app)) return { state: 'fail', text: `${app} is not connected.`, fix: `Connect ${app} on the Apps page, then test again.` }
  const d = fill(st.detail, s), L = st.label
  if (/whatsapp|summary/i.test(L)) {
    if (/summary/i.test(L)) return { state: 'ok', text: `WhatsApp to you: “${msg}”` }
    if (!s.phone) return { state: 'fail', text: `Can’t send: ${s.party} has no phone number.`, fix: `Add a mobile number to ${s.party}, or put “If phone number is on file” before this step and give it an “if no” path that emails instead.` }
    return /document/i.test(L) ? { state: 'ok', text: `WhatsApp to ${s.party} (${s.phone}): ${d}, sent as a PDF.` } : { state: 'ok', text: `WhatsApp to ${s.party} (${s.phone}): “${msg}”` }
  }
  if (/call customer/i.test(L)) return s.phone ? { state: 'ok', text: `Exotel rings ${s.phone}, then: ${d}.` } : { state: 'fail', text: `Can’t call: ${s.party} has no phone number.`, fix: 'Add a mobile number to the record.' }
  if (/email/i.test(L)) return s.email ? { state: 'ok', text: `Email to ${s.email}: ${d}${/attachment/i.test(L) ? ', PDF attached' : ''}.` } : { state: 'fail', text: `Can’t send: no email address for ${s.party}.`, fix: 'Add an email address to the record.' }
  if (app === 'Tally Prime') return { state: 'ok', text: `${d} for ${money(s.amount)} goes to Tally Prime.` }
  if (app === 'Zoho Books') return { state: 'ok', text: `Zoho Books: ${d}.` }
  if (app === 'Google Sheets') return { state: 'ok', text: /add row/i.test(L) ? `New row in ${fill(st.detail.replace(/^sheet:\s*/i, ''), s)}: ${s.item ? `${s.item} on ${s.name}` : s.name} · ${s.party} · ${money(s.amount)}.` : /look up/i.test(L) ? `Looks up ${d}; the row’s values can be used in later steps.` : `Updates ${d}.` }
  if (app === 'Shopify') return { state: 'ok', text: `Shopify order ${s.name}: ${/tag/i.test(L) ? `tag added (${st.detail.replace(/^tag:\s*/i, '')})` : 'marked fulfilled, customer gets Shopify’s shipping email'}.` }
  if (/payment link/i.test(L)) return { state: 'ok', text: `${app} payment link for ${money(s.amount)} made for ${s.name}, ready to send in the next step.` }
  if (app === 'Shiprocket') return { state: 'ok', text: `Shipment for ${s.name} to ${s.party}; Shiprocket picks the courier and the tracking number comes back for later steps.` }
  if (/webhook/i.test(L)) return { state: 'ok', text: `${st.detail} with {"record":"${s.name}","party":"${s.party}","amount":${s.amount}}` }
  if (/task/i.test(L)) return { state: 'ok', text: `Task “${d}” for ${s.name}.` }
  if (app) return { state: 'ok', text: `${app}: ${d}.` }
  return { state: 'ok', text: `${d} on ${s.name}.` }
}

/** Work out what each step would do with the sample record, without sending anything. */
export function simulate(steps: Step[], s: Sample, depth = 0): Outcome[] {
  const out: Outcome[] = []; let halted: string | null = null
  for (const st of steps) {
    if (halted) { out.push({ state: 'skip', text: halted }); continue }
    let o: Outcome
    if (st.type === 'condition') {
      const c = condition(st, s)
      if (c.pass) o = { state: 'ok', text: c.wait ? `${c.val}, outside ${st.detail}. It waits until opening time, then carries on.` : `Yes: ${c.val}. Carries on.` }
      else if (st.otherwise?.length) {
        const br = simulate(st.otherwise, s, depth)
        o = { state: 'branch', text: `No: ${c.val}. Takes the “if no” path instead.`, branch: br }
        halted = 'Not reached: this record took the “if no” path.'
        if (br.some((b) => b.state === 'fail')) o.state = 'fail'
      } else o = { state: 'stop', text: `No: ${c.val}. The automation stops here and does nothing more, which is right for this record.` }
    } else if (st.type === 'loop') {
      const list = itemsOf(s), body = st.otherwise ?? []
      if (!body.length) o = { state: 'fail', text: `Nothing to repeat yet for the ${list.length} items.`, fix: 'Add at least one step inside the repeat.' }
      else {
        const runs = list.map((it) => simulate(body, { ...s, item: it.item, qty: it.qty, amount: it.amount }))
        const bad = runs.findIndex((r) => r.some((x) => x.state === 'fail'))
        o = bad >= 0 ? { state: 'fail', text: `Stopped at item ${bad + 1} of ${list.length} (${list[bad].item}).`, branch: runs[bad] }
          : { state: 'ok', text: `Ran ${body.length} step${body.length > 1 ? 's' : ''} for each of ${list.length} items: ${list.map((it) => `${it.item} (${money(it.amount)})`).join(', ')}. The first item’s results are shown inside.`, branch: runs[0] }
      }
    } else { o = act(st, s, depth); if (o.result) s = { ...s, result: o.result } }
    if (o.state === 'fail' && st.onFail === 'skip' && canSkip(st)) o = { ...o, state: 'warn', text: `${o.text} This step is set to carry on, so it is skipped and the rest still runs. You still get the failure alert.` }
    if (o.state === 'stop' || o.state === 'fail') halted = halted ?? 'Not reached'
    out.push(o)
  }
  return out
}
export const verdictOf = (res: Outcome[]) => res.some((o) => o.state === 'fail') ? 'fail' : res.some((o) => o.state === 'stop') ? 'stop' : res.some((o) => o.state === 'warn' || o.branch?.some((b) => b.state === 'warn')) ? 'warn' : res.some((o) => o.state === 'branch') ? 'branch' : 'ok'

/** Turn a sentence like "when an invoice is 7 days overdue send a WhatsApp, wait 3 days, then email" into steps. Plain keyword matching: the owner checks the result. */
export function describeToSteps(text: string): { trigger?: string; steps: Step[]; unread: string[] } {
  const t = text.toLowerCase()
  const trigger = /indiamart/.test(t) ? 'IndiaMART Lead Received' : /justdial/.test(t) ? 'JustDial Lead Received' : /missed call/.test(t) ? 'Missed Call (Exotel)'
    : /shopify/.test(t) ? (/cancel/.test(t) ? 'Shopify Order Cancelled' : 'Shopify Order Placed') : /zoho/.test(t) && /(invoice|bill) (is )?(created|made|raised)|new invoice/.test(t) ? 'Zoho Books Invoice Created'
    : /zoho/.test(t) && /pay/.test(t) ? 'Zoho Books Payment Recorded' : /saved? in tally|tally (voucher|bill)|voucher (is )?saved/.test(t) ? 'Tally Voucher Saved'
    : /(row|line) (is )?added|new row|sheet gets/.test(t) ? 'Google Sheet Row Added' : /(email|mail) (comes|arrives|is received)|in (my|the) inbox|gets an email|receive an email/.test(t) ? 'Email Received (Gmail)'
    : /(replies|reply|answers) on whatsapp|whatsapp (reply|replies)/.test(t) ? 'WhatsApp Reply Received' : /delivered|delivery/.test(t) ? 'Shipment Delivered (Shiprocket)' : /cashfree/.test(t) ? 'Payment Received (Cashfree)'
    : /overdue|unpaid|due invoice/.test(t) ? 'Invoice Overdue' : /razorpay|payment (is )?received|pays|paid/.test(t) ? 'Payment Received (Razorpay)'
    : /lead|enquir/.test(t) ? 'New Lead Created' : /stock|reorder/.test(t) ? 'Stock Below Reorder' : /leave/.test(t) ? 'Leave Requested' : /\bpo\b|purchase order/.test(t) ? 'PO Created'
    : scheduleFromText(t) ?? (/every hour|hourly/.test(t) ? 'Every Hour' : /evening|6 ?pm|end of (the )?day/.test(t) ? 'Every Day at 6 PM' : /5th|fifth/.test(t) ? 'On the 5th of Every Month'
    : /every day|daily|each morning/.test(t) ? 'Every Day at 9 AM' : /monday|weekly|every week/.test(t) ? 'Every Monday at 10 AM' : /month end|end of (the )?month/.test(t) ? 'Month End'
    : /form/.test(t) ? 'Form Submitted' : /webhook|website order|api/.test(t) ? 'Webhook Received' : /approval/.test(t) ? 'Approval Pending' : undefined)
  // Phrases about failures set how steps fail; they aren't steps themselves, so take them out before splitting.
  const body = t.replace(/\b(even )?if (it|this|that|a step|any step|the [a-z ]+?) fails?\b[^.;]*?(carry on|continue|keep going|skip it)\b/g, ' ')
    .replace(/(carry on|continue|keep going|don.?t stop|do not stop|skip it)\b[^.;,]*?\bfails?\b/g, ' ')
  const parts = body.split(/,|\bthen\b|\band\b|\.|;|\bafter that\b/).map((p) => p.trim()).filter(Boolean)
  const steps: Step[] = []; const unread: string[] = []
  let into: Step[] | null = null, made = 0
  const push = (type: StepType, label: string, detail: string) => { const st: Step = { id: newStepId() + made, type, label, detail }; made++; if (type === 'loop') { st.otherwise = []; steps.push(st); into = st.otherwise } else (into ?? steps).push(st) }
  for (const p of parts) {
    const num = p.replace(/,/g, '').match(/(\d+(\.\d+)?)\s*(lakh|l\b|k\b)?/)
    const n = num ? +num[1] * (num[3]?.startsWith('l') ? 100000 : num[3] === 'k' ? 1000 : 1) : 0
    const before = made
    // A phrase can hold a condition and an action ("above 1 lakh, get the director's approval"): check rules first, then what to do.
    if (/(above|over|more than|greater than)/.test(p) && n && !/day|hour/.test(p)) push('condition', 'If amount is above', `₹${n.toLocaleString('en-IN')}`)
    else if (/(\d+)\s*days?/.test(p) && /overdue|late/.test(p)) push('condition', 'If days overdue exceed', `${num?.[1] ?? 7} days`)
    if (/business hours|office hours|working hours/.test(p)) push('condition', 'Only during business hours', '9 AM to 8 PM')
    if (/wait|after \d|later/.test(p) && num) push('delay', 'Wait', `${num[1]} ${/hour/.test(p) ? 'hours' : 'days'}`)
    if (/for (each|every) (line|item|product)|each (line|item) on/.test(p)) push('loop', 'For each line item', 'Lines on {name}')
    else if (/for (each|every) row/.test(p)) push('loop', 'For each row in the sheet', 'Sheet: Orders, today’s rows')
    else if (/for (each|every) (open |unpaid |overdue )?invoice/.test(p)) push('loop', 'For each open invoice of the customer', 'Unpaid invoices of {party}')
    if (/(run|start|use) (the |my |our )?[“"']?([\w ]+?)[”"']? workflow/.test(p)) { const m = p.match(/(run|start|use) (the |my |our )?[“"']?([\w ]+?)[”"']? workflow/)!, words = m[3].trim().split(/\s+/).map((x) => x.replace(/s$/, '')); const w = getRows('workflows').find((x) => words.every((wd) => String(x.name).toLowerCase().includes(wd))); push('action', 'Run another workflow', w ? String(w.name) : m[3].trim()) }
    if (/\bcod\b|cash on delivery/.test(p)) push('condition', 'If payment mode is', 'COD')
    if (/\bgst\b|tax|calculate|percent|%|discount|interest/.test(p) && !/gstr|file/.test(p)) push('action', 'Calculate value', /discount/.test(p) ? '{amount} * 90%' : /interest/.test(p) ? '{amount} * 18% * {days} / 365' : '{amount} * 1.18')
    else if (/look ?up|find (the )?customer/.test(p)) push('action', 'Look up customer in CRM', 'Find {party}')
    else if (/due date|date|deadline/.test(p) && num) push('action', 'Format date', `Today + ${num[1]} days`)
    if (/approv/.test(p)) push('approval', 'Request approval', /director|owner|l2/.test(p) ? 'L2 Director' : 'L1 Manager')
    else if (/whatsapp/.test(p) && /pdf|document|invoice copy|the bill|the invoice/.test(p)) push('action', 'Send WhatsApp document', 'Invoice PDF for {name} to {party}')
    else if (/tally/.test(p) && /push|sync|post|send|into|to tally/.test(p)) push('action', /sales|bill/.test(p) ? 'Create sales voucher in Tally' : 'Push to Tally', /sales|bill/.test(p) ? 'Sales voucher for {name}' : 'Receipt voucher')
    else if (/zoho/.test(p) && /contact|customer/.test(p)) push('action', 'Create contact in Zoho Books', 'Customer {party}')
    else if (/zoho/.test(p) && /invoice|bill/.test(p) && !/created|is made|raised/.test(p)) push('action', 'Create invoice in Zoho Books', 'Invoice for {party}, {amount}')
    else if (/zoho/.test(p) && /pay/.test(p)) push('action', 'Record payment in Zoho Books', '{amount} against {name}')
    else if (/fulfil/.test(p)) push('action', 'Mark Shopify order fulfilled', 'With the tracking number')
    else if (/\btag\b/.test(p)) push('action', 'Add tag to Shopify order', 'Tag: COD confirmed')
    else if (/shiprocket|courier|ship it|dispatch|book (a )?shipment/.test(p)) push('action', 'Create Shiprocket shipment', 'Ship {name} to {party}')
    else if (/payment link|pay link/.test(p)) push('action', /cashfree/.test(p) ? 'Create Cashfree payment link' : 'Create Razorpay payment link', '{amount} for {name}')
    else if (/drive|save (the )?(file|pdf|attachment)/.test(p)) push('action', 'Save file to Google Drive', 'Folder: Invoices / {name}.pdf')
    else if (/calendar|meeting|event/.test(p)) push('action', 'Add calendar event', 'Follow-up call with {party} tomorrow 11 AM')
    else if (/slack/.test(p)) push('action', 'Post to Slack', 'Channel: #sales')
    else if (/call (them |it )?back|\bring\b/.test(p)) push('action', 'Call customer (Exotel)', 'Connect {party} to the sales desk')
    else if (/summary|report to me|tell me/.test(p)) push('action', 'Send me a summary', 'WhatsApp to the owner')
    else if (/whatsapp|message|sms/.test(p)) push('action', 'Send WhatsApp message', /Shopify/.test(trigger ?? '') ? 'Hi {party}, please reply 1 to confirm your order {name} for {amount}.' : /Lead/.test(trigger ?? '') ? 'Namaste {party}, thanks for your enquiry. Our team will call you today.' : /Payment/.test(trigger ?? '') ? 'Thank you {party}, we have received {amount} against {name}.' : trigger === 'Invoice Overdue' ? `Hello {party}, {name} for {amount} is {days} days overdue.${steps.some((x) => x.label === 'Calculate value') ? ' Interest of {result} now applies as per our terms.' : ''} You can pay by UPI or bank transfer.` : PRESET.action[0].detail)
    else if (/e-?mail|mail/.test(p)) push('action', 'Send email', /\bca\b|accountant/.test(p) ? 'To: CA' : /supplier|vendor/.test(p) ? 'To: supplier' : 'To: {party}')
    else if (/task|assign|\bcall\b/.test(p) && !/missed call/.test(p)) push('action', 'Create task', /purchase/.test(p) ? 'Assign to Purchase Manager' : 'Assign to Sales Manager')
    else if (/sheet|excel/.test(p)) push('action', /update|strike|remove|cancel/.test(p) ? 'Update row in Google Sheet' : 'Add row to Google Sheet', /update|strike|remove|cancel/.test(p) ? 'Sheet: Orders, find {name}' : 'Sheet: Daily log')
    else if (/webhook|post to|api/.test(p)) push('action', 'Call webhook', 'POST https://your-erp.example/hooks/transformbiz')
    else if (/mark|update|set status|crm|create (a )?(customer|lead)/.test(p)) push('action', 'Update record', /paid/.test(p) ? 'Set status = Paid' : /customer|lead|crm/.test(p) ? 'Create record in CRM' : 'Set status = In Review')
    if (made === before && (!/^(when|if|whenever|once|every|on)\b/.test(p) || p.split(' ').length > 7)) unread.push(p)
  }
  // "even if the sheet fails, carry on" / "don't stop if it fails": mark the actions that phrase names, or all actions if it names none.
  if (/(carry on|continue|keep going|don.?t stop|do not stop|skip it)[^.]*\bfail|\bfail[^.]*(carry on|continue|keep going|skip it)/.test(t)) {
    const named = flat(steps).filter((x) => x.type === 'action' && (/sheet/.test(t) && /Sheet/.test(x.label) || /summary/.test(t) && /summary/.test(x.label) || /webhook/.test(t) && /webhook/i.test(x.label)))
    for (const x of named.length ? named : flat(steps).filter((x) => x.type === 'action')) x.onFail = 'skip'
  }
  return { trigger, steps, unread }
}

/** Why a run failed, what fixes it, and whether a plain retry can work. */
export const FAILURES: Record<string, { fix: string; retry: 'ok' | 'data' | 'tally'; step: RegExp; reply: string }> = {
  'WhatsApp API timeout': { fix: 'WhatsApp was slow to answer. A retry usually goes through.', retry: 'ok', step: /whatsapp|summary/i, reply: '{"error":{"code":131000,"message":"Request timed out after 30s"}}' },
  'Tally connection refused': { fix: 'Tally Prime has to be open on the office PC with the connector running, and connected here.', retry: 'tally', step: /tally/i, reply: '{"error":"ECONNREFUSED 192.168.1.20:9000"}' },
  'Missing customer phone number': { fix: 'Add a mobile number to the customer, then retry.', retry: 'data', step: /whatsapp/i, reply: '{"error":{"code":131009,"message":"Parameter value is not valid: to"}}' },
}
export const causeOf = (detail: unknown) => FAILURES[String(detail ?? '').split(' · ')[0]]

/** Retry a failed run honestly: it only succeeds when the cause is gone. */
export function retryRun(r: Record<string, any>, save: (key: string, row: Record<string, any>) => void): { ok: boolean; why: string } {
  const cause = causeOf(r.detail)
  if (cause?.retry === 'data') return { ok: false, why: 'Still failing: the customer has no phone number. Add one, then retry.' }
  if (cause?.retry === 'tally' && !tallyOn()) return { ok: false, why: 'Still failing: Tally Prime isn’t connected. Connect it on the Apps page first.' }
  save('runs', { workflow: r.workflow, startedAt: new Date().toISOString().slice(0, 10), status: 'Success', durationSec: 4, record: r.record, detail: `Retry of ${r.code}: all steps completed` })
  save('runs', { ...r, status: 'Resolved', detail: `${String(r.detail).split(' · ')[0]} · fixed by retry` })
  return { ok: true, why: 'Retried, and the run went through.' }
}

export type TraceStep = { step: Step; state: 'ok' | 'fail' | 'skip' | 'branch' | 'warn'; text: string; ms: number; sent?: string; got?: string }
/** The step-by-step log of a past run: what each step did with the record, how long it took, what went out and what came back. */
export function traceRun(run: Record<string, any>, wf: Record<string, any> | undefined): { sample: Sample; steps: TraceStep[] } {
  const steps = parseSteps(wf?.stepsJson)
  const pool = sampleFor(wf?.trigger ?? '')
  const h = [...String(run.id)].reduce((a, c) => a + c.charCodeAt(0), 0)
  const rotated = pool.map((_, i) => pool[(i + h) % pool.length])
  const passes = (x: Sample) => !!x.phone && steps.every((st) => st.type !== 'condition' || condition(st, x).pass)
  let sample = pool.find((x) => x.label === run.record) ?? rotated.find(passes) ?? rotated.find((x) => !!x.phone) ?? pool[0]
  const cause = run.status === 'Success' ? undefined : causeOf(run.detail)
  if (cause?.retry === 'data') sample = { ...sample, phone: '' }
  let failAt = cause ? steps.findIndex((s) => cause.step.test(s.label) || (s.otherwise ?? []).some((o) => cause.step.test(o.label))) : -1
  if (cause && failAt < 0) failAt = steps.length - 1
  const total = Math.max(1, +run.durationSec || 3) * 1000
  const carry = failAt >= 0 && steps[failAt]?.onFail === 'skip' && canSkip(steps[failAt])
  const out: TraceStep[] = steps.map((st, i) => {
    const ms = Math.round(total / Math.max(1, steps.length) * (0.6 + ((h + i * 7) % 9) / 10))
    if (failAt >= 0 && i > failAt && !carry) return { step: st, state: 'skip', text: 'Not reached', ms: 0 }
    if (i === failAt) return { step: st, state: carry ? 'warn' : 'fail', text: `${String(run.detail).split(' · ')[0]}. ${carry ? 'This step is set to carry on, so the rest still ran. ' : ''}${cause!.fix}`, ms, sent: JSON.stringify({ to: sample.phone || null, record: sample.name, amount: sample.amount }), got: cause!.reply }
    if (st.type === 'condition') { const c = condition(st, sample); return { step: st, state: 'ok', text: `Checked: ${c.val}. Carried on.`, ms: 40 } }
    if (st.type === 'delay') return { step: st, state: 'ok', text: `Waited ${st.detail}.`, ms: 0 }
    if (st.type === 'loop') { const n = itemsOf(sample).length; return { step: st, state: 'ok', text: `Repeated ${(st.otherwise ?? []).length} step${(st.otherwise ?? []).length === 1 ? '' : 's'} for each of ${n} items.`, ms: ms * n } }
    const o = act(st, { ...sample, phone: sample.phone || '+91 98000 00000' })
    if (o.result) sample = { ...sample, result: o.result }
    const done = o.state === 'ok' ? o.text.replace(/^WhatsApp to/, 'WhatsApp sent to').replace(/^Email to/, 'Email sent to').replace(/is asked to approve/, 'approved') : `${st.label}: done.`
    return { step: st, state: 'ok', text: done, ms, sent: st.type === 'action' ? JSON.stringify({ record: sample.name, party: sample.party, amount: sample.amount }) : undefined, got: st.type === 'action' ? (/whatsapp|summary/i.test(st.label) ? '{"messages":[{"id":"wamid.HBgM…","message_status":"accepted"}]}' : '{"status":"ok"}') : undefined }
  })
  return { sample, steps: out }
}

export type Version = { at: string; by: string; note: string; trigger: string; stepsJson: string }
export const parseVersions = (s?: string): Version[] => { try { const v = JSON.parse(s ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
/** Plain-English list of what changed between two versions, for the history panel. */
export function diffSteps(before: Step[], after: Step[], tb?: string, ta?: string): string {
  const notes: string[] = []
  if (tb && ta && tb !== ta) notes.push(`starts on “${ta}” instead of “${tb}”`)
  const bi = new Map(before.map((s) => [s.id, s]))
  for (const s of after) { const o = bi.get(s.id); if (!o) notes.push(`added “${s.label}”`); else if (o.detail !== s.detail || o.label !== s.label) notes.push(`changed “${s.label}” to ${s.detail}`); if (o && (o.otherwise?.length ?? 0) !== (s.otherwise?.length ?? 0)) notes.push(`changed the “if no” path of “${s.label}”`); if (o && !!o.onFail !== !!s.onFail) notes.push(s.onFail ? `set “${s.label}” to carry on if it fails` : `set “${s.label}” to stop the run if it fails`) }
  for (const s of before) if (!after.some((x) => x.id === s.id)) notes.push(`removed “${s.label}”`)
  if (!notes.length && before.map((s) => s.id).join() !== after.map((s) => s.id).join()) notes.push('reordered the steps')
  return notes.length ? notes.slice(0, 3).join('; ') + (notes.length > 3 ? ` and ${notes.length - 3} more` : '') : 'no step changes'
}

/** Seed rows for the workflows register, with a short version history on each. */
export function seedWorkflows(r: { int(a: number, b: number): number; day(o: number): string }, owner: () => string) {
  return SEEDED.map((x, i) => {
    const created = -r.int(30, 80)
    const versions: Version[] = [{ at: r.day(created), by: i % 2 ? 'Priya Nair' : 'Sudarshan Karn', note: 'Created from the recipe', trigger: x.trigger, stepsJson: JSON.stringify(x.steps) }]
    if (i === 0) {
      const older = x.steps.map((s) => (s.type === 'delay' ? { ...s, detail: '2 days' } : s))
      versions[0] = { ...versions[0], stepsJson: JSON.stringify(older) }
      versions.unshift({ at: r.day(-6), by: 'Priya Nair', note: 'Wait changed from 2 days to 3 days: customers said 2 felt pushy', trigger: x.trigger, stepsJson: JSON.stringify(x.steps) })
    }
    return {
      name: x.name, trigger: x.trigger, owner: owner(), runs: r.int(40, 1800), successRate: r.int(91, 100), hoursSaved: x.saves + r.int(0, 8), lastRun: r.day(-r.int(0, 5)),
      status: i === 7 ? 'Draft' : i === 5 ? 'Paused' : 'Active', stepsJson: JSON.stringify(x.steps), versionsJson: JSON.stringify(versions),
      autoRetry: i !== 5, notifyOnFail: i === 0 ? 'WhatsApp me' : 'Bell only',
    }
  })
}

/** A workflow as a file the owner can keep, send to another branch or load back. Carries steps and settings, never run history. */
export const EXPORT_FORMAT = 'transformbiz-workflow'
export function exportWorkflow(w: Record<string, any>): string {
  return JSON.stringify({ format: EXPORT_FORMAT, version: 1, name: w.name, trigger: w.trigger, autoRetry: !!w.autoRetry, notifyOnFail: w.notifyOnFail ?? 'Bell only', steps: parseSteps(w.stepsJson) }, null, 2)
}
const TYPES: StepType[] = ['condition', 'action', 'delay', 'approval', 'loop']
const validStep = (x: any): boolean => !!x && TYPES.includes(x.type) && typeof x.label === 'string' && typeof x.detail === 'string' && (!x.otherwise || (Array.isArray(x.otherwise) && x.otherwise.every(validStep)))
const clean = (x: any): Step => ({ id: newStepId(), type: x.type, label: String(x.label).slice(0, 80), detail: String(x.detail).slice(0, 600), ...(x.otherwise?.length ? { otherwise: x.otherwise.map(clean) } : {}), ...(x.onFail === 'skip' && (x.type === 'action' || x.type === 'loop') ? { onFail: 'skip' as const } : {}) })
/** Read a workflow file. Returns what to save, or why it can't be loaded. Unknown starts and steps are kept but named, so nothing is lost silently. */
export function importWorkflow(text: string): { ok: true; name: string; trigger: string; autoRetry: boolean; notifyOnFail: string; steps: Step[]; notes: string[] } | { ok: false; why: string } {
  let d: any
  try { d = JSON.parse(text) } catch { return { ok: false, why: 'That file isn’t a workflow file: it couldn’t be read as JSON.' } }
  if (d?.format !== EXPORT_FORMAT || !Array.isArray(d.steps)) return { ok: false, why: 'That file wasn’t made with “Download as file” here, so it can’t be loaded.' }
  if (d.steps.length > 60 || !d.steps.every(validStep)) return { ok: false, why: 'Some steps in the file are damaged, so nothing was loaded.' }
  const steps = d.steps.map(clean), notes: string[] = []
  const known = new Set(PRESET.action.map((a) => a.label).concat(PRESET.condition.map((c) => c.label), PRESET.loop.map((c) => c.label), 'Wait', 'Wait until', 'Request approval'))
  const odd = [...new Set(flat(steps).filter((x) => !known.has(x.label)).map((x) => x.label))]
  if (odd.length) notes.push(`Steps this version doesn’t know yet: ${odd.slice(0, 3).join(', ')}. Check them before switching on.`)
  const trigger = TRIGGERS.includes(d.trigger) ? d.trigger : parseSchedule(d.trigger) ? formatSchedule(parseSchedule(d.trigger)!) : 'New Lead Created'
  if (!TRIGGERS.includes(d.trigger) && !parseSchedule(d.trigger)) notes.push(`The start “${String(d.trigger).slice(0, 60)}” isn’t available here, so it starts on “New Lead Created” until you pick one.`)
  return { ok: true, name: String(d.name || 'Imported workflow').slice(0, 80), trigger, autoRetry: d.autoRetry !== false, notifyOnFail: ['Bell only', 'WhatsApp me', 'Email me'].includes(d.notifyOnFail) ? d.notifyOnFail : 'Bell only', steps, notes }
}

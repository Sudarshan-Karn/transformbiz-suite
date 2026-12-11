// Workflow automation: steps, recipes, test runs, run traces and versions. No screens here, so the builder,
// the run log and the home can all share it without import cycles.
import { GitBranch, Hourglass, ShieldCheck, Zap } from 'lucide-react'
import { getRows, money } from '@tb/core'

export type StepType = 'condition' | 'action' | 'delay' | 'approval'
/** One box in a workflow. A condition can carry an "if no" path that runs when the answer is no. */
export type Step = { id: string; type: StepType; label: string; detail: string; otherwise?: Step[] }

/** What starts a workflow: something happening in an app, a clock, or another system calling in. */
export const TRIGGER_GROUPS: { kind: 'app' | 'schedule' | 'webhook'; name: string; items: string[] }[] = [
  { kind: 'app', name: 'When something happens', items: ['New Lead Created', 'IndiaMART Lead Received', 'Invoice Overdue', 'Payment Received (Razorpay)', 'Stock Below Reorder', 'Leave Requested', 'PO Created', 'Approval Pending', 'Form Submitted'] },
  { kind: 'schedule', name: 'On a schedule', items: ['Every Day at 9 AM', 'Every Monday at 10 AM', 'Month End'] },
  { kind: 'webhook', name: 'From another system', items: ['Webhook Received'] },
]
export const TRIGGERS = TRIGGER_GROUPS.flatMap((g) => g.items)
export const triggerKind = (t: string) => TRIGGER_GROUPS.find((g) => g.items.includes(t))?.kind ?? 'app'

export const PRESET: Record<StepType, { label: string; detail: string }[]> = {
  condition: [
    { label: 'If amount is above', detail: '₹50,000' }, { label: 'If customer type is', detail: 'Distributor' }, { label: 'If days overdue exceed', detail: '15 days' },
    { label: 'Only during business hours', detail: '9 AM to 8 PM' }, { label: 'If phone number is on file', detail: 'Customer mobile' },
  ],
  action: [
    { label: 'Send WhatsApp message', detail: 'Hello {party}, {name} for {amount} is due. You can pay by UPI or reply here.' }, { label: 'Create task', detail: 'Assign to Sales Manager' },
    { label: 'Send email', detail: 'To: accounts team' }, { label: 'Update record', detail: 'Set status = In Review' }, { label: 'Push to Tally', detail: 'Voucher sync' },
    { label: 'Add row to Google Sheet', detail: 'Sheet: Daily log' }, { label: 'Call webhook', detail: 'POST https://your-erp.example/hooks/transformbiz' },
    { label: 'Send me a summary', detail: 'WhatsApp to the owner' },
  ],
  delay: [{ label: 'Wait', detail: '24 hours' }, { label: 'Wait', detail: '3 days' }, { label: 'Wait until', detail: '9 AM next working day' }],
  approval: [{ label: 'Request approval', detail: 'L2 Director' }, { label: 'Request approval', detail: 'L1 Manager' }],
}
export const STEP_STYLE: Record<StepType, { icon: any; cls: string; name: string; hint: string }> = {
  condition: { icon: GitBranch, cls: 'bg-amber-50 text-amber-700 ring-amber-200', name: 'Condition', hint: 'e.g. ₹50,000, 7 days, Distributor' },
  action: { icon: Zap, cls: 'bg-sky-50 text-sky-700 ring-sky-200', name: 'Action', hint: 'Message, person or field to set. Use {party}, {amount}…' },
  delay: { icon: Hourglass, cls: 'bg-slate-100 text-slate-600 ring-slate-200', name: 'Delay', hint: 'e.g. 24 hours, 3 days' },
  approval: { icon: ShieldCheck, cls: 'bg-violet-50 text-violet-700 ring-violet-200', name: 'Approval', hint: 'Who approves' },
}
/** Fields a message can pull from the record that started the run. */
export const PLACEHOLDERS: { tag: string; label: string }[] = [
  { tag: '{party}', label: 'Customer / party' }, { tag: '{name}', label: 'Document no.' }, { tag: '{amount}', label: 'Amount' }, { tag: '{days}', label: 'Days overdue' }, { tag: '{owner}', label: 'Your name' },
]
export const takesText = (s: Step) => s.type === 'action' && /whatsapp|email|summary/i.test(s.label)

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
    steps: [S('s1', 'action', 'Add row to Google Sheet', 'Sheet: Orders'), S('s2', 'action', 'Create task', 'Dispatch: pack {name}')] },
  { name: 'Weekly sales review pack', trigger: 'Every Monday at 10 AM', area: 'Sales', saves: 5, apps: ['Gmail'], why: 'Pipeline, wins and deals with no next step land in every salesperson’s inbox before the Monday meeting.',
    steps: [S('s1', 'action', 'Send email', 'To: sales team with last week’s pipeline'), S('s2', 'action', 'Create task', 'Manager: review deals with no next step')] },
  { name: 'Escalate stuck approvals', trigger: 'Approval Pending', area: 'Ops', saves: 7, apps: ['WhatsApp Business'], why: 'If nobody acts in a day, the approver gets a WhatsApp nudge and the director is looped in.',
    steps: [S('s1', 'delay', 'Wait', '24 hours'), S('s2', 'action', 'Send WhatsApp message', 'Reminder: {name} ({amount}) is waiting for your approval.'), S('s3', 'approval', 'Request approval', 'L2 Director')] },
  { name: 'Customer onboarding form → CRM', trigger: 'Form Submitted', area: 'Sales', saves: 8, apps: ['Gmail'], why: 'A new customer form becomes a CRM record and a welcome pack, with no retyping.',
    steps: [S('s1', 'action', 'Update record', 'Create customer in CRM'), S('s2', 'action', 'Send email', 'Welcome pack to {party}')] },
]
/** The live workflows in the demo, in a fixed order so seeded run history points at the right ones. */
const SEEDED: Recipe[] = [...RECIPES.slice(0, 6), RECIPES[12], RECIPES[13]]
export const AREAS = [...new Set(RECIPES.map((r) => r.area))]

/** Sample records for a test run. Some pass every step, some stop at a condition, one fails, so the test shows what would really happen. */
export type Sample = { label: string; name: string; party: string; amount: number; daysOverdue?: number; customerType?: string; phone?: string; email?: string; hour?: number }
const SAMPLES: Record<string, Sample[]> = {
  'Invoice Overdue': [
    { label: 'INV-0042 · Balaji Traders · 12 days late', name: 'INV-0042', party: 'Balaji Traders', amount: 48500, daysOverdue: 12, customerType: 'Distributor', phone: '+91 98201 44120', email: 'accounts@balajitraders.example' },
    { label: 'INV-0047 · Jai Foods · ₹9,800, 10 days late', name: 'INV-0047', party: 'Jai Foods', amount: 9800, daysOverdue: 10, customerType: 'Retailer', phone: '+91 98670 55102', email: 'jai@jaifoods.example' },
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
  'IndiaMART Lead Received': [
    { label: 'Kisan Agro · 200 kg enquiry at 11:20 AM', name: 'IM-88213', party: 'Kisan Agro', amount: 64000, phone: '+91 94140 22781', email: 'buy@kisanagro.example', hour: 11 },
    { label: 'Apex Chemicals · enquiry at 10:45 PM', name: 'IM-88240', party: 'Apex Chemicals', amount: 180000, phone: '+91 98250 66340', email: 'purchase@apexchem.example', hour: 22 },
  ],
  'Payment Received (Razorpay)': [
    { label: 'Balaji Traders paid ₹48,500 on Razorpay', name: 'INV-0042', party: 'Balaji Traders', amount: 48500, phone: '+91 98201 44120', email: 'accounts@balajitraders.example' },
    { label: 'Mahalaxmi Exports paid ₹2,10,000', name: 'INV-0055', party: 'Mahalaxmi Exports', amount: 210000, phone: '+91 99870 41233', email: 'ap@mahalaxmi.example' },
  ],
  'Every Day at 9 AM': [{ label: 'Today’s run · 6 invoices due', name: '6 invoices', party: 'Sudarshan Karn', amount: 340000, phone: '+91 98765 00001', email: 'owner@demo.transformbiz.in' }],
  'Every Monday at 10 AM': [{ label: 'This Monday · 14 open deals', name: '14 open deals', party: 'Sales team', amount: 1860000, email: 'sales@demo.transformbiz.in' }],
  'Month End': [{ label: 'December close · 182 invoices', name: 'December 2026', party: 'Your CA', amount: 4120000, email: 'ca@demo.example' }],
  'Webhook Received': [{ label: 'Order #1042 posted by your website', name: 'Order #1042', party: 'Neha Kapoor', amount: 3450, phone: '+91 98765 43210', email: 'neha@demo.example' }],
  'Leave Requested': [{ label: 'Rohan Mehta · 2 days casual leave', name: 'Leave LR-118', party: 'Rohan Mehta', amount: 0, customerType: 'Staff', phone: '+91 98765 43211', email: 'rohan@demo.example' }],
}
export const sampleFor = (t: string): Sample[] => SAMPLES[t] ?? [{ label: `${t} · sample record`, name: 'Sample record', party: 'Neha Kapoor', amount: 60000, daysOverdue: 0, customerType: 'Staff', phone: '+91 98765 43210', email: 'neha@demo.example' }]

const firstNum = (s: string) => +(s.replace(/,/g, '').match(/\d+(\.\d+)?/)?.[0] ?? 0)
export const appOn = (name: string) => getRows('integrations').find((i) => i.name === name)?.status === 'Connected'
export const tallyOn = () => appOn('Tally Prime')
/** Put the record's values into a message. */
export const fill = (t: string, s: Sample, owner = 'Sudarshan') => t.replace(/\{party\}/g, s.party).replace(/\{name\}/g, s.name).replace(/\{amount\}/g, money(s.amount)).replace(/\{days\}/g, String(s.daysOverdue ?? 0)).replace(/\{owner\}/g, owner)

export type Outcome = { state: 'ok' | 'stop' | 'fail' | 'skip' | 'branch'; text: string; fix?: string; branch?: Outcome[] }

function condition(st: Step, s: Sample): { pass: boolean; val: string; wait?: boolean } {
  const n = firstNum(st.detail)
  if (/business hours/i.test(st.label)) { const h = s.hour ?? 11; const inside = h >= 9 && h < 20; return { pass: true, wait: !inside, val: inside ? `arrived at ${h > 12 ? h - 12 : h} ${h >= 12 ? 'PM' : 'AM'}, inside hours` : `arrived at ${h > 12 ? h - 12 : h} ${h >= 12 ? 'PM' : 'AM'}` } }
  if (/phone number/i.test(st.label)) return { pass: !!s.phone, val: s.phone ? `${s.party} has a phone number` : `${s.party} has no phone number` }
  if (/amount/i.test(st.label)) return { pass: s.amount > n, val: money(s.amount) }
  if (/overdue/i.test(st.label)) return { pass: (s.daysOverdue ?? 0) > n, val: `${s.daysOverdue ?? 0} days overdue` }
  if (/type/i.test(st.label)) return { pass: (s.customerType ?? '').toLowerCase() === st.detail.trim().toLowerCase(), val: s.customerType ?? 'no type' }
  return { pass: true, val: 'no rule to check' }
}

/** What one action, wait or approval does with this record, or why it can't. */
function act(st: Step, s: Sample): Outcome {
  const msg = /^template:/i.test(st.detail) ? `Hello ${s.party}, ${s.name} for ${money(s.amount)}${s.daysOverdue ? ` is ${s.daysOverdue} days overdue` : ''}. You can pay by UPI or bank transfer, or reply here to talk to us.` : fill(st.detail, s)
  if (st.type === 'delay') return { state: 'ok', text: /until/i.test(st.label) ? `Waits until ${st.detail}. Skipped in a test so you see the rest now.` : `Waits ${st.detail}. Skipped in a test so you see the rest now.` }
  if (st.type === 'approval') return { state: 'ok', text: `${st.detail} is asked to approve ${s.name}${s.amount ? ` (${money(s.amount)})` : ''}. Later steps wait for a yes; a no ends the run.` }
  if (/whatsapp|summary/i.test(st.label)) {
    if (!appOn('WhatsApp Business')) return { state: 'fail', text: 'WhatsApp Business is not connected.', fix: 'Connect WhatsApp Business under Integrations, then test again.' }
    const to = /summary/i.test(st.label) ? 'you' : s.party
    if (!/summary/i.test(st.label) && !s.phone) return { state: 'fail', text: `Can’t send: ${s.party} has no phone number.`, fix: `Add a mobile number to ${s.party}, or put “If phone number is on file” before this step and give it an “if no” path that emails instead.` }
    return { state: 'ok', text: `WhatsApp to ${to}${s.phone && to !== 'you' ? ` (${s.phone})` : ''}: “${msg}”` }
  }
  if (/email/i.test(st.label)) return s.email ? { state: 'ok', text: `Email to ${s.email}: ${fill(st.detail, s)}.` } : { state: 'fail', text: `Can’t send: no email address for ${s.party}.`, fix: 'Add an email address to the record.' }
  if (/tally/i.test(st.label)) return tallyOn() ? { state: 'ok', text: `${st.detail} for ${money(s.amount)} goes to Tally Prime.` } : { state: 'fail', text: 'Tally Prime is not connected.', fix: 'Connect Tally Prime under Integrations, then test again.' }
  if (/sheet/i.test(st.label)) return appOn('Google Sheets') ? { state: 'ok', text: `New row in ${st.detail.replace(/^sheet:\s*/i, '')}: ${s.name} · ${s.party} · ${money(s.amount)}.` } : { state: 'fail', text: 'Google Sheets is not connected.', fix: 'Connect Google Sheets under Integrations.' }
  if (/webhook/i.test(st.label)) return { state: 'ok', text: `${st.detail} with {"record":"${s.name}","party":"${s.party}","amount":${s.amount}}` }
  if (/task/i.test(st.label)) return { state: 'ok', text: `Task “${fill(st.detail, s)}” for ${s.name}.` }
  return { state: 'ok', text: `${fill(st.detail, s)} on ${s.name}.` }
}

/** Work out what each step would do with the sample record, without sending anything. */
export function simulate(steps: Step[], s: Sample): Outcome[] {
  const out: Outcome[] = []; let halted: string | null = null
  for (const st of steps) {
    if (halted) { out.push({ state: 'skip', text: halted }); continue }
    let o: Outcome
    if (st.type === 'condition') {
      const c = condition(st, s)
      if (c.pass) o = { state: 'ok', text: c.wait ? `${c.val}, outside ${st.detail}. It waits until opening time, then carries on.` : `Yes: ${c.val}. Carries on.` }
      else if (st.otherwise?.length) {
        const br = simulate(st.otherwise, s)
        o = { state: 'branch', text: `No: ${c.val}. Takes the “if no” path instead.`, branch: br }
        halted = 'Not reached: this record took the “if no” path.'
        if (br.some((b) => b.state === 'fail')) o.state = 'fail'
      } else o = { state: 'stop', text: `No: ${c.val}. The automation stops here and does nothing more, which is right for this record.` }
    } else o = act(st, s)
    if (o.state === 'stop' || o.state === 'fail') halted = halted ?? 'Not reached'
    out.push(o)
  }
  return out
}
export const verdictOf = (res: Outcome[]) => res.some((o) => o.state === 'fail') ? 'fail' : res.some((o) => o.state === 'stop') ? 'stop' : res.some((o) => o.state === 'branch') ? 'branch' : 'ok'

/** Turn a sentence like "when an invoice is 7 days overdue send a WhatsApp, wait 3 days, then email" into steps. Plain keyword matching: the owner checks the result. */
export function describeToSteps(text: string): { trigger?: string; steps: Step[]; unread: string[] } {
  const t = text.toLowerCase()
  const trigger = /indiamart/.test(t) ? 'IndiaMART Lead Received' : /overdue|unpaid|due invoice/.test(t) ? 'Invoice Overdue' : /razorpay|payment (is )?received|pays|paid/.test(t) ? 'Payment Received (Razorpay)'
    : /lead|enquir/.test(t) ? 'New Lead Created' : /stock|reorder/.test(t) ? 'Stock Below Reorder' : /leave/.test(t) ? 'Leave Requested' : /\bpo\b|purchase order/.test(t) ? 'PO Created'
    : /every day|daily|each morning/.test(t) ? 'Every Day at 9 AM' : /monday|weekly|every week/.test(t) ? 'Every Monday at 10 AM' : /month end|end of (the )?month/.test(t) ? 'Month End'
    : /form/.test(t) ? 'Form Submitted' : /webhook|website order|api/.test(t) ? 'Webhook Received' : /approval/.test(t) ? 'Approval Pending' : undefined
  const parts = t.split(/,|\bthen\b|\band\b|\.|;|\bafter that\b/).map((p) => p.trim()).filter(Boolean)
  const steps: Step[] = []; const unread: string[] = []
  const push = (type: StepType, label: string, detail: string) => steps.push({ id: newStepId() + steps.length, type, label, detail })
  for (const p of parts) {
    const num = p.replace(/,/g, '').match(/(\d+(\.\d+)?)\s*(lakh|l\b|k\b)?/)
    const n = num ? +num[1] * (num[3]?.startsWith('l') ? 100000 : num[3] === 'k' ? 1000 : 1) : 0
    const before = steps.length
    // A phrase can hold a condition and an action ("above 1 lakh, get the director's approval"): check rules first, then what to do.
    if (/(above|over|more than|greater than)/.test(p) && n && !/day|hour/.test(p)) push('condition', 'If amount is above', `₹${n.toLocaleString('en-IN')}`)
    else if (/(\d+)\s*days?/.test(p) && /overdue|late/.test(p)) push('condition', 'If days overdue exceed', `${num?.[1] ?? 7} days`)
    if (/business hours|office hours|working hours/.test(p)) push('condition', 'Only during business hours', '9 AM to 8 PM')
    if (/wait|after \d|later/.test(p) && num) push('delay', 'Wait', `${num[1]} ${/hour/.test(p) ? 'hours' : 'days'}`)
    if (/approv/.test(p)) push('approval', 'Request approval', /director|owner|l2/.test(p) ? 'L2 Director' : 'L1 Manager')
    else if (/summary|report to me|tell me/.test(p)) push('action', 'Send me a summary', 'WhatsApp to the owner')
    else if (/whatsapp|message|sms/.test(p)) push('action', 'Send WhatsApp message', /Lead/.test(trigger ?? '') ? 'Namaste {party}, thanks for your enquiry. Our team will call you today.' : /Payment/.test(trigger ?? '') ? 'Thank you {party}, we have received {amount} against {name}.' : PRESET.action[0].detail)
    else if (/e-?mail|mail/.test(p)) push('action', 'Send email', /\bca\b|accountant/.test(p) ? 'To: CA' : /supplier|vendor/.test(p) ? 'To: supplier' : 'To: {party}')
    else if (/task|assign|call/.test(p)) push('action', 'Create task', /purchase/.test(p) ? 'Assign to Purchase Manager' : 'Assign to Sales Manager')
    else if (/tally/.test(p)) push('action', 'Push to Tally', 'Voucher sync')
    else if (/sheet|excel/.test(p)) push('action', 'Add row to Google Sheet', 'Sheet: Daily log')
    else if (/webhook|post to|api/.test(p)) push('action', 'Call webhook', PRESET.action[6].detail)
    else if (/mark|update|set status|crm|create (a )?(customer|lead)/.test(p)) push('action', 'Update record', /paid/.test(p) ? 'Set status = Paid' : /customer|lead|crm/.test(p) ? 'Create record in CRM' : 'Set status = In Review')
    if (steps.length === before && (!/^(when|if|whenever|once|every|on)\b/.test(p) || p.split(' ').length > 7)) unread.push(p)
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
  if (cause?.retry === 'tally' && !tallyOn()) return { ok: false, why: 'Still failing: Tally Prime isn’t connected. Connect it under Integrations first.' }
  save('runs', { workflow: r.workflow, startedAt: new Date().toISOString().slice(0, 10), status: 'Success', durationSec: 4, record: r.record, detail: `Retry of ${r.code}: all steps completed` })
  save('runs', { ...r, status: 'Resolved', detail: `${String(r.detail).split(' · ')[0]} · fixed by retry` })
  return { ok: true, why: 'Retried, and the run went through.' }
}

export type TraceStep = { step: Step; state: 'ok' | 'fail' | 'skip' | 'branch'; text: string; ms: number; sent?: string; got?: string }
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
  const out: TraceStep[] = steps.map((st, i) => {
    const ms = Math.round(total / Math.max(1, steps.length) * (0.6 + ((h + i * 7) % 9) / 10))
    if (failAt >= 0 && i > failAt) return { step: st, state: 'skip', text: 'Not reached', ms: 0 }
    if (i === failAt) return { step: st, state: 'fail', text: `${String(run.detail).split(' · ')[0]}. ${cause!.fix}`, ms, sent: JSON.stringify({ to: sample.phone || null, record: sample.name, amount: sample.amount }), got: cause!.reply }
    if (st.type === 'condition') { const c = condition(st, sample); return { step: st, state: 'ok', text: `Checked: ${c.val}. Carried on.`, ms: 40 } }
    if (st.type === 'delay') return { step: st, state: 'ok', text: `Waited ${st.detail}.`, ms: 0 }
    const o = act(st, { ...sample, phone: sample.phone || '+91 98000 00000' })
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
  for (const s of after) { const o = bi.get(s.id); if (!o) notes.push(`added “${s.label}”`); else if (o.detail !== s.detail || o.label !== s.label) notes.push(`changed “${s.label}” to ${s.detail}`); if (o && (o.otherwise?.length ?? 0) !== (s.otherwise?.length ?? 0)) notes.push(`changed the “if no” path of “${s.label}”`) }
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

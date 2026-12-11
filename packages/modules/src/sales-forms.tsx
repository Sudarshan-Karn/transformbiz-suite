// Website lead forms: a form a business puts on its website (by link or embed) that drops each enquiry
// into a pipeline, gives it an owner and books the first call. The same form also works inside the
// app, so the team can test it, and as a public page at /form/<id> in the Sales app.
import { useState } from 'react'
import { useRows, getRows, getEntity, saveRow, patchRow, refLabel, Link, PageHeader, Panel, Button, WorkArea, C, moneyCompact, fmtDate, todayISO, SELLER } from '@tb/core'
import type { Entity, Field, Row } from '@tb/core'
import { f } from './h'
import { SALES_REPS, PIPE, pipeStages, isOpen, addDays } from './sales-playbook'
import { useSales, DealDrawer, firstName, plural, Mini, Nothing, Item } from './sales-ui'

const bool = (key: string, label: string): Field => ({ key, label, type: 'boolean', hideInTable: true })
export const BUDGETS: [string, number][] = [['Under ₹1 lakh', 50000], ['₹1–5 lakh', 300000], ['₹5–20 lakh', 1000000], ['Above ₹20 lakh', 2000000]]

export const leadForms: Entity = {
  key: 'leadForms', label: 'Web form', plural: 'Website forms', icon: 'inbox',
  description: 'Forms for your website. Every enquiry lands in a pipeline with an owner and a first call booked.',
  titleField: 'name', subtitleField: 'pipeline',
  perms: { owner: ['view', 'create', 'edit', 'delete'], manager: ['view', 'create', 'edit'], staff: ['view'], viewer: ['view'] },
  actions: [
    { label: 'Pause', icon: 'flag', tone: 'red', when: (r) => r.status === 'Live', patch: () => ({ status: 'Paused' }), toast: 'Form paused: it now shows a closed message' },
    { label: 'Go live', icon: 'zap', tone: 'green', when: (r) => r.status !== 'Live', patch: () => ({ status: 'Live' }), toast: 'Form is live' },
  ],
  fields: [
    f.text('name', 'Form name', { required: true }), f.ref('pipeline', 'Adds deals to', 'salesPipelines', { required: true }),
    f.ref('owner', 'Owner of new deals', 'employees', { hint: 'Leave empty to share enquiries in turn among the sales team' }),
    f.text('heading', 'Heading on the form', { required: true }), f.text('intro', 'Line under the heading', { hideInTable: true }),
    bool('askEmail', 'Ask for email'), bool('askNeed', 'Ask what they need'), bool('askBudget', 'Ask for budget'),
    f.text('thanks', 'Thank-you message', { hideInTable: true, required: true }),
    f.sel('status', 'Status', ['Live', 'Paused'], { tabs: true, required: true }),
    f.num('received', 'Enquiries received', { hideInForm: true }), f.calc('lastAt', 'Last enquiry', 'date'),
  ],
  seed: () => [
    { name: 'Website enquiry', pipeline: PIPE.newBiz, heading: 'Get a quotation', intro: 'Tell us what you need. Our sales team calls you back within one working day.', askEmail: true, askNeed: true, askBudget: true, thanks: 'Thank you. Our team will call you within one working day.', status: 'Live', received: 23, lastAt: addDays(-1) },
    { name: 'Become a dealer', pipeline: PIPE.dealers, owner: SALES_REPS[1], heading: 'Become a dealer', intro: 'Sell our products in your city. Share a few details and we will send samples and terms.', askEmail: true, askNeed: true, askBudget: false, thanks: 'Thank you. Our dealer team will be in touch this week.', status: 'Live', received: 7, lastAt: addDays(-4) },
  ],
}

const clean = (s: any, max = 120) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
const digits = (s: any) => String(s ?? '').replace(/\D/g, '').slice(-10)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** The salesperson with the fewest open deals, so enquiries are shared fairly. */
function nextOwner() {
  const open = getRows('leads').filter(isOpen)
  return [...SALES_REPS].sort((a, b) => open.filter((l) => l.owner === a).length - open.filter((l) => l.owner === b).length)[0]
}

export type WebLeadInput = { company?: string; contact?: string; phone?: string; email?: string; need?: string; budget?: string; website?: string }
export type WebLeadResult = { ok: true; lead?: Row; merged?: boolean; message: string } | { ok: false; error: string }

/** Checks an enquiry and puts it in the pipeline. A phone or email that matches an open deal adds to that deal instead. */
export function submitWebLead(formId: string, input: WebLeadInput): WebLeadResult {
  const form = getRows('leadForms').find((x) => x.id === formId), leadsE = getEntity('leads'), fuE = getEntity('followUps')
  if (!form || !leadsE) return { ok: false, error: 'This form is no longer available.' }
  if (form.status !== 'Live') return { ok: false, error: 'This form is not taking enquiries right now.' }
  const contact = clean(input.contact, 80), company = clean(input.company, 100), phone = digits(input.phone), email = clean(input.email, 120).toLowerCase(), need = clean(input.need, 600)
  if (!contact) return { ok: false, error: 'Please add your name.' }
  if (phone.length !== 10 || !/^[6-9]/.test(phone)) return { ok: false, error: 'Please add a 10-digit mobile number.' }
  if (form.askEmail && email && !EMAIL_RE.test(email)) return { ok: false, error: 'That email address does not look right.' }
  // A filled hidden field means a bot: say thanks and keep nothing.
  if (clean(input.website)) return { ok: true, message: form.thanks }
  const today = todayISO(), by = `Web form: ${form.name}`
  const budget = BUDGETS.find(([b]) => b === input.budget)
  const note = [`Web form "${form.name}", ${fmtDate(today)}`, need && `Need: ${need}`, budget && `Budget: ${budget[0]}`, email && `Email: ${email}`].filter(Boolean).join('\n')
  const match = getRows('leads').filter(isOpen).find((l) => (phone && digits(l.phone) === phone) || (email && String(l.email ?? '').toLowerCase() === email))
  let lead: Row, merged = false
  if (match) {
    lead = saveRow(leadsEntity(), { ...match, email: match.email || email || undefined, lastActivity: today, notes: `${match.notes ? match.notes + '\n\n' : ''}${note}` }, by, 'got a new enquiry on')
    if (fuE) saveRow(fuE, { title: 'Call back: new enquiry from the website', lead: lead.id, type: 'Call', dueDate: today, assignee: lead.owner, status: 'Open', auto: 'Yes' }, by, 'booked')
    merged = true
  } else {
    lead = saveRow(leadsEntity(), {
      name: company || contact, contact, phone: `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`, email: email || undefined, source: 'Website', form: form.id,
      pipeline: form.pipeline, stage: pipeStages(form.pipeline)[0], value: budget ? budget[1] : 0, owner: form.owner || nextOwner(),
      lastActivity: today, expectedClose: addDays(30), createdOn: today, notes: note,
    }, by, 'received')
  }
  patchRow('leadForms', form.id, { received: (+form.received || 0) + 1, lastAt: today })
  return { ok: true, lead, merged, message: form.thanks }
}
const leadsEntity = () => getEntity('leads')!

/** The form itself, as a visitor sees it. Used on the public page and in the in-app preview. */
export function LeadFormView({ formId, onResult, compact }: { formId: string; onResult?: (r: WebLeadResult) => void; compact?: boolean }) {
  const forms = useRows('leadForms'), form = forms.find((x) => x.id === formId)
  const [v, setV] = useState<WebLeadInput>({ budget: '' }), [err, setErr] = useState(''), [done, setDone] = useState('')
  if (!form) return <p className="text-[14px] text-mute">This form is no longer available.</p>
  const set = (k: keyof WebLeadInput) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })
  const send = (e: { preventDefault: () => void }) => {
    e.preventDefault()
    const r = submitWebLead(form.id, v)
    if (!r.ok) { setErr(r.error); return }
    setErr(''); setDone(r.message); setV({ budget: '' }); onResult?.(r)
  }
  const paused = form.status !== 'Live'
  return (
    <div className={compact ? '' : 'card p-6 sm:p-8'}>
      <h2 className="display text-[26px] font-semibold leading-tight">{form.heading}</h2>
      {form.intro && <p className="mt-1.5 text-[14px] text-mute">{form.intro}</p>}
      {done ? (
        <div className="mt-5 rounded-md bg-accent-soft px-4 py-4 text-[14.5px] text-accent-ink" role="status">
          <p className="font-semibold">{done}</p>
          <button className="mt-2 text-[13px] underline" onClick={() => setDone('')}>Send another enquiry</button>
        </div>
      ) : paused ? (
        <p className="mt-5 rounded-md border border-line2 px-4 py-3 text-[14px] text-mute">This form is not taking enquiries right now. Please call or WhatsApp us instead.</p>
      ) : (
        <form className="mt-5 space-y-3" onSubmit={send} noValidate>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="kicker">Your name *</span><input className="input mt-1" value={v.contact ?? ''} onChange={set('contact')} autoComplete="name" maxLength={80} /></label>
            <label className="block"><span className="kicker">Company</span><input className="input mt-1" value={v.company ?? ''} onChange={set('company')} autoComplete="organization" maxLength={100} /></label>
            <label className="block"><span className="kicker">Mobile number *</span><input className="input mt-1" value={v.phone ?? ''} onChange={set('phone')} inputMode="tel" autoComplete="tel" placeholder="98765 43210" maxLength={16} /></label>
            {form.askEmail && <label className="block"><span className="kicker">Email</span><input className="input mt-1" type="email" value={v.email ?? ''} onChange={set('email')} autoComplete="email" maxLength={120} /></label>}
          </div>
          {form.askNeed && <label className="block"><span className="kicker">What do you need?</span><textarea className="input mt-1" rows={3} value={v.need ?? ''} onChange={set('need')} maxLength={600} placeholder="Products, quantities, delivery city" /></label>}
          {form.askBudget && (
            <div><span className="kicker">Budget</span>
              <div className="mt-1.5 flex flex-wrap gap-1.5">{BUDGETS.map(([b]) => <button type="button" key={b} onClick={() => setV({ ...v, budget: v.budget === b ? '' : b })} className={`rounded-full border px-3 py-1.5 text-[13px] ${v.budget === b ? 'border-accent bg-accent text-white' : 'border-line2 bg-surface text-mute hover:border-accent'}`}>{b}</button>)}</div>
            </div>
          )}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 opacity-0" value={v.website ?? ''} onChange={set('website')} />
          {err && <p className="text-[13px] font-medium" style={{ color: C.bad }} role="alert">{err}</p>}
          <button type="submit" className="btn btn-primary w-full justify-center sm:w-auto">Send enquiry</button>
          <p className="text-[11.5px] text-faint">We use your details only to reply to this enquiry.</p>
        </form>
      )}
    </div>
  )
}

/** Set by the Sales app's entry file when it serves forms at /form/<id>. */
export const FORM_HOST = { on: false }
export const formIdFromPath = (path: string) => (path.match(/^\/form\/([\w-]{1,60})\/?$/) ?? [])[1]

/** The public page a website links to or embeds. No sign-in. */
export function PublicLeadForm({ id, accent }: { id: string; accent?: string }) {
  const theme = accent ? { ['--accent' as any]: accent, ['--accent-ink' as any]: `color-mix(in srgb, ${accent} 80%, #000)`, ['--accent-soft' as any]: `color-mix(in srgb, ${accent} 11%, #f4f6fa)` } : undefined
  return (
    <div className="min-h-full bg-paper px-4 py-8 sm:py-14" style={theme}>
      <div className="mx-auto max-w-xl">
        <LeadFormView formId={id} />
        <p className="mt-4 text-center text-[12px] text-faint">{SELLER.name}</p>
      </div>
    </div>
  )
}

/** The Website forms page: the live form to test, how to put it on a website, and what came in. */
export function SalesWebForms() {
  const forms = useRows('leadForms'), ls = useRows('leads')
  const { can, put, say, toast } = useSales()
  const [sel, setSel] = useState<string | null>(null), [deal, setDeal] = useState<string | null>(null)
  const form = forms.find((x) => x.id === sel) ?? forms[0]
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  const url = form ? `${origin}/form/${form.id}` : ''
  const embed = `<iframe src="${url}" title="${form?.heading ?? 'Enquiry'}" style="width:100%;max-width:560px;height:640px;border:0"></iframe>`
  const recent = ls.filter((l) => l.form).sort((a, b) => String(b.createdOn ?? '').localeCompare(String(a.createdOn ?? '')))
  const week = addDays(-6), thisWeek = recent.filter((l) => (l.createdOn ?? '') >= week)
  const copy = (t: string, what: string) => { navigator.clipboard?.writeText(t).then(() => say(`${what} copied`), () => say('Copy did not work here; select the text and copy it')) }
  const after = (r: WebLeadResult) => { if (r.ok && r.lead) say(r.merged ? `Matched ${r.lead.name}, an open deal: enquiry added and a call-back booked for ${firstName(r.lead.owner)}` : `${r.lead.name} added to ${refLabel('salesPipelines', r.lead.pipeline)} at ${r.lead.stage}, first call booked for ${firstName(r.lead.owner)}`) }

  return (
    <div className="fade-in">
      <PageHeader kicker="Sales Workflow Automation" title="Website forms"
        subtitle={`${plural(thisWeek.length, 'enquiry', 'enquiries')} from your website this week. Each one goes into a pipeline with an owner and a first call already booked.`}
        actions={<>{can('leadForms', 'create') && <Link className="btn btn-ghost" to="/m/sales/e/leadForms">Add or edit forms</Link>}</>} />

      <div className="mb-5 flex flex-wrap gap-2">
        {forms.map((x) => (
          <button key={x.id} onClick={() => setSel(x.id)} className={`card px-3.5 py-2.5 text-left transition hover:border-accent ${form?.id === x.id ? 'ring-2 ring-[var(--accent)]' : ''}`}>
            <p className="text-[13.5px] font-semibold">{x.name}</p>
            <p className="text-[12px] text-mute">{refLabel('salesPipelines', x.pipeline)} · {plural(+x.received || 0, 'enquiry', 'enquiries')} · <span style={{ color: x.status === 'Live' ? C.good : C.mute }}>{x.status}</span></p>
          </button>
        ))}
      </div>

      {!form ? <Panel><Nothing>No forms yet. Add one to start taking enquiries from your website.</Nothing></Panel> : (
        <WorkArea aside={<>
          <Panel title="Put it on your website" kicker="Link or embed">
            {FORM_HOST.on ? (
              <div className="space-y-3 text-[13px]">
                <div><p className="kicker">Link</p><p className="mono mt-1 break-all rounded bg-paper2 px-2 py-1.5 text-[12px]">{url}</p><div className="mt-1.5 flex gap-2"><Mini onClick={() => copy(url, 'Link')}>Copy link</Mini><a className="rounded-md border border-line2 px-2.5 py-1 text-[12.5px] font-medium hover:border-accent" href={url} target="_blank" rel="noreferrer">Open</a></div></div>
                <div><p className="kicker">Embed on a page</p><p className="mono mt-1 break-all rounded bg-paper2 px-2 py-1.5 text-[11.5px]">{embed}</p><div className="mt-1.5"><Mini onClick={() => copy(embed, 'Embed code')}>Copy embed code</Mini></div></div>
                <p className="text-[12px] text-mute">In this demo each browser keeps its own data, so an enquiry lands in the pipeline of the browser it was sent from.</p>
              </div>
            ) : <p className="text-[13px] text-mute">Open the Sales app to share this form by link or embed it on your website.</p>}
          </Panel>
          <Panel title="How enquiries are handled" kicker={form.name}>
            <ul className="space-y-2 text-[13px]">
              <li>Goes to <b>{refLabel('salesPipelines', form.pipeline)}</b> at {pipeStages(form.pipeline)[0]}.</li>
              <li>{form.owner ? <>Owned by <b>{refLabel('employees', form.owner)}</b>.</> : <>Shared in turn: the salesperson with the fewest open deals gets it.</>}</li>
              <li>The stage automation books the first call, so it shows on Activities straight away.</li>
              <li>A mobile number or email that matches an open deal adds to that deal instead of making a duplicate.</li>
              <li>A hidden field catches most spam bots.</li>
            </ul>
            {can('leadForms') && <div className="mt-3 flex gap-2"><Mini tone={form.status === 'Live' ? 'no' : 'go'} onClick={() => { put('leadForms', { ...form, status: form.status === 'Live' ? 'Paused' : 'Live' }); say(form.status === 'Live' ? `${form.name} paused` : `${form.name} is live`) }}>{form.status === 'Live' ? 'Pause form' : 'Go live'}</Mini></div>}
          </Panel>
        </>}>
          <Panel title="Try the form" kicker="Exactly what a visitor sees">
            <div className="mx-auto max-w-xl"><LeadFormView key={form.id} formId={form.id} onResult={after} compact /></div>
          </Panel>
          <Panel title="Recent enquiries" kicker="From all website forms">
            {recent.length === 0 ? <Nothing>No enquiries yet.</Nothing> : (
              <ul>
                {recent.slice(0, 8).map((l, i, a) => (
                  <Item key={l.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium"><button onClick={() => setDeal(l.id)} className="text-left hover:underline">{l.name}</button></p>
                      <p className="text-[12.5px] text-mute">{fmtDate(l.createdOn)} · {refLabel('leadForms', l.form)} · {l.stage} · {firstName(l.owner)}</p>
                    </div>
                    <span className="mono text-[13px] text-mute">{+l.value ? moneyCompact(+l.value) : '—'}</span>
                  </Item>
                ))}
              </ul>
            )}
          </Panel>
        </WorkArea>
      )}
      {deal && <DealDrawer id={deal} onClose={() => setDeal(null)} />}
      {toast}
    </div>
  )
}

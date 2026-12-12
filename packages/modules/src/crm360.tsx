import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  useRows, getEntity, save, useAuth, permsFor, Link, Badge, Panel, PageHeader, Modal, Button, C,
  MetricRow, WorkArea, Timeline, waLink, mailLink, money, moneyCompact, fmtDate, daysBetween, todayISO, refLabel, download,
} from '@tb/core'
import type { TimelineItem, Row } from '@tb/core'
import { payProfile, health, reminderText, statementText } from './collect'
import { CALL_OUTCOMES } from './crm-data'
import { duplicatesOf, linkedTo, mergeCustomers } from './crm-merge'
import { loadCustomFields, saveCustomFields, fieldKey } from './crm-fields'
import type { CustomField } from './crm-fields'

type R = Record<string, any>
const sum = (rows: R[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w + 's'}`
const OPEN = (l: R) => !['Won', 'Lost'].includes(l.stage)
const TONE = { good: C.good, warn: C.warn, bad: C.bad }
/** Tags are a comma-separated field on the customer; only the 360 CRM app adds it. */
const hasTags = () => !!getEntity('customers')?.fields.some((f) => f.key === 'tags')
const tagsOf = (c: R) => String(c.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean)
type View = { name: string; band: string; tag: string; q: string }
const VIEWS_KEY = 'tb:crm-360:customer-views'
const loadViews = (): View[] => { try { return JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '[]') } catch { return [] } }
const csvCell = (v: unknown) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }

function useAct() {
  const { user } = useAuth()
  const [msg, setMsg] = useState('')
  const can = (key: string, a: 'view' | 'create' | 'edit' = 'create') => { const e = getEntity(key); return !!e && !!user && permsFor(e, user.role).includes(a) }
  const run = (key: string, row: R, toast: string, verb?: string) => {
    const e = getEntity(key); if (e) save(e, row, user!.name, verb)
    setMsg(toast); setTimeout(() => setMsg(''), 2400)
  }
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 2400) }
  const toast = msg ? <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-2.5 text-[13px] text-paper shadow-lg">{msg}</div> : null
  return { can, run, flash, toast, user }
}

/** Everything about one customer on one page: what they buy, owe and say, and what to do next. */
export function Customer360() {
  const customers = useRows('customers'), invoices = useRows('invoices'), leads = useRows('leads')
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [band, setBand] = useState<'All' | 'At risk' | 'Watch' | 'Healthy'>('All')
  const [tag, setTag] = useState('')
  const [views, setViews] = useState<View[]>(loadViews)
  const [fieldsOpen, setFieldsOpen] = useState(false)
  const { user: me } = useAuth(), ce = getEntity('customers')
  const canSetup = hasTags() && !!ce && !!me && permsFor(ce, me.role).includes('edit')
  const keepViews = (v: View[]) => { setViews(v); try { localStorage.setItem(VIEWS_KEY, JSON.stringify(v)) } catch { /* private mode */ } }
  const scored = useMemo(() => customers.map((c) => {
    const p = payProfile(c.id, invoices), deals = leads.filter((l) => l.customer === c.id && OPEN(l)).length
    return { c, p, h: health(p, +c.creditLimit || 0, deals) }
  }).sort((a, b) => a.h.score - b.h.score || b.p.outstanding - a.p.outstanding), [customers, invoices, leads])
  const sel = params.get('c') ?? scored[0]?.c.id
  const pick = (id: string) => setParams({ c: id }, { replace: true })
  const allTags = hasTags() ? [...new Set(customers.flatMap(tagsOf))].sort() : []
  const shown = scored.filter(({ c, h }) => (band === 'All' || h.label === band) && (!tag || tagsOf(c).includes(tag)) && (!q || `${c.name} ${c.city} ${c.contact} ${c.phone ?? ''} ${c.gstin ?? ''} ${c.tags ?? ''}`.toLowerCase().includes(q.toLowerCase())))
  const cur = scored.find((s) => s.c.id === sel)
  const atRisk = scored.filter((s) => s.h.label === 'At risk')
  const filtered = band !== 'All' || !!tag || !!q
  const saveView = () => {
    const name = window.prompt('Name this view', [tag, band !== 'All' ? band : '', q].filter(Boolean).join(' · ') || 'My customers')?.trim()
    if (name) keepViews([...views.filter((v) => v.name !== name), { name, band, tag, q }])
  }
  const exportShown = () => {
    const head = ['Code', 'Customer', 'Contact', 'Phone', 'Email', 'City', 'GSTIN', 'Tags', 'Health', 'Outstanding', 'Overdue']
    const lines = shown.map(({ c, p, h }) => [c.code, c.name, c.contact, c.phone, c.email, c.city, c.gstin, tagsOf(c).join('; '), `${h.score} ${h.label}`, Math.round(p.outstanding), Math.round(p.overdue)].map(csvCell).join(','))
    download(`customers-${todayISO()}.csv`, [head.join(','), ...lines].join('\n'))
  }
  return (
    <div className="fade-in">
      <PageHeader kicker="360° view" title="Customer 360"
        subtitle={`One page per customer: what they buy, what they owe, how they pay and what was said. ${atRisk.length ? `${plural(atRisk.length, 'customer')} need attention, worst first.` : 'All customers look healthy.'}`}
        actions={<>{canSetup && <Button onClick={() => setFieldsOpen(true)}>Customer fields</Button>}{getEntity('customers')?.importer ? <Link className="btn btn-ghost" to="/m/sales/e/customers">Import customers</Link> : null}</>} />
      {fieldsOpen && <FieldManager onClose={() => setFieldsOpen(false)} />}
      <div className="grid items-start gap-5 2xl:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="card overflow-hidden">
          <div className="border-b border-line p-3"><input className="input" placeholder="Find a customer…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a customer" />
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Filter by health">
              {(['All', 'At risk', 'Watch', 'Healthy'] as const).map((b) => { const n = b === 'All' ? scored.length : scored.filter((s) => s.h.label === b).length; return (
                <button key={b} onClick={() => setBand(b)} aria-pressed={band === b} className={`rounded-full border px-2.5 py-0.5 text-[12px] font-medium transition ${band === b ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line2 text-mute hover:text-ink'}`}>{b} <span className="mono text-faint">{n}</span></button>) })}
            </div>
            {allTags.length > 0 && <select className="input mt-2 !py-1 !text-[12.5px]" value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Filter by tag"><option value="">All tags</option>{allTags.map((t) => <option key={t} value={t}>{t} ({customers.filter((c) => tagsOf(c).includes(t)).length})</option>)}</select>}
            {views.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Saved views">{views.map((v) => (
              <span key={v.name} className="inline-flex items-center rounded-full border border-line2 text-[12px]">
                <button className="px-2.5 py-0.5 font-medium text-ink hover:text-accent-ink" onClick={() => { setBand(v.band as typeof band); setTag(v.tag); setQ(v.q) }}>{v.name}</button>
                <button className="pr-2 text-faint hover:text-ink" aria-label={`Remove view ${v.name}`} onClick={() => keepViews(views.filter((x) => x.name !== v.name))}>×</button>
              </span>))}</div>}
            <div className="mt-2 flex gap-3 text-[12px]">
              {filtered && <button className="font-semibold text-accent-ink hover:underline" onClick={saveView}>Save this view</button>}
              {shown.length > 0 && <button className="font-semibold text-accent-ink hover:underline" onClick={exportShown}>Export {shown.length} to CSV</button>}
            </div></div>
          <select className="input m-3 !w-[calc(100%-24px)] 2xl:hidden" value={sel} onChange={(e) => pick(e.target.value)} aria-label="Customer">
            {shown.map(({ c, h }) => <option key={c.id} value={c.id}>{c.name} · {h.label}</option>)}
          </select>
          <ul className="hidden max-h-[720px] overflow-y-auto 2xl:block">
            {shown.map(({ c, p, h }) => (
              <li key={c.id}>
                <button onClick={() => pick(c.id)} className={`flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left transition hover:bg-paper ${c.id === sel ? 'bg-accent-soft' : ''}`} style={c.id === sel ? { boxShadow: 'inset 3px 0 0 var(--accent)' } : undefined}>
                  <span className="mono w-8 shrink-0 text-[13px] font-semibold" style={{ color: TONE[h.tone] }}>{h.score}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-medium">{c.name}</span><span className="block truncate text-[12px] text-mute">{c.city}{p.overdue > 0 ? ` · ${moneyCompact(p.overdue)} overdue` : p.outstanding > 0 ? ` · ${moneyCompact(p.outstanding)} due` : ''}</span></span>
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="p-6 text-center text-[13px] text-mute">{q ? `No customer matches “${q}”.` : 'No customers in this group.'}</li>}
          </ul>
        </aside>
        {cur ? <Profile key={cur.c.id} c={cur.c} /> : <div className="card p-10 text-center text-mute">Pick a customer.</div>}
      </div>
    </div>
  )
}

function Profile({ c }: { c: R }) {
  const invoices = useRows('invoices'), payments = useRows('payments'), quotes = useRows('quotations'), leads = useRows('leads')
  const reminders = useRows('reminders'), acts = useRows('activities'), followUps = useRows('followUps'), allPeople = useRows('contacts'), allCustomers = useRows('customers')
  const { can, run, flash, toast, user } = useAct()
  const p = payProfile(c.id, invoices)
  const mine = invoices.filter((i) => i.customer === c.id), ids = new Set(mine.map((i) => i.id))
  const deals = leads.filter((l) => l.customer === c.id), open = deals.filter(OPEN)
  const h = health(p, +c.creditLimit || 0, open.length)
  const myQuotes = quotes.filter((x) => x.customer === c.id)
  const owing = mine.filter((i) => +i.balance > 0).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))
  const overdue = owing.filter((i) => i.status === 'Overdue')
  const staleQuote = myQuotes.filter((x) => x.status === 'Sent' && daysBetween(x.date, todayISO()) >= 5).sort((a, b) => String(a.date).localeCompare(String(b.date)))[0]
  const use = +c.creditLimit > 0 ? p.outstanding / +c.creditLimit : 0
  const firstDate = mine.map((i) => String(i.date)).sort()[0]

  const [modal, setModal] = useState<null | { kind: 'remind' | 'statement'; title: string; body: string; inv?: R }>(null)
  const [dealOpen, setDealOpen] = useState(false); const [dealValue, setDealValue] = useState('')
  const [act, setAct] = useState({ type: 'Call', note: '', next: '' })
  // A call in progress: started by the Call button, ended by logging how it went.
  const [call, setCall] = useState<null | { start: number; who: string; outcome: string; note: string; next: string }>(null)
  const people = getEntity('contacts') ? allPeople.filter((x) => x.customer === c.id) : []
  const dups = can('customers', 'edit') ? duplicatesOf(c as Row, allCustomers) : []
  const [merge, setMerge] = useState<null | R>(null)
  const [person, setPerson] = useState<null | { name: string; role: string; phone: string; email: string }>(null)
  const [, setTick] = useState(0)
  useEffect(() => { if (!call) return; const t = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(t) }, [call])

  // The one thing most worth doing for this customer today.
  const next: { title: string; why: string; button?: { label: string; go: () => void } } = overdue.length
    ? { title: `Chase ${money(sum(overdue, 'balance'))} overdue`, why: `${overdue[0].number} is ${daysBetween(overdue[0].dueDate, todayISO())} days past due.${p.late != null ? ` They usually pay ${p.late > 0 ? `${p.late} days late` : 'on time'}.` : ''}`,
        button: can('reminders') ? { label: 'Preview reminder', go: () => { const i = overdue[0], d = daysBetween(i.dueDate, todayISO()), tone = d > 45 ? 'Final notice' : d > 20 ? 'Firm' : 'Gentle'; setModal({ kind: 'remind', title: `WhatsApp reminder to ${c.name}`, body: reminderText(i, 'WhatsApp', tone), inv: { ...i, tone } }) } } : undefined }
    : staleQuote
    ? { title: `Follow up quote ${staleQuote.number}`, why: `${moneyCompact(staleQuote.total)} quoted ${daysBetween(staleQuote.date, todayISO())} days ago with no answer yet.`, button: can('activities') ? { label: 'Log a follow-up call', go: () => setAct({ type: 'Call', note: `Followed up on ${staleQuote.number}`, next: '' }) } : undefined }
    : p.quietDays != null && p.quietDays > 45 && open.length === 0
    ? { title: 'Win them back', why: `No order in ${p.quietDays} days and no open deal.`, button: can('leads') ? { label: 'Start a deal', go: () => setDealOpen(true) } : undefined }
    : open.length
    ? { title: `Move ${open[0].name === c.name ? 'the open deal' : open[0].name} forward`, why: `${moneyCompact(sum(open, 'value'))} open in ${plural(open.length, 'deal')}, furthest at ${[...open].sort((a, b) => STAGE_I(b.stage) - STAGE_I(a.stage))[0].stage}.` }
    : { title: 'Good standing', why: 'Nothing overdue, no stale quotes. A good moment to offer a repeat order.', button: can('leads') ? { label: 'Start a deal', go: () => setDealOpen(true) } : undefined }

  const raw: (TimelineItem | null)[] = [
    ...mine.map((i) => ({ id: `i-${i.id}`, at: i.date, title: <>Invoice {i.number} raised</>, detail: moneyCompact(+i.total), tone: 'blue' as const })),
    ...payments.filter((x) => ids.has(x.invoice)).map((x) => ({ id: `p-${x.id}`, at: x.date, title: <>Paid {moneyCompact(+x.amount)} by {x.mode}</>, detail: refLabel('invoices', x.invoice), tone: 'green' as const })),
    ...myQuotes.map((x) => ({ id: `q-${x.id}`, at: x.date, title: <>Quote {x.number} · {x.status}</>, detail: moneyCompact(+x.total), tone: 'violet' as const })),
    ...reminders.filter((x) => ids.has(x.invoice) && x.status !== 'Scheduled').map((x) => ({ id: `r-${x.id}`, at: x.scheduledOn, title: <>{x.channel} reminder ({x.tone ?? 'Gentle'})</>, detail: `${x.status}${x.promisedOn ? `, promised ${fmtDate(x.promisedOn)}` : ''}`, tone: x.status === 'Failed' ? 'red' as const : 'amber' as const })),
    ...acts.filter((x) => x.customer === c.id).map((x) => ({ id: `a-${x.id}`, at: x.date, title: <>{x.type}: {x.note}</>, detail: x.type === 'Call' && x.outcome ? `${x.outcome}${+x.minutes > 0 ? `, ${x.minutes} min` : ''}` : undefined, who: x.by, tone: x.type === 'Call' && x.outcome && x.outcome !== 'Connected' ? 'amber' as const : 'slate' as const })),
    ...deals.map((l) => (l.lastActivity ? { id: `d-${l.id}`, at: l.lastActivity, title: <>Deal {l.stage === 'Won' ? 'won' : l.stage === 'Lost' ? 'lost' : `at ${l.stage}`}</>, detail: moneyCompact(+l.value), tone: l.stage === 'Won' ? 'green' as const : l.stage === 'Lost' ? 'red' as const : 'teal' as const } : null)),
    ...followUps.filter((x) => deals.some((l) => l.id === x.lead) && x.status === 'Done').map((x) => ({ id: `f-${x.id}`, at: x.dueDate, title: <>{x.type}: {x.title}</>, tone: 'slate' as const })),
  ]
  const events = raw.filter((e): e is TimelineItem => !!e && !!e.at && e.at <= todayISO())
  const [all, setAll] = useState(false)

  const logAct = () => {
    if (!act.note.trim()) return
    run('activities', { date: todayISO(), customer: c.id, type: act.type, note: act.note.trim(), by: user?.name }, `${act.type} logged for ${c.name}`)
    if (act.next && open[0] && can('followUps')) run('followUps', { title: `Next step with ${c.name}`, lead: open[0].id, type: 'Call', dueDate: act.next, assignee: open[0].owner, status: 'Open' }, `Logged, and next step booked for ${fmtDate(act.next)}`)
    setAct({ type: act.type, note: '', next: '' })
  }
  const startCall = (who = c.contact || c.name) => { if (can('activities')) setCall({ start: Date.now(), who, outcome: 'Connected', note: '', next: '' }) }
  const secs = call ? Math.max(0, Math.floor((Date.now() - call.start) / 1000)) : 0
  const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10) }
  const pickOutcome = (o: string) => call && setCall({ ...call, outcome: o, next: call.next || (['No answer', 'Busy', 'Call back later'].includes(o) && open[0] ? tomorrow() : '') })
  const endCall = () => {
    if (!call) return
    const minutes = call.outcome === 'Connected' ? Math.max(1, Math.round(secs / 60)) : 0
    const note = call.note.trim() ? `${call.note.trim()}${call.who !== (c.contact || c.name) ? ` (${call.who})` : ''}` : call.outcome === 'Connected' ? `Spoke with ${call.who}` : `${call.outcome}: ${call.who}`
    run('activities', { date: todayISO(), customer: c.id, type: 'Call', outcome: call.outcome, minutes, note, by: user?.name }, `Call logged for ${c.name}`)
    if (call.next && open[0] && can('followUps')) run('followUps', { title: `${call.outcome === 'Connected' ? 'Next step' : 'Call again'} with ${c.name}`, lead: open[0].id, type: 'Call', dueDate: call.next, assignee: open[0].owner, status: 'Open' }, `Call logged, and ${call.outcome === 'Connected' ? 'next step' : 'a retry'} booked for ${fmtDate(call.next)}`)
    setCall(null)
  }
  const doMerge = () => {
    if (!merge || !user) return
    const n = mergeCustomers(c.id, merge.id, user.name)
    flash(`${merge.name} merged into ${c.name}${n ? `: ${plural(n, 'record')} moved` : ''}`)
    setMerge(null)
  }
  const addPerson = () => {
    if (!person?.name.trim()) return
    run('contacts', { customer: c.id, name: person.name.trim(), role: person.role, phone: person.phone.trim() || undefined, email: person.email.trim() || undefined }, `${person.name.trim()} added to ${c.name}`)
    setPerson(null)
  }
  const send = () => {
    if (!modal) return
    if (c.phone) window.open(waLink(c.phone, modal.body), '_blank', 'noopener')
    if (modal.kind === 'remind' && modal.inv) run('reminders', { message: `${modal.inv.tone} reminder for ${modal.inv.number}`, body: modal.body, invoice: modal.inv.id, channel: 'WhatsApp', tone: modal.inv.tone, scheduledOn: todayISO(), status: 'Sent' }, c.phone ? `Opened WhatsApp for ${c.name}. Press send there.` : `Reminder to ${c.name} marked as sent`)
    else if (can('activities')) run('activities', { date: todayISO(), customer: c.id, type: 'WhatsApp', note: `Shared account statement: ${money(p.outstanding)} due`, by: user?.name }, c.phone ? `Opened WhatsApp for ${c.name}. Press send there.` : 'Statement marked as shared')
    else flash('Statement marked as shared')
    setModal(null)
  }
  const addDeal = () => {
    const v = Math.round(+dealValue); if (!(v > 0)) return
    const close = new Date(); close.setDate(close.getDate() + 30)
    run('leads', { name: c.name, contact: c.contact, phone: c.phone, customer: c.id, source: 'Existing customer', stage: 'Qualified', value: v, owner: 'employees-1', lastActivity: todayISO(), expectedClose: close.toISOString().slice(0, 10) }, `Deal for ${c.name} added to the pipeline`)
    setDealOpen(false); setDealValue('')
  }

  return (
    <div className="min-w-0 space-y-5">
      {toast}
      <Modal open={!!modal} onClose={() => setModal(null)} title={modal?.title ?? ''}
        footer={<><Button onClick={() => setModal(null)}>Cancel</Button><Button variant="primary" onClick={send}>{c.phone ? 'Open in WhatsApp' : modal?.kind === 'remind' ? 'Mark as sent' : 'Mark as shared'}</Button></>}>
        <p className="mb-2 text-[12.5px]">This is the exact message the customer gets. You can edit it. The button opens your own WhatsApp with it typed in, and you press send there.</p>
        <textarea value={modal?.body ?? ''} onChange={(e) => modal && setModal({ ...modal, body: e.target.value })} rows={10} className="input !text-[13px]" />
      </Modal>
      <Modal open={!!merge} onClose={() => setMerge(null)} title={`Merge ${merge?.name ?? ''} into ${c.name}?`}
        footer={<><Button onClick={() => setMerge(null)}>Cancel</Button><Button variant="danger" onClick={doMerge}>Merge</Button></>}>
        {merge && (() => { const l = linkedTo(merge.id); return (<div className="space-y-2 text-[13px]">
          <p>{l.length ? <>Everything linked to {merge.name} moves to {c.name}: {l.map((x) => `${x.n} ${x.label}`).join(', ')}.</> : <>{merge.name} has nothing linked to it.</>}</p>
          <p>Details missing here, like a GSTIN or email, are copied over from {merge.name}. Then {merge.name} ({merge.code}) is removed from the customer list.</p>
          <p className="font-medium" style={{ color: C.bad }}>This can't be undone.</p>
        </div>) })()}
      </Modal>
      <Modal open={dealOpen} onClose={() => setDealOpen(false)} title={`New deal with ${c.name}`}
        footer={<><Button onClick={() => setDealOpen(false)}>Cancel</Button><Button variant="primary" onClick={addDeal} disabled={!(+dealValue > 0)}>Add to pipeline</Button></>}>
        <label className="block text-[13px] text-ink">Expected value (₹)<input className="input mt-1" inputMode="numeric" value={dealValue} onChange={(e) => setDealValue(e.target.value.replace(/[^\d]/g, ''))} placeholder="e.g. 250000" autoFocus /></label>
        <p className="mt-2 text-[12.5px]">It goes into the pipeline at Qualified, due to close in 30 days, linked to this customer.</p>
      </Modal>

      <section className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0">
            <p className="kicker">{c.code} · {c.type} · {c.city}{c.status === 'Inactive' ? ' · Inactive' : ''}</p>
            <h2 className="display mt-1 text-[28px] font-semibold leading-tight">{c.name}</h2>
            <p className="mt-1 text-[13px] text-mute">{[c.contact, c.phone, c.email].filter(Boolean).join(' · ')}</p>
            {c.gstin && <p className="mono mt-0.5 text-[12px] text-faint">GSTIN {c.gstin}</p>}
            {hasTags() && <TagEditor c={c} />}
            <div className="mt-3 flex flex-wrap gap-2">
              {c.phone && <a className="btn btn-ghost !py-1.5" href={`tel:${String(c.phone).replace(/[^\d+]/g, '')}`} onClick={() => startCall()}>Call</a>}
              {c.phone && <a className="btn btn-ghost !py-1.5" href={waLink(c.phone, `Hi ${c.contact || c.name},`)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
              {c.email && <a className="btn btn-ghost !py-1.5" href={mailLink(c.email, '', `Hi ${c.contact || c.name},\n\n`)}>Email</a>}
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <p className="kicker">Customer health</p>
              <p className="display text-[40px] font-semibold leading-none" style={{ color: TONE[h.tone] }}>{h.score}<span className="text-[15px] text-faint">/100</span></p>
              <p className="text-[13px] font-semibold" style={{ color: TONE[h.tone] }}>{h.label}</p>
            </div>
          </div>
        </div>
        <p className="mt-4 border-t border-line pt-4 text-[15.5px] leading-relaxed">
          {mine.length ? <>Bought <b>{moneyCompact(p.billed)}</b> over {plural(p.invoices, 'invoice')} since {fmtDate(firstDate)}. </> : 'No invoices yet. '}
          {p.outstanding > 0 ? <>Owes <b>{moneyCompact(p.outstanding)}</b>{p.overdue > 0 ? <>, <b style={{ color: C.bad }}>{moneyCompact(p.overdue)} overdue</b></> : ', none overdue'}. </> : mine.length ? 'Owes nothing. ' : ''}
          {p.collect != null && <>Usually pays in <b>{p.collect} days</b>. </>}
          {open.length ? <><b>{moneyCompact(sum(open, 'value'))}</b> is open in {plural(open.length, 'deal')}.</> : null}
        </p>
        <p className="mt-2 text-[12.5px] text-mute">Health is based on: {h.why.join('; ')}.</p>
      </section>

      {dups.length > 0 && (
        <section className="card flex flex-wrap items-center gap-3 p-4" style={{ borderColor: C.warn }}>
          <p className="min-w-0 flex-1 text-[13.5px]"><b>Possible duplicate.</b> {dups.slice(0, 3).map((d) => `${d.row.name} (${d.row.code}, ${d.why})`).join('; ')} may be the same business.</p>
          {dups.slice(0, 2).map((d) => <Button key={d.row.id} onClick={() => setMerge(d.row)}>Merge {d.row.code} into this one</Button>)}
        </section>
      )}

      {call && (
        <section className="card p-5" aria-live="polite" style={{ borderColor: 'color-mix(in srgb, var(--accent) 35%, transparent)' }}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="kicker">On a call</p><p className="display text-[20px] font-semibold">{call.who} <span className="mono text-[16px] text-mute">{String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}</span></p></div>
            <p className="text-[12.5px] text-mute">Your phone places the call. When it ends, note how it went and log it.</p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="How did the call go">
            {CALL_OUTCOMES.map((o) => <button key={o} type="button" role="radio" aria-checked={call.outcome === o} onClick={() => pickOutcome(o)} className={`rounded-full border px-3 py-1 text-[12.5px] font-medium transition ${call.outcome === o ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line2 text-mute hover:text-ink'}`}>{o}</button>)}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); endCall() }} className="mt-3 flex flex-wrap items-center gap-2">
            <input className="input min-w-[200px] flex-1" placeholder={call.outcome === 'Connected' ? 'What did you agree?' : 'Anything to note? (optional)'} value={call.note} onChange={(e) => setCall({ ...call, note: e.target.value })} aria-label="Call notes" />
            {open[0] && can('followUps') && <label className="flex items-center gap-1.5 text-[12px] text-mute">{call.outcome === 'Connected' ? 'Next step' : 'Call again'}<input type="date" className="input !w-auto !py-1" min={todayISO()} value={call.next} onChange={(e) => setCall({ ...call, next: e.target.value })} aria-label="Next step date" /></label>}
            <Button type="button" onClick={() => setCall(null)}>Discard</Button>
            <Button variant="primary" type="submit">Log call</Button>
          </form>
        </section>
      )}

      <section className="card flex flex-wrap items-center gap-4 p-5" style={{ background: 'var(--accent-soft)', borderColor: 'color-mix(in srgb, var(--accent) 25%, transparent)' }}>
        <div className="min-w-0 flex-1"><p className="kicker !text-accent-ink">Next best step</p><p className="display text-[20px] font-semibold leading-snug">{next.title}</p><p className="text-[13px] text-mute">{next.why}</p></div>
        <div className="flex flex-wrap gap-2">
          {next.button && <Button variant="primary" onClick={next.button.go}>{next.button.label}</Button>}
          <Button icon="send" onClick={() => setModal({ kind: 'statement', title: `Statement for ${c.name}`, body: statementText(c.id, invoices) })}>Share statement</Button>
          {can('leads') && next.button?.label !== 'Start a deal' && <Button icon="target" onClick={() => setDealOpen(true)}>New deal</Button>}
        </div>
      </section>

      <MetricRow metrics={[
        { label: 'Lifetime billed', value: moneyCompact(p.billed), sub: plural(p.invoices, 'invoice'), icon: 'receipt' },
        { label: 'Outstanding', value: moneyCompact(p.outstanding), sub: p.overdue > 0 ? `${moneyCompact(p.overdue)} overdue` : 'Nothing overdue', icon: 'cash', tone: p.overdue > 0 ? 'red' : undefined },
        { label: 'Pays in', value: p.collect != null ? `${p.collect}d` : '—', sub: p.late == null ? 'No paid invoices yet' : p.late > 0 ? `${p.late} days after due date` : 'On or before the due date', icon: 'clock', tone: p.late != null && p.late > 15 ? 'amber' : undefined },
        { label: 'Credit used', value: `${Math.round(use * 100)}%`, sub: `of ${moneyCompact(+c.creditLimit || 0)} limit`, icon: 'gauge', tone: use > 1 ? 'red' : use > 0.8 ? 'amber' : undefined },
      ]} />

      <WorkArea aside={
        <Panel title="Timeline" kicker="Everything, newest first" pad={false}>
        {can('activities') && (
          <form onSubmit={(e) => { e.preventDefault(); logAct() }} className="flex flex-wrap gap-2 border-b border-line p-3">
            <select className="input !w-auto" value={act.type} onChange={(e) => setAct({ ...act, type: e.target.value })} aria-label="Activity type">{['Call', 'Meeting', 'WhatsApp', 'Email', 'Visit', 'Note'].map((t) => <option key={t}>{t}</option>)}</select>
            <input className="input min-w-[160px] flex-1" placeholder={`What happened with ${c.contact || c.name}?`} value={act.note} onChange={(e) => setAct({ ...act, note: e.target.value })} aria-label="What happened" />
            {open[0] && can('followUps') && <label className="flex items-center gap-1.5 text-[12px] text-mute">Next step<input type="date" className="input !w-auto !py-1" min={todayISO()} value={act.next} onChange={(e) => setAct({ ...act, next: e.target.value })} aria-label="Next step date" /></label>}
            <Button variant="primary" type="submit" disabled={!act.note.trim()}>Log</Button>
          </form>
        )}
          <Timeline items={events} limit={all ? 200 : 12} empty="Nothing yet. Log the first call above." />
          {events.length > 12 && <button onClick={() => setAll(!all)} className="w-full border-t border-line px-4 py-2.5 text-left text-[12.5px] font-semibold text-accent-ink hover:bg-paper">{all ? 'Show fewer' : `Show all ${events.length}`}</button>}
        </Panel>}>
        {hasTags() && <CustomDetails c={c} />}
        {getEntity('contacts') && (
          <Panel title="People" kicker={plural(people.length + (c.contact ? 1 : 0), 'person')} pad={false}
            action={can('contacts') && !person ? <button className="text-accent-ink hover:underline" onClick={() => setPerson({ name: '', role: 'Purchase', phone: '', email: '' })}>Add a person</button> : undefined}>
            <ul className="px-5">
              {[...(c.contact ? [{ id: 'primary', name: c.contact, role: 'Main contact', phone: c.phone, email: c.email, note: '' }] : []), ...people].map((x, k, a) => (
                <li key={x.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3 ${k === a.length - 1 && !person ? '' : 'border-b border-line'}`}>
                  <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{x.name} <span className="font-normal text-mute">· {x.role || 'Contact'}</span></p>{(x.note || x.phone) && <p className="truncate text-[12px] text-mute">{x.note || x.phone}</p>}</div>
                  <div className="flex gap-1.5">
                    {x.phone && <a className="btn btn-ghost !px-2.5 !py-1 !text-[12px]" href={`tel:${String(x.phone).replace(/[^\d+]/g, '')}`} onClick={() => startCall(x.name)}>Call</a>}
                    {x.phone && <a className="btn btn-ghost !px-2.5 !py-1 !text-[12px]" href={waLink(x.phone, `Hi ${String(x.name).split(' ')[0]},`)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
                    {x.email && <a className="btn btn-ghost !px-2.5 !py-1 !text-[12px]" href={mailLink(x.email, '', `Hi ${String(x.name).split(' ')[0]},\n\n`)}>Email</a>}
                  </div>
                </li>))}
              {!c.contact && people.length === 0 && !person && <li className="py-6 text-center text-[13.5px] text-mute">No people added yet.</li>}
            </ul>
            {person && (
              <form onSubmit={(e) => { e.preventDefault(); addPerson() }} className="flex flex-wrap gap-2 p-3">
                <input className="input min-w-[140px] flex-1" placeholder="Name" value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} aria-label="Name" autoFocus />
                <select className="input !w-auto" value={person.role} onChange={(e) => setPerson({ ...person, role: e.target.value })} aria-label="Role">{['Owner', 'Purchase', 'Accounts', 'Operations', 'Quality', 'Other'].map((r) => <option key={r}>{r}</option>)}</select>
                <input className="input min-w-[130px] flex-1" placeholder="Phone" inputMode="tel" value={person.phone} onChange={(e) => setPerson({ ...person, phone: e.target.value })} aria-label="Phone" />
                <input className="input min-w-[160px] flex-1" placeholder="Email" type="email" value={person.email} onChange={(e) => setPerson({ ...person, email: e.target.value })} aria-label="Email" />
                <Button type="button" onClick={() => setPerson(null)}>Cancel</Button>
                <Button variant="primary" type="submit" disabled={!person.name.trim()}>Add</Button>
              </form>
            )}
          </Panel>
        )}
        <Panel title="Open invoices" kicker={owing.length ? `${moneyCompact(p.outstanding)} due` : 'All paid'} pad={false} action={getEntity('invoices') ? <Link className="text-accent-ink hover:underline" to={`/m/${getEntity('payments') ? 'payments' : 'sales'}/e/invoices`}>All invoices →</Link> : undefined}>
          {owing.length === 0 ? <p className="py-6 text-center text-[13.5px] text-mute">Nothing outstanding.</p> : (
            <ul className="px-5">
              {owing.slice(0, 6).map((i, k, a) => { const late = daysBetween(i.dueDate, todayISO()); return (
                <li key={i.id} className={`flex items-center gap-3 py-3 ${k === a.length - 1 ? '' : 'border-b border-line'}`}>
                  <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{i.number}</p><p className="text-[12px] text-mute">{late > 0 ? <span style={{ color: C.bad }}>{late}d overdue</span> : `due ${fmtDate(i.dueDate)}`}{+i.paid > 0 ? ` · ${moneyCompact(i.paid)} paid` : ''}</p></div>
                  <span className="mono text-[13.5px]">{money(i.balance)}</span>
                </li>) })}
            </ul>
          )}
        </Panel>
        <Panel title="Deals and quotes" kicker={`${plural(open.length, 'open deal')} · ${plural(myQuotes.length, 'quote')}`} pad={false}>
          {deals.length + myQuotes.length === 0 ? <p className="py-6 text-center text-[13.5px] text-mute">No deals or quotes yet.</p> : (
            <ul className="px-5">
              {[...open.map((l) => ({ id: l.id, a: `Deal · ${l.stage}`, b: l.expectedClose ? `closes ${fmtDate(l.expectedClose)}` : '', v: l.value, s: l.risk === 'High' ? 'Going cold' : l.stage })),
                ...myQuotes.filter((x) => ['Draft', 'Sent', 'Accepted'].includes(x.status)).map((x) => ({ id: x.id, a: `Quote ${x.number}`, b: fmtDate(x.date), v: x.total, s: x.status }))].slice(0, 6).map((x, k, a) => (
                <li key={x.id} className={`flex items-center gap-3 py-3 ${k === a.length - 1 ? '' : 'border-b border-line'}`}>
                  <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{x.a}</p><p className="text-[12px] text-mute">{x.b}</p></div>
                  <span className="mono text-[13px]">{moneyCompact(x.v)}</span><Badge value={x.s} tone={x.s === 'Going cold' ? 'red' : undefined} />
                </li>))}
            </ul>
          )}
        </Panel>
      </WorkArea>
      <p className="text-[12px] text-faint">Signed in as {user?.name}. Reminders and statements open in your own WhatsApp; nothing is sent until you press send there.</p>
    </div>
  )
}

const STAGE_I = (s: string) => ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation'].indexOf(s)

/** The customer's tags as chips: add one by typing, remove one with ×. */
function TagEditor({ c }: { c: R }) {
  const { user } = useAuth(), all = useRows('customers')
  const [text, setText] = useState('')
  const e = getEntity('customers'), tags = tagsOf(c)
  const canEdit = !!e && !!user && permsFor(e, user.role).includes('edit')
  const put = (next: string[]) => e && user && save(e, { ...c, tags: next.join(', ') }, user.name, 'tagged')
  const add = () => { const t = text.trim().replace(/,/g, ' '); if (t && !tags.some((x) => x.toLowerCase() === t.toLowerCase())) put([...tags, t]); setText('') }
  const known = [...new Set(all.flatMap(tagsOf))].filter((t) => !tags.includes(t)).sort()
  if (!canEdit && !tags.length) return null
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {tags.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[12px] font-medium text-accent-ink">{t}
          {canEdit && <button aria-label={`Remove tag ${t}`} className="opacity-60 hover:opacity-100" onClick={() => put(tags.filter((x) => x !== t))}>×</button>}</span>))}
      {canEdit && <form onSubmit={(ev) => { ev.preventDefault(); add() }} className="inline-flex">
        <input list={`tags-${c.id}`} className="input !w-[130px] !py-0.5 !text-[12px]" placeholder="+ Add tag" value={text} onChange={(ev) => setText(ev.target.value)} aria-label="Add a tag" />
        <datalist id={`tags-${c.id}`}>{known.map((t) => <option key={t} value={t} />)}</datalist>
      </form>}
    </div>
  )
}

/** The business's own fields for this customer, edited in place. */
function CustomDetails({ c }: { c: R }) {
  const { user } = useAuth(), e = getEntity('customers')
  const defs = loadCustomFields().filter((d) => e?.fields.some((f) => f.key === d.key))
  const [edit, setEdit] = useState<null | R>(null)
  const canEdit = !!e && !!user && permsFor(e, user.role).includes('edit')
  if (!defs.length) return null
  const show = (d: CustomField, v: unknown) => (v == null || v === '' ? '—' : d.type === 'date' ? fmtDate(String(v)) : String(v))
  return (
    <Panel title="Details" kicker="Your own fields" action={canEdit && !edit ? <button className="text-accent-ink hover:underline" onClick={() => setEdit(Object.fromEntries(defs.map((d) => [d.key, c[d.key] ?? ''])))}>Edit</button> : undefined}>
      {edit ? (
        <form onSubmit={(ev) => { ev.preventDefault(); if (e && user) save(e, { ...c, ...Object.fromEntries(defs.map((d) => [d.key, d.type === 'number' && edit[d.key] !== '' ? +edit[d.key] : edit[d.key] || undefined])) }, user.name); setEdit(null) }} className="grid gap-3 sm:grid-cols-2">
          {defs.map((d) => (
            <label key={d.key} className="block text-[12.5px] text-mute">{d.label}
              {d.type === 'select'
                ? <select className="input mt-1" value={edit[d.key]} onChange={(ev) => setEdit({ ...edit, [d.key]: ev.target.value })}><option value="">—</option>{(d.options?.length ? d.options : ['Yes', 'No']).map((o) => <option key={o}>{o}</option>)}</select>
                : <input className="input mt-1" type={d.type} value={edit[d.key]} onChange={(ev) => setEdit({ ...edit, [d.key]: ev.target.value })} />}
            </label>))}
          <div className="flex gap-2 sm:col-span-2"><Button type="button" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" type="submit">Save</Button></div>
        </form>
      ) : (
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {defs.map((d) => <div key={d.key}><dt className="text-[12px] text-mute">{d.label}</dt><dd className="text-[13.5px] font-medium">{show(d, c[d.key])}</dd></div>)}
        </dl>
      )}
    </Panel>
  )
}

/** Add or remove the business's own customer fields. The app reloads so the customer form picks them up. */
function FieldManager({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<CustomField[]>(loadCustomFields)
  const [draft, setDraft] = useState<{ label: string; type: CustomField['type']; options: string }>({ label: '', type: 'text', options: '' })
  const base = getEntity('customers')?.fields.filter((f) => !f.key.startsWith('cf_')).map((f) => f.key) ?? []
  const key = fieldKey(draft.label), clash = !!draft.label.trim() && (list.some((x) => x.key === key) || base.includes(key))
  const add = () => {
    if (!draft.label.trim() || clash || key === 'cf_') return
    setList([...list, { key, label: draft.label.trim(), type: draft.type, ...(draft.type === 'select' ? { options: draft.options.split(',').map((o) => o.trim()).filter(Boolean) } : {}) }])
    setDraft({ label: '', type: 'text', options: '' })
  }
  const changed = JSON.stringify(list) !== JSON.stringify(loadCustomFields())
  return (
    <Modal open onClose={onClose} title="Your customer fields"
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" disabled={!changed} onClick={() => { saveCustomFields(list); window.location.reload() }}>Save and reload</Button></>}>
      <p className="mb-3 text-[12.5px]">Add the details your business tracks, like a sales region, an account manager or a customer's anniversary. They show on every customer's page and in the customer form. Removing a field hides it; values already entered are kept.</p>
      <ul className="mb-3 divide-y divide-line rounded-lg border border-line">
        {list.length === 0 && <li className="p-3 text-[13px] text-mute">No fields yet.</li>}
        {list.map((x) => (
          <li key={x.key} className="flex items-center gap-3 p-3 text-[13px]">
            <span className="min-w-0 flex-1"><b>{x.label}</b> <span className="text-mute">· {x.type === 'select' ? `pick from ${x.options?.join(', ') || 'Yes, No'}` : x.type}</span></span>
            <button className="text-[12.5px] text-mute hover:text-ink" onClick={() => setList(list.filter((y) => y.key !== x.key))}>Remove</button>
          </li>))}
      </ul>
      <form onSubmit={(ev) => { ev.preventDefault(); add() }} className="flex flex-wrap gap-2">
        <input className="input min-w-[160px] flex-1" placeholder="Field name, e.g. Sales region" value={draft.label} onChange={(ev) => setDraft({ ...draft, label: ev.target.value })} aria-label="Field name" />
        <select className="input !w-auto" value={draft.type} onChange={(ev) => setDraft({ ...draft, type: ev.target.value as CustomField['type'] })} aria-label="Field type">
          <option value="text">Text</option><option value="number">Number</option><option value="date">Date</option><option value="select">Pick from a list</option>
        </select>
        {draft.type === 'select' && <input className="input min-w-[180px] flex-1" placeholder="Choices, separated by commas" value={draft.options} onChange={(ev) => setDraft({ ...draft, options: ev.target.value })} aria-label="Choices" />}
        <Button type="submit" disabled={!draft.label.trim() || clash}>Add field</Button>
      </form>
      {clash && <p className="mt-2 text-[12px]" style={{ color: C.bad }}>There's already a field with that name.</p>}
    </Modal>
  )
}

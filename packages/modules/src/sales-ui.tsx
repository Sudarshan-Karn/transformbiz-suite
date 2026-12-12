// Shared pieces for the Sales pages: actions with permission checks, the deal panel, and the
// "schedule the next step" and "why was it lost" dialogs.
import { useState, type ReactNode } from 'react'
import {
  useRows, getRows, getEntity, save, useAuth, permsFor, refLabel, Link, Drawer, Modal, Button, Stepper, Timeline, Avatar, C,
  money, moneyCompact, fmtDate, daysBetween, todayISO,
} from '@tb/core'
import type { TimelineItem } from '@tb/core'
import { MessageModal } from './sales-templates'
import { LOST_REASONS, ACT_TYPES, PROB, isOpen, weighted, addDays, lastAutoStep, ruleFor, stagesOfDeal, reopenStage } from './sales-playbook'

export type R = Record<string, any>
export const sum = (rows: R[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
export const plural = (n: number, w: string, p = w + 's') => `${n} ${n === 1 ? w : p}`
export const firstName = (empId: string) => String(refLabel('employees', empId) ?? '').split(' ')[0]

/** Permission checks, a save that goes through the register (so automations run), and a toast. */
export function useSales() {
  const { user } = useAuth()
  const [msg, setMsg] = useState('')
  const can = (key: string, a: 'view' | 'create' | 'edit' | 'delete' = 'edit') => { const e = getEntity(key); return !!e && !!user && permsFor(e, user.role).includes(a) }
  const say = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 3200) }
  const put = (key: string, row: R, verb?: string) => { const e = getEntity(key); return e ? save(e, row, user!.name, verb) : undefined }
  /** Move a deal to a stage; returns what to tell the user, including the step the automation booked. */
  const moveMsg = (l: R, stage: string, extra: R = {}) => {
    put('leads', { ...l, ...extra, stage })
    const step = stage !== 'Lost' ? lastAutoStep(l.id) : undefined
    return `${l.name} moved to ${stage}${step ? ` · next step booked: ${step.title}, ${dueLabel(step.dueDate)}` : ''}`
  }
  const move = (l: R, stage: string, extra: R = {}) => { if (l.stage !== stage || Object.keys(extra).length) say(moveMsg(l, stage, extra)) }
  const toast = msg ? <div role="status" className="fade-in fixed bottom-6 left-1/2 z-[70] max-w-[90vw] -translate-x-1/2 rounded-md bg-ink px-4 py-2.5 text-[13.5px] font-medium text-paper shadow-xl">{msg}</div> : null
  return { can, put, say, move, moveMsg, toast, user }
}

export const Mini = ({ onClick, children, tone, title }: { onClick: () => void; children: ReactNode; tone?: 'go' | 'no'; title?: string }) => (
  <button onClick={(e) => { e.stopPropagation(); onClick() }} title={title} data-action
    className={`shrink-0 rounded-md border px-2.5 py-1 text-[12.5px] font-medium transition ${tone === 'no' ? 'border-line2 text-mute hover:border-red-700 hover:text-red-700' : tone === 'go' ? 'border-accent bg-accent text-white hover:brightness-110' : 'border-line2 bg-surface hover:border-accent hover:text-accent-ink'}`}>{children}</button>
)
export const Nothing = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-[13.5px] text-mute">{children}</p>
export const Item = ({ children, last }: { children: ReactNode; last?: boolean }) => <li className={`flex items-center gap-3 py-3 ${last ? '' : 'border-b border-line'}`}>{children}</li>

export function dueLabel(d?: string) {
  if (!d) return 'no date'
  const n = daysBetween(todayISO(), d)
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n < 0 ? `${-n}d late` : n < 7 ? `in ${n}d` : fmtDate(d)
}
export const dueTone = (d?: string) => (!d ? C.mute : d < todayISO() ? C.bad : d === todayISO() ? C.warn : undefined)
const TYPE_MARK: Record<string, string> = { Call: '☎', Meeting: '◷', WhatsApp: '✆', Email: '✉', 'Site Visit': '⌂', Task: '✓' }
export const typeMark = (t?: string) => TYPE_MARK[t ?? ''] ?? '•'

/** The open steps of a deal, soonest first. */
export const stepsOf = (leadId: string, fu: R[]) => fu.filter((x) => x.lead === leadId && x.status !== 'Done').sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))
/** What the playbook would suggest next for a deal at its stage. */
export function suggestStep(l: R) {
  const rule = ruleFor(l)
  return rule ? { title: rule.step, type: rule.type, dueDate: addDays(Math.max(1, +rule.days || 0)) } : { title: `Next step with ${l.name}`, type: 'Call', dueDate: addDays(2) }
}

/** Dialog: plan the next activity on a deal. */
export function StepModal({ lead, onClose, note, onDone }: { lead: R | null; onClose: () => void; note?: string; onDone: (msg: string) => void }) {
  const { put } = useSales()
  const s = lead ? suggestStep(lead) : { title: '', type: 'Call', dueDate: addDays(1) }
  const [v, setV] = useState(s)
  if (!lead) return null
  const go = () => { if (!v.title.trim()) return; put('followUps', { title: v.title.trim(), lead: lead.id, type: v.type, dueDate: v.dueDate, assignee: lead.owner, status: 'Open', auto: 'No' }, 'scheduled'); onDone(`${v.type} booked with ${lead.name}, ${dueLabel(v.dueDate)}`); onClose() }
  return (
      <Modal open onClose={onClose} title={`Next step for ${lead.name}`}
        footer={<><Button onClick={onClose}>Not now</Button><Button variant="primary" onClick={go}>Book it</Button></>}>
        {note && <p className="mb-3 rounded-md bg-accent-soft px-3 py-2 text-[13px] text-accent-ink">{note}</p>}
        <div className="space-y-3 text-ink">
          <div className="flex flex-wrap gap-1.5">{ACT_TYPES.map((t) => <button key={t} onClick={() => setV({ ...v, type: t })} className={`rounded-full border px-2.5 py-1 text-[12.5px] ${v.type === t ? 'border-accent bg-accent text-white' : 'border-line2 bg-surface text-mute hover:border-accent'}`}>{typeMark(t)} {t}</button>)}</div>
          <label className="block"><span className="kicker">What</span><input className="input mt-1" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} aria-label="What" /></label>
          <label className="block"><span className="kicker">When</span><input type="date" className="input mt-1" value={v.dueDate} min={todayISO()} onChange={(e) => setV({ ...v, dueDate: e.target.value })} aria-label="When" /></label>
          <p className="text-[12px] text-mute">Assigned to {refLabel('employees', lead.owner)}.</p>
        </div>
      </Modal>
  )
}

/** Dialog: ask why a deal was lost before closing it. */
export function LostModal({ lead, onClose, onDone }: { lead: R | null; onClose: () => void; onDone: (msg: string) => void }) {
  const { moveMsg } = useSales()
  const [reason, setReason] = useState(LOST_REASONS[0]); const [note, setNote] = useState('')
  if (!lead) return null
  const go = () => { onDone(moveMsg(lead, 'Lost', { lostReason: reason, notes: note.trim() ? `${lead.notes ? lead.notes + '\n' : ''}Lost: ${note.trim()}` : lead.notes })); onClose() }
  return (
      <Modal open onClose={onClose} title={`Why was ${lead.name} lost?`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" onClick={go}>Mark lost</Button></>}>
        <p className="mb-3">The reason feeds the “Why we lose” chart on Insights, so the team can fix the pattern.</p>
        <div className="flex flex-wrap gap-1.5">{LOST_REASONS.map((x) => <button key={x} onClick={() => setReason(x)} className={`rounded-full border px-2.5 py-1 text-[12.5px] ${reason === x ? 'border-red-700 bg-red-700 text-white' : 'border-line2 bg-surface text-mute hover:border-red-700'}`}>{x}</button>)}</div>
        <input className="input mt-3" placeholder="Anything to remember (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
      </Modal>
  )
}

/** The deal panel: stage, value, next steps, notes and history, with the actions a salesperson needs. */
export function DealDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const ls = useRows('leads'), fu = useRows('followUps'), qs = useRows('quotations'), acts = useRows('activities')
  const { can, put, say, move, toast } = useSales()
  const l = ls.find((x) => x.id === id)
  const [lost, setLost] = useState(false), [plan, setPlan] = useState<null | string>(null)
  const [notes, setNotes] = useState<string | null>(null), [editP, setEditP] = useState(false), [quote, setQuote] = useState(false), [msg, setMsg] = useState(false)
  if (!l) return toast
  const open = isOpen(l), steps = stepsOf(l.id, fu), today = todayISO()
  const stg = stagesOfDeal(l), si = stg.indexOf(l.stage), next = si >= 0 && si < stg.length - 1 ? stg[si + 1] : null
  const lines = dealLines(l), canQuote = can('quotations', 'create') && open && lines.length > 0
  const canEdit = can('leads')
  const done = (f: R) => {
    put('followUps', { ...f, status: 'Done', doneOn: today })
    const left = stepsOf(l.id, getRows('followUps'))
    if (open && left.length === 0) setPlan('Done. This deal now has no next step, so plan one while it is fresh.')
    else say('Marked done')
  }
  const events: TimelineItem[] = [
    ...fu.filter((x) => x.lead === l.id && x.status === 'Done').map((x) => ({ id: `f-${x.id}`, at: x.doneOn ?? x.dueDate, title: <>{typeMark(x.type)} {x.title}</>, who: refLabel('employees', x.assignee), tone: 'slate' as const })),
    ...qs.filter((q) => q.deal === l.id || (l.customer && q.customer === l.customer)).map((q) => ({ id: `q-${q.id}`, at: q.date, title: <>Quote {q.number} · {q.status}</>, detail: moneyCompact(+q.total), tone: 'violet' as const })),
    ...(l.customer ? acts.filter((a) => a.customer === l.customer).slice(0, 8).map((a) => ({ id: `a-${a.id}`, at: a.date, title: <>{a.type}: {a.note}</>, who: a.by, tone: 'slate' as const })) : []),
    ...(l.createdOn ? [{ id: 'created', at: l.createdOn, title: <>Deal created from {l.source}</>, tone: 'blue' as const }] : []),
    ...(l.closedOn ? [{ id: 'closed', at: l.closedOn, title: <>Deal {l.stage === 'Won' ? 'won' : `lost${l.lostReason ? `: ${l.lostReason}` : ''}`}</>, tone: l.stage === 'Won' ? 'green' as const : 'red' as const }] : []),
  ].filter((e) => e.at && e.at <= today)
  const facts: [string, ReactNode][] = [
    ['Value', <span className="mono">{money(+l.value)} <span className="text-faint">· {moneyCompact(weighted(l))} likely ({PROB[l.stage] ?? 0}%)</span></span>],
    ['Pipeline', canEdit && open ? <select className="input !h-8 !py-0 text-[13.5px]" value={l.pipeline ?? ''} aria-label="Pipeline" onChange={(e) => { put('leads', { ...l, pipeline: e.target.value }); const now = getRows('leads').find((x) => x.id === l.id); say(`Moved to ${refLabel('salesPipelines', e.target.value)} at ${now?.stage ?? ''}`) }}>{getRows('salesPipelines').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : refLabel('salesPipelines', l.pipeline)],
    ['Owner', refLabel('employees', l.owner)], ['Expected close', <span style={{ color: open && l.expectedClose && l.expectedClose < today ? C.bad : undefined }}>{fmtDate(l.expectedClose)}</span>],
    ['Contact', <>{l.contact ?? '—'}{l.phone ? <span className="text-mute"> · {l.phone}</span> : null}</>], ['Source', l.source ?? '—'],
    ['In this stage', l.stageSince ? `${daysBetween(l.stageSince, today)} days` : '—'], ['Last touch', l.lastActivity ? `${daysBetween(l.lastActivity, today)} days ago` : '—'],
  ]
  return (
    <>
      <Drawer open onClose={onClose} wide title={l.name} subtitle={`${refLabel('salesPipelines', l.pipeline)} · ${l.stage} · ${moneyCompact(+l.value)}`}
        footer={<>
          {(l.phone || l.email) && <Button onClick={() => setMsg(true)}>Message</Button>}
          {l.customer && <Link className="btn btn-ghost" to={`/m/sales/p/customer-360?c=${l.customer}`}>Customer 360</Link>}
          {canEdit && open && <Button variant="danger" onClick={() => setLost(true)}>Lost</Button>}
          {canEdit && open && next && <Button onClick={() => move(l, next)}>Move to {next}</Button>}
          {canEdit && open && <Button variant="primary" onClick={() => move(l, 'Won')}>Won</Button>}
          {canEdit && !open && <Button onClick={() => move(l, reopenStage(l))}>Reopen</Button>}
        </>}>
        <div className="overflow-x-auto pb-1">{l.stage === 'Lost' ? <p className="text-[13px] font-medium" style={{ color: C.bad }}>Lost at {l.lostAt ?? '—'}{l.lostReason ? ` · ${l.lostReason}` : ''}</p> : <Stepper steps={stg} current={Math.max(0, si)} done={l.stage === 'Won'} />}</div>
        <dl className="mt-4 grid grid-cols-2 gap-x-6">
          {facts.map(([k, v]) => <div key={k} className="border-b border-line py-2.5"><dt className="kicker">{k}</dt><dd className="mt-0.5 text-[14px]">{v}</dd></div>)}
        </dl>

        <section className="mt-6">
          <div className="flex items-center justify-between"><p className="kicker">Next steps</p>{can('followUps', 'create') && open && <Mini onClick={() => setPlan('')}>+ Plan a step</Mini>}</div>
          {steps.length === 0 ? (
            <p className="mt-2 rounded-md border border-dashed px-3 py-3 text-[13px]" style={{ borderColor: open ? C.warn : undefined, color: open ? C.warn : undefined }}>{open ? 'No next step. Deals without one are the ones that go quiet.' : 'Nothing open.'}</p>
          ) : (
            <ul className="mt-1">
              {steps.map((f, i) => (
                <Item key={f.id} last={i === steps.length - 1}>
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-paper2 text-[13px]" title={f.type}>{typeMark(f.type)}</span>
                  <div className="min-w-0 flex-1"><p className="truncate text-[13.5px]">{f.title}</p><p className="text-[12px] text-mute">{f.type} · <span style={{ color: dueTone(f.dueDate) }}>{dueLabel(f.dueDate)}</span> · {firstName(f.assignee)}{f.auto === 'Yes' ? ' · booked by automation' : ''}</p></div>
                  {can('followUps') && <Mini onClick={() => done(f)}>Done</Mini>}
                </Item>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-6">
          <div className="flex items-center justify-between"><p className="kicker">Products</p>
            <div className="flex gap-1.5">{canQuote && <Mini onClick={() => setQuote(true)}>Make quotation</Mini>}{canEdit && open && <Mini onClick={() => setEditP(true)}>{lines.length ? 'Edit products' : '+ Add products'}</Mini>}</div></div>
          {lines.length === 0 ? <p className="mt-2 text-[13px] text-mute">No products yet. Add them and the deal value is worked out for you, ready to turn into a quotation.</p> : (
            <ul className="mt-1">
              {lines.map((x, i) => <Item key={i} last={i === lines.length - 1}><p className="min-w-0 flex-1 truncate text-[13.5px]">{x.item}</p><span className="mono text-[12.5px] text-mute">{x.qty}{x.unit ? ` ${x.unit}` : ''} × {money(+x.rate)}</span><span className="mono w-24 text-right text-[13.5px]">{moneyCompact((+x.qty || 0) * (+x.rate || 0))}</span></Item>)}
            </ul>
          )}
        </section>

        <section className="mt-6">
          <p className="kicker">Notes</p>
          <textarea className="input mt-1.5 min-h-[72px]" value={notes ?? l.notes ?? ''} onChange={(e) => setNotes(e.target.value)} placeholder="Who decides, what they care about, what was promised" aria-label="Notes" disabled={!canEdit} />
          {notes !== null && notes !== (l.notes ?? '') && <div className="mt-1.5 flex justify-end"><Mini tone="go" onClick={() => { put('leads', { ...l, notes }); setNotes(null); say('Notes saved') }}>Save notes</Mini></div>}
        </section>

        <section className="mt-6">
          <p className="kicker mb-1">History</p>
          <div className="-mx-4"><Timeline items={events} limit={10} empty="Nothing logged yet." /></div>
        </section>
      </Drawer>
      {lost && <LostModal lead={l} onClose={() => setLost(false)} onDone={say} />}
      {plan !== null && <StepModal lead={l} note={plan || undefined} onClose={() => setPlan(null)} onDone={say} />}
      {editP && <ProductsModal lead={l} onClose={() => setEditP(false)} onDone={say} />}
      {quote && <QuoteModal lead={l} onClose={() => setQuote(false)} onDone={say} />}
      {msg && <MessageModal lead={l} onClose={() => setMsg(false)} onDone={say} />}
      {toast}
    </>
  )
}

/** A deal's products that count: a named item with a quantity. */
export const dealLines = (l: R): R[] => (Array.isArray(l.lines) ? l.lines : []).filter((x: R) => String(x.item ?? '').trim() && +x.qty > 0)

/** Dialog: pick products from the item master for a deal; its value becomes their total before GST. */
export function ProductsModal({ lead, onClose, onDone }: { lead: R; onClose: () => void; onDone: (msg: string) => void }) {
  const { put } = useSales()
  const prods = useRows('products')
  const [rows, setRows] = useState<R[]>(() => (Array.isArray(lead.lines) && lead.lines.length ? lead.lines.map((x: R) => ({ ...x })) : [{ item: '', hsn: '', qty: 1, rate: 0, gstRate: 18 }]))
  const set = (i: number, p: R) => setRows(rows.map((x, k) => (k === i ? { ...x, ...p } : x)))
  const choose = (i: number, id: string) => { const p = prods.find((x) => x.id === id); if (p) set(i, { product: p.id, item: p.name, hsn: p.hsn ?? '', unit: p.unit, rate: +p.price || +p.cost || 0, gstRate: +p.gstRate || 18 }) }
  const total = rows.reduce((a, x) => a + (+x.qty || 0) * (+x.rate || 0), 0)
  const go = () => { const ls = rows.filter((x) => String(x.item ?? '').trim() && +x.qty > 0); put('leads', { ...lead, lines: ls }); onDone(ls.length ? `${lead.name}: ${ls.length} ${ls.length === 1 ? 'product' : 'products'}, value now ${moneyCompact(total)}` : `Products removed from ${lead.name}`); onClose() }
  return (
    <Modal open onClose={onClose} title={`Products on ${lead.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={go}>Save products</Button></>}>
      <div className="space-y-2 text-ink">
        {rows.map((x, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_72px_96px_28px] items-end gap-2">
            <label className="block"><span className="kicker">Product</span>
              <select className="input mt-1" value={x.product ?? ''} onChange={(e) => choose(i, e.target.value)} aria-label="Product"><option value="">{x.item || 'Pick a product…'}</option>{prods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="block"><span className="kicker">Qty</span><input className="input mt-1" type="number" min={0} value={x.qty} onChange={(e) => set(i, { qty: Number(e.target.value) })} aria-label="Quantity" /></label>
            <label className="block"><span className="kicker">Rate ₹</span><input className="input mt-1" type="number" min={0} value={x.rate} onChange={(e) => set(i, { rate: Number(e.target.value) })} aria-label="Rate" /></label>
            <button type="button" aria-label="Remove product" onClick={() => setRows(rows.filter((_, k) => k !== i))} className="mb-2 text-faint hover:text-red-700">✕</button>
          </div>
        ))}
        <div className="flex items-center justify-between pt-1">
          <button type="button" className="btn btn-ghost" onClick={() => setRows([...rows, { item: '', hsn: '', qty: 1, rate: 0, gstRate: 18 }])}>+ Add a product</button>
          <p className="mono text-[14px]">Deal value <b>{money(total)}</b> <span className="text-faint">+ GST</span></p>
        </div>
      </div>
    </Modal>
  )
}

/** Dialog: turn a deal's products into a draft GST quotation for its customer. */
export function QuoteModal({ lead, onClose, onDone }: { lead: R; onClose: () => void; onDone: (msg: string) => void }) {
  const { put } = useSales()
  const cs = useRows('customers')
  const [cust, setCust] = useState<string>(lead.customer ?? '')
  const go = () => {
    if (!cust) return
    const q = put('quotations', { customer: cust, deal: lead.id, date: todayISO(), validUntil: addDays(15), lines: dealLines(lead).map((x) => ({ ...x })), owner: lead.owner, status: 'Draft' }, 'drafted')
    put('leads', { ...lead, customer: lead.customer || cust, lastActivity: todayISO() })
    onDone(`Draft quotation ${q?.number ?? ''} made for ${refLabel('customers', cust)}. Send it from Quotations.`); onClose()
  }
  return (
    <Modal open onClose={onClose} title={`Quotation for ${lead.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={go}>Make draft quotation</Button></>}>
      <p className="mb-3">A draft with this deal's {dealLines(lead).length === 1 ? 'product' : 'products'} and prices, valid for 15 days. You check it and send it from Quotations.</p>
      <label className="block text-ink"><span className="kicker">Customer</span>
        <select className="input mt-1" value={cust} onChange={(e) => setCust(e.target.value)} aria-label="Customer"><option value="">Pick the customer…</option>{cs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <p className="mt-2 text-[12px] text-mute">A new buyer needs adding under <Link to="/m/sales/e/customers" className="underline">Customers</Link> first, so the quotation has their GSTIN and address.</p>
    </Modal>
  )
}

export { Avatar }

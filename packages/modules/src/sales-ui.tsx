// Shared pieces for the Sales pages: actions with permission checks, the deal panel, and the
// "schedule the next step" and "why was it lost" dialogs.
import { useState, type ReactNode } from 'react'
import {
  useRows, getRows, getEntity, save, useAuth, permsFor, refLabel, Link, Drawer, Modal, Button, Stepper, Timeline, Avatar, C,
  waLink, money, moneyCompact, fmtDate, daysBetween, todayISO,
} from '@tb/core'
import type { TimelineItem } from '@tb/core'
import { OPEN_STAGES, LOST_REASONS, ACT_TYPES, PROB, isOpen, weighted, addDays, lastAutoStep } from './sales-playbook'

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
  const rule = getRows('salesRules').find((r) => r.stage === l.stage)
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
  const [notes, setNotes] = useState<string | null>(null)
  if (!l) return toast
  const open = isOpen(l), steps = stepsOf(l.id, fu), today = todayISO()
  const si = OPEN_STAGES.indexOf(l.stage), next = si >= 0 && si < OPEN_STAGES.length - 1 ? OPEN_STAGES[si + 1] : null
  const canEdit = can('leads')
  const done = (f: R) => {
    put('followUps', { ...f, status: 'Done', doneOn: today })
    const left = stepsOf(l.id, getRows('followUps'))
    if (open && left.length === 0) setPlan('Done. This deal now has no next step, so plan one while it is fresh.')
    else say('Marked done')
  }
  const events: TimelineItem[] = [
    ...fu.filter((x) => x.lead === l.id && x.status === 'Done').map((x) => ({ id: `f-${x.id}`, at: x.doneOn ?? x.dueDate, title: <>{typeMark(x.type)} {x.title}</>, who: refLabel('employees', x.assignee), tone: 'slate' as const })),
    ...(l.customer ? qs.filter((q) => q.customer === l.customer).map((q) => ({ id: `q-${q.id}`, at: q.date, title: <>Quote {q.number} · {q.status}</>, detail: moneyCompact(+q.total), tone: 'violet' as const })) : []),
    ...(l.customer ? acts.filter((a) => a.customer === l.customer).slice(0, 8).map((a) => ({ id: `a-${a.id}`, at: a.date, title: <>{a.type}: {a.note}</>, who: a.by, tone: 'slate' as const })) : []),
    ...(l.createdOn ? [{ id: 'created', at: l.createdOn, title: <>Deal created from {l.source}</>, tone: 'blue' as const }] : []),
    ...(l.closedOn ? [{ id: 'closed', at: l.closedOn, title: <>Deal {l.stage === 'Won' ? 'won' : `lost${l.lostReason ? `: ${l.lostReason}` : ''}`}</>, tone: l.stage === 'Won' ? 'green' as const : 'red' as const }] : []),
  ].filter((e) => e.at && e.at <= today)
  const facts: [string, ReactNode][] = [
    ['Value', <span className="mono">{money(+l.value)}</span>], ['Weighted', <span className="mono">{moneyCompact(weighted(l))} <span className="text-faint">({PROB[l.stage] ?? 0}%)</span></span>],
    ['Owner', refLabel('employees', l.owner)], ['Expected close', <span style={{ color: open && l.expectedClose && l.expectedClose < today ? C.bad : undefined }}>{fmtDate(l.expectedClose)}</span>],
    ['Contact', <>{l.contact ?? '—'}{l.phone ? <span className="text-mute"> · {l.phone}</span> : null}</>], ['Source', l.source ?? '—'],
    ['In this stage', l.stageSince ? `${daysBetween(l.stageSince, today)} days` : '—'], ['Last touch', l.lastActivity ? `${daysBetween(l.lastActivity, today)} days ago` : '—'],
  ]
  return (
    <>
      <Drawer open onClose={onClose} wide title={l.name} subtitle={`${l.stage} · ${moneyCompact(+l.value)}`}
        footer={<>
          {l.phone && <a className="btn btn-ghost" href={waLink(l.phone, `Hello ${l.contact ?? ''}, this is ${refLabel('employees', l.owner)} from TransformBiz Demo Pvt. Ltd. `)} target="_blank" rel="noreferrer">WhatsApp</a>}
          {l.customer && <Link className="btn btn-ghost" to={`/m/sales/p/customer-360?c=${l.customer}`}>Customer 360</Link>}
          {canEdit && open && <Button variant="danger" onClick={() => setLost(true)}>Lost</Button>}
          {canEdit && open && next && <Button onClick={() => move(l, next)}>Move to {next}</Button>}
          {canEdit && open && <Button variant="primary" onClick={() => move(l, 'Won')}>Won</Button>}
          {canEdit && !open && <Button onClick={() => move(l, 'Qualified')}>Reopen</Button>}
        </>}>
        <div className="overflow-x-auto pb-1">{l.stage === 'Lost' ? <p className="text-[13px] font-medium" style={{ color: C.bad }}>Lost at {l.lostAt ?? '—'}{l.lostReason ? ` · ${l.lostReason}` : ''}</p> : <Stepper steps={OPEN_STAGES} current={Math.max(0, si)} done={l.stage === 'Won'} />}</div>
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
      {toast}
    </>
  )
}

export { Avatar }

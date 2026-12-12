import { useState, type ReactNode } from 'react'
import {
  useRows, getEntity, refLabel, save, useAuth, permsFor, Link, Avatar, PageHeader,
  Panel, Brief, Hl, Spark, Stepper, C,
  money, moneyCompact, fmtDate, daysBetween, todayISO, Modal, Button,
  MetricRow, WorkArea, AlertList, Timeline as TimelineList, type Tone, type TimelineItem,
} from '@tb/core'
import { nextLevel, delegationAlerts, approveStep, rejectStep, escalateStep, stepHours, chainOf, routeFor, slaOf, ruleFor, deciderFor, cosignStep, rulesInForce } from './delegation'
import { decideMessage, morningLists } from './decide'

type R = Record<string, any>
const sum = (rows: R[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
const by = <T,>(rows: T[], f: (r: T) => number) => [...rows].sort((a, b) => f(a) - f(b))
const plural = (n: number, w: string, p = w + 's') => `${n} ${n === 1 ? w : p}`

function useAct() {
  const { user } = useAuth()
  const [msg, setMsg] = useState('')
  const can = (key: string, a: 'view' | 'create' | 'edit' | 'delete') => { const e = getEntity(key); return !!e && !!user && permsFor(e, user.role).includes(a) }
  const run = (key: string, row: R, toast: string, verb?: string) => {
    save(getEntity(key)!, row, user!.name, verb)
    setMsg(toast); setTimeout(() => setMsg(''), 2200)
  }
  const toast = msg ? <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 bg-ink px-4 py-2.5 text-[13px] text-paper shadow-lg">{msg}</div> : null
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 2200) }
  return { can, run, toast, user, flash }
}

function Page({ title, kicker, children, toast }: { title: string; kicker: string; children: ReactNode; toast?: ReactNode }) {
  return <div><PageHeader kicker={kicker} title={title} />{children}{toast}</div>
}
const Row = ({ children, last }: { children: ReactNode; last?: boolean }) => <li className={`flex items-center gap-3 py-3 ${last ? '' : 'border-b border-line'}`}>{children}</li>
const Mini = ({ onClick, children, tone }: { onClick: () => void; children: ReactNode; tone?: 'ok' | 'no' }) => (
  <button onClick={onClick} data-action className={`border px-2.5 py-1 text-[12.5px] font-medium transition ${tone === 'no' ? 'border-line2 text-mute hover:border-red-700 hover:text-red-700' : 'border-ink hover:bg-ink hover:text-paper'}`}>{children}</button>
)
const Nothing = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-[13.5px] text-mute">{children}</p>
const more = (to: string, label: string) => <Link to={to} className="text-accent-ink underline-offset-2 hover:underline">{label}</Link>

/* ───────────── Delegation ───────────── */
const first = (n: string) => String(n ?? '').split(' ')[0]
/** What happened lately, newest first: the module's own dated events plus anything done in this session. */
type Ev = { at: string; text: ReactNode; tone?: Tone; who?: string; to?: string }
function Recent({ events, title = 'What happened lately' }: { events: Ev[]; title?: string }) {
  const live = (useRows('_activity') as R[]).filter((a) => Date.now() - +new Date(a.at) < 6 * 3600e3 && a.label).slice(0, 4)
    .map((a): Ev => ({ at: a.at, text: <>{String(a.action).replace(/^./, (c) => c.toUpperCase())} {String(a.entity).toLowerCase()} “{a.label}”</>, who: first(a.user), tone: 'blue' as Tone }))
  const items: TimelineItem[] = [...live, ...events].filter((e) => e.at).map((e, i) => ({ id: `${i}-${e.at}`, at: String(e.at), title: e.text, who: e.who, tone: e.tone, to: e.to }))
  return <Panel title={title} kicker="Timeline" pad={false}><TimelineList items={items} limit={9} /></Panel>
}
/** A preview of a message before it goes: nothing leaves the demo. */
function MessagePreview({ draft, setDraft, onSend }: { draft: { to: string; body: string } | null; setDraft: (d: { to: string; body: string } | null) => void; onSend: () => void }) {
  return (
    <Modal open={!!draft} onClose={() => setDraft(null)} title={draft ? `Preview: WhatsApp to ${draft.to}` : ''}
      footer={<><Button onClick={() => setDraft(null)}>Cancel</Button><Button variant="primary" onClick={onSend}>Mark as sent</Button></>}>
      <p className="mb-2 text-[12.5px] text-mute">This is the message they get, and you can edit it. In the demo nothing is sent; when we set this up for you it goes from your WhatsApp Business number.</p>
      <textarea value={draft?.body ?? ''} onChange={(e) => draft && setDraft({ ...draft, body: e.target.value })} rows={6} className="w-full border border-line2 bg-paper p-2 text-[13px] text-ink" />
    </Modal>
  )
}
const pctTxt = (n: number) => `${Math.round(n)}%`

export function DelegationHome() {
  const ap = useRows('approvals'), tk = useRows('delegations'), ch = useRows('checklists'), { can, run, toast, user, flash } = useAct()
  const today = todayISO()
  const pending = by(ap.filter((r) => r.status === 'Pending'), (r) => +new Date(r.submittedOn))
  const ageOf = (r: R) => daysBetween(r.submittedOn, today)
  const overSla = pending.filter((r) => r.chainDone !== 'Yes' && stepHours(r) >= slaOf(r))
  const sentBack = ap.filter((r) => r.status === 'Sent back')
  const routine = pending.filter((r) => (r.finalLevel || routeFor(+r.amount || 0, r.type)) === 'L1 Manager' && ['Expense', 'Leave'].includes(r.type) && !r.cosignBy && r.chainDone !== 'Yes')
  const emps = useRows('employees'), avs = useRows('approvers'), rules = useRows('approvalRules')
  const decided = by(ap.filter((r) => r.hoursTaken), (r) => +new Date(r.submittedOn))
  const avg = decided.length ? sum(decided, 'hoursTaken') / decided.length : 0
  const held = sum(pending, 'amount')
  const open = tk.filter((t) => !['Completed', 'Approved', 'Rejected'].includes(t.status))
  const overdue = open.filter((t) => t.timing === 'Overdue')
  const due = ch.filter((c) => c.state === 'Due')

  // Weekly MIS: everything that fell due in the last four weeks, per person — done on time, done late, or not done.
  const since = (() => { const d = new Date(); d.setDate(d.getDate() - 28); return d.toISOString().slice(0, 10) })()
  const mis = new Map<string, { plan: number; ok: number; late: number }>()
  const add = (who: string, plan: number, ok: number, late: number) => { const x = mis.get(who) ?? { plan: 0, ok: 0, late: 0 }; x.plan += plan; x.ok += ok; x.late += late; mis.set(who, x) }
  tk.forEach((t) => {
    if (!t.dueDate || t.dueDate > today || t.dueDate < since || t.status === 'Rejected') return
    const done = ['Completed', 'Approved'].includes(t.status)
    add(t.assignedTo, 1, done && (!t.doneOn || t.doneOn <= t.dueDate) ? 1 : 0, done && t.doneOn && t.doneOn > t.dueDate ? 1 : 0)
  })
  ch.forEach((c) => add(c.doer, +c.planned || 0, +c.onTime || 0, +c.late || 0))
  const team = by([...mis.entries()].filter(([, v]) => v.plan > 0).map(([id, v]) => ({ id, ...v, okP: (v.ok / v.plan) * 100, lateP: (v.late / v.plan) * 100, missP: ((v.plan - v.ok - v.late) / v.plan) * 100 })), (x) => x.okP)
  const moves = new Map<string, number>(); tk.forEach((t) => { if (+t.revisions) moves.set(t.assignedTo, (moves.get(t.assignedTo) ?? 0) + +t.revisions) })
  const tot = team.reduce((a, x) => ({ plan: a.plan + x.plan, ok: a.ok + x.ok }), { plan: 0, ok: 0 })
  const onTimeAll = tot.plan ? (tot.ok / tot.plan) * 100 : 0

  const [draft, setDraft] = useState<{ to: string; body: string; t: R } | null>(null)
  const nudge = (t: R) => {
    const late = daysBetween(t.dueDate, today), who = refLabel('employees', t.assignedTo)
    setDraft({ t, to: who, body: `Hi ${first(who)}, a reminder about "${t.title}". It was due on ${fmtDate(t.dueDate)} and is now ${plural(late, 'day')} late. Please update the status today, or tell me what is blocking it.\n\n${first(user?.name ?? '')}` })
  }
  const sendNudge = () => { if (!draft) return; run('delegations', { ...draft.t, lastNudged: today }, `Nudge to ${draft.to} marked as sent (demo)`, 'nudged'); setDraft(null) }
  const approve = (r: R) => { const p = approveStep(r); run('approvals', { ...r, ...p }, p.status === 'Approved' ? `Approved: ${r.title}` : `Approved at ${r.level}, sent to ${p.level}`, 'approved') }
  const reject = (r: R) => run('approvals', { ...r, ...rejectStep(r) }, `Rejected: ${r.title}`, 'rejected')
  const approveRoutine = () => { const e = getEntity('approvals'); if (!e || !user) return; routine.forEach((r) => save(e, { ...r, ...approveStep(r) }, user.name, 'approved')); flash(`${plural(routine.length, 'routine request')} approved and logged`) }
  const events: Ev[] = [
    ...ap.map((r) => r.status === 'Pending' ? { at: r.submittedOn, text: <>{first(refLabel('employees', r.requestedBy))} asked for approval: {r.title}{+r.amount ? ` (${moneyCompact(+r.amount)})` : ''}</>, tone: 'amber' as Tone } : { at: r.decidedOn, text: <>{r.title} {String(r.status).toLowerCase()}{+r.amount ? ` (${moneyCompact(+r.amount)})` : ''}</>, tone: r.status === 'Approved' ? 'green' as Tone : 'red' as Tone }),
    ...tk.filter((t) => t.doneOn).map((t) => ({ at: t.doneOn, text: <>{first(refLabel('employees', t.assignedTo))} finished {t.title}{t.dueDate && t.doneOn > t.dueDate ? ', late' : ''}</>, tone: t.doneOn > t.dueDate ? 'amber' as Tone : 'green' as Tone })),
    ...sentBack.map((r) => ({ at: r.stepSince || r.submittedOn, text: <>Sent back: {r.title}. {r.ask}</>, tone: 'slate' as Tone })),
    ...tk.filter((t) => t.lastNudged).map((t) => ({ at: t.lastNudged, text: <>Reminder sent to {first(refLabel('employees', t.assignedTo))} about {t.title}</>, tone: 'blue' as Tone })),
    ...ch.filter((c) => c.lastDone).map((c) => ({ at: c.lastDone, text: <>{first(refLabel('employees', c.doer))} ticked off {c.task}</>, tone: 'slate' as Tone })),
  ]

  return (
    <Page title="Decision desk" kicker="Delegation System" toast={toast}>
      <MessagePreview draft={draft} setDraft={(d) => setDraft(d && draft ? { ...draft, ...d } : null)} onSend={sendNudge} />
      <Brief kicker="Today">
        {pending.length ? <><Hl tone="warn">{plural(pending.length, 'request')}</Hl> {pending.length === 1 ? 'is' : 'are'} waiting on a decision{held ? <>, holding up <Hl>{moneyCompact(held)}</Hl></> : null}{overSla.length ? <>; <Hl tone="bad">{overSla.length}</Hl> {overSla.length === 1 ? 'has' : 'have'} passed {overSla.length === 1 ? 'its' : 'their'} time limit.</> : '.'}</> : <>Nothing is waiting on you.</>}{' '}
        Your team did <Hl tone={onTimeAll >= 80 ? 'good' : onTimeAll >= 65 ? 'warn' : 'bad'}>{pctTxt(onTimeAll)}</Hl> of its work on time over the last four weeks.
      </Brief>
      <MetricRow className="mb-5" metrics={[
        { label: 'Money waiting on you', icon: 'rupee', to: '/m/delegation/e/approvals', value: moneyCompact(held), sub: plural(pending.length, 'request') },
        { label: 'Average decision time', icon: 'clock', value: <>{Math.round(avg)}<span className="text-[16px] text-mute"> hrs</span></>, tone: avg <= 24 ? 'green' : 'red', sub: avg <= 24 ? 'Inside your 24-hour goal' : `${Math.round(avg - 24)} hrs over your 24-hour goal` },
        { label: 'Work done on time', icon: 'check', to: '/m/delegation/e/delegations', value: pctTxt(onTimeAll), tone: onTimeAll >= 80 ? 'green' : onTimeAll >= 65 ? 'amber' : 'red', sub: `${tot.ok} of ${tot.plan} items, last 4 weeks` },
        { label: 'Checklist due now', icon: 'list', to: '/m/delegation/e/checklists', value: <>{due.length}<span className="text-[16px] text-mute"> / {ch.length}</span></>, tone: due.length ? 'amber' : 'green', sub: `${overdue.length} delegated ${overdue.length === 1 ? 'task' : 'tasks'} past due` },
      ]} />
      <WorkArea aside={<>
          <Panel title="Alerts" kicker="Needs you" pad={false}><AlertList alerts={delegationAlerts()} limit={4} /></Panel>
          <Panel title="Team scorecard" kicker="Last 4 weeks · tasks and checklists" pad={false}>
            <table className="tbl w-full"><thead><tr><th>Person</th><th className="num">On time</th><th className="num">Late</th><th className="num">Not done</th></tr></thead><tbody>
              {team.slice(0, 7).map((x) => (
                <tr key={x.id}>
                  <td><p className="truncate text-[13px] font-medium">{refLabel('employees', x.id)}</p><p className="text-[11.5px] text-faint">{plural(x.plan, 'item')}{moves.get(x.id) ? ` · dates moved ${moves.get(x.id)}×` : ''}</p></td>
                  <td className="num mono" style={{ color: x.okP >= 80 ? C.good : x.okP >= 65 ? C.warn : C.bad }}>{pctTxt(x.okP)}</td>
                  <td className="num mono text-mute">{pctTxt(x.lateP)}</td>
                  <td className="num mono" style={{ color: x.missP > 15 ? C.bad : undefined }}>{pctTxt(x.missP)}</td>
                </tr>
              ))}
            </tbody></table>
            <p className="px-5 py-3 text-[12px] text-faint">Lowest on-time score first. This is the weekly review sheet many owners keep by hand.</p>
          </Panel>
          <Panel title="Who decides what" kicker="Approval routing" action={more('/m/delegation/e/approvalRules', 'Change limits →')}>
            <ul className="space-y-2 text-[13px]">
              {!avs.length && <li className="text-mute">Nobody is named yet, so requests show no decider. <Link to="/m/delegation/e/approvers" className="underline">Name who decides at each level</Link></li>}
              {avs.map((a) => { const d = deciderFor(a.level); return (
                <li key={a.id} className="flex items-baseline justify-between gap-3">
                  <span className="text-mute">{String(a.level).slice(3)}</span>
                  <span className="min-w-0 text-right"><span className="font-medium">{d?.actingName || refLabel('employees', a.person)}</span>{d?.away ? <span className="block text-[11.5px]" style={{ color: d.acting ? C.warn : C.bad }}>{d.acting ? `covering for ${d.holderName} until ${fmtDate(d.until)}` : `${d.holderName} away, no backup`}</span> : null}</span>
                </li>) })}
            </ul>
            <ul className="mt-3 space-y-1.5 border-t border-line pt-3 text-[12.5px]">
              {rulesInForce().map((x) => <li key={x.id} className="flex justify-between gap-3"><span className="text-mute">{x.type}</span><span className="text-right">{x.summary} · {ruleFor(x.type).slaHours}h</span></li>)}
            </ul>
            <p className="mt-3 text-[12px] text-faint">Undecided past its hours, a request moves up one level. <Link to="/m/delegation/e/approvers" className="underline">Set someone away</Link></p>
            <div className="mt-3 flex items-end justify-between"><p className="text-[12px] text-faint">Last {decided.length} decisions, in hours</p><Spark data={decided.map((r) => +r.hoursTaken)} w={120} /></div>
          </Panel>
          {can('approvals', 'edit') && (() => { const ml = morningLists(ap, emps); return ml.length ? (
            <Panel title="Approvers today" kicker="Who holds what · morning list on WhatsApp" pad={false}>
              <ul className="px-5">
                {ml.map((x, i) => (
                  <Row key={x.id} last={i === ml.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{x.name}</p><p className="text-[12px] text-mute">{plural(x.count, 'request')}{x.held ? ` · ${moneyCompact(x.held)}` : ''} · oldest {x.oldest < 24 ? 'today' : `${Math.round(x.oldest / 24)}d`}{x.late ? <span style={{ color: C.bad }}> · {x.late} past the limit</span> : null}</p><p className="text-[11.5px] text-faint">{x.decided ? `${plural(x.decided, 'decision')} in the last 30 days` : 'No decisions in the last 30 days'}</p></div>
                    <a href={x.wa} target="_blank" rel="noreferrer" data-action className="border border-line2 px-2.5 py-1 text-[12.5px] font-medium text-mute transition hover:border-ink hover:text-ink">WhatsApp</a>
                    <a href={x.mail} data-action className="border border-line2 px-2.5 py-1 text-[12.5px] font-medium text-mute transition hover:border-ink hover:text-ink">Email</a>
                  </Row>
                ))}
              </ul>
              <p className="px-5 pb-3 text-[12px] text-faint">Opens your WhatsApp or mail with their list and a link to each request. Nothing is sent until you press send.</p>
            </Panel>) : null })()}
          <Recent events={events} />
      </>}>
          <Panel title="Waiting for a decision" kicker={`${pending.length} open · oldest first`} action={<span className="flex gap-4">{more('/m/delegation/p/raise', 'Raise a request')}{more('/m/delegation/e/approvals', 'All approvals →')}</span>} pad={false}>
            {pending.length === 0 ? <Nothing>All clear — every request has been decided.</Nothing> : (
              <ul className="px-5">
                {pending.slice(0, 6).map((r, i, a) => {
                  const age = ageOf(r), chain = chainOf(r), lv = Math.max(0, chain.indexOf(r.level)), late = stepHours(r) >= slaOf(r), dc = deciderFor(r.level), share = decideMessage(r, emps)
                  return (
                    <Row key={r.id} last={i === a.length - 1}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium">{r.title}</p>
                        <p className="mt-0.5 text-[12.5px] text-mute">{refLabel('employees', r.requestedBy)} · {r.type}{r.amount ? <> · <span className="mono">{money(r.amount)}</span></> : null}</p>
                        <div className="mt-2"><Stepper steps={chain} current={lv} /></div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="mono text-[12.5px]" style={{ color: late ? C.bad : age > 0 ? C.warn : undefined }}>{age === 0 ? 'today' : `${age}d waiting`}{late ? ` · past ${slaOf(r)} hrs with ${r.level.slice(3)}` : ''}</p>
                        <p className="text-[11.5px] text-faint">{r.chainDone === 'Yes' ? `Only ${r.cosignBy} left` : <>With {dc?.actingName ? first(dc.actingName) : r.level.slice(3)}{dc?.away && dc.acting ? ` for ${first(dc.holderName)}` : ''}{r.cosignBy ? ` · ${r.cosignBy} ${r.cosignStatus === 'Agreed' ? 'agreed' : 'to agree'}` : ''}</>}</p>
                        {can('approvals', 'edit') && <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                          {r.chainDone !== 'Yes' && <Mini onClick={() => approve(r)}>{lv < chain.length - 1 ? 'Approve, pass on' : 'Approve'}</Mini>}
                          {r.cosignBy && r.cosignStatus !== 'Agreed' && <Mini onClick={() => { const p = cosignStep(r); run('approvals', { ...r, ...p }, p.status === 'Approved' ? `Approved: ${r.title}` : `${r.cosignBy} agreed; ${r.level.slice(3)} still to decide`, 'agreed to') }}>Agree for {r.cosignBy}</Mini>}
                          <Mini tone="no" onClick={() => reject(r)}>Reject</Mini>
                          <a href={share.wa} target="_blank" rel="noreferrer" data-action title={`Opens your WhatsApp with a message to ${share.to} and a link to decide`} className="border border-line2 px-2.5 py-1 text-[12.5px] font-medium text-mute transition hover:border-ink hover:text-ink">Ask on WhatsApp</a>
                          {late && r.level !== 'L3 Owner' && <Mini tone="no" onClick={() => run('approvals', { ...r, ...escalateStep(r) }, `Moved up to ${nextLevel(r.level)}`, 'escalated')}>Escalate</Mini>}
                        </div>}
                      </div>
                    </Row>
                  )
                })}
              </ul>
            )}
            {(routine.length > 0 && can('approvals', 'edit')) || sentBack.length > 0 ? (
              <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
                {routine.length > 0 && can('approvals', 'edit') && <Button variant="primary" onClick={approveRoutine}>Approve {plural(routine.length, 'routine request')}</Button>}
                <span className="text-[12.5px] text-mute">{routine.length > 0 ? 'Leave and expenses under ₹40,000 that only need a manager. ' : ''}{sentBack.length ? `${plural(sentBack.length, 'request')} sent back, waiting on the requester.` : ''}</span>
              </div>
            ) : null}
          </Panel>
          <Panel title="Past due" kicker="Delegated tasks" action={more('/m/delegation/e/delegations', 'Task board →')} pad={false}>
            {overdue.length === 0 ? <Nothing>Nothing is overdue.</Nothing> : (
              <ul className="px-5">
                {by(overdue, (t) => +new Date(t.dueDate)).slice(0, 5).map((t, i, a) => (
                  <Row key={t.id} last={i === a.length - 1}>
                    <Avatar name={refLabel('employees', t.assignedTo)} size={28} />
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px]">{t.title}</p><p className="text-[12.5px] text-mute">{refLabel('employees', t.assignedTo)} · {t.priority} priority{t.stepsDone ? ` · ${t.stepsDone} steps done` : ''}{t.lastNudged === today ? ' · nudged today' : ''}</p></div>
                    <p className="mono shrink-0 text-[12.5px]" style={{ color: C.bad }}>{daysBetween(t.dueDate, today)}d late</p>
                    {can('delegations', 'edit') && <Mini onClick={() => nudge(t)}>Nudge</Mini>}
                  </Row>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Checklist due now" kicker="Recurring work" action={more('/m/delegation/e/checklists', 'All checklists →')} pad={false}>
            {due.length === 0 ? <Nothing>Every checklist item is done for this cycle.</Nothing> : (
              <ul className="px-5">
                {due.slice(0, 5).map((c, i, a) => (
                  <Row key={c.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px]">{c.task}</p><p className="text-[12.5px] text-mute">{refLabel('employees', c.doer)} · {c.frequency} · last done {c.lastDone ? fmtDate(c.lastDone) : 'never'}</p></div>
                    {can('checklists', 'edit') && <Mini onClick={() => run('checklists', { ...c, lastDone: today, planned: (+c.planned || 0) + 1, onTime: (+c.onTime || 0) + 1 }, `Ticked off — ${c.task}`, 'ticked off')}>Mark done</Mini>}
                  </Row>
                ))}
              </ul>
            )}
          </Panel>
      </WorkArea>
    </Page>
  )
}

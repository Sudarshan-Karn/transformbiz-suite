import { useState, type ReactNode } from 'react'
import {
  useRows, getEntity, refLabel, save, useAuth, permsFor, Link, Badge, Avatar, PageHeader,
  Panel, Brief, Hl, Figure, Spark, Bullet, SegBar, Stepper, Heat, BarRows, Dot, C,
  money, moneyCompact, fmtDate, daysBetween, todayISO, lastMonths, Modal, Button,
  MetricRow, WorkArea, AlertList, Timeline as TimelineList, type Tone, type TimelineItem,
} from '@tb/core'
import { reminderText } from './payments'
import { nextLevel, delegationAlerts, approveStep, rejectStep, escalateStep, stepHours, chainOf, routeFor, slaOf, ruleFor, deciderFor } from './delegation'
import { decideMessage } from './decide'
import { impactOf, recordReading, attain } from './kpi'
import { split, lopFrom, LATE_RATE, payrollAlerts } from './payroll'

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
const Grid = ({ children }: { children: ReactNode }) => <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">{children}</div>
const Stack = ({ children }: { children: ReactNode }) => <div className="space-y-5">{children}</div>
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
  const overSla = pending.filter((r) => stepHours(r) >= slaOf(r))
  const sentBack = ap.filter((r) => r.status === 'Sent back')
  const routine = pending.filter((r) => (r.finalLevel || routeFor(+r.amount || 0, r.type)) === 'L1 Manager' && ['Expense', 'Leave'].includes(r.type))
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
              {avs.map((a) => { const d = deciderFor(a.level); return (
                <li key={a.id} className="flex items-baseline justify-between gap-3">
                  <span className="text-mute">{String(a.level).slice(3)}</span>
                  <span className="min-w-0 text-right"><span className="font-medium">{d?.actingName || refLabel('employees', a.person)}</span>{d?.away ? <span className="block text-[11.5px]" style={{ color: d.acting ? C.warn : C.bad }}>{d.acting ? `covering for ${d.holderName} until ${fmtDate(d.until)}` : `${d.holderName} away, no backup`}</span> : null}</span>
                </li>) })}
            </ul>
            <ul className="mt-3 space-y-1.5 border-t border-line pt-3 text-[12.5px]">
              {(rules.length ? rules : []).map((x) => <li key={x.id} className="flex justify-between gap-3"><span className="text-mute">{x.type}</span><span className="text-right">{x.summary} · {ruleFor(x.type).slaHours}h</span></li>)}
            </ul>
            <p className="mt-3 text-[12px] text-faint">Undecided past its hours, a request moves up one level. <Link to="/m/delegation/e/approvers" className="underline">Set someone away</Link></p>
            <div className="mt-3 flex items-end justify-between"><p className="text-[12px] text-faint">Last {decided.length} decisions, in hours</p><Spark data={decided.map((r) => +r.hoursTaken)} w={120} /></div>
          </Panel>
          <Recent events={events} />
      </>}>
          <Panel title="Waiting for a decision" kicker={`${pending.length} open · oldest first`} action={more('/m/delegation/e/approvals', 'All approvals →')} pad={false}>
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
                        <p className="text-[11.5px] text-faint">With {dc?.actingName ? first(dc.actingName) : r.level.slice(3)}{dc?.away && dc.acting ? ` for ${first(dc.holderName)}` : ''}</p>
                        {can('approvals', 'edit') && <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                          <Mini onClick={() => approve(r)}>{lv < chain.length - 1 ? 'Approve, pass on' : 'Approve'}</Mini>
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
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px]">{t.title}</p><p className="text-[12.5px] text-mute">{refLabel('employees', t.assignedTo)} · {t.priority} priority{t.lastNudged === today ? ' · nudged today' : ''}</p></div>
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

/* ───────────── KPI ───────────── */
export function KpiHome() {
  const ks = useRows('kpis'), rd = useRows('kpiReadings'), al = useRows('kpiAlerts'), { can, run, toast, user, flash } = useAct()
  const off = ks.filter((k) => k.status === 'Off Track'), risk = ks.filter((k) => k.status === 'At Risk'), ok = ks.filter((k) => k.status === 'On Track')
  const series = (id: string) => by(rd.filter((x) => x.kpi === id), (x) => +new Date(x.date)).map((x) => +x.value)
  const cats = [...new Set(ks.map((k) => k.category))]
  const alerts = by(al.filter((a) => a.status !== 'Resolved'), (a) => ['Critical', 'High', 'Medium', 'Low'].indexOf(a.severity))
  const col = (s: string) => s === 'On Track' ? C.good : s === 'At Risk' ? C.warn : C.bad
  const fmt = (k: R, v: number) => (String(k.unit).startsWith('₹') ? `₹${Number(v).toLocaleString('en-IN')}${String(k.unit).slice(1)}` : `${Number(v).toLocaleString('en-IN')}${k.unit ? (k.unit === '%' ? '%' : ' ' + k.unit) : ''}`)
  const healthTrend = (() => { const dates = [...new Set(rd.map((x) => String(x.date)))].sort(); return dates.map((d) => { const xs = rd.filter((x) => x.date === d); return xs.reduce((a, x) => { const k = ks.find((y) => y.id === x.kpi); return a + (k ? Math.min(100, attain(+k.target, +x.value, k.direction === 'Lower')) : 0) }, 0) / (xs.length || 1) }) })()
  const health = ks.length ? Math.round(ks.reduce((a, k) => a + Math.min(100, +k.attainment || 0), 0) / ks.length) : 0
  const costs = by(ks.map((k) => ({ k, imp: impactOf(k, ks) })).filter((x) => x.imp) as { k: R; imp: { amount: number; text: string } }[], (x) => -x.imp.amount)
  const atStake = costs.reduce((a, x) => a + x.imp.amount, 0)
  const top = costs[0]
  /** Where the number lands next period if the last three readings keep their pace. */
  const forecast = (k: R) => {
    const s = series(k.id).slice(-3); if (s.length < 2) return null
    const step = (s[s.length - 1] - s[0]) / (s.length - 1), next = +k.actual + step
    const hits = k.direction === 'Lower' ? next <= +k.target : next >= +k.target
    return { next, hits, label: k.status === 'On Track' ? (hits ? 'Stays on goal' : 'May slip') : hits ? 'Back on goal' : 'Still short' }
  }
  const owners = by([...new Set(ks.map((k) => k.owner))].map((o) => { const mine = ks.filter((k) => k.owner === o); return { o, n: mine.length, bad: mine.filter((k) => k.status !== 'On Track').length } }), (x) => -x.bad).filter((x) => x.bad > 0)

  const [upd, setUpd] = useState<{ k: R; v: string } | null>(null)
  const saveUpd = () => {
    if (!upd || upd.v === '' || isNaN(+upd.v)) return
    const k = upd.k, v = +upd.v
    recordReading(k, v, (key, row) => { const e = getEntity(key); if (e && user) save(e, row, user.name) })
    flash(`${k.name} updated to ${fmt(k, v)}`)
    setUpd(null)
  }
  const [digest, setDigest] = useState<string | null>(null)
  const openDigest = () => setDigest([
    `Good morning. Your business this week, in one minute:`,
    ``,
    `${ok.length} of ${ks.length} metrics are on goal. Health score ${health}/100.`,
    atStake ? `The misses cost about ${moneyCompact(atStake)} a month.` : `No miss is costing money right now.`,
    ``,
    ...[...off, ...risk].slice(0, 4).map((k) => `• ${k.name}: ${fmt(k, +k.actual)} against ${fmt(k, +k.target)} (${refLabel('employees', k.owner)})`),
    ``,
    `${plural(alerts.length, 'alert')} still open. Open the scorecard to see the rest.`,
  ].join('\n'))

  return (
    <Page title="Scorecard" kicker="KPI Metrics & Tracker" toast={toast}>
      <Modal open={!!upd} onClose={() => setUpd(null)} title={upd ? `Update ${upd.k.name}` : ''}
        footer={<><Button onClick={() => setUpd(null)}>Cancel</Button><Button variant="primary" onClick={saveUpd}>Save number</Button></>}>
        <p className="mb-3 text-[12.5px] text-mute">Goal {upd ? fmt(upd.k, +upd.k.target) : ''}. The trend line and status update at once, and a slip off target raises an alert for the owner.</p>
        <input autoFocus type="number" inputMode="decimal" className="input" value={upd?.v ?? ''} onChange={(e) => upd && setUpd({ ...upd, v: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && saveUpd()} />
      </Modal>
      <Modal open={digest !== null} onClose={() => setDigest(null)} title="Preview: Monday summary"
        footer={<><Button onClick={() => setDigest(null)}>Close</Button></>}>
        <p className="mb-2 text-[12.5px] text-mute">What lands on your WhatsApp or email every Monday at 9 AM. In the demo nothing is sent.</p>
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap border border-line2 bg-paper p-3 font-sans text-[13px] text-ink">{digest}</pre>
      </Modal>
      <Brief kicker="This period">
        <Hl tone="good">{ok.length} of {ks.length}</Hl> metrics are on goal.{' '}
        {atStake ? <>The misses cost about <Hl tone="bad">{moneyCompact(atStake)}</Hl> a month{top ? <>, most of it from <Hl>{top.k.name}</Hl>.</> : '.'}</> : off.length ? <><Hl tone="bad">{plural(off.length, 'metric')}</Hl> {off.length === 1 ? 'has' : 'have'} slipped off goal.</> : 'Nothing has slipped off goal.'}
      </Brief>
      <MetricRow className="mb-5" metrics={[
        { label: 'Health score', icon: 'gauge', spark: healthTrend, value: <>{health}<span className="text-[16px] text-mute"> / 100</span></>, tone: health >= 95 ? 'green' : health >= 85 ? 'amber' : 'red', sub: 'Average of every metric against its goal' },
        { label: 'On goal', icon: 'target', to: '/m/kpi/e/kpis', value: <>{ok.length}<span className="text-[16px] text-mute"> / {ks.length}</span></>, sub: `${risk.length} drifting · ${off.length} off goal` },
        { label: 'Cost of the misses', icon: 'rupee', value: moneyCompact(atStake), tone: atStake ? 'red' : 'green', sub: 'Per month, where a metric maps to money' },
        { label: 'Open alerts', icon: 'bell', to: '/m/kpi/e/kpiAlerts', value: alerts.length, tone: alerts.length ? 'amber' : 'green', sub: alerts.length ? `${alerts.filter((a) => a.status === 'Open').length} not yet seen by the owner` : 'All handled' },
      ]} />
      <WorkArea aside={<>
          <Panel title="Alerts" kicker={`${alerts.length} open`} action={more('/m/kpi/e/kpiAlerts', 'All →')} pad={false}>
            {alerts.length === 0 ? <Nothing>No open alerts.</Nothing> : (
              <ul className="px-5">
                {alerts.slice(0, 5).map((a, i, arr) => (
                  <li key={a.id} className={`py-3 ${i < arr.length - 1 ? 'border-b border-line' : ''}`}>
                    <div className="flex items-center justify-between gap-2"><Badge value={a.severity} /><span className="text-[12px] text-faint">{fmtDate(a.raisedOn)}</span></div>
                    <p className="mt-1.5 text-[13.5px] leading-snug">{a.message}</p>
                    <div className="mt-2 flex items-center justify-between"><span className="text-[12px] text-mute">{refLabel('employees', a.assignedTo)}</span>
                      {can('kpiAlerts', 'edit') && <div className="flex gap-1.5">{a.status === 'Open' && <Mini onClick={() => run('kpiAlerts', { ...a, status: 'Acknowledged' }, 'Alert acknowledged')}>Acknowledge</Mini>}<Mini onClick={() => run('kpiAlerts', { ...a, status: 'Resolved' }, 'Alert resolved')}>Resolve</Mini></div>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Recent events={[
            ...al.map((a) => ({ at: a.raisedOn, text: <>Alert: {a.message}</>, tone: a.status === 'Resolved' ? 'green' as Tone : a.severity === 'Critical' || a.severity === 'High' ? 'red' as Tone : 'amber' as Tone })),
            ...ks.filter((k) => k.status !== 'On Track').map((k) => { const last = series(k.id); const d = by(rd.filter((x) => x.kpi === k.id), (x) => -new Date(x.date))[0]; return d && last.length ? { at: d.date, text: <>{k.name} recorded at {fmt(k, +d.value)}</>, tone: (k.status === 'On Track' ? 'green' : k.status === 'At Risk' ? 'amber' : 'red') as Tone } : { at: '', text: '' } }),
          ]} />
          <Panel title="Monday summary" kicker="Every week, 9 AM">
            <p className="text-[13px] text-mute">A one-minute note with the score, the misses in rupees and who owns each one, on WhatsApp or email.</p>
            <div className="mt-3"><Button onClick={openDigest}>Preview this week's note</Button></div>
          </Panel>
          {owners.length > 0 && (
            <Panel title="Who owns the misses" kicker="Metrics off or drifting">
              <BarRows rows={owners.slice(0, 6).map((x) => ({ label: refLabel('employees', x.o), value: x.bad, color: C.warn, right: <>{x.bad} of {x.n}</> }))} />
            </Panel>
          )}
      </>}>
          {costs.length > 0 && (
            <Panel title="What the misses cost" kicker="Rupees per month, biggest first" pad={false}>
              <ul className="px-5">
                {costs.slice(0, 4).map(({ k, imp }, i, a) => (
                  <Row key={k.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium">{k.name}</p><p className="text-[12.5px] text-mute">{fmt(k, +k.actual)} against {fmt(k, +k.target)} · {refLabel('employees', k.owner)}</p></div>
                    <div className="shrink-0 text-right"><p className="mono text-[14px] font-semibold" style={{ color: C.bad }}>{moneyCompact(imp.amount)}</p><p className="text-[11.5px] text-faint">{imp.text}</p></div>
                  </Row>
                ))}
              </ul>
            </Panel>
          )}
          {cats.map((c) => (
            <Panel key={c} title={c} kicker="Metrics" pad={false}>
              <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Metric</th><th className="hidden md:table-cell">Trend</th><th className="hidden w-[22%] lg:table-cell">Against goal</th><th className="num">Actual</th><th className="hidden sm:table-cell">Next month</th><th>Status</th>{can('kpis', 'edit') && <th />}</tr></thead><tbody>
                {by(ks.filter((k) => k.category === c), (k) => +k.attainment).map((k) => {
                  const up = (+k.actual - +k.previous) * (k.direction === 'Lower' ? -1 : 1) >= 0, fc = forecast(k)
                  return (
                    <tr key={k.id}>
                      <td><p className="font-medium">{k.name}</p><p className="text-[12px] text-faint">{refLabel('employees', k.owner)} · {k.frequency}</p></td>
                      <td className="hidden md:table-cell"><Spark data={series(k.id)} w={84} color={col(k.status)} /></td>
                      <td className="hidden lg:table-cell"><Bullet value={Math.min(+k.attainment, 120)} max={120} target={100} color={col(k.status)} /></td>
                      <td className="num"><span className="mono">{fmt(k, +k.actual)}</span><p className="text-[11.5px] text-faint">goal {fmt(k, +k.target)} · <span style={{ color: up ? C.good : C.bad }}>{up ? '▲' : '▼'}</span></p></td>
                      <td className="hidden sm:table-cell">{fc ? <span className="text-[12.5px]" style={{ color: fc.hits ? C.good : C.bad }}>{fc.label}</span> : <span className="text-faint">—</span>}</td>
                      <td><Badge value={k.status} /></td>
                      {can('kpis', 'edit') && <td className="text-right"><Mini onClick={() => setUpd({ k, v: String(k.actual) })}>Update</Mini></td>}
                    </tr>
                  )
                })}
              </tbody></table></div>
            </Panel>
          ))}
      </WorkArea>
    </Page>
  )
}

/* ───────────── Sales ───────────── */
export function SalesHome() {
  const ls = useRows('leads'), fu = useRows('followUps'), { can, run, toast } = useAct()
  const STAGES = ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Won']
  const open = ls.filter((l) => !['Won', 'Lost'].includes(l.stage))
  const cold = by(open.filter((l) => l.risk === 'High'), (l) => -l.value)
  const won = ls.filter((l) => l.stage === 'Won'), lost = ls.filter((l) => l.stage === 'Lost')
  const rate = won.length + lost.length ? Math.round((won.length / (won.length + lost.length)) * 100) : 0
  const due = by(fu.filter((f) => f.status !== 'Done' && f.dueDate <= todayISO()), (f) => +new Date(f.dueDate))
  return (
    <Page title="Pipeline" kicker="Sales Workflow Automation" toast={toast}>
      <Brief kicker="This week">
        <Hl>{moneyCompact(sum(open, 'value'))}</Hl> is open across {plural(open.length, 'deal')}.{' '}
        {cold.length ? <><Hl tone="bad">{moneyCompact(sum(cold, 'value'))}</Hl> of it in {plural(cold.length, 'deal')} is going cold.</> : 'Every deal has had recent contact.'}{' '}
        {due.length ? <><Hl tone="warn">{plural(due.length, 'follow-up')}</Hl> {due.length === 1 ? 'is' : 'are'} due or late.</> : 'Follow-ups are up to date.'}
      </Brief>
      <Grid>
        <Stack>
          <Panel title="Where the money sits" kicker="Pipeline by stage" action={more('/m/sales/e/leads', 'Open board →')}>
            <BarRows format={moneyCompact} rows={STAGES.map((s) => { const g = ls.filter((l) => l.stage === s); return { label: s, value: sum(g, 'value'), color: s === 'Won' ? C.good : undefined, right: <>{moneyCompact(sum(g, 'value'))} <span className="text-faint">· {g.length}</span></> } })} />
            <p className="mt-4 border-t border-line pt-3 text-[12.5px] text-mute">Win rate on closed deals: <b className="mono text-ink">{rate}%</b> · {won.length} won, {lost.length} lost</p>
          </Panel>
          <Panel title="Going cold" kicker="High-risk deals" pad={false}>
            {cold.length === 0 ? <Nothing>No deals at risk.</Nothing> : (
              <ul className="px-5">
                {cold.slice(0, 5).map((l, i, a) => (
                  <Row key={l.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium">{l.name}</p><p className="text-[12.5px] text-mute">{l.stage} · {refLabel('employees', l.owner)} · quiet for {daysBetween(l.lastActivity, todayISO())}d</p></div>
                    <span className="mono text-[13px]">{moneyCompact(l.value)}</span>
                    {can('followUps', 'create') && <Mini onClick={() => run('followUps', { title: `Re-engage ${l.name}`, lead: l.id, type: 'Call', dueDate: todayISO(), assignee: l.owner, status: 'Open' }, `Follow-up created for ${l.name}`)}>Nudge</Mini>}
                  </Row>
                ))}
              </ul>
            )}
          </Panel>
        </Stack>
        <Panel title="Follow-ups due" kicker="Today and earlier" action={more('/m/sales/e/followUps', 'All →')} pad={false}>
          {due.length === 0 ? <Nothing>Nothing due.</Nothing> : (
            <ul className="px-5">
              {due.slice(0, 7).map((f, i, a) => {
                const late = daysBetween(f.dueDate, todayISO())
                return (
                  <Row key={f.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[13.5px]">{f.title}</p><p className="text-[12px] text-mute">{f.type} · <span style={{ color: late > 0 ? C.bad : undefined }}>{late > 0 ? `${late}d late` : 'today'}</span></p></div>
                    {can('followUps', 'edit') && <Mini onClick={() => run('followUps', { ...f, status: 'Done' }, 'Marked done')}>Done</Mini>}
                  </Row>
                )
              })}
            </ul>
          )}
        </Panel>
      </Grid>
    </Page>
  )
}

/* ───────────── Payments ───────────── */
export function PaymentsHome() {
  const inv = useRows('invoices'), pay = useRows('payments'), bank = useRows('bankTxns'), { can, run, toast } = useAct()
  const owing = inv.filter((i) => +i.balance > 0), overdue = by(inv.filter((i) => i.status === 'Overdue'), (i) => -i.balance)
  const bucket = (b: string) => sum(owing.filter((i) => i.ageBucket === b), 'balance')
  const paid = inv.filter((i) => +i.collectDays > 0), dso = paid.length ? Math.round(sum(paid, 'collectDays') / paid.length) : 0
  const months = lastMonths(6).map((m) => ({ ...m, billed: sum(inv.filter((i) => String(i.date).startsWith(m.key)), 'total'), got: sum(pay.filter((p) => String(p.date).startsWith(m.key)), 'amount') }))
  const mx = Math.max(...months.flatMap((m) => [m.billed, m.got]), 1)
  const review = bank.filter((b) => b.status !== 'Matched')
  const [draft, setDraft] = useState<{ i: R; channel: string; tone: string; body: string } | null>(null)
  const chase = (i: R, channel: string) => {
    const late = daysBetween(i.dueDate, todayISO()), tone = late > 45 ? 'Final notice' : late > 20 ? 'Firm' : 'Gentle'
    setDraft({ i, channel, tone, body: reminderText(i, channel, tone) })
  }
  const send = () => {
    if (!draft) return
    const { i, channel, tone, body } = draft
    run('reminders', { message: `${tone} reminder for ${i.number}`, body, invoice: i.id, channel, tone, scheduledOn: todayISO(), status: 'Sent' }, `${channel} reminder to ${refLabel('customers', i.customer)} marked as sent (demo)`)
    setDraft(null)
  }
  return (
    <Page title="Collections desk" kicker="Customer Payment Manager" toast={toast}>
      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft ? `Preview: ${draft.channel} to ${refLabel('customers', draft.i.customer)}` : ''}
        footer={<><Button onClick={() => setDraft(null)}>Cancel</Button><Button variant="primary" onClick={send}>Mark as sent</Button></>}>
        <p className="mb-2 text-[12.5px] text-mute">This is the exact message the customer gets. You can edit it. In the demo nothing is sent; in your setup it goes from your own WhatsApp Business number or email.</p>
        <textarea value={draft?.body ?? ''} onChange={(e) => draft && setDraft({ ...draft, body: e.target.value })} rows={8} className="w-full border border-line2 bg-paper p-2 text-[13px] text-ink" />
      </Modal>
      <Brief kicker="Receivables">
        <Hl>{moneyCompact(sum(owing, 'balance'))}</Hl> is outstanding; <Hl tone="bad">{moneyCompact(sum(overdue, 'balance'))}</Hl> of it is overdue across {plural(overdue.length, 'invoice')}.{' '}
        Customers take <Hl tone={dso <= 45 ? 'good' : 'warn'}>{dso} days</Hl> to pay against your 45-day goal.
      </Brief>
      <Panel title="Who owes you, and for how long" kicker="Ageing" className="mb-5">
        <SegBar format={moneyCompact} parts={[
          { label: 'Not yet due', value: bucket('Current'), color: C.good }, { label: '1–30 days', value: bucket('1-30'), color: '#b8a24a' },
          { label: '31–60 days', value: bucket('31-60'), color: C.warn }, { label: '61–90 days', value: bucket('61-90'), color: '#c4501c' }, { label: '90+ days', value: bucket('90+'), color: C.bad },
        ]} />
      </Panel>
      <Grid>
        <Stack>
          <Panel title="Chase list" kicker="Biggest overdue first" action={more('/m/payments/e/invoices', 'All invoices →')} pad={false}>
            {overdue.length === 0 ? <Nothing>No overdue invoices.</Nothing> : (
              <ul className="px-5">
                {overdue.slice(0, 6).map((i, k, a) => (
                  <Row key={i.id} last={k === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px] font-medium">{refLabel('customers', i.customer)}</p><p className="text-[12.5px] text-mute">{i.number} · <span style={{ color: C.bad }}>{daysBetween(i.dueDate, todayISO())}d overdue</span></p></div>
                    <span className="mono text-[13.5px]">{money(i.balance)}</span>
                    {can('reminders', 'create') && <div className="flex gap-1.5"><Mini onClick={() => chase(i, 'WhatsApp')}>WhatsApp</Mini><Mini onClick={() => chase(i, 'Email')}>Email</Mini></div>}
                  </Row>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Billed vs collected" kicker="Last six months">
            <div className="flex h-36 items-end gap-3">
              {months.map((m) => (
                <div key={m.key} className="flex flex-1 flex-col items-center gap-1.5">
                  <div className="flex h-28 w-full items-end justify-center gap-1">
                    <i className="w-1/3 bg-line2" style={{ height: `${(m.billed / mx) * 100}%` }} title={`Billed ${moneyCompact(m.billed)}`} />
                    <i className="w-1/3 bg-accent" style={{ height: `${(m.got / mx) * 100}%` }} title={`Collected ${moneyCompact(m.got)}`} />
                  </div>
                  <span className="text-[11.5px] text-faint">{m.label}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 flex gap-4 text-[12px] text-mute"><span className="flex items-center gap-1.5"><Dot color="#cbd2dd" />Billed</span><span className="flex items-center gap-1.5"><Dot color="var(--accent)" />Collected</span></p>
          </Panel>
        </Stack>
        <Panel title="Bank feed" kicker={`${review.length} to review`} action={more('/m/payments/e/bankTxns', 'Reconcile →')} pad={false}>
          <ul className="px-5">
            {by(bank, (b) => -new Date(b.date)).slice(0, 7).map((b, i, a) => (
              <Row key={b.id} last={i === a.length - 1}>
                <div className="min-w-0 flex-1"><p className="truncate text-[13px]">{b.description}</p><p className="text-[12px] text-faint">{fmtDate(b.date)}</p></div>
                <div className="text-right"><p className="mono text-[13px]">{money(b.amount)}</p><Badge value={b.status} /></div>
              </Row>
            ))}
          </ul>
        </Panel>
      </Grid>
    </Page>
  )
}

/* ───────────── Payroll ───────────── */
export function PayrollHome() {
  const { can, toast, user, flash, run } = useAct()
  const pr = useRows('payroll'), lv = useRows('leaves'), st = useRows('statutory'), at = useRows('attendance'), em = useRows('employees')
  const canPay = can('payroll', 'view'), canRun = can('payroll', 'edit')
  const today = todayISO()
  const periods = [...new Set(by(pr, (p) => -new Date(p.payDate)).map((p) => p.period))]
  const latestPeriod = periods[0], prevPeriod = periods[1]
  const run_ = pr.filter((p) => p.period === latestPeriod), prev = pr.filter((p) => p.period === prevPeriod)
  const stage = (s: string) => run_.filter((p) => p.status === s).length
  const cur = stage('Paid') === run_.length && run_.length ? 3 : stage('Draft') === run_.length ? 0 : 1
  const net = sum(run_, 'net'), ctc = run_.reduce((a, p) => a + split(p).ctc, 0), prevNet = sum(prev, 'net')
  const lopRows = run_.filter((p) => +p.lopDays > 0), lopCut = sum(run_, 'lopCut')
  const pend = lv.filter((l) => l.status === 'Pending')
  const filings = by(st.filter((s) => s.status !== 'Filed'), (s) => +new Date(s.dueDate))
  const next = filings[0]
  const lateCost = filings.filter((s) => s.status === 'Late').reduce((a, s) => a + (+s.amount || 0) * (LATE_RATE[s.type] ?? 0), 0)
  const dates = [...new Set(at.map((a) => a.date))].sort().slice(-14)
  const todayAtt = at.filter((a) => a.date === dates[dates.length - 1])
  const present = todayAtt.filter((a) => ['Present', 'WFH', 'Half Day'].includes(a.status)).length
  const colorOf = (s?: string) => s === 'Present' ? '#5f9a6c' : s === 'WFH' ? '#7aa5a0' : s === 'Half Day' ? '#d1a24a' : s === 'Leave' ? '#7a8fbf' : s === 'Absent' ? '#c0564a' : '#e6e9f0'
  const name = (id: string) => refLabel('employees', id)

  // Checks before anyone is paid: what greytHR and Keka call a pre-payroll review.
  const month = run_[0]?.payDate ? String(run_[0].payDate).slice(0, 7) : today.slice(0, 7)
  const pendInMonth = pend.filter((l) => String(l.from).slice(0, 7) === month || String(l.to).slice(0, 7) === month)
  const noUan = em.filter((e) => e.status !== 'Resigned' && !String(e.uan ?? '').trim())
  const swings = run_.map((p) => { const b = prev.find((x) => x.employee === p.employee); const ch = b && +b.net ? ((+p.net - +b.net) / +b.net) * 100 : 0; return { p, ch } }).filter((x) => Math.abs(x.ch) >= 10)
  const stale = run_.filter((p) => p.status === 'Draft' && +p.lopDays !== lopFrom(at, p.employee, month))
  const checks: { ok: boolean; text: ReactNode }[] = [
    { ok: !pendInMonth.length, text: pendInMonth.length ? <>{plural(pendInMonth.length, 'leave request')} in this month {pendInMonth.length === 1 ? 'is' : 'are'} undecided, so unpaid days may still change.</> : <>All leave for the month is decided.</> },
    { ok: !stale.length, text: stale.length ? <>{plural(stale.length, 'payslip')} {stale.length === 1 ? 'does' : 'do'} not match attendance yet. Processing updates {stale.length === 1 ? 'it' : 'them'}.</> : <>Unpaid days match the attendance register{lopRows.length ? `: ${plural(lopRows.length, 'person', 'people')}, ${money(lopCut)} cut` : ''}.</> },
    { ok: !noUan.length, text: noUan.length ? <>{plural(noUan.length, 'person', 'people')} {noUan.length === 1 ? 'has' : 'have'} no UAN for the PF return.</> : <>Everyone on PF has a UAN.</> },
    { ok: !swings.length, text: swings.length ? <>{plural(swings.length, 'person', 'people')} {swings.length === 1 ? 'gets' : 'get'} 10% more or less than last month: {swings.slice(0, 2).map((x) => `${first(name(x.p.employee))} ${x.ch > 0 ? '+' : ''}${Math.round(x.ch)}%`).join(', ')}{swings.length > 2 ? '…' : ''}.</> : <>No one's pay moved more than 10% from last month.</> },
  ]
  const issues = checks.filter((c) => !c.ok).length

  const saveAll = (rows: R[], patch: (p: R) => R, msg: string, verb: string) => {
    const e = getEntity('payroll'); if (!e || !user) return
    rows.forEach((p) => save(e, patch(p), user.name, verb)); flash(msg)
  }
  const drafts = run_.filter((p) => p.status === 'Draft'), processed = run_.filter((p) => p.status === 'Processed')
  const processAll = () => saveAll(drafts, (p) => ({ ...p, lopDays: lopFrom(at, p.employee, month), status: 'Processed' }), `${plural(drafts.length, 'payslip')} processed from attendance`, 'processed')
  const payAll = () => saveAll(processed, (p) => ({ ...p, status: 'Paid' }), `${plural(processed.length, 'payslip')} marked paid`, 'paid')

  const events: Ev[] = [
    ...lv.map((l) => ({ at: l.from, text: <>{l.type} leave, {plural(+l.days, 'day')}: {String(l.status).toLowerCase()}</>, who: first(name(l.employee)), tone: (l.status === 'Pending' ? 'amber' : l.status === 'Approved' ? 'green' : 'slate') as Tone, to: '/m/payroll/e/leaves' })).filter((e) => e.at <= today),
    ...st.filter((s) => s.status === 'Filed').map((s) => ({ at: s.dueDate, text: <>{s.type} for {s.period} filed, {moneyCompact(+s.amount)}</>, tone: 'green' as Tone })),
    ...periods.slice(1, 3).map((pp) => { const rows = pr.filter((p) => p.period === pp); return { at: String(rows[0]?.payDate ?? ''), text: <>{pp} salaries paid to {plural(rows.length, 'person', 'people')}, {moneyCompact(sum(rows, 'net'))}</>, tone: 'blue' as Tone } }),
    ...todayAtt.filter((a) => a.status === 'Absent').map((a) => ({ at: a.date, text: <>Absent, no leave applied</>, who: first(name(a.employee)), tone: 'red' as Tone })),
  ]

  return (
    <Page title="Payroll run" kicker="HR Payroll Management" toast={toast}>
      <Brief kicker={latestPeriod ?? 'This month'}>
        {canPay && run_.length ? <>{latestPeriod} pays <Hl>{plural(run_.length, 'person', 'people')}</Hl> <Hl>{moneyCompact(net)}</Hl> on {fmtDate(run_[0].payDate)}{lopCut ? <>, after <Hl tone="warn">{moneyCompact(lopCut)}</Hl> cut for unpaid days</> : null}. </> : null}
        {canPay ? (issues ? <><Hl tone="warn">{plural(issues, 'check')}</Hl> {issues === 1 ? 'needs' : 'need'} a look before you pay. </> : <>All checks before pay day are clear. </>) : null}
        {canPay && next ? <>Next return: <Hl tone={next.status === 'Late' ? 'bad' : 'accent'}>{next.type}</Hl> {next.status === 'Late' ? 'was due' : 'due'} {fmtDate(next.dueDate)}.</> : pend.length ? <><Hl tone="warn">{plural(pend.length, 'leave request')}</Hl> waiting.</> : null}
      </Brief>
      {canPay && (
        <MetricRow className="mb-5" metrics={[
          { label: 'Net pay this run', icon: 'wallet', value: moneyCompact(net), sub: plural(run_.length, 'payslip'), delta: prevNet ? ((net - prevNet) / prevNet) * 100 : undefined, goodWhen: 'down', deltaLabel: `vs ${prevPeriod ?? 'last run'}`, to: '/m/payroll/e/payroll' },
          { label: 'Cost to company', icon: 'building', value: moneyCompact(ctc), sub: `Includes ${moneyCompact(ctc - sum(run_, 'gross'))} employer PF and ESI` },
          { label: 'Unpaid days', icon: 'calendar', value: <>{sum(run_, 'lopDays')}<span className="text-[16px] text-mute"> days</span></>, tone: lopCut ? 'amber' : undefined, sub: lopCut ? `${money(lopCut)} cut, from attendance` : 'None this month', to: '/m/payroll/e/attendance' },
          { label: 'Present today', icon: 'usercheck', value: <>{present}<span className="text-[16px] text-mute"> / {todayAtt.length || em.length}</span></>, sub: `${pend.length} leave ${pend.length === 1 ? 'request' : 'requests'} waiting`, to: '/m/payroll/e/leaves' },
          { label: 'Next return due', icon: 'shield', value: next ? next.type : 'None', tone: next?.status === 'Late' ? 'red' : 'green', sub: next ? `${fmtDate(next.dueDate)} · ${moneyCompact(+next.amount)}` : 'Everything is filed', to: '/m/payroll/e/statutory' },
        ]} />
      )}
      <WorkArea aside={<>
        {canPay && <Panel title="Alerts" kicker="Needs you" pad={false}><AlertList alerts={payrollAlerts()} limit={4} /></Panel>}
        <Panel title="Leave to approve" kicker={`${pend.length} pending`} pad={false}>
          {pend.length === 0 ? <Nothing>No pending requests.</Nothing> : (
            <ul className="px-5">
              {pend.slice(0, 4).map((l, i, a) => (
                <li key={l.id} className={`py-3 ${i < a.length - 1 ? 'border-b border-line' : ''}`}>
                  <p className="text-[13.5px] font-medium">{name(l.employee)}</p>
                  <p className="text-[12px] text-mute">{l.type} · {plural(+l.days, 'day')} · {fmtDate(l.from)}</p>
                  {can('leaves', 'edit') && <div className="mt-2 flex gap-1.5"><Mini onClick={() => run('leaves', { ...l, status: 'Approved' }, 'Leave approved', 'approved')}>Approve</Mini><Mini tone="no" onClick={() => run('leaves', { ...l, status: 'Rejected' }, 'Leave rejected', 'rejected')}>Reject</Mini></div>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Recent events={events} />
      </>}>
        {canPay && (
          <Panel title="Before you pay" kicker={`${latestPeriod} run`} action={<span className="text-[12.5px] text-mute">{stage('Draft')} draft · {stage('Processed')} processed · {stage('Paid')} paid</span>}>
            <Stepper steps={['Check', 'Process', 'Pay']} current={cur === 3 ? 2 : cur} done={cur === 3} />
            <ul className="mt-4 space-y-2.5">
              {checks.map((c, i) => <li key={i} className="flex items-start gap-2.5 text-[13.5px]"><Dot color={c.ok ? C.good : C.warn} className="mt-1.5 shrink-0" /><span className={c.ok ? 'text-mute' : 'text-ink'}>{c.text}</span></li>)}
            </ul>
            {canRun && (drafts.length > 0 || processed.length > 0) && (
              <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
                {drafts.length > 0
                  ? <Button variant="primary" onClick={processAll}>Process all {drafts.length} payslips</Button>
                  : <Button variant="primary" onClick={payAll}>Mark all {processed.length} paid</Button>}
                <span className="text-[12.5px] text-mute">{drafts.length > 0 ? 'Unpaid days are taken from attendance as each payslip is processed.' : 'Once the bank transfer has gone, mark the run paid.'}</span>
              </div>
            )}
          </Panel>
        )}
        {canPay && (
          <Panel title="Where the money goes" kicker={latestPeriod}>
            <SegBar format={moneyCompact} parts={[
              { label: 'Net pay', value: net, color: C.good }, { label: 'PF', value: sum(run_, 'pf'), color: '#6b7fb0' },
              { label: 'ESI', value: sum(run_, 'esi'), color: '#6aa4a0' }, { label: 'Prof. tax', value: sum(run_, 'pt'), color: C.warn }, { label: 'TDS', value: sum(run_, 'tds'), color: C.bad },
            ]} />
            <p className="mt-3 text-[12.5px] text-mute">Gross <b className="mono text-ink">{money(sum(run_, 'gross'))}</b> becomes net <b className="mono text-ink">{money(net)}</b>. On top, you pay <b className="mono text-ink">{money(ctc - sum(run_, 'gross'))}</b> as the employer share of PF and ESI.</p>
          </Panel>
        )}
        {canPay && (
          <Panel title="Returns" kicker="PF · ESI · TDS · PT" action={more('/m/payroll/e/statutory', 'All →')} pad={false}>
            <ul className="px-5">
              {filings.slice(0, 4).map((s, i, a) => { const d = daysBetween(today, s.dueDate), cost = (+s.amount || 0) * (LATE_RATE[s.type] ?? 0); return (
                <Row key={s.id} last={i === a.length - 1}>
                  <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{s.type} <span className="font-normal text-faint">· {s.period}</span></p><p className="text-[12px] text-mute">{cost ? `Paying a month late costs about ${money(Math.round(cost))} in interest and damages` : 'Late fees depend on your state'}</p></div>
                  <div className="text-right"><p className="mono text-[12.5px]" style={{ color: d < 0 ? C.bad : d <= 5 ? C.warn : undefined }}>{d < 0 ? `${-d}d late` : d === 0 ? 'today' : `in ${d}d`}</p><p className="mono text-[11.5px] text-faint">{moneyCompact(+s.amount)}</p></div>
                </Row>
              ) })}
              {filings.length === 0 && <Nothing>Everything is filed.</Nothing>}
            </ul>
            {lateCost > 0 && <p className="border-t border-line px-5 py-3 text-[12.5px]" style={{ color: C.bad }}>Late returns are adding about {money(Math.round(lateCost))} a month.</p>}
          </Panel>
        )}
        <Panel title="Attendance" kicker="Last 14 days" action={more('/m/payroll/e/attendance', 'Register →')}>
          <Heat cols={dates.map((d) => d.slice(8))} rows={em.slice(0, 8).map((e) => ({ label: e.name, cells: dates.map((d) => { const a = at.find((x) => x.employee === e.id && x.date === d); return { v: a?.status ?? '', color: colorOf(a?.status), title: `${e.name} · ${d} · ${a?.status ?? 'no entry'}` } }) }))}
            legend={[{ label: 'Present', color: '#5f9a6c' }, { label: 'WFH', color: '#7aa5a0' }, { label: 'Half day', color: '#d1a24a' }, { label: 'Leave', color: '#7a8fbf' }, { label: 'Absent', color: '#c0564a' }]} />
        </Panel>
      </WorkArea>
    </Page>
  )
}

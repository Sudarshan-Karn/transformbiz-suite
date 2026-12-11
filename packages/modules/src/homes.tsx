import { useState, type ReactNode } from 'react'
import {
  useRows, getEntity, refLabel, save, useAuth, permsFor, Link, Badge, Avatar, PageHeader,
  Panel, Brief, Hl, Figure, Spark, Bullet, SegBar, Dumbbell, Stepper, Heat, BarRows, Dot, C,
  money, moneyCompact, fmtDate, daysBetween, todayISO, lastMonths, Modal, Button,
} from '@tb/core'
import { reminderText } from './payments'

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
  return { can, run, toast, user }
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
export function DelegationHome() {
  const ap = useRows('approvals'), tk = useRows('delegations'), { can, run, toast } = useAct()
  const pending = by(ap.filter((r) => r.status === 'Pending'), (r) => +new Date(r.submittedOn))
  const decided = by(ap.filter((r) => r.hoursTaken), (r) => +new Date(r.submittedOn))
  const avg = decided.length ? sum(decided, 'hoursTaken') / decided.length : 0
  const held = sum(pending, 'amount')
  const open = tk.filter((t) => !['Completed', 'Approved', 'Rejected'].includes(t.status))
  const overdue = open.filter((t) => t.timing === 'Overdue')
  const load = new Map<string, { n: number; late: number }>()
  open.forEach((t) => { const x = load.get(t.assignedTo) ?? { n: 0, late: 0 }; x.n++; if (t.timing === 'Overdue') x.late++; load.set(t.assignedTo, x) })
  const loadRows = [...load.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 6)
  const steps = ['L1 Manager', 'L2 Director', 'L3 Owner']
  return (
    <Page title="Decision desk" kicker="Delegation System" toast={toast}>
      <Brief kicker="Today">
        {pending.length ? <><Hl tone="warn">{plural(pending.length, 'request')}</Hl> {pending.length === 1 ? 'is' : 'are'} waiting on a decision{held ? <>, holding up <Hl>{moneyCompact(held)}</Hl></> : null}.</> : <>Nothing is waiting on you.</>}{' '}
        Decisions are taking <Hl tone={avg <= 24 ? 'good' : 'bad'}>{Math.round(avg)} hours</Hl> on average{overdue.length ? <>, and <Hl tone="bad">{plural(overdue.length, 'task')}</Hl> {overdue.length === 1 ? 'is' : 'are'} past due.</> : '.'}
      </Brief>
      <Grid>
        <Stack>
          <Panel title="Waiting for a decision" kicker={`${pending.length} open`} action={more('/m/delegation/e/approvals', 'All approvals →')} pad={false}>
            {pending.length === 0 ? <Nothing>All clear — every request has been decided.</Nothing> : (
              <ul className="px-5">
                {pending.slice(0, 7).map((r, i) => {
                  const age = daysBetween(r.submittedOn, todayISO()), lv = Math.max(0, steps.indexOf(r.level))
                  return (
                    <Row key={r.id} last={i === Math.min(pending.length, 7) - 1}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium">{r.title}</p>
                        <p className="mt-0.5 text-[12.5px] text-mute">{refLabel('employees', r.requestedBy)} · {r.type}{r.amount ? <> · <span className="mono">{money(r.amount)}</span></> : null}</p>
                        <div className="mt-2"><Stepper steps={steps} current={lv} /></div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="mono text-[12.5px]" style={{ color: age > 3 ? C.bad : age > 1 ? C.warn : undefined }}>{age === 0 ? 'today' : `${age}d waiting`}</p>
                        {can('approvals', 'edit') && <div className="mt-2 flex justify-end gap-1.5">
                          <Mini onClick={() => run('approvals', { ...r, status: 'Approved', decidedOn: todayISO(), hoursTaken: age === 0 ? 2 : age * 24 }, `Approved — ${r.title}`, 'approved')}>Approve</Mini>
                          <Mini tone="no" onClick={() => run('approvals', { ...r, status: 'Rejected', decidedOn: todayISO(), hoursTaken: age === 0 ? 2 : age * 24 }, `Rejected — ${r.title}`, 'rejected')}>Reject</Mini>
                        </div>}
                      </div>
                    </Row>
                  )
                })}
              </ul>
            )}
          </Panel>
          <Panel title="Past due" kicker="Delegated tasks" action={more('/m/delegation/e/delegations', 'Task board →')} pad={false}>
            {overdue.length === 0 ? <Nothing>Nothing is overdue.</Nothing> : (
              <ul className="px-5">
                {by(overdue, (t) => +new Date(t.dueDate)).slice(0, 5).map((t, i, a) => (
                  <Row key={t.id} last={i === a.length - 1}>
                    <Avatar name={refLabel('employees', t.assignedTo)} size={28} />
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px]">{t.title}</p><p className="text-[12.5px] text-mute">{refLabel('employees', t.assignedTo)} · {t.department}</p></div>
                    <div className="text-right"><p className="mono text-[12.5px]" style={{ color: C.bad }}>{daysBetween(t.dueDate, todayISO())}d late</p><p className="text-[12px] text-faint">{t.priority}</p></div>
                  </Row>
                ))}
              </ul>
            )}
          </Panel>
        </Stack>
        <Stack>
          <Panel title="Decision speed" kicker="Goal: 24 hours">
            <Figure label="Average turnaround" value={<>{Math.round(avg)}<span className="text-[18px] text-mute"> hrs</span></>} tone={avg <= 24 ? 'green' : 'red'} sub={avg <= 24 ? 'Inside your goal' : `${Math.round(avg - 24)} ${Math.round(avg - 24) === 1 ? 'hr' : 'hrs'} over goal`} />
            <div className="mt-4"><Bullet value={Math.min(avg, 72)} max={72} target={24} color={avg <= 24 ? C.good : C.bad} /></div>
            <div className="mt-4 flex items-end justify-between"><p className="text-[12px] text-faint">Last {decided.length} decisions</p><Spark data={decided.map((r) => +r.hoursTaken)} w={120} /></div>
          </Panel>
          <Panel title="Who is holding work" kicker="Open tasks">
            <BarRows rows={loadRows.map(([id, v]) => ({ label: refLabel('employees', id), value: v.n, color: v.late ? C.warn : undefined, right: <>{v.n}{v.late ? <span style={{ color: C.bad }}> · {v.late} late</span> : null}</> }))} />
          </Panel>
        </Stack>
      </Grid>
    </Page>
  )
}

/* ───────────── KPI ───────────── */
export function KpiHome() {
  const ks = useRows('kpis'), rd = useRows('kpiReadings'), al = useRows('kpiAlerts'), { can, run, toast } = useAct()
  const off = ks.filter((k) => k.status === 'Off Track'), risk = ks.filter((k) => k.status === 'At Risk'), ok = ks.filter((k) => k.status === 'On Track')
  const worst = by(ks, (k) => +k.attainment)[0]
  const series = (id: string) => by(rd.filter((x) => x.kpi === id), (x) => +new Date(x.date)).map((x) => +x.value)
  const cats = [...new Set(ks.map((k) => k.category))]
  const alerts = by(al.filter((a) => a.status !== 'Resolved'), (a) => ['Critical', 'High', 'Medium', 'Low'].indexOf(a.severity))
  const col = (s: string) => s === 'On Track' ? C.good : s === 'At Risk' ? C.warn : C.bad
  const fmt = (k: R, v: number) => (String(k.unit).startsWith('₹') ? `₹${Number(v).toLocaleString('en-IN')}${String(k.unit).slice(1)}` : `${Number(v).toLocaleString('en-IN')}${k.unit ? ' ' + k.unit : ''}`)
  return (
    <Page title="Scorecard" kicker="KPI Metrics & Tracker" toast={toast}>
      <Brief kicker="This period">
        <Hl tone="good">{ok.length} of {ks.length}</Hl> metrics are on track.{' '}
        {off.length ? <><Hl tone="bad">{plural(off.length, 'metric')}</Hl> {off.length === 1 ? 'has' : 'have'} slipped off target{worst ? <>; furthest behind is <Hl>{worst.name}</Hl> at {worst.attainment}% of goal.</> : '.'}</> : 'Nothing has slipped off target.'}
        {risk.length ? <> {risk.length} more {risk.length === 1 ? 'is' : 'are'} drifting.</> : null}
      </Brief>
      <Grid>
        <Stack>
          {cats.map((c) => (
            <Panel key={c} title={c} kicker="Metrics" pad={false}>
              <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Metric</th><th className="hidden sm:table-cell">Trend</th><th className="hidden w-[26%] sm:table-cell">Against target</th><th className="text-right">Actual</th><th>Status</th></tr></thead><tbody>
                {by(ks.filter((k) => k.category === c), (k) => +k.attainment).map((k) => {
                  const up = (+k.actual - +k.previous) * (k.direction === 'Lower' ? -1 : 1) >= 0
                  return (
                    <tr key={k.id}>
                      <td><p className="font-medium">{k.name}</p><p className="text-[12px] text-faint">{refLabel('employees', k.owner)} · {k.frequency}</p></td>
                      <td className="hidden sm:table-cell"><Spark data={series(k.id)} w={84} color={col(k.status)} /></td>
                      <td className="hidden sm:table-cell"><Bullet value={Math.min(+k.attainment, 120)} max={120} target={100} color={col(k.status)} /></td>
                      <td className="num"><span className="mono">{fmt(k, +k.actual)}</span><p className="text-[11.5px] text-faint">goal {fmt(k, +k.target)} · <span style={{ color: up ? C.good : C.bad }}>{up ? '▲' : '▼'}</span></p></td>
                      <td><Badge value={k.status} /></td>
                    </tr>
                  )
                })}
              </tbody></table></div>
            </Panel>
          ))}
        </Stack>
        <Panel title="Alerts" kicker={`${alerts.length} open`} action={more('/m/kpi/e/kpiAlerts', 'All →')} pad={false}>
          {alerts.length === 0 ? <Nothing>No open alerts.</Nothing> : (
            <ul className="px-5">
              {alerts.slice(0, 6).map((a, i, arr) => (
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
      </Grid>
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

/* ───────────── Inventory ───────────── */
export function InventoryHome() {
  const ps = useRows('products'), sl = useRows('stockLevels'), mv = useRows('stockMovements')
  const need = by(ps.filter((p) => p.status !== 'In Stock'), (p) => (+p.stock || 0) / (+p.reorderLevel || 1))
  const out = ps.filter((p) => p.status === 'Out of Stock')
  const expiring = by(sl.filter((s) => s.expiryStatus === 'Expiring' || s.expiryStatus === 'Expired'), (s) => +new Date(s.expiry))
  const cover = (p: R) => {
    const outq = sum(mv.filter((m) => m.product === p.id && m.type === 'Outbound'), 'qty')
    const per = outq / 60
    return per > 0 ? Math.round(p.stock / per) : null
  }
  const locs = ['Mumbai WH', 'Delhi WH', 'Pune Plant'].map((l) => ({ label: l, value: sum(ps.filter((p) => p.location === l), 'stockValue') }))
  return (
    <Page title="Stock room" kicker="Inventory Management System">
      <Brief kicker="On the shelves">
        <Hl tone={need.length ? 'warn' : 'good'}>{plural(need.length, 'item')}</Hl> {need.length === 1 ? 'is' : 'are'} at or below reorder level{out.length ? <>, <Hl tone="bad">{out.length} out of stock</Hl></> : null}.{' '}
        <Hl>{moneyCompact(sum(ps, 'stockValue'))}</Hl> is held in stock{expiring.length ? <>, and <Hl tone="bad">{plural(expiring.length, 'batch', 'batches')}</Hl> {expiring.length === 1 ? 'is' : 'are'} near expiry.</> : '.'}
      </Brief>
      <Grid>
        <Stack>
          <Panel title="Reorder now" kicker="Stock against reorder level" action={more('/m/inventory/e/products', 'All items →')} pad={false}>
            {need.length === 0 ? <Nothing>Everything is above its reorder level.</Nothing> : (
              <ul className="px-5">
                {need.slice(0, 7).map((p, i, a) => { const c = cover(p); return (
                  <Row key={p.id} last={i === a.length - 1}>
                    <div className="w-[38%] min-w-0"><p className="truncate text-[14px] font-medium">{p.name}</p><p className="text-[12px] text-faint">{p.sku} · {p.location}</p></div>
                    <div className="flex-1"><Bullet value={+p.stock} max={(+p.reorderLevel || 1) * 2.5} target={+p.reorderLevel} color={p.status === 'Out of Stock' ? C.bad : C.warn} /></div>
                    <div className="w-[96px] text-right"><p className="mono text-[13px]">{p.stock} <span className="text-faint">/ {p.reorderLevel}</span></p><p className="text-[11.5px] text-faint">{c === null ? 'no recent sales' : c === 0 ? 'no cover' : `~${c}d cover`}</p></div>
                  </Row>
                ) })}
              </ul>
            )}
          </Panel>
          <Panel title="Batches to watch" kicker="Expiry" action={more('/m/inventory/e/stockLevels', 'All batches →')} pad={false}>
            {expiring.length === 0 ? <Nothing>No batches near expiry.</Nothing> : (
              <ul className="px-5">
                {expiring.slice(0, 5).map((s, i, a) => (
                  <Row key={s.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="truncate text-[14px]">{refLabel('products', s.product)}</p><p className="text-[12px] text-faint">{s.batch} · {s.location} · {s.qty} units</p></div>
                    <div className="text-right"><p className="mono text-[12.5px]">{fmtDate(s.expiry)}</p><Badge value={s.expiryStatus} /></div>
                  </Row>
                ))}
              </ul>
            )}
          </Panel>
        </Stack>
        <Stack>
          <Panel title="Value by location" kicker="Where the stock is"><BarRows format={moneyCompact} rows={locs} /></Panel>
          <Panel title="Recent movements" kicker="Last in and out" pad={false}>
            <ul className="px-5">
              {by(mv, (m) => -new Date(m.date)).slice(0, 6).map((m, i, a) => (
                <Row key={m.id} last={i === a.length - 1}>
                  <i className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px]" style={{ background: m.type === 'Inbound' ? '#dcf3e4' : m.type === 'Outbound' ? '#fbe3dc' : '#e6e9f0' }}>{m.type === 'Inbound' ? '↓' : m.type === 'Outbound' ? '↑' : '⇄'}</i>
                  <p className="min-w-0 flex-1 truncate text-[13px]">{refLabel('products', m.product)}</p><span className="mono text-[12.5px]">{m.qty}</span>
                </Row>
              ))}
            </ul>
          </Panel>
        </Stack>
      </Grid>
    </Page>
  )
}

/* ───────────── Procurement ───────────── */
export function ProcurementHome() {
  const bm = useRows('priceBenchmarks'), po = useRows('purchaseOrders'), vs = useRows('vendors')
  const over = by(bm.filter((b) => b.verdict === 'Overpaying'), (b) => -b.potentialSaving)
  const stages = ['Draft', 'Approved', 'Ordered', 'Received', 'Invoiced', 'Paid']
  const live = po.filter((p) => !['Paid', 'Cancelled'].includes(p.status))
  const tier = (t: string) => t === 'Preferred' ? C.good : t === 'Watchlist' ? C.bad : C.warn
  return (
    <Page title="Buying desk" kicker="Purchase & Supplier Management">
      <Brief kicker="This month">
        You are overpaying on <Hl tone="bad">{plural(over.length, 'item')}</Hl> — <Hl>{moneyCompact(sum(over, 'potentialSaving'))}</Hl> a month is on the table.{' '}
        <Hl>{plural(live.length, 'order')}</Hl> worth {moneyCompact(sum(live, 'amount'))} {live.length === 1 ? 'is' : 'are'} in flight.
      </Brief>
      <Grid>
        <Stack>
          <Panel title="What you pay vs the market" kicker="Biggest gaps" action={more('/m/procurement/e/priceBenchmarks', 'All price checks →')}>
            {over.length === 0 ? <Nothing>You are at or below market on every tracked item.</Nothing> : <Dumbbell aLabel="Our price" bLabel="Market price" rows={over.slice(0, 6).map((b) => ({ label: b.item, sub: refLabel('vendors', b.supplier), a: +b.ourPrice, b: +b.marketPrice }))} />}
          </Panel>
          <Panel title="Orders in motion" kicker="Purchase orders" action={more('/m/procurement/e/purchaseOrders', 'Order board →')}>
            <div className="grid grid-cols-3 gap-px bg-line sm:grid-cols-6">
              {stages.map((s) => { const g = po.filter((p) => p.status === s); return (
                <div key={s} className="bg-surface p-3"><p className="kicker">{s}</p><p className="display mt-1 text-[28px] font-semibold leading-none">{g.length}</p><p className="mono mt-1 text-[11.5px] text-faint">{moneyCompact(sum(g, 'amount'))}</p></div>
              ) })}
            </div>
          </Panel>
        </Stack>
        <Panel title="Supplier scorecard" kicker="On-time and quality" action={more('/m/procurement/e/vendors', 'All →')} pad={false}>
          <ul className="px-5">
            {by(vs, (v) => -v.score).slice(0, 8).map((v, i, a) => (
              <Row key={v.id} last={i === a.length - 1}>
                <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-medium">{v.name}</p><p className="text-[12px] text-faint">{v.category} · {v.onTime}% on time</p></div>
                <div className="w-14"><Bullet value={+v.score} max={100} color={tier(v.tier)} h={6} /></div><span className="mono w-8 text-right text-[12.5px]">{Math.round(v.score)}</span>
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
  const { can, run, toast } = useAct()
  const pr = useRows('payroll'), lv = useRows('leaves'), st = useRows('statutory'), at = useRows('attendance'), em = useRows('employees')
  const canPay = can('payroll', 'view')
  const latestPeriod = by(pr, (p) => -new Date(p.payDate))[0]?.period
  const run_ = pr.filter((p) => p.period === latestPeriod)
  const stage = (s: string) => run_.filter((p) => p.status === s).length
  const cur = stage('Draft') === run_.length ? 0 : stage('Paid') === run_.length ? 3 : 1
  const pend = lv.filter((l) => l.status === 'Pending')
  const filings = by(st.filter((s) => s.status !== 'Filed'), (s) => +new Date(s.dueDate))
  const next = filings[0]
  const dates = [...new Set(at.map((a) => a.date))].sort().slice(-14)
  const colorOf = (s?: string) => s === 'Present' ? '#5f9a6c' : s === 'WFH' ? '#7aa5a0' : s === 'Half Day' ? '#d1a24a' : s === 'Leave' ? '#7a8fbf' : s === 'Absent' ? '#c0564a' : '#e6e9f0'
  return (
    <Page title="Payroll run" kicker="HR Payroll Management" toast={toast}>
      <Brief kicker={latestPeriod ?? 'This month'}>
        {canPay && run_.length ? <>The {latestPeriod} run pays <Hl>{plural(run_.length, 'person', 'people')}</Hl> <Hl>{moneyCompact(sum(run_, 'net'))}</Hl> net. </> : null}
        {pend.length ? <><Hl tone="warn">{plural(pend.length, 'leave request')}</Hl> {pend.length === 1 ? 'is' : 'are'} awaiting approval. </> : 'No leave requests are waiting. '}
        {canPay && next ? <>Next filing: <Hl tone={next.status === 'Late' ? 'bad' : 'accent'}>{next.type}</Hl> {next.status === 'Late' ? 'was due' : 'due'} {fmtDate(next.dueDate)}.</> : null}
      </Brief>
      <Grid>
        <Stack>
          {canPay && (
            <Panel title="Run status" kicker={latestPeriod}>
              <Stepper steps={['Draft', 'Processed', 'Paid']} current={cur === 3 ? 2 : cur} done={cur === 3} />
              <p className="mt-3 text-[12.5px] text-mute">{stage('Draft')} draft · {stage('Processed')} processed · {stage('Paid')} paid</p>
              <div className="mt-5"><SegBar format={moneyCompact} parts={[
                { label: 'Net pay', value: sum(run_, 'net'), color: C.good }, { label: 'PF', value: sum(run_, 'pf'), color: '#6b7fb0' },
                { label: 'ESI', value: sum(run_, 'esi'), color: '#6aa4a0' }, { label: 'Prof. tax', value: sum(run_, 'pt'), color: C.warn }, { label: 'TDS', value: sum(run_, 'tds'), color: C.bad },
              ]} /></div>
              <p className="mt-3 text-[12.5px] text-mute">Gross <b className="mono text-ink">{money(sum(run_, 'gross'))}</b> becomes net <b className="mono text-ink">{money(sum(run_, 'net'))}</b> after statutory deductions.</p>
            </Panel>
          )}
          <Panel title="Attendance" kicker="Last 14 days" action={more('/m/payroll/e/attendance', 'Register →')}>
            <Heat cols={dates.map((d) => d.slice(8))} rows={em.slice(0, 8).map((e) => ({ label: e.name, cells: dates.map((d) => { const a = at.find((x) => x.employee === e.id && x.date === d); return { v: a?.status ?? '', color: colorOf(a?.status), title: `${e.name} · ${d} · ${a?.status ?? 'no entry'}` } }) }))}
              legend={[{ label: 'Present', color: '#5f9a6c' }, { label: 'WFH', color: '#7aa5a0' }, { label: 'Half day', color: '#d1a24a' }, { label: 'Leave', color: '#7a8fbf' }, { label: 'Absent', color: '#c0564a' }]} />
          </Panel>
        </Stack>
        <Stack>
          <Panel title="Leave to approve" kicker={`${pend.length} pending`} pad={false}>
            {pend.length === 0 ? <Nothing>No pending requests.</Nothing> : (
              <ul className="px-5">
                {pend.slice(0, 5).map((l, i, a) => (
                  <li key={l.id} className={`py-3 ${i < a.length - 1 ? 'border-b border-line' : ''}`}>
                    <p className="text-[13.5px] font-medium">{refLabel('employees', l.employee)}</p>
                    <p className="text-[12px] text-mute">{l.type} · {l.days}d · {fmtDate(l.from)}</p>
                    {can('leaves', 'edit') && <div className="mt-2 flex gap-1.5"><Mini onClick={() => run('leaves', { ...l, status: 'Approved' }, 'Leave approved', 'approved')}>Approve</Mini><Mini tone="no" onClick={() => run('leaves', { ...l, status: 'Rejected' }, 'Leave rejected', 'rejected')}>Reject</Mini></div>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {canPay && (
            <Panel title="Compliance" kicker="PF · ESI · TDS" action={more('/m/payroll/e/statutory', 'All →')} pad={false}>
              <ul className="px-5">
                {filings.slice(0, 5).map((s, i, a) => { const d = daysBetween(todayISO(), s.dueDate); return (
                  <Row key={s.id} last={i === a.length - 1}>
                    <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{s.type}</p><p className="text-[12px] text-faint">{s.period}</p></div>
                    <div className="text-right"><p className="mono text-[12.5px]" style={{ color: s.status === 'Late' || d < 0 ? C.bad : undefined }}>{d < 0 ? `${-d}d late` : d === 0 ? 'today' : `in ${d}d`}</p><p className="mono text-[11.5px] text-faint">{moneyCompact(s.amount)}</p></div>
                  </Row>
                ) })}
                {filings.length === 0 && <Nothing>Everything is filed.</Nothing>}
              </ul>
            </Panel>
          )}
        </Stack>
      </Grid>
    </Page>
  )
}

/* ───────────── Workflow ───────────── */
export function WorkflowHome() {
  const wf = useRows('workflows'), rn = useRows('runs'), ig = useRows('integrations'), { can, run, toast } = useAct()
  const active = wf.filter((w) => w.status === 'Active')
  const recent = by(rn, (r) => -new Date(r.startedAt))
  const failed = recent.filter((r) => r.status === 'Failed')
  return (
    <Page title="Automation room" kicker="Custom Workflow Automation" toast={toast}>
      <Brief kicker="Running now">
        <Hl>{plural(active.length, 'automation')}</Hl> {active.length === 1 ? 'is' : 'are'} live, giving your team back <Hl tone="good">{sum(active, 'hoursSaved')} hours</Hl> a month.{' '}
        {failed.length ? <><Hl tone="bad">{plural(failed.length, 'run')}</Hl> failed recently and {failed.length === 1 ? 'needs' : 'need'} a look.</> : 'No recent failures.'}
      </Brief>
      <Grid>
        <Stack>
          <Panel title="Your automations" kicker="Library" action={<span className="flex gap-4">{more('/m/workflow/p/builder', 'Open builder →')}{more('/m/workflow/e/workflows', 'Manage →')}</span>} pad={false}>
            <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Automation</th><th className="hidden 2xl:table-cell">When this happens</th><th className="w-[24%]">Success</th><th className="text-right">Saves</th><th>Status</th></tr></thead><tbody>
              {by(wf, (w) => -w.hoursSaved).map((w) => (
                <tr key={w.id}><td><p className="font-medium">{w.name}</p><p className="text-[11.5px] text-faint 2xl:hidden">{w.trigger}</p></td><td className="hidden text-mute 2xl:table-cell">{w.trigger}</td>
                  <td><div className="flex items-center gap-2"><div className="flex-1"><Bullet value={+w.successRate} max={100} color={+w.successRate >= 95 ? C.good : C.warn} h={6} /></div><span className="mono text-[12px]">{w.successRate}%</span></div></td>
                  <td className="num">{w.hoursSaved} hrs</td><td><Badge value={w.status} /></td></tr>
              ))}
            </tbody></table></div>
          </Panel>
          <Panel title="Connected apps" kicker="Integrations" action={more('/m/workflow/e/integrations', 'Manage →')}>
            <div className="flex flex-wrap gap-2">{ig.map((g) => <span key={g.id} className="flex items-center gap-2 rounded-md border border-line2 bg-surface px-3 py-1.5 text-[13px]"><Dot color={g.status === 'Connected' ? C.good : C.mute} />{g.name}<span className="text-faint">· {g.category}</span></span>)}</div>
          </Panel>
        </Stack>
        <Panel title="Recent runs" kicker="Latest first" action={more('/m/workflow/e/runs', 'History →')} pad={false}>
          <ul className="px-5">
            {recent.slice(0, 8).map((r, i, a) => (
              <Row key={r.id} last={i === a.length - 1}>
                <Dot color={r.status === 'Success' ? C.good : r.status === 'Failed' ? C.bad : C.warn} />
                <div className="min-w-0 flex-1"><p className="truncate text-[13px]">{refLabel('workflows', r.workflow)}</p><p className="truncate text-[11.5px] text-faint">{r.detail || r.status} · {fmtDate(r.startedAt)}</p></div>
                {r.status === 'Failed' && can('runs', 'create') && <Mini onClick={() => run('runs', { workflow: r.workflow, startedAt: todayISO(), status: 'Success', durationSec: 4, detail: 'Retried manually' }, 'Retried — run succeeded')}>Retry</Mini>}
              </Row>
            ))}
          </ul>
        </Panel>
      </Grid>
    </Page>
  )
}

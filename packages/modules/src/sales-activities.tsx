// Activities: every call, meeting and task on a deal, by day. Marking the last step on a deal done
// asks for the next one, so no open deal is left without a plan.
import { useState } from 'react'
import { useRows, getRows, refLabel, Link, PageHeader, Panel, Button, WorkArea, BarRows, C, moneyCompact, daysBetween, todayISO } from '@tb/core'
import { SALES_REPS, isOpen, addDays } from './sales-playbook'
import { useSales, DealDrawer, StepModal, stepsOf, dueLabel, typeMark, firstName, plural, Mini, Nothing, Item, type R } from './sales-ui'

const DAY = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short' })
const DATE = (iso: string) => new Date(iso + 'T12:00:00').getDate()

export function SalesActivities() {
  const fu = useRows('followUps'), ls = useRows('leads'), rules = useRows('salesRules')
  const { can, put, say, toast } = useSales()
  const [owner, setOwner] = useState(''), [day, setDay] = useState<string | null>(null), [type, setType] = useState('')
  const [plan, setPlan] = useState<{ lead: R; note?: string } | null>(null), [pick, setPick] = useState(false), [deal, setDeal] = useState<string | null>(null)
  const today = todayISO(), week = Array.from({ length: 7 }, (_, i) => addDays(i)), weekEnd = week[6]
  const lead = (id: string) => ls.find((l) => l.id === id)
  const mine = fu.filter((f) => f.status !== 'Done' && (!owner || f.assignee === owner) && (!type || f.type === type))
  const shown = day === 'late' ? mine.filter((f) => f.dueDate < today) : day ? mine.filter((f) => f.dueDate === day) : mine
  const groups: [string, R[]][] = [
    ['Overdue', shown.filter((f) => f.dueDate < today)], ['Today', shown.filter((f) => f.dueDate === today)], ['Tomorrow', shown.filter((f) => f.dueDate === week[1])],
    ['Later this week', shown.filter((f) => f.dueDate > week[1] && f.dueDate <= weekEnd)], ['Next week and later', shown.filter((f) => f.dueDate > weekEnd)],
  ]
  const late = mine.filter((f) => f.dueDate < today)
  const weekAgo = addDays(-6)
  const doneWeek = fu.filter((f) => f.status === 'Done' && f.doneOn && f.doneOn >= weekAgo && f.doneOn <= today)
  const reps = Array.from(new Set([...SALES_REPS, ...fu.map((f) => f.assignee)].filter(Boolean)))
  const auto = fu.filter((f) => f.auto === 'Yes')
  const bare = ls.filter(isOpen).filter((l) => stepsOf(l.id, fu).length === 0)

  const done = (f: R) => {
    put('followUps', { ...f, status: 'Done', doneOn: today })
    const l = lead(f.lead)
    if (l && isOpen(l) && stepsOf(l.id, getRows('followUps')).length === 0) setPlan({ lead: l, note: `Done. ${l.name} now has no next step, so plan one while it is fresh.` })
    else say('Marked done')
  }
  const later = (f: R) => { put('followUps', { ...f, dueDate: addDays(1, f.dueDate < today ? today : f.dueDate) }); say(`Moved to ${dueLabel(addDays(1, f.dueDate < today ? today : f.dueDate))}`) }

  return (
    <div className="fade-in">
      <PageHeader kicker="Sales Workflow Automation" title="Activities"
        subtitle={`${plural(mine.length, 'open activity', 'open activities')}${late.length ? `, ${late.length} overdue` : ''}. Mark one done and you are asked for the next step, so no deal goes quiet.`}
        actions={<>
          <select className="input !w-auto" value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Assignee">
            <option value="">Everyone</option>{reps.map((o) => <option key={o} value={o}>{refLabel('employees', o)}</option>)}
          </select>
          <select className="input !w-auto" value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
            <option value="">All types</option>{['Call', 'Meeting', 'WhatsApp', 'Email', 'Site Visit', 'Task'].map((t) => <option key={t}>{t}</option>)}
          </select>
          {can('followUps', 'create') && <Button variant="primary" icon="calendar" onClick={() => setPick(true)}>Schedule activity</Button>}
        </>} />

      <div className="mb-5 grid grid-cols-4 gap-2 sm:grid-cols-8">
        <button onClick={() => setDay(day === 'late' ? null : 'late')} className={`card px-2 py-2.5 text-center transition ${day === 'late' ? 'ring-2 ring-red-700' : ''}`}>
          <p className="kicker" style={{ color: C.bad }}>Overdue</p><p className="mono mt-1 text-[22px] font-semibold" style={{ color: late.length ? C.bad : undefined }}>{late.length}</p>
        </button>
        {week.map((d) => {
          const n = mine.filter((f) => f.dueDate === d).length
          return (
            <button key={d} onClick={() => setDay(day === d ? null : d)} className={`card px-2 py-2.5 text-center transition hover:border-accent ${day === d ? 'ring-2 ring-[var(--accent)]' : ''}`}>
              <p className="kicker">{d === today ? 'Today' : DAY(d)}</p>
              <p className="text-[11px] text-faint">{DATE(d)}</p>
              <p className="mono text-[20px] font-semibold leading-tight">{n}</p>
            </button>
          )
        })}
      </div>

      <WorkArea aside={<>
        <Panel title="Done in the last 7 days" kicker="By person">
          {(() => {
            const rows = reps.map((o) => ({ o, n: doneWeek.filter((f) => f.assignee === o).length, lateN: fu.filter((f) => f.assignee === o && f.status === 'Overdue').length })).filter((x) => x.n || x.lateN).sort((a, b) => b.n - a.n).slice(0, 6)
            return rows.length ? <BarRows rows={rows.map(({ o, n, lateN }) => ({ label: refLabel('employees', o), value: n, right: <>{n} done{lateN ? <span style={{ color: C.bad }}> · {lateN} late</span> : null}</> }))} /> : <Nothing>Nothing marked done this week yet.</Nothing>
          })()}
        </Panel>
        <Panel title="Stage automations" kicker={`${auto.length} steps booked for you`} action={<Link to="/m/sales/e/salesRules" className="text-accent-ink underline-offset-2 hover:underline">Edit →</Link>} pad={false}>
          <ul className="px-5">
            {rules.slice().sort((a, b) => (+a.order || 0) - (+b.order || 0)).map((r, i, a) => (
              <Item key={r.id} last={i === a.length - 1}>
                <div className="min-w-0 flex-1"><p className="text-[12.5px] text-mute">Enters {r.stage}</p><p className="truncate text-[13px]">{typeMark(r.type)} {r.step} <span className="text-faint">· {+r.days ? `+${r.days}d` : 'same day'}</span></p></div>
                {can('salesRules') ? <Mini tone={r.active === 'On' ? undefined : 'no'} onClick={() => { put('salesRules', { ...r, active: r.active === 'On' ? 'Off' : 'On' }); say(`Automation for ${r.stage} switched ${r.active === 'On' ? 'off' : 'on'}`) }}>{r.active === 'On' ? 'On' : 'Off'}</Mini> : <span className="text-[12px] text-mute">{r.active}</span>}
              </Item>
            ))}
          </ul>
        </Panel>
        {bare.length > 0 && (
          <Panel title="Deals with no next step" kicker={moneyCompact(bare.reduce((a, l) => a + (+l.value || 0), 0))} pad={false}>
            <ul className="px-5">
              {bare.slice(0, 5).map((l, i, a) => (
                <Item key={l.id} last={i === a.length - 1}>
                  <div className="min-w-0 flex-1"><button onClick={() => setDeal(l.id)} className="truncate text-left text-[13.5px] font-medium hover:underline">{l.name}</button><p className="text-[12px] text-mute">{l.stage} · {firstName(l.owner)}</p></div>
                  {can('followUps', 'create') && <Mini onClick={() => setPlan({ lead: l })}>Plan</Mini>}
                </Item>
              ))}
            </ul>
          </Panel>
        )}
      </>}>
        <div className="card overflow-hidden">
          {groups.every(([, g]) => g.length === 0) ? <Nothing>{day ? 'Nothing on this day.' : 'No open activities. Nice.'}</Nothing> : groups.filter(([, g]) => g.length).map(([label, g]) => (
            <section key={label}>
              <p className="kicker border-b border-line bg-paper px-5 py-2" style={{ color: label === 'Overdue' ? C.bad : undefined }}>{label} · {g.length}</p>
              <ul className="px-5">
                {g.sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate))).map((f, i, a) => {
                  const l = lead(f.lead), d = daysBetween(f.dueDate, today)
                  return (
                    <Item key={f.id} last={i === a.length - 1}>
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-paper2 text-[14px]" title={f.type}>{typeMark(f.type)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px]">{f.title}</p>
                        <p className="truncate text-[12.5px] text-mute">
                          {l ? <button onClick={() => setDeal(l.id)} className="font-medium text-ink hover:underline">{l.name}</button> : '—'}
                          {l ? ` · ${l.stage} · ${moneyCompact(+l.value)}` : ''} · {firstName(f.assignee)}
                          {f.auto === 'Yes' ? ' · auto' : ''}
                          {d > 0 ? <span style={{ color: C.bad }}> · {d}d late</span> : null}
                        </p>
                      </div>
                      {can('followUps') && <><Mini onClick={() => later(f)} title="Move to the next day">+1 day</Mini><Mini tone="go" onClick={() => done(f)}>Done</Mini></>}
                    </Item>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      </WorkArea>

      <DealDrawer id={deal} onClose={() => setDeal(null)} />
      {plan && <StepModal lead={plan.lead} note={plan.note} onClose={() => setPlan(null)} onDone={say} />}
      {pick && <PickDeal deals={ls.filter(isOpen)} onClose={() => setPick(false)} onPick={(l) => { setPick(false); setPlan({ lead: l }) }} />}
      {toast}
    </div>
  )
}

function PickDeal({ deals, onClose, onPick }: { deals: R[]; onClose: () => void; onPick: (l: R) => void }) {
  const [q, setQ] = useState('')
  const list = deals.filter((l) => !q || l.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => (+b.value || 0) - (+a.value || 0)).slice(0, 8)
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Pick a deal">
      <div className="absolute inset-0 bg-[#0f1a33]/50" onClick={onClose} />
      <div className="fade-in relative w-full max-w-md rounded-lg border border-line2 bg-surface p-5 shadow-2xl">
        <h3 className="display text-xl font-semibold">Which deal is it for?</h3>
        <input className="input mt-3" placeholder="Type a company name…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Deal" />
        <ul className="mt-2 max-h-72 overflow-y-auto">
          {list.map((l) => <li key={l.id}><button onClick={() => onPick(l)} className="flex w-full items-center justify-between rounded px-2 py-2 text-left text-[13.5px] hover:bg-paper"><span>{l.name} <span className="text-mute">· {l.stage}</span></span><span className="mono text-mute">{moneyCompact(+l.value)}</span></button></li>)}
          {list.length === 0 && <li className="py-4 text-center text-[13px] text-mute">No open deal matches.</li>}
        </ul>
        <div className="mt-3 flex justify-end"><Button onClick={onClose}>Cancel</Button></div>
      </div>
    </div>
  )
}

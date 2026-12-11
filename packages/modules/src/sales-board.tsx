// The deal board: every open deal by stage, with stage totals, each deal's next step and how long it
// has been quiet. Drag a card to move it; drop on Won or Lost to close it.
import { useState, type DragEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useRows, refLabel, PageHeader, Button, Modal, C, moneyCompact, fmtDate, daysBetween, todayISO } from '@tb/core'
import { OPEN_STAGES, PROB, SALES_REPS, isOpen, weighted, addDays } from './sales-playbook'
import { useSales, DealDrawer, LostModal, StepModal, stepsOf, dueLabel, dueTone, typeMark, firstName, sum, plural, Avatar, type R } from './sales-ui'

const SOURCES = ['Website', 'Referral', 'IndiaMART', 'Trade Show', 'Cold Call', 'WhatsApp', 'Existing customer']

export function DealBoard() {
  const ls = useRows('leads'), fu = useRows('followUps')
  const { can, put, say, move, toast } = useSales()
  const [params, setParams] = useSearchParams()
  const [owner, setOwner] = useState(''), [q, setQ] = useState('')
  const [drag, setDrag] = useState<string | null>(null), [over, setOver] = useState<string | null>(null)
  const [lost, setLost] = useState<R | null>(null), [plan, setPlan] = useState<R | null>(null), [adding, setAdding] = useState(false)
  const today = todayISO(), openId = params.get('deal')
  const open = ls.filter(isOpen).filter((l) => (!owner || l.owner === owner) && (!q || `${l.name} ${l.contact ?? ''}`.toLowerCase().includes(q.toLowerCase())))
  const noStep = open.filter((l) => stepsOf(l.id, fu).length === 0)
  const rotting = open.filter((l) => l.risk === 'High')
  const canMove = can('leads')
  const owners = Array.from(new Set([...SALES_REPS, ...ls.filter(isOpen).map((l) => l.owner)].filter(Boolean)))
  const show = (id: string | null) => { const p = new URLSearchParams(params); if (id) p.set('deal', id); else p.delete('deal'); setParams(p, { replace: true }) }
  const dropOn = (stage: string) => {
    const l = ls.find((x) => x.id === drag); setDrag(null); setOver(null)
    if (!l || !canMove) return
    if (stage === 'Lost') setLost(l)
    else if (l.stage !== stage) move(l, stage)
  }
  const zone = (stage: string) => ({
    onDragOver: (e: DragEvent) => { if (canMove) { e.preventDefault(); setOver(stage) } },
    onDragLeave: () => setOver((o) => (o === stage ? null : o)),
    onDrop: (e: DragEvent) => { e.preventDefault(); dropOn(stage) },
  })

  return (
    <div className="fade-in">
      <PageHeader kicker="Sales Workflow Automation" title="Deal board"
        subtitle={`${plural(open.length, 'open deal')} worth ${moneyCompact(sum(open, 'value'))}, ${moneyCompact(open.reduce((a, l) => a + weighted(l), 0))} weighted. Drag a card to move it; every move books the next step for the owner.`}
        actions={<>
          <input className="input !w-44" placeholder="Find a deal…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a deal" />
          <select className="input !w-auto" value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Owner">
            <option value="">Everyone's deals</option>{owners.map((o) => <option key={o} value={o}>{refLabel('employees', o)}</option>)}
          </select>
          {can('leads', 'create') && <Button variant="primary" icon="target" onClick={() => setAdding(true)}>New deal</Button>}
        </>} />

      {(noStep.length > 0 || rotting.length > 0) && (
        <div className="mb-4 flex flex-wrap gap-2 text-[13px]">
          {noStep.length > 0 && <span className="rounded-full border px-3 py-1" style={{ borderColor: C.warn, color: C.warn }}>{plural(noStep.length, 'deal')} with no next step · {moneyCompact(sum(noStep, 'value'))}</span>}
          {rotting.length > 0 && <span className="rounded-full border px-3 py-1" style={{ borderColor: C.bad, color: C.bad }}>{plural(rotting.length, 'deal')} quiet for 14+ days · {moneyCompact(sum(rotting, 'value'))}</span>}
        </div>
      )}

      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
        {OPEN_STAGES.map((stage) => {
          const col = open.filter((l) => l.stage === stage).sort((a, b) => (+b.value || 0) - (+a.value || 0))
          return (
            <section key={stage} {...zone(stage)} aria-label={stage}
              className={`flex w-[264px] shrink-0 flex-col rounded-lg border bg-paper2/60 transition ${over === stage ? 'border-accent bg-accent-soft' : 'border-line'}`}>
              <header className="border-b border-line px-3 pb-2 pt-2.5">
                <div className="flex items-center justify-between"><p className="text-[13.5px] font-semibold">{stage}</p><span className="mono text-[11.5px] text-faint">{PROB[stage]}% · {col.length}</span></div>
                <p className="mono mt-0.5 text-[12.5px]"><span className="font-semibold">{moneyCompact(sum(col, 'value'))}</span> <span className="text-mute">· {moneyCompact(col.reduce((a, l) => a + weighted(l), 0))} likely</span></p>
              </header>
              <div className="flex min-h-32 flex-1 flex-col gap-2 p-2">
                {col.map((l) => {
                  const st = stepsOf(l.id, fu)[0], idle = l.lastActivity ? daysBetween(l.lastActivity, today) : 0
                  const edge = l.risk === 'High' ? C.bad : l.risk === 'Medium' ? C.warn : 'transparent'
                  const late = l.expectedClose && l.expectedClose < today
                  return (
                    <article key={l.id} draggable={canMove} onDragStart={(e) => { e.dataTransfer.setData('text', l.id); setDrag(l.id) }} onDragEnd={() => { setDrag(null); setOver(null) }}
                      onClick={() => show(l.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && show(l.id)} data-card
                      className={`cursor-pointer rounded-md border border-line bg-surface p-2.5 shadow-sm transition hover:border-accent ${drag === l.id ? 'opacity-40' : ''}`}
                      style={{ boxShadow: `inset 3px 0 0 ${edge}` }}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 text-[13.5px] font-medium leading-snug">{l.name}</p>
                        <span className="mono shrink-0 text-[13px] font-semibold">{moneyCompact(+l.value)}</span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-mute">
                        <Avatar name={refLabel('employees', l.owner) || '?'} size={16} />{firstName(l.owner)}
                        <span>·</span><span style={{ color: late ? C.bad : undefined }}>{late ? 'close date passed' : `close ${fmtDate(l.expectedClose)}`}</span>
                      </div>
                      {st ? (
                        <p className="mt-2 flex items-center gap-1.5 truncate rounded bg-paper px-2 py-1 text-[12px]"><span>{typeMark(st.type)}</span><span className="min-w-0 truncate">{st.title}</span><span className="ml-auto shrink-0 font-medium" style={{ color: dueTone(st.dueDate) }}>{dueLabel(st.dueDate)}</span></p>
                      ) : (
                        <button data-action onClick={(e) => { e.stopPropagation(); if (can('followUps', 'create')) setPlan(l) }} className="mt-2 w-full rounded border border-dashed px-2 py-1 text-left text-[12px] font-medium hover:bg-paper" style={{ borderColor: C.warn, color: C.warn }}>No next step · plan one</button>
                      )}
                      {idle > 7 && <p className="mt-1.5 text-[11px]" style={{ color: edge }}>Quiet for {idle} days</p>}
                    </article>
                  )
                })}
                {col.length === 0 && <p className="py-6 text-center text-[12px] text-faint">Drop a deal here</p>}
              </div>
            </section>
          )
        })}
      </div>

      <div className={`sticky bottom-3 z-30 mt-2 grid grid-cols-2 gap-3 transition ${drag ? 'opacity-100' : 'pointer-events-none opacity-0'}`} aria-hidden={!drag}>
        {(['Won', 'Lost'] as const).map((s) => (
          <div key={s} {...zone(s)} className="rounded-lg border-2 border-dashed py-5 text-center text-[14px] font-semibold"
            style={{ borderColor: s === 'Won' ? C.good : C.bad, color: s === 'Won' ? C.good : C.bad, background: over === s ? (s === 'Won' ? '#e8f5ec' : '#fbeaea') : '#ffffffee' }}>
            Drop here: {s}
          </div>
        ))}
      </div>

      <DealDrawer id={openId} onClose={() => show(null)} />
      {lost && <LostModal lead={lost} onClose={() => setLost(null)} onDone={say} />}
      {plan && <StepModal lead={plan} onClose={() => setPlan(null)} onDone={say} />}
      {adding && <NewDeal onClose={() => setAdding(false)} onSave={(row) => { const r = put('leads', row); setAdding(false); if (r) say(`${r.name} added at ${r.stage}. First step booked for ${firstName(r.owner)}.`) }} />}
      {toast}
    </div>
  )
}

function NewDeal({ onClose, onSave }: { onClose: () => void; onSave: (row: R) => void }) {
  const [v, setV] = useState<R>({ name: '', contact: '', phone: '', value: '', stage: 'New', owner: SALES_REPS[0], source: 'Website', expectedClose: addDays(30) })
  const [err, setErr] = useState('')
  const go = () => {
    if (!String(v.name).trim()) return setErr('Add the company name')
    if (!(+v.value > 0)) return setErr('Add the deal value in rupees')
    onSave({ ...v, name: String(v.name).trim(), value: +v.value, lastActivity: todayISO() })
  }
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value })
  return (
    <Modal open onClose={onClose} title="New deal" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={go}>Add deal</Button></>}>
      <div className="grid grid-cols-2 gap-3 text-ink">
        <label className="col-span-2 block"><span className="kicker">Company</span><input className="input mt-1" value={v.name} onChange={set('name')} autoFocus aria-label="Company" /></label>
        <label className="block"><span className="kicker">Contact</span><input className="input mt-1" value={v.contact} onChange={set('contact')} aria-label="Contact" /></label>
        <label className="block"><span className="kicker">Phone</span><input className="input mt-1" value={v.phone} onChange={set('phone')} inputMode="tel" aria-label="Phone" /></label>
        <label className="block"><span className="kicker">Value (₹)</span><input className="input mt-1" value={v.value} onChange={set('value')} inputMode="numeric" aria-label="Value" /></label>
        <label className="block"><span className="kicker">Expected close</span><input type="date" className="input mt-1" value={v.expectedClose} onChange={set('expectedClose')} aria-label="Expected close" /></label>
        <label className="block"><span className="kicker">Stage</span><select className="input mt-1" value={v.stage} onChange={set('stage')} aria-label="Stage">{OPEN_STAGES.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="block"><span className="kicker">Source</span><select className="input mt-1" value={v.source} onChange={set('source')} aria-label="Source">{SOURCES.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="col-span-2 block"><span className="kicker">Owner</span><select className="input mt-1" value={v.owner} onChange={set('owner')} aria-label="Owner">{SALES_REPS.map((o) => <option key={o} value={o}>{refLabel('employees', o)}</option>)}</select></label>
      </div>
      {err && <p className="mt-3 text-[13px]" style={{ color: C.bad }}>{err}</p>}
    </Modal>
  )
}

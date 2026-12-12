import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useRows, getEntity, refLabel, save, useAuth, permsFor, Link, Stepper, Button, PageHeader, money, fmtDate, waLink, mailLink } from '@tb/core'
import { approveStep, rejectStep, sendBackStep, chainOf, deciderFor, stepHours, slaOf, cosignStep, cosignRejectStep, headOf, waitingOn } from './delegation'

type R = Record<string, any>

/** The address of the one-request decision screen for a request. */
export const decideUrl = (id: string) => `${typeof window === 'undefined' ? '' : window.location.origin}/m/delegation/p/decide?r=${encodeURIComponent(id)}`

/** The message an approver gets: what is asked, how much, and the link that opens the decision screen. */
export function decideMessage(r: R, emps: R[]) {
  const d = deciderFor(r.level), who = (d?.actingName || '').split(' ')[0] || 'there'
  const emp = emps.find((x) => x.id === d?.acting)
  const text = `Hi ${who}, ${refLabel('employees', r.requestedBy)} needs your approval: "${r.title}"${+r.amount ? ` for ${money(+r.amount)}` : ''}. You can approve, send it back or reject it here, in one tap: ${decideUrl(r.id)}`
  return { text, to: d?.actingName || r.level.slice(3), wa: waLink(emp?.phone, text), mail: mailLink(emp?.email, `Approval needed: ${r.title}`, text) }
}

/** How many decisions a person made in the last 30 days, read from the request histories ("L2 Director approved by Priya Nair, ..."). */
function decidedBy(ap: R[], name: string) {
  const since = new Date(); since.setDate(since.getDate() - 30); const from = since.toISOString().slice(0, 10)
  let n = 0
  ap.forEach((r) => String(r.trail ?? '').split('\n').forEach((l) => { if (l.slice(0, 10) >= from && / (approved|rejected|sent back|agreed)/.test(l) && (l.includes(`by ${name}`) || l.includes(`(${name})`))) n++ }))
  return n
}

/** Everyone who has something to decide today, with their list as a WhatsApp message: approvers at each level (or their cover) and the heads of departments that also agree. */
export function morningLists(ap: R[], emps: R[]) {
  const pending = ap.filter((r) => r.status === 'Pending')
  const lists = new Map<string, R[]>()
  const add = (id: string | undefined, r: R) => { if (!id) return; lists.set(id, [...(lists.get(id) ?? []), r]) }
  pending.forEach((r) => {
    if (r.chainDone !== 'Yes') add(deciderFor(r.level)?.acting, r)
    if (r.cosignBy && r.cosignStatus !== 'Agreed') add(headOf(r.cosignBy)?.id as string | undefined, r)
  })
  return [...lists.entries()].map(([id, rows]) => {
    const emp = emps.find((e) => e.id === id), name = String(emp?.name ?? 'there')
    const sorted = [...rows].sort((a, b) => stepHours(b) - stepHours(a))
    const lines = sorted.map((r, i) => `${i + 1}. ${r.title}${+r.amount ? `, ${money(+r.amount)}` : ''}${stepHours(r) >= slaOf(r) ? ' (past its time limit)' : ''}\n${decideUrl(r.id)}`)
    const text = `Good morning ${name.split(' ')[0]}, ${rows.length === 1 ? '1 request is' : `${rows.length} requests are`} waiting on you:\n\n${lines.join('\n\n')}\n\nEach link opens the request; approve, send back or reject in one tap.`
    return { id, name, count: rows.length, late: sorted.filter((r) => stepHours(r) >= slaOf(r)).length, held: rows.reduce((a, r) => a + (+r.amount || 0), 0), oldest: Math.max(0, ...rows.map((r) => stepHours(r))), decided: decidedBy(ap, name), wa: waLink(emp?.phone, text), mail: mailLink(emp?.email, `${rows.length} approvals waiting on you`, text) }
  }).sort((a, b) => b.count - a.count)
}

/** One request at a time, sized for a phone: the screen an approver lands on from a WhatsApp or email link. */
export function DecidePage() {
  const [params, setParams] = useSearchParams()
  const { user } = useAuth()
  const ap = useRows('approvals')
  const emps = useRows('employees')
  const [ask, setAsk] = useState(''), [why, setWhy] = useState(''), [mode, setMode] = useState<'' | 'back' | 'reject'>(''), [done, setDone] = useState('')
  const e = getEntity('approvals'), canDecide = !!e && !!user && permsFor(e, user.role).includes('edit')
  const queue = [...ap.filter((r) => r.status === 'Pending')].sort((a, b) => stepHours(b) - stepHours(a))
  const wanted = params.get('r')
  const asked = wanted ? ap.find((r) => r.id === wanted) : undefined
  const r = asked && asked.status === 'Pending' ? asked : queue[0]
  const pos = r ? queue.findIndex((x) => x.id === r.id) : -1
  const go = (id?: string) => { setMode(''); setAsk(''); setWhy(''); setParams(id ? { r: id } : {}) }
  const next = () => queue.find((x) => x.id !== r?.id)
  const act = (patch: R, msg: string, verb: string) => { if (!e || !user || !r) return; save(e, { ...r, ...patch }, user.name, verb); setDone(msg); const n = next(); go(n?.id) }

  const d = r ? deciderFor(r.level) : null
  const chain = r ? chainOf(r) : [], lv = r ? Math.max(0, chain.indexOf(r.level)) : 0
  const hrs = r ? stepHours(r) : 0, late = r ? hrs >= slaOf(r) : false
  const asker = r ? refLabel('employees', r.requestedBy) : ''
  const share = r ? decideMessage(r, emps) : null

  return (
    <div className="mx-auto max-w-[440px]">
      <PageHeader kicker="Delegation System" title="Decide on your phone" />
      {done && <p role="status" className="mb-3 border border-line bg-surface px-4 py-2.5 text-[13px]">{done}</p>}
      {asked && asked.status !== 'Pending' && !done && (
        <p className="mb-3 border border-line bg-surface px-4 py-2.5 text-[13px] text-mute">{asked.title} is already {String(asked.status).toLowerCase()}{asked.decidedOn ? ` (${fmtDate(asked.decidedOn)})` : ''}. {queue.length ? 'Here is the next one waiting.' : ''}</p>
      )}
      {wanted && !asked && <p className="mb-3 border border-line bg-surface px-4 py-2.5 text-[13px] text-mute">That request isn't on this device. Here is what is waiting here.</p>}
      {!r ? (
        <div className="card p-8 text-center"><p className="display text-[22px] font-semibold">Nothing to decide</p><p className="mt-2 text-[13.5px] text-mute">Every request has an answer. <Link to="/m/delegation" className="underline">Back to the decision desk</Link></p></div>
      ) : (
        <section className="card p-5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="kicker">{r.type} · {pos + 1} of {queue.length}</p>
            <p className="mono text-[12px]" style={{ color: late ? 'var(--bad, #b42318)' : undefined }}>{hrs < 24 ? 'today' : `${Math.round(hrs / 24)}d with ${r.level.slice(3)}`}{late ? ' · past the limit' : ''}</p>
          </div>
          <h2 className="display mt-2 text-[24px] font-semibold leading-tight">{r.title}</h2>
          {+r.amount ? <p className="display mt-1 text-[30px] font-semibold">{money(+r.amount)}</p> : null}
          <p className="mt-1 text-[13.5px] text-mute">Asked by {asker} on {fmtDate(r.submittedOn)}</p>
          {r.reason ? <p className="mt-2 text-[13.5px]">{r.reason}</p> : null}
          {r.answers ? <dl className="mt-3 space-y-1 border-l-2 border-line2 pl-3 text-[13px]">{String(r.answers).split('\n').filter(Boolean).map((l: string, i: number) => { const k = l.indexOf(':'); return <div key={i}>{k > 0 ? <><dt className="inline text-mute">{l.slice(0, k)}: </dt><dd className="inline">{l.slice(k + 1).trim()}</dd></> : <dd>{l}</dd>}</div> })}</dl> : null}
          {/^https:\/\//.test(String(r.attachment ?? '')) ? <a href={r.attachment} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[13px] underline">Open the attached bill or quote</a> : null}
          <div className="mt-4"><Stepper steps={chain.map((x) => x.slice(3))} current={lv} /></div>
          {r.chainDone !== 'Yes' && <p className="mt-3 text-[13px]">With <b>{d?.actingName || r.level.slice(3)}</b>{d?.away ? <span className="text-mute">, covering for {d.holderName} until {fmtDate(d.until)}</span> : null}{lv < chain.length - 1 ? <span className="text-mute">. After that it goes to the {chain[lv + 1].slice(3).toLowerCase()}.</span> : <span className="text-mute">. This is the last sign-off.</span>}</p>}
          {r.cosignBy ? <p className="mt-2 text-[13px]"><b>{r.cosignBy}</b> <span className="text-mute">({String(headOf(r.cosignBy)?.name ?? 'department head')}) also agrees, at the same time: </span><span style={{ color: r.cosignStatus === 'Agreed' ? 'var(--good, #067647)' : undefined }}>{r.cosignStatus === 'Agreed' ? 'agreed' : 'not yet'}</span></p> : null}
          {r.chainDone === 'Yes' ? <p className="mt-2 text-[13px] text-mute">The approval chain has signed off. Waiting on {waitingOn(r)}.</p> : null}
          {r.trail && <details className="mt-3 text-[12.5px] text-mute"><summary className="cursor-pointer">History ({String(r.trail).split('\n').length} steps)</summary><ul className="mt-2 space-y-1">{String(r.trail).split('\n').map((l: string, i: number) => <li key={i}>{l}</li>)}</ul></details>}

          {canDecide ? (
            mode === 'back' ? (
              <div className="mt-5 space-y-2">
                <label className="block text-[13px] font-medium" htmlFor="ask">What do you need from {asker.split(' ')[0]}?</label>
                <input id="ask" value={ask} onChange={(x) => setAsk(x.target.value)} placeholder="e.g. Attach the second quote" className="w-full border border-line2 bg-paper p-2.5 text-[14px]" />
                <div className="flex gap-2"><Button variant="primary" className="flex-1 justify-center" disabled={!ask.trim()} onClick={() => act(sendBackStep(r, ask.trim()), `Sent back: ${r.title}`, 'sent back')}>Send back</Button><Button onClick={() => setMode('')}>Cancel</Button></div>
              </div>
            ) : mode === 'reject' ? (
              <div className="mt-5 space-y-2">
                <label className="block text-[13px] font-medium" htmlFor="why">Why? (optional, shown in the history)</label>
                <input id="why" value={why} onChange={(x) => setWhy(x.target.value)} className="w-full border border-line2 bg-paper p-2.5 text-[14px]" />
                <div className="flex gap-2"><Button variant="danger" className="flex-1 justify-center" onClick={() => act(rejectStep(r, why.trim()), `Rejected: ${r.title}`, 'rejected')}>Reject</Button><Button onClick={() => setMode('')}>Cancel</Button></div>
              </div>
            ) : (
              r.chainDone === 'Yes' ? (
              <div className="mt-5 grid grid-cols-3 gap-2">
                <Button variant="primary" className="col-span-2 justify-center py-3 text-[15px]" onClick={() => act(cosignStep(r), `Approved: ${r.title}`, 'agreed to')}>Agree for {r.cosignBy}</Button>
                <Button className="justify-center" onClick={() => act(cosignRejectStep(r), `${r.cosignBy} did not agree: ${r.title}`, 'declined')}>Don't agree</Button>
              </div>
              ) : (
              <div className="mt-5 grid grid-cols-3 gap-2">
                <Button variant="primary" className="col-span-3 justify-center py-3 text-[15px]" onClick={() => { const p = approveStep(r); act(p, p.status === 'Approved' ? `Approved: ${r.title}` : `Approved, sent to the ${String(p.level).slice(3).toLowerCase()}`, 'approved') }}>{lv < chain.length - 1 ? `Approve, send to ${chain[lv + 1].slice(3)}` : 'Approve'}</Button>
                <Button className="col-span-2 justify-center" onClick={() => setMode('back')}>Send back with a question</Button>
                <Button className="justify-center" onClick={() => setMode('reject')}>Reject</Button>
                {r.cosignBy && r.cosignStatus !== 'Agreed' ? <Button className="col-span-3 justify-center" onClick={() => act(cosignStep(r), `${r.cosignBy} agreed: ${r.title}`, 'agreed to')}>Agree for {r.cosignBy}</Button> : null}
              </div>
              )
            )
          ) : <p className="mt-5 text-[13px] text-mute">Your role can see this request but not decide it.</p>}

          <div className="mt-5 border-t border-line pt-4">
            <p className="kicker mb-2">Send this request to {d?.actingName || 'the approver'}</p>
            <div className="flex flex-wrap gap-2 text-[13px]">
              <a className="btn btn-ghost" href={share?.wa} target="_blank" rel="noreferrer">WhatsApp</a>
              <a className="btn btn-ghost" href={share?.mail}>Email</a>
              <button className="btn btn-ghost" onClick={() => { navigator.clipboard?.writeText(decideUrl(r.id)); setDone('Link copied') }}>Copy link</button>
            </div>
            <p className="mt-2 text-[12px] text-faint">Opens your own WhatsApp or mail app with the message and link filled in. Nothing is sent until you press send there.</p>
          </div>
          {queue.length > 1 && <div className="mt-4 flex justify-between text-[13px]"><button className="text-mute underline" onClick={() => go(queue[(pos - 1 + queue.length) % queue.length].id)}>Previous</button><button className="text-mute underline" onClick={() => go(next()?.id)}>Skip for now</button></div>}
        </section>
      )}
      <p className="mt-4 text-center text-[12px] text-faint">{queue.length ? `${queue.length} waiting · longest wait first` : ''}</p>
    </div>
  )
}

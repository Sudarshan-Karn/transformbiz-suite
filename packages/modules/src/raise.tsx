import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useRows, getEntity, save, useAuth, permsFor, Link, Button, PageHeader, money, todayISO } from '@tb/core'
import { questionsFor, routeFor, cosignFor, slaOf, deciderFor } from './delegation'

const TYPES = ['Expense', 'Leave', 'Purchase Order', 'Discount', 'Hiring', 'Payment']
const NEEDS_AMOUNT: Record<string, boolean> = { Expense: true, 'Purchase Order': true, Discount: true, Payment: true, Hiring: false, Leave: false }
const input = 'w-full border border-line2 bg-paper p-2.5 text-[14px]'

/** Raise a request on the form the owner set up for its type, and see who will decide before sending it. */
export function RaisePage() {
  const { user } = useAuth()
  const nav = useNavigate()
  const emps = useRows('employees')
  useRows('requestForms'); useRows('approvalRules'); useRows('approvers')
  const me = emps.find((e) => e.name === user?.name)?.id ?? ''
  const [type, setType] = useState('Expense')
  const [v, setV] = useState<Record<string, string>>({ requestedBy: me })
  const [err, setErr] = useState('')
  const e = getEntity('approvals'), canRaise = !!e && !!user && permsFor(e, user.role).includes('create')
  const qs = questionsFor(type), amount = +String(v.amount ?? '').replace(/[^\d.]/g, '') || 0
  const chain = ['L1 Manager', 'L2 Director', 'L3 Owner'], fin = routeFor(amount, type), steps = chain.slice(0, chain.indexOf(fin) + 1)
  const co = cosignFor(amount, type), hours = slaOf({ type })
  const set = (k: string, x: string) => { setV({ ...v, [k]: x }); setErr('') }
  const submit = () => {
    if (!e || !user) return
    if (!String(v.title ?? '').trim()) return setErr('Give the request a short title')
    if (!v.requestedBy) return setErr('Pick who it is for')
    if (NEEDS_AMOUNT[type] && !amount) return setErr('Add the amount')
    const missing = qs.find((q, i) => q.required && !String(v[`q${i}`] ?? '').trim())
    if (missing) return setErr(`Answer: ${missing.q}`)
    const notNum = qs.find((q, i) => q.kind === 'number' && String(v[`q${i}`] ?? '').trim() && !Number.isFinite(+String(v[`q${i}`]).replace(/[,₹\s]/g, '')))
    if (notNum) return setErr(`${notNum.q} needs a number`)
    const answers = qs.map((q, i) => (String(v[`q${i}`] ?? '').trim() ? `${q.q}: ${String(v[`q${i}`]).trim()}` : '')).filter(Boolean).join('\n')
    const row = save(e, { title: String(v.title).trim(), type, amount, requestedBy: v.requestedBy, submittedOn: todayISO(), reason: v.reason ?? '', attachment: v.attachment ?? '', answers, trail: `${todayISO()} · Raised, needs ${steps.join(' → ')}${co ? `, and ${co} to agree` : ''}` }, user.name, 'raised')
    nav(`/m/delegation/p/decide?r=${encodeURIComponent(String(row.id))}`)
  }

  if (!canRaise) return <div className="mx-auto max-w-[560px]"><PageHeader kicker="Delegation System" title="Raise a request" /><p className="text-[13.5px] text-mute">Your role can't raise requests. Use Viewing as at the top to switch to a Staff or Manager role.</p></div>
  return (
    <div className="mx-auto max-w-[560px]">
      <PageHeader kicker="Delegation System" title="Raise a request" />
      <section className="card p-5">
        <p className="kicker mb-2">What kind of request?</p>
        <div className="flex flex-wrap gap-1.5">
          {TYPES.map((t) => <button key={t} onClick={() => { setType(t); setErr('') }} className={`border px-3 py-1.5 text-[13px] ${t === type ? 'border-ink bg-ink text-paper' : 'border-line2 text-mute hover:border-ink hover:text-ink'}`}>{t}</button>)}
        </div>
        <div className="mt-5 space-y-3.5">
          <label className="block"><span className="mb-1 block text-[13px] font-medium">Title</span><input className={input} value={v.title ?? ''} onChange={(x) => set('title', x.target.value)} placeholder={type === 'Leave' ? 'e.g. Casual leave, 2 days' : 'e.g. Printer toner for the office'} /></label>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className="block"><span className="mb-1 block text-[13px] font-medium">For</span>
              <select className={input} value={v.requestedBy ?? ''} onChange={(x) => set('requestedBy', x.target.value)}><option value="">Pick a person</option>{emps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            {NEEDS_AMOUNT[type] !== false && <label className="block"><span className="mb-1 block text-[13px] font-medium">Amount (₹){NEEDS_AMOUNT[type] ? '' : ', if any'}</span><input className={input} inputMode="numeric" value={v.amount ?? ''} onChange={(x) => set('amount', x.target.value)} /></label>}
          </div>
          {qs.map((q, i) => (
            <label key={`${type}-${i}`} className="block"><span className="mb-1 block text-[13px] font-medium">{q.q}{q.required ? <span className="text-mute"> *</span> : null}</span>{q.kind === 'choice'
              ? <select className={input} value={v[`q${i}`] ?? ''} onChange={(x) => set(`q${i}`, x.target.value)}><option value="">Pick one</option>{q.options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
              : <input className={input} type={q.kind === 'date' ? 'date' : 'text'} inputMode={q.kind === 'number' ? 'decimal' : undefined} value={v[`q${i}`] ?? ''} onChange={(x) => set(`q${i}`, x.target.value)} />}</label>
          ))}
          <label className="block"><span className="mb-1 block text-[13px] font-medium">Why it is needed</span><textarea rows={2} className={input} value={v.reason ?? ''} onChange={(x) => set('reason', x.target.value)} /></label>
          <label className="block"><span className="mb-1 block text-[13px] font-medium">Link to the bill, quote or photo</span><input className={input} value={v.attachment ?? ''} onChange={(x) => set('attachment', x.target.value)} placeholder="https://" /></label>
        </div>
        <div className="mt-5 border-t border-line pt-4 text-[13px]">
          <p className="kicker mb-1.5">Who decides</p>
          <p>{steps.map((s) => { const d = deciderFor(s); return `${s.slice(3)}${d?.actingName ? ` (${d.actingName.split(' ')[0]}${d.away ? `, for ${d.holderName.split(' ')[0]}` : ''})` : ''}` }).join(' → ')}{co ? `, and ${co} agrees at the same time` : ''}.</p>
          <p className="mt-1 text-mute">Each level has {hours} hours before it moves up.{amount ? ` Amount ${money(amount)}.` : ''} <Link to="/m/delegation/p/forms" className="underline">Change the questions</Link></p>
        </div>
        {err && <p role="alert" className="mt-3 text-[13px]" style={{ color: 'var(--bad, #b42318)' }}>{err}</p>}
        <div className="mt-4 flex gap-2"><Button variant="primary" className="flex-1 justify-center py-2.5" onClick={submit}>Send for approval</Button><Link to="/m/delegation" className="btn btn-ghost">Cancel</Link></div>
      </section>
    </div>
  )
}

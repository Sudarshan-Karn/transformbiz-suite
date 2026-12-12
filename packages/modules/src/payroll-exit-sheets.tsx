// HR Payroll: printed full and final settlement with relieving letter, and the expense-claim screens.
import { useState } from 'react'
import { useRows, Panel, Badge, Button, C, money, fmtDate, todayISO, SELLER, demoOnly, type Row } from '@tb/core'
import { useDesk, Mini, Nothing, Li, more, plural, by } from './desk'
import { settlement, reimbDue, CLAIM_TYPES } from './payroll-exit'
import { inWords } from './payroll-home'
import { arrearsFor } from './payroll-revise'

const first = (n: string) => String(n ?? '').split(' ')[0]

/** Settlement statement on page one, relieving and experience letter on page two. */
export function FnfSheet({ x }: { x: Row }) {
  useRows('employees'); useRows('loans'); useRows('leaves')
  const s = settlement(x), e = s.e
  const cell = 'border border-stone-300 px-3 py-1.5'
  const yrs = `${Math.floor(s.years)} ${Math.floor(s.years) === 1 ? 'year' : 'years'} ${Math.round((s.years % 1) * 12)} months`
  return (
    <div className="mx-auto max-w-[760px] bg-white p-8 text-[13px] text-black">
      <div className="flex items-start justify-between border-b-2 border-black pb-3">
        <div><p className="text-[20px] font-bold">{SELLER.name}</p><p className="text-[12px]">{SELLER.address}</p></div>
        <div className="text-right"><p className="text-[16px] font-bold uppercase tracking-wide">Full and final settlement</p><p className="text-[12px]">{x.code} · pay by {fmtDate(s.due)}</p></div>
      </div>
      <table className="mt-4 w-full"><tbody>
        {[[['Employee', e?.name], ['Emp ID', e?.code]], [['Designation', e?.designation], ['Department', e?.department]], [['Joined', fmtDate(e?.joinDate)], ['Last working day', fmtDate(x.lastDay)]], [['Service', yrs], ['Reason', x.reason]]].map((row, i) => (
          <tr key={i}>{row.map(([k, v]) => <td key={String(k)} className="w-1/4 py-1 align-top"><span className="block text-stone-600">{k}</span><b>{v ?? '—'}</b></td>)}</tr>
        ))}
      </tbody></table>
      <table className="mt-4 w-full border-collapse">
        <thead><tr className="bg-stone-100 text-left"><th className={cell}>Item</th><th className={cell}>How</th><th className={cell + ' text-right'}>Pay ₹</th><th className={cell + ' text-right'}>Less ₹</th></tr></thead>
        <tbody>
          {s.lines.map((l) => (
            <tr key={l.label}><td className={cell}>{l.label}</td><td className={cell + ' text-[12px] text-stone-600'}>{l.note ?? ''}</td>
              <td className={cell + ' mono text-right'}>{l.kind === 'pay' ? money(l.amount).replace('₹', '') : ''}</td><td className={cell + ' mono text-right'}>{l.kind === 'less' ? money(l.amount).replace('₹', '') : ''}</td></tr>
          ))}
          <tr className="font-semibold"><td className={cell} colSpan={2}>Totals</td><td className={cell + ' mono text-right'}>{money(s.pay).replace('₹', '')}</td><td className={cell + ' mono text-right'}>{money(s.less).replace('₹', '')}</td></tr>
        </tbody>
      </table>
      <div className="mt-4 flex items-center justify-between border-2 border-black px-4 py-3">
        <div><p className="text-[12px] uppercase tracking-wide text-stone-600">{s.net >= 0 ? 'Net payable' : 'Net recoverable from employee'}</p><p className="text-[12px]">{inWords(Math.abs(s.net))}</p></div>
        <p className="mono text-[24px] font-bold">{money(Math.abs(s.net))}</p>
      </div>
      <p className="mt-3 text-[11.5px] text-stone-600">Final dues are paid within two working days of the last working day (Code on Wages, 2019). Gratuity is tax-free up to ₹20 lakh; leave encashment and salary are taxed under the regime the employee chose.</p>
      <div className="mt-10 grid grid-cols-2 gap-10 text-[12px]"><div className="border-t border-black pt-1">For {SELLER.name}</div><div className="border-t border-black pt-1">Received in full and final settlement</div></div>

      <div className="mt-10 break-before-page border-t-2 border-dashed border-stone-300 pt-8 print:border-0 print:pt-0">
        <div className="border-b-2 border-black pb-3"><p className="text-[20px] font-bold">{SELLER.name}</p><p className="text-[12px]">{SELLER.address}</p></div>
        <p className="mt-6 text-right">{fmtDate(x.lastDay)}</p>
        <p className="mt-6 font-bold uppercase tracking-wide">To whom it may concern: relieving and experience letter</p>
        <p className="mt-4 leading-relaxed">This is to certify that <b>{e?.name}</b> (Emp ID {e?.code}) worked with {SELLER.name} as <b>{e?.designation}</b> in the {e?.department} team from <b>{fmtDate(e?.joinDate)}</b> to <b>{fmtDate(x.lastDay)}</b>.</p>
        <p className="mt-3 leading-relaxed">{first(e?.name)} has been relieved of all duties at the close of business on {fmtDate(x.lastDay)}{x.reason === 'Resigned' ? ', following their resignation' : ''}. Their dues have been settled in full and final settlement {x.code}.</p>
        <p className="mt-3 leading-relaxed">We thank {first(e?.name)} for their work and wish them well.</p>
        <div className="mt-16 w-56 border-t border-black pt-1 text-[12px]">Authorised signatory<br />{SELLER.name}</div>
      </div>
      <p className="mt-8 text-[11px] text-stone-500">{demoOnly('Sample data from the TransformBiz demo. ')}The signatory signs the printed copy.</p>
    </div>
  )
}

/** Owner and manager: people leaving and claims waiting, on the payroll home. */
export function ExitsAndClaimsPanel() {
  const { can, put, say } = useDesk()
  const cl = useRows('claims'), xs = useRows('exits'); useRows('employees')
  const sub = by(cl.filter((c) => c.status === 'Submitted'), (c) => -new Date(c.date))
  const leaving = by(xs.filter((x) => x.status !== 'Settled'), (x) => +new Date(x.lastDay))
  const today = todayISO()
  if (!sub.length && !leaving.length) return null
  return (
    <>
      {sub.length > 0 && (
        <Panel title="Expense claims to approve" kicker={`${money(sub.reduce((a, c) => a + (+c.amount || 0), 0))} waiting`} action={more('/m/payroll/e/claims', 'All →')} pad={false}>
          <ul className="px-5">
            {sub.slice(0, 4).map((c, i, a) => (
              <li key={c.id} className={`py-3 ${i < a.length - 1 ? 'border-b border-line' : ''}`}>
                <p className="text-[13.5px] font-medium"><Emp id={c.employee} /> <span className="font-normal text-faint">· {money(+c.amount)}</span></p>
                <p className="text-[12px] text-mute">{c.type} · {c.note} · {fmtDate(c.date)}</p>
                {can('claims', 'edit') && <div className="mt-2 flex gap-1.5"><Mini onClick={() => { put('claims', { ...c, status: 'Approved' }, 'approved'); say('Claim approved: it is paid with the next salary') }}>Approve</Mini><Mini tone="no" onClick={() => { put('claims', { ...c, status: 'Rejected' }, 'rejected'); say('Claim rejected') }}>Reject</Mini></div>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {leaving.length > 0 && (
        <Panel title="People leaving" kicker="Full and final" action={more('/m/payroll/e/exits', 'All →')} pad={false}>
          <ul className="px-5">
            {leaving.slice(0, 3).map((x, i, a) => { const late = x.status === 'Ready to settle' && String(x.dueBy) < today; return (
              <Li key={x.id} last={i === a.length - 1}>
                <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium"><Emp id={x.employee} /></p><p className="text-[12px] text-mute">{x.status === 'Serving notice' ? `Last day ${fmtDate(x.lastDay)}` : <span style={{ color: late ? C.bad : C.warn }}>Pay by {fmtDate(x.dueBy)}{late ? ', late' : ''}</span>} · gratuity {money(+x.gratuity)}</p></div>
                <p className="mono text-[13.5px] font-semibold">{money(+x.net)}</p>
              </Li>
            ) })}
          </ul>
        </Panel>
      )}
    </>
  )
}
function Emp({ id }: { id: string }) { const e = useRows('employees').find((r) => r.id === id); return <>{e?.name ?? id}</> }

/** Staff: claim an expense and see what happened to earlier claims. */
export function MyClaims({ emp }: { emp: string }) {
  const { put, say } = useDesk()
  const cl = useRows('claims'), pr = useRows('payroll')
  const [c, setC] = useState({ type: 'Travel', date: todayISO(), amount: '', note: '' })
  const mine = by(cl.filter((x) => x.employee === emp), (x) => -new Date(x.date))
  const nextPay = by(pr.filter((p) => p.employee === emp && p.status !== 'Paid'), (p) => +new Date(p.payDate))[0]
  const due = nextPay ? reimbDue(emp, String(nextPay.payDate)) : 0
  const send = () => {
    const amt = +String(c.amount).replace(/[^\d.]/g, '')
    if (!amt) return say('Enter the amount you spent')
    if (!c.note.trim()) return say('Say what the expense was for')
    put('claims', { employee: emp, type: c.type, date: c.date, amount: Math.round(amt), note: c.note.trim(), status: 'Submitted' }, 'claimed'); say(`Claim sent for ${money(Math.round(amt))}`); setC({ ...c, amount: '', note: '' })
  }
  return (
    <Panel title="Claim an expense" kicker="Paid with your salary">
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><span className="text-[12.5px] font-medium">Type</span><select className="input mt-1" value={c.type} onChange={(e) => setC({ ...c, type: e.target.value })}>{CLAIM_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="block"><span className="text-[12.5px] font-medium">Spent on</span><input type="date" className="input mt-1" value={c.date} max={todayISO()} onChange={(e) => setC({ ...c, date: e.target.value })} /></label>
        <label className="block"><span className="text-[12.5px] font-medium">Amount (₹)</span><input className="input mono mt-1" inputMode="numeric" value={c.amount} onChange={(e) => setC({ ...c, amount: e.target.value })} /></label>
        <label className="block"><span className="text-[12.5px] font-medium">What for</span><input className="input mt-1" value={c.note} placeholder="Client visit" onChange={(e) => setC({ ...c, note: e.target.value })} /></label>
      </div>
      <Button variant="primary" className="mt-3 w-full justify-center" onClick={send}>Send claim</Button>
      <p className="mt-2 text-[12px] text-mute">{due ? `${money(due)} approved, coming with your ${nextPay?.period} pay.` : 'Approved claims come with your next salary, without PF or tax.'}</p>
      {mine.length > 0 ? (
        <ul className="mt-3 border-t border-line pt-1">{mine.slice(0, 4).map((x, i, a) => (
          <Li key={x.id} last={i === a.length - 1}><div className="min-w-0 flex-1"><p className="text-[13px]">{x.type} · {money(+x.amount)}</p><p className="text-[11.5px] text-mute">{fmtDate(x.date)}{x.paidOn ? ` · paid ${fmtDate(x.paidOn)}` : ''}</p></div><Badge value={x.status} /></Li>
        ))}</ul>
      ) : <Nothing>No claims yet.</Nothing>}
      {mine.length > 4 && <p className="mt-1 text-[12px] text-mute">{plural(mine.length - 4, 'older claim')}</p>}
    </Panel>
  )
}

/** Salary revision letter: old and new monthly CTC with the new structure, effective date and arrears. */
export function RevisionLetter({ x }: { x: Row }) {
  const e = useRows('employees').find((r) => r.id === x.employee); useRows('payroll')
  const st = (s: number) => { const basic = Math.round(s * 0.5 / 100) * 100, hra = Math.round(basic * 0.4 / 100) * 100; return [['Basic', basic], ['House rent allowance', hra], ['Other allowances', Math.max(0, Math.round((s - basic - hra) / 100) * 100)]] as [string, number][] }
  const o = st(+x.oldSalary || 0), n = st(+x.newSalary || 0), months = x.status === 'Proposed' ? arrearsFor(x).months : 0
  const cell = 'border border-stone-300 px-3 py-1.5'
  return (
    <div className="mx-auto max-w-[760px] bg-white p-8 text-[13px] text-black">
      <div className="border-b-2 border-black pb-3"><p className="text-[20px] font-bold">{SELLER.name}</p><p className="text-[12px]">{SELLER.address}</p></div>
      <div className="mt-6 flex justify-between"><p><b>{e?.name}</b><br />{e?.code} · {e?.department}</p><p>{fmtDate(x.appliedOn || todayISO())}<br />{x.code}</p></div>
      <p className="mt-6 font-bold uppercase tracking-wide">{x.reason === 'Promotion' ? 'Promotion and salary revision' : 'Salary revision'}</p>
      <p className="mt-4 leading-relaxed">Dear {first(e?.name)},</p>
      <p className="mt-3 leading-relaxed">{x.reason === 'Promotion' && x.newDesignation ? <>We are pleased to promote you to <b>{x.newDesignation}</b>. </> : <>Following your {String(x.reason).toLowerCase()}, </>}your monthly cost to company is revised from <b>{money(+x.oldSalary)}</b> to <b>{money(+x.newSalary)}</b>, an increase of {x.increase}%, with effect from <b>{fmtDate(x.effectiveFrom)}</b>.</p>
      <table className="mt-4 w-full border-collapse">
        <thead><tr className="bg-stone-100 text-left"><th className={cell}>Monthly</th><th className={cell + ' text-right'}>Current ₹</th><th className={cell + ' text-right'}>Revised ₹</th></tr></thead>
        <tbody>
          {n.map(([k, v], i) => <tr key={k}><td className={cell}>{k}</td><td className={cell + ' mono text-right'}>{money(o[i][1]).replace('₹', '')}</td><td className={cell + ' mono text-right'}>{money(v).replace('₹', '')}</td></tr>)}
          <tr className="font-semibold"><td className={cell}>Total</td><td className={cell + ' mono text-right'}>{money(+x.oldSalary).replace('₹', '')}</td><td className={cell + ' mono text-right'}>{money(+x.newSalary).replace('₹', '')}</td></tr>
        </tbody>
      </table>
      {+x.arrears > 0 && <p className="mt-3 leading-relaxed">Arrears of <b>{money(+x.arrears)}</b> ({inWords(+x.arrears)}){months ? ` for ${months} ${months === 1 ? 'month' : 'months'} already paid` : ''} will be paid with your next salary.</p>}
      <p className="mt-3 leading-relaxed">All other terms of your employment stay the same. We thank you for your work and look forward to the year ahead.</p>
      <div className="mt-16 w-56 border-t border-black pt-1 text-[12px]">Authorised signatory<br />{SELLER.name}</div>
      <p className="mt-8 text-[11px] text-stone-500">{demoOnly('Sample data from the TransformBiz demo. ')}The signatory signs the printed copy.</p>
    </div>
  )
}

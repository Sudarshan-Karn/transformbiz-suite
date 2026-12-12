// HR Payroll screens: the payroll run (module home), staff self-service ("My pay"), Tax & Form 16,
// and the printed payslip, Form 16 Part B and bank advice letter.
import { Fragment, useState, type ReactNode } from 'react'
import {
  useRows, refLabel, TONE_DOT_HEX, Panel, Brief, Hl, SegBar, Stepper, Heat, Dot, C, Badge, Button, Drawer, Modal,
  money, moneyCompact, fmtDate, daysBetween, todayISO, download, SELLER, WorkArea, AlertList, Timeline, useOpenAlerts, useAuth,
  type Row, type TimelineItem, type Tone,
} from '@tb/core'
import { payrollMod, split, lopFrom, LATE_RATE, payrollAlerts, structureFromSalary } from './payroll'
import { CUR_FY, fyRange, bothRegimes, form16, leaveBalance, advanceDue, declOf, type TaxCalc } from './payroll-tax'
import { bankRows, bankCsv, SALARY_ACCOUNT, salaryRegister } from './payroll-files'
import { useDesk, Page, KeyNumbers, Mini, Nothing, Li, more, sum, by, plural, type R } from './desk'
import { otFrom, latesIn, lateCut, OT_RATE, LATE_RULE, addDays, mondayOf, shiftOf, shiftByCode, holidayOn, OFF, SHIFT_COLORS, otPayFor } from './payroll-time'
import { RosterPage, ImportPunches } from './payroll-time-pages'
import { FnfSheet, ExitsAndClaimsPanel, MyClaims, RevisionLetter } from './payroll-exit-sheets'
import { reimbDue } from './payroll-exit'
import { Form12BBSheet, needsLandlordPan } from './payroll-12bb'
import { BonusPage, CheckInPanel, StatePicker } from './payroll-policy-pages'
import { policyText } from './payroll-policy'
import { bonusFor, bonusDueBy } from './payroll-bonus'

const first = (n: string) => String(n ?? '').split(' ')[0]
const name = (id: string) => refLabel('employees', id)
const mask = (acc?: string) => (acc ? `••${String(acc).slice(-4)}` : 'not on file')
const isoMonth = (d: string) => String(d).slice(0, 7)

/* ---------------- amounts in words (Indian numbering) ---------------- */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const two = (n: number) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''))
const three = (n: number) => (n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : '') + two(n % 100)
export function inWords(amount: number) {
  let n = Math.round(Math.abs(amount)); if (!n) return 'Rupees Zero only'
  const parts: string[] = [], cr = Math.floor(n / 1e7); n %= 1e7
  if (cr) parts.push(`${three(cr)} Crore`)
  const la = Math.floor(n / 1e5); n %= 1e5; if (la) parts.push(`${two(la)} Lakh`)
  const th = Math.floor(n / 1000); n %= 1000; if (th) parts.push(`${two(th)} Thousand`)
  if (n) parts.push(three(n))
  return `Rupees ${parts.join(' ')} only`
}

/* ---------------- printed documents ---------------- */
/** Earnings after the cut for unpaid days, split so the parts add up to gross. */
function earnings(p: Row) {
  const fac = (30 - Math.min(30, +p.lopDays || 0)) / 30, gross = +p.gross || 0
  const basic = Math.round((+p.basic || 0) * fac), hra = Math.round((+p.hra || 0) * fac)
  const ot = +p.otPay || 0, arr = +p.arrears || 0, bon = +p.bonus || 0, lines = [['Basic', basic], ['House rent allowance', hra], ['Other allowances', Math.max(0, gross - ot - arr - bon - basic - hra)]] as [string, number][]
  if (ot) lines.push([`Overtime, ${+p.otHours} h at ${OT_RATE}×`, ot])
  if (arr) lines.push(['Arrears from salary revision', arr])
  if (bon) lines.push(['Statutory bonus', bon])
  return lines
}

export function PayslipSheet({ p }: { p: Row }) {
  const e = useRows('employees').find((x) => x.id === p.employee)
  const ytd = useRows('payroll').filter((x) => x.employee === p.employee && x.payDate >= fyRange(CUR_FY).from && x.payDate <= p.payDate)
  const ded: [string, number][] = ([['Provident fund (12%)', +p.pf || 0], ['ESI (0.75%)', +p.esi || 0], ['Professional tax', +p.pt || 0], ['Income tax (TDS)', +p.tds || 0], ['Labour welfare fund', +p.lwf || 0], ['Advance recovery', +p.advance || 0]] as [string, number][]).filter(([, v]) => v > 0)
  const earn = earnings(p), totDed = ded.reduce((a, [, v]) => a + v, 0)
  const lb = e ? leaveBalance(e.id) : []
  const cell = 'border border-stone-300 px-3 py-1.5'
  return (
    <div className="mx-auto max-w-[760px] bg-white p-8 text-[13px] text-black">
      <div className="flex items-start justify-between border-b-2 border-black pb-3">
        <div><p className="text-[20px] font-bold">{SELLER.name}</p><p className="text-[12px]">{SELLER.address}</p></div>
        <div className="text-right"><p className="text-[16px] font-bold uppercase tracking-wide">Payslip</p><p className="text-[12px]">{p.period} · {p.code}</p></div>
      </div>
      <table className="mt-4 w-full"><tbody>
        {[[['Employee', e?.name], ['Emp ID', e?.code]], [['Designation', e?.designation], ['Department', e?.department]], [['PAN', e?.pan || '—'], ['UAN', e?.uan || '—']], [['Bank', `${e?.bankName ?? ''} ${mask(e?.bankAccount)}`], ['Days paid', `${30 - (+p.lopDays || 0)} of 30`]]].map((row, i) => (
          <tr key={i}>{row.map(([k, v]) => <Fragment key={k}><td className="w-[18%] py-1 text-stone-600">{k}</td><td className="w-[32%] py-1 font-semibold">{v ?? '—'}</td></Fragment>)}</tr>
        ))}
      </tbody></table>
      <table className="mt-4 w-full border-collapse">
        <thead><tr className="bg-stone-100 text-left"><th className={cell}>Earnings</th><th className={cell + ' text-right'}>₹</th><th className={cell}>Deductions</th><th className={cell + ' text-right'}>₹</th></tr></thead>
        <tbody>
          {Array.from({ length: Math.max(earn.length, ded.length) }, (_, i) => (
            <tr key={i}><td className={cell}>{earn[i]?.[0] ?? ''}</td><td className={cell + ' mono text-right'}>{earn[i] ? money(earn[i][1]).replace('₹', '') : ''}</td><td className={cell}>{ded[i]?.[0] ?? ''}</td><td className={cell + ' mono text-right'}>{ded[i] ? money(ded[i][1]).replace('₹', '') : ''}</td></tr>
          ))}
          <tr className="font-semibold"><td className={cell}>Gross earnings</td><td className={cell + ' mono text-right'}>{money(+p.gross).replace('₹', '')}</td><td className={cell}>Total deductions</td><td className={cell + ' mono text-right'}>{money(totDed).replace('₹', '')}</td></tr>
        </tbody>
      </table>
      {+p.reimb > 0 && <p className="mt-2 flex justify-between border border-stone-300 px-3 py-1.5"><span>Expense claims reimbursed (not taxed)</span><span className="mono">{money(+p.reimb).replace('₹', '')}</span></p>}
      {+p.lopCut > 0 && <p className="mt-2 text-[12px] text-stone-600">{+p.lopDays} unpaid {+p.lopDays === 1 ? 'day' : 'days'} this month reduced earnings by {money(+p.lopCut)}.</p>}
      <div className="mt-4 flex items-center justify-between border-2 border-black px-4 py-3">
        <div><p className="text-[12px] uppercase tracking-wide text-stone-600">Net pay</p><p className="text-[12px]">{inWords(+p.net)}</p></div>
        <p className="mono text-[24px] font-bold">{money(+p.net)}</p>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-6 text-[12px]">
        <div><p className="font-semibold">Financial year {CUR_FY} to date</p><p>Gross {money(sum(ytd, 'gross'))} · PF {money(sum(ytd, 'pf'))} · TDS {money(sum(ytd, 'tds'))}</p><p>Tax regime: {declOf(p.employee)?.regime ?? 'New'}</p></div>
        <div><p className="font-semibold">Leave balance</p><p>{lb.map((l) => `${l.type} ${l.left}`).join(' · ')}</p></div>
      </div>
      <p className="mt-6 text-[11px] text-stone-500">Computer-generated payslip; no signature needed. Sample data from the TransformBiz demo.</p>
    </div>
  )
}

function CalcTable({ c }: { c: TaxCalc }) {
  return (
    <table className="w-full border-collapse text-[12.5px]"><tbody>
      {c.lines.map((l, i) => <tr key={i} className={l.kind === 'total' ? 'font-semibold' : ''}><td className="border border-stone-300 px-3 py-1.5">{l.kind === 'less' ? 'Less: ' : l.kind === 'add' ? 'Add: ' : ''}{l.label}</td><td className="mono border border-stone-300 px-3 py-1.5 text-right">{money(l.amount).replace('₹', '')}</td></tr>)}
    </tbody></table>
  )
}

/** Form 16 Part B: the salary and tax computation. Part A (tax deposited) comes from the TRACES portal. */
export function Form16Sheet({ emp }: { emp: string }) {
  const e = useRows('employees').find((x) => x.id === emp); useRows('payroll'); useRows('taxdecl')
  const f = form16(emp), s = +CUR_FY.slice(0, 4)
  return (
    <div className="mx-auto max-w-[760px] bg-white p-8 text-[13px] text-black">
      <div className="border-b-2 border-black pb-3 text-center"><p className="text-[16px] font-bold">FORM NO. 16 · PART B (Annexure)</p><p className="text-[12px]">Details of salary paid and tax deducted, section 192 · Financial year {CUR_FY} · Assessment year {s + 1}-{String((s + 2) % 100).padStart(2, '0')}</p></div>
      {!f.final && <p className="mt-3 border border-amber-600 bg-amber-50 px-3 py-2 text-[12px]">Draft: {f.months} {f.months === 1 ? 'month' : 'months'} paid so far, and {f.left} more projected at the current salary to March. The final Form 16 is issued after the March payroll, by 15 June.</p>}
      <table className="mt-4 w-full text-[12.5px]"><tbody>
        <tr><td className="w-[20%] py-1 text-stone-600">Employer</td><td className="py-1 font-semibold">{SELLER.name}</td><td className="w-[14%] py-1 text-stone-600">TAN</td><td className="py-1 font-semibold">MUMT12345E (sample)</td></tr>
        <tr><td className="py-1 text-stone-600">Employee</td><td className="py-1 font-semibold">{e?.name}</td><td className="py-1 text-stone-600">PAN</td><td className="py-1 font-semibold">{e?.pan || '—'}</td></tr>
        <tr><td className="py-1 text-stone-600">Tax regime</td><td className="py-1 font-semibold">{f.calc.regime === 'New' ? 'New regime (115BAC)' : 'Old regime'}</td><td className="py-1 text-stone-600">Designation</td><td className="py-1 font-semibold">{e?.designation}</td></tr>
      </tbody></table>
      <div className="mt-4"><CalcTable c={f.calc} /></div>
      <table className="mt-4 w-full border-collapse text-[12.5px]">
        <thead><tr className="bg-stone-100"><th className="border border-stone-300 px-3 py-1.5 text-left">Quarter</th><th className="border border-stone-300 px-3 py-1.5 text-right">Salary paid</th><th className="border border-stone-300 px-3 py-1.5 text-right">Tax deducted</th></tr></thead>
        <tbody>{f.quarters.map((q) => <tr key={q.q}><td className="border border-stone-300 px-3 py-1.5">{q.q}</td><td className="mono border border-stone-300 px-3 py-1.5 text-right">{money(q.paid).replace('₹', '')}</td><td className="mono border border-stone-300 px-3 py-1.5 text-right">{money(q.tds).replace('₹', '')}</td></tr>)}
          <tr className="font-semibold"><td className="border border-stone-300 px-3 py-1.5">Deducted so far</td><td className="border border-stone-300 px-3 py-1.5" /><td className="mono border border-stone-300 px-3 py-1.5 text-right">{money(f.deducted).replace('₹', '')}</td></tr>
          <tr><td className="border border-stone-300 px-3 py-1.5">Still to deduct by March</td><td className="border border-stone-300 px-3 py-1.5" /><td className="mono border border-stone-300 px-3 py-1.5 text-right">{money(f.balance).replace('₹', '')}</td></tr>
        </tbody>
      </table>
      <p className="mt-6 text-[11px] text-stone-500">Part A (tax deposited, from TRACES) is downloaded from the TRACES portal and issued with this Part B. Slabs as per the Finance Act 2025. Sample data from the TransformBiz demo.</p>
    </div>
  )
}

/** Covering letter to the bank listing each transfer, for banks that still want a signed advice with the upload. */
function BankAdvice({ rows, period }: { rows: Row[]; period: string }) {
  const { ok } = bankRows(rows), total = ok.reduce((a, x) => a + (+x.p.net || 0), 0)
  return (
    <div className="mx-auto max-w-[760px] bg-white p-8 text-[13px] text-black">
      <p className="font-bold">{SELLER.name}</p><p className="text-[12px]">{SELLER.address}</p>
      <p className="mt-6">To the Branch Manager, {SALARY_ACCOUNT.bank}</p>
      <p className="mt-3">Please debit our salary account and credit the accounts below with the salary for {period}, {ok.length} transfers totalling <b>{money(total)}</b> ({inWords(total)}).</p>
      <table className="mt-4 w-full border-collapse text-[12px]">
        <thead><tr className="bg-stone-100 text-left">{['#', 'Employee', 'Bank', 'Account', 'IFSC', 'Amount'].map((h) => <th key={h} className="border border-stone-300 px-2 py-1">{h}</th>)}</tr></thead>
        <tbody>{ok.map(({ p, e }, i) => <tr key={p.id}><td className="border border-stone-300 px-2 py-1">{i + 1}</td><td className="border border-stone-300 px-2 py-1">{e!.name}</td><td className="border border-stone-300 px-2 py-1">{e!.bankName}</td><td className="mono border border-stone-300 px-2 py-1">{e!.bankAccount}</td><td className="mono border border-stone-300 px-2 py-1">{e!.ifsc}</td><td className="mono border border-stone-300 px-2 py-1 text-right">{money(+p.net).replace('₹', '')}</td></tr>)}</tbody>
      </table>
      <p className="mt-10">Authorised signatory</p>
    </div>
  )
}

const PrintOnly = ({ children }: { children: ReactNode }) => <div id="print-sheet" className="hidden print:block">{children}</div>

/* ---------------- the payroll run (module home) ---------------- */
export function PayrollHome() {
  const { can, put, say, toast, user } = useDesk()
  const pr = useRows('payroll'), lv = useRows('leaves'), st = useRows('statutory'), at = useRows('attendance'), em = useRows('employees'), td = useRows('taxdecl'), ln = useRows('loans')
  const canPay = can('payroll', 'view'), canRun = can('payroll', 'edit')
  const today = todayISO()
  const [bank, setBank] = useState(false), [advice, setAdvice] = useState(false), [allSlips, setAllSlips] = useState(false)
  const periods = [...new Set(by(pr, (p) => -new Date(p.payDate)).map((p) => p.period))]
  const latestPeriod = periods[0], prevPeriod = periods[1]
  const run_ = pr.filter((p) => p.period === latestPeriod), prev = pr.filter((p) => p.period === prevPeriod)
  const stage = (s: string) => run_.filter((p) => p.status === s).length
  const drafts = run_.filter((p) => p.status === 'Draft'), processed = run_.filter((p) => p.status === 'Processed')
  const cur = stage('Paid') === run_.length && run_.length ? 4 : drafts.length ? (drafts.length === run_.length ? 0 : 1) : 2
  const net = sum(run_, 'net'), ctc = run_.reduce((a, p) => a + split(p).ctc, 0), prevNet = sum(prev, 'net')
  const lopRows = run_.filter((p) => +p.lopDays > 0), lopCut = sum(run_, 'lopCut')
  const pend = lv.filter((l) => l.status === 'Pending')
  const filings = by(st.filter((s) => s.status !== 'Filed'), (s) => +new Date(s.dueDate))
  const next = filings[0]
  const lateCost = filings.filter((s) => s.status === 'Late').reduce((a, s) => a + (+s.amount || 0) * (LATE_RATE[s.type] ?? 0), 0)
  const dates = [...new Set(at.map((a) => a.date))].sort().slice(-14)
  const todayAtt = at.filter((a) => a.date === dates[dates.length - 1])
  const present = todayAtt.filter((a) => ['Present', 'WFH', 'Half Day'].includes(a.status)).length
  const colorOf = (s?: string) => s === 'Present' ? TONE_DOT_HEX.green : s === 'WFH' ? TONE_DOT_HEX.teal : s === 'Half Day' ? TONE_DOT_HEX.amber : s === 'Leave' ? TONE_DOT_HEX.blue : s === 'Absent' ? TONE_DOT_HEX.red : 'var(--color-paper2)'
  const alerts = payrollAlerts(), openAlerts = useOpenAlerts(alerts).length

  // Checks before anyone is paid: what greytHR and Keka call a pre-payroll review.
  const month = run_[0]?.payDate ? isoMonth(run_[0].payDate) : today.slice(0, 7)
  const pendInMonth = pend.filter((l) => isoMonth(l.from) === month || isoMonth(l.to) === month)
  const active = em.filter((e) => e.status !== 'Resigned')
  const noUan = active.filter((e) => !String(e.uan ?? '').trim())
  const noBank = active.filter((e) => !String(e.bankAccount ?? '').trim() || !String(e.ifsc ?? '').trim())
  const swings = run_.map((p) => { const b = prev.find((x) => x.employee === p.employee); const ch = b && +b.net ? ((+p.net - +b.net) / +b.net) * 100 : 0; return { p, ch } }).filter((x) => Math.abs(x.ch) >= 10)
  const stale = drafts.filter((p) => +p.lopDays !== lopFrom(at, p.employee, month) || (+p.otHours || 0) !== otFrom(at, p.employee, month) || (+p.advance || 0) !== advanceDue(p.employee, p.id) || (+p.reimb || 0) !== reimbDue(p.employee, p.payDate))
  const lateFolk = active.filter((e) => lateCut(latesIn(at, e.id, month)) > 0)
  const otPend = by(at.filter((a) => a.otStatus === 'Pending'), (a) => -new Date(a.date))
  const hourly = (emp: string) => { const e = em.find((x) => x.id === emp); return e ? otPayFor(+e.salary || 0, 1) : 0 }
  const otMonth = at.filter((a) => String(a.date).startsWith(month) && a.otStatus === 'Approved')
  const advTotal = drafts.reduce((a, p) => a + advanceDue(p.employee, p.id), 0) + sum(run_.filter((p) => p.status !== 'Draft'), 'advance')
  const checks: { ok: boolean; text: ReactNode }[] = [
    { ok: !pendInMonth.length, text: pendInMonth.length ? <>{plural(pendInMonth.length, 'leave request')} in this month {pendInMonth.length === 1 ? 'is' : 'are'} undecided, so unpaid days may still change.</> : <>All leave for the month is decided.</> },
    { ok: !stale.length, text: stale.length ? <>{plural(stale.length, 'payslip')} {stale.length === 1 ? 'does' : 'do'} not match attendance or advances yet. Processing updates {stale.length === 1 ? 'it' : 'them'}.</> : <>Unpaid days match the attendance register{lopRows.length ? `: ${plural(lopRows.length, 'person', 'people')}, ${money(lopCut)} cut` : ''}.</> },
    { ok: !noBank.length, text: noBank.length ? <>{noBank.map((e) => e.name).slice(0, 2).join(', ')} {noBank.length === 1 ? 'has' : 'have'} no bank account on file, so {noBank.length === 1 ? 'is' : 'are'} left out of the bank file.</> : <>Everyone has a bank account and IFSC for the transfer file.</> },
    { ok: !noUan.length, text: noUan.length ? <>{plural(noUan.length, 'person', 'people')} {noUan.length === 1 ? 'has' : 'have'} no UAN for the PF return.</> : <>Everyone on PF has a UAN.</> },
    { ok: !lateFolk.length, text: lateFolk.length ? <>{lateFolk.map((e) => first(e.name)).slice(0, 3).join(', ')}{lateFolk.length > 3 ? '…' : ''} {lateFolk.length === 1 ? 'has' : 'have'} {LATE_RULE.every}+ late marks: half a day is cut for every {LATE_RULE.every === 3 ? 'third' : `${LATE_RULE.every}th`}.</> : <>No one has {LATE_RULE.every} late marks this month.</> },
    { ok: !otPend.length, text: otPend.length ? <>{plural(otPend.length, 'overtime entry', 'overtime entries')} ({otPend.reduce((n, a) => n + (+a.otHours || 0), 0)} h) {otPend.length === 1 ? 'waits' : 'wait'} for approval; only approved overtime is paid.</> : <>All overtime is decided{otMonth.length ? `: ${otMonth.reduce((n, a) => n + (+a.otHours || 0), 0)} h approved this month` : ''}.</> },
    { ok: !swings.length, text: swings.length ? <>{plural(swings.length, 'person', 'people')} {swings.length === 1 ? 'gets' : 'get'} 10% more or less than last month: {swings.slice(0, 2).map((x) => `${first(name(x.p.employee))} ${x.ch > 0 ? '+' : ''}${Math.round(x.ch)}%`).join(', ')}{swings.length > 2 ? '…' : ''}.</> : <>No one's pay moved more than 10% from last month.</> },
  ]
  const clPend = useRows('claims').filter((c) => c.status === 'Submitted' && String(c.date) <= String(run_[0]?.payDate ?? today))
  checks.splice(6, 0, { ok: !clPend.length, text: clPend.length ? <>{plural(clPend.length, 'expense claim')} ({money(clPend.reduce((a, c) => a + (+c.amount || 0), 0))}) {clPend.length === 1 ? 'waits' : 'wait'} for approval; approved claims go out with this salary.</> : <>No expense claims are waiting{sum(run_, 'reimb') ? `: ${money(sum(run_, 'reimb'))} in claims goes out with this run` : ''}.</> })
  const noPan = td.filter((x) => x.fy === CUR_FY && needsLandlordPan(x))
  checks.splice(8, 0, { ok: !noPan.length, text: noPan.length ? <>{noPan.map((x) => first(name(x.employee))).join(', ')} {noPan.length === 1 ? 'claims' : 'claim'} rent above ₹1 lakh with no landlord PAN. The rules ask for it on Form 12BB, so the HRA exemption can be refused until it is added.</> : <>Every rent claim above ₹1 lakh has the landlord's PAN.</> })
  const bonusLeft = active.reduce((a, e) => a + bonusFor(e.id, CUR_FY).due, 0)
  checks.push({ ok: true, text: <>Statutory bonus earned this year: {money(active.reduce((a, e) => a + bonusFor(e.id, CUR_FY).earned, 0))}, {bonusLeft ? `${money(bonusLeft)} still to pay by ${fmtDate(bonusDueBy(CUR_FY))}` : 'all paid'}. {more('/m/payroll/p/bonus', 'Bonus')}</> })
  const rvPend = useRows('revisions').filter((x) => x.status === 'Proposed')
  checks.splice(7, 0, { ok: !rvPend.length, text: rvPend.length ? <>{plural(rvPend.length, 'salary revision')} {rvPend.length === 1 ? 'waits' : 'wait'} for approval; approving puts {money(rvPend.reduce((a, x) => a + (+x.arrears || 0), 0))} in arrears on this run. {more('/m/payroll/e/revisions', 'Review')}</> : <>No salary revisions are waiting{sum(run_, 'arrears') ? `: ${money(sum(run_, 'arrears'))} in arrears goes out with this run` : ''}.</> })
  const issues = checks.filter((c) => !c.ok).length

  const saveAll = (rows: R[], patch: (p: R) => R, msg: string, verb: string) => { rows.forEach((p) => put('payroll', patch(p), verb)); say(msg) }
  const processAll = () => saveAll(drafts, (p) => ({ ...p, lopDays: lopFrom(at, p.employee, month), otHours: otFrom(at, p.employee, month), advance: advanceDue(p.employee, p.id), reimb: reimbDue(p.employee, p.payDate), status: 'Processed' }), `${plural(drafts.length, 'payslip')} processed from attendance, overtime, advances and claims`, 'processed')
  const payAll = () => saveAll(processed, (p) => ({ ...p, status: 'Paid' }), `${plural(processed.length, 'payslip')} marked paid`, 'paid')
  const br = bankRows(run_), bankTotal = br.ok.reduce((a, x) => a + (+x.p.net || 0), 0)
  const getBankFile = () => { const f = bankCsv(run_, month); download(f.name, f.text, f.type); say(`Bank file downloaded: ${plural(br.ok.length, 'transfer')}, ${money(bankTotal)}`) }

  const fyTds = pr.filter((p) => p.payDate >= fyRange(CUR_FY).from && p.status !== 'Draft').reduce((a, p) => a + (+p.tds || 0), 0)
  const oldRegime = td.filter((d) => d.fy === CUR_FY && d.regime === 'Old'), savers = td.filter((d) => d.fy === CUR_FY && (+d.saving || 0) > 0)
  const openLoans = ln.filter((l) => l.status !== 'Closed')

  const timeline: TimelineItem[] = [
    ...lv.filter((l) => l.from <= today).map((l): TimelineItem => ({ id: `lv-${l.id}`, at: l.from, title: <>{l.type} leave, {plural(+l.days, 'day')}: {String(l.status).toLowerCase()}</>, who: first(name(l.employee)), tone: (l.status === 'Pending' ? 'amber' : l.status === 'Approved' ? 'green' : 'slate') as Tone, to: '/m/payroll/e/leaves' })),
    ...st.filter((s) => s.status === 'Filed' && s.dueDate <= today).map((s): TimelineItem => ({ id: `st-${s.id}`, at: s.dueDate, title: <>{s.type} for {s.period} filed, {moneyCompact(+s.amount)}</>, tone: 'green' })),
    ...periods.slice(1, 3).map((pp): TimelineItem => { const rows = pr.filter((p) => p.period === pp); return { id: `pay-${pp}`, at: String(rows[0]?.payDate ?? ''), title: <>{pp} salaries paid to {plural(rows.length, 'person', 'people')}, {moneyCompact(sum(rows, 'net'))}</>, tone: 'blue' } }),
    ...ln.map((l): TimelineItem => ({ id: `ln-${l.id}`, at: l.issued, title: <>{l.type} of {moneyCompact(+l.amount)} given, {moneyCompact(+l.emi)} a month</>, who: first(name(l.employee)), tone: 'violet', to: '/m/payroll/e/loans' })),
    ...todayAtt.filter((a) => a.status === 'Absent').map((a): TimelineItem => ({ id: `ab-${a.id}`, at: a.date, title: <>Absent, no leave applied</>, who: first(name(a.employee)), tone: 'red' })),
  ].filter((x) => x.at)

  const stepNote = drafts.length ? 'Unpaid days and advance instalments are taken in as each payslip is processed.' : processed.length ? `Upload the bank file in net banking, then mark the run paid once the money has gone.` : ''

  return (
    <Page title="Payroll run" kicker="HR Payroll Management" toast={toast}>
      <Brief kicker={latestPeriod ?? 'This month'}>
        {canPay && run_.length ? <>{latestPeriod} pays <Hl>{plural(run_.length, 'person', 'people')}</Hl> <Hl>{moneyCompact(net)}</Hl> on {fmtDate(run_[0].payDate)}{lopCut ? <>, after <Hl tone="warn">{moneyCompact(lopCut)}</Hl> cut for unpaid days</> : null}. </> : null}
        {canPay ? (issues ? <><Hl tone="warn">{plural(issues, 'check')}</Hl> {issues === 1 ? 'needs' : 'need'} a look before you pay. </> : <>All checks before pay day are clear. </>) : null}
        {canPay && next ? <>Next return: <Hl tone={next.status === 'Late' ? 'bad' : 'accent'}>{next.type}</Hl> {next.status === 'Late' ? 'was due' : 'due'} {fmtDate(next.dueDate)}.</> : pend.length ? <><Hl tone="warn">{plural(pend.length, 'leave request')}</Hl> waiting.</> : null}
      </Brief>
      {canPay && (
        <KeyNumbers
          hero={{ label: `Net pay, ${latestPeriod ?? 'this run'}`, value: money(net), sub: <>{plural(run_.length, 'payslip')} · {prevNet ? `${net >= prevNet ? '+' : ''}${Math.round(((net - prevNet) / prevNet) * 100)}% vs ${prevPeriod}` : 'first run'}{advTotal ? ` · ${moneyCompact(advTotal)} advances recovered` : ''}</>, to: '/m/payroll/e/payroll' }}
          metrics={[
            { label: 'Cost to company', icon: 'building', value: moneyCompact(ctc), sub: `${moneyCompact(ctc - sum(run_, 'gross'))} employer PF and ESI` },
            { label: 'Unpaid days', icon: 'calendar', value: <>{sum(run_, 'lopDays')}<span className="text-[16px] text-mute"> days</span></>, tone: lopCut ? 'amber' : undefined, sub: lopCut ? `${money(lopCut)} cut, from attendance` : 'None this month', to: '/m/payroll/e/attendance' },
            { label: `TDS, FY ${CUR_FY}`, icon: 'calc', value: moneyCompact(fyTds), sub: `${plural(oldRegime.length, 'person', 'people')} on the old regime`, to: '/m/payroll/p/tax' },
            { label: 'Next return due', icon: 'shield', value: next ? next.type : 'None', tone: next?.status === 'Late' ? 'red' : 'green', sub: next ? `${fmtDate(next.dueDate)} · ${moneyCompact(+next.amount)}` : 'Everything is filed', to: '/m/payroll/e/statutory' },
          ]} />
      )}
      <WorkArea aside={<>
        {canPay && <Panel title="Alerts" kicker={openAlerts ? `${openAlerts} need a look` : 'All clear'} pad={false}><AlertList alerts={alerts} limit={4} /></Panel>}
        {canPay && otPend.length > 0 && (
          <Panel title="Overtime to approve" kicker={`${otPend.reduce((n, a) => n + (+a.otHours || 0), 0)} h pending`} action={can('attendance', 'edit') ? <Mini onClick={() => { otPend.forEach((a) => put('attendance', { ...a, otStatus: 'Approved' }, 'approved overtime for')); say(`${plural(otPend.length, 'overtime entry', 'overtime entries')} approved`) }}>Approve all</Mini> : undefined} pad={false}>
            <ul className="px-5">
              {otPend.slice(0, 4).map((a, i, arr) => (
                <li key={a.id} className={`py-3 ${i < arr.length - 1 ? 'border-b border-line' : ''}`}>
                  <p className="text-[13.5px] font-medium">{name(a.employee)} <span className="font-normal text-faint">· {a.otHours} h</span></p>
                  <p className="text-[12px] text-mute">{fmtDate(a.date)} · {a.checkIn}–{a.checkOut} on {String(a.shift ?? '').toLowerCase() || 'shift'} · about {money(Math.round(hourly(a.employee) * (+a.otHours || 0)))}</p>
                  {can('attendance', 'edit') && <div className="mt-2 flex gap-1.5"><Mini onClick={() => { put('attendance', { ...a, otStatus: 'Approved' }, 'approved overtime for'); say('Overtime approved') }}>Approve</Mini><Mini tone="no" onClick={() => { put('attendance', { ...a, otStatus: 'Rejected' }, 'rejected overtime for'); say('Overtime rejected') }}>Reject</Mini></div>}
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {canPay && <ExitsAndClaimsPanel />}
        <Panel title="Leave to approve" kicker={`${pend.length} pending`} pad={false}>
          {pend.length === 0 ? <Nothing>No pending requests.</Nothing> : (
            <ul className="px-5">
              {pend.slice(0, 4).map((l, i, a) => { const bal = leaveBalance(l.employee).find((b) => b.type === l.type); return (
                <li key={l.id} className={`py-3 ${i < a.length - 1 ? 'border-b border-line' : ''}`}>
                  <p className="text-[13.5px] font-medium">{name(l.employee)}</p>
                  <p className="text-[12px] text-mute">{l.type} · {plural(+l.days, 'day')} · {fmtDate(l.from)}{bal ? <> · <span style={{ color: bal.left < +l.days ? C.bad : undefined }}>{bal.left} left</span></> : l.type === 'Unpaid' ? ' · cuts salary' : ''}</p>
                  {can('leaves', 'edit') && <div className="mt-2 flex gap-1.5"><Mini onClick={() => { put('leaves', { ...l, status: 'Approved' }, 'approved'); say('Leave approved') }}>Approve</Mini><Mini tone="no" onClick={() => { put('leaves', { ...l, status: 'Rejected' }, 'rejected'); say('Leave rejected') }}>Reject</Mini></div>}
                </li>
              ) })}
            </ul>
          )}
        </Panel>
        {canPay && (
          <Panel title="Staff self-service" kicker="On their own login" action={more('/m/payroll/p/my-pay', 'Open →')}>
            <p className="text-[13px] text-mute">Staff see their payslips, leave balance and attendance, apply for leave and declare investments without asking HR.</p>
            <ul className="mt-3 space-y-1.5 text-[13px]">
              <li className="flex justify-between"><span>Tax declarations in</span><b className="mono">{td.filter((d) => d.fy === CUR_FY).length} / {active.length}</b></li>
              <li className="flex justify-between"><span>Proofs to verify</span><b className="mono">{td.filter((d) => d.fy === CUR_FY && d.status === 'Proofs submitted').length}</b></li>
              <li className="flex justify-between"><span>Open advances</span><b className="mono">{openLoans.length} · {moneyCompact(sum(openLoans, 'balance'))}</b></li>
            </ul>
          </Panel>
        )}
        <Panel title="What happened lately" kicker="Timeline" pad={false}><Timeline items={timeline} limit={9} /></Panel>
      </>}>
        {canPay && (
          <Panel title="Before you pay" kicker={`${latestPeriod} run`} action={<span className="text-[12.5px] text-mute">{stage('Draft')} draft · {stage('Processed')} processed · {stage('Paid')} paid</span>}>
            <Stepper steps={['Check', 'Process', 'Bank file', 'Pay']} current={Math.min(cur, 3)} done={cur === 4} />
            <ul className="mt-4 space-y-2.5">
              {checks.map((c, i) => <li key={i} className="flex items-start gap-2.5 text-[13.5px]"><Dot color={c.ok ? C.good : C.warn} className="mt-1.5 shrink-0" /><span className={c.ok ? 'text-mute' : 'text-ink'}>{c.text}</span></li>)}
            </ul>
            {canRun && (drafts.length > 0 || processed.length > 0) && (
              <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
                {drafts.length > 0
                  ? <Button variant="primary" onClick={processAll}>Process all {drafts.length} payslips</Button>
                  : <><Button variant="primary" icon="bank" onClick={() => setBank(true)}>Bank transfer file</Button><Button onClick={payAll}>Mark all {processed.length} paid</Button></>}
                <span className="text-[12.5px] text-mute">{stepNote}</span>
              </div>
            )}
            {!drafts.length && !processed.length && run_.length > 0 && <p className="mt-4 border-t border-line pt-4 text-[12.5px] text-mute">{latestPeriod} is paid. <button className="text-accent-ink underline-offset-2 hover:underline" onClick={() => setBank(true)}>Bank file and advice letter</button> stay available.</p>}
          </Panel>
        )}
        {canPay && (
          <Panel title="Where the money goes" kicker={latestPeriod}>
            <SegBar format={moneyCompact} parts={[
              { label: 'Net pay', value: net, color: C.good }, { label: 'PF', value: sum(run_, 'pf'), color: TONE_DOT_HEX.blue },
              { label: 'ESI', value: sum(run_, 'esi'), color: TONE_DOT_HEX.teal }, { label: 'Prof. tax', value: sum(run_, 'pt'), color: C.warn }, { label: 'TDS', value: sum(run_, 'tds'), color: C.bad }, { label: 'LWF', value: sum(run_, 'lwf'), color: TONE_DOT_HEX.slate },
              { label: 'Advances', value: sum(run_, 'advance'), color: TONE_DOT_HEX.violet },
            ].filter((x) => x.value > 0)} />
            <p className="mt-3 text-[12.5px] text-mute">Gross <b className="mono text-ink">{money(sum(run_, 'gross'))}</b> becomes net <b className="mono text-ink">{money(net)}</b>. On top, you pay <b className="mono text-ink">{money(ctc - sum(run_, 'gross'))}</b> as the employer share of PF and ESI.</p>
          </Panel>
        )}
        {canPay && (
          <Panel title="Income tax" kicker={`FY ${CUR_FY}`} action={more('/m/payroll/p/tax', 'Tax & Form 16 →')}>
            <div className="grid gap-4 sm:grid-cols-3">
              <div><p className="kicker">TDS deducted</p><p className="display mono mt-1 text-[24px] font-semibold">{moneyCompact(fyTds)}</p><p className="text-[12px] text-mute">this year so far</p></div>
              <div><p className="kicker">New regime</p><p className="display mono mt-1 text-[24px] font-semibold">{td.filter((d) => d.fy === CUR_FY && d.regime !== 'Old').length}</p><p className="text-[12px] text-mute">{plural(oldRegime.length, 'person', 'people')} on the old</p></div>
              <div><p className="kicker">Could save</p><p className="display mono mt-1 text-[24px] font-semibold" style={{ color: savers.length ? C.warn : undefined }}>{moneyCompact(sum(savers, 'saving'))}</p><p className="text-[12px] text-mute">{savers.length ? `${savers.map((d) => first(name(d.employee))).join(', ')} by switching` : 'everyone is on the cheaper regime'}</p></div>
            </div>
          </Panel>
        )}
        {canPay && (
          <Panel title="Returns" kicker="PF · ESI · TDS · PT · LWF · 24Q" action={<span className="flex items-center gap-3"><StatePicker />{more('/m/payroll/e/statutory', 'All →')}</span>} pad={false}>
            <ul className="px-5">
              {filings.slice(0, 4).map((s, i, a) => { const d = daysBetween(today, s.dueDate), cost = (+s.amount || 0) * (LATE_RATE[s.type] ?? 0); return (
                <Li key={s.id} last={i === a.length - 1}>
                  <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{s.type} <span className="font-normal text-faint">· {s.period}</span></p><p className="text-[12px] text-mute">{s.type === 'Form 24Q' ? 'Filing late costs ₹200 a day (section 234E)' : cost ? `Paying a month late costs about ${money(Math.round(cost))} in interest and damages` : 'Late fees depend on your state'}</p></div>
                  <div className="text-right"><p className="mono text-[12.5px]" style={{ color: d < 0 ? C.bad : d <= 5 ? C.warn : undefined }}>{d < 0 ? `${-d}d late` : d === 0 ? 'today' : `in ${d}d`}</p><p className="mono text-[11.5px] text-faint">{moneyCompact(+s.amount)}</p></div>
                </Li>
              ) })}
              {filings.length === 0 && <Nothing>Everything is filed.</Nothing>}
            </ul>
            {lateCost > 0 && <p className="border-t border-line px-5 py-3 text-[12.5px]" style={{ color: C.bad }}>Late returns are adding about {money(Math.round(lateCost))} a month.</p>}
          </Panel>
        )}
        <Panel title="Attendance" kicker="Last 14 days" action={<span className="flex gap-3">{more('/m/payroll/p/import', 'Import punches')}{more('/m/payroll/p/roster', 'Roster')}{more('/m/payroll/e/attendance', 'Register →')}</span>}>
          <p className="mb-3 text-[12.5px] text-mute">{present} of {todayAtt.length || em.length} in on {dates.length ? fmtDate(dates[dates.length - 1]) : 'the last day'}.</p>
          <Heat cols={dates.map((d) => d.slice(8))} rows={em.slice(0, 8).map((e) => ({ label: e.name, cells: dates.map((d) => { const a = at.find((x) => x.employee === e.id && x.date === d); return { v: a?.status ?? '', color: colorOf(a?.status), title: `${e.name} · ${d} · ${a?.status ?? 'no entry'}` } }) }))}
            legend={[{ label: 'Present', color: TONE_DOT_HEX.green }, { label: 'WFH', color: TONE_DOT_HEX.teal }, { label: 'Half day', color: TONE_DOT_HEX.amber }, { label: 'Leave', color: TONE_DOT_HEX.blue }, { label: 'Absent', color: TONE_DOT_HEX.red }]} />
        </Panel>
      </WorkArea>

      <Modal open={bank} onClose={() => setBank(false)} title={`Bank transfer file: ${latestPeriod}`}
        footer={<><Button onClick={() => { const f = salaryRegister(run_, month); download(f.name, f.text, f.type); say('Salary register downloaded') }}>Salary register</Button><Button onClick={() => { setAdvice(false); setAllSlips(true); setTimeout(() => window.print(), 50) }}>Print all payslips</Button><Button onClick={() => { setAllSlips(false); setAdvice(true); setTimeout(() => window.print(), 50) }}>Print advice letter</Button><Button variant="primary" disabled={!br.ok.length} onClick={getBankFile}>Download CSV</Button></>}>
        <div className="space-y-3 text-ink">
          <p><b className="mono">{plural(br.ok.length, 'transfer')}</b> totalling <b className="mono">{money(bankTotal)}</b> from your {SALARY_ACCOUNT.bank} salary account: {br.ok.filter((x) => String(x.e!.ifsc).startsWith(SALARY_ACCOUNT.ifscPrefix)).length} within the bank, {br.ok.filter((x) => !String(x.e!.ifsc).startsWith(SALARY_ACCOUNT.ifscPrefix)).length} by NEFT.</p>
          {br.missing.length > 0 && <p className="text-[12.5px]" style={{ color: C.warn }}>Left out, no bank details: {br.missing.map((x) => x.e?.name ?? x.p.employee).join(', ')}. Add their account and IFSC under Employees, or pay them separately.</p>}
          {br.drafts > 0 && <p className="text-[12.5px] text-mute">{plural(br.drafts, 'draft payslip')} not in the file yet; process the run first.</p>}
          <p className="text-[12.5px] text-mute">Print all payslips makes one page per person, ready to save as a single PDF. The salary register lists every earning and deduction for the month, for your records and inspections.</p>
          <p className="text-[12.5px] text-mute">Upload it in net banking under bulk transfers. In the demo nothing is sent; the file just downloads.</p>
        </div>
      </Modal>
      {advice && <PrintOnly><BankAdvice rows={run_} period={latestPeriod ?? ''} /></PrintOnly>}
      {allSlips && <PrintOnly>{run_.filter((p) => p.status !== 'Draft').map((p, i) => <div key={p.id} className={i ? 'break-before-page' : ''}><PayslipSheet p={p} /></div>)}</PrintOnly>}
    </Page>
  )
}

/* ---------------- staff self-service ---------------- */
function useMe() {
  const { user } = useAuth(), em = useRows('employees')
  const mine = em.find((e) => e.name === user?.name || e.email === user?.email)
  const canPick = user?.role === 'owner' || user?.role === 'manager'
  const [pick, setPick] = useState<string>('')
  const id = canPick ? (pick || mine?.id || em[0]?.id) : mine?.id
  return { me: em.find((e) => e.id === id), pick: setPick, canPick, list: em.filter((e) => e.status !== 'Resigned'), user }
}

export function MyPay() {
  const { me, pick, canPick, list, user } = useMe()
  const { put, say, toast } = useDesk()
  const pr = useRows('payroll'), lv = useRows('leaves'), at = useRows('attendance'); useRows('taxdecl')
  const [slip, setSlip] = useState<Row | null>(null), [f16, setF16] = useState(false), [f12, setF12] = useState(false)
  const [leave, setLeave] = useState({ type: 'Casual', from: todayISO(), to: todayISO(), reason: '' })
  const decl = me ? declOf(me.id) : undefined
  const [d, setD] = useState<R | null>(null)
  const form = d && d.employee === me?.id ? d : { employee: me?.id, fy: CUR_FY, regime: decl?.regime ?? 'New', rentPaid: decl?.rentPaid ?? 0, sec80C: decl?.sec80C ?? 0, sec80D: decl?.sec80D ?? 0, homeLoan: decl?.homeLoan ?? 0, nps: decl?.nps ?? 0, landlordName: decl?.landlordName ?? '', landlordPan: decl?.landlordPan ?? '', lenderName: decl?.lenderName ?? '' }
  if (!me) return <Page title="My pay" kicker="Self-service"><Nothing>Your login is not linked to an employee record yet. Ask HR to add you under Employees with the same name or email.</Nothing></Page>

  const slips = by(pr.filter((p) => p.employee === me.id && (p.status !== 'Draft')), (p) => -new Date(p.payDate))
  const last = slips[0], fy = slips.filter((p) => p.payDate >= fyRange(CUR_FY).from)
  const bal = leaveBalance(me.id), mineLeaves = by(lv.filter((l) => l.employee === me.id), (l) => -new Date(l.from)).slice(0, 4)
  const mo = todayISO().slice(0, 7), myAtt = at.filter((a) => a.employee === me.id && String(a.date).startsWith(mo))
  const cnt = (s: string) => myAtt.filter((a) => a.status === s).length
  const struct = structureFromSalary(me.salary), both = bothRegimes(struct, form as Row), choice = form.regime === 'Old' ? 'Old' : 'New', other = choice === 'Old' ? 'New' : 'Old'
  const days = leave.from && leave.to ? Math.max(1, daysBetween(leave.from, leave.to) + 1) : 1, lb = bal.find((b) => b.type === leave.type)
  const self = !canPick || me.name === user?.name

  const applyLeave = () => { if (leave.to < leave.from) return say('The end date is before the start date'); put('leaves', { employee: me.id, ...leave, status: 'Pending' }, 'applied'); say(`Leave request sent: ${plural(days, 'day')}`); setLeave({ ...leave, reason: '' }) }
  const saveDecl = () => { put('taxdecl', { ...(decl ?? {}), ...form, status: decl?.status === 'Verified' ? 'Proofs submitted' : decl?.status ?? 'Declared' }, decl ? 'updated' : 'declared'); setD(null); say('Declaration saved: TDS follows from the next payslip') }
  const txt = (k: string, label: string, hint?: string, up?: boolean) => (
    <label className="block"><span className="text-[12.5px] font-medium">{label}</span>
      <input className="input mt-1" value={form[k] ?? ''} maxLength={up ? 10 : 60} onChange={(e) => setD({ ...form, [k]: up ? e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') : e.target.value })} />
      {hint && <span className="mt-0.5 block text-[11.5px] text-faint">{hint}</span>}</label>
  )
  const num = (k: string, label: string, hint?: string) => (
    <label className="block"><span className="text-[12.5px] font-medium">{label}</span>
      <input className="input mono mt-1" inputMode="numeric" value={form[k] ?? 0} onChange={(e) => setD({ ...form, [k]: +e.target.value.replace(/\D/g, '') || 0 })} />
      {hint && <span className="mt-0.5 block text-[11.5px] text-faint">{hint}</span>}</label>
  )

  return (
    <Page title={self ? 'My pay' : `${me.name}'s pay`} kicker={`Self-service · ${me.designation}`} toast={toast}
      actions={canPick ? <label className="flex items-center gap-2 text-[12.5px] text-mute">See it as <select className="input !w-auto" value={me.id} onChange={(e) => pick(e.target.value)}>{list.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label> : undefined}>
      <Brief kicker={self ? `Hello, ${first(me.name)}` : 'What this person sees on their own login'}>
        {last ? <>{last.period} pay of <Hl>{money(+last.net)}</Hl> {last.status === 'Paid' ? 'went' : 'goes'} to {me.bankName ? `${me.bankName} ${mask(me.bankAccount)}` : <Hl tone="warn">no bank account yet</Hl>} on {fmtDate(last.payDate)}. </> : <>No payslip released yet. </>}
        <Hl>{bal.find((b) => b.type === 'Casual')?.left ?? 0} casual</Hl> and <Hl>{bal.find((b) => b.type === 'Earned')?.left ?? 0} earned</Hl> leave days left.
      </Brief>
      <KeyNumbers hero={{ label: 'Latest net pay', value: last ? money(+last.net) : '—', sub: last ? `${last.period} · ${last.status === 'Paid' ? 'paid' : 'processed, paying soon'}` : undefined }}
        metrics={[
          { label: `Earned, FY ${CUR_FY}`, icon: 'wallet', value: moneyCompact(sum(fy, 'gross')), sub: plural(fy.length, 'payslip') },
          { label: 'Tax deducted', icon: 'calc', value: moneyCompact(sum(fy, 'tds')), sub: `${choice} regime · ${moneyCompact(both[choice].total)} for the year` },
          { label: 'Leave left', icon: 'briefcase', value: <>{bal.reduce((a, b) => a + b.left, 0)}<span className="text-[16px] text-mute"> days</span></>, sub: bal.map((b) => `${b.type[0]}L ${b.left}`).join(' · ') },
          { label: 'This month', icon: 'calendar', value: <>{cnt('Present') + cnt('WFH')}<span className="text-[16px] text-mute"> days in</span></>, sub: `${cnt('Absent')} absent · ${cnt('Half Day')} half day`, tone: cnt('Absent') ? 'amber' : undefined },
        ]} />
      <WorkArea aside={<>
        <Panel title="Apply for leave" kicker="Goes to your manager">
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 block"><span className="text-[12.5px] font-medium">Type</span><select className="input mt-1" value={leave.type} onChange={(e) => setLeave({ ...leave, type: e.target.value })}>{['Casual', 'Sick', 'Earned', 'Unpaid'].map((t) => <option key={t}>{t}</option>)}</select></label>
            <label className="block"><span className="text-[12.5px] font-medium">From</span><input type="date" className="input mt-1" value={leave.from} onChange={(e) => setLeave({ ...leave, from: e.target.value, to: e.target.value > leave.to ? e.target.value : leave.to })} /></label>
            <label className="block"><span className="text-[12.5px] font-medium">To</span><input type="date" className="input mt-1" value={leave.to} onChange={(e) => setLeave({ ...leave, to: e.target.value })} /></label>
            <label className="col-span-2 block"><span className="text-[12.5px] font-medium">Reason</span><input className="input mt-1" value={leave.reason} placeholder="Optional" onChange={(e) => setLeave({ ...leave, reason: e.target.value })} /></label>
          </div>
          <p className="mt-2 text-[12px]" style={{ color: lb && lb.left < days ? C.bad : undefined }}>{plural(days, 'day')}{lb ? `, ${lb.left} ${leave.type.toLowerCase()} left${lb.left < days ? ': the rest would be unpaid' : ''}` : ': unpaid, cut from salary'}.</p>
          <Button variant="primary" className="mt-3 w-full justify-center" onClick={applyLeave}>Send request</Button>
        </Panel>
        <CheckInPanel emp={me.id} self={self} canSetOffice={canPick} />
        <MyClaims emp={me.id} />
        <Panel title="My shifts" kicker="This week" pad={false}>
          <ul className="grid grid-cols-7 gap-1 px-4 py-4 text-center">
            {Array.from({ length: 7 }, (_, i) => addDays(mondayOf(todayISO()), i)).map((d, i) => { const c = shiftOf(me.id, d), s = shiftByCode(c), h = holidayOn(d); return (
              <li key={d} title={h ? h.name : s ? `${s.name} ${s.start}–${s.end}` : 'Week off'}>
                <p className="text-[11px] text-mute">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i]}</p>
                <p className="mt-1 rounded py-1 text-[11.5px] font-semibold" style={{ background: h || c === OFF ? 'transparent' : SHIFT_COLORS[c] ?? C.info, color: h || c === OFF ? 'var(--color-faint)' : '#fff', border: h || c === OFF ? '1px dashed var(--color-line2)' : undefined, outline: d === todayISO() ? '2px solid var(--accent)' : undefined }}>{h ? 'Hol' : c === OFF ? 'Off' : c}</p>
              </li>
            ) })}
          </ul>
          {(() => { const s = shiftByCode(shiftOf(me.id, todayISO())); const mine = at.filter((a) => a.employee === me.id && String(a.date).startsWith(mo)); const lates = latesIn(at, me.id, mo), ot = mine.filter((a) => a.otStatus === 'Approved').reduce((n, a) => n + (+a.otHours || 0), 0), otp = mine.filter((a) => a.otStatus === 'Pending').reduce((n, a) => n + (+a.otHours || 0), 0); return (
            <p className="border-t border-line px-5 py-3 text-[12.5px] text-mute">{s ? `Today ${s.start}–${s.end}. ` : 'Off today. '}{plural(lates, 'late mark')} this month{lates >= LATE_RULE.every - 1 ? <span style={{ color: C.warn }}> (every {LATE_RULE.every === 3 ? 'third' : `${LATE_RULE.every}th`} costs half a day)</span> : null}. Overtime {ot} h approved{otp ? `, ${otp} h waiting` : ''}.</p>
          ) })()}
        </Panel>
        <Panel title="Leave balance" kicker={todayISO().slice(0, 4)} pad={false}>
          <ul className="px-5">{bal.map((b, i) => (
            <Li key={b.type} last={i === bal.length - 1}>
              <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{b.type}</p><div className="mt-1 h-1.5 w-full rounded bg-paper2"><div className="h-1.5 rounded bg-accent" style={{ width: `${Math.min(100, (b.used / b.quota) * 100)}%` }} /></div></div>
              <p className="mono text-right text-[12.5px]">{b.left}<span className="text-faint"> / {b.quota}</span>{b.pending ? <span className="block text-[11px]" style={{ color: C.warn }}>{b.pending} pending</span> : null}</p>
              <p className="basis-full text-[11.5px] text-faint">{b.carried ? `${b.carried} carried from last year, ` : ''}{b.credited} credited so far · {policyText(b.policy)}</p>
            </Li>
          ))}</ul>
          {mineLeaves.length > 0 && <div className="border-t border-line px-5 py-3"><p className="kicker mb-1.5">Recent requests</p>{mineLeaves.map((l) => <p key={l.id} className="flex justify-between text-[12.5px]"><span>{l.type}, {fmtDate(l.from)} · {plural(+l.days, 'day')}</span><Badge value={l.status} /></p>)}</div>}
        </Panel>
      </>}>
        <Panel title="Payslips" kicker={`${slips.length} released`} pad={false}>
          <ul className="px-5">
            {slips.slice(0, 6).map((p, i, a) => (
              <Li key={p.id} last={i === a.length - 1}>
                <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{p.period}</p><p className="text-[12px] text-mute">Gross {money(+p.gross)}{+p.tds ? ` · TDS ${money(+p.tds)}` : ''}{+p.otPay ? ` · overtime ${money(+p.otPay)}` : ''}{+p.advance ? ` · advance ${money(+p.advance)}` : ''}{+p.reimb ? ` · claims ${money(+p.reimb)}` : ''}{+p.lopDays ? ` · ${p.lopDays} unpaid ${+p.lopDays === 1 ? 'day' : 'days'}` : ''}</p></div>
                <p className="mono text-[14px] font-semibold">{money(+p.net)}</p>
                <Mini onClick={() => { setF16(false); setF12(false); setSlip(p) }}>View</Mini>
              </Li>
            ))}
            {!slips.length && <Nothing>No payslips released yet.</Nothing>}
          </ul>
        </Panel>
        <Panel title="Income tax" kicker={`FY ${CUR_FY} · declaration`} action={<button className="text-accent-ink underline-offset-2 hover:underline" onClick={() => { setSlip(null); setF12(false); setF16(true) }}>Form 16 →</button>}>
          <div className="grid gap-3 sm:grid-cols-2">
            {(['New', 'Old'] as const).map((r) => (
              <button key={r} onClick={() => setD({ ...form, regime: r })} className={`rounded-lg border p-4 text-left transition ${choice === r ? 'border-accent bg-accent-soft/60' : 'border-line2 hover:border-ink'}`}>
                <p className="kicker">{r} regime{choice === r ? ' · chosen' : ''}</p>
                <p className="display mono mt-1 text-[24px] font-semibold">{money(both[r].total)}</p>
                <p className="text-[12px] text-mute">tax for the year · {money(Math.round(both[r].total / 12))} a month</p>
              </button>
            ))}
          </div>
          <p className="mt-3 text-[12.5px]" style={{ color: both[choice].total > both[other].total ? C.warn : C.good }}>{both[choice].total > both[other].total ? `The ${other.toLowerCase()} regime would save ${money(both[choice].total - both[other].total)} a year.` : both[choice].total === both[other].total ? 'Both regimes come to the same tax.' : `You save ${money(both[other].total - both[choice].total)} a year against the ${other.toLowerCase()} regime.`}</p>
          {choice === 'Old' && <div className="mt-4 grid gap-3 sm:grid-cols-2">{num('rentPaid', 'Rent paid this year', 'For HRA exemption')}{num('sec80C', '80C: PPF, ELSS, LIC, tuition', 'Your PF is added; cap ₹1.5 lakh')}{num('sec80D', '80D: health insurance', 'Cap ₹25,000')}{num('homeLoan', 'Home loan interest', 'Cap ₹2 lakh')}{num('nps', 'NPS 80CCD(1B)', 'Cap ₹50,000')}{+form.rentPaid > 0 && txt('landlordName', 'Landlord name')}{+form.rentPaid > 0 && txt('landlordPan', 'Landlord PAN', +form.rentPaid > 100000 ? 'Needed: rent is above ₹1 lakh a year' : 'Needed only above ₹1 lakh a year', true)}{+form.homeLoan > 0 && txt('lenderName', 'Home loan lender')}</div>}
          {choice === 'Old' && needsLandlordPan(form as Row) && <p className="mt-2 text-[12px]" style={{ color: C.warn }}>Add your landlord's PAN. For rent above ₹1 lakh a year the rules ask for it, and without it the HRA exemption can be refused.</p>}
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <Button variant="primary" onClick={saveDecl} disabled={!d && !!decl}>{decl ? 'Update declaration' : 'Submit declaration'}</Button>
            <span className="text-[12.5px] text-mute">{decl ? <>Status: <Badge value={decl.status} /></> : 'Not declared yet: TDS uses the new regime.'}</span>
            {decl && <button className="ml-auto text-[12.5px] text-accent-ink underline-offset-2 hover:underline" onClick={() => { setSlip(null); setF16(false); setF12(true) }}>Form 12BB to sign →</button>}
          </div>
        </Panel>
      </WorkArea>

      <Drawer open={!!slip || f16 || f12} onClose={() => { setSlip(null); setF16(false); setF12(false) }} wide title={slip ? `Payslip, ${slip.period}` : f12 ? `Form 12BB, FY ${CUR_FY}` : `Form 16, FY ${CUR_FY}`} subtitle={me.name}
        footer={<Button variant="primary" icon="file" onClick={() => window.print()}>Print or save as PDF</Button>}>
        <div className="-mx-4 border border-line">{slip ? <PayslipSheet p={slip} /> : f16 ? <Form16Sheet emp={me.id} /> : f12 ? <Form12BBSheet emp={me.id} /> : null}</div>
      </Drawer>
      {(slip || f16 || f12) && <PrintOnly>{slip ? <PayslipSheet p={slip} /> : f12 ? <Form12BBSheet emp={me.id} /> : <Form16Sheet emp={me.id} />}</PrintOnly>}
    </Page>
  )
}

/* ---------------- tax & Form 16 (owner and manager) ---------------- */
export function TaxPage() {
  const { put, say, toast, can } = useDesk()
  const em = useRows('employees'), td = useRows('taxdecl'), st = useRows('statutory'); useRows('payroll')
  const [open, setOpen] = useState<string | null>(null)
  const rows = em.filter((e) => e.status !== 'Resigned').map((e) => ({ e, d: td.find((x) => x.employee === e.id && x.fy === CUR_FY), f: form16(e.id) }))
  const total = rows.reduce((a, r) => a + r.f.calc.total, 0), deducted = rows.reduce((a, r) => a + r.f.deducted, 0)
  const savers = rows.filter((r) => (+(r.d?.saving ?? 0)) > 0), proofs = rows.filter((r) => r.d?.status === 'Proofs submitted')
  const q24 = by(st.filter((s) => s.type === 'Form 24Q'), (s) => +new Date(s.dueDate))
  const nextQ = q24.find((s) => s.status !== 'Filed')
  return (
    <Page title="Tax & Form 16" kicker={`Income tax on salaries · FY ${CUR_FY}`} toast={toast}>
      <Brief kicker="TDS under section 192">
        The team's tax for the year comes to <Hl>{moneyCompact(total)}</Hl>; <Hl>{moneyCompact(deducted)}</Hl> is deducted so far. {savers.length ? <><Hl tone="warn">{plural(savers.length, 'person', 'people')}</Hl> would pay {moneyCompact(savers.reduce((a, r) => a + (+(r.d?.saving ?? 0)), 0))} less on the other regime. </> : null}{nextQ ? <>Next 24Q: <Hl>{nextQ.period}</Hl> due {fmtDate(nextQ.dueDate)}.</> : null}
      </Brief>
      <WorkArea aside={<>
        <Panel title="Form 24Q" kicker="Quarterly TDS return" pad={false}>
          <ul className="px-5">{q24.map((s, i) => (
            <Li key={s.id} last={i === q24.length - 1}><div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{s.period}</p><p className="text-[12px] text-mute">due {fmtDate(s.dueDate)} · {money(+s.amount)}</p></div><Badge value={s.status} /></Li>
          ))}{!q24.length && <Nothing>No quarter yet.</Nothing>}</ul>
        </Panel>
        <Panel title="How TDS is worked out">
          <p className="text-[12.5px] leading-relaxed text-mute">Each person's salary for the year, less the deductions their regime allows, taxed at the slabs of the Finance Act 2025, then spread over twelve payslips. The new regime is tax-free up to ₹12 lakh of taxable income (₹12.75 lakh of salary). Staff change their regime and declarations under My pay; you verify the proofs here.</p>
        </Panel>
      </>}>
        <Panel title="Everyone's tax" kicker={`${rows.length} people · ${proofs.length} proofs to verify`} pad={false}>
          <div className="overflow-x-auto"><table className="tbl w-full">
            <thead><tr><th>Employee</th><th>Regime</th><th className="num">Tax for year</th><th className="num">Deducted</th><th className="num">Other regime saves</th><th>Proofs</th><th /></tr></thead>
            <tbody>{rows.map(({ e, d, f }) => (
              <tr key={e.id}>
                <td><p className="font-medium">{e.name}</p><p className="text-[11.5px] text-faint">{e.pan || 'no PAN'}</p></td>
                <td>{d?.regime ?? 'New'}{!d && <span className="text-faint"> (default)</span>}</td>
                <td className="num mono">{money(f.calc.total)}</td>
                <td className="num mono">{money(f.deducted)}</td>
                <td className="num mono" style={{ color: +(d?.saving ?? 0) > 0 ? C.warn : undefined }}>{+(d?.saving ?? 0) > 0 ? money(+d!.saving) : '—'}</td>
                <td>{d ? <Badge value={d.status} /> : <span className="text-faint">not declared</span>}</td>
                <td className="whitespace-nowrap text-right">
                  {d && d.status === 'Proofs submitted' && can('taxdecl', 'edit') && <Mini onClick={() => { put('taxdecl', { ...d, status: 'Verified' }, 'verified'); say(`${first(e.name)}'s proofs verified`) }}>Verify</Mini>}{' '}
                  <Mini onClick={() => setOpen(e.id)}>Form 16</Mini>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        </Panel>
      </WorkArea>
      <Drawer open={!!open} onClose={() => setOpen(null)} wide title={`Form 16, FY ${CUR_FY}`} subtitle={open ? name(open) : ''} footer={<Button variant="primary" icon="file" onClick={() => window.print()}>Print or save as PDF</Button>}>
        {open && <div className="-mx-4 border border-line"><Form16Sheet emp={open} /></div>}
      </Drawer>
      {open && <PrintOnly><Form16Sheet emp={open} /></PrintOnly>}
    </Page>
  )
}

/* ---------------- wiring ---------------- */
const payslipEntity = payrollMod.entities.find((e) => e.key === 'payroll')
if (payslipEntity) payslipEntity.print = (r) => <PayslipSheet p={r} />
const exitEntity = payrollMod.entities.find((e) => e.key === 'exits')
if (exitEntity) exitEntity.print = (r) => <FnfSheet x={r} />
const declEntity = payrollMod.entities.find((e) => e.key === 'taxdecl')
if (declEntity) { declEntity.print = (r) => <Form12BBSheet emp={String(r.employee)} decl={r} />; declEntity.printable = true }
const revEntity = payrollMod.entities.find((e) => e.key === 'revisions')
if (revEntity) revEntity.print = (r) => <RevisionLetter x={r} />
payrollMod.pages = [
  { path: 'my-pay', label: 'My pay', icon: 'usercheck', element: <MyPay />, roles: ['owner', 'manager', 'staff'] },
  { path: 'tax', label: 'Tax & Form 16', icon: 'calc', element: <TaxPage />, roles: ['owner', 'manager'] },
  { path: 'roster', label: 'Shift roster', icon: 'clock', element: <RosterPage />, roles: ['owner', 'manager'] },
  { path: 'bonus', label: 'Statutory bonus', icon: 'cash', element: <BonusPage />, roles: ['owner', 'manager'] },
  { path: 'import', label: 'Import punches', icon: 'sheet', element: <ImportPunches />, roles: ['owner', 'manager'] },
]

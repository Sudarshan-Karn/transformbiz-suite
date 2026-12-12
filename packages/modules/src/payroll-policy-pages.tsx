// HR Payroll screens for statutory bonus, phone check-in and the LWF state picker.
import { useState } from 'react'
import { useRows, patchRow, Panel, Brief, Hl, Badge, Button, C, money, moneyCompact, fmtDate, todayISO } from '@tb/core'
import { useDesk, Page, KeyNumbers, Mini, Nothing, plural, by } from './desk'
import { CUR_FY } from './payroll-tax'
import { BONUS, bonusFor, bonusRate, setBonusRate, bonusDueBy } from './payroll-bonus'
import { LWF, PT, payState, setPayState, office, setOffice, metres } from './payroll-policy'
import { shiftOf, shiftByCode } from './payroll-time'

/* ---------------- statutory bonus ---------------- */
export function BonusPage() {
  const { can, put, say, toast } = useDesk()
  const em = useRows('employees'), pr = useRows('payroll')
  const [rate, setRate] = useState(bonusRate())
  const people = em.filter((e) => e.status !== 'Resigned').map((e) => ({ e, b: bonusFor(e.id, CUR_FY, rate) }))
  const covered = people.filter((x) => x.b.eligible), earned = covered.reduce((a, x) => a + x.b.earned, 0), paid = covered.reduce((a, x) => a + x.b.paid + x.b.onRun, 0)
  const dueRows = covered.filter((x) => x.b.due > 0), due = dueRows.reduce((a, x) => a + x.b.due, 0)
  const draftOf = (emp: string) => by(pr.filter((p) => p.employee === emp && p.status === 'Draft'), (p) => +new Date(p.payDate))[0]
  const period = draftOf(dueRows[0]?.e.id ?? '')?.period
  const pick = (v: number) => { const r = Math.min(BONUS.max, Math.max(BONUS.min, Math.round(v * 100) / 100)); setRate(r); setBonusRate(r) }
  const payNow = () => {
    let n = 0
    dueRows.forEach(({ e, b }) => { const d = draftOf(e.id); if (d) { put('payroll', { ...d, bonus: (+d.bonus || 0) + b.due }, 'added bonus to'); n++ } })
    say(n ? `Bonus added to ${plural(n, 'draft payslip')}` : 'No draft payslips to add it to yet')
  }
  return (
    <Page title="Statutory bonus" kicker="Payment of Bonus Act, 1965" toast={toast}>
      <Brief kicker={`FY ${CUR_FY}`}>
        <Hl>{plural(covered.length, 'person', 'people')}</Hl> of {people.length} {covered.length === 1 ? 'is' : 'are'} covered. At <Hl>{rate}%</Hl> they have earned <Hl>{money(earned)}</Hl> so far; the year's bonus is due by <Hl tone="accent">{fmtDate(bonusDueBy(CUR_FY))}</Hl>.
      </Brief>
      <KeyNumbers hero={{ label: `Bonus earned, FY ${CUR_FY}`, value: money(earned), sub: `${rate}% of salary counted up to ${money(BONUS.cap)} a month` }}
        metrics={[
          { label: 'Covered', icon: 'users', value: `${covered.length} / ${people.length}`, sub: `Basic up to ${money(BONUS.ceiling)} a month` },
          { label: 'Paid or on this run', icon: 'wallet', value: moneyCompact(paid), sub: paid ? 'With salary' : 'Nothing paid yet' },
          { label: 'Still to pay', icon: 'calendar', value: moneyCompact(due), tone: due ? 'amber' : undefined, sub: `By ${fmtDate(bonusDueBy(CUR_FY))}` },
        ]} />
      <Panel title="Bonus rate" kicker={`${BONUS.min}% to ${BONUS.max}%`}>
        <div className="flex flex-wrap items-center gap-2">
          {[8.33, 10, 12, 15, 20].map((v) => <Mini key={v} tone={rate === v ? undefined : 'no'} onClick={() => pick(v)}>{v}%</Mini>)}
          <input className="input mono !w-24" type="number" step="0.01" min={BONUS.min} max={BONUS.max} value={rate} onChange={(e) => pick(+e.target.value)} />
        </div>
        <p className="mt-3 text-[12.5px] text-mute">The Act sets 8.33% as the minimum even in a loss year and 20% as the most, depending on your allocable surplus. Salary here is basic; add dearness allowance if you pay it. Where your state's minimum wage is above ₹7,000, the Act counts on that instead.</p>
      </Panel>
      <Panel title="Who gets what" kicker={`FY ${CUR_FY} so far`} pad={false}
        action={can('payroll', 'edit') && due > 0 ? <Button variant="primary" onClick={payNow}>Add {money(due)} to {period ?? 'the next'} payslips</Button> : undefined}>
        {people.length === 0 ? <Nothing>No employees yet.</Nothing> : (
          <div className="overflow-x-auto"><table className="w-full text-[13px]">
            <thead><tr className="text-left text-[12px] text-mute"><th className="px-5 py-2">Employee</th><th className="px-3 py-2 text-right">Basic</th><th className="px-3 py-2">Covered</th><th className="px-3 py-2 text-right">Months</th><th className="px-3 py-2 text-right">Earned</th><th className="px-3 py-2 text-right">Paid</th><th className="px-5 py-2 text-right">To pay</th></tr></thead>
            <tbody>{people.map(({ e, b }) => (
              <tr key={e.id} className="border-t border-line">
                <td className="px-5 py-2.5 font-medium">{e.name}</td><td className="mono px-3 py-2.5 text-right">{money(b.basic)}</td>
                <td className="px-3 py-2.5">{b.eligible ? <Badge value="Covered" /> : <span className="text-[12px] text-faint">{b.basic > BONUS.ceiling ? 'Above the limit' : 'Under 30 days'}</span>}</td>
                <td className="mono px-3 py-2.5 text-right">{b.months}</td><td className="mono px-3 py-2.5 text-right">{b.eligible ? money(b.earned) : '—'}</td>
                <td className="mono px-3 py-2.5 text-right">{b.paid + b.onRun ? money(b.paid + b.onRun) : '—'}</td>
                <td className="mono px-5 py-2.5 text-right" style={{ color: b.due ? C.warn : undefined }}>{b.due ? money(b.due) : '—'}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <p className="border-t border-line px-5 py-3 text-[12.5px] text-mute">Bonus is added to draft payslips as its own line. It counts for income tax but not for PF or ESI. People above the limit are not covered by the Act; any bonus for them is your choice and can go in as a salary revision or allowance.</p>
      </Panel>
    </Page>
  )
}

/* ---------------- phone check-in ---------------- */
const nowHHMM = () => new Date().toTimeString().slice(0, 5)
type Pos = { lat: number; lng: number; acc: number }
const locate = () => new Promise<Pos>((ok, no) => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return no(new Error('This browser cannot share its location.'))
  navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }), (e) => no(new Error(e.code === 1 ? 'Location was not allowed. Allow it for this site to check in from your phone.' : 'Your location could not be found just now.')), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 })
})
const where = (p: Pos) => { const o = office(); if (!o) return `Location shared (±${p.acc} m); no office location set`; const d = metres(p, o); return d <= o.radius ? `At the office, ${d} m away` : `${d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${d} m`} from the office` }

export function CheckInPanel({ emp, self, canSetOffice }: { emp: string; self: boolean; canSetOffice: boolean }) {
  const { put, say } = useDesk()
  const at = useRows('attendance'), today = todayISO()
  const row = at.find((a) => a.employee === emp && a.date === today)
  const [busy, setBusy] = useState(false), [, bump] = useState(0)
  const s = shiftByCode(shiftOf(emp, today)), o = office()
  const go = async (kind: 'in' | 'out') => {
    setBusy(true)
    let geo = 'Location not shared'
    try { geo = where(await locate()) } catch (e) { say((e as Error).message) }
    if (kind === 'in') put('attendance', { ...(row ?? { employee: emp, date: today }), status: 'Present', checkIn: nowHHMM(), source: 'Self', geo }, 'checked in')
    else if (row) put('attendance', { ...row, checkOut: nowHHMM(), geo: `${row.geo ?? ''}${row.geo ? ' · out: ' : ''}${geo}` }, 'checked out')
    say(kind === 'in' ? `Checked in at ${nowHHMM()}` : `Checked out at ${nowHHMM()}`); setBusy(false)
  }
  const setHere = async () => { try { const p = await locate(); setOffice({ lat: p.lat, lng: p.lng, radius: 200 }); bump((n) => n + 1); say('Office location saved: check-ins within 200 m count as at the office') } catch (e) { say((e as Error).message) } }
  return (
    <Panel title={self ? 'Check in' : 'Check-in today'} kicker={s ? `${s.name} ${s.start}–${s.end}` : 'No shift today'}>
      {row?.checkIn ? <p className="text-[13.5px]">In at <b className="mono">{row.checkIn}</b>{row.checkOut ? <> · out at <b className="mono">{row.checkOut}</b></> : null}{+row.lateMins ? <span style={{ color: C.warn }}> · {row.lateMins} min late</span> : null}</p> : <p className="text-[13.5px] text-mute">Not checked in yet today.</p>}
      {row?.geo && <p className="mt-1 text-[12px] text-mute">{row.geo}</p>}
      {self && <div className="mt-3 flex gap-2">
        {!row?.checkIn && <Button variant="primary" className="flex-1 justify-center" disabled={busy} onClick={() => go('in')}>{busy ? 'Finding you…' : 'Check in now'}</Button>}
        {row?.checkIn && !row?.checkOut && <Button variant="primary" className="flex-1 justify-center" disabled={busy} onClick={() => go('out')}>{busy ? 'Finding you…' : 'Check out now'}</Button>}
      </div>}
      <p className="mt-2 text-[11.5px] text-faint">Your phone's location is read once when you tap, to note the distance from the office. {o ? `Office radius ${o.radius} m.` : 'No office location is set yet.'}</p>
      {canSetOffice && <button className="mt-1 text-[12px] text-accent-ink underline-offset-2 hover:underline" onClick={setHere}>{o ? 'Move the office to where I am now' : 'Set the office to where I am now'}</button>}
    </Panel>
  )
}

/* ---------------- LWF state ---------------- */
export function StatePicker() {
  const { say } = useDesk()
  const pr = useRows('payroll')
  const [st, setSt] = useState(payState())
  const change = (v: string) => { setPayState(v); setSt(v); pr.filter((p) => p.status === 'Draft').forEach((p) => patchRow('payroll', p.id, {})); say(`Payroll state set to ${v}. Professional tax: ${PT[v].note.split('.')[0].toLowerCase()}. Labour Welfare Fund: ${LWF[v].note.toLowerCase()}`) }
  return (
    <label className="flex items-center gap-1.5 text-[12px] text-mute" title={`Professional tax: ${PT[st].note}. Labour Welfare Fund: ${LWF[st].note}.`}>State
      <select className="input !h-7 !w-auto !py-0 text-[12px]" value={st} onChange={(e) => change(e.target.value)}>{Object.keys(LWF).map((k) => <option key={k}>{k}</option>)}</select>
    </label>
  )
}

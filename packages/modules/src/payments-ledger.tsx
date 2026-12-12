import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useRows, PageHeader, Button, Link, Modal, money, fmtDate, todayISO, download, waLink, mailLink, SELLER, C, getEntity, save, useAuth, permsFor, QR, upiLink, getBusinessUpi, UPI_RE } from '@tb/core'
import { MODES } from './common'
import { allocate, saveSplit } from './payments'
import { statementText, UPI_MAX } from './collect'

type R = Record<string, any>
type Entry = { id: string; date: string; kind: 'Invoice' | 'Receipt' | 'TDS' | 'Credit note' | 'Debit note' | 'Advance' | 'Refund' | 'Write-off'; ref: string; detail: string; debit: number; credit: number; to?: string }

/** Start of the Indian financial year (1 April) that `iso` falls in. */
const fyStart = (iso: string) => { const y = +iso.slice(0, 4), m = +iso.slice(5, 7); return `${m <= 3 ? y - 1 : y}-04-01` }
const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`

/** Every invoice, receipt, TDS deduction, credit and debit note, and advance for one customer, with a running balance.
 *  An advance is credited when it arrives; setting it against an invoice later moves no money, so it adds no line. */
export function customerEntries(customerId: string, invoices: R[], payments: R[], credits: R[], debits: R[] = [], advances: R[] = [], writeOffs: R[] = []): Entry[] {
  const mine = invoices.filter((i) => i.customer === customerId), num = new Map(mine.map((i) => [i.id, String(i.number)]))
  const out: Entry[] = []
  for (const i of mine) out.push({ id: `i-${i.id}`, date: i.date, kind: 'Invoice', ref: i.number, detail: `Due ${fmtDate(i.dueDate)}`, debit: +i.total || 0, credit: 0, to: '/m/payments/e/invoices' })
  for (const p of payments.filter((p) => num.has(p.invoice))) {
    out.push({ id: `p-${p.id}`, date: p.date, kind: 'Receipt', ref: p.code, detail: `${p.mode}${p.reference ? ` ${p.reference}` : ''} against ${num.get(p.invoice)}`, debit: 0, credit: +p.amount || 0, to: '/m/payments/e/payments' })
    if (+p.tds > 0) out.push({ id: `t-${p.id}`, date: p.date, kind: 'TDS', ref: p.code, detail: `TDS${p.tdsSection ? ` u/s ${p.tdsSection}` : ''} on ${num.get(p.invoice)}${p.form16a === 'Received' ? ', Form 16A received' : ', Form 16A pending'}`, debit: 0, credit: +p.tds, to: '/m/payments/e/payments' })
  }
  for (const c of credits.filter((c) => num.has(c.invoice))) out.push({ id: `c-${c.id}`, date: c.date, kind: 'Credit note', ref: c.number, detail: `${c.reason} on ${num.get(c.invoice)}`, debit: 0, credit: +c.total || 0, to: '/m/payments/e/creditNotes' })
  for (const d of debits.filter((d) => num.has(d.invoice))) out.push({ id: `d-${d.id}`, date: d.date, kind: 'Debit note', ref: d.number, detail: `${d.reason} on ${num.get(d.invoice)}`, debit: +d.total || 0, credit: 0, to: '/m/payments/e/debitNotes' })
  for (const a of advances.filter((a) => a.customer === customerId)) {
    const used = (a.uses ?? []).map((u: R) => num.get(u.invoice)).filter(Boolean)
    out.push({ id: `a-${a.id}`, date: a.date, kind: 'Advance', ref: a.code, detail: `${a.mode}${a.reference ? ` ${a.reference}` : ''}, advance${used.length ? `, set against ${used.join(', ')}` : ''}`, debit: 0, credit: +a.amount || 0, to: '/m/payments/e/advances' })
    if (+a.refunded > 0) out.push({ id: `ar-${a.id}`, date: a.refundedOn || a.date, kind: 'Refund', ref: a.code, detail: 'Advance paid back', debit: +a.refunded, credit: 0, to: '/m/payments/e/advances' })
  }
  for (const w of writeOffs.filter((w) => num.has(w.invoice))) out.push({ id: `w-${w.id}`, date: w.date, kind: 'Write-off', ref: num.get(w.invoice)!, detail: `${w.reason} written off`, debit: 0, credit: +w.amount || 0, to: '/m/payments/e/writeOffs' })
  const rank = { 'Write-off': 7, Invoice: 0, 'Debit note': 1, 'Credit note': 2, Advance: 3, Receipt: 4, TDS: 5, Refund: 6 }
  return out.sort((a, b) => a.date.localeCompare(b.date) || rank[a.kind] - rank[b.kind])
}

/** Customer ledger / statement of account: what Swipe calls the payment ledger, printable and shareable. */
export function CustomerLedger() {
  const customers = useRows('customers'), invoices = useRows('invoices'), payments = useRows('payments'), credits = useRows('creditNotes'), dnotes = useRows('debitNotes'), advances = useRows('advances'), wos = useRows('writeOffs')
  const [params, setParams] = useSearchParams()
  const today = todayISO()
  const owing = useMemo(() => customers.map((c) => ({ c, due: invoices.filter((i) => i.customer === c.id).reduce((a, i) => a + (+i.balance || 0), 0) })).sort((a, b) => b.due - a.due), [customers, invoices])
  const sel = params.get('c') ?? owing[0]?.c.id
  const [from, setFrom] = useState(fyStart(today))
  const c = customers.find((x) => x.id === sel)
  const all = useMemo(() => (sel ? customerEntries(sel, invoices, payments, credits, dnotes, advances, wos) : []), [sel, invoices, payments, credits, dnotes, advances, wos])
  const before = all.filter((e) => e.date < from), rows = all.filter((e) => e.date >= from && e.date <= today)
  const opening = before.reduce((a, e) => a + e.debit - e.credit, 0)
  let run = opening
  const lines = rows.map((e) => { run += e.debit - e.credit; return { ...e, balance: run } })
  const debits = rows.reduce((a, e) => a + e.debit, 0), credit = rows.reduce((a, e) => a + e.credit, 0), closing = opening + debits - credit
  const overdue = invoices.filter((i) => i.customer === sel && i.status === 'Overdue').reduce((a, i) => a + (+i.balance || 0), 0)
  const [msg, setMsg] = useState('')
  // Scan-to-pay for everything open, printed on the statement when the business has saved its UPI ID in Settings and the total is within the UPI limit.
  const dueAll = Math.round(invoices.filter((i) => i.customer === sel).reduce((a, i) => a + Math.max(0, +i.balance || 0), 0) * 100) / 100
  const vpa = getBusinessUpi(), upiReady = UPI_RE.test(vpa)
  const payQr = upiReady && dueAll > 0 && dueAll <= UPI_MAX && c ? upiLink({ vpa, amount: dueAll, note: `Statement ${c.name}`.slice(0, 60) }) : ''
  // One payment covering several invoices: split it, the invoice due first taking money first.
  const { user } = useAuth()
  const canPay = !!user && !!getEntity('payments') && permsFor(getEntity('payments')!, user.role).includes('create')
  const [pay, setPay] = useState<{ amount: string; date: string; mode: string; reference: string } | null>(null)
  const split = pay && sel ? allocate(sel, +pay.amount || 0) : null
  const payErr = !pay ? null : !(+pay.amount > 0) ? 'Enter the amount received.' : !pay.date ? 'Pick the date it was received.' : pay.mode !== 'Cash' && !pay.reference.trim() ? 'Add the UTR, cheque number or UPI reference.' : null
  const recordPay = () => {
    if (!pay || !sel || payErr || !user) return
    const r = saveSplit(sel, { amount: +pay.amount, date: pay.date, mode: pay.mode, reference: pay.reference.trim() }, (k, row) => { const e = getEntity(k); if (e) save(e, row, user.name) })
    setPay(null)
    flash(`Recorded against ${r.parts.length} ${r.parts.length === 1 ? 'invoice' : 'invoices'}${r.extra ? `, ${money(r.extra)} kept as an advance` : ''}`)
  }
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 2400) }

  const csv = () => {
    const out = [['Date', 'Type', 'Reference', 'Details', 'Debit', 'Credit', 'Balance'], [from, 'Opening balance', '', '', '', '', opening.toFixed(2)],
      ...lines.map((e) => [e.date, e.kind, e.ref, e.detail, e.debit ? e.debit.toFixed(2) : '', e.credit ? e.credit.toFixed(2) : '', e.balance.toFixed(2)]), [today, 'Closing balance', '', '', debits.toFixed(2), credit.toFixed(2), closing.toFixed(2)]]
    download(`Ledger_${String(c?.name ?? 'customer').replace(/\W+/g, '_')}_${from}_to_${today}.csv`, out.map((r) => r.map(q).join(',')).join('\n'))
    flash('Ledger downloaded')
  }
  const share = (how: 'wa' | 'mail') => {
    if (!c) return
    const body = statementText(c.id, invoices)
    const url = how === 'wa' ? (c.phone ? waLink(c.phone, body) : '') : c.email ? mailLink(c.email, `Statement of account from ${SELLER.name}`, body) : ''
    if (url) { window.open(url, '_blank', 'noopener'); flash('Opened with the statement typed in. Press send there.') } else flash(how === 'wa' ? 'Add a phone number to this customer first' : 'Add an email to this customer first')
  }

  return (
    <div className="fade-in">
      <PageHeader kicker="Customer Payment Manager" title="Customer ledger"
        subtitle="Every invoice, receipt, TDS deduction, credit and debit note and advance for one customer, with the balance after each. Record one payment that covers several invoices, print it, download it for your CA, or send the open items on WhatsApp."
        actions={<>
          <Button onClick={() => window.print()}>Print</Button>
          <Button onClick={csv}>Download CSV</Button>
          {canPay && sel && <Button onClick={() => setPay({ amount: String(Math.max(0, Math.round(invoices.filter((i) => i.customer === sel).reduce((a, i) => a + (+i.balance || 0), 0)))), date: today, mode: 'NEFT', reference: '' })}>Record a payment</Button>}
          <Button variant="primary" onClick={() => share('wa')}>Send statement on WhatsApp</Button>
        </>} />
      <Modal open={!!pay} onClose={() => setPay(null)} title={`Payment from ${c?.name ?? 'customer'}`}
        footer={<><Button onClick={() => setPay(null)}>Cancel</Button><Button variant="primary" disabled={!!payErr} onClick={recordPay}>Record payment</Button></>}>
        {pay && <div className="space-y-3 text-[13px]">
          <p className="text-mute">For one transfer that covers several invoices. It is set against the invoice due first, then the next. Anything over what is due is kept as their advance.</p>
          <div className="grid grid-cols-2 gap-3">
            <label><span className="kicker">Amount received (₹)</span><input className="input mt-1" inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value.replace(/[^\d.]/g, '') })} /></label>
            <label><span className="kicker">Received on</span><input type="date" className="input mt-1" value={pay.date} max={today} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></label>
            <label><span className="kicker">Mode</span><select className="input mt-1" value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })}>{MODES.map((m) => <option key={m}>{m}</option>)}</select></label>
            <label><span className="kicker">UTR / cheque / UPI ref</span><input className="input mt-1" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} placeholder={pay.mode === 'Cash' ? 'Not needed for cash' : ''} /></label>
          </div>
          {split && (split.parts.length > 0 || split.extra > 0) && <table className="tbl w-full"><tbody>
            {split.parts.map((p) => <tr key={p.invoice}><td className="mono">{p.number}</td><td className="text-mute">{p.clears ? 'Paid in full' : 'Part payment'}</td><td className="num mono">{money(p.amount)}</td></tr>)}
            {split.extra > 0 && <tr><td colSpan={2} className="text-mute">Kept as advance</td><td className="num mono">{money(split.extra)}</td></tr>}
          </tbody></table>}
          {payErr && <p style={{ color: C.bad }}>{payErr}</p>}
        </div>}
      </Modal>
      {msg && <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-2.5 text-[13px] text-paper shadow-lg">{msg}</div>}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="min-w-[260px] flex-1 sm:max-w-sm"><span className="kicker">Customer</span>
          <select className="input mt-1" value={sel} onChange={(e) => setParams({ c: e.target.value }, { replace: true })}>
            {owing.map(({ c, due }) => <option key={c.id} value={c.id}>{c.name}{due > 0 ? ` · ${money(due)} due` : ''}</option>)}
          </select>
        </label>
        <label><span className="kicker">From</span><input type="date" className="input mt-1" value={from} max={today} onChange={(e) => setFrom(e.target.value || fyStart(today))} /></label>
        <button className="pb-2 text-[13px] text-accent-ink hover:underline" onClick={() => share('mail')}>Email instead</button>
        {!upiReady && dueAll > 0 && <Link to="/settings" className="pb-2 text-[13px] text-accent-ink hover:underline">Add your UPI ID to print a scan-to-pay QR</Link>}
        {sel && <Link to={`/m/payments/p/customer-360?c=${sel}`} className="pb-2 text-[13px] text-accent-ink hover:underline">Customer 360 →</Link>}
      </div>

      <div id="print-sheet" className="card overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <p className="kicker">Statement of account</p>
            <p className="mt-1 text-[17px] font-semibold">{c?.name ?? 'Pick a customer'}</p>
            <p className="text-[12.5px] text-mute">{[c?.city, c?.gstin ? `GSTIN ${c.gstin}` : ''].filter(Boolean).join(' · ')}</p>
            <p className="mt-1 text-[12.5px] text-mute">{fmtDate(from)} to {fmtDate(today)} · from {SELLER.name}</p>
          </div>
          <div className="grid grid-cols-3 gap-6 text-right">
            <div><p className="kicker">Opening</p><p className="mono mt-1 text-[15px]">{money(opening)}</p></div>
            <div><p className="kicker">Closing</p><p className="mono mt-1 text-[22px] font-semibold">{money(closing)}</p>{closing < -0.5 && <p className="text-[12px] text-mute">Their advance with you</p>}</div>
            <div><p className="kicker">Overdue now</p><p className="mono mt-1 text-[15px]" style={{ color: overdue > 0 ? C.bad : undefined }}>{money(overdue)}</p></div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="tbl w-full">
            <thead><tr><th>Date</th><th>Type</th><th>Reference</th><th className="hidden lg:table-cell">Details</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Balance</th></tr></thead>
            <tbody>
              <tr><td className="mono">{fmtDate(from)}</td><td colSpan={3} className="text-mute">Opening balance</td><td /><td /><td className="num mono">{money(opening)}</td></tr>
              {lines.map((e) => (
                <tr key={e.id}>
                  <td className="mono whitespace-nowrap">{fmtDate(e.date)}</td>
                  <td>{e.kind}</td>
                  <td className="mono">{e.to ? <Link to={e.to} className="hover:underline">{e.ref}</Link> : e.ref}</td>
                  <td className="hidden max-w-[360px] truncate text-mute lg:table-cell">{e.detail}</td>
                  <td className="num mono">{e.debit ? money(e.debit) : ''}</td>
                  <td className="num mono" style={{ color: e.credit ? C.good : undefined }}>{e.credit ? money(e.credit) : ''}</td>
                  <td className="num mono">{money(e.balance)}</td>
                </tr>
              ))}
              {lines.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-mute">Nothing in this period.</td></tr>}
              <tr className="font-semibold"><td colSpan={4}>Closing balance as on {fmtDate(today)}</td><td className="num mono">{money(debits)}</td><td className="num mono">{money(credit)}</td><td className="num mono">{money(closing)}</td></tr>
            </tbody>
          </table>
        </div>
        {payQr && <div className="flex items-center gap-4 border-t border-line px-5 py-4">
          <div className="rounded-lg border border-line p-1"><QR text={payQr} size={104} label={`UPI QR for ${money(dueAll)}`} /></div>
          <p className="text-[13px]">Scan with any UPI app to pay the <b>{money(dueAll)}</b> open now.<br /><span className="text-mute">UPI ID {vpa}. Or pay by NEFT to the account on the invoice.</span></p>
        </div>}
        <p className="border-t border-line px-5 py-3 text-[12px] text-mute">TDS shown as a credit is what {c?.name ?? 'the customer'} deducted and deposits with the tax department in your name. Please confirm this balance or tell us of any difference.</p>
      </div>
    </div>
  )
}

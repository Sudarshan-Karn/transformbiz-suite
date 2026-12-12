import { useMemo, useState } from 'react'
import { useRows, refLabel, PageHeader, Panel, BarRows, MetricRow, Button, Link, C, money, moneyCompact, fmtDate, todayISO, download, getRows } from '@tb/core'

/** Collection report: what came in during a month, by mode and by customer, with the Section 269ST cash check. */

type R = Record<string, any>
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const monthName = (m: string) => `${MON[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`
const prevMonth = (m: string) => { const y = +m.slice(0, 4), n = +m.slice(5, 7); return n === 1 ? `${y - 1}-12` : `${y}-${String(n - 1).padStart(2, '0')}` }
const csvQ = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }

/** Section 269ST: no one may take ₹2 lakh or more in cash from one person in a day. The penalty under section 271DA equals the amount taken. */
export const CASH_LIMIT = 200000

/** Every receipt in a month: payments against invoices and advances, one line each. */
export function receiptsOf(month: string, payments: R[] = getRows('payments'), advances: R[] = getRows('advances'), invoices: R[] = getRows('invoices')) {
  const custOf = (id: string) => invoices.find((i) => i.id === id)?.customer as string | undefined
  return [
    ...payments.filter((p) => String(p.date).startsWith(month)).map((p) => ({ id: p.id, date: p.date as string, code: p.code as string, customer: custOf(p.invoice) ?? '', against: refLabel('invoices', p.invoice), mode: (p.mode as string) || 'Other', reference: (p.reference as string) || '', amount: +p.amount || 0, tds: +p.tds || 0 })),
    ...advances.filter((a) => String(a.date).startsWith(month)).map((a) => ({ id: a.id, date: a.date as string, code: a.code as string, customer: a.customer as string, against: 'Advance', mode: (a.mode as string) || 'Other', reference: (a.reference as string) || '', amount: +a.amount || 0, tds: 0 })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code))
}

/** Days on which one customer paid ₹2 lakh or more in cash, all receipts of that day added together. */
export function cashBreaches(rows: { date: string; customer: string; mode: string; amount: number }[]) {
  const by = new Map<string, { date: string; customer: string; amount: number; n: number }>()
  for (const r of rows.filter((r) => r.mode === 'Cash')) { const k = `${r.date}|${r.customer}`, x = by.get(k) ?? { date: r.date, customer: r.customer, amount: 0, n: 0 }; x.amount += r.amount; x.n++; by.set(k, x) }
  return [...by.values()].filter((x) => x.amount >= CASH_LIMIT).sort((a, b) => b.date.localeCompare(a.date))
}

/** The receipts register as CSV, for the CA or for matching against the bank statement. */
export function receiptsCsv(month: string) {
  const rows = receiptsOf(month)
  const head = ['Date', 'Receipt no.', 'Customer', 'GSTIN', 'Against', 'Mode', 'Reference', 'Amount received', 'TDS deducted']
  const gst = (id: string) => (getRows('customers').find((c) => c.id === id)?.gstin as string) ?? ''
  const lines = rows.map((r) => [r.date, r.code, refLabel('customers', r.customer), gst(r.customer), r.against, r.mode, r.reference, r.amount.toFixed(2), r.tds ? r.tds.toFixed(2) : ''])
  const tot = ['', '', 'Total', '', '', '', '', rows.reduce((a, r) => a + r.amount, 0).toFixed(2), rows.reduce((a, r) => a + r.tds, 0).toFixed(2)]
  return { name: `Receipts_${MON[+month.slice(5, 7) - 1]}_${month.slice(0, 4)}.csv`, text: [head, ...lines, tot].map((r) => r.map(csvQ).join(',')).join('\n') }
}

export function CollectionReport() {
  const payments = useRows('payments'), advances = useRows('advances'), invoices = useRows('invoices'), wos = useRows('writeOffs')
  const today = todayISO(), thisMonth = today.slice(0, 7)
  const months = useMemo(() => [...new Set([thisMonth, ...payments.map((p) => String(p.date).slice(0, 7)), ...advances.map((a) => String(a.date).slice(0, 7))])].filter((m) => /^\d{4}-\d{2}$/.test(m) && m <= thisMonth).sort().reverse(), [payments, advances, thisMonth])
  const [month, setMonth] = useState(thisMonth)
  const rows = useMemo(() => receiptsOf(month, payments, advances, invoices), [month, payments, advances, invoices])
  const last = useMemo(() => receiptsOf(prevMonth(month), payments, advances, invoices), [month, payments, advances, invoices])
  const total = rows.reduce((a, r) => a + r.amount, 0), lastTotal = last.reduce((a, r) => a + r.amount, 0), tds = rows.reduce((a, r) => a + r.tds, 0)
  const advIn = rows.filter((r) => r.against === 'Advance').reduce((a, r) => a + r.amount, 0)
  const written = wos.filter((w) => String(w.date).startsWith(month)).reduce((a, w) => a + (+w.amount || 0), 0)
  const delta = lastTotal > 0 ? Math.round(((total - lastTotal) / lastTotal) * 100) : undefined

  const byMode = [...rows.reduce((m, r) => m.set(r.mode, (m.get(r.mode) ?? 0) + r.amount), new Map<string, number>())].sort((a, b) => b[1] - a[1])
  const byCust = [...rows.reduce((m, r) => { const x = m.get(r.customer) ?? { c: r.customer, amount: 0, tds: 0, n: 0 }; x.amount += r.amount; x.tds += r.tds; x.n++; return m.set(r.customer, x) }, new Map<string, { c: string; amount: number; tds: number; n: number }>()).values()].sort((a, b) => b.amount - a.amount)
  const breaches = cashBreaches(rows)
  const [msg, setMsg] = useState('')
  const csv = () => { const f = receiptsCsv(month); download(f.name, f.text, 'text/csv'); setMsg('Receipts register downloaded'); setTimeout(() => setMsg(''), 2200) }

  return (
    <div className="fade-in">
      <PageHeader kicker="Customer Payment Manager" title="Collection report"
        subtitle="Money received in a month, by payment mode and by customer, with TDS deducted and advances taken. Download the receipts register for your CA or to match against the bank statement."
        actions={<>
          <select aria-label="Month" className="input !w-auto" value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select>
          <Button variant="primary" onClick={csv} disabled={rows.length === 0}>Download receipts register</Button>
        </>} />
      {msg && <div role="status" className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-2.5 text-[13px] text-paper shadow-lg">{msg}</div>}

      <MetricRow className="mb-5" metrics={[
        { label: `Received in ${monthName(month)}`, value: moneyCompact(total), delta, deltaLabel: `vs ${monthName(prevMonth(month))}`, icon: 'wallet', tone: 'green' },
        { label: 'Receipts', value: String(rows.length), sub: `${byCust.length} customer${byCust.length === 1 ? '' : 's'}`, icon: 'receipt' },
        { label: 'TDS deducted', value: moneyCompact(tds), sub: 'Claim it once it shows in your 26AS', icon: 'scale', tone: tds > 0 ? 'amber' : undefined },
        { label: 'Advances received', value: moneyCompact(advIn), sub: 'Not yet set against an invoice', icon: 'cash' },
        { label: 'Written off', value: moneyCompact(written), sub: 'Small balances and bad debts', icon: 'file', to: '/m/payments/e/writeOffs' },
      ]} />

      {breaches.length > 0 && <div className="card mb-5 border-l-4 p-4" style={{ borderLeftColor: C.bad }}>
        <p className="text-[14px] font-semibold">Cash of ₹2 lakh or more from one customer in a day</p>
        <p className="mt-1 text-[13px] text-mute">Section 269ST of the Income Tax Act bars taking ₹2 lakh or more in cash from one person in a day. The penalty under section 271DA equals the amount taken. Talk to your CA about these days.</p>
        <ul className="mt-2 space-y-1 text-[13px]">{breaches.map((b) => <li key={`${b.date}${b.customer}`}><b>{refLabel('customers', b.customer)}</b> · {fmtDate(b.date)} · <span className="mono">{money(b.amount)}</span> in {b.n} receipt{b.n === 1 ? '' : 's'}</li>)}</ul>
      </div>}

      <div className="grid gap-5 lg:grid-cols-5">
        <Panel title="By payment mode" kicker={rows.length ? `${byMode.length} mode${byMode.length === 1 ? '' : 's'}` : 'Nothing received'} className="lg:col-span-2">
          {byMode.length === 0 ? <p className="py-6 text-center text-[13.5px] text-mute">No receipts in {monthName(month)}.</p>
            : <BarRows format={moneyCompact} color={C.good} rows={byMode.map(([mode, v]) => ({ label: mode, value: v, right: <>{moneyCompact(v)} <span className="text-faint">· {Math.round((v / (total || 1)) * 100)}%</span></> }))} />}
        </Panel>
        <Panel title="By customer" kicker={byCust.length ? `Top ${Math.min(byCust.length, 10)}` : ''} className="lg:col-span-3" pad={false}>
          {byCust.length === 0 ? <p className="py-6 text-center text-[13.5px] text-mute">No receipts in {monthName(month)}.</p> : (
            <table className="tbl w-full">
              <thead><tr><th>Customer</th><th className="num">Receipts</th><th className="num">Received</th><th className="num">TDS</th></tr></thead>
              <tbody>
                {byCust.slice(0, 10).map((x) => <tr key={x.c}><td><Link to={`/m/payments/p/ledger?c=${x.c}`} className="hover:underline">{refLabel('customers', x.c)}</Link></td><td className="num mono">{x.n}</td><td className="num mono">{money(x.amount)}</td><td className="num mono">{x.tds ? money(x.tds) : ''}</td></tr>)}
                <tr className="font-semibold"><td>Total</td><td className="num mono">{rows.length}</td><td className="num mono">{money(total)}</td><td className="num mono">{tds ? money(tds) : ''}</td></tr>
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </div>
  )
}

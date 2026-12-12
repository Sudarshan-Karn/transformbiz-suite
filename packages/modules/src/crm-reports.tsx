import { useMemo, useState } from 'react'
import { useRows, getEntity, Link, Panel, PageHeader, MetricRow, BarRows, Spark, moneyCompact, money, download, todayISO, fmtDate, MONTHS } from '@tb/core'

type R = Record<string, any>
const tagsOf = (c: R) => String(c.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean)
/** 'YYYY-MM' for a month counted from now (0 = this month, 1 = last month), in local time. */
const monthAgo = (k: number) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, m: d.getMonth(), y: d.getFullYear() } }
const csvCell = (v: unknown) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0)

/** Who buys, how much, from where, and who has stopped buying: the customer reports a CRM owner looks at each month. */
export function CustomerReports() {
  const customers = useRows('customers'), invoices = useRows('invoices')
  const [months, setMonths] = useState(6)
  const hasTags = !!getEntity('customers')?.fields.some((f) => f.key === 'tags')
  const [by, setBy] = useState<'city' | 'type' | 'tag'>('city')

  const r = useMemo(() => {
    const from = `${monthAgo(months - 1).key}-01`, prevFrom = `${monthAgo(2 * months - 1).key}-01`, today = todayISO()
    const value = (i: R) => +i.amount || +i.total || 0
    const inP = invoices.filter((i) => i.date >= from && i.date <= today), inPrev = invoices.filter((i) => i.date >= prevFrom && i.date < from)
    const first = new Map<string, string>()
    for (const i of invoices) if (i.customer && (!first.has(i.customer) || i.date < first.get(i.customer)!)) first.set(i.customer, i.date)
    const per = new Map<string, { rev: number; n: number; last: string }>()
    for (const i of inP) { const x = per.get(i.customer) ?? { rev: 0, n: 0, last: '' }; x.rev += value(i); x.n++; if (i.date > x.last) x.last = i.date; per.set(i.customer, x) }
    const revenue = inP.reduce((a, i) => a + value(i), 0), prevRevenue = inPrev.reduce((a, i) => a + value(i), 0)
    const active = per.size, repeat = [...per.values()].filter((x) => x.n >= 2).length
    const fresh = [...first.entries()].filter(([, d]) => d >= from && d <= today).map(([id]) => id)
    const cust = (id: string) => customers.find((c) => c.id === id)
    const top = [...per.entries()].sort((a, b) => b[1].rev - a[1].rev).slice(0, 10).map(([id, x]) => ({ c: cust(id), ...x })).filter((x) => x.c)
    // customers who bought in the previous period but not in this one
    const prevBuyers = new Map<string, number>()
    for (const i of inPrev) prevBuyers.set(i.customer, (prevBuyers.get(i.customer) ?? 0) + value(i))
    const lapsed = [...prevBuyers.entries()].filter(([id]) => !per.has(id)).sort((a, b) => b[1] - a[1]).map(([id, rev]) => ({ c: cust(id), rev, last: invoices.filter((i) => i.customer === id).map((i) => String(i.date)).sort().pop() })).filter((x) => x.c)
    const months12: { key: string; label: string; rev: number; fresh: number }[] = []
    for (let k = months - 1; k >= 0; k--) {
      const { key, m, y } = monthAgo(k)
      months12.push({ key, label: `${MONTHS[m]} ${String(y).slice(2)}`, rev: inP.filter((i) => String(i.date).startsWith(key)).reduce((a, i) => a + value(i), 0), fresh: fresh.filter((id) => first.get(id)!.startsWith(key)).length })
    }
    return { from, revenue, prevRevenue, active, repeat, fresh, top, lapsed, per, months: months12, cust }
  }, [customers, invoices, months])

  const groups = useMemo(() => {
    const g = new Map<string, { rev: number; n: number }>()
    for (const [id, x] of r.per) {
      const c = r.cust(id); if (!c) continue
      const keys = by === 'tag' ? (tagsOf(c).length ? tagsOf(c) : ['No tag']) : [String(c[by] || 'Not set')]
      for (const k of keys) { const y = g.get(k) ?? { rev: 0, n: 0 }; y.rev += x.rev; y.n++; g.set(k, y) }
    }
    return [...g.entries()].sort((a, b) => b[1].rev - a[1].rev)
  }, [r, by])

  const change = r.prevRevenue > 0 ? Math.round(((r.revenue - r.prevRevenue) / r.prevRevenue) * 100) : null
  const label = by === 'tag' ? 'Tag' : by === 'type' ? 'Customer type' : 'City'
  const exportGroups = () => download(`customers-by-${by}-${todayISO()}.csv`, [[label, 'Customers', 'Sales before GST', 'Share %'].join(','), ...groups.map(([k, x]) => [k, x.n, Math.round(x.rev), pct(x.rev, r.revenue)].map(csvCell).join(','))].join('\n'))
  const to360 = (id: string) => `/m/sales/p/customer-360?c=${id}`

  return (
    <div className="fade-in space-y-5">
      <PageHeader kicker="Customer reports" title="Who buys, and how much"
        subtitle={`Sales before GST from ${fmtDate(r.from)} to today, with the same length of time before it for comparison.`}
        actions={<div className="flex gap-1.5" role="group" aria-label="Period">{[3, 6, 12].map((m) => <button key={m} onClick={() => setMonths(m)} aria-pressed={months === m} className={`rounded-full border px-3 py-1 text-[12.5px] font-medium ${months === m ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line2 text-mute hover:text-ink'}`}>{m} months</button>)}</div>} />

      <MetricRow metrics={[
        { label: 'Sales', value: moneyCompact(r.revenue), sub: change == null ? 'No sales in the period before' : `${change >= 0 ? 'Up' : 'Down'} ${Math.abs(change)}% on the period before`, icon: 'trend', tone: change != null && change < 0 ? 'red' : undefined, spark: r.months.map((m) => m.rev) },
        { label: 'Customers who bought', value: String(r.active), sub: `of ${customers.length} on your list`, icon: 'users' },
        { label: 'New customers', value: String(r.fresh.length), sub: 'First invoice in this period', icon: 'target' },
        { label: 'Bought again', value: `${pct(r.repeat, r.active)}%`, sub: `${r.repeat} of ${r.active} bought more than once`, icon: 'check' },
        { label: 'Stopped buying', value: String(r.lapsed.length), sub: r.lapsed.length ? `${moneyCompact(r.lapsed.reduce((a, x) => a + x.rev, 0))} bought in the period before` : 'Everyone came back', icon: 'alert', tone: r.lapsed.length ? 'amber' : undefined },
      ]} />

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Top customers" kicker={`${pct(r.top.reduce((a, x) => a + x.rev, 0), r.revenue)}% of sales from these ${r.top.length}`}>
          {r.top.length === 0 ? <p className="py-6 text-center text-[13.5px] text-mute">No invoices in this period.</p>
            : <BarRows format={moneyCompact} rows={r.top.map((x) => ({ label: x.c!.name, value: x.rev, sub: `${x.n} invoice${x.n === 1 ? '' : 's'} · last ${fmtDate(x.last)}`, right: <Link className="text-[12px] text-accent-ink hover:underline" to={to360(x.c!.id)}>Open</Link> }))} />}
        </Panel>
        <Panel title={`Sales by ${label.toLowerCase()}`} kicker={`${groups.length} group${groups.length === 1 ? '' : 's'}`}
          action={<div className="flex items-center gap-3"><select className="input !w-auto !py-1 !text-[12.5px]" value={by} onChange={(e) => setBy(e.target.value as typeof by)} aria-label="Group by"><option value="city">City</option><option value="type">Customer type</option>{hasTags && <option value="tag">Tag</option>}</select>{groups.length > 0 && <button className="text-[12.5px] text-accent-ink hover:underline" onClick={exportGroups}>Export</button>}</div>}>
          {groups.length === 0 ? <p className="py-6 text-center text-[13.5px] text-mute">No invoices in this period.</p>
            : <BarRows format={moneyCompact} rows={groups.slice(0, 10).map(([k, x]) => ({ label: k, value: x.rev, sub: `${x.n} customer${x.n === 1 ? '' : 's'} · ${pct(x.rev, r.revenue)}% of sales` }))} />}
          {by === 'tag' && <p className="mt-3 text-[12px] text-faint">A customer with several tags counts in each of them.</p>}
        </Panel>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Month by month" kicker="Sales and new customers">
          <div className="mb-3"><Spark data={r.months.map((m) => m.rev)} w={520} h={60} /></div>
          <ul className="divide-y divide-line">
            {[...r.months].reverse().map((m) => <li key={m.key} className="flex items-center justify-between py-2 text-[13px]"><span>{m.label}</span><span className="text-mute">{m.fresh ? `${m.fresh} new · ` : ''}<span className="mono text-ink">{money(m.rev)}</span></span></li>)}
          </ul>
        </Panel>
        <Panel title="Stopped buying" kicker="Bought in the period before, nothing since" pad={false}>
          {r.lapsed.length === 0 ? <p className="py-6 text-center text-[13.5px] text-mute">Every customer from the period before has bought again.</p> : (
            <ul className="px-5">
              {r.lapsed.slice(0, 8).map((x, k, a) => (
                <li key={x.c!.id} className={`flex items-center gap-3 py-3 ${k === a.length - 1 ? '' : 'border-b border-line'}`}>
                  <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{x.c!.name}</p><p className="text-[12px] text-mute">{moneyCompact(x.rev)} before · last invoice {fmtDate(x.last)}</p></div>
                  <Link className="btn btn-ghost !px-2.5 !py-1 !text-[12px]" to={to360(x.c!.id)}>Win back</Link>
                </li>))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  )
}

// KPI tracker: a library of common metrics for Indian small and mid-sized businesses, ready to add to the scorecard.
import { useMemo, useState } from 'react'
import { useRows, Panel, Brief, Hl, Badge, Modal, Button, Link, todayISO, useDataVersion } from '@tb/core'
import { Page, Mini, Nothing, useDesk, plural, type R } from './desk'
import { explore } from './kpi-pages'

type Lib = { name: string; category: string; unit: string; low?: boolean; frequency: 'Daily' | 'Weekly' | 'Monthly'; goal: number; why: string; for: string[]; formula?: string }

export const INDUSTRIES = ['Manufacturing', 'Trading & distribution', 'Services', 'Retail', 'Logistics']
const ALL = INDUSTRIES

// Suggested goals are common starting points for small Indian businesses, to be changed to fit each one.
export const LIBRARY: Lib[] = [
  // Sales
  { name: 'Monthly revenue', category: 'Sales', unit: '₹ Lakh', frequency: 'Weekly', goal: 100, why: 'Sales booked this month against plan.', for: ALL },
  { name: 'New customers', category: 'Sales', unit: 'Customers', frequency: 'Monthly', goal: 10, why: 'First-time buyers won this month.', for: ALL },
  { name: 'Lead conversion rate', category: 'Sales', unit: '%', frequency: 'Weekly', goal: 20, why: 'Share of enquiries that became orders.', for: ['Manufacturing', 'Trading & distribution', 'Services'] },
  { name: 'Average deal size', category: 'Sales', unit: '₹ Lakh', frequency: 'Monthly', goal: 3, why: 'Value of a typical order.', for: ['Manufacturing', 'Trading & distribution', 'Services'] },
  { name: 'Quotes sent', category: 'Sales', unit: 'Quotes', frequency: 'Weekly', goal: 25, why: 'Quotations sent out, an early sign of next month\'s sales.', for: ['Manufacturing', 'Trading & distribution', 'Services'] },
  { name: 'Repeat order rate', category: 'Sales', unit: '%', frequency: 'Monthly', goal: 60, why: 'Share of revenue from customers who ordered before.', for: ['Manufacturing', 'Trading & distribution', 'Retail'] },
  { name: 'Dealer count active', category: 'Sales', unit: 'Dealers', frequency: 'Monthly', goal: 40, why: 'Dealers and distributors who ordered this month.', for: ['Manufacturing', 'Trading & distribution'] },
  { name: 'Average bill value', category: 'Sales', unit: '₹', frequency: 'Daily', goal: 850, why: 'Spend per bill at the counter.', for: ['Retail'] },
  { name: 'Footfall', category: 'Sales', unit: 'Visitors', frequency: 'Daily', goal: 300, why: 'People walking into the store.', for: ['Retail'] },
  { name: 'Walk-in conversion', category: 'Sales', unit: '%', frequency: 'Daily', goal: 35, why: 'Share of visitors who bought something.', for: ['Retail'] },
  { name: 'Billable utilisation', category: 'Sales', unit: '%', frequency: 'Weekly', goal: 75, why: 'Share of team hours billed to clients.', for: ['Services'] },
  // Finance
  { name: 'Gross margin', category: 'Finance', unit: '%', frequency: 'Monthly', goal: 30, why: 'What is left of sales after the cost of goods.', for: ALL },
  { name: 'Collection efficiency', category: 'Finance', unit: '%', frequency: 'Weekly', goal: 90, why: 'Share of billed money actually collected.', for: ALL },
  { name: 'Days sales outstanding', category: 'Finance', unit: 'Days', low: true, frequency: 'Weekly', goal: 45, why: 'Average days customers take to pay.', for: ALL },
  { name: 'Overdue receivables', category: 'Finance', unit: '₹ Lakh', low: true, frequency: 'Weekly', goal: 10, why: 'Money owed past its due date.', for: ALL },
  { name: 'Cash in bank', category: 'Finance', unit: '₹ Lakh', frequency: 'Weekly', goal: 25, why: 'Cash available across bank accounts.', for: ALL },
  { name: 'Days payable outstanding', category: 'Finance', unit: 'Days', frequency: 'Monthly', goal: 45, why: 'Average days you take to pay suppliers.', for: ['Manufacturing', 'Trading & distribution', 'Retail'] },
  { name: 'Net profit margin', category: 'Finance', unit: '%', frequency: 'Monthly', goal: 10, why: 'Profit after every cost, as a share of sales.', for: ALL },
  { name: 'GST filed on time', category: 'Finance', unit: '%', frequency: 'Monthly', goal: 100, why: 'Returns filed by the due date, to avoid late fees.', for: ALL },
  // Operations
  { name: 'On-time delivery', category: 'Operations', unit: '%', frequency: 'Daily', goal: 95, why: 'Orders delivered by the promised date.', for: ['Manufacturing', 'Trading & distribution', 'Logistics'] },
  { name: 'Order fulfilment rate', category: 'Operations', unit: '%', frequency: 'Daily', goal: 98, why: 'Orders shipped complete, with nothing short.', for: ['Manufacturing', 'Trading & distribution', 'Retail'] },
  { name: 'Machine downtime', category: 'Operations', unit: '%', low: true, frequency: 'Daily', goal: 4, why: 'Share of planned hours machines stood idle.', for: ['Manufacturing'] },
  { name: 'Overall equipment effectiveness (OEE)', category: 'Operations', unit: '%', frequency: 'Weekly', goal: 65, why: 'Availability times speed times quality on the shop floor.', for: ['Manufacturing'] },
  { name: 'Rejection rate', category: 'Operations', unit: '%', low: true, frequency: 'Daily', goal: 2, why: 'Share of units that failed quality checks.', for: ['Manufacturing'] },
  { name: 'Production vs plan', category: 'Operations', unit: '%', frequency: 'Daily', goal: 95, why: 'Units made against the day\'s plan.', for: ['Manufacturing'] },
  { name: 'Inventory turnover', category: 'Operations', unit: 'Times a year', frequency: 'Monthly', goal: 6, why: 'How often stock sells through in a year.', for: ['Manufacturing', 'Trading & distribution', 'Retail'] },
  { name: 'Stock-outs', category: 'Operations', unit: 'Items', low: true, frequency: 'Weekly', goal: 3, why: 'Fast-moving items that ran out.', for: ['Trading & distribution', 'Retail'] },
  { name: 'Dead stock', category: 'Operations', unit: '₹ Lakh', low: true, frequency: 'Monthly', goal: 2, why: 'Stock that has not sold in 180 days.', for: ['Manufacturing', 'Trading & distribution', 'Retail'] },
  { name: 'Vehicle utilisation', category: 'Operations', unit: '%', frequency: 'Weekly', goal: 85, why: 'Share of fleet days with a load.', for: ['Logistics'] },
  { name: 'Cost per km', category: 'Operations', unit: '₹', low: true, frequency: 'Monthly', goal: 32, why: 'Fuel, toll and upkeep per kilometre run.', for: ['Logistics'] },
  { name: 'Damage claims', category: 'Operations', unit: 'Claims', low: true, frequency: 'Monthly', goal: 2, why: 'Shipments damaged in transit.', for: ['Logistics'] },
  { name: 'Projects delivered on time', category: 'Operations', unit: '%', frequency: 'Monthly', goal: 90, why: 'Client projects finished by the agreed date.', for: ['Services'] },
  // HR
  { name: 'Employee attrition', category: 'HR', unit: '%', low: true, frequency: 'Monthly', goal: 8, why: 'Share of staff who left in the last year.', for: ALL },
  { name: 'Attendance rate', category: 'HR', unit: '%', frequency: 'Weekly', goal: 95, why: 'Days present against working days.', for: ALL },
  { name: 'Open positions', category: 'HR', unit: 'Roles', low: true, frequency: 'Monthly', goal: 2, why: 'Jobs waiting to be filled.', for: ALL },
  { name: 'Overtime hours', category: 'HR', unit: 'Hours', low: true, frequency: 'Weekly', goal: 120, why: 'Extra hours paid, a sign of short staffing.', for: ['Manufacturing', 'Logistics', 'Retail'] },
  { name: 'Training hours per person', category: 'HR', unit: 'Hours', frequency: 'Monthly', goal: 4, why: 'Learning time per employee.', for: ALL },
  { name: 'Salary cost to revenue', category: 'HR', unit: '%', low: true, frequency: 'Monthly', goal: 15, why: 'Payroll as a share of sales.', for: ALL },
  // Customer
  { name: 'Customer satisfaction (CSAT)', category: 'Customer', unit: '/5', frequency: 'Weekly', goal: 4.5, why: 'Average rating customers give after an order.', for: ALL },
  { name: 'Net Promoter Score', category: 'Customer', unit: 'pts', frequency: 'Monthly', goal: 50, why: 'How likely customers are to recommend you.', for: ALL },
  { name: 'Complaint resolution time', category: 'Customer', unit: 'Hours', low: true, frequency: 'Weekly', goal: 24, why: 'Time to close a customer complaint.', for: ALL },
  { name: 'Complaints received', category: 'Customer', unit: 'Complaints', low: true, frequency: 'Weekly', goal: 5, why: 'New complaints logged.', for: ALL },
  { name: 'Returns rate', category: 'Customer', unit: '%', low: true, frequency: 'Monthly', goal: 2, why: 'Share of sales returned.', for: ['Trading & distribution', 'Retail', 'Manufacturing'] },
  { name: 'Google rating', category: 'Customer', unit: '/5', frequency: 'Monthly', goal: 4.5, why: 'Star rating on your Google business listing.', for: ['Retail', 'Services'] },
]

type Draft = { lib: Lib; goal: string; actual: string; owner: string; frequency: string }
const num = (v: string) => v !== '' && !isNaN(+v)

export function LibraryPage() {
  const ks = useRows('kpis'), emps = useRows('employees')
  const { can, put, say, toast, user } = useDesk()
  useDataVersion()
  const [ind, setInd] = useState('All')
  const [find, setFind] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [setup, setSetup] = useState<Record<string, { on: boolean; goal: string; actual: string }> | null>(null)
  const canAdd = can('kpis', 'create') && can('kpiReadings', 'create')
  const have = useMemo(() => new Map(ks.map((k) => [String(k.name).toLowerCase(), k] as const)), [ks])
  const shown = LIBRARY.filter((l) => (ind === 'All' || l.for.includes(ind)) && (!find.trim() || `${l.name} ${l.why}`.toLowerCase().includes(find.trim().toLowerCase())))
  const fresh = shown.filter((l) => !have.has(l.name.toLowerCase()))
  const cats = [...new Set(shown.map((l) => l.category))]

  const addOne = (lib: Lib, goal: number, actual: number, frequency: string, owner?: string) => {
    const k = put('kpis', { name: lib.name, category: lib.category, unit: lib.unit, direction: lib.low ? 'Lower' : 'Higher', target: goal, actual, previous: actual, frequency, owner: owner || undefined }, 'added from the library') as R | undefined
    if (k?.id) put('kpiReadings', { kpi: k.id, date: todayISO(), value: actual, note: 'First number', by: user?.name })
  }
  const add = () => {
    if (!draft || !num(draft.goal) || !num(draft.actual)) return
    addOne(draft.lib, +draft.goal, +draft.actual, draft.frequency, draft.owner)
    say(`${draft.lib.name} added to the scorecard`); setDraft(null)
  }
  // Starter set: every metric for the chosen industry that isn't on the scorecard yet, ticked, with goals filled in.
  const starter = ind === 'All' ? [] : LIBRARY.filter((l) => l.for.includes(ind) && !have.has(l.name.toLowerCase()))
  const openSetup = () => setSetup(Object.fromEntries(starter.map((l) => [l.name, { on: true, goal: String(l.goal), actual: '' }])))
  const picked = setup ? starter.filter((l) => setup[l.name]?.on) : []
  const missing = picked.filter((l) => !num(setup![l.name].goal) || !num(setup![l.name].actual))
  const addSet = () => {
    if (!setup || !picked.length || missing.length) return
    picked.forEach((l) => addOne(l, +setup[l.name].goal, +setup[l.name].actual, l.frequency))
    say(`${plural(picked.length, 'metric')} added to the scorecard for ${ind}`); setSetup(null)
  }
  const edit = (name: string, patch: Partial<{ on: boolean; goal: string; actual: string }>) => setup && setSetup({ ...setup, [name]: { ...setup[name], ...patch } })

  return (
    <Page title="Metric library" kicker="KPI Metrics & Tracker" toast={toast}>
      <Brief kicker="Start from proven metrics">
        <Hl>{LIBRARY.length}</Hl> metrics that Indian businesses track, each with a suggested goal you can change. <Hl tone="good">{ks.length}</Hl> are on your scorecard now.
      </Brief>

      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft ? `Add ${draft.lib.name}` : ''}
        footer={<><Button onClick={() => setDraft(null)}>Cancel</Button><Button variant="primary" disabled={!draft || !num(draft.goal) || !num(draft.actual)} onClick={add}>Add to scorecard</Button></>}>
        {draft && <div className="space-y-2.5">
          <p className="text-[12.5px] text-mute">{draft.lib.why} {draft.lib.low ? 'Lower is better.' : 'Higher is better.'} The suggested goal is a common starting point; set your own.</p>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block text-[12.5px] font-medium">Goal ({draft.lib.unit})<input type="number" inputMode="decimal" className="input mt-1" value={draft.goal} onChange={(e) => setDraft({ ...draft, goal: e.target.value })} /></label>
            <label className="block text-[12.5px] font-medium">Where it is today<input autoFocus type="number" inputMode="decimal" className="input mt-1" value={draft.actual} onChange={(e) => setDraft({ ...draft, actual: e.target.value })} /></label>
            <label className="block text-[12.5px] font-medium">Owner<select className="input mt-1" value={draft.owner} onChange={(e) => setDraft({ ...draft, owner: e.target.value })}>
              <option value="">Nobody yet</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <label className="block text-[12.5px] font-medium">Review<select className="input mt-1" value={draft.frequency} onChange={(e) => setDraft({ ...draft, frequency: e.target.value })}>
              {['Daily', 'Weekly', 'Monthly'].map((f) => <option key={f}>{f}</option>)}</select></label>
          </div>
        </div>}
      </Modal>

      <Modal open={!!setup} onClose={() => setSetup(null)} title={`Set up a scorecard for ${ind}`}
        footer={<><Button onClick={() => setSetup(null)}>Cancel</Button><Button variant="primary" disabled={!picked.length || missing.length > 0} onClick={addSet}>{picked.length ? `Add ${plural(picked.length, 'metric')}` : 'Tick a metric'}</Button></>}>
        {setup && <div>
          <p className="mb-3 text-[12.5px] text-mute">Untick what you don't track, change any goal, and enter where each one is today so it starts with a real status. Owners can be set later on each metric.</p>
          <div className="max-h-[55vh] overflow-y-auto">
            <table className="w-full text-[12.5px]"><thead><tr className="text-left text-faint"><th className="py-1.5 pr-2"></th><th className="pr-2">Metric</th><th className="w-24 pr-2">Goal</th><th className="w-24">Today</th></tr></thead>
              <tbody>{starter.map((l) => { const v = setup[l.name]; return (
                <tr key={l.name} className={`border-t border-line ${v.on ? '' : 'opacity-50'}`}>
                  <td className="py-1.5 pr-2"><input type="checkbox" aria-label={`Include ${l.name}`} checked={v.on} onChange={(e) => edit(l.name, { on: e.target.checked })} /></td>
                  <td className="pr-2"><span className="font-medium">{l.name}</span> <span className="text-faint">{l.unit}{l.low ? ', lower is better' : ''}</span></td>
                  <td className="pr-2"><input type="number" inputMode="decimal" aria-label={`Goal for ${l.name}`} className="input !py-1" disabled={!v.on} value={v.goal} onChange={(e) => edit(l.name, { goal: e.target.value })} /></td>
                  <td><input type="number" inputMode="decimal" aria-label={`Today's number for ${l.name}`} className="input !py-1" disabled={!v.on} value={v.actual} onChange={(e) => edit(l.name, { actual: e.target.value })} /></td>
                </tr>) })}</tbody></table>
          </div>
          {missing.length > 0 && <p className="mt-2 text-[12.5px]" style={{ color: '#c2750c' }}>{plural(missing.length, 'ticked metric')} still {missing.length === 1 ? 'needs' : 'need'} today's number.</p>}
        </div>}
      </Modal>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {['All', ...INDUSTRIES].map((i) => <button key={i} onClick={() => setInd(i)} className={`rounded-full border px-3 py-1 text-[12.5px] transition ${ind === i ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line2 hover:border-ink'}`}>{i}</button>)}
        <input aria-label="Search the library" placeholder="Search" className="input ml-auto !w-48" value={find} onChange={(e) => setFind(e.target.value)} />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <p className="text-[12.5px] text-mute">{plural(shown.length, 'metric')} shown, {fresh.length} not on your scorecard yet.</p>
        {canAdd && starter.length > 0 && <Button variant="primary" onClick={openSetup}>Set up for {ind} ({starter.length})</Button>}
      </div>

      <div className="space-y-5">
        {cats.map((c) => (
          <Panel key={c} title={c} pad={false}>
            <ul>{shown.filter((l) => l.category === c).map((l, i, a) => {
              const k = have.get(l.name.toLowerCase())
              return (
                <li key={l.name} className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 ${i < a.length - 1 ? 'border-b border-line' : ''}`}>
                  <div className="min-w-[220px] flex-1"><p className="font-medium">{l.name}</p><p className="text-[12.5px] text-mute">{l.why}</p></div>
                  <p className="w-40 text-[12px] text-faint">{l.unit} · {l.frequency.toLowerCase()}{l.low ? ' · lower is better' : ''}</p>
                  <p className="mono w-28 text-right text-[12.5px]">goal {l.goal.toLocaleString('en-IN')}</p>
                  <span className="flex w-32 justify-end">{k ? <Link to={explore(k.id)} className="hover:underline"><Badge value="On scorecard" tone="green" /></Link> : canAdd ? <Mini tone="go" onClick={() => setDraft({ lib: l, goal: String(l.goal), actual: '', owner: '', frequency: l.frequency })}>Add</Mini> : null}</span>
                </li>
              )
            })}</ul>
          </Panel>
        ))}
        {!shown.length && <Panel><Nothing>No metric matches. Try another word, or add your own metric in the scorecard register.</Nothing></Panel>}
      </div>
    </Page>
  )
}

// KPI tracker: build a metric from any register without code. Pick the records, count them or add up
// or average a field, keep only the ones that match, and the scorecard fetches it from then on.
import { useState } from 'react'
import { useRows, useDataVersion, Panel, Modal, Button, allEntities, getEntity, refLabel, todayISO } from '@tb/core'
import type { Entity, Field, MetricDef } from '@tb/core'
import { Mini, useDesk, type R } from './desk'
import { fmtK } from './kpi-fmt'
import { PERIODS, OPS, CUSTOM, runBuild, buildWords, readRows, rangeOf, type Build, type Filter, type Op } from './kpi-sources'

const NUMERIC = ['number', 'money', 'percent']
const CATS: MetricDef['category'][] = ['Sales', 'Finance', 'Operations', 'HR', 'Customer']
/** Registers the builder offers: everything this copy knows except the tracker's own, which would count itself. */
export const buildable = (): Entity[] => allEntities().filter((e) => !e.key.startsWith('kpi') && !e.key.startsWith('_')).sort((a, b) => a.plural.localeCompare(b.plural))
const fieldsOf = (e: Entity | undefined, types: string[]) => (e?.fields ?? []).filter((x) => types.includes(x.type))
const FILTERABLE = ['select', 'text', 'ref', 'boolean', 'number', 'money', 'percent', 'email', 'phone']

type Draft = { entity: string; agg: Build['agg']; field: string; dateField: string; filters: Filter[]; label: string; period: string; goal: string; owner: string; frequency: string; category: string; low: boolean; touched: boolean }
const num = (v: string) => v !== '' && !isNaN(+v)
const autoLabel = (d: Pick<Draft, 'entity' | 'agg' | 'field'>) => {
  const e = getEntity(d.entity), f = e?.fields.find((x) => x.key === d.field)
  return d.agg === 'count' || !f ? `Number of ${e?.plural.toLowerCase() ?? 'records'}` : `${d.agg === 'sum' ? 'Total' : 'Average'} ${f.label.toLowerCase()}`
}
const toBuild = (d: Draft): Build => {
  const e = getEntity(d.entity), f = e?.fields.find((x) => x.key === d.field), money = d.agg !== 'count' && f?.type === 'money'
  return {
    entity: d.entity, agg: d.agg, field: d.agg === 'count' ? undefined : d.field || undefined, dateField: d.dateField || undefined, filters: d.filters.filter((x) => x.field && x.value !== ''),
    label: d.label.trim(), unit: money ? '₹ Lakh' : d.agg !== 'count' && f?.type === 'percent' ? '%' : '', low: d.low, category: d.category as MetricDef['category'], frequency: d.frequency as MetricDef['frequency'], lakh: money || undefined,
  }
}

function ValueInput({ f, value, onChange }: { f?: Field; value: string; onChange: (v: string) => void }) {
  const refRows = useRows(f?.type === 'ref' ? f.ref! : '_none')
  if (f?.type === 'select' && f.options?.length) return <select className="input" value={value} onChange={(e) => onChange(e.target.value)}><option value="">Pick…</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select>
  if (f?.type === 'boolean') return <select className="input" value={value} onChange={(e) => onChange(e.target.value)}><option value="">Pick…</option><option value="true">Yes</option><option value="false">No</option></select>
  if (f?.type === 'ref') return <select className="input" value={value} onChange={(e) => onChange(e.target.value)}><option value="">Pick…</option>{refRows.slice(0, 300).map((r) => <option key={r.id} value={r.id}>{refLabel(f.ref!, r.id)}</option>)}</select>
  return <input className="input" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Value" />
}

export function BuilderPanel() {
  const emps = useRows('employees')
  useDataVersion()
  const { can, put, say, user } = useDesk()
  const [d, setD] = useState<Draft | null>(null)
  const regs = buildable()
  const canAdd = can('kpis', 'create') && can('kpiReadings', 'create')
  if (!canAdd || !regs.length) return null

  const start = () => {
    const e = regs[0], date = fieldsOf(e, ['date'])[0]?.key ?? ''
    const base = { entity: e.key, agg: 'count' as const, field: '' }
    setD({ ...base, dateField: date, filters: [], label: autoLabel(base), period: 'This month', goal: '', owner: '', frequency: 'Weekly', category: 'Operations', low: false, touched: false })
  }
  const set = (p: Partial<Draft>) => setD((x) => {
    if (!x) return x
    const n = { ...x, ...p }
    if (p.entity && p.entity !== x.entity) { const e = getEntity(p.entity); n.field = ''; n.agg = 'count'; n.filters = []; n.dateField = fieldsOf(e, ['date'])[0]?.key ?? '' }
    if (p.agg === 'count') n.field = ''
    if ((p.agg && p.agg !== 'count' && !n.field) || (p.entity && n.agg !== 'count')) n.field = fieldsOf(getEntity(n.entity), NUMERIC)[0]?.key ?? ''
    if (!n.touched && (p.entity || p.agg || p.field !== undefined)) n.label = autoLabel(n)
    if (p.label !== undefined) n.touched = true
    return n
  })
  const e = d ? getEntity(d.entity) : undefined
  const b = d ? toBuild(d) : null
  const [from, to] = rangeOf(d?.dateField ? d.period : 'This month')
  const value = b && (b.agg === 'count' || b.field) ? runBuild(b, readRows, from, to) : null
  const ok = !!d && !!b && value !== null && num(d.goal) && !!d.label.trim()
  const add = () => {
    if (!d || !b || !ok || value === null) return
    const k = put('kpis', { name: b.label, category: b.category, unit: b.unit, direction: b.low ? 'Lower' : 'Higher', target: +d.goal, actual: value, previous: value, frequency: d.frequency, owner: d.owner || undefined, source: CUSTOM, build: JSON.stringify(b), period: b.dateField ? d.period : undefined }, 'built from a register') as R | undefined
    if (k?.id) put('kpiReadings', { kpi: k.id, date: todayISO(), value, note: `Worked out from ${e?.plural ?? d.entity}`, by: user?.name, fetched: true })
    say(`${b.label} added. It updates whenever ${e?.plural ?? 'those records'} change`); setD(null)
  }
  const setFilter = (i: number, p: Partial<Filter>) => d && set({ filters: d.filters.map((x, j) => (j === i ? { ...x, ...p, ...(p.field ? { value: '' } : {}) } : x)) })

  return (
    <>
      <Panel title="Build your own metric" kicker="Any register, no code" className="mt-5"
        action={<Mini tone="go" onClick={start}>Build a metric</Mini>}>
        <p className="text-[13px] text-mute">Pick a register, count its records or add up or average a field, and keep only the records that match. It works for any module, including ones added later, because it reads the register's own fields.</p>
      </Panel>
      <Modal open={!!d} onClose={() => setD(null)} title="Build a metric"
        footer={<><Button onClick={() => setD(null)}>Cancel</Button><Button variant="primary" disabled={!ok} onClick={add}>Add to scorecard</Button></>}>
        {d && <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block text-[12.5px] font-medium">Records<select className="input mt-1" value={d.entity} onChange={(x) => set({ entity: x.target.value })}>
              {regs.map((r) => <option key={r.key} value={r.key}>{r.plural}</option>)}</select></label>
            <label className="block text-[12.5px] font-medium">Work out<select className="input mt-1" value={d.agg} onChange={(x) => set({ agg: x.target.value as Build['agg'] })}>
              <option value="count">How many</option>{fieldsOf(e, NUMERIC).length > 0 && <><option value="sum">Total of a field</option><option value="avg">Average of a field</option></>}</select></label>
            {d.agg !== 'count' && <label className="block text-[12.5px] font-medium">Field<select className="input mt-1" value={d.field} onChange={(x) => set({ field: x.target.value })}>
              {fieldsOf(e, NUMERIC).map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select></label>}
            <label className="block text-[12.5px] font-medium">Count by date<select className="input mt-1" value={d.dateField} onChange={(x) => set({ dateField: x.target.value })}>
              <option value="">All records, any date</option>{fieldsOf(e, ['date']).map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select></label>
            {d.dateField && <label className="block text-[12.5px] font-medium">Over<select className="input mt-1" value={d.period} onChange={(x) => set({ period: x.target.value })}>
              {PERIODS.map((p) => <option key={p}>{p}</option>)}</select></label>}
          </div>

          <div>
            <p className="text-[12.5px] font-medium">Only records where</p>
            {d.filters.map((x, i) => { const f = e?.fields.find((y) => y.key === x.field); return (
              <div key={i} className="mt-1.5 grid grid-cols-[1fr_92px_1fr_auto] items-center gap-1.5">
                <select className="input" value={x.field} onChange={(y) => setFilter(i, { field: y.target.value })}><option value="">Field…</option>{fieldsOf(e, FILTERABLE).map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</select>
                <select className="input" value={x.op} onChange={(y) => setFilter(i, { op: y.target.value as Op })}>{OPS.filter((o) => NUMERIC.includes(f?.type ?? '') || (o !== 'above' && o !== 'below')).map((o) => <option key={o}>{o}</option>)}</select>
                <ValueInput f={f} value={x.value} onChange={(v) => setFilter(i, { value: v })} />
                <Mini tone="no" onClick={() => set({ filters: d.filters.filter((_, j) => j !== i) })} title="Remove this condition">×</Mini>
              </div>) })}
            <button className="mt-1.5 text-[12.5px] text-accent-ink hover:underline" onClick={() => set({ filters: [...d.filters, { field: '', op: 'is', value: '' }] })}>+ Add a condition</button>
          </div>

          <p className="rounded-md bg-accent-soft px-3 py-2 text-[13px]">{b ? buildWords(b) : ''}{d.dateField ? `, ${d.period.toLowerCase()}` : ''}: <span className="mono font-medium">{value === null ? '—' : fmtK({ unit: b?.unit } as R, value)}</span> today.</p>

          <label className="block text-[12.5px] font-medium">Name on the scorecard<input className="input mt-1" value={d.label} onChange={(x) => set({ label: x.target.value })} /></label>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block text-[12.5px] font-medium">Goal{b?.unit ? ` (${b.unit})` : ''}<input type="number" inputMode="decimal" className="input mt-1" value={d.goal} onChange={(x) => set({ goal: x.target.value })} /></label>
            <label className="block text-[12.5px] font-medium">Better when<select className="input mt-1" value={d.low ? 'Lower' : 'Higher'} onChange={(x) => set({ low: x.target.value === 'Lower' })}><option>Higher</option><option>Lower</option></select></label>
            <label className="block text-[12.5px] font-medium">Category<select className="input mt-1" value={d.category} onChange={(x) => set({ category: x.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="block text-[12.5px] font-medium">Owner<select className="input mt-1" value={d.owner} onChange={(x) => set({ owner: x.target.value })}>
              <option value="">Nobody yet</option>{emps.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
            <label className="block text-[12.5px] font-medium">Review<select className="input mt-1" value={d.frequency} onChange={(x) => set({ frequency: x.target.value })}>
              {['Daily', 'Weekly', 'Monthly'].map((f) => <option key={f}>{f}</option>)}</select></label>
          </div>
        </div>}
      </Modal>
    </>
  )
}

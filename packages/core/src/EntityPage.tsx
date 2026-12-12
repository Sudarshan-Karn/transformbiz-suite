import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, FileDown, Upload, Kanban, Lock, Pencil, Plus, Printer, Table2, Trash2, X } from 'lucide-react'
import type { Entity, Field, Line, QuickAction, Row } from './types'
import { getRows, removeRow, saveRow, useRows } from './db'
import { useAuth } from './auth'
import { cell, getEntity, refLabel } from './registry'
import { aggregate, cn, download, fmtDate, fmtTime, money, moneyCompact, num, toCSV, gstTotals, GST_RATES, SELLER } from './util'
import { Badge, Button, Drawer, Empty, Modal, PageHeader, SearchBox } from './ui'
import { icon as iconOf } from './icons'
import { CollectPanel, QR, getBusinessUpi, upiLink, UPI_RE } from './paylink'
import { MessageButton } from './nudge'
import { CLOUD } from './cloud'

const PAGE = 12
const isNum = (f: Field) => f.type === 'money' || f.type === 'number' || f.type === 'percent'

function Cell({ f, r }: { f: Field; r: Row }) {
  const v = r[f.key]
  if (f.type === 'select') return v ? <Badge value={v} /> : <>—</>
  if (f.type === 'percent') {
    const n = Number(v) || 0
    return <div className="flex items-center justify-end gap-2"><div className="h-1 w-14 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, n))}%` }} /></div><span>{n}%</span></div>
  }
  if (f.type === 'boolean') return <Badge value={v ? 'Yes' : 'No'} tone={v ? 'green' : 'slate'} />
  if (f.type === 'lines') return <LinesTable f={f} row={r} />
  return <>{cell(f, r)}</>
}

/** GSTIN of the buyer named on this row (decides CGST+SGST vs IGST). */
export function buyerGstin(f: Field, row: Row): string | undefined {
  if (!f.party) return undefined
  return getRows(f.party.entity).find((x) => x.id === row[f.party!.field])?.gstin
}

/** The foreign currency of a row with lines ('' for rupees), and a formatter for its amounts. */
function curOf(f: Field, row: Row): string { const c = f.currency ? String(row[f.currency.field] || 'INR').toUpperCase() : 'INR'; return c === 'INR' ? '' : c }
const fcy = (c: string, n: number) => `${c} ${(+n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

function ImportSummary({ c, value, fx, who = 'Supplier' }: { c: string; value: number; fx?: number; who?: string }) {
  return (
    <dl className="ml-auto mt-2 w-full max-w-[260px] text-[13px]">
      <div className="flex justify-between py-0.5 font-semibold"><dt>Total</dt><dd className="mono">{fcy(c, value)}</dd></div>
      {fx ? <div className="flex justify-between py-0.5 text-mute"><dt>At ₹{fx} / {c}</dt><dd className="mono">{money(value * fx)}</dd></div> : null}
      <p className="mt-1 text-[11.5px] text-faint">{who} is abroad, so no GST is charged here. IGST on the import is paid at customs.</p>
    </dl>
  )
}

/** Read-only GST line items with the tax split, for the record view and the printed copy. */
export function LinesTable({ f, row, print }: { f: Field; row: Row; print?: boolean }) {
  const lines: Line[] = Array.isArray(row[f.key]) ? row[f.key] : []
  const t = gstTotals(lines, buyerGstin(f, row)), c = curOf(f, row), m = (n: number) => (c ? fcy(c, n) : money(n))
  if (!lines.length) return <span className="text-mute">No items</span>
  const th = cn('py-1.5 text-left font-semibold', print ? 'text-stone-600' : 'kicker')
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead><tr className="border-b border-line2"><th className={th}>Item</th><th className={th}>HSN</th><th className={cn(th, 'text-right')}>Qty</th><th className={cn(th, 'text-right')}>Rate</th><th className={cn(th, 'text-right')}>GST</th><th className={cn(th, 'text-right')}>Amount</th></tr></thead>
        <tbody>
          {lines.map((l, i) => <tr key={i} className="border-b border-line"><td className="py-1.5 pr-3">{l.item}</td><td className="mono py-1.5 pr-3">{l.hsn || '—'}</td><td className="mono py-1.5 text-right">{num(l.qty)}{l.unit ? ` ${l.unit}` : ''}</td><td className="mono py-1.5 text-right">{m(l.rate)}</td><td className="mono py-1.5 text-right">{c ? '—' : `${l.gstRate}%`}</td><td className="mono py-1.5 text-right">{m((+l.qty || 0) * (+l.rate || 0))}</td></tr>)}
        </tbody>
      </table>
      {c ? <ImportSummary c={c} value={t.taxable} fx={f.currency?.fx ? +row[f.currency.fx] || undefined : undefined} who={f.party?.label} /> : <TaxSummary t={t} who={f.party?.label} />}
    </div>
  )
}

function TaxSummary({ t, who = 'Buyer' }: { t: ReturnType<typeof gstTotals>; who?: string }) {
  const rows: [string, number][] = [['Taxable value', t.taxable], ...(t.interState ? [['IGST', t.igst] as [string, number]] : [['CGST', t.cgst] as [string, number], ['SGST', t.sgst] as [string, number]]), ['Total', t.total]]
  return (
    <dl className="ml-auto mt-2 w-full max-w-[260px] text-[13px]">
      {rows.map(([k, v]) => <div key={k} className={cn('flex justify-between py-0.5', k === 'Total' && 'mt-1 border-t border-line2 pt-1.5 font-semibold')}><dt>{k}</dt><dd className="mono">{money(v)}</dd></div>)}
      <p className="mt-1 text-[11.5px] text-faint">{t.interState ? `${who} is in another state, so IGST applies.` : `${who} is in the same state, so CGST + SGST apply.`}</p>
    </dl>
  )
}

/** Editable GST line items with a live total. Picking a product fills its HSN, rate and GST. */
function LinesEditor({ f, value, onChange, row }: { f: Field; value: any; onChange: (v: any) => void; row: Row }) {
  const lines: Line[] = Array.isArray(value) ? value : []
  const prod = getEntity('products') ? getRows('products') : []
  const set = (i: number, p: Partial<Line>) => onChange(lines.map((l, k) => (k === i ? { ...l, ...p } : l)))
  const add = () => onChange([...lines, { item: '', hsn: '', qty: 1, rate: 0, gstRate: 18 }])
  const t = gstTotals(lines, buyerGstin(f, row)), c = curOf(f, row), fx = c && f.currency?.fx ? +row[f.currency.fx] || 0 : 0
  const rateOf = (p: Row) => { const v = +p[f.rateField ?? 'price'] || 0; return c && fx ? Math.round((v / fx) * 100) / 100 : v }
  return (
    <div className="space-y-2.5">
      {lines.map((l, i) => (
        <div key={i} className="rounded-md border border-line2 bg-paper/50 p-3">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              {prod.length > 0 && (
                <select aria-label="Pick a product" className="input mb-2" value={l.product ?? ''} onChange={(e) => { const p = prod.find((x) => x.id === e.target.value); set(i, p ? { product: p.id, item: p.name, hsn: p.hsn ?? '', unit: p.unit, rate: rateOf(p), gstRate: +p.gstRate || 18 } : { product: '' }) }}>
                  <option value="">Pick a product, or type below…</option>{prod.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
              <input aria-label="Item description" className="input" placeholder="Item or service" value={l.item} onChange={(e) => set(i, { item: e.target.value })} />
            </div>
            <button type="button" aria-label="Remove line" onClick={() => onChange(lines.filter((_, k) => k !== i))} className="rounded p-1.5 text-faint hover:bg-red-50 hover:text-red-700"><X size={16} /></button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="text-[11.5px] text-mute">HSN / SAC<input className="input mt-0.5" value={l.hsn} onChange={(e) => set(i, { hsn: e.target.value })} /></label>
            <label className="text-[11.5px] text-mute">Qty{l.unit ? ` (${l.unit})` : ''}<input className="input mt-0.5" type="number" min={0} value={l.qty} onChange={(e) => set(i, { qty: Number(e.target.value) })} /></label>
            <label className="text-[11.5px] text-mute">Rate ({c || '₹'})<input className="input mt-0.5" type="number" min={0} value={l.rate} onChange={(e) => set(i, { rate: Number(e.target.value) })} /></label>
            {!c && <label className="text-[11.5px] text-mute">GST<select className="input mt-0.5" value={l.gstRate} onChange={(e) => set(i, { gstRate: Number(e.target.value) })}>{GST_RATES.map((g) => <option key={g} value={g}>{g}%</option>)}</select></label>}
          </div>
          <p className="mono mt-2 text-right text-[12.5px] text-mute">{c ? fcy(c, (+l.qty || 0) * (+l.rate || 0)) : `${money((+l.qty || 0) * (+l.rate || 0))} + GST ${money(((+l.qty || 0) * (+l.rate || 0) * (+l.gstRate || 0)) / 100)}`}</p>
        </div>
      ))}
      <button type="button" onClick={add} className="btn btn-ghost"><Plus size={15} />Add item</button>
      {c ? <ImportSummary c={c} value={t.taxable} fx={fx || undefined} who={f.party?.label} /> : <TaxSummary t={t} who={f.party?.label} />}
    </div>
  )
}

function Input({ f, value, onChange, row }: { f: Field; value: any; onChange: (v: any) => void; row?: Row }) {
  const common = { className: 'input' }
  switch (f.type) {
    case 'select':
      return <select {...common} value={value ?? ''} onChange={(e) => onChange(e.target.value)}><option value="">Select…</option>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>
    case 'ref': {
      const e = getEntity(f.ref!)
      return <select {...common} value={value ?? ''} onChange={(ev) => onChange(ev.target.value)}><option value="">Select…</option>{getRows(f.ref!).map((r) => <option key={r.id} value={r.id}>{String(r[e?.titleField ?? 'id'])}</option>)}</select>
    }
    case 'textarea': return <textarea {...common} rows={f.hint === 'preview' ? 7 : 3} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    case 'lines': return <LinesEditor f={f} value={value} onChange={onChange} row={row ?? { id: '' }} />
    case 'boolean': return <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />Yes</label>
    case 'number': case 'money': case 'percent':
      return <input {...common} type="number" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
    case 'date': return <input {...common} type="date" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    case 'email': return <input {...common} type="email" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    default: return <input {...common} type={f.type === 'phone' ? 'tel' : 'text'} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
  }
}

function PrintSheet({ e, r }: { e: Entity; r: Row }) {
  if (e.print) return <div id="print-sheet" className="hidden print:block">{e.print(r)}</div>
  return (
    <div id="print-sheet" className="hidden print:block">
      <div className="p-10 text-black">
        <div className="flex items-start justify-between border-b-2 border-black pb-4">
          <div><h1 className="display text-2xl font-bold">{SELLER.name}</h1><p className="text-sm">{[SELLER.address, SELLER.gstin && `GSTIN ${SELLER.gstin}`].filter(Boolean).join(' · ')}</p></div>
          <div className="text-right"><p className="display text-xl font-bold uppercase tracking-wide">{e.label}</p><p className="mono text-sm">{String(r[e.titleField] ?? '')}</p></div>
        </div>
        <table className="mt-6 w-full text-sm"><tbody>
          {e.fields.filter((f) => !(f.hideInForm && f.hideInTable) && f.type !== 'lines').map((f) => <tr key={f.key} className="border-b border-stone-300"><td className="w-1/3 py-2 text-stone-600">{f.label}</td><td className="py-2 font-semibold">{cell(f, r)}</td></tr>)}
          {e.fields.filter((f) => f.type === 'lines' && f.party).map((f) => { const g = buyerGstin(f, r); return g ? <tr key="gstin" className="border-b border-stone-300"><td className="w-1/3 py-2 text-stone-600">{f.party!.label ?? 'Buyer'} GSTIN</td><td className="py-2 font-semibold">{g}</td></tr> : null })}
        </tbody></table>
        {e.fields.filter((f) => f.type === 'lines').map((f) => <div key={f.key} className="mt-6"><LinesTable f={f} row={r} print /></div>)}
        {(() => { const c = e.collect?.(r), vpa = getBusinessUpi(); return c && c.amount > 0 && UPI_RE.test(vpa) ? <div className="mt-6 flex items-center gap-4"><QR text={upiLink({ vpa, amount: c.amount, note: c.note, ref: c.ref })} size={110} /><p className="text-sm">Scan with any UPI app to pay <b>{money(c.amount)}</b><br /><span className="text-stone-600">UPI ID {vpa}</span></p></div> : null })()}
        {!CLOUD && <p className="mt-10 text-xs text-stone-500">Generated from the TransformBiz demo. Sample data for demonstration only.</p>}
      </div>
    </div>
  )
}

function History({ e, r }: { e: Entity; r: Row }) {
  const log = (useRows('_activity') as any[]).filter((a) => a.entity === e.label && a.label === String(r[e.titleField] ?? '')).slice(0, 5)
  if (!log.length) return null
  return (
    <div className="mt-8 border-t border-line pt-5">
      <p className="kicker mb-3">History</p>
      <ol className="space-y-2.5 border-l border-line2 pl-4">
        {log.map((a) => <li key={a.id} className="relative text-[13px]"><i className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-accent" /><b className="font-medium">{a.user}</b> <span className="text-mute">{a.action}</span> <span className="text-faint">· {fmtTime(a.at)}</span></li>)}
      </ol>
    </div>
  )
}

const monthLabel = (m: string) => new Date(m + '-01T12:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })

export function EntityPage({ entity: e }: { entity: Entity }) {
  const rows = useRows(e.key)
  const { user, can } = useAuth()
  const [q, setQ] = useState('')
  const [tab, setTab] = useState('All')
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [sort, setSort] = useState(e.defaultSort ?? null)
  const [page, setPage] = useState(0)
  const [view, setView] = useState<'table' | 'board'>('table')
  const [drawer, setDrawer] = useState<{ mode: 'view' | 'edit' | 'create'; row: Row } | null>(null)
  const [draft, setDraft] = useState<Row>({ id: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [del, setDel] = useState<Row | null>(null)
  const [toast, setToast] = useState('')
  const [exp, setExp] = useState<{ i: number; month: string } | null>(null)
  const [imp, setImp] = useState<{ file: string; rows: Partial<Row>[]; note?: string; error?: string } | null>(null)
  const monthsOf = (i: number) => { const x = e.exports?.[i]; return x ? [...new Set(rows.map(x.month).filter(Boolean) as string[])].sort().reverse() : [] }
  const months = monthsOf(exp?.i ?? 0)
  const [ask, setAsk] = useState<{ a: QuickAction; r: Row; input: Row; err?: string } | null>(null)

  const tabField = e.fields.find((f) => f.tabs)
  const filterFields = e.fields.filter((f) => f.filter)
  const tableFields = e.fields.filter((f) => !f.hideInTable)
  const formFields = e.fields.filter((f) => !f.hideInForm)
  const canCreate = can(e, 'create'), canEdit = can(e, 'edit'), canDelete = can(e, 'delete')

  const filtered = useMemo(() => {
    let r = rows
    if (tabField && tab !== 'All') r = r.filter((x) => x[tabField.key] === tab)
    for (const [k, v] of Object.entries(filters)) if (v) r = r.filter((x) => String(x[k]) === v)
    if (q.trim()) { const s = q.toLowerCase(); r = r.filter((x) => e.fields.some((f) => cell(f, x).toLowerCase().includes(s))) }
    if (sort) {
      const f = e.fields.find((f) => f.key === sort.key)
      r = [...r].sort((a, b) => {
        const av = f?.type === 'ref' ? cell(f, a) : a[sort.key], bv = f?.type === 'ref' ? cell(f, b) : b[sort.key]
        const c = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av ?? '').localeCompare(String(bv ?? ''), undefined, { numeric: true })
        return sort.dir === 'asc' ? c : -c
      })
    }
    return r
  }, [rows, q, tab, filters, sort, e, tabField])

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE))
  const cur = Math.min(page, pages - 1)
  const pageRows = filtered.slice(cur * PAGE, cur * PAGE + PAGE)
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2400) }

  const openCreate = () => { setDraft({ id: '' }); setErrors({}); setDrawer({ mode: 'create', row: { id: '' } }) }
  const openRow = (r: Row, mode: 'view' | 'edit' = 'view') => { setDraft({ ...r }); setErrors({}); setDrawer({ mode, row: r }) }
  const submit = () => {
    const errs: Record<string, string> = {}
    formFields.forEach((f) => { if (f.required && (draft[f.key] === undefined || draft[f.key] === '')) errs[f.key] = `${f.label} is required` })
    formFields.filter((f) => f.type === 'lines').forEach((f) => { const ls: Line[] = Array.isArray(draft[f.key]) ? draft[f.key] : []; if (f.required && !ls.some((l) => String(l.item).trim() && +l.qty > 0)) errs[f.key] = 'Add at least one item with a quantity'; else if (ls.some((l) => String(l.item).trim() && !String(l.hsn ?? '').trim())) errs[f.key] = 'Every item needs an HSN or SAC code' })
    setErrors(errs)
    if (Object.keys(errs).length) return
    saveRow(e, draft, user!.name)
    setDrawer(null); flash(drawer?.mode === 'create' ? `${e.label} created` : `${e.label} updated`)
  }
  const move = (r: Row, val: string) => { if (!canEdit || r[e.kanban!] === val) return; saveRow(e, { ...r, [e.kanban!]: val }, user!.name); flash(`Moved to ${val}`) }

  const labelOf = (a: QuickAction, r: Row) => (typeof a.label === 'function' ? a.label(r) : a.label)
  const actionsFor = (r: Row) => (canEdit ? (e.actions ?? []).filter((a) => a.when(r)) : [])
  const runAction = (a: QuickAction, r: Row, input?: Row) => {
    if (a.form && !input) { setAsk({ a, r, input: { id: '', ...(a.form.defaults?.(r) ?? {}) } }); return }
    const inp = input ?? { id: '' }
    if (a.form?.validate) { const err = a.form.validate(inp, r); if (err) { setAsk({ a, r, input: inp, err }); return } }
    const ctx = { save: (key: string, row: Partial<Row>) => { const ent = getEntity(key); if (ent) saveRow(ent, row, user!.name) } }
    a.run?.(r, ctx, inp)
    const fresh = getRows(e.key).find((x) => x.id === r.id) ?? r
    if (a.patch) saveRow(e, { ...fresh, ...a.patch(fresh, inp) }, user!.name, a.verb)
    setAsk(null); flash(a.toast ?? `${labelOf(a, r)} ✓`); setDrawer(null)
  }
  const ACT: Record<string, string> = { green: 'border-emerald-700/40 text-emerald-800 hover:bg-emerald-700 hover:text-white', red: 'border-red-700/40 text-red-800 hover:bg-red-700 hover:text-white', blue: 'border-blue-700/40 text-blue-800 hover:bg-blue-700 hover:text-white', slate: 'border-line2 text-ink hover:bg-ink hover:text-paper' }
  const ActBtn = ({ a, r, small, compact }: { a: QuickAction; r: Row; small?: boolean; compact?: boolean }) => { const I = a.icon ? iconOf(a.icon) : null; const lab = labelOf(a, r); const iconOnly = compact && I; return <button data-action title={iconOnly ? String(lab) : undefined} aria-label={iconOnly ? String(lab) : undefined} onClick={(ev) => { ev.stopPropagation(); runAction(a, r) }} className={cn('inline-flex items-center gap-1.5 rounded-md border bg-surface font-medium transition', small ? 'px-2.5 py-1 text-[12px]' : 'px-3.5 py-1.5 text-[13.5px]', ACT[a.tone ?? 'slate'])}>{I && <I size={small ? 12 : 14} strokeWidth={2} />}{iconOnly ? <span className="hidden 2xl:inline">{lab}</span> : lab}</button> }

  const toggleSort = (k: string) => setSort((s) => (s?.key === k ? (s.dir === 'asc' ? { key: k, dir: 'desc' } : null) : { key: k, dir: 'asc' }))
  const kb = e.kanban ? e.fields.find((f) => f.key === e.kanban)! : null
  const stats = e.stats ?? []

  return (
    <div className="fade-in">
      <PageHeader kicker={`${e.label} register`} title={e.plural} subtitle={e.description}
        actions={<>
          <Button onClick={() => download(`${e.key}.csv`, toCSV(filtered, e.fields))}><Download size={15} />Export CSV</Button>
          {e.importer && canCreate ? <label className="btn btn-ghost cursor-pointer"><Upload size={15} />{e.importer.label}<input type="file" className="sr-only" accept={e.importer.accept ?? '.csv,text/csv,text/plain'} onChange={(ev) => {
            const file = ev.target.files?.[0]; ev.target.value = ''
            if (!file) return
            file.text().then((t) => { try { setImp({ file: file.name, ...e.importer!.parse(t) }) } catch { setImp({ file: file.name, rows: [], error: 'This file could not be read. Save it as CSV and try again.' }) } })
          }} /></label> : null}
          {e.exports?.length ? <Button onClick={() => setExp({ i: 0, month: months[0] ?? '' })}><FileDown size={15} />{e.exports.length === 1 ? e.exports[0].label : 'Returns & files'}</Button> : null}
          {canCreate ? <Button variant="primary" onClick={openCreate}><Plus size={15} />New {e.label}</Button>
            : <span className="flex items-center gap-1.5 border border-line2 px-3 py-1.5 text-[12.5px] text-mute"><Lock size={12} />Read-only for your role</span>}
        </>} />

      {stats.length > 0 && (
        <dl className="mb-6 grid grid-cols-2 divide-line2 border-b border-line2 pb-5 sm:flex sm:divide-x">
          {stats.map((s, i) => {
            const rs = s.where ? rows.filter(s.where) : rows
            const v = aggregate(rs, s.agg, s.field)
            return <div key={i} className="py-2 sm:px-7 sm:first:pl-0"><dt className="kicker">{s.label}</dt><dd data-stat className="display mt-1 text-[28px] font-semibold leading-none">{s.format === 'money' ? moneyCompact(v) : num(v)}</dd></div>
          })}
        </dl>
      )}

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3.5">
          <div className="w-full sm:w-64"><SearchBox value={q} onChange={(v) => { setQ(v); setPage(0) }} placeholder={`Search ${e.plural.toLowerCase()}…`} /></div>
          {filterFields.map((f) => (
            <select key={f.key} aria-label={f.label} className="input !w-auto" value={filters[f.key] ?? ''} onChange={(ev) => { setFilters({ ...filters, [f.key]: ev.target.value }); setPage(0) }}>
              <option value="">{f.label}: all</option>{f.type === 'ref' && f.ref ? getRows(f.ref).map((o) => <option key={o.id} value={o.id}>{refLabel(f.ref!, o.id)}</option>) : (f.options ?? []).map((o) => <option key={o}>{o}</option>)}
            </select>
          ))}
          <div className="ml-auto flex overflow-hidden rounded-md border border-line2">
            <button onClick={() => setView('table')} title="Table" className={cn('p-2', view === 'table' ? 'bg-ink text-paper' : 'text-mute hover:bg-paper')}><Table2 size={15} /></button>
            {kb && <button onClick={() => setView('board')} title="Board" className={cn('border-l border-line2 p-2', view === 'board' ? 'bg-ink text-paper' : 'text-mute hover:bg-paper')}><Kanban size={15} /></button>}
          </div>
        </div>

        {tabField && view === 'table' && (
          <div className="flex gap-0.5 overflow-x-auto border-b border-line px-3">
            {['All', ...tabField.options!].map((t) => {
              const n = t === 'All' ? rows.length : rows.filter((r) => r[tabField.key] === t).length
              return <button key={t} data-tab onClick={() => { setTab(t); setPage(0) }} className={cn('whitespace-nowrap border-b-2 px-3 py-2.5 text-[13px] transition', tab === t ? 'border-accent font-semibold text-ink' : 'border-transparent text-mute hover:text-ink')}>{t} <span className="mono ml-1 text-[11px] text-faint">{n}</span></button>
            })}
          </div>
        )}

        {view === 'board' && kb ? (
          <div className="flex gap-4 overflow-x-auto bg-paper p-4">
            {kb.options!.map((col) => {
              const items = filtered.filter((r) => r[kb.key] === col)
              return (
                <div key={col} className="w-72 shrink-0" onDragOver={(ev) => canEdit && ev.preventDefault()}
                  onDrop={(ev) => { const id = ev.dataTransfer.getData('text'); const r = rows.find((x) => x.id === id); if (r) move(r, col) }}>
                  <div className="mb-2 flex items-center justify-between border-b-2 border-ink pb-1.5"><Badge value={col} /><span className="mono text-[12px] text-mute">{items.length}</span></div>
                  <div className="min-h-24 space-y-2">
                    {items.map((r) => (
                      <div key={r.id} draggable={canEdit} onDragStart={(ev) => ev.dataTransfer.setData('text', r.id)} onClick={() => openRow(r)}
                        className="cursor-pointer rounded-md border border-line bg-surface p-3 transition hover:border-ink">
                        <p className="text-[13.5px] font-medium leading-snug">{String(r[e.titleField])}</p>
                        {e.subtitleField && <p className="mt-0.5 text-[12px] text-mute">{cell(e.fields.find((f) => f.key === e.subtitleField)!, r)}</p>}
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
                          {tableFields.filter((f) => f.key !== e.titleField && f.key !== e.subtitleField && f.key !== kb.key && (f.type === 'money' || f.type === 'date' || f.type === 'select')).slice(0, 3).map((f) => f.type === 'select' ? <Badge key={f.key} value={r[f.key]} /> : <span key={f.key} className="mono text-mute">{f.type === 'money' ? moneyCompact(r[f.key]) : fmtDate(r[f.key])}</span>)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        ) : filtered.length === 0 ? (
          <Empty title={`No ${e.plural.toLowerCase()} found`} hint="Try a different search or filter.">{canCreate && <Button variant="primary" onClick={openCreate}><Plus size={15} />Add the first one</Button>}</Empty>
        ) : (
          <>
            <ul className="divide-y divide-line sm:hidden">
              {pageRows.map((r) => {
                const sub = e.subtitleField ? e.fields.find((f) => f.key === e.subtitleField) : undefined
                const facts = tableFields.filter((f) => f.key !== e.titleField && f.key !== e.subtitleField && f.key !== tabField?.key).slice(0, 4)
                const acts = actionsFor(r).slice(0, 2)
                return (
                  <li key={r.id} data-card className="px-4 py-3.5" onClick={() => openRow(r)}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0"><p className="truncate text-[14.5px] font-semibold">{String(r[e.titleField] ?? '')}</p>{sub && <p className="truncate text-[12.5px] text-mute">{cell(sub, r)}</p>}</div>
                      {tabField && r[tabField.key] && <Badge value={r[tabField.key]} />}
                    </div>
                    {facts.length > 0 && <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">{facts.map((f) => <div key={f.key} className="min-w-0"><dt className="text-[11px] text-faint">{f.label}</dt><dd className={cn('truncate text-[13px]', isNum(f) && 'mono')}>{f.type === 'select' ? (r[f.key] ? <Badge value={r[f.key]} /> : '—') : f.type === 'percent' ? `${num(+r[f.key] || 0)}%` : cell(f, r)}</dd></div>)}</dl>}
                    {(acts.length > 0 || canEdit) && <div className="mt-2.5 flex flex-wrap items-center gap-1.5" onClick={(ev) => ev.stopPropagation()}>
                      {acts.map((a, i) => <ActBtn key={i} a={a} r={r} small />)}
                      {canEdit && <button title="Edit" aria-label="Edit" onClick={() => openRow(r, 'edit')} className="ml-auto rounded p-1.5 text-faint hover:bg-paper hover:text-ink"><Pencil size={15} /></button>}
                    </div>}
                  </li>
                )
              })}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="tbl w-full">
                <thead><tr>
                  {tableFields.map((f) => (
                    <th key={f.key} onClick={() => toggleSort(f.key)} className={cn('cursor-pointer select-none hover:text-ink', isNum(f) && 'num')}>
                      <span className="inline-flex items-center gap-1">{f.label}{sort?.key === f.key && (sort.dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}</span>
                    </th>
                  ))}
                  <th className="sticky right-0 z-10 text-right shadow-[-8px_0_8px_-8px_rgba(16,24,40,.14)]">Actions</th>
                </tr></thead>
                <tbody>
                  {pageRows.map((r) => (
                    <tr key={r.id} className="cursor-pointer" onClick={() => openRow(r)}>
                      {tableFields.map((f, i) => <td key={f.key} className={cn(isNum(f) && 'num', i === 0 && 'font-medium')}><Cell f={f} r={r} /></td>)}
                      <td className="sticky right-0 bg-surface text-right shadow-[-8px_0_8px_-8px_rgba(16,24,40,.14)]" onClick={(ev) => ev.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          {actionsFor(r).slice(0, 2).map((a, i) => <ActBtn key={i} a={a} r={r} small compact />)}
                          {canEdit && <button title="Edit" aria-label="Edit" onClick={() => openRow(r, 'edit')} className="rounded p-1.5 text-faint hover:bg-paper hover:text-ink"><Pencil size={15} /></button>}
                          {canDelete && <button title="Delete" aria-label="Delete" onClick={() => setDel(r)} className="rounded p-1.5 text-faint hover:bg-red-50 hover:text-red-700"><Trash2 size={15} /></button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-line px-4 py-3 text-[13px] text-mute">
              <span className="mono text-[12px]">{cur * PAGE + 1}–{Math.min(filtered.length, cur * PAGE + PAGE)} of {filtered.length}</span>
              <div className="flex items-center gap-1">
                <button aria-label="Previous page" disabled={cur === 0} onClick={() => setPage(cur - 1)} className="rounded p-1.5 hover:bg-paper disabled:opacity-30"><ChevronLeft size={17} /></button>
                <span className="mono px-1.5 text-[12px]">{cur + 1} / {pages}</span>
                <button aria-label="Next page" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} className="rounded p-1.5 hover:bg-paper disabled:opacity-30"><ChevronRight size={17} /></button>
              </div>
            </div>
          </>
        )}
      </div>

      <Drawer open={!!drawer} onClose={() => setDrawer(null)} wide
        title={drawer?.mode === 'create' ? `New ${e.label.toLowerCase()}` : String(drawer?.row[e.titleField] ?? e.label)}
        subtitle={drawer?.mode === 'view' ? e.label : drawer?.mode === 'edit' ? `Editing ${e.label.toLowerCase()}` : 'New record'}
        footer={drawer?.mode === 'view' ? (<>
          {actionsFor(drawer.row).map((a, i) => <ActBtn key={i} a={a} r={drawer.row} />)}
          {e.nudge && <MessageButton nudge={e.nudge(rows.find((x) => x.id === drawer.row.id) ?? drawer.row)} />}
          {e.printable && <Button onClick={() => window.print()}><Printer size={15} />Print</Button>}
          {canDelete && <Button variant="danger" onClick={() => { setDel(drawer!.row); setDrawer(null) }}><Trash2 size={15} />Delete</Button>}
          {canEdit && <Button variant="primary" onClick={() => setDrawer({ mode: 'edit', row: drawer!.row })}><Pencil size={15} />Edit</Button>}
        </>) : (<><Button onClick={() => setDrawer(null)}>Cancel</Button><Button variant="primary" onClick={submit}>{drawer?.mode === 'create' ? `Create ${e.label.toLowerCase()}` : 'Save changes'}</Button></>)}>
        {drawer?.mode === 'view' ? (<>
          <dl className="grid gap-x-8 sm:grid-cols-2">
            {e.fields.filter((f) => !(f.hideInForm && f.hideInTable)).map((f) => <div key={f.key} className={cn('border-b border-line py-3', (f.type === 'textarea' || f.type === 'lines') && 'sm:col-span-2')}><dt className="kicker">{f.label}</dt><dd className={cn('mt-1 text-[14.5px]', isNum(f) && 'mono')}><Cell f={f} r={drawer.row} /></dd></div>)}
          </dl>
          {e.collect && (() => { const c = e.collect!(rows.find((x) => x.id === drawer.row.id) ?? drawer.row); return c && c.amount > 0 ? <CollectPanel c={c} /> : null })()}
          <History e={e} r={drawer.row} />
        </>) : (
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            {formFields.map((f) => (
              <div key={f.key} className={cn((f.type === 'textarea' || f.type === 'lines') && 'sm:col-span-2')}>
                <label className="mb-1.5 block text-[12.5px] font-semibold">{f.label}{f.required && <span className="text-red-600"> *</span>}</label>
                <Input f={f} value={draft[f.key]} row={draft} onChange={(v) => setDraft({ ...draft, [f.key]: v })} />
                {f.hint && <p className="mt-1 text-[12px] text-faint">{f.hint}</p>}
                {errors[f.key] && <p className="mt-1 text-[12px] font-medium text-red-700">{errors[f.key]}</p>}
              </div>
            ))}
            {e.fields.some((f) => f.hideInForm) && <p className="border-l-2 border-accent bg-accent-soft px-3 py-2 text-[12.5px] text-mute sm:col-span-2">Codes, totals and status are worked out automatically when you save.</p>}
          </div>
        )}
      </Drawer>
      {drawer?.mode === 'view' && e.printable && <PrintSheet e={e} r={drawer.row} />}

      <Modal open={!!del} onClose={() => setDel(null)} title={`Delete this ${e.label.toLowerCase()}?`}
        footer={<><Button onClick={() => setDel(null)}>Cancel</Button><Button variant="danger" onClick={() => { removeRow(e, del!.id, user!.name); setDel(null); flash(`${e.label} deleted`) }}>Delete</Button></>}>
        <b className="text-ink">{String(del?.[e.titleField] ?? '')}</b> will be removed and the deletion recorded in the audit trail.
      </Modal>

      <Modal open={!!ask} onClose={() => setAsk(null)} title={ask ? (typeof ask.a.form!.title === 'function' ? ask.a.form!.title(ask.r) : ask.a.form!.title) : ''}
        footer={<><Button onClick={() => setAsk(null)}>Cancel</Button><Button variant="primary" onClick={() => ask && runAction(ask.a, ask.r, ask.input)}>{ask?.a.form?.submit ?? 'Confirm'}</Button></>}>
        {ask && <div className="space-y-3.5 text-ink">
          {ask.a.form!.note && <p className="text-[13px] text-mute">{typeof ask.a.form!.note === 'function' ? ask.a.form!.note(ask.r) : ask.a.form!.note}</p>}
          {(typeof ask.a.form!.fields === 'function' ? ask.a.form!.fields(ask.r) : ask.a.form!.fields).map((f) => <div key={f.key}><label className="mb-1 block text-[12.5px] font-semibold">{f.label}</label><Input f={f} value={ask.input[f.key]} row={ask.input} onChange={(v) => setAsk({ ...ask, err: undefined, input: { ...ask.input, [f.key]: v } })} />{f.hint && f.hint !== 'preview' && <p className="mt-1 text-[12px] text-faint">{f.hint}</p>}</div>)}
          {ask.err && <p className="text-[12.5px] font-medium text-red-700">{ask.err}</p>}
        </div>}
      </Modal>

      <Modal open={!!imp} onClose={() => setImp(null)} title={e.importer?.label ?? 'Import'}
        footer={<><Button onClick={() => setImp(null)}>Cancel</Button><Button variant="primary" disabled={!imp?.rows.length} onClick={() => {
          if (!imp) return
          ;[...imp.rows].reverse().forEach((r) => saveRow(e, r, user!.name, 'imported'))
          flash(`${imp.rows.length} ${imp.rows.length === 1 ? e.label.toLowerCase() : e.plural.toLowerCase()} added`); setImp(null)
        }}><Upload size={15} />Add {imp?.rows.length ?? 0}</Button></>}>
        {imp && <div className="space-y-2.5 text-ink">
          <p className="text-[13px]"><b>{imp.file}</b></p>
          {imp.error ? <p className="text-[13px] font-medium text-red-700">{imp.error}</p> : <p className="text-[13px]">{imp.rows.length} {imp.rows.length === 1 ? 'entry' : 'entries'} ready to add.</p>}
          {imp.note && <p className="text-[12.5px] leading-relaxed text-mute">{imp.note}</p>}
          {e.importer?.hint && <p className="text-[12px] leading-relaxed text-faint">{e.importer.hint}</p>}
        </div>}
      </Modal>

      <Modal open={!!exp} onClose={() => setExp(null)} title={exp && e.exports ? (e.exports.length === 1 ? e.exports[0].label : 'Download a return or file') : ''}
        footer={<><Button onClick={() => setExp(null)}>Cancel</Button><Button variant="primary" disabled={!exp?.month} onClick={() => {
          if (!exp || !e.exports) return
          const x = e.exports[exp.i], { name, text, type } = x.build(rows.filter((r) => x.month(r) === exp.month), exp.month)
          download(name, text, type); setExp(null); flash(`${name} downloaded`)
        }}><Download size={15} />Download</Button></>}>
        {exp && e.exports && <div className="space-y-3.5 text-ink">
          {e.exports.length > 1 && <div><label className="mb-1 block text-[12.5px] font-semibold">File</label>
            <select className="input" value={exp.i} onChange={(ev) => { const i = +ev.target.value, ms = monthsOf(i); setExp({ i, month: ms.includes(exp.month) ? exp.month : ms[0] ?? '' }) }}>{e.exports.map((x, i) => <option key={x.label} value={i}>{x.label}</option>)}</select></div>}
          <div><label className="mb-1 block text-[12.5px] font-semibold">Month</label>
            {months.length ? <select className="input" value={exp.month} onChange={(ev) => setExp({ ...exp, month: ev.target.value })}>{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>
              : <p className="text-[13px] text-mute">There are no {e.plural.toLowerCase()} yet.</p>}</div>
          {e.exports[exp.i].hint && <p className="text-[12.5px] leading-relaxed text-mute">{e.exports[exp.i].hint}</p>}
        </div>}
      </Modal>

      {toast && <div role="status" className="fade-in fixed bottom-6 left-1/2 z-[70] -translate-x-1/2 rounded-md bg-ink px-4 py-2.5 text-[13.5px] font-medium text-paper shadow-xl">{toast}</div>}
    </div>
  )
}

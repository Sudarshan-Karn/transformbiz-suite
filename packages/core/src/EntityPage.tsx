import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Eye, KanbanSquare, Lock, Pencil, Plus, Printer, Table2, Trash2 } from 'lucide-react'
import type { Entity, Field, QuickAction, Row } from './types'
import { removeRow, saveRow, useRows } from './db'
import { useAuth } from './auth'
import { cell, getEntity } from './registry'
import { aggregate, cn, download, fmtDate, money, moneyCompact, num, toCSV, toneOf } from './util'
import { Badge, Button, Drawer, Empty, Modal, PageHeader, SearchBox } from './ui'
import { icon as iconOf } from './icons'
import { getRows } from './db'

const PAGE = 10

function Cell({ f, r }: { f: Field; r: Row }) {
  const v = r[f.key]
  if (f.type === 'select') return v ? <Badge value={v} /> : <>—</>
  if (f.type === 'percent') {
    const n = Number(v) || 0
    return <div className="flex items-center gap-2"><div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, n)}%` }} /></div><span className="text-xs text-slate-600">{n}%</span></div>
  }
  if (f.type === 'boolean') return <Badge value={v ? 'Yes' : 'No'} tone={v ? 'green' : 'slate'} />
  if (f.type === 'money') return <span className="font-semibold tabular-nums text-slate-800">{money(Number(v) || 0)}</span>
  return <span className="text-slate-700">{cell(f, r)}</span>
}

function Input({ f, value, onChange, disabled }: { f: Field; value: any; onChange: (v: any) => void; disabled?: boolean }) {
  const common = { disabled, className: 'input' }
  switch (f.type) {
    case 'select':
      return <select {...common} value={value ?? ''} onChange={(e) => onChange(e.target.value)}><option value="">Select…</option>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>
    case 'ref': {
      const e = getEntity(f.ref!)
      const rows = getRows(f.ref!)
      return <select {...common} value={value ?? ''} onChange={(ev) => onChange(ev.target.value)}><option value="">Select…</option>{rows.map((r) => <option key={r.id} value={r.id}>{String(r[e?.titleField ?? 'id'])}</option>)}</select>
    }
    case 'textarea': return <textarea {...common} rows={3} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    case 'boolean': return <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!value} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />Enabled</label>
    case 'number': case 'money': case 'percent':
      return <input {...common} type="number" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
    case 'date': return <input {...common} type="date" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    case 'email': return <input {...common} type="email" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    default: return <input {...common} type={f.type === 'phone' ? 'tel' : 'text'} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
  }
}

function PrintSheet({ e, r }: { e: Entity; r: Row }) {
  return (
    <div id="print-sheet" className="hidden print:block">
      <div className="p-10 text-slate-900">
        <div className="flex items-start justify-between border-b-2 border-slate-900 pb-4">
          <div><h1 className="text-2xl font-bold">TransformBiz Demo Pvt. Ltd.</h1><p className="text-sm text-slate-500">12, Business Park, Mumbai 400001 · GSTIN 27ABCDE1234F1Z5</p></div>
          <div className="text-right"><p className="text-xl font-bold uppercase tracking-wide">{e.label}</p><p className="text-sm">{String(r[e.titleField] ?? '')}</p></div>
        </div>
        <table className="mt-6 w-full text-sm"><tbody>
          {e.fields.filter((f) => !(f.hideInForm && f.hideInTable)).map((f) => <tr key={f.key} className="border-b border-slate-200"><td className="w-1/3 py-2 font-medium text-slate-500">{f.label}</td><td className="py-2 font-semibold">{cell(f, r)}</td></tr>)}
        </tbody></table>
        <p className="mt-10 text-xs text-slate-400">Generated from TransformBiz demo · This is sample data for demonstration.</p>
      </div>
    </div>
  )
}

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

  const tabField = e.fields.find((f) => f.tabs)
  const filterFields = e.fields.filter((f) => f.filter)
  const tableFields = e.fields.filter((f) => !f.hideInTable)
  const formFields = e.fields.filter((f) => !f.hideInForm)
  const canCreate = can(e, 'create'), canEdit = can(e, 'edit'), canDelete = can(e, 'delete')

  const filtered = useMemo(() => {
    let r = rows
    if (tabField && tab !== 'All') r = r.filter((x) => x[tabField.key] === tab)
    for (const [k, v] of Object.entries(filters)) if (v) r = r.filter((x) => String(x[k]) === v)
    if (q.trim()) {
      const s = q.toLowerCase()
      r = r.filter((x) => e.fields.some((f) => cell(f, x).toLowerCase().includes(s)))
    }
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
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2200) }

  const openCreate = () => { setDraft({ id: '' }); setErrors({}); setDrawer({ mode: 'create', row: { id: '' } }) }
  const openRow = (r: Row, mode: 'view' | 'edit' = 'view') => { setDraft({ ...r }); setErrors({}); setDrawer({ mode, row: r }) }
  const submit = () => {
    const errs: Record<string, string> = {}
    formFields.forEach((f) => { if (f.required && (draft[f.key] === undefined || draft[f.key] === '')) errs[f.key] = `${f.label} is required` })
    setErrors(errs)
    if (Object.keys(errs).length) return
    saveRow(e, draft, user!.name)
    setDrawer(null); flash(drawer?.mode === 'create' ? `${e.label} created` : `${e.label} updated`)
  }
  const move = (r: Row, val: string) => { if (!canEdit || r[e.kanban!] === val) return; saveRow(e, { ...r, [e.kanban!]: val }, user!.name); flash(`Moved to ${val}`) }

  const labelOf = (a: QuickAction, r: Row) => (typeof a.label === 'function' ? a.label(r) : a.label)
  const actionsFor = (r: Row) => (canEdit ? (e.actions ?? []).filter((a) => a.when(r)) : [])
  const runAction = (a: QuickAction, r: Row) => {
    const ctx = { save: (key: string, row: Partial<Row>) => { const ent = getEntity(key); if (ent) saveRow(ent, row, user!.name) } }
    a.run?.(r, ctx)
    if (a.patch) saveRow(e, { ...r, ...a.patch(r) }, user!.name, a.verb)
    flash(a.toast ?? `${labelOf(a, r)} ✓`); setDrawer(null)
  }
  const ACT_CLS = { green: 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100', red: 'bg-rose-50 text-rose-700 ring-rose-200 hover:bg-rose-100', blue: 'bg-sky-50 text-sky-700 ring-sky-200 hover:bg-sky-100', slate: 'bg-slate-50 text-slate-700 ring-slate-200 hover:bg-slate-100' }
  const ActBtn = ({ a, r, small }: { a: QuickAction; r: Row; small?: boolean }) => { const I = a.icon ? iconOf(a.icon) : null; return <button onClick={(ev) => { ev.stopPropagation(); runAction(a, r) }} className={cn('inline-flex items-center gap-1.5 rounded-lg font-semibold ring-1 ring-inset transition', small ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-sm', ACT_CLS[a.tone ?? 'slate'])}>{I && <I size={small ? 13 : 15} />}{labelOf(a, r)}</button> }

  const toggleSort = (k: string) => setSort((s) => (s?.key === k ? (s.dir === 'asc' ? { key: k, dir: 'desc' } : null) : { key: k, dir: 'asc' }))

  const kb = e.kanban ? e.fields.find((f) => f.key === e.kanban)! : null
  const stats = e.stats ?? []

  return (
    <div className="fade-in">
      <PageHeader icon={e.icon} title={e.plural} subtitle={e.description}
        actions={<>
          <Button onClick={() => download(`${e.key}.csv`, toCSV(filtered, e.fields))}><Download size={16} />Export CSV</Button>
          {canCreate ? <Button variant="primary" onClick={openCreate}><Plus size={16} />New {e.label}</Button>
            : <span className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-slate-500"><Lock size={13} />Read-only for your role</span>}
        </>} />

      {stats.length > 0 && (
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((s, i) => {
            const rs = s.where ? rows.filter(s.where) : rows
            const v = aggregate(rs, s.agg, s.field)
            return <div key={i} className="card px-4 py-3"><p className="text-xs font-medium text-slate-500">{s.label}</p><p className="mt-1 text-xl font-bold">{s.format === 'money' ? moneyCompact(v) : num(v)}</p></div>
          })}
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <div className="w-full sm:w-64"><SearchBox value={q} onChange={(v) => { setQ(v); setPage(0) }} placeholder={`Search ${e.plural.toLowerCase()}…`} /></div>
          {filterFields.map((f) => (
            <select key={f.key} className="input !w-auto" value={filters[f.key] ?? ''} onChange={(ev) => { setFilters({ ...filters, [f.key]: ev.target.value }); setPage(0) }}>
              <option value="">{f.label}: all</option>{f.options!.map((o) => <option key={o}>{o}</option>)}
            </select>
          ))}
          <div className="ml-auto flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button onClick={() => setView('table')} className={cn('rounded-md p-1.5', view === 'table' ? 'bg-white shadow-sm text-accent' : 'text-slate-500')} title="Table"><Table2 size={16} /></button>
            {kb && <button onClick={() => setView('board')} className={cn('rounded-md p-1.5', view === 'board' ? 'bg-white shadow-sm text-accent' : 'text-slate-500')} title="Board"><KanbanSquare size={16} /></button>}
          </div>
        </div>

        {tabField && view === 'table' && (
          <div className="flex gap-1 overflow-x-auto border-b border-slate-100 px-4 pt-2">
            {['All', ...tabField.options!].map((t) => {
              const n = t === 'All' ? rows.length : rows.filter((r) => r[tabField.key] === t).length
              return <button key={t} onClick={() => { setTab(t); setPage(0) }} className={cn('whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition', tab === t ? 'border-accent text-accent' : 'border-transparent text-slate-500 hover:text-slate-800')}>{t} <span className="ml-1 rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">{n}</span></button>
            })}
          </div>
        )}

        {view === 'board' && kb ? (
          <div className="flex gap-4 overflow-x-auto bg-slate-50/60 p-4">
            {kb.options!.map((col) => {
              const items = filtered.filter((r) => r[kb.key] === col)
              return (
                <div key={col} className="w-72 shrink-0" onDragOver={(ev) => canEdit && ev.preventDefault()}
                  onDrop={(ev) => { const id = ev.dataTransfer.getData('text'); const r = rows.find((x) => x.id === id); if (r) move(r, col) }}>
                  <div className="mb-2 flex items-center justify-between px-1"><div className="flex items-center gap-2"><Badge value={col} /></div><span className="text-xs font-semibold text-slate-400">{items.length}</span></div>
                  <div className="min-h-24 space-y-2.5 rounded-xl bg-slate-100/70 p-2">
                    {items.map((r) => (
                      <div key={r.id} draggable={canEdit} onDragStart={(ev) => ev.dataTransfer.setData('text', r.id)} onClick={() => openRow(r)}
                        className="cursor-pointer rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                        <p className="text-sm font-semibold text-slate-800">{String(r[e.titleField])}</p>
                        {e.subtitleField && <p className="mt-0.5 text-xs text-slate-500">{cell(e.fields.find((f) => f.key === e.subtitleField)!, r)}</p>}
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {tableFields.filter((f) => f.key !== e.titleField && f.key !== e.subtitleField && f.key !== kb.key && (f.type === 'money' || f.type === 'date' || (f.type === 'select'))).slice(0, 3).map((f) => f.type === 'select' ? <Badge key={f.key} value={r[f.key]} /> : <span key={f.key} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{f.type === 'money' ? moneyCompact(r[f.key]) : fmtDate(r[f.key])}</span>)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        ) : filtered.length === 0 ? (
          <Empty title={`No ${e.plural.toLowerCase()} found`} hint="Try changing your search or filters.">{canCreate && <Button variant="primary" onClick={openCreate}><Plus size={16} />Add the first one</Button>}</Empty>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="tbl w-full">
                <thead><tr>
                  {tableFields.map((f) => (
                    <th key={f.key} onClick={() => toggleSort(f.key)} className="cursor-pointer select-none hover:text-slate-900">
                      <span className="inline-flex items-center gap-1">{f.label}{sort?.key === f.key && (sort.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</span>
                    </th>
                  ))}
                  <th className="text-right">Actions</th>
                </tr></thead>
                <tbody>
                  {pageRows.map((r) => (
                    <tr key={r.id} className="cursor-pointer" onClick={() => openRow(r)}>
                      {tableFields.map((f, i) => <td key={f.key} className={cn(i === 0 && 'font-semibold')}><Cell f={f} r={r} /></td>)}
                      <td className="text-right" onClick={(ev) => ev.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          {actionsFor(r).slice(0, 2).map((a, i) => <ActBtn key={i} a={a} r={r} small />)}
                          <button title="View" aria-label="View" onClick={() => openRow(r)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Eye size={16} /></button>
                          {canEdit && <button title="Edit" aria-label="Edit" onClick={() => openRow(r, 'edit')} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-accent"><Pencil size={16} /></button>}
                          {canDelete && <button title="Delete" aria-label="Delete" onClick={() => setDel(r)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={16} /></button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
              <span>Showing {cur * PAGE + 1}–{Math.min(filtered.length, cur * PAGE + PAGE)} of {filtered.length}</span>
              <div className="flex items-center gap-1">
                <button aria-label="Previous page" disabled={cur === 0} onClick={() => setPage(cur - 1)} className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-30"><ChevronLeft size={18} /></button>
                <span className="px-2 font-medium">{cur + 1} / {pages}</span>
                <button aria-label="Next page" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} className="rounded-lg p-1.5 hover:bg-slate-100 disabled:opacity-30"><ChevronRight size={18} /></button>
              </div>
            </div>
          </>
        )}
      </div>

      <Drawer open={!!drawer} onClose={() => setDrawer(null)} wide
        title={drawer?.mode === 'create' ? `New ${e.label}` : String(drawer?.row[e.titleField] ?? e.label)}
        subtitle={drawer?.mode === 'view' ? e.label : drawer?.mode === 'edit' ? `Editing ${e.label.toLowerCase()}` : 'Fill in the details below'}
        footer={drawer?.mode === 'view' ? (<>
          {actionsFor(drawer.row).map((a, i) => <ActBtn key={i} a={a} r={drawer.row} />)}
          {e.printable && <Button onClick={() => window.print()}><Printer size={16} />Print</Button>}
          {canDelete && <Button variant="danger" onClick={() => { setDel(drawer!.row); setDrawer(null) }}><Trash2 size={16} />Delete</Button>}
          {canEdit && <Button variant="primary" onClick={() => setDrawer({ mode: 'edit', row: drawer!.row })}><Pencil size={16} />Edit</Button>}
        </>) : (<><Button onClick={() => setDrawer(null)}>Cancel</Button><Button variant="primary" onClick={submit}>{drawer?.mode === 'create' ? `Create ${e.label}` : 'Save changes'}</Button></>)}>
        {drawer?.mode === 'view' ? (
          <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
            {e.fields.filter((f) => !(f.hideInForm && f.hideInTable)).map((f) => <div key={f.key} className={cn(f.type === 'textarea' && 'sm:col-span-2')}><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">{f.label}</dt><dd className="mt-1 text-sm text-slate-800"><Cell f={f} r={drawer.row} /></dd></div>)}
          </dl>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {formFields.map((f) => (
              <div key={f.key} className={cn(f.type === 'textarea' && 'sm:col-span-2')}>
                <label className="mb-1.5 block text-sm font-semibold text-slate-700">{f.label}{f.required && <span className="text-rose-500"> *</span>}</label>
                <Input f={f} value={draft[f.key]} onChange={(v) => setDraft({ ...draft, [f.key]: v })} />
                {f.hint && <p className="mt-1 text-xs text-slate-400">{f.hint}</p>}
                {errors[f.key] && <p className="mt-1 text-xs font-medium text-rose-600">{errors[f.key]}</p>}
              </div>
            ))}
            {e.fields.some((f) => f.hideInForm) && <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 sm:col-span-2">Some fields (codes, totals, status) are calculated automatically when you save.</p>}
          </div>
        )}
      </Drawer>
      {drawer?.mode === 'view' && e.printable && <PrintSheet e={e} r={drawer.row} />}

      <Modal open={!!del} onClose={() => setDel(null)} title={`Delete this ${e.label.toLowerCase()}?`}
        footer={<><Button onClick={() => setDel(null)}>Cancel</Button><Button variant="danger" onClick={() => { removeRow(e, del!.id, user!.name); setDel(null); flash(`${e.label} deleted`) }}>Delete</Button></>}>
        <b className="text-slate-800">{String(del?.[e.titleField] ?? '')}</b> will be removed. This is recorded in the activity log.
      </Modal>

      {toast && <div className="fade-in fixed bottom-6 left-1/2 z-[70] -translate-x-1/2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-xl">{toast}</div>}
    </div>
  )
}
export { toneOf }

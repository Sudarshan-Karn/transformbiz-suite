import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, Kanban, Lock, Pencil, Plus, Printer, Table2, Trash2 } from 'lucide-react'
import type { Entity, Field, QuickAction, Row } from './types'
import { getRows, removeRow, saveRow, useRows } from './db'
import { useAuth } from './auth'
import { cell, getEntity } from './registry'
import { aggregate, cn, download, fmtDate, fmtTime, moneyCompact, num, toCSV } from './util'
import { Badge, Button, Drawer, Empty, Modal, PageHeader, SearchBox } from './ui'
import { icon as iconOf } from './icons'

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
  return <>{cell(f, r)}</>
}

function Input({ f, value, onChange }: { f: Field; value: any; onChange: (v: any) => void }) {
  const common = { className: 'input' }
  switch (f.type) {
    case 'select':
      return <select {...common} value={value ?? ''} onChange={(e) => onChange(e.target.value)}><option value="">Select…</option>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>
    case 'ref': {
      const e = getEntity(f.ref!)
      return <select {...common} value={value ?? ''} onChange={(ev) => onChange(ev.target.value)}><option value="">Select…</option>{getRows(f.ref!).map((r) => <option key={r.id} value={r.id}>{String(r[e?.titleField ?? 'id'])}</option>)}</select>
    }
    case 'textarea': return <textarea {...common} rows={3} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    case 'boolean': return <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />Yes</label>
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
      <div className="p-10 text-black">
        <div className="flex items-start justify-between border-b-2 border-black pb-4">
          <div><h1 className="display text-2xl font-bold">TransformBiz Demo Pvt. Ltd.</h1><p className="text-sm">12, Business Park, Mumbai 400001 · GSTIN 27ABCDE1234F1Z5</p></div>
          <div className="text-right"><p className="display text-xl font-bold uppercase tracking-wide">{e.label}</p><p className="mono text-sm">{String(r[e.titleField] ?? '')}</p></div>
        </div>
        <table className="mt-6 w-full text-sm"><tbody>
          {e.fields.filter((f) => !(f.hideInForm && f.hideInTable)).map((f) => <tr key={f.key} className="border-b border-stone-300"><td className="w-1/3 py-2 text-stone-600">{f.label}</td><td className="py-2 font-semibold">{cell(f, r)}</td></tr>)}
        </tbody></table>
        <p className="mt-10 text-xs text-stone-500">Generated from the TransformBiz demo. Sample data for demonstration only.</p>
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
  const ACT: Record<string, string> = { green: 'border-emerald-700/40 text-emerald-800 hover:bg-emerald-700 hover:text-white', red: 'border-red-700/40 text-red-800 hover:bg-red-700 hover:text-white', blue: 'border-blue-700/40 text-blue-800 hover:bg-blue-700 hover:text-white', slate: 'border-line2 text-ink hover:bg-ink hover:text-paper' }
  const ActBtn = ({ a, r, small }: { a: QuickAction; r: Row; small?: boolean }) => { const I = a.icon ? iconOf(a.icon) : null; return <button data-action onClick={(ev) => { ev.stopPropagation(); runAction(a, r) }} className={cn('inline-flex items-center gap-1.5 rounded-md border bg-surface font-medium transition', small ? 'px-2.5 py-1 text-[12px]' : 'px-3.5 py-1.5 text-[13.5px]', ACT[a.tone ?? 'slate'])}>{I && <I size={small ? 12 : 14} strokeWidth={2} />}{labelOf(a, r)}</button> }

  const toggleSort = (k: string) => setSort((s) => (s?.key === k ? (s.dir === 'asc' ? { key: k, dir: 'desc' } : null) : { key: k, dir: 'asc' }))
  const kb = e.kanban ? e.fields.find((f) => f.key === e.kanban)! : null
  const stats = e.stats ?? []

  return (
    <div className="fade-in">
      <PageHeader kicker={`${e.label} register`} title={e.plural} subtitle={e.description}
        actions={<>
          <Button onClick={() => download(`${e.key}.csv`, toCSV(filtered, e.fields))}><Download size={15} />Export CSV</Button>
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
              <option value="">{f.label}: all</option>{f.options!.map((o) => <option key={o}>{o}</option>)}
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
            <div className="overflow-x-auto">
              <table className="tbl w-full">
                <thead><tr>
                  {tableFields.map((f) => (
                    <th key={f.key} onClick={() => toggleSort(f.key)} className={cn('cursor-pointer select-none hover:text-ink', isNum(f) && 'num')}>
                      <span className="inline-flex items-center gap-1">{f.label}{sort?.key === f.key && (sort.dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}</span>
                    </th>
                  ))}
                  <th className="text-right">Actions</th>
                </tr></thead>
                <tbody>
                  {pageRows.map((r) => (
                    <tr key={r.id} className="cursor-pointer" onClick={() => openRow(r)}>
                      {tableFields.map((f, i) => <td key={f.key} className={cn(isNum(f) && 'num', i === 0 && 'font-medium')}><Cell f={f} r={r} /></td>)}
                      <td className="text-right" onClick={(ev) => ev.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          {actionsFor(r).slice(0, 2).map((a, i) => <ActBtn key={i} a={a} r={r} small />)}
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
          {e.printable && <Button onClick={() => window.print()}><Printer size={15} />Print</Button>}
          {canDelete && <Button variant="danger" onClick={() => { setDel(drawer!.row); setDrawer(null) }}><Trash2 size={15} />Delete</Button>}
          {canEdit && <Button variant="primary" onClick={() => setDrawer({ mode: 'edit', row: drawer!.row })}><Pencil size={15} />Edit</Button>}
        </>) : (<><Button onClick={() => setDrawer(null)}>Cancel</Button><Button variant="primary" onClick={submit}>{drawer?.mode === 'create' ? `Create ${e.label.toLowerCase()}` : 'Save changes'}</Button></>)}>
        {drawer?.mode === 'view' ? (<>
          <dl className="grid gap-x-8 sm:grid-cols-2">
            {e.fields.filter((f) => !(f.hideInForm && f.hideInTable)).map((f) => <div key={f.key} className={cn('border-b border-line py-3', f.type === 'textarea' && 'sm:col-span-2')}><dt className="kicker">{f.label}</dt><dd className={cn('mt-1 text-[14.5px]', isNum(f) && 'mono')}><Cell f={f} r={drawer.row} /></dd></div>)}
          </dl>
          <History e={e} r={drawer.row} />
        </>) : (
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            {formFields.map((f) => (
              <div key={f.key} className={cn(f.type === 'textarea' && 'sm:col-span-2')}>
                <label className="mb-1.5 block text-[12.5px] font-semibold">{f.label}{f.required && <span className="text-red-600"> *</span>}</label>
                <Input f={f} value={draft[f.key]} onChange={(v) => setDraft({ ...draft, [f.key]: v })} />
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

      {toast && <div role="status" className="fade-in fixed bottom-6 left-1/2 z-[70] -translate-x-1/2 rounded-md bg-ink px-4 py-2.5 text-[13.5px] font-medium text-paper shadow-xl">{toast}</div>}
    </div>
  )
}

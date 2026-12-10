import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { ModuleDef, Widget, Row } from './types'
import { useRows } from './db'
import { getEntity, refLabel } from './registry'
import { aggregate, cn, lastMonths, money, moneyCompact, num } from './util'
import { icon } from './icons'
import { Badge, TONE_DOT } from './ui'
import type { Tone } from './types'
import { useAuth } from './auth'

export const PALETTE = ['var(--accent)', '#14b8a6', '#f59e0b', '#ec4899', '#64748b', '#8b5cf6', '#22c55e', '#0ea5e9']
const TONE_BG: Record<Tone, string> = { green: 'bg-emerald-50 text-emerald-600', amber: 'bg-amber-50 text-amber-600', red: 'bg-rose-50 text-rose-600', blue: 'bg-sky-50 text-sky-600', violet: 'bg-violet-50 text-violet-600', teal: 'bg-teal-50 text-teal-600', slate: 'bg-slate-100 text-slate-600' }

const fmt = (v: number, f?: string) => (f === 'money' ? moneyCompact(v) : f === 'percent' ? `${Math.round(v)}%` : num(v))

export function Kpi({ w }: { w: Extract<Widget, { type: 'kpi' }> }) {
  const rows = useRows(w.entity)
  const v = useMemo(() => aggregate(w.where ? rows.filter(w.where) : rows, w.agg, w.field), [rows, w])
  const I = icon(w.icon)
  return (
    <div className="card fade-in p-5">
      <div className="flex items-start justify-between">
        <p className="text-sm font-medium text-slate-500">{w.label}</p>
        <div className={cn('grid h-9 w-9 place-items-center rounded-xl', TONE_BG[w.tone ?? 'blue'])}><I size={18} /></div>
      </div>
      <p className="mt-3 text-[28px] font-bold leading-none tracking-tight text-slate-900">{fmt(v, w.format)}</p>
      {w.hint && <p className="mt-2 text-xs text-slate-500">{w.hint}</p>}
    </div>
  )
}

function bucketData(rows: Row[], w: Extract<Widget, { type: 'chart' }>) {
  const src = w.where ? rows.filter(w.where) : rows
  const ent = getEntity(w.entity)
  const byField = ent?.fields.find((f) => f.key === w.by)
  const keyOf = (r: Row): string => {
    if (w.bucket === 'month') return String(r[w.by] ?? '').slice(0, 7)
    const v = r[w.by]
    return byField?.type === 'ref' ? refLabel(byField.ref!, v) : String(v ?? '—')
  }
  const splits = w.split ? [...new Set(src.map((r) => String(r[w.split!] ?? '—')))].slice(0, 5) : []
  let keys: { key: string; label: string }[]
  if (w.bucket === 'month') keys = lastMonths(6)
  else {
    const totals = new Map<string, number>()
    src.forEach((r) => totals.set(keyOf(r), (totals.get(keyOf(r)) ?? 0) + (w.agg === 'count' ? 1 : Number(r[w.field!]) || 0)))
    const order = byField?.options
    keys = [...totals.keys()].sort((a, b) => (order ? order.indexOf(a) - order.indexOf(b) : (totals.get(b)! - totals.get(a)!))).slice(0, 8).map((k) => ({ key: k, label: k }))
  }
  const data = keys.map((k) => {
    const rs = src.filter((r) => keyOf(r) === k.key)
    const o: Record<string, any> = { name: k.label }
    if (w.split) splits.forEach((s) => (o[s] = Math.round(aggregate(rs.filter((r) => String(r[w.split!]) === s), w.agg, w.field))))
    else o.value = Math.round(aggregate(rs, w.agg, w.field) * 10) / 10
    return o
  })
  return { data, splits }
}

const tip = (money_?: boolean) => ({ contentStyle: { borderRadius: 12, border: '1px solid #e8eaf2', boxShadow: '0 8px 24px rgba(15,23,42,.08)', fontSize: 13 }, formatter: (v: any) => (money_ ? money(Number(v)) : num(Number(v))) })

export function ChartCard({ w }: { w: Extract<Widget, { type: 'chart' }> }) {
  const rows = useRows(w.entity)
  const { data, splits } = useMemo(() => bucketData(rows, w), [rows, w])
  const series = w.split ? splits : ['value']
  const gid = w.title.replace(/[^a-z0-9]/gi, '')
  const axis = { tick: { fontSize: 12, fill: '#64748b' }, axisLine: false, tickLine: false } as const
  const yfmt = (v: number) => (w.money ? moneyCompact(v) : String(v))
  const span = w.span ?? 6
  const spanCls = { 4: 'lg:col-span-4', 6: 'lg:col-span-6', 8: 'lg:col-span-8', 12: 'lg:col-span-12' }[span]
  return (
    <div className={cn('card fade-in p-5 md:col-span-2', spanCls)}>
      <div className="mb-3"><h3 className="font-semibold text-slate-900">{w.title}</h3>{w.subtitle && <p className="text-xs text-slate-500">{w.subtitle}</p>}</div>
      <div className="h-64">
        {data.length === 0 ? <p className="grid h-full place-items-center text-sm text-slate-400">No data yet</p> : (
          <ResponsiveContainer width="100%" height="100%">
            {w.kind === 'pie' ? (
              <PieChart>
                <Pie data={data} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="82%" paddingAngle={2} stroke="none">
                  {data.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                </Pie>
                <Tooltip {...tip(w.money)} /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
              </PieChart>
            ) : w.kind === 'area' ? (
              <AreaChart data={data} margin={{ left: -10, right: 8, top: 8 }}>
                <defs>{series.map((s, i) => <linearGradient key={s} id={`g${gid}${i}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={PALETTE[i]} stopOpacity={0.3} /><stop offset="100%" stopColor={PALETTE[i]} stopOpacity={0} /></linearGradient>)}</defs>
                <CartesianGrid vertical={false} stroke="#eef0f6" /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={yfmt} width={56} /><Tooltip {...tip(w.money)} />
                {series.map((s, i) => <Area key={s} type="monotone" dataKey={s} stroke={PALETTE[i]} strokeWidth={2.5} fill={`url(#g${gid}${i})`} />)}
                {w.split && <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />}
              </AreaChart>
            ) : w.kind === 'hbar' ? (
              <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid horizontal={false} stroke="#eef0f6" /><XAxis type="number" {...axis} tickFormatter={yfmt} /><YAxis type="category" dataKey="name" {...axis} width={96} /><Tooltip {...tip(w.money)} cursor={{ fill: '#f4f6fb' }} />
                {series.map((s, i) => <Bar key={s} dataKey={s} fill={PALETTE[i]} radius={[0, 6, 6, 0]} barSize={18} stackId={w.split ? 'a' : undefined} />)}
              </BarChart>
            ) : (
              <BarChart data={data} margin={{ left: -10, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} stroke="#eef0f6" /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={yfmt} width={56} /><Tooltip {...tip(w.money)} cursor={{ fill: '#f4f6fb' }} />
                {series.map((s, i) => <Bar key={s} dataKey={s} fill={PALETTE[i]} radius={w.split ? 0 : [6, 6, 0, 0]} barSize={w.split ? 22 : 28} stackId={w.split ? 'a' : undefined} />)}
                {w.split && <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />}
              </BarChart>
            )}
          </ResponsiveContainer>
        )}
      </div>
    </div>
  )
}

export function ListCard({ w, base }: { w: Extract<Widget, { type: 'list' }>; base: string }) {
  const rows = useRows(w.entity)
  const ent = getEntity(w.entity)!
  const shown = useMemo(() => {
    let r = w.where ? rows.filter(w.where) : [...rows]
    if (w.sort) r.sort((a, b) => (a[w.sort!.key] > b[w.sort!.key] ? 1 : -1) * (w.sort!.dir === 'asc' ? 1 : -1))
    return r.slice(0, w.limit ?? 5)
  }, [rows, w])
  const fld = (k?: string) => ent.fields.find((f) => f.key === k)
  const show = (k: string | undefined, r: Row) => { const f = fld(k); if (!k) return ''; if (!f) return String(r[k] ?? ''); return f.type === 'ref' ? refLabel(f.ref!, r[k]) : f.type === 'money' ? money(r[k]) : f.type === 'percent' ? `${r[k]}%` : String(r[k] ?? '') }
  const spanCls = { 4: 'lg:col-span-4', 6: 'lg:col-span-6', 8: 'lg:col-span-8', 12: 'lg:col-span-12' }[w.span ?? 6]
  return (
    <div className={cn('card fade-in p-5 md:col-span-2', spanCls)}>
      <div className="mb-3 flex items-center justify-between">
        <div><h3 className="font-semibold text-slate-900">{w.title}</h3>{w.subtitle && <p className="text-xs text-slate-500">{w.subtitle}</p>}</div>
        <Link to={`${base}/${w.entity}`} className="text-sm font-semibold text-accent hover:underline">View all →</Link>
      </div>
      {shown.length === 0 ? <p className="py-8 text-center text-sm text-slate-400">Nothing here — all clear 🎉</p> : (
        <ul className="divide-y divide-slate-100">
          {shown.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0"><p className="truncate text-sm font-semibold text-slate-800">{show(w.primary, r)}</p>{w.secondary && <p className="truncate text-xs text-slate-500">{show(w.secondary, r)}</p>}</div>
              <div className="flex shrink-0 items-center gap-3">
                {w.value && <span className="text-sm font-semibold text-slate-700">{show(w.value, r)}</span>}
                {w.badge && <Badge value={String(r[w.badge])} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function Dashboard({ mod, base }: { mod: ModuleDef; base: string }) {
  const { user } = useAuth()
  const kpis = mod.dashboard.filter((w) => w.type === 'kpi') as Extract<Widget, { type: 'kpi' }>[]
  const rest = mod.dashboard.filter((w) => w.type !== 'kpi')
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">{greet}, {user?.name.split(' ')[0]} 👋</h1><p className="mt-0.5 text-sm text-slate-500">Here's what's happening in <b className="text-slate-700">{mod.name}</b> today.</p></div>
        <div className="flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-slate-500 ring-1 ring-slate-200"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />Live demo data</div>
      </div>
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{kpis.map((w, i) => <Kpi key={i} w={w} />)}</div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-12">
        {rest.map((w, i) => w.type === 'chart' ? <ChartCard key={i} w={w} /> : w.type === 'list' ? <ListCard key={i} w={w} base={base} /> : null)}
      </div>
    </div>
  )
}
export { TONE_DOT }

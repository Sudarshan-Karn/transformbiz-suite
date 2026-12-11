import type { ReactNode } from 'react'
import { cn } from './util'
import { TONE_DOT_HEX } from './ui'
import type { Tone } from './types'

export const C = { good: '#16803c', warn: '#c2750c', bad: '#c42b2b', info: '#2563eb', mute: '#b8b09c', ink: '#1a1812', accent: 'var(--accent)' }

/** A titled block separated by hairlines — the building unit of every home screen. */
export function Panel({ title, kicker, action, children, className, pad = true }: { title?: string; kicker?: string; action?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cn('card', className)}>
      {(title || action) && (
        <header className="flex items-baseline justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">{kicker && <p className="kicker">{kicker}</p>}{title && <h2 className="display truncate text-[19px] font-semibold leading-tight">{title}</h2>}</div>
          {action && <div className="shrink-0 text-[13px]">{action}</div>}
        </header>
      )}
      <div className={pad ? 'p-5' : ''}>{children}</div>
    </section>
  )
}

/** The one-sentence briefing at the top of each home screen. */
export function Brief({ kicker, children }: { kicker?: string; children: ReactNode }) {
  return (
    <div className="mb-7 max-w-4xl">
      {kicker && <p className="kicker mb-2.5 text-accent-ink">{kicker}</p>}
      <p className="display text-[30px] font-medium leading-[1.22] sm:text-[36px]">{children}</p>
    </div>
  )
}
export const Hl = ({ children, tone = 'accent' }: { children: ReactNode; tone?: 'accent' | 'bad' | 'good' | 'warn' }) => (
  <span className="whitespace-nowrap font-semibold" style={{ color: tone === 'bad' ? C.bad : tone === 'good' ? C.good : tone === 'warn' ? C.warn : 'var(--accent-ink)' }}>{children}</span>
)

export function Figure({ label, value, sub, tone, size = 'md' }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone; size?: 'md' | 'lg' }) {
  return (
    <div>
      <p className="kicker">{label}</p>
      <p className={cn('display mt-1 font-semibold leading-none', size === 'lg' ? 'text-[52px]' : 'text-[32px]')} style={tone ? { color: TONE_DOT_HEX[tone] } : undefined}>{value}</p>
      {sub && <p className="mt-1.5 text-[12.5px] text-mute">{sub}</p>}
    </div>
  )
}

export function Spark({ data, w = 96, h = 28, color = 'var(--accent)', fill = true }: { data: number[]; w?: number; h?: number; color?: string; fill?: boolean }) {
  if (data.length < 2) return <svg width={w} height={h} />
  const min = Math.min(...data), max = Math.max(...data), span = max - min || 1
  const pts = data.map((v, i) => [2 + (i / (data.length - 1)) * (w - 4), h - 3 - ((v - min) / span) * (h - 6)] as const)
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const last = pts[pts.length - 1]
  return (
    <svg width={w} height={h} className="overflow-visible">
      {fill && <path d={`${line} L${last[0]} ${h} L${pts[0][0]} ${h} Z`} fill={color} opacity=".1" />}
      <path d={line} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.6" fill={color} />
    </svg>
  )
}

/** Horizontal bar with an optional target tick — "where am I against where I should be". */
export function Bullet({ value, max, target, color = 'var(--accent)', h = 8 }: { value: number; max: number; target?: number; color?: string; h?: number }) {
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / (max || 1)) * 100))}%`
  return (
    <div className="relative w-full min-w-[80px]" style={{ height: h + 8 }}>
      <div className="absolute left-0 right-0 rounded-full bg-line" style={{ top: 4, height: h }} />
      <div className="grow-x absolute left-0 rounded-full" style={{ top: 4, height: h, width: pct(value), background: color }} />
      {target !== undefined && <div className="absolute w-[2px] bg-ink" style={{ left: pct(target), top: 0, bottom: 0 }} title={`Target ${target}`} />}
    </div>
  )
}

/** One proportional bar split into labelled segments, with a legend that carries the numbers. */
export function SegBar({ parts, format = (n: number) => String(n), height = 34 }: { parts: { label: string; value: number; color: string; sub?: string }[]; format?: (n: number) => string; height?: number }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1
  return (
    <div>
      <div className="flex overflow-hidden rounded-md" style={{ height }}>
        {parts.map((p) => p.value > 0 && <div key={p.label} className="grow-x relative" style={{ width: `${(p.value / total) * 100}%`, background: p.color }} title={`${p.label}: ${format(p.value)}`} />)}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {parts.map((p) => (
          <div key={p.label} className="min-w-0">
            <p className="flex items-center gap-1.5 text-[12px] text-mute"><i className="inline-block h-2 w-2 rounded-sm" style={{ background: p.color }} />{p.label}</p>
            <p className="mono text-[15px] font-medium">{format(p.value)}</p>
            {p.sub && <p className="text-[11.5px] text-faint">{p.sub}</p>}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Two values per row (e.g. our price vs market), joined by a line. */
export function Dumbbell({ rows, format = (n: number) => String(n), aLabel, bLabel }: { rows: { label: string; sub?: string; a: number; b: number }[]; format?: (n: number) => string; aLabel: string; bLabel: string }) {
  const max = Math.max(...rows.flatMap((r) => [r.a, r.b]), 1)
  return (
    <div>
      <div className="mb-3 flex gap-5 text-[12px] text-mute"><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: C.ink }} />{aLabel}</span><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: C.mute, background: '#fff' }} />{bLabel}</span></div>
      <div className="space-y-3">
        {rows.map((r) => {
          const over = r.a > r.b * 1.02
          const x1 = (Math.min(r.a, r.b) / max) * 100, x2 = (Math.max(r.a, r.b) / max) * 100
          return (
            <div key={r.label} className="grid grid-cols-[150px_1fr_72px] items-center gap-3">
              <div className="min-w-0"><p className="truncate text-[13px] font-medium">{r.label}</p>{r.sub && <p className="truncate text-[11.5px] text-faint">{r.sub}</p>}</div>
              <div className="relative h-5">
                <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
                <div className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full" style={{ left: `${x1}%`, width: `${Math.max(0.5, x2 - x1)}%`, background: over ? C.bad : C.good, opacity: .55 }} />
                <i className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white" style={{ left: `${(r.b / max) * 100}%`, borderColor: C.mute }} />
                <i className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${(r.a / max) * 100}%`, background: C.ink }} />
              </div>
              <p className="mono text-right text-[12.5px]" style={{ color: over ? C.bad : C.good }}>{r.a > r.b ? '+' : ''}{(((r.a - r.b) / r.b) * 100).toFixed(1)}%</p>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function Stepper({ steps, current, done }: { steps: string[]; current: number; done?: boolean }) {
  return (
    <div className="flex items-center">
      {steps.map((s, i) => {
        const state = done || i < current ? 'done' : i === current ? 'now' : 'todo'
        return (
          <div key={s} className="flex items-center">
            <span className={cn('grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-semibold', state === 'done' && 'bg-ink text-paper', state === 'now' && 'bg-accent text-white ring-4 ring-accent/15', state === 'todo' && 'border border-line2 text-faint')} title={s}>{state === 'done' ? '✓' : i + 1}</span>
            <span className={cn('ml-1.5 text-[11.5px]', state === 'todo' ? 'text-faint' : 'font-medium text-ink')}>{s}</span>
            {i < steps.length - 1 && <span className={cn('mx-2 h-px w-4', state === 'done' ? 'bg-ink' : 'bg-line2')} />}
          </div>
        )
      })}
    </div>
  )
}

export function Heat({ rows, cols, legend }: { rows: { label: string; cells: { v: string; color: string; title: string }[] }[]; cols: string[]; legend?: { label: string; color: string }[] }) {
  return (
    <div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[420px] gap-y-1" style={{ gridTemplateColumns: `130px repeat(${cols.length}, minmax(26px, 1fr))` }}>
          <span />{cols.map((c) => <span key={c} className="text-center text-[10.5px] text-faint">{c}</span>)}
          {rows.map((r) => (
            <div key={r.label} className="contents">
              <span className="truncate pr-2 text-[12.5px]">{r.label}</span>
              {r.cells.map((c, i) => <span key={i} className="mx-0.5 h-5 rounded-[3px]" style={{ background: c.color }} title={c.title} />)}
            </div>
          ))}
        </div>
      </div>
      {legend && <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-mute">{legend.map((l) => <span key={l.label} className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: l.color }} />{l.label}</span>)}</div>}
    </div>
  )
}

/** Compact rows: label — bar — value. Used for funnels, workloads and splits. */
export function BarRows({ rows, format = (n: number) => String(n), color = 'var(--accent)' }: { rows: { label: string; value: number; sub?: ReactNode; color?: string; right?: ReactNode }[]; format?: (n: number) => string; color?: string }) {
  const max = Math.max(...rows.map((r) => r.value), 1)
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[minmax(90px,150px)_1fr_auto] items-center gap-3">
          <div className="min-w-0"><p className="truncate text-[13px]">{r.label}</p>{r.sub && <p className="truncate text-[11.5px] text-faint">{r.sub}</p>}</div>
          <div className="h-[14px] rounded-[3px] bg-line/60"><div className="grow-x h-full rounded-[3px]" style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%`, background: r.color ?? color }} /></div>
          <div className="mono min-w-[64px] text-right text-[12.5px]">{r.right ?? format(r.value)}</div>
        </div>
      ))}
    </div>
  )
}

export function Dot({ color, className }: { color: string; className?: string }) { return <i className={cn('inline-block h-2 w-2 rounded-full', className)} style={{ background: color }} /> }

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Bell, BellOff, Check, TrendingDown, TrendingUp, Minus } from 'lucide-react'
import { cn, fmtDate, todayISO, daysBetween } from './util'
import { TONE_DOT_HEX } from './ui'
import type { Tone } from './types'
import { Spark, C } from './viz'
import { icon } from './icons'
import { MessageButton, type Nudge } from './nudge'

/* ------------------------------------------------------------------ */
/* Metric cards: the key numbers at the top of every module home       */
/* ------------------------------------------------------------------ */

export interface Metric {
  label: string
  value: ReactNode
  /** one short line under the number, e.g. "12 invoices" */
  sub?: ReactNode
  /** change against the previous period, as a percentage (e.g. -12.5) */
  delta?: number
  /** which direction is good news; default 'up' */
  goodWhen?: 'up' | 'down'
  /** e.g. "vs last month" */
  deltaLabel?: string
  spark?: number[]
  tone?: Tone
  icon?: string
  /** where the card goes when clicked */
  to?: string
}

export function MetricCard({ m }: { m: Metric }) {
  const I = m.icon ? icon(m.icon) : null
  const good = m.delta === undefined ? null : (m.goodWhen ?? 'up') === 'up' ? m.delta >= 0 : m.delta <= 0
  const DIcon = m.delta === undefined ? null : m.delta > 0 ? TrendingUp : m.delta < 0 ? TrendingDown : Minus
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="kicker truncate">{m.label}</p>
        {I && <I size={15} strokeWidth={1.8} className="shrink-0 text-faint" />}
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p className="display mono truncate text-[28px] font-semibold leading-none" style={m.tone ? { color: TONE_DOT_HEX[m.tone] } : undefined}>{m.value}</p>
        {m.spark && m.spark.length > 1 && <Spark data={m.spark} w={72} h={26} />}
      </div>
      <div className="mt-2 flex min-h-[18px] flex-wrap items-center gap-x-2 text-[12px] text-mute">
        {DIcon && (
          <span className="inline-flex items-center gap-0.5 font-semibold" style={{ color: good ? C.good : C.bad }}>
            <DIcon size={13} strokeWidth={2} />{Math.abs(m.delta!).toFixed(Math.abs(m.delta!) < 10 ? 1 : 0)}%
          </span>
        )}
        {m.delta !== undefined && <span className="text-faint">{m.deltaLabel ?? 'vs last month'}</span>}
        {m.sub && <span className="truncate">{m.sub}</span>}
      </div>
    </>
  )
  const cls = 'card block min-w-0 px-4 py-3.5'
  return m.to
    ? <Link to={m.to} className={cn(cls, 'transition hover:border-line2 hover:shadow-md')}>{body}</Link>
    : <div className={cls}>{body}</div>
}

/** A row of metric cards. Four or five is the sweet spot; the row wraps on small screens. */
export function MetricRow({ metrics, className }: { metrics: Metric[]; className?: string }) {
  const cols = metrics.length >= 5 ? 'xl:grid-cols-5' : metrics.length === 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3'
  return <div className={cn('grid grid-cols-2 gap-3 md:grid-cols-3', cols, className)}>{metrics.map((m) => <MetricCard key={m.label} m={m} />)}</div>
}

/* ------------------------------------------------------------------ */
/* Work area: the main working column with a rail alongside           */
/* ------------------------------------------------------------------ */

/** Main work on the left, alerts and timeline in a rail on the right (stacks below on small screens). */
export function WorkArea({ children, aside, className }: { children: ReactNode; aside?: ReactNode; className?: string }) {
  if (!aside) return <div className={cn('min-w-0 space-y-5', className)}>{children}</div>
  return (
    <div className={cn('grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]', className)}>
      <div className="min-w-0 space-y-5">{children}</div>
      <aside className="min-w-0 space-y-5">{aside}</aside>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Alerts                                                              */
/* ------------------------------------------------------------------ */

export type AlertLevel = 'critical' | 'warn' | 'info'
export interface Alert {
  /** stable id, used to remember dismissals, e.g. `inv-overdue-${row.id}` */
  id: string
  level: AlertLevel
  title: string
  detail?: string
  /** ISO date the thing is due or happened */
  due?: string
  /** app route to fix it, e.g. '/m/payments/e/invoices' */
  to?: string
  /** module short name, shown in the suite-wide bell */
  module?: string
  /** the customer, supplier or employee to message about it: shows a WhatsApp / email button */
  nudge?: Nudge
}

const LEVEL: Record<AlertLevel, { color: string; label: string; rank: number }> = {
  critical: { color: C.bad, label: 'Urgent', rank: 0 },
  warn: { color: C.warn, label: 'Soon', rank: 1 },
  info: { color: C.info, label: 'FYI', rank: 2 },
}

const DKEY = 'tb:alerts:dismissed'
function readDismissed(): Record<string, string> { try { return JSON.parse(localStorage.getItem(DKEY) || '{}') } catch { return {} } }
/** Dismissed alerts stay hidden until the date stored (snooze) or for good ('x'). */
function useDismissed() {
  const [d, setD] = useState<Record<string, string>>(readDismissed)
  useEffect(() => {
    const h = (e: StorageEvent) => { if (e.key === DKEY) setD(readDismissed()) }
    const own = () => setD(readDismissed())
    window.addEventListener('storage', h); window.addEventListener('tb-alerts', own)
    return () => { window.removeEventListener('storage', h); window.removeEventListener('tb-alerts', own) }
  }, [])
  const set = (id: string, until: string) => {
    const next = { ...readDismissed(), [id]: until }
    try { localStorage.setItem(DKEY, JSON.stringify(next)) } catch {}
    setD(next); window.dispatchEvent(new Event('tb-alerts'))
  }
  const hidden = (id: string) => { const u = d[id]; return !!u && (u === 'x' || u > todayISO()) }
  return { hidden, dismiss: (id: string) => set(id, 'x'), snooze: (id: string) => { const t = new Date(); t.setDate(t.getDate() + 1); set(id, t.toISOString().slice(0, 10)) } }
}

export function sortAlerts(a: Alert[]) { return [...a].sort((x, y) => LEVEL[x.level].rank - LEVEL[y.level].rank || (x.due ?? '9').localeCompare(y.due ?? '9')) }

function dueText(due?: string) {
  if (!due) return ''
  const d = daysBetween(todayISO(), due.slice(0, 10))
  if (d === 0) return 'today'
  if (d === 1) return 'tomorrow'
  if (d === -1) return 'yesterday'
  if (d < 0) return `${-d} days ago`
  if (d < 8) return `in ${d} days`
  return fmtDate(due)
}

function AlertItem({ a, onDismiss, onSnooze, showModule }: { a: Alert; onDismiss: () => void; onSnooze: () => void; showModule?: boolean }) {
  const L = LEVEL[a.level]
  const inner = (
    <div className="min-w-0 flex-1">
      <p className="text-[13.5px] font-medium leading-snug">{a.title}</p>
      <p className="mt-0.5 text-[12px] text-mute">
        <span className="font-semibold" style={{ color: L.color }}>{L.label}</span>
        {showModule && a.module && <> · {a.module}</>}
        {a.due && <> · {dueText(a.due)}</>}
        {a.detail && <> · {a.detail}</>}
      </p>
    </div>
  )
  return (
    <li className="group flex items-start gap-3 px-4 py-3">
      <i className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: L.color }} aria-hidden />
      {a.to ? <Link to={a.to} className="flex min-w-0 flex-1 items-start gap-2 hover:text-accent-ink">{inner}<ArrowUpRight size={15} className="mt-0.5 shrink-0 text-faint" /></Link> : inner}
      <div className="flex shrink-0 gap-0.5 opacity-60 transition group-hover:opacity-100">
        {a.nudge && <MessageButton nudge={a.nudge} compact />}
        <button className="rounded p-1 text-faint hover:bg-paper hover:text-ink" title="Remind me tomorrow" aria-label={`Snooze: ${a.title}`} onClick={onSnooze}><BellOff size={14} /></button>
        <button className="rounded p-1 text-faint hover:bg-paper hover:text-ink" title="Mark as handled" aria-label={`Done: ${a.title}`} onClick={onDismiss}><Check size={14} /></button>
      </div>
    </li>
  )
}

/** A list of alerts, most urgent first, with snooze and done. Put it in a Panel or the work-area rail. */
export function AlertList({ alerts, limit = 6, empty = 'Nothing needs you right now.', showModule }: { alerts: Alert[]; limit?: number; empty?: string; showModule?: boolean }) {
  const { hidden, dismiss, snooze } = useDismissed()
  const [all, setAll] = useState(false)
  const list = useMemo(() => sortAlerts(alerts.filter((a) => !hidden(a.id))), [alerts, hidden])
  if (!list.length) return <p className="flex items-center gap-2 px-4 py-5 text-[13px] text-mute"><Check size={15} style={{ color: C.good }} />{empty}</p>
  const shown = all ? list : list.slice(0, limit)
  return (
    <div>
      <ul className="divide-y divide-line">{shown.map((a) => <AlertItem key={a.id} a={a} showModule={showModule} onDismiss={() => dismiss(a.id)} onSnooze={() => snooze(a.id)} />)}</ul>
      {list.length > limit && <button className="w-full border-t border-line px-4 py-2.5 text-left text-[12.5px] font-semibold text-accent-ink hover:bg-paper" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
    </div>
  )
}

/** Count of alerts still showing (not done or snoozed). */
export function useOpenAlerts(alerts: Alert[]) {
  const { hidden } = useDismissed()
  return alerts.filter((a) => !hidden(a.id))
}

/** The bell in the top bar: every module's alerts in one dropdown. */
export function AlertBell({ alerts }: { alerts: Alert[] }) {
  const open = useOpenAlerts(alerts)
  const [show, setShow] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!show) return
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setShow(false) }
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setShow(false)
    document.addEventListener('mousedown', h); window.addEventListener('keydown', k)
    return () => { document.removeEventListener('mousedown', h); window.removeEventListener('keydown', k) }
  }, [show])
  const urgent = open.filter((a) => a.level === 'critical').length
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setShow(!show)} aria-label={`Alerts, ${open.length} open`} aria-expanded={show} className="relative rounded-full p-2 text-mute hover:bg-paper2 hover:text-ink">
        <Bell size={18} strokeWidth={1.8} />
        {open.length > 0 && <span className="mono absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10.5px] font-semibold text-white" style={{ background: urgent ? C.bad : C.warn }}>{open.length > 99 ? '99+' : open.length}</span>}
      </button>
      {show && (
        <div className="card absolute right-0 top-11 z-50 w-[min(380px,calc(100vw-2rem))] overflow-hidden shadow-xl" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setShow(false) }}>
          <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
            <p className="display text-[16px] font-semibold">Alerts</p>
            <p className="text-[12px] text-mute">{urgent ? `${urgent} urgent · ` : ''}{open.length} open</p>
          </div>
          <div className="max-h-[60vh] overflow-y-auto"><AlertList alerts={alerts} limit={8} showModule /></div>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Timeline                                                            */
/* ------------------------------------------------------------------ */

export interface TimelineItem {
  id: string
  /** ISO date or date-time */
  at: string
  title: ReactNode
  detail?: ReactNode
  who?: string
  tone?: Tone
  to?: string
}

function dayLabel(iso: string) {
  const d = daysBetween(todayISO(), iso.slice(0, 10))
  if (d === 0) return 'Today'
  if (d === -1) return 'Yesterday'
  if (d === 1) return 'Tomorrow'
  return new Date(iso.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
}
function timeOf(iso: string) { return iso.length > 10 ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '' }

/** What happened (or is coming up), grouped by day, newest first unless `ascending`. */
export function Timeline({ items, limit = 12, ascending, empty = 'Nothing yet.' }: { items: TimelineItem[]; limit?: number; ascending?: boolean; empty?: string }) {
  const sorted = [...items].sort((a, b) => (ascending ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at))).slice(0, limit)
  if (!sorted.length) return <p className="px-4 py-5 text-[13px] text-mute">{empty}</p>
  const groups: { day: string; items: TimelineItem[] }[] = []
  for (const it of sorted) { const k = dayLabel(it.at); const g = groups[groups.length - 1]; if (g && g.day === k) g.items.push(it); else groups.push({ day: k, items: [it] }) }
  return (
    <div className="px-4 py-3">
      {groups.map((g) => (
        <div key={g.day} className="mb-3 last:mb-0">
          <p className="kicker mb-2 !text-[10.5px]">{g.day}</p>
          <ol className="relative ml-1 space-y-3 border-l border-line2 pl-4">
            {g.items.map((it) => {
              const body = (
                <>
                  <p className="text-[13px] leading-snug"><span className="font-medium">{it.title}</span></p>
                  <p className="mt-0.5 text-[11.5px] text-faint">{[timeOf(it.at), it.who].filter(Boolean).join(' · ')}{it.detail ? <>{timeOf(it.at) || it.who ? ' · ' : ''}<span className="text-mute">{it.detail}</span></> : null}</p>
                </>
              )
              return (
                <li key={it.id} className="relative">
                  <i className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full ring-2 ring-surface" style={{ background: it.tone ? TONE_DOT_HEX[it.tone] : 'var(--accent)' }} />
                  {it.to ? <Link to={it.to} className="block hover:text-accent-ink">{body}</Link> : body}
                </li>
              )
            })}
          </ol>
        </div>
      ))}
    </div>
  )
}

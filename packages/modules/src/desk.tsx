// Small building blocks for the inventory, procurement and workflow home screens.
import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { getEntity, save, useAuth, permsFor, PageHeader, Link, C, Panel, MetricRow, AlertList, Timeline, useOpenAlerts, type Metric, type Alert, type TimelineItem } from '@tb/core'

export type R = Record<string, any>
export const sum = (rows: R[], k: string) => rows.reduce((a, r) => a + (+r[k] || 0), 0)
export const by = <T,>(rows: T[], f: (r: T) => number) => [...rows].sort((a, b) => f(a) - f(b))
export const plural = (n: number, w: string, p = w + 's') => `${n} ${n === 1 ? w : p}`

/** Permission check, a save that writes to any register, and a short toast. */
export function useDesk() {
  const { user } = useAuth()
  const [msg, setMsg] = useState('')
  const can = (key: string, a: 'view' | 'create' | 'edit' | 'delete') => { const e = getEntity(key); return !!e && !!user && permsFor(e, user.role).includes(a) }
  const put = (key: string, row: R, verb?: string) => { const e = getEntity(key); return e ? save(e, row, user!.name, verb) : undefined }
  const say = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 2600) }
  const toast = msg ? <div role="status" className="fade-in fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md bg-ink px-4 py-2.5 text-[13.5px] font-medium text-paper shadow-xl">{msg}</div> : null
  return { can, put, say, toast, user }
}

export function Page({ title, kicker, children, toast, actions }: { title: string; kicker: string; children: ReactNode; toast?: ReactNode; actions?: ReactNode }) {
  return <div><PageHeader kicker={kicker} title={title} actions={actions} />{children}{toast}</div>
}
export const Grid = ({ children }: { children: ReactNode }) => <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">{children}</div>
export const Stack = ({ children }: { children: ReactNode }) => <div className="min-w-0 space-y-5">{children}</div>
export const Li = ({ children, last }: { children: ReactNode; last?: boolean }) => <li className={`flex items-center gap-3 py-3 ${last ? '' : 'border-b border-line'}`}>{children}</li>
export const Mini = ({ onClick, children, tone, disabled, title }: { onClick: () => void; children: ReactNode; tone?: 'go' | 'no'; disabled?: boolean; title?: string }) => (
  <button onClick={onClick} disabled={disabled} title={title} data-action
    className={`shrink-0 rounded-md border px-2.5 py-1 text-[12.5px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${tone === 'no' ? 'border-line2 text-mute hover:border-red-700 hover:text-red-700' : tone === 'go' ? 'border-accent bg-accent text-white hover:brightness-110' : 'border-line2 bg-surface hover:border-ink'}`}>{children}</button>
)
export const Nothing = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-[13.5px] text-mute">{children}</p>
export const more = (to: string, label: string) => <Link to={to} className="text-accent-ink underline-offset-2 hover:underline">{label}</Link>

/** The landing page's key numbers: the money or time at stake as one large figure, then the shared metric cards. */
export type Hero = { label: string; value: ReactNode; sub?: ReactNode; to?: string; tone?: 'good' | 'bad' | 'warn' }
export function KeyNumbers({ hero, metrics }: { hero: Hero; metrics: Metric[] }) {
  const body = (
    <>
      <p className="kicker">{hero.label}</p>
      <p className="display mono mt-2 text-[38px] font-semibold leading-none" style={{ color: hero.tone ? C[hero.tone] : undefined }}>{hero.value}</p>
      {hero.sub && <p className="mt-2 text-[12.5px] leading-snug text-mute">{hero.sub}</p>}
    </>
  )
  const cls = 'card block min-w-0 bg-accent-soft/60 px-5 py-4'
  return (
    <div className="mb-5 grid gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,3fr)]">
      {hero.to ? <Link to={hero.to} className={cls + ' transition hover:shadow-md'}>{body}</Link> : <div className={cls}>{body}</div>}
      <MetricRow metrics={metrics} className="xl:!grid-cols-4" />
    </div>
  )
}

/** The rail beside the work area: alerts first, then what happened lately. */
export function Rail({ alerts, timeline, title, children }: { alerts: Alert[]; timeline: TimelineItem[]; title: string; children?: ReactNode }) {
  const open = useOpenAlerts(alerts).length
  return (
    <>
      <Panel title="Alerts" kicker={open ? `${open} need a look` : 'All clear'} pad={false}><AlertList alerts={alerts} limit={5} /></Panel>
      <Panel title={title} kicker="Latest first" pad={false}><Timeline items={timeline} limit={10} /></Panel>
      {children}
    </>
  )
}

/** Alerts link to a section of the home (e.g. #bills): scroll there when the hash changes. */
export function useHashScroll() {
  const { hash } = useLocation()
  useEffect(() => { if (hash) setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60) }, [hash])
}

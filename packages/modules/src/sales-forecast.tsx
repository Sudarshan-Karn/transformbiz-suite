// Forecast: open deals by the month they are expected to close, with each month's likely value
// against the team's target. Drag a deal to another month to change its expected close date.
import { useState, type DragEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useRows, refLabel, PageHeader, Brief, Hl, C, moneyCompact, fmtDate, todayISO } from '@tb/core'
import { PROB, SALES_REPS, isOpen, weighted } from './sales-playbook'
import { useSales, DealDrawer, firstName, sum, plural, Mini, Avatar, type R } from './sales-ui'

const pad = (n: number) => String(n).padStart(2, '0')
/** The month `k` months from today, as YYYY-MM. */
export const monthKey = (k: number, base = new Date()) => { const d = new Date(base.getFullYear(), base.getMonth() + k, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}` }
export const monthLabel = (key: string) => new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
/** The new close date when a deal moves to month `key`: same day of the month where it fits, never before today. */
export function closeIn(key: string, from?: string, today = todayISO()) {
  const y = +key.slice(0, 4), m = +key.slice(5, 7), last = new Date(y, m, 0).getDate()
  const day = Math.min(from ? +from.slice(8, 10) || 15 : 15, last)
  const d = `${key}-${pad(day)}`
  return d < today ? today : d
}
const AHEAD = 4

export function SalesForecast() {
  const ls = useRows('leads'), targets = useRows('salesTargets'), pipes = useRows('salesPipelines')
  const { can, put, say, toast } = useSales()
  const [params, setParams] = useSearchParams()
  const [owner, setOwner] = useState(''), [pipe, setPipe] = useState('')
  const [drag, setDrag] = useState<string | null>(null), [over, setOver] = useState<string | null>(null)
  const today = todayISO(), now = monthKey(0), openId = params.get('deal')
  const months = Array.from({ length: AHEAD }, (_, k) => monthKey(k))
  const lastKey = months[AHEAD - 1]
  const mine = (l: R) => (!owner || l.owner === owner) && (!pipe || (l.pipeline ?? pipes[0]?.id) === pipe)
  const open = ls.filter(isOpen).filter(mine)
  const late = open.filter((l) => l.expectedClose && l.expectedClose < today).sort((a, b) => (+b.value || 0) - (+a.value || 0))
  const inMonth = (key: string) => open.filter((l) => l.expectedClose && l.expectedClose >= today && String(l.expectedClose).startsWith(key)).sort((a, b) => weighted(b) - weighted(a))
  const later = open.filter((l) => !l.expectedClose || String(l.expectedClose).slice(0, 7) > lastKey).sort((a, b) => String(a.expectedClose ?? '9').localeCompare(String(b.expectedClose ?? '9')))
  const targetOf = (key: string) => sum(targets.filter((t) => t.month === key && (!owner || t.owner === owner)), 'target')
  const wonIn = (key: string) => sum(ls.filter((l) => l.stage === 'Won' && mine(l) && String(l.closedOn ?? '').startsWith(key)), 'value')
  const canMove = can('leads')
  const owners = Array.from(new Set([...SALES_REPS, ...ls.filter(isOpen).map((l) => l.owner)].filter(Boolean)))

  const show = (id: string | null) => { const p = new URLSearchParams(params); if (id) p.set('deal', id); else p.delete('deal'); setParams(p, { replace: true }) }
  const moveTo = (l: R, key: string) => {
    const d = closeIn(key, l.expectedClose, today)
    if (d === l.expectedClose) return
    put('leads', { ...l, expectedClose: d })
    say(`${l.name} now expected to close on ${fmtDate(d)}`)
  }
  const zone = (key: string) => ({
    onDragOver: (e: DragEvent) => { if (canMove) { e.preventDefault(); setOver(key) } },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: DragEvent) => { e.preventDefault(); const l = ls.find((x) => x.id === drag); setDrag(null); setOver(null); if (l && canMove) moveTo(l, key) },
  })

  const nowLikely = inMonth(now).reduce((a, l) => a + weighted(l), 0), nowWon = wonIn(now), nowT = targetOf(now)
  const gap = nowT - nowWon - nowLikely

  const card = (l: R, quick?: boolean) => (
    <article key={l.id} draggable={canMove} onDragStart={(e) => { e.dataTransfer.setData('text', l.id); setDrag(l.id) }} onDragEnd={() => { setDrag(null); setOver(null) }}
      onClick={() => show(l.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && show(l.id)}
      className={`cursor-pointer rounded-md border border-line bg-surface p-2.5 shadow-sm transition hover:border-accent ${drag === l.id ? 'opacity-40' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-[13.5px] font-medium leading-snug">{l.name}</p>
        <span className="mono shrink-0 text-[13px] font-semibold">{moneyCompact(+l.value)}</span>
      </div>
      <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-mute">
        <Avatar name={refLabel('employees', l.owner) || '?'} size={16} />{firstName(l.owner)}
        <span>·</span><span>{l.stage} {PROB[l.stage] ?? 0}%</span>
        <span>·</span><span style={{ color: quick ? C.bad : undefined }}>{l.expectedClose ? fmtDate(l.expectedClose) : 'no date'}</span>
      </div>
      {quick && canMove && (
        <div className="mt-2 flex gap-1.5">
          <Mini onClick={() => moveTo(l, months[0])}>This month</Mini>
          <Mini onClick={() => moveTo(l, months[1])}>Next month</Mini>
        </div>
      )}
    </article>
  )

  return (
    <div className="fade-in">
      <PageHeader kicker="Sales Workflow Automation" title="Forecast"
        subtitle="Open deals by the month they should close, with what is likely to come in against the target. Drag a deal to another month when its close date moves."
        actions={<>
          {pipes.length > 1 && (
            <select className="input !w-auto" value={pipe} onChange={(e) => setPipe(e.target.value)} aria-label="Pipeline">
              <option value="">All pipelines</option>{pipes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <select className="input !w-auto" value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Owner">
            <option value="">Everyone's deals</option>{owners.map((o) => <option key={o} value={o}>{refLabel('employees', o)}</option>)}
          </select>
        </>} />

      <Brief kicker={monthLabel(now)}>
        Won so far <Hl tone="good">{moneyCompact(nowWon)}</Hl>, and <Hl>{moneyCompact(nowLikely)}</Hl> more is likely from {plural(inMonth(now).length, 'deal')} due to close this month.{' '}
        {nowT ? (gap > 0 ? <>That leaves <Hl tone="warn">{moneyCompact(gap)}</Hl> short of the {moneyCompact(nowT)} target.</> : <>That covers the {moneyCompact(nowT)} target.</>) : null}{' '}
        {late.length > 0 ? <><Hl tone="bad">{plural(late.length, 'deal')}</Hl> worth {moneyCompact(sum(late, 'value'))} {late.length === 1 ? 'has' : 'have'} a close date that has passed, so {late.length === 1 ? 'it is' : 'they are'} left out until moved to a month.</> : null}
      </Brief>

      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
        {late.length > 0 && (
          <section aria-label="Close date passed" className="flex w-[264px] shrink-0 flex-col rounded-lg border bg-paper2/60" style={{ borderColor: C.bad }}>
            <header className="border-b border-line px-3 pb-2 pt-2.5">
              <p className="text-[13.5px] font-semibold" style={{ color: C.bad }}>Close date passed</p>
              <p className="mono mt-0.5 text-[12.5px]"><span className="font-semibold">{moneyCompact(sum(late, 'value'))}</span> <span className="text-mute">· {late.length} to move</span></p>
            </header>
            <div className="flex flex-col gap-2 p-2">{late.map((l) => card(l, true))}</div>
          </section>
        )}
        {months.map((key, k) => {
          const col = inMonth(key), likely = col.reduce((a, l) => a + weighted(l), 0), t = targetOf(key), won = k === 0 ? nowWon : 0
          const got = won + likely, wPct = t ? Math.min(100, (won / t) * 100) : 0, lPct = t ? Math.min(100 - wPct, (likely / t) * 100) : 0
          return (
            <section key={key} {...zone(key)} aria-label={monthLabel(key)}
              className={`flex w-[264px] shrink-0 flex-col rounded-lg border bg-paper2/60 transition ${over === key ? 'border-accent bg-accent-soft' : 'border-line'}`}>
              <header className="border-b border-line px-3 pb-2 pt-2.5">
                <div className="flex items-center justify-between"><p className="text-[13.5px] font-semibold">{k === 0 ? 'This month' : monthLabel(key)}</p><span className="mono text-[11.5px] text-faint">{col.length}</span></div>
                <p className="mono mt-0.5 text-[12.5px]"><span className="font-semibold">{moneyCompact(likely)}</span> <span className="text-mute">likely · {moneyCompact(sum(col, 'value'))} in play</span></p>
                {t > 0 && (
                  <>
                    <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-line" role="img" aria-label={`${moneyCompact(got)} of ${moneyCompact(t)} target`}>
                      <div style={{ width: `${wPct}%`, background: C.good }} /><div className="bg-accent opacity-60" style={{ width: `${lPct}%` }} />
                    </div>
                    <p className="mt-1 text-[11.5px] text-mute">{k === 0 ? `${moneyCompact(won)} won + ` : ''}{moneyCompact(likely)} likely of {moneyCompact(t)} target</p>
                  </>
                )}
              </header>
              <div className="flex min-h-32 flex-1 flex-col gap-2 p-2">
                {col.map((l) => card(l))}
                {col.length === 0 && <p className="py-6 text-center text-[12px] text-faint">Drop a deal here</p>}
              </div>
            </section>
          )
        })}
        {later.length > 0 && (
          <section aria-label="Later" className="flex w-[264px] shrink-0 flex-col rounded-lg border border-line bg-paper2/60">
            <header className="border-b border-line px-3 pb-2 pt-2.5">
              <p className="text-[13.5px] font-semibold">Later or no date</p>
              <p className="mono mt-0.5 text-[12.5px]"><span className="font-semibold">{moneyCompact(later.reduce((a, l) => a + weighted(l), 0))}</span> <span className="text-mute">likely · {later.length}</span></p>
            </header>
            <div className="flex flex-col gap-2 p-2">{later.map((l) => card(l))}</div>
          </section>
        )}
      </div>

      <DealDrawer id={openId} onClose={() => show(null)} />
      {toast}
    </div>
  )
}

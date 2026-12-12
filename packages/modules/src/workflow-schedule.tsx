// The schedule panel under a schedule trigger: when it runs next, and a small form to set a custom schedule.
import { useState } from 'react'
import { cn } from '@tb/core'
import { DAY_NAMES, formatSchedule, nextRuns, parseSchedule, type Schedule } from './workflow-data'

type Mode = 'hours' | 'day' | 'weekday' | 'days' | 'month'
const modeOf = (sc: Schedule | null): Mode => !sc ? 'day' : sc.every === 'hours' ? 'hours' : sc.every === 'month' ? 'month' : sc.preset ?? (sc.days.join() === '1,2,3,4,5' ? 'weekday' : 'days')
const pad = (n: number) => String(n).padStart(2, '0')

export function ScheduleEditor({ value, editable, onChange }: { value: string; editable: boolean; onChange: (trigger: string) => void }) {
  const sc = parseSchedule(value)
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Mode>(modeOf(sc))
  const [n, setN] = useState(sc?.every === 'hours' ? sc.n : 2)
  const [time, setTime] = useState(sc && sc.every !== 'hours' ? `${pad(sc.h)}:${pad(sc.m)}` : '09:00')
  const [days, setDays] = useState<number[]>(sc?.every === 'days' ? sc.days : [1])
  const [dom, setDom] = useState<number | 'last'>(sc?.every === 'month' ? sc.dom : 1)
  const next = nextRuns(value)
  const [h, m] = time.split(':').map(Number)
  const draft: Schedule = mode === 'hours' ? { every: 'hours', n } : mode === 'month' ? { every: 'month', dom, h, m }
    : { every: 'days', days: mode === 'day' ? [1, 2, 3, 4, 5, 6] : mode === 'weekday' ? [1, 2, 3, 4, 5] : days, h, m, ...(mode === 'day' ? { preset: 'day' as const } : {}) }
  const label = mode === 'days' && !days.length ? '' : formatSchedule(draft)
  const sel = 'rounded border border-line2 bg-paper px-1.5 py-1 text-[12.5px]'
  return (
    <div className="mt-1.5">
      <p className="text-[12px] text-mute">India time (IST).{next.length ? ` Next runs: ${next.join(' · ')}.` : ''}{sc?.every === 'hours' ? ' Runs 9 AM to 8 PM, Monday to Saturday.' : sc?.every === 'days' && sc.preset === 'day' ? ' Skips Sundays.' : ''} Holidays in Settings are skipped.</p>
      {editable && !open && <button type="button" onClick={() => setOpen(true)} className="mt-1 text-[12.5px] font-medium text-accent-ink hover:underline">Set a custom schedule</button>}
      {editable && open && (
        <div className="mt-2 space-y-2 rounded-lg bg-paper p-3 ring-1 ring-line">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <span>Run</span>
            <select aria-label="How often" className={sel} value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
              <option value="hours">every few hours</option><option value="day">every day (not Sunday)</option><option value="weekday">every weekday (Monday to Friday)</option><option value="days">on the days I pick</option><option value="month">once a month</option>
            </select>
            {mode === 'hours' && <><span>every</span><select aria-label="Hours between runs" className={sel} value={n} onChange={(e) => setN(+e.target.value)}>{[1, 2, 3, 4, 6, 12].map((x) => <option key={x} value={x}>{x} hour{x > 1 ? 's' : ''}</option>)}</select></>}
            {mode === 'month' && <><span>on the</span><select aria-label="Day of the month" className={sel} value={dom} onChange={(e) => setDom(e.target.value === 'last' ? 'last' : +e.target.value)}>{Array.from({ length: 28 }, (_, i) => i + 1).map((x) => <option key={x} value={x}>{x}</option>)}<option value="last">last day</option></select></>}
            {mode !== 'hours' && <><span>at</span><input aria-label="Time" type="time" step={900} className={sel} value={time} onChange={(e) => e.target.value && setTime(e.target.value)} /></>}
          </div>
          {mode === 'days' && <div className="flex flex-wrap gap-1">{[1, 2, 3, 4, 5, 6, 0].map((d) => { const on = days.includes(d); return <button key={d} type="button" aria-pressed={on} onClick={() => setDays(on ? days.filter((x) => x !== d) : [...days, d])} className={cn('rounded-md px-2 py-1 text-[12px] font-semibold ring-1 ring-inset', on ? 'bg-accent text-white ring-accent' : 'bg-surface text-mute ring-line2')}>{DAY_NAMES[d].slice(0, 3)}</button> })}</div>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!label} onClick={() => { onChange(label); setOpen(false) }} className="rounded-md bg-accent px-3 py-1 text-[12.5px] font-semibold text-white disabled:opacity-40">Use “{label || 'pick a day'}”</button>
            <button type="button" onClick={() => setOpen(false)} className="text-[12.5px] text-mute hover:underline">Cancel</button>
            {label && <span className="text-[12px] text-mute">First runs: {nextRuns(label).slice(0, 2).join(' · ')}</span>}
          </div>
        </div>)}
    </div>
  )
}

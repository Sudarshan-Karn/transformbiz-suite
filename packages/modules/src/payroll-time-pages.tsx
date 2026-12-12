// HR Payroll time screens: the weekly shift roster and the fingerprint machine import.
import { useState } from 'react'
import { useRows, refLabel, Panel, Brief, Hl, Dot, C, Button, fmtDate, todayISO, download, WorkArea, getSetting, setSetting } from '@tb/core'
import { useDesk, Page, Nothing, Li, Mini, plural, by, more } from './desk'
import {
  OFF, SHIFT_COLORS, addDays, mondayOf, shiftOf, holidayOn, shiftMins, readTable, tableFromText, punchesFrom, matchEmployee, daysFrom,
  samplePunchFile, DEVICE_MAP_KEY, LATE_RULE, OT_RATE, type DayLine, type Punch,
} from './payroll-time'

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const first = (n: string) => String(n ?? '').split(' ')[0]

/* ---------------- weekly shift roster ---------------- */
export function RosterPage() {
  const { put, say, toast, can } = useDesk()
  const em = useRows('employees').filter((e) => e.status !== 'Resigned'), sh = useRows('shifts'), ro = useRows('roster'), hol = useRows('holidays'), lv = useRows('leaves')
  const [wk, setWk] = useState(mondayOf(todayISO()))
  const days = Array.from({ length: 7 }, (_, i) => addDays(wk, i)), codes = [...sh.map((s) => s.code), OFF]
  const edit = can('attendance', 'edit')
  const cell = (emp: string, date: string) => ro.find((x) => x.employee === emp && x.date === date)?.shift ?? shiftOf(emp, date)
  const onLeave = (emp: string, date: string) => lv.find((l) => l.employee === emp && l.status === 'Approved' && l.from <= date && l.to >= date)
  const setShift = (emp: string, date: string, code: string) => { const r = ro.find((x) => x.employee === emp && x.date === date); put('roster', { ...(r ?? { employee: emp, date }), shift: code }, 'rostered') }
  const cycle = (emp: string, date: string) => { const c = cell(emp, date); setShift(emp, date, codes[(codes.indexOf(c) + 1) % codes.length]) }
  const copyLast = () => { let n = 0; em.forEach((e) => days.forEach((d) => { const prev = cell(e.id, addDays(d, -7)); if (prev !== cell(e.id, d)) { setShift(e.id, d, prev); n++ } })); say(n ? `Copied last week: ${plural(n, 'change')}` : 'This week already matches last week') }
  const counts = (date: string) => codes.filter((c) => c !== OFF).map((c) => ({ c, n: em.filter((e) => cell(e.id, date) === c && !onLeave(e.id, date)).length })).filter((x) => x.n)
  const upcoming = hol.filter((h) => h.date >= todayISO()).slice(0, 5)
  const thisWeek = wk === mondayOf(todayISO())
  return (
    <Page title="Shift roster" kicker="Time & attendance" toast={toast}
      actions={<div className="flex items-center gap-2"><Button onClick={() => setWk(addDays(wk, -7))}>← Week</Button>{!thisWeek && <Button onClick={() => setWk(mondayOf(todayISO()))}>This week</Button>}<Button onClick={() => setWk(addDays(wk, 7))}>Week →</Button></div>}>
      <Brief kicker={`Week of ${fmtDate(wk)}`}>
        {em.filter((e) => days.some((d) => ['M', 'E', 'N'].includes(cell(e.id, d)))).length ? <><Hl>{plural(em.filter((e) => days.some((d) => ['M', 'E', 'N'].includes(cell(e.id, d)))).length, 'person', 'people')}</Hl> on morning, evening or night shifts this week; the rest on General. </> : <>Everyone on the General shift this week. </>}
        {days.some((d) => holidayOn(d)) ? <>Holiday: <Hl>{days.filter((d) => holidayOn(d)).map((d) => holidayOn(d)!.name).join(', ')}</Hl>. </> : null}
        Late marks and overtime are worked out against these shifts.
      </Brief>
      <WorkArea aside={<>
        <Panel title="Shifts" kicker={`${sh.length} defined`} action={more('/m/payroll/e/shifts', 'Edit →')} pad={false}>
          <ul className="px-5">{sh.map((s, i) => (
            <Li key={s.id} last={i === sh.length - 1}><span className="inline-flex h-6 w-6 items-center justify-center rounded text-[11px] font-semibold text-white" style={{ background: SHIFT_COLORS[s.code] ?? C.info }}>{s.code}</span>
              <div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{s.name}</p><p className="text-[12px] text-mute">{s.start}–{s.end} · {Math.round(shiftMins(s) / 6) / 10} h paid · {s.graceMins} min grace</p></div></Li>
          ))}</ul>
        </Panel>
        <Panel title="Rules" kicker="Applied to attendance">
          <ul className="space-y-1.5 text-[12.5px] text-mute">
            <li>Check-in after the grace time is a late mark. Every {LATE_RULE.every === 3 ? 'third' : `${LATE_RULE.every}th`} late mark in a month cuts half a day's pay.</li>
            <li>Time beyond the shift counts as overtime from 30 minutes, in half hours. Work on a week off or holiday is all overtime.</li>
            <li>Approved overtime is paid at {OT_RATE}× the hourly rate (monthly salary ÷ 30 ÷ 8), as the Factories Act sets.</li>
          </ul>
        </Panel>
        <Panel title="Holidays" kicker="Coming up" action={more('/m/payroll/e/holidays', 'All →')} pad={false}>
          <ul className="px-5">{upcoming.map((h, i) => <Li key={h.id} last={i === upcoming.length - 1}><div className="min-w-0 flex-1"><p className="text-[13.5px] font-medium">{h.name}</p><p className="text-[12px] text-mute">{fmtDate(h.date)} · {h.type}</p></div></Li>)}{!upcoming.length && <Nothing>No more holidays this year.</Nothing>}</ul>
        </Panel>
      </>}>
        <Panel title="Who works when" kicker={edit ? 'Tap a box to change the shift' : 'Read only'} action={edit ? <Mini onClick={copyLast}>Copy last week</Mini> : undefined} pad={false}>
          <div className="overflow-x-auto"><table className="tbl w-full">
            <thead><tr><th>Employee</th>{days.map((d, i) => { const h = holidayOn(d); return <th key={d} className="text-center" style={{ color: h ? C.warn : d === todayISO() ? 'var(--accent)' : undefined }} title={h?.name}>{DOW[i]}<span className="block text-[11px] font-normal">{d.slice(8)}{h ? ' · holiday' : ''}</span></th> })}</tr></thead>
            <tbody>
              {em.map((e) => (
                <tr key={e.id}><td className="whitespace-nowrap"><p className="font-medium">{e.name}</p><p className="text-[11.5px] text-faint">{e.department}</p></td>
                  {days.map((d) => { const c = cell(e.id, d), l = onLeave(e.id, d), h = holidayOn(d); return (
                    <td key={d} className="text-center">
                      <button disabled={!edit} onClick={() => cycle(e.id, d)} title={l ? `${l.type} leave` : h ? h.name : c} className="inline-flex h-8 min-w-[42px] items-center justify-center rounded px-1.5 text-[12px] font-semibold disabled:cursor-default"
                        style={{ background: l ? 'var(--color-paper2)' : c === OFF ? 'transparent' : SHIFT_COLORS[c] ?? C.info, color: l ? 'var(--color-mute)' : c === OFF ? 'var(--color-faint)' : '#fff', border: c === OFF && !l ? '1px dashed var(--color-line2)' : undefined }}>
                        {l ? 'Leave' : c === OFF ? 'Off' : c}
                      </button>
                    </td>
                  ) })}
                </tr>
              ))}
              <tr><td className="text-[12px] text-mute">On duty</td>{days.map((d) => <td key={d} className="text-center text-[11px] text-mute">{counts(d).map((x) => `${x.c} ${x.n}`).join(' · ') || '—'}</td>)}</tr>
            </tbody>
          </table></div>
        </Panel>
      </WorkArea>
    </Page>
  )
}

/* ---------------- fingerprint machine import ---------------- */
// Which fingerprint-machine number is which employee: a company setting, so every HR user's import matches the same way.
const loadMap = (): Record<string, string> => ({ ...(getSetting<Record<string, string>>(DEVICE_MAP_KEY) ?? {}) })

export function ImportPunches() {
  const { put, say, toast } = useDesk()
  const em = useRows('employees').filter((e) => e.status !== 'Resigned'), at = useRows('attendance'); useRows('roster'); useRows('shifts')
  const [src, setSrc] = useState<{ file: string; format: string; punches: Punch[]; skipped: number } | null>(null)
  const [err, setErr] = useState(''), [map, setMap] = useState<Record<string, string>>(loadMap), [done, setDone] = useState('')
  const resolve = (p: Punch) => matchEmployee(p.dev, p.name, em, map)
  const lines: DayLine[] = src ? daysFrom(src.punches, resolve) : []
  const unknown = [...new Map(lines.filter((l) => !l.emp).map((l) => [l.dev, src!.punches.find((p) => p.dev === l.dev)?.name ?? ''])).entries()]
  const ready = lines.filter((l) => l.emp && l.status !== 'Missed punch'), missed = lines.filter((l) => l.emp && l.status === 'Missed punch')
  const existing = (l: DayLine) => at.find((a) => a.employee === l.emp && a.date === l.date)
  const kept = ready.filter((l) => existing(l)?.status === 'Leave')
  const toSave = ready.filter((l) => existing(l)?.status !== 'Leave')
  const dates = [...new Set(lines.map((l) => l.date))].sort()

  const take = (file: string, rows: string[][]) => {
    const r = punchesFrom(rows); setDone('')
    if (r.error || !r.punches.length) { setSrc(null); setErr(r.error ?? 'No punches found in this file.'); return }
    setErr(''); setSrc({ file, format: r.format, punches: r.punches, skipped: r.skipped })
  }
  const onFile = async (f?: File) => { if (!f) return; try { take(f.name, await readTable(f)) } catch (e) { setSrc(null); setErr((e as Error).message) } }
  const trySample = (kind: 'zk' | 'essl') => { const s = samplePunchFile(kind); download(s.name, s.text, s.type); take(s.name, tableFromText(s.text)) }
  const remember = (dev: string, emp: string) => { const m = { ...map, [dev]: emp }; if (!emp) delete m[dev]; setMap(m); setSetting(DEVICE_MAP_KEY, m) }
  const save = () => {
    toSave.forEach((l) => { const a = existing(l); put('attendance', { ...(a ?? { employee: l.emp, date: l.date }), status: l.status, checkIn: l.checkIn, checkOut: l.checkOut, source: 'Device', otStatus: a?.otStatus && a.checkOut === l.checkOut ? a.otStatus : '' }, a ? 'updated from the device' : 'added from the device') })
    const msg = `${plural(toSave.length, 'day')} saved to attendance${kept.length ? `, ${kept.length} left as approved leave` : ''}`
    setDone(msg); say(msg)
  }
  const tone = (s: string) => s === 'Present' ? C.good : s === 'Half Day' ? C.warn : C.bad

  return (
    <Page title="Import from fingerprint machine" kicker="Time & attendance" toast={toast}>
      <Brief kicker="eSSL · ZKTeco · BioMax · Realtime">
        Export the punch log from your machine's software (eTimeTrackLite, ZKTime, BioTime or a USB download) and drop it here as <Hl>CSV, text or Excel</Hl>. Each person's first and last punch become check-in and check-out; late marks and overtime follow their shift.
      </Brief>
      <WorkArea aside={<>
        <Panel title="No machine handy?" kicker="Try it with sample files">
          <p className="text-[12.5px] text-mute">Each button downloads a week of sample punches in that machine's own format and loads it here, so you can see exactly what happens.</p>
          <div className="mt-3 flex flex-wrap gap-2"><Mini onClick={() => trySample('zk')}>ZKTeco attlog.dat</Mini><Mini onClick={() => trySample('essl')}>eSSL device log CSV</Mini></div>
        </Panel>
        <Panel title="Matching machine IDs" kicker="Remembered for next time">
          <p className="text-[12.5px] text-mute">A machine ID matches the number in the employee code (ID 3 is EMP-003), or the name if the file has one. Pick anyone it can't match below; the pick is kept for the next import.</p>
          {Object.keys(map).length > 0 && <ul className="mt-3 space-y-1 text-[12.5px]">{Object.entries(map).map(([d, e]) => <li key={d} className="flex justify-between"><span className="mono">ID {d}</span><span>{refLabel('employees', e)} <button className="text-faint hover:text-ink" onClick={() => remember(d, '')}>×</button></span></li>)}</ul>}
        </Panel>
        <Panel title="What gets saved">
          <ul className="space-y-1.5 text-[12.5px] text-mute">
            <li>A day with a missed punch (only one punch) is not saved. Fix it by hand under Attendance.</li>
            <li>A day already marked as approved leave stays as leave.</li>
            <li>Overtime comes in as pending, for you to approve on the payroll run.</li>
          </ul>
        </Panel>
      </>}>
        <Panel title="Punch file" kicker={src ? src.format : 'Step 1'}>
          <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]) }}
            className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-line2 px-6 py-8 text-center hover:border-ink">
            <input type="file" accept=".csv,.txt,.dat,.xlsx,.xls,.tsv" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }} />
            <p className="text-[14px] font-medium">{src ? src.file : 'Choose a file or drop it here'}</p>
            <p className="mt-1 text-[12.5px] text-mute">{src ? `${plural(src.punches.length, 'punch', 'punches')} from ${fmtDate(dates[0])} to ${fmtDate(dates[dates.length - 1])}${src.skipped ? `, ${src.skipped} lines skipped` : ''}` : '.csv, .txt, .dat or .xlsx'}</p>
          </label>
          {err && <p className="mt-3 text-[13px]" style={{ color: C.bad }}>{err}</p>}
        </Panel>
        {src && unknown.length > 0 && (
          <Panel title="Who is this?" kicker={`${plural(unknown.length, 'machine ID')} not matched`} pad={false}>
            <ul className="px-5">{unknown.map(([dev, nm], i) => (
              <Li key={dev} last={i === unknown.length - 1}><div className="min-w-0 flex-1"><p className="mono text-[13.5px] font-medium">ID {dev}</p>{nm && <p className="text-[12px] text-mute">{nm} on the machine</p>}</div>
                <select className="input !w-auto" value="" onChange={(e) => remember(dev, e.target.value)}><option value="">Pick employee…</option>{em.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.code})</option>)}</select></Li>
            ))}</ul>
          </Panel>
        )}
        {src && (
          <Panel title="Check before saving" kicker={`${plural(toSave.length, 'day')} ready${missed.length ? ` · ${missed.length} missed punch` : ''}`} pad={false}
            action={<Button variant="primary" disabled={!toSave.length || !!done} onClick={save}>{done ? 'Saved' : `Save ${toSave.length} to attendance`}</Button>}>
            {done && <p className="border-b border-line px-5 py-3 text-[13px]" style={{ color: C.good }}>{done}. {more('/m/payroll/e/attendance', 'Open attendance')}</p>}
            <div className="max-h-[520px] overflow-auto"><table className="tbl w-full">
              <thead><tr><th>Date</th><th>Employee</th><th>Shift</th><th>In</th><th>Out</th><th className="num">Hours</th><th className="num">Late</th><th className="num">OT</th><th>Result</th></tr></thead>
              <tbody>{by(lines, (l) => (l.emp ? 0 : 1)).map((l) => { const a = l.emp ? existing(l) : undefined; return (
                <tr key={`${l.dev}-${l.date}`} style={{ opacity: l.emp ? 1 : 0.55 }}>
                  <td className="whitespace-nowrap">{fmtDate(l.date)}</td>
                  <td>{l.emp ? first(refLabel('employees', l.emp)) : <span className="mono">ID {l.dev}</span>}</td>
                  <td>{l.shift === OFF ? 'Off' : l.shift}</td>
                  <td className="mono">{l.checkIn}</td><td className="mono">{l.checkOut || '—'}</td>
                  <td className="num mono">{l.worked ? (l.worked / 60).toFixed(1) : '—'}</td>
                  <td className="num mono" style={{ color: l.lateMins ? C.warn : undefined }}>{l.lateMins ? `${l.lateMins}m` : ''}</td>
                  <td className="num mono">{l.otHours ? `${l.otHours}h` : ''}</td>
                  <td className="whitespace-nowrap"><Dot color={tone(l.status)} className="mr-1.5" />{l.status}{a ? <span className="text-[11.5px] text-faint"> · {a.status === 'Leave' ? 'kept as leave' : `replaces ${String(a.source ?? 'manual').toLowerCase()} entry`}</span> : null}</td>
                </tr>
              ) })}</tbody>
            </table></div>
          </Panel>
        )}
        {!src && !err && <Panel title="Recent device days" kicker="Already in attendance"><p className="text-[13px] text-mute">{plural(at.filter((a) => a.source === 'Device').length, 'day')} in the register came from the machine; the latest is {fmtDate(by(at.filter((a) => a.source === 'Device'), (a) => -new Date(a.date))[0]?.date)}.</p></Panel>}
      </WorkArea>
    </Page>
  )
}

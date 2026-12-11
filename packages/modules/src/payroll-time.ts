// Time and attendance for HR Payroll: shifts, the weekly roster, holidays, late marks and overtime,
// and reading punch files from fingerprint machines (eSSL, ZKTeco and most others) as CSV, text or Excel.
import type { Entity, Row } from '@tb/core'
import { getRows, todayISO, TONE_DOT_HEX, C } from '@tb/core'
import { f } from './h'

/* ---------------- shifts, roster, holidays ---------------- */
export const OFF = 'OFF'
/** Shift colours come from the shared palette in packages/core. */
export const SHIFT_COLORS: Record<string, string> = { G: TONE_DOT_HEX.blue, M: TONE_DOT_HEX.amber, E: TONE_DOT_HEX.violet, N: C.ink, OFF: C.mute }
export const toMin = (t?: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? '')); return m ? +m[1] * 60 + +m[2] : NaN }
export const hhmm = (m: number) => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`
/** Paid working minutes in a shift: its span less the unpaid break. */
export const shiftMins = (s?: Row) => { if (!s) return 0; let span = toMin(s.end) - toMin(s.start); if (span <= 0) span += 1440; return span - (+s.breakMins || 0) }

export const shifts: Entity = {
  key: 'shifts', label: 'Shift', plural: 'Shifts', icon: 'clock', perms: { staff: ['view'] }, titleField: 'name', subtitleField: 'code',
  description: 'Shift timings with break and grace time. Check-ins after the grace time count as a late mark; time worked beyond the shift counts as overtime.',
  fields: [f.text('code', 'Code', { required: true, hint: 'One or two letters shown on the roster, e.g. G' }), f.text('name', 'Name', { required: true }), f.text('start', 'Starts', { required: true, hint: '24-hour, e.g. 09:30' }), f.text('end', 'Ends', { required: true, hint: '24-hour, e.g. 18:30' }), f.num('breakMins', 'Break (minutes)'), f.num('graceMins', 'Grace (minutes)', { hint: 'Check-ins up to this late are not marked late' }), f.calc('hours', 'Paid hours')],
  compute: (s) => ({ hours: Math.round(shiftMins(s) / 6) / 10 }),
  seed: () => [
    { code: 'G', name: 'General', start: '09:30', end: '18:30', breakMins: 60, graceMins: 10 },
    { code: 'M', name: 'Morning', start: '06:00', end: '14:00', breakMins: 30, graceMins: 10 },
    { code: 'E', name: 'Evening', start: '14:00', end: '22:00', breakMins: 30, graceMins: 10 },
    { code: 'N', name: 'Night', start: '22:00', end: '06:00', breakMins: 30, graceMins: 10 },
  ],
}

const dayOf = (iso: string) => new Date(iso + 'T12:00:00').getDay()
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
export const mondayOf = (iso: string) => addDays(iso, -((dayOf(iso) + 6) % 7))
/** People on rotating shifts in the sample data (the warehouse pair), by week: morning one week, evening the next. */
const ROTATING = ['employees-9', 'employees-11']
function seedShift(emp: string, date: string) {
  if (dayOf(date) === 0) return OFF
  if (!ROTATING.includes(emp)) return 'G'
  const wk = Math.floor(new Date(mondayOf(date) + 'T12:00:00').getTime() / (7 * 864e5))
  return (wk + ROTATING.indexOf(emp)) % 2 ? 'M' : 'E'
}

/** One row per person per day. Hidden from the menu: it is edited on the Shift roster page. */
export const roster: Entity = {
  key: 'roster', label: 'Roster entry', plural: 'Shift roster', icon: 'calendar', seedAfter: ['employees', 'shifts'], hideFrom: ['owner', 'manager', 'staff', 'viewer'],
  titleField: 'employee', subtitleField: 'date', defaultSort: { key: 'date', dir: 'desc' },
  fields: [f.ref('employee', 'Employee', 'employees', { required: true }), f.date('date', 'Date', { required: true }), f.text('shift', 'Shift', { required: true })],
  seed: (_r, get) => { const start = mondayOf(addDays(todayISO(), -21)); return get('employees').filter((e) => e.status !== 'Resigned').flatMap((e) => Array.from({ length: 42 }, (_, i) => { const date = addDays(start, i); return { employee: e.id, date, shift: seedShift(e.id, date) } })) },
}

export const holidays: Entity = {
  key: 'holidays', label: 'Holiday', plural: 'Holidays', icon: 'star', perms: { staff: ['view'] }, titleField: 'name', subtitleField: 'date', defaultSort: { key: 'date', dir: 'asc' },
  description: 'Paid holidays for the year. They show on the roster and are never counted as unpaid days. Festival dates vary by state, so edit the list for yours.',
  fields: [f.date('date', 'Date', { required: true }), f.text('name', 'Holiday', { required: true }), f.sel('type', 'Type', ['National', 'Festival', 'Optional'], { filter: true })],
  seed: () => {
    const y = +todayISO().slice(0, 4), m = +todayISO().slice(5, 7), fy = m >= 4 ? y : y - 1
    return [
      { date: `${fy}-05-01`, name: 'Labour Day / Maharashtra Day', type: 'Festival' }, { date: `${fy}-08-15`, name: 'Independence Day', type: 'National' },
      { date: `${fy}-10-02`, name: 'Gandhi Jayanti', type: 'National' }, { date: `${fy}-12-25`, name: 'Christmas', type: 'Festival' },
      { date: `${fy + 1}-01-01`, name: 'New Year’s Day', type: 'Optional' }, { date: `${fy + 1}-01-26`, name: 'Republic Day', type: 'National' },
    ]
  },
}

export const shiftByCode = (code?: string) => getRows('shifts').find((s) => s.code === code)
/** The shift code a person is rostered on for a day: the roster entry, or General on weekdays and off on Sundays. */
export function shiftOf(emp: string, date: string): string {
  const r = getRows('roster').find((x) => x.employee === emp && x.date === date)
  return r ? r.shift : dayOf(date) === 0 ? OFF : 'G'
}
export const holidayOn = (date: string) => getRows('holidays').find((h) => h.date === date)

/* ---------------- one day's time: late, early, worked, overtime ---------------- */
/** Overtime is paid at twice the ordinary hourly rate (Factories Act, section 59), counted in half hours from 30 minutes. */
export const OT_RATE = 2
/** Late-mark rule: every third late check-in in a month costs half a day's pay. */
export const LATE_RULE = { every: 3, cut: 0.5 }

export function dayTime(checkIn: string, checkOut: string, code: string, date?: string) {
  const s = shiftByCode(code), a = toMin(checkIn), b = toMin(checkOut)
  if (isNaN(a)) return { worked: 0, lateMins: 0, earlyMins: 0, otHours: 0 }
  const off = !s || code === OFF || (date ? !!holidayOn(date) : false)
  let worked = 0
  if (!isNaN(b)) { worked = b - a; if (worked <= 0) worked += 1440; if (worked > 300) worked -= s ? (+s.breakMins || 0) : 30 }
  if (off) return { worked, lateMins: 0, earlyMins: 0, otHours: worked >= 30 ? Math.floor(worked / 30) / 2 : 0 }
  const start = toMin(s!.start), end = toMin(s!.end), grace = +s!.graceMins || 0
  let late = a - start; if (late < -720) late += 1440; if (late > 720) late -= 1440
  let early = isNaN(b) ? 0 : end - b; if (early < -720) early += 1440; if (early > 720) early -= 1440
  const extra = worked - shiftMins(s)
  return { worked, lateMins: late > grace ? late : 0, earlyMins: early > grace ? early : 0, otHours: !isNaN(b) && extra >= 30 ? Math.floor(extra / 30) / 2 : 0 }
}

/** Approved overtime hours for one person in one month. */
export const otFrom = (att: Row[], emp: string, month: string) => att.filter((a) => a.employee === emp && String(a.date).startsWith(month) && a.otStatus === 'Approved').reduce((n, a) => n + (+a.otHours || 0), 0)
export const latesIn = (att: Row[], emp: string, month: string) => att.filter((a) => a.employee === emp && String(a.date).startsWith(month) && +a.lateMins > 0).length
export const lateCut = (lates: number) => Math.floor(lates / LATE_RULE.every) * LATE_RULE.cut
/** Overtime pay: hours × (monthly salary ÷ 30 ÷ 8) × 2. */
export const otPayFor = (fullMonthly: number, hours: number) => Math.round((fullMonthly / 30 / 8) * OT_RATE * hours)

/* ---------------- reading punch files ---------------- */
export type Punch = { dev: string; name?: string; date: string; time: string }

function csvRows(text: string): string[][] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim())
  const sample = lines.slice(0, 5).join('\n'), delim = sample.includes('\t') ? '\t' : (sample.split(';').length > sample.split(',').length ? ';' : ',')
  return lines.map((line) => {
    if (delim === '\t') return line.split('\t').map((x) => x.trim())
    const out: string[] = []; let cur = '', q = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') q = false; else cur += ch }
      else if (ch === '"') q = true; else if (ch === delim) { out.push(cur.trim()); cur = '' } else cur += ch
    }
    out.push(cur.trim()); return out
  })
}

/** Minimal .xlsx reader: unzips the workbook in the browser and reads the first sheet. No library needed. */
async function xlsxRows(buf: ArrayBuffer): Promise<string[][]> {
  const v = new DataView(buf), u8 = new Uint8Array(buf)
  let eocd = -1; for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('This does not look like an Excel .xlsx file.')
  const count = v.getUint16(eocd + 10, true); let p = v.getUint32(eocd + 16, true)
  const files = new Map<string, () => Promise<string>>()
  for (let n = 0; n < count && v.getUint32(p, true) === 0x02014b50; n++) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), el = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), loc = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl))
    files.set(name, async () => {
      const start = loc + 30 + v.getUint16(loc + 26, true) + v.getUint16(loc + 28, true), data = u8.slice(start, start + size)
      if (method === 0) return new TextDecoder().decode(data)
      return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text()
    })
    p += 46 + nl + el + cl
  }
  const sheetName = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.replace(/\D/g, '')) - parseInt(b.replace(/\D/g, '')))[0]
  if (!sheetName) throw new Error('No sheet found in this workbook.')
  const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml')
  const shared = files.has('xl/sharedStrings.xml') ? [...xml(await files.get('xl/sharedStrings.xml')!()).getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent ?? '').join('')) : []
  const sheet = xml(await files.get(sheetName)!())
  return [...sheet.getElementsByTagName('row')].map((row) => {
    const out: string[] = []
    for (const c of row.getElementsByTagName('c')) {
      const ref = c.getAttribute('r') ?? '', letters = ref.replace(/\d/g, ''), col = letters ? [...letters].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : out.length
      const t = c.getAttribute('t'), val = c.getElementsByTagName('v')[0]?.textContent ?? ''
      out[col] = t === 's' ? shared[+val] ?? '' : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map((x) => x.textContent).join('') : val
    }
    return Array.from(out, (x) => (x ?? '').trim())
  })
}

export async function readTable(file: File): Promise<string[][]> {
  const n = file.name.toLowerCase()
  if (n.endsWith('.xls')) throw new Error('Old Excel (.xls) files can’t be read here. Open it in Excel and save it as .xlsx or CSV, then try again.')
  if (n.endsWith('.xlsx')) return xlsxRows(await file.arrayBuffer())
  return csvRows(await file.text())
}
export const tableFromText = csvRows

const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
const iso = (y: number, m: number, d: number) => (y < 100 ? (y += 2000) : y, m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '')
/** A date (and time, if any) from a cell, reading day before month as Indian exports do. Excel serial numbers work too. */
export function parseStamp(v: string): { date: string; time: string } {
  const s = String(v ?? '').trim(); if (!s) return { date: '', time: '' }
  if (/^\d{5}(\.\d+)?$/.test(s)) { const n = +s, d = new Date(Math.round((n - 25569) * 864e5)); const mins = Math.round((n % 1) * 1440); return { date: d.toISOString().slice(0, 10), time: n % 1 ? hhmm(mins) : '' } }
  let date = '', rest = s, m
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) { date = iso(+m[1], +m[2], +m[3]); rest = s.slice(m[0].length) }
  else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s))) { date = iso(+m[3], +m[2], +m[1]); rest = s.slice(m[0].length) }
  else if ((m = /^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/,]+(\d{2,4})/.exec(s))) { date = iso(+m[3], MON[m[2].toLowerCase()] ?? 0, +m[1]); rest = s.slice(m[0].length) }
  return { date, time: parseTime(rest.replace(/^[T\s,]+/, '')) }
}
export function parseTime(v: string): string {
  const s = String(v ?? '').trim(); if (!s) return ''
  if (/^0?\.\d+$/.test(s)) return hhmm(Math.round(+s * 1440))
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?/.exec(s); if (!m) return ''
  let h = +m[1]; const ap = m[3]?.toLowerCase(); if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0
  return h < 24 ? `${String(h).padStart(2, '0')}:${m[2]}` : ''
}

const findCol = (head: string[], re: RegExp) => head.findIndex((h) => re.test(h.replace(/[_.]/g, ' ').trim()))
/** Punches from a device export. Knows ZKTeco's attlog (no header), and header-based exports from eSSL eTimeTrackLite, BioMax, Realtime and others. */
export function punchesFrom(rows: string[][]): { punches: Punch[]; format: string; skipped: number; error?: string } {
  const zk = rows.filter((r) => /^\d+$/.test(r[0] ?? '') && /^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/.test(r[1] ?? ''))
  if (zk.length && zk.length >= rows.length * 0.8) {
    return { format: 'ZKTeco attendance log', skipped: rows.length - zk.length, punches: zk.map((r) => { const s = parseStamp(r[1]); return { dev: r[0], ...s } }).filter((p) => p.date && p.time) }
  }
  const hi = rows.slice(0, 15).findIndex((r) => r.some((c) => /emp|user|enrol|ac-?no|badge|card|person|staff/i.test(c)) && r.some((c) => /date|time|punch|log/i.test(c)))
  if (hi < 0) return { punches: [], format: '', skipped: rows.length, error: 'Couldn’t find the employee code and date columns. The file needs a header row with columns like Employee Code and Log Date, or ZKTeco’s attlog format.' }
  const head = rows[hi]
  const id = findCol(head, /^(emp(loyee)?\s*(code|id|no)|user\s*id|enrol+(ment)?\s*(no|id)?|ac\s*-?\s*no|badge|card\s*no|person\s*id|staff\s*(code|id)|e\s*code|id)$/i)
  const nm = findCol(head, /name/i)
  const both = findCol(head, /date\s*time|punch\s*time|log\s*(date|time)|time\s*stamp|check\s*time|att\s*time/i)
  const dt = findCol(head, /^(att(endance)?\s*)?date$|punch\s*date|work\s*date/i)
  const tm = findCol(head, /^time$|punch\s*time/i)
  const inC = findCol(head, /^(in\s*time|first\s*in|check\s*in|in|in\s*punch)$/i), outC = findCol(head, /^(out\s*time|last\s*out|check\s*out|out|out\s*punch)$/i)
  if (id < 0) return { punches: [], format: '', skipped: rows.length, error: 'Couldn’t find an employee code column (Employee Code, User ID, Enroll No or AC-No).' }
  const punches: Punch[] = []; let skipped = 0
  for (const r of rows.slice(hi + 1)) {
    const dev = String(r[id] ?? '').trim(); if (!dev) { skipped++; continue }
    const name = nm >= 0 ? r[nm] : undefined
    if (inC >= 0 && outC >= 0 && (dt >= 0 || both >= 0)) {
      const date = parseStamp(r[dt >= 0 ? dt : both]).date, a = parseTime(r[inC]), b = parseTime(r[outC])
      if (!date || !a) { skipped++; continue }
      punches.push({ dev, name, date, time: a }); if (b) punches.push({ dev, name, date, time: b }); continue
    }
    let s = both >= 0 ? parseStamp(r[both]) : { date: '', time: '' }
    if (!s.time && dt >= 0) { const d = parseStamp(r[dt]); s = { date: d.date || s.date, time: tm >= 0 ? parseTime(r[tm]) : d.time } }
    if (!s.date || !s.time) { skipped++; continue }
    punches.push({ dev, name, ...s })
  }
  return { punches, skipped, format: inC >= 0 ? 'Daily in and out report' : 'Punch log with a header row' }
}

/** Matches a device user ID to an employee: a saved match first, then the number in the employee code (EMP-003 = 3), then the name. */
export const DEVICE_MAP_KEY = 'tb-payroll-device-map'
export function matchEmployee(dev: string, name: string | undefined, emps: Row[], saved: Record<string, string>) {
  if (saved[dev]) return saved[dev]
  const n = parseInt(dev.replace(/\D/g, ''), 10)
  const byCode = emps.find((e) => String(e.code ?? '').toUpperCase() === dev.toUpperCase() || (!isNaN(n) && parseInt(String(e.code ?? '').replace(/\D/g, ''), 10) === n))
  if (byCode) return byCode.id
  const nmL = String(name ?? '').toLowerCase().trim()
  return nmL ? emps.find((e) => String(e.name).toLowerCase() === nmL)?.id ?? '' : ''
}

export type DayLine = { emp: string; dev: string; date: string; checkIn: string; checkOut: string; punches: number; shift: string; worked: number; lateMins: number; earlyMins: number; otHours: number; status: string }
/** Folds punches into one line per person per day: first punch in, last punch out. Night-shift punches before noon belong to the day before. */
export function daysFrom(punches: Punch[], resolve: (p: Punch) => string): DayLine[] {
  const groups = new Map<string, { emp: string; dev: string; date: string; times: number[] }>()
  for (const p of punches) {
    const emp = resolve(p); let date = p.date, t = toMin(p.time)
    const prev = addDays(p.date, -1)
    if (emp && t < 720 && shiftOf(emp, prev) === 'N') { date = prev; t += 1440 }
    const k = `${emp || 'dev:' + p.dev}|${date}`
    const g = groups.get(k) ?? { emp, dev: p.dev, date, times: [] }; g.times.push(t); groups.set(k, g)
  }
  return [...groups.values()].map((g) => {
    const ts = [...new Set(g.times)].sort((a, b) => a - b), shift = g.emp ? shiftOf(g.emp, g.date) : 'G'
    const checkIn = hhmm(ts[0]), checkOut = ts.length > 1 && ts[ts.length - 1] - ts[0] >= 5 ? hhmm(ts[ts.length - 1]) : ''
    const t = dayTime(checkIn, checkOut, shift, g.date), s = shiftByCode(shift)
    const status = !checkOut ? 'Missed punch' : s && shift !== OFF && t.worked < shiftMins(s) * 0.6 ? 'Half Day' : 'Present'
    return { emp: g.emp, dev: g.dev, date: g.date, checkIn, checkOut, punches: g.times.length, shift, ...t, status }
  }).sort((a, b) => (a.date === b.date ? a.dev.localeCompare(b.dev, undefined, { numeric: true }) : a.date < b.date ? -1 : 1))
}

/** A week of sample punches in a device's own format, so the import can be tried without a machine. */
export function samplePunchFile(kind: 'zk' | 'essl'): { name: string; text: string; type: string } {
  const emps = getRows('employees').filter((e) => e.status !== 'Resigned'), today = todayISO(), lines: string[] = []
  if (kind === 'essl') lines.push('Employee Code,Employee Name,Log Date,Direction')
  for (let d = 7; d >= 1; d--) {
    const date = addDays(today, -d)
    emps.forEach((e, i) => {
      const code = shiftOf(e.id, date), s = shiftByCode(code); if (!s || code === OFF || holidayOn(date)) return
      if ((i * 7 + d * 3) % 17 === 0) return // absent
      const k = (i * 7 + d * 13) % 29, a = toMin(s.start) - 14 + k, extra = (i + d) % 9 === 0 ? 125 : (i * 11 + d * 5) % 35
      const b = toMin(s.end) + extra, num = parseInt(String(e.code).replace(/\D/g, ''), 10) || i + 1
      const stamp = (m: number) => { const dd = m >= 1440 ? addDays(date, 1) : date; const sec = String((i * 17 + m) % 60).padStart(2, '0'); return kind === 'zk' ? `${dd} ${hhmm(m)}:${sec}` : `${dd.slice(8, 10)}-${dd.slice(5, 7)}-${dd.slice(0, 4)} ${hhmm(m)}:${sec}` }
      const row = (m: number, dir: string) => kind === 'zk' ? `${String(num).padStart(5)}\t${stamp(m)}\t1\t${dir === 'in' ? 0 : 1}\t1\t0` : `${num},${e.name},${stamp(m)},${dir}`
      lines.push(row(a, 'in'))
      if ((i * 5 + d) % 23 !== 0) lines.push(row(b, 'out')) // the odd missed punch
    })
  }
  return kind === 'zk' ? { name: '1_attlog.dat', text: lines.join('\n'), type: 'text/plain' } : { name: `eSSL_Device_Logs_${today}.csv`, text: lines.join('\n'), type: 'text/csv' }
}

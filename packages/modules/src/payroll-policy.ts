// HR Payroll: leave policies (monthly build-up and carry forward), Labour Welfare Fund by state,
// and the office location used for phone check-in. Settings that are one value per company live in
// this browser's storage; the leave policies are records the owner edits.
import type { Entity } from '@tb/core'
import { getRows } from '@tb/core'
import { f } from './h'

/* ---------------- leave policies ---------------- */
export type Policy = { type: string; credit: 'Monthly' | 'Yearly'; days: number; carryMax: number; encash: 'Yes' | 'No' }
export const LEAVE_TYPES = ['Casual', 'Sick', 'Earned'] as const
export const DEFAULT_POLICIES: Policy[] = [
  { type: 'Casual', credit: 'Yearly', days: 12, carryMax: 0, encash: 'No' },
  { type: 'Sick', credit: 'Yearly', days: 7, carryMax: 14, encash: 'No' },
  { type: 'Earned', credit: 'Monthly', days: 15, carryMax: 30, encash: 'Yes' },
]
/** The policies in force: the owner's records, or the defaults before any exist. One per leave type. */
export function policies(): Policy[] {
  const rows = getRows('leavepolicy')
  if (!rows.length) return DEFAULT_POLICIES
  return LEAVE_TYPES.map((t) => { const r = rows.find((x) => x.type === t); const d = DEFAULT_POLICIES.find((x) => x.type === t)!; return r ? { type: t, credit: r.credit === 'Monthly' ? 'Monthly' : 'Yearly', days: Math.max(0, +r.days || 0), carryMax: Math.max(0, +r.carryMax || 0), encash: r.encash === 'Yes' ? 'Yes' : 'No' } : d })
}
export const policyText = (p: Policy) => `${p.credit === 'Monthly' ? `${Math.round((p.days / 12) * 100) / 100} a month` : `${p.days} on 1 January`}${p.carryMax ? `, up to ${p.carryMax} carried forward` : ', lapses at the year end'}`

export const leavepolicy: Entity = {
  key: 'leavepolicy', label: 'Leave policy', plural: 'Leave Policies', icon: 'briefcase', hideFrom: ['staff', 'viewer'],
  description: 'How each kind of leave is credited: all at once on 1 January or a twelfth each month, how many unused days carry into the next year, and whether earned leave is paid out when someone leaves. Balances everywhere follow these rules; people who join mid-year get a share.',
  titleField: 'type', subtitleField: 'credit', defaultSort: { key: 'type', dir: 'asc' },
  fields: [f.sel('type', 'Leave type', [...LEAVE_TYPES], { required: true }), f.sel('credit', 'Credited', ['Monthly', 'Yearly'], { required: true, hint: 'Monthly adds a twelfth of the year at the start of each month' }),
    f.num('days', 'Days a year', { required: true }), f.num('carryMax', 'Carry forward up to (days)', { hint: '0 means unused days lapse on 31 December' }), f.sel('encash', 'Paid out when leaving', ['Yes', 'No'])],
  seed: () => DEFAULT_POLICIES.map((p) => ({ ...p })),
}

/* ---------------- Labour Welfare Fund ---------------- */
/** Employee and employer shares and the months they are deducted, as each state's board publishes them. Check your state's latest notification before filing. */
export const LWF: Record<string, { ee: number; er: number; months: number[]; note: string }> = {
  Maharashtra: { ee: 25, er: 75, months: [6, 12], note: 'June and December, paid by 15 July and 15 January' },
  Karnataka: { ee: 50, er: 100, months: [12], note: 'Once a year in December, paid by 15 January' },
  Gujarat: { ee: 6, er: 12, months: [6, 12], note: 'June and December, paid by 15 July and 15 January' },
  Delhi: { ee: 0.75, er: 2.25, months: [6, 12], note: 'June and December, paid by 15 July and 15 January' },
  'West Bengal': { ee: 3, er: 15, months: [6, 12], note: 'June and December, paid by 15 July and 15 January' },
  'Other state': { ee: 0, er: 0, months: [], note: 'Not deducted' },
}
const STATE_KEY = 'tb-payroll-state'
const store = () => (typeof localStorage !== 'undefined' ? localStorage : undefined)
export const payState = () => { let s = store()?.getItem(STATE_KEY); if (s === 'No LWF in my state') s = 'Other state'; return s && LWF[s] ? s : 'Maharashtra' }
export const setPayState = (s: string) => { if (LWF[s]) store()?.setItem(STATE_KEY, s) }
/** LWF shares on a payslip paid on this date (zero outside the state's deduction months). */
export function lwfFor(payDate: string) {
  const r = LWF[payState()], m = +String(payDate).slice(5, 7)
  return r && r.months.includes(m) ? { ee: r.ee, er: r.er } : { ee: 0, er: 0 }
}
export const lwfDue = (payDate: string) => { const y = +String(payDate).slice(0, 4), m = +String(payDate).slice(5, 7); return m >= 12 ? `${y + 1}-01-15` : `${y}-${String(m + 1).padStart(2, '0')}-15` }

/* ---------------- Professional tax ---------------- */
/** Monthly professional tax by state, on that month's gross. [up to, tax] steps; the last step has no limit. feb is the February amount where the state collects more then to make up the year. */
export const PT: Record<string, { steps: [number, number][]; feb?: number; note: string }> = {
  Maharashtra: { steps: [[7500, 0], [10000, 175], [Infinity, 200]], feb: 300, note: 'Nil up to ₹7,500, ₹175 up to ₹10,000, then ₹200 (₹300 in February). Women earning up to ₹25,000 pay none: set their tax to zero on the payslip' },
  Karnataka: { steps: [[24999, 0], [Infinity, 200]], feb: 300, note: 'Nil below ₹25,000, then ₹200 (₹300 in February)' },
  Gujarat: { steps: [[11999, 0], [Infinity, 200]], note: 'Nil below ₹12,000, then ₹200' },
  Delhi: { steps: [[Infinity, 0]], note: 'Delhi has no professional tax' },
  'West Bengal': { steps: [[10000, 0], [15000, 110], [25000, 130], [40000, 150], [Infinity, 200]], note: 'Nil up to ₹10,000, then ₹110, ₹130, ₹150 and ₹200 above ₹40,000' },
  'Other state': { steps: [[15000, 0], [Infinity, 200]], note: 'A simple rule of ₹200 above ₹15,000; check your state\'s own slabs' },
}
/** Professional tax on a payslip with this gross, paid on this date, for the state chosen in payroll. */
export function ptFor(gross: number, payDate: string) {
  const r = PT[payState()] ?? PT['Other state']
  if (gross <= 0) return 0
  const amt = r.steps.find(([upTo]) => gross <= upTo)?.[1] ?? 0
  return amt && r.feb && String(payDate).slice(5, 7) === '02' ? r.feb : amt
}

/* ---------------- office location for phone check-in ---------------- */
export type Office = { lat: number; lng: number; radius: number }
const OFFICE_KEY = 'tb-payroll-office'
export const office = (): Office | null => { try { const o = JSON.parse(store()?.getItem(OFFICE_KEY) ?? 'null'); return o && isFinite(o.lat) && isFinite(o.lng) ? { lat: +o.lat, lng: +o.lng, radius: +o.radius || 200 } : null } catch { return null } }
export const setOffice = (o: Office) => store()?.setItem(OFFICE_KEY, JSON.stringify(o))
/** Metres between two points (haversine). */
export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, rad = (d: number) => (d * Math.PI) / 180, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return Math.round(2 * R * Math.asin(Math.sqrt(h)))
}

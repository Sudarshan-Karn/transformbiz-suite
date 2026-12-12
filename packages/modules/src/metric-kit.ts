// Small helpers for modules that declare metrics for the KPI tracker (see MetricDef in core types).
import { todayISO } from '@tb/core'
import type { Row } from '@tb/core'

export const iso = (d: Date) => d.toISOString().slice(0, 10)
export const today = () => todayISO()
/** Is a date (or date-time) inside from..to, both inclusive? */
export const inR = (d: any, from: string, to: string) => { const s = String(d ?? '').slice(0, 10); return !!s && s >= from && s <= to }
export const sum = (rs: Row[], f: string) => rs.reduce((a, r) => a + (+r[f] || 0), 0)
/** Rupees to ₹ Lakh, two decimals. */
export const lakh = (n: number) => Math.round((n / 1e5) * 100) / 100
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null)
export const avg = (rs: Row[], f: string) => { const v = rs.map((r) => +r[f]).filter((x) => isFinite(x)); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null }

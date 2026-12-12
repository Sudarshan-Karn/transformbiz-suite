import type { Row } from '@tb/core'
import { getRows, getEntity, patchRow, save } from '@tb/core'
import { entities, removeRow } from '@tb/core/src/db'
import { norm, tenDigits } from './crm-import'

/** Other customers that look like the same business: same GSTIN, same phone number or the same name. */
export function duplicatesOf(c: Row, all: Row[]): { row: Row; why: string }[] {
  const g = String(c.gstin ?? '').toUpperCase(), p = tenDigits(c.phone), n = norm(c.name)
  const out: { row: Row; why: string }[] = []
  for (const o of all) {
    if (o.id === c.id) continue
    const why = g && g === String(o.gstin ?? '').toUpperCase() ? 'same GSTIN'
      : p.length === 10 && p === tenDigits(o.phone) ? 'same phone number'
      : n && n === norm(o.name) ? 'same name' : ''
    if (why) out.push({ row: o, why })
  }
  return out
}

/** Every pair of customers that look like the same business, each pair once. */
export function duplicatePairs(all: Row[]): { a: Row; b: Row; why: string }[] {
  const seen = new Set<string>(), out: { a: Row; b: Row; why: string }[] = []
  for (const c of all) for (const d of duplicatesOf(c, all)) {
    const k = [c.id, d.row.id].sort().join('|'); if (seen.has(k)) continue
    seen.add(k); out.push({ a: c, b: d.row, why: d.why })
  }
  return out
}

/** Records anywhere in the suite that point at this customer: invoices, deals, quotes, calls and so on. */
export function linkedTo(customerId: string): { label: string; n: number }[] {
  const out: { label: string; n: number }[] = []
  for (const e of entities()) {
    const refs = e.fields.filter((f) => f.type === 'ref' && f.ref === 'customers')
    if (!refs.length) continue
    const n = getRows(e.key).filter((r) => refs.some((f) => r[f.key] === customerId)).length
    if (n) out.push({ label: n === 1 ? e.label.toLowerCase() : e.plural.toLowerCase(), n })
  }
  return out
}

/** Moves everything from one customer onto another, fills the kept record's blank details, and removes the copy. */
export function mergeCustomers(keepId: string, fromId: string, user: string): number {
  const ce = getEntity('customers'), keep = getRows('customers').find((r) => r.id === keepId), from = getRows('customers').find((r) => r.id === fromId)
  if (!ce || !keep || !from || keepId === fromId) return 0
  let moved = 0
  for (const e of entities()) {
    const refs = e.fields.filter((f) => f.type === 'ref' && f.ref === 'customers')
    if (!refs.length) continue
    for (const r of getRows(e.key)) {
      const patch: Row = {} as Row
      for (const f of refs) if (r[f.key] === fromId) patch[f.key] = keepId
      if (Object.keys(patch).length) { patchRow(e.key, r.id, patch); moved++ }
    }
  }
  const fill: Row = {} as Row
  for (const f of ce.fields) if (f.key !== ce.autoCode?.field && (keep[f.key] == null || keep[f.key] === '') && from[f.key] != null && from[f.key] !== '') fill[f.key] = from[f.key]
  save(ce, { ...keep, ...fill }, user, `merged ${from.name} into`)
  removeRow(ce, fromId, user)
  return moved
}

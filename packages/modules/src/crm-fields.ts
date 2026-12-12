import type { Entity, Field } from '@tb/core'

/** Fields a business adds to its customers, like "Sales region" or "Anniversary". Kept in this browser. */
export type CustomField = { key: string; label: string; type: 'text' | 'number' | 'date' | 'select'; options?: string[] }
const KEY = 'tb:crm-360:customer-fields'

export function loadCustomFields(): CustomField[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x.key === 'string' && typeof x.label === 'string') : [] } catch { return [] }
}
export function saveCustomFields(list: CustomField[]) { try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { /* private mode */ } }
export const fieldKey = (label: string) => `cf_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30)}`

/** Adds the saved custom fields to the customer form and list. Run once, before the app starts. */
export function applyCustomFields(e: Entity) {
  for (const c of loadCustomFields()) {
    if (e.fields.some((f) => f.key === c.key)) continue
    const f: Field = { key: c.key, label: c.label, type: c.type, hideInTable: true }
    if (c.type === 'select') f.options = c.options?.length ? c.options : ['Yes', 'No']
    e.fields.push(f)
  }
}

import type { Entity, Field, Row } from './types'
import { getRows } from './db'
import { fieldDisplay } from './util'

let map = new Map<string, Entity>()
export function setRegistry(ents: Entity[]) { map = new Map(ents.map((e) => [e.key, e])) }
export const getEntity = (k: string) => map.get(k)
/** Every register this copy of the app knows, for screens that let a buyer pick one (e.g. the KPI metric builder). */
export const allEntities = () => [...map.values()]

export function refLabel(entityKey: string, id: any): string {
  if (!id) return '—'
  const e = map.get(entityKey)
  const r = getRows(entityKey).find((x) => x.id === id)
  return r && e ? String(r[e.titleField] ?? id) : String(id)
}
export function cell(f: Field, row: Row): string {
  if (f.type === 'ref') return refLabel(f.ref!, row[f.key])
  return fieldDisplay(f, row[f.key])
}

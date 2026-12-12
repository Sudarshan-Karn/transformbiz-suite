import type { Entity, Field, Row } from './types'
import { getRows } from './db'
import { fieldDisplay } from './util'

let map = new Map<string, Entity>()
export function setRegistry(ents: Entity[]) { map = new Map(ents.map((e) => [e.key, e])) }
export const getEntity = (k: string) => map.get(k)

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

/** Modules this copy shows. Demo sites show all; a cloud copy only those its license covers (set by createApp). */
let ON: Set<string> | null = null
export function setActiveModules(ids: string[] | null) { ON = ids ? new Set(ids) : null }
export const isModuleOn = (id: string) => !ON || ON.has(id)

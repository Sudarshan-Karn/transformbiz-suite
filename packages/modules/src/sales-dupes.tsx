// Duplicate deals: open deals that share a mobile number, an email or a company name. Merging keeps
// one deal, moves the other's steps, quotations, products and notes onto it, and deletes the copy.
import { useState } from 'react'
import { useRows, getRows, getEntity, patchRow, removeRow, refLabel, Modal, Button, C, moneyCompact } from '@tb/core'
import { isOpen, stagesOfDeal } from './sales-playbook'
import { useSales, dealLines, firstName, plural, type R } from './sales-ui'

const digits10 = (s: unknown) => String(s ?? '').replace(/\D/g, '').slice(-10)
/** A company name without its legal ending and punctuation, so "Shree Polymers Pvt. Ltd." matches "Shree Polymers". */
export const companyKey = (s: unknown) => String(s ?? '').toLowerCase()
  .replace(/\b(private|pvt|limited|ltd|llp|inc|co|company|corporation|corp|enterprises?|industries)\b\.?/g, ' ')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()

/** Groups of open deals that look like the same buyer, biggest first. */
export function findDuplicates(leads: R[]): { why: string; deals: R[] }[] {
  const open = leads.filter((l) => isOpen(l as any)), parent = new Map<string, string>(), reason = new Map<string, string>()
  const root = (id: string): string => { let r = id; while (parent.has(r)) r = parent.get(r)!; return r }
  const seen = new Map<string, string>()
  for (const l of open) {
    const keys: [string, string][] = []
    const p = digits10(l.phone); if (p.length === 10) keys.push([`p:${p}`, 'Same mobile number'])
    const e = String(l.email ?? '').trim().toLowerCase(); if (e.includes('@')) keys.push([`e:${e}`, 'Same email'])
    const c = companyKey(l.name); if (c.length >= 3) keys.push([`c:${c}`, 'Same company name'])
    for (const [k, why] of keys) {
      const other = seen.get(k)
      if (!other) { seen.set(k, l.id); continue }
      const ra = root(other), rb = root(l.id)
      if (ra !== rb) parent.set(rb, ra)
      if (!reason.has(l.id)) reason.set(l.id, why)
    }
  }
  const groups = new Map<string, R[]>()
  for (const l of open) { const r = root(l.id); groups.set(r, [...(groups.get(r) ?? []), l]) }
  return [...groups.values()].filter((ds) => ds.length > 1)
    .map((ds) => ({ why: ds.map((d) => reason.get(d.id)).find(Boolean) ?? 'Look alike', deals: [...ds].sort((a, b) => keepScore(b) - keepScore(a)) }))
    .sort((a, b) => b.deals.length - a.deals.length || (+b.deals[0].value || 0) - (+a.deals[0].value || 0))
}
/** Which copy to keep: the one furthest along its pipeline, then the bigger one. */
const keepScore = (l: R) => stagesOfDeal(l).indexOf(l.stage) * 1e12 + (+l.value || 0)

/** Merge `drop` deals into `keep`. Fields are patched directly, so stage automations do not fire again. Returns what moved. */
export function mergeDeals(keepId: string, dropIds: string[], user: string) {
  const L = getEntity('leads'), F = getEntity('followUps'), Q = getEntity('quotations')
  let keep = getRows('leads').find((l) => l.id === keepId)
  if (!L || !keep) return { steps: 0, quotes: 0, merged: 0 }
  let steps = 0, quotes = 0, merged = 0
  for (const id of dropIds) {
    const d = getRows('leads').find((l) => l.id === id)
    if (!d || d.id === keepId) continue
    for (const f of getRows('followUps').filter((x) => x.lead === d.id)) {
      const same = f.status !== 'Done' && getRows('followUps').some((x) => x.lead === keepId && x.status !== 'Done' && x.title === f.title)
      if (!F) continue
      if (same) removeRow(F, f.id, user)
      else { patchRow('followUps', f.id, { lead: keepId }); steps++ }
    }
    if (Q) for (const q of getRows('quotations').filter((x) => x.deal === d.id)) { patchRow('quotations', q.id, { deal: keepId }); quotes++ }
    const fill: R = {}
    for (const k of ['contact', 'phone', 'email', 'customer', 'form', 'expectedClose'] as const) if (!keep[k] && d[k]) fill[k] = d[k]
    if (!dealLines(keep).length && dealLines(d).length) fill.lines = d.lines
    else if (!dealLines(keep).length && (+d.value || 0) > (+keep.value || 0)) fill.value = d.value
    const note = [keep.notes, d.notes ? `From ${d.name} (${d.code ?? 'merged deal'}): ${d.notes}` : `Merged with ${d.name} (${d.code ?? 'deal'}) from ${d.source ?? 'unknown source'}`].filter(Boolean).join('\n')
    fill.notes = note
    if (String(d.lastActivity ?? '') > String(keep.lastActivity ?? '')) fill.lastActivity = d.lastActivity
    if (d.createdOn && (!keep.createdOn || d.createdOn < keep.createdOn)) fill.createdOn = d.createdOn
    patchRow('leads', keepId, fill)
    removeRow(L, d.id, user)
    keep = getRows('leads').find((l) => l.id === keepId)!
    merged++
  }
  return { steps, quotes, merged }
}

export function DuplicatesModal({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const ls = useRows('leads')
  const { can, user } = useSales()
  const groups = findDuplicates(ls)
  const [keep, setKeep] = useState<Record<number, string>>({})
  const canMerge = can('leads', 'delete')
  return (
    <Modal open onClose={onClose} title={groups.length ? `${plural(groups.length, 'possible duplicate')} among open deals` : 'No duplicate deals'}
      footer={<Button onClick={onClose}>Close</Button>}>
      {groups.length === 0 ? <p className="text-[13.5px] text-mute">No two open deals share a mobile number, an email or a company name.</p> : (
        <div className="grid max-h-[60vh] gap-4 overflow-y-auto">
          <p className="text-[12.5px] text-mute">Merging keeps the deal you pick and moves the other's steps, quotations, contact details and notes onto it. The copy is then deleted.</p>
          {groups.map((g, gi) => {
            const k = keep[gi] ?? g.deals[0].id, kept = g.deals.find((d) => d.id === k)!
            return (
              <section key={g.deals.map((d) => d.id).join()} className="rounded-md border border-line p-3">
                <p className="kicker mb-1.5" style={{ color: C.warn }}>{g.why}</p>
                {g.deals.map((d) => (
                  <label key={d.id} className="flex cursor-pointer items-center gap-2.5 border-b border-line py-2 text-[13.5px] last:border-0">
                    <input type="radio" name={`keep-${gi}`} checked={d.id === k} onChange={() => setKeep({ ...keep, [gi]: d.id })} aria-label={`Keep ${d.name}`} />
                    <span className="min-w-0 flex-1"><span className="font-medium">{d.name}</span> <span className="text-mute">· {d.code} · {refLabel('salesPipelines', d.pipeline)} · {d.stage} · {firstName(d.owner)} · {d.source}</span></span>
                    <span className="mono">{moneyCompact(+d.value || 0)}</span>
                  </label>
                ))}
                {canMerge && (
                  <div className="mt-2 flex justify-end">
                    <Button variant="primary" onClick={() => {
                      const drop = g.deals.filter((d) => d.id !== k).map((d) => d.id)
                      const r = mergeDeals(k, drop, user!.name)
                      onDone(`Merged ${plural(r.merged, 'deal')} into ${kept.name}${r.steps || r.quotes ? `: moved ${[r.steps ? plural(r.steps, 'step') : '', r.quotes ? plural(r.quotes, 'quotation') : ''].filter(Boolean).join(' and ')}` : ''}`)
                    }}>Keep {kept.name}, merge {g.deals.length - 1}</Button>
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}
    </Modal>
  )
}

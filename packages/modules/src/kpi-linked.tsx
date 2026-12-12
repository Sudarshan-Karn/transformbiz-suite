// KPI tracker: pick a module, pick a number it already keeps, and the scorecard fetches it from then on.
import { useMemo, useState } from 'react'
import { useRows, Panel, Brief, Hl, Badge, Modal, Button, Link, todayISO } from '@tb/core'
import { Page, Mini, Nothing, useDesk, plural, type R } from './desk'
import { explore, fmtK } from './kpi-pages'
import { PERIODS, allSources, sourceModules, canFetch, fetchValue, moduleName, sourceFor, linkedWords, type Source } from './kpi-sources'

import { useLinkedSync } from './kpi-sync'
import { BuilderPanel } from './kpi-builder'

type Draft = { s: Source; name: string; period: string; goal: string; owner: string; frequency: string }
const num = (v: string) => v !== '' && !isNaN(+v)
const show = (s: Source, v: number | null) => (v === null ? '—' : fmtK({ unit: s.unit } as R, v))

export function LinkedPage() {
  const ks = useRows('kpis'), emps = useRows('employees')
  const { can, put, say, toast, user } = useDesk()
  useLinkedSync()
  const SOURCES = allSources(), MODULES = sourceModules()
  const [mod, setMod] = useState(MODULES.find((m) => SOURCES.some((s) => s.module === m.id && canFetch(s)))?.id ?? MODULES[0]?.id ?? '')
  const [draft, setDraft] = useState<Draft | null>(null)
  const canAdd = can('kpis', 'create') && can('kpiReadings', 'create')
  const canEdit = can('kpis', 'edit')
  const linked = ks.filter((k) => sourceFor(k))
  const usedIds = useMemo(() => new Set(linked.filter((k) => !k.build).map((k) => `${k.source}|${k.period ?? ''}`)), [linked])
  const here = SOURCES.filter((s) => canFetch(s)).length
  const list = SOURCES.filter((s) => s.module === mod)
  const draftValue = draft ? fetchValue(draft.s, draft.period) : null

  const open = (s: Source) => {
    const v = fetchValue(s, 'This month')
    setDraft({ s, name: s.label, period: 'This month', goal: v === null ? '' : String(v), owner: '', frequency: s.frequency })
  }
  const add = () => {
    if (!draft || !num(draft.goal) || draftValue === null || !draft.name.trim()) return
    const { s } = draft, period = s.flow ? draft.period : undefined
    const k = put('kpis', { name: draft.name.trim(), category: s.category, unit: s.unit, direction: s.low ? 'Lower' : 'Higher', target: +draft.goal, actual: draftValue, previous: draftValue, frequency: draft.frequency, owner: draft.owner || undefined, source: s.id, period }, `linked to ${s.moduleName}`) as R | undefined
    if (k?.id) put('kpiReadings', { kpi: k.id, date: todayISO(), value: draftValue, note: `Fetched from ${s.moduleName}`, by: user?.name, fetched: true })
    say(`${draft.name.trim()} now comes straight from ${s.moduleName}`); setDraft(null)
  }
  const unlink = (k: R) => { put('kpis', { ...k, source: undefined, period: undefined }, 'unlinked'); say(`${k.name} is now entered by hand`) }

  return (
    <Page title="Metrics from your modules" kicker="KPI Metrics & Tracker" toast={toast}>
      <Brief kicker="No typing numbers in">
        Pick a module and a number it already keeps. The scorecard fetches it from then on. <Hl tone="good">{linked.length}</Hl> {linked.length === 1 ? 'metric is' : 'metrics are'} linked now.
      </Brief>

      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft ? `Track ${draft.s.label} from ${draft.s.moduleName}` : ''}
        footer={<><Button onClick={() => setDraft(null)}>Cancel</Button><Button variant="primary" disabled={!draft || !num(draft.goal) || draftValue === null || !draft.name.trim()} onClick={add}>Add to scorecard</Button></>}>
        {draft && <div className="space-y-2.5">
          <p className="text-[12.5px] text-mute">{draft.s.hint} {draft.s.low ? 'Lower is better.' : 'Higher is better.'}</p>
          <p className="text-[13px]">Today it reads <span className="mono font-medium">{show(draft.s, draftValue)}</span>{draft.s.flow ? ` for ${draft.period.toLowerCase()}` : ''}.</p>
          <label className="block text-[12.5px] font-medium">Name on the scorecard<input className="input mt-1" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <div className="grid grid-cols-2 gap-2.5">
            {draft.s.flow && <label className="block text-[12.5px] font-medium">Count over<select className="input mt-1" value={draft.period} onChange={(e) => setDraft({ ...draft, period: e.target.value })}>
              {PERIODS.map((p) => <option key={p}>{p}</option>)}</select></label>}
            <label className="block text-[12.5px] font-medium">Goal ({draft.s.unit})<input autoFocus type="number" inputMode="decimal" className="input mt-1" value={draft.goal} onChange={(e) => setDraft({ ...draft, goal: e.target.value })} /></label>
            <label className="block text-[12.5px] font-medium">Owner<select className="input mt-1" value={draft.owner} onChange={(e) => setDraft({ ...draft, owner: e.target.value })}>
              <option value="">Nobody yet</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
            <label className="block text-[12.5px] font-medium">Review<select className="input mt-1" value={draft.frequency} onChange={(e) => setDraft({ ...draft, frequency: e.target.value })}>
              {['Daily', 'Weekly', 'Monthly'].map((f) => <option key={f}>{f}</option>)}</select></label>
          </div>
          <p className="text-[12px] text-faint">The goal starts at today's number; set the number you are aiming for.</p>
        </div>}
      </Modal>

      {linked.length > 0 && (
        <Panel title="Linked now" kicker="Updated whenever the module's records change" pad={false} className="mb-5">
          <ul>{linked.map((k, i) => { const s = sourceFor(k)!, live = canFetch(s); return (
            <li key={k.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 ${i < linked.length - 1 ? 'border-b border-line' : ''}`}>
              <div className="min-w-[220px] flex-1"><Link to={explore(k.id)} className="font-medium hover:underline">{k.name}</Link><p className="text-[12.5px] text-mute">{linkedWords(k)}</p></div>
              <p className="mono w-28 text-right text-[13px]">{fmtK(k, +k.actual)}</p>
              <span className="w-24"><Badge value={k.status} /></span>
              <span className="flex w-40 items-center justify-end gap-2">{!live && <Badge value="Waiting for data" tone="amber" />}{canEdit && <Mini tone="no" onClick={() => unlink(k)} title="Stop fetching and enter this number by hand">Unlink</Mini>}</span>
            </li>) })}</ul>
        </Panel>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {MODULES.map((m) => { const n = SOURCES.filter((s) => s.module === m.id).length; return (
          <button key={m.id} onClick={() => setMod(m.id)} className={`rounded-full border px-3 py-1 text-[12.5px] transition ${mod === m.id ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line2 hover:border-ink'}`}>{m.name} <span className="text-faint">{n}</span></button>) })}
      </div>

      <Panel title={`Numbers ${moduleName(mod)} keeps`} pad={false}>
        <ul>{list.map((s, i) => {
          const live = canFetch(s), v = fetchValue(s, 'This month'), taken = usedIds.has(`${s.id}|${s.flow ? 'This month' : ''}`)
          return (
            <li key={s.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 ${i < list.length - 1 ? 'border-b border-line' : ''}`}>
              <div className="min-w-[220px] flex-1"><p className="font-medium">{s.label}</p><p className="text-[12.5px] text-mute">{s.hint}</p></div>
              <p className="w-36 text-[12px] text-faint">{s.unit} · {s.flow ? 'per period' : 'right now'}{s.low ? ' · lower is better' : ''}</p>
              <p className="mono w-28 text-right text-[13px]">{live ? show(s, v) : '—'}</p>
              <span className="flex w-40 justify-end">{!live ? <Badge value={`Needs ${s.moduleName} data`} tone="slate" /> : taken ? <Badge value="On scorecard" tone="green" /> : canAdd ? <Mini tone="go" onClick={() => open(s)} disabled={v === null}>Track</Mini> : null}</span>
            </li>
          )
        })}</ul>
        {!list.length && <Nothing>No numbers listed for this module yet.</Nothing>}
      </Panel>
      <BuilderPanel />
      <p className="mt-4 text-[12.5px] text-mute">
        {here === SOURCES.length
          ? `All ${SOURCES.length} numbers can be fetched here, because every module shares this copy's data.`
          : `${plural(here, 'number')} of ${SOURCES.length} can be fetched in this copy. The rest need that module's records in the same place as the scorecard, as in the full suite.`}
      </p>
    </Page>
  )
}

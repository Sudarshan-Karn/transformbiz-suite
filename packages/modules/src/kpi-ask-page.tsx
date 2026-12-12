// "Ask your numbers": a question box over the scorecard, and the small version that sits on the KPI home.
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Link, Panel, Button, C, useDataVersion } from '@tb/core'
import { Page, Nothing } from './desk'
import { ask, SUGGESTED, type Answer } from './kpi-ask'

const toneCol = (t?: string) => (t === 'good' ? C.good : t === 'warn' ? C.warn : t === 'bad' ? C.bad : undefined)

export function AskPage() {
  useDataVersion()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const [text, setText] = useState(q)
  const go = (v: string) => { setText(v); setParams(v.trim() ? { q: v.trim() } : {}) }
  const a: Answer | null = q ? ask(q) : null
  return (
    <Page title="Ask your numbers" kicker="KPI Metrics & Tracker">
      <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); go(text) }}>
        <input autoFocus aria-label="Your question" className="input flex-1" placeholder="e.g. What will miss next month?" value={text} onChange={(e) => setText(e.target.value)} />
        <Button variant="primary" type="submit">Ask</Button>
      </form>
      <div className="mb-5 flex flex-wrap gap-1.5">
        {SUGGESTED.map((s) => <button key={s} onClick={() => go(s)} className={`rounded-full border px-3 py-1 text-[12.5px] transition ${s === q ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line2 hover:border-ink'}`}>{s}</button>)}
      </div>
      {a ? (
        <Panel title={q} kicker="From your scorecard just now" pad={false}>
          <p className="px-5 py-4 text-[15px] leading-relaxed">{a.text}</p>
          {a.items.length > 0 && <ul className="border-t border-line">{a.items.map((x, i) => (
            <li key={i} className="border-b border-line last:border-0">
              {x.to ? <Link to={x.to} className="flex items-baseline gap-3 px-5 py-2.5 hover:bg-paper"><Item x={x} /></Link> : <div className="flex items-baseline gap-3 px-5 py-2.5"><Item x={x} /></div>}
            </li>))}</ul>}
        </Panel>
      ) : <Panel><Nothing>Pick a question above or type your own. Answers come straight from the scorecard's figures.</Nothing></Panel>}
      <p className="mt-3 text-[12px] text-faint">This matches your words to a set list of questions about the scorecard. Your figures stay in this app.</p>
    </Page>
  )
}

function Item({ x }: { x: { label: string; detail: string; tone?: string } }) {
  return <><i className="mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: toneCol(x.tone) ?? 'var(--line2)' }} /><span className="w-48 shrink-0 truncate text-[13.5px] font-medium">{x.label}</span><span className="min-w-0 flex-1 text-[13px] text-mute">{x.detail}</span></>
}

/** The question box on the KPI home: one line, three quick questions, answers open on the full page. */
export function AskBox() {
  const nav = useNavigate()
  const [text, setText] = useState('')
  const go = (v: string) => v.trim() && nav(`/m/kpi/p/ask?q=${encodeURIComponent(v.trim())}`)
  return (
    <Panel title="Ask your numbers" kicker="Plain questions, answered from the scorecard">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); go(text) }}>
        <input aria-label="Your question" className="input flex-1" placeholder="What will miss next month?" value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit">Ask</Button>
      </form>
      <div className="mt-2.5 flex flex-wrap gap-1.5">{SUGGESTED.slice(0, 3).map((s) => <button key={s} onClick={() => go(s)} className="rounded-full border border-line2 px-2.5 py-0.5 text-[12px] hover:border-ink">{s}</button>)}</div>
    </Panel>
  )
}

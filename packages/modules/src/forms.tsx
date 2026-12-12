import { useEffect, useState } from 'react'
import { useRows, getEntity, save, useAuth, permsFor, Link, Button, PageHeader } from '@tb/core'
import { parseQuestion, questionLine, formText, type FormQuestion } from './delegation'

const TYPES = ['Expense', 'Leave', 'Purchase Order', 'Discount', 'Hiring', 'Payment']
const KINDS: [FormQuestion['kind'], string][] = [['text', 'Text'], ['number', 'Number'], ['date', 'Date'], ['choice', 'Pick one']]
const input = 'w-full border border-line2 bg-paper p-2 text-[13.5px]'
const load = (type: string) => formText(type).split('\n').map((l) => l.trim()).filter(Boolean).map(parseQuestion)

/** Build the form each kind of request asks: drag questions into order, choose the answer type, mark what is required, and see it as the requester will. */
export function FormBuilderPage() {
  const { user } = useAuth()
  const forms = useRows('requestForms')
  const [type, setType] = useState('Purchase Order')
  const [qs, setQs] = useState<FormQuestion[]>(() => load('Purchase Order'))
  const [drag, setDrag] = useState<number | null>(null)
  const [msg, setMsg] = useState('')
  const e = getEntity('requestForms'), row = forms.find((x) => x.type === type)
  const canEdit = !!e && !!user && permsFor(e, user.role).includes(row ? 'edit' : 'create')
  const saved = load(type).map(questionLine).join('\n'), now = qs.filter((x) => x.q.trim()).map(questionLine).join('\n'), dirty = saved !== now
  useEffect(() => { setQs(load(type)); setMsg('') }, [type, row?.questions])

  const edit = (i: number, p: Partial<FormQuestion>) => { setQs(qs.map((x, j) => (j === i ? { ...x, ...p } : x))); setMsg('') }
  const move = (from: number, to: number) => { if (to < 0 || to >= qs.length || from === to) return; const n = qs.slice(); const [x] = n.splice(from, 1); n.splice(to, 0, x); setQs(n); setMsg('') }
  const problem = qs.find((x) => !x.q.trim()) ? 'Every question needs words, or remove it' : qs.find((x) => x.kind === 'choice' && x.options.length < 2) ? 'A pick list needs at least two choices' : qs.find((x) => /[\[\]*]/.test(x.q)) ? 'Leave out [ ] and * in the question words' : ''
  const store = () => {
    if (!e || !user || problem) return
    save(e, { ...(row ?? {}), type, questions: now }, user.name, row ? 'updated the form for' : 'built the form for')
    setMsg(`Saved. New ${type} requests ask these ${qs.length} questions.`)
  }

  return (
    <div className="mx-auto max-w-[980px]">
      <PageHeader kicker="Delegation System" title="Build request forms" />
      <div className="mb-4 flex flex-wrap gap-1.5">
        {TYPES.map((t) => <button key={t} onClick={() => setType(t)} className={`border px-3 py-1.5 text-[13px] ${t === type ? 'border-ink bg-ink text-paper' : 'border-line2 text-mute hover:border-ink hover:text-ink'}`}>{t}</button>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <section className="card p-4">
          <p className="kicker mb-1">Questions for {type}</p>
          <p className="mb-3 text-[12.5px] text-mute">Drag a question by its handle to change the order. Title, amount, reason and the bill link are always asked.</p>
          <ol className="space-y-2">
            {qs.map((x, i) => (
              <li key={i} draggable={canEdit} onDragStart={() => setDrag(i)} onDragOver={(ev) => ev.preventDefault()} onDrop={() => { if (drag !== null) move(drag, i); setDrag(null) }} onDragEnd={() => setDrag(null)}
                className={`border border-line p-2.5 ${drag === i ? 'opacity-50' : ''}`}>
                <div className="flex items-center gap-2">
                  <span aria-hidden className="cursor-grab select-none px-1 text-faint" title="Drag to reorder">⋮⋮</span>
                  <input className={input} value={x.q} disabled={!canEdit} onChange={(ev) => edit(i, { q: ev.target.value })} placeholder="e.g. Supplier" aria-label={`Question ${i + 1}`} />
                  <select className="border border-line2 bg-paper p-2 text-[13px]" value={x.kind} disabled={!canEdit} onChange={(ev) => edit(i, { kind: ev.target.value as FormQuestion['kind'] })} aria-label="Answer type">
                    {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </div>
                {x.kind === 'choice' && <input className={`${input} mt-2`} value={x.options.join(' / ')} disabled={!canEdit} onChange={(ev) => edit(i, { options: ev.target.value.split('/').map((o) => o.trim()).filter(Boolean) })} placeholder="Choices, split with / e.g. Low / Medium / High" aria-label="Choices" />}
                <div className="mt-2 flex items-center gap-3 text-[12.5px]">
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={x.required} disabled={!canEdit} onChange={(ev) => edit(i, { required: ev.target.checked })} /> Must be answered</label>
                  {canEdit && <span className="ml-auto flex gap-2 text-mute">
                    <button onClick={() => move(i, i - 1)} disabled={i === 0} className="underline disabled:no-underline disabled:opacity-40">Up</button>
                    <button onClick={() => move(i, i + 1)} disabled={i === qs.length - 1} className="underline disabled:no-underline disabled:opacity-40">Down</button>
                    <button onClick={() => { setQs(qs.filter((_, j) => j !== i)); setMsg('') }} className="underline">Remove</button>
                  </span>}
                </div>
              </li>
            ))}
          </ol>
          {canEdit && <button onClick={() => setQs([...qs, { q: '', required: false, kind: 'text', options: [] }])} className="mt-3 w-full border border-dashed border-line2 py-2 text-[13px] text-mute hover:border-ink hover:text-ink">Add a question</button>}
          {!canEdit && <p className="mt-3 text-[12.5px] text-mute">Only the owner can change forms. Use Viewing as at the top to switch roles.</p>}
          {problem && dirty && <p role="alert" className="mt-3 text-[13px]" style={{ color: 'var(--bad, #b42318)' }}>{problem}</p>}
          {msg && <p className="mt-3 text-[13px]">{msg}</p>}
          {canEdit && <div className="mt-3 flex gap-2"><Button variant="primary" onClick={store} disabled={!dirty || !!problem}>Save form</Button>{dirty && <Button variant="ghost" onClick={() => setQs(load(type))}>Undo changes</Button>}</div>}
        </section>
        <section className="card p-4">
          <p className="kicker mb-3">What the requester sees</p>
          <div className="space-y-3">
            {qs.filter((x) => x.q.trim()).map((x, i) => (
              <label key={i} className="block"><span className="mb-1 block text-[13px] font-medium">{x.q}{x.required ? <span className="text-mute"> *</span> : null}</span>
                {x.kind === 'choice' ? <select className={input} disabled><option>Pick one</option>{x.options.map((o) => <option key={o}>{o}</option>)}</select>
                  : <input className={input} disabled type={x.kind === 'date' ? 'date' : 'text'} inputMode={x.kind === 'number' ? 'numeric' : undefined} placeholder={x.kind === 'number' ? '0' : ''} />}
              </label>
            ))}
            {!qs.some((x) => x.q.trim()) && <p className="text-[13px] text-mute">No extra questions. Requests ask only the title, amount, reason and link.</p>}
          </div>
          <p className="mt-4 border-t border-line pt-3 text-[12.5px] text-mute">Requests already raised keep the answers they were sent with. <Link to="/m/delegation/p/raise" className="underline">Raise a request</Link></p>
        </section>
      </div>
    </div>
  )
}

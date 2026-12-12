// Message templates: ready-made WhatsApp and email messages for each stage, filled in from the deal.
// Sending opens WhatsApp or the mail app with the text ready, and logs the touch on the deal.
import { useState } from 'react'
import { useRows, getRows, refLabel, Link, Modal, Button, C, money, todayISO, waLink, SELLER } from '@tb/core'
import type { Entity } from '@tb/core'
import { f } from './h'
import { STAGES } from './sales-playbook'
import { useSales, dealLines, firstName, type R } from './sales-ui'

export const PLACEHOLDERS = ['{contact}', '{company}', '{me}', '{seller}', '{value}', '{products}', '{quote}']

export const salesTemplates: Entity = {
  key: 'salesTemplates', label: 'Message template', plural: 'Message templates', icon: 'inbox',
  description: 'Ready-made WhatsApp and email messages. The deal panel suggests the ones for its stage and fills in the names, products and amounts.',
  titleField: 'name', subtitleField: 'channel', defaultSort: { key: 'name', dir: 'asc' },
  perms: { owner: ['view', 'create', 'edit', 'delete'], manager: ['view', 'create', 'edit', 'delete'], staff: ['view', 'create', 'edit'], viewer: ['view'] },
  fields: [
    f.text('name', 'Name', { required: true }),
    f.sel('channel', 'Send by', ['WhatsApp', 'Email'], { required: true, filter: true }),
    f.sel('stage', 'Suggest at stage', ['Any stage', ...STAGES], { hint: 'The deal panel lists templates for the deal\'s stage first' }),
    f.text('subject', 'Email subject', { hideInTable: true, hint: 'Only used for email' }),
    f.area('body', 'Message', { required: true, hint: `You can use ${PLACEHOLDERS.join(' ')}` }),
    f.calc('used', 'Times used'),
  ],
  seed: () => [
    { name: 'First hello', channel: 'WhatsApp', stage: 'New', body: 'Hello {contact}, this is {me} from {seller}. Thank you for your enquiry. Could you share what you need and by when, so I can send the right options?', used: 14 },
    { name: 'Sample on its way', channel: 'WhatsApp', stage: 'Sample sent', body: 'Hello {contact}, your sample has been sent. Please check it when it arrives and tell me what you think. Happy to answer any questions. {me}, {seller}', used: 6 },
    { name: 'Proposal follow-up', channel: 'Email', stage: 'Proposal', subject: 'Our proposal for {company}', body: 'Hello {contact},\n\nFollowing up on our proposal{quote} for {products}, worth {value}. Do you have any questions, or anything you would like changed before you decide?\n\nRegards,\n{me}\n{seller}', used: 9 },
    { name: 'Price discussion', channel: 'WhatsApp', stage: 'Negotiation', body: 'Hello {contact}, thank you for your time today. As discussed, the total for {products} comes to {value}. Shall I go ahead and book the order?', used: 11 },
    { name: 'Trial order confirmed', channel: 'WhatsApp', stage: 'Trial order', body: 'Hello {contact}, your trial order is confirmed. Once it is delivered, let us agree a date for your regular orders. {me}, {seller}', used: 3 },
    { name: 'Thank you for the order', channel: 'Email', stage: 'Won', subject: 'Thank you, {company}', body: 'Hello {contact},\n\nThank you for your order. I will keep you updated on dispatch and delivery. Please reach out to me directly for anything you need.\n\nRegards,\n{me}\n{seller}', used: 8 },
    { name: 'Checking in', channel: 'WhatsApp', stage: 'Any stage', body: 'Hello {contact}, just checking in. Is there anything I can help with on your side? {me}, {seller}', used: 21 },
  ],
}

/** Fill a template's placeholders from the deal. */
export function fillTemplate(text: string, l: R, quotes: R[] = getRows('quotations')) {
  const items = dealLines(l).map((x) => x.item)
  const q = quotes.filter((x) => l.id && x.deal === l.id).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0]
  const map: Record<string, string> = {
    contact: l.contact || 'Sir/Madam', company: l.name ?? '', me: refLabel('employees', l.owner) || 'our team', seller: SELLER.name,
    value: +l.value ? money(+l.value) : 'the amount we discussed',
    products: items.length ? (items.length > 2 ? `${items.slice(0, 2).join(', ')} and ${items.length - 2} more` : items.join(' and ')) : 'your requirement',
    quote: q?.number ? ` (quotation ${q.number})` : '',
  }
  return String(text ?? '').replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m))
}
export const mailLink = (to: string, subject: string, body: string) => `mailto:${String(to).replace(/[\s?&#]/g, '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
/** Templates for this deal, the ones for its stage first. */
export const templatesFor = (l: R, ts: R[]) => [...ts].sort((a, b) => (b.stage === l.stage ? 1 : 0) - (a.stage === l.stage ? 1 : 0) || (+b.used || 0) - (+a.used || 0))

export function MessageModal({ lead, onClose, onDone }: { lead: R; onClose: () => void; onDone: (msg: string) => void }) {
  const ts = useRows('salesTemplates'), qs = useRows('quotations')
  const { can, put } = useSales()
  const list = templatesFor(lead, ts).filter((t) => t.channel === 'WhatsApp' ? !!lead.phone : !!lead.email)
  const first = list[0]
  const [tid, setTid] = useState<string>(first?.id ?? '')
  const [via, setVia] = useState<'WhatsApp' | 'Email'>(first?.channel ?? (lead.phone ? 'WhatsApp' : 'Email'))
  const [subject, setSubject] = useState(first ? fillTemplate(first.subject ?? '', lead, qs) : '')
  const [body, setBody] = useState(first ? fillTemplate(first.body, lead, qs) : '')
  const pick = (id: string) => {
    setTid(id); const t = ts.find((x) => x.id === id)
    if (t) { setVia(t.channel); setSubject(fillTemplate(t.subject ?? '', lead, qs)); setBody(fillTemplate(t.body, lead, qs)) }
  }
  const left = Array.from(new Set(`${subject} ${body}`.match(/\{\w+\}/g) ?? []))
  const href = via === 'WhatsApp' ? waLink(lead.phone, body) : mailLink(lead.email ?? '', subject, body)
  const sent = () => {
    const today = todayISO(), t = ts.find((x) => x.id === tid)
    put('followUps', { title: `${via} sent${t ? `: ${t.name}` : ''}`, lead: lead.id, type: via, dueDate: today, assignee: lead.owner, status: 'Done', doneOn: today })
    put('leads', { ...lead, lastActivity: today })
    if (t) put('salesTemplates', { ...t, used: (+t.used || 0) + 1 })
    onDone(`${via} opened for ${lead.contact || lead.name} and logged on the deal`)
    onClose()
  }
  const ways = (['WhatsApp', 'Email'] as const).filter((w) => (w === 'WhatsApp' ? lead.phone : lead.email))
  return (
    <Modal open onClose={onClose} title={`Message ${lead.contact || lead.name}`}
      footer={<>
        <Button onClick={onClose}>Cancel</Button>
        <a className={`btn btn-primary ${body.trim() ? '' : 'pointer-events-none opacity-50'}`} href={href} target="_blank" rel="noreferrer" onClick={sent}>Open in {via === 'WhatsApp' ? 'WhatsApp' : 'your mail app'}</a>
      </>}>
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="text-[13px]"><span className="kicker">Template</span>
            <select className="input mt-1" value={tid} onChange={(e) => (e.target.value ? pick(e.target.value) : setTid(''))}>
              <option value="">No template, write your own</option>
              {list.map((t) => <option key={t.id} value={t.id}>{t.name}{t.stage === lead.stage ? ' (for this stage)' : ''}</option>)}
            </select>
          </label>
          <label className="text-[13px]"><span className="kicker">Send by</span>
            <select className="input mt-1" value={via} onChange={(e) => setVia(e.target.value as 'WhatsApp' | 'Email')}>
              {ways.map((w) => <option key={w}>{w}</option>)}
            </select>
          </label>
        </div>
        {via === 'Email' && <label className="text-[13px]"><span className="kicker">Subject</span><input className="input mt-1" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>}
        <label className="text-[13px]"><span className="kicker">Message</span><textarea className="input mt-1 min-h-[150px]" value={body} onChange={(e) => setBody(e.target.value)} /></label>
        {left.length > 0 && <p className="text-[12.5px]" style={{ color: C.warn }}>Still to fill in: {left.join(', ')}</p>}
        <p className="text-[12px] text-mute">
          Goes to {via === 'WhatsApp' ? lead.phone : lead.email}. You send it from {via === 'WhatsApp' ? 'WhatsApp' : 'your mail app'}; it is logged on the deal for {firstName(lead.owner)}.
          {can('salesTemplates', 'create') && <> <Link to="/m/sales/e/salesTemplates" className="underline hover:text-accent-ink">Edit templates</Link></>}
        </p>
      </div>
    </Modal>
  )
}

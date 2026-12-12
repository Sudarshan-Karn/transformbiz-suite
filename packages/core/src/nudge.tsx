import { useEffect, useState } from 'react'
import { Check, Copy, Mail, MessageCircle } from 'lucide-react'
import { useAuth } from './auth'
import { Modal } from './ui'
import { cn, SELLER } from './util'
import { CLOUD } from './cloud'

/* Message a customer, supplier or employee about what needs them: an overdue payment, a
   purchase requirement, a task about to slip. Nothing is sent from the app. The button opens
   the user's own WhatsApp (app or WhatsApp Web, through a wa.me click-to-chat link) or their
   mail app, with the message typed in; they check it and press send there. */

export type NudgeKind = 'customer' | 'supplier' | 'employee'

export interface Nudge {
  to: { name?: string; phone?: string; email?: string }
  kind?: NudgeKind
  /** one line on what this is about, shown above the message, e.g. "INV-0012, 14 days overdue" */
  about?: string
  /** email subject */
  subject: string
  /** the middle of the message; the greeting and the sign-off are added for you */
  body: string
}

/* ---------------- numbers, addresses and links ---------------- */

/** A phone number as WhatsApp wants it: country code and number, digits only. Indian 10-digit
    mobiles get 91 in front; a leading 0 or 0091 is dropped. '' when it isn't a usable number. */
export function normPhone(phone?: string): string {
  let d = String(phone ?? '').replace(/\D/g, '')
  if (!d) return ''
  d = d.replace(/^00/, '')
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  if (d.length === 10) return /^[6-9]/.test(d) ? '91' + d : ''
  if (d.startsWith('91')) return d.length === 12 && /^[6-9]/.test(d.slice(2)) ? d : ''
  return d.length >= 11 && d.length <= 15 ? d : ''
}
/** +91 98765 43210 style, for showing a number back to the user. */
export function showPhone(phone?: string): string {
  const d = normPhone(phone)
  return d.startsWith('91') && d.length === 12 ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : d ? `+${d}` : ''
}
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const okEmail = (e?: string) => EMAIL_RE.test(String(e ?? '').trim())

/** The name the business signs its messages with. Set once by an Owner or Manager. */
const BIZ_KEY = 'tb:business-name'
// A buyer's own copy signs messages with the company name from Settings, shared by the whole team.
export function getBusinessName() { if (CLOUD) return SELLER.name; try { return localStorage.getItem(BIZ_KEY) || '' } catch { return '' } }
export function setBusinessName(v: string) { if (CLOUD) return; try { v.trim() ? localStorage.setItem(BIZ_KEY, v.trim()) : localStorage.removeItem(BIZ_KEY) } catch {} }

const firstName = (n?: string) => String(n ?? '').trim().split(/\s+/)[0] || ''

/** Greeting, the message and a sign-off with the sender's name and the business name. */
export function composeNudge(n: Nudge, me?: string, business?: string) {
  const hello = firstName(n.to.name) ? `Hello ${firstName(n.to.name)},` : 'Hello,'
  const sign = [me, business].filter(Boolean).join(', ')
  return `${hello}\n\n${n.body.trim()}${sign ? `\n\nRegards,\n${sign}` : ''}`
}

/* ---------------- the dialog ---------------- */

export type NudgeVia = 'WhatsApp' | 'Email'
type Via = NudgeVia

export function MessageDialog({ nudge, open, onClose, start, onSent }: { nudge: Nudge; open: boolean; onClose: () => void; start?: Via; onSent?: (via: Via, text: string) => void }) {
  const { user } = useAuth()
  const phone = normPhone(nudge.to.phone), email = okEmail(nudge.to.email) ? String(nudge.to.email).trim() : ''
  const canManage = user?.role === 'owner' || user?.role === 'manager'
  const [biz, setBiz] = useState(getBusinessName())
  const [bizDraft, setBizDraft] = useState('')
  const [via, setVia] = useState<Via>('WhatsApp')
  const [subject, setSubject] = useState(nudge.subject)
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!open) return
    setVia(start === 'Email' && email ? 'Email' : start === 'WhatsApp' && phone ? 'WhatsApp' : phone ? 'WhatsApp' : email ? 'Email' : 'WhatsApp')
    setSubject(nudge.subject); setText(composeNudge(nudge, user?.name, getBusinessName())); setCopied(false)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const saveBiz = () => { const v = bizDraft.trim(); if (!v) return; setBusinessName(v); setBiz(v); setText(composeNudge(nudge, user?.name, v)) }
  const ready = via === 'WhatsApp' ? !!phone : !!email
  const href = !ready ? '' : via === 'WhatsApp'
    ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}`
    : `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`
  const who = nudge.to.name || (nudge.kind ? `the ${nudge.kind}` : 'them')
  const missing = !phone && !email
  // Clicks stay inside the dialog, so a dropdown it opened from (the alerts bell) doesn't close and take the link with it.
  return (
    <div onClick={(e) => e.stopPropagation()} className="contents">
    <Modal open={open} onClose={onClose} title={`Message ${who}`}
      footer={<>
        <button className="btn btn-ghost" onClick={() => { navigator.clipboard?.writeText(via === 'Email' ? `${subject}\n\n${text}` : text); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy'}</button>
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <a className={cn('btn btn-primary', (!ready || !text.trim()) && 'pointer-events-none opacity-50')} aria-disabled={!ready || !text.trim()} href={href || undefined} target={via === 'WhatsApp' ? '_blank' : undefined} rel="noreferrer"
          onClick={() => { if (ready && text.trim()) { onSent?.(via, text); setTimeout(onClose, 200) } }}>
          {via === 'WhatsApp' ? <MessageCircle size={15} /> : <Mail size={15} />}{via === 'WhatsApp' ? 'Open WhatsApp' : 'Open mail app'}
        </a>
      </>}>
      <div className="space-y-3 text-ink">
        {nudge.about && <p className="text-[13px] text-mute">{nudge.about}</p>}
        <div className="flex gap-1.5" role="radiogroup" aria-label="Send by">
          {(['WhatsApp', 'Email'] as Via[]).map((v) => {
            const has = v === 'WhatsApp' ? !!phone : !!email
            return (
              <button key={v} role="radio" aria-checked={via === v} disabled={!has} onClick={() => setVia(v)}
                className={cn('flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-[13px] font-semibold transition', via === v ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line2 text-mute hover:text-ink', !has && 'cursor-not-allowed opacity-45')}>
                {v === 'WhatsApp' ? <MessageCircle size={14} /> : <Mail size={14} />}{v}
              </button>
            )
          })}
        </div>
        <p className="text-[12px] text-mute">
          {missing ? <>No mobile number or email is saved for {who}. Add one to their record, or copy the message and send it yourself.</>
            : via === 'WhatsApp' ? (phone ? <>To {showPhone(nudge.to.phone)}{!email && ' · no email saved'}</> : <>No WhatsApp number saved for {who}.</>)
              : email ? <>To {email}{!phone && ' · no mobile number saved'}</> : <>No email saved for {who}.</>}
        </p>
        {via === 'Email' && (
          <label className="block"><span className="text-[12.5px] font-semibold">Subject</span>
            <input className="input mt-1" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
        )}
        <label className="block"><span className="text-[12.5px] font-semibold">Message</span>
          <textarea className="input mt-1 min-h-[150px] leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} /></label>
        {!biz && canManage && (
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); saveBiz() }}>
            <label className="block flex-1"><span className="text-[12.5px] font-semibold">Your business name, to sign messages</span>
              <input className="input mt-1" placeholder="e.g. Sharma Traders" value={bizDraft} onChange={(e) => setBizDraft(e.target.value)} /></label>
            <button className="btn btn-ghost" disabled={!bizDraft.trim()}>Save</button>
          </form>
        )}
        <p className="text-[11.5px] text-faint">{via === 'WhatsApp' ? 'Opens your own WhatsApp, on your phone or WhatsApp Web,' : 'Opens your own mail app'} with this message typed in. Nothing goes out until you press send there.</p>
      </div>
    </Modal>
    </div>
  )
}

/** A button that opens the message dialog. `compact` is an icon-only button for lists and alert rows. */
export function MessageButton({ nudge, label, compact, className, onSent }: { nudge: Nudge | null | undefined; label?: string; compact?: boolean; className?: string; onSent?: (via: Via, text: string) => void }) {
  const [open, setOpen] = useState(false)
  if (!nudge) return null
  const who = nudge.to.name || nudge.kind || 'them'
  return (
    <>
      {compact
        ? <button className={cn('rounded p-1 text-faint hover:bg-paper hover:text-ink', className)} title={`WhatsApp or email ${who}`} aria-label={`Message ${who}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true) }}><MessageCircle size={14} /></button>
        : <button className={cn('btn btn-ghost', className)} onClick={(e) => { e.stopPropagation(); setOpen(true) }}><MessageCircle size={15} />{label ?? `Message ${firstName(nudge.to.name) || nudge.kind || ''}`.trim()}</button>}
      {open && <MessageDialog nudge={nudge} open onClose={() => setOpen(false)} onSent={onSent} />}
    </>
  )
}

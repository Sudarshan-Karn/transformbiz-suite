import { useMemo, useState } from 'react'
import { Copy, Mail, MessageCircle, QrCode, Check } from 'lucide-react'
import { qrMatrix, qrPath } from './qr'
import { money, SELLER } from './util'
import { useAuth } from './auth'
import { normPhone } from './nudge'
import { getSetting, setSetting } from './db'

/* UPI, WhatsApp and email links. Nothing is sent from the app: each link opens the
   customer's UPI app, or the user's own WhatsApp or mail app, with everything filled in. */

export const UPI_PLACEHOLDER = 'your-upi-id@bank'
export const UPI_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/
/** The business's own UPI ID, kept with the company's other settings (shared by the whole team). */
export function getBusinessUpi() { return getSetting<{ vpa?: string }>('upi')?.vpa || '' }
export function setBusinessUpi(v: string, by?: string) { setSetting('upi', { vpa: v.trim() }, by, 'Business UPI ID') }

/** NPCI UPI deep link: opens any UPI app with payee, amount and note filled in. */
export function upiLink({ vpa, name, amount, note, ref }: { vpa: string; name?: string; amount: number; note?: string; ref?: string }) {
  const p = new URLSearchParams()
  p.set('pa', vpa); p.set('pn', name ?? SELLER.name)
  p.set('am', (Math.round(amount * 100) / 100).toFixed(2)); p.set('cu', 'INR')
  if (note) p.set('tn', note.slice(0, 80))
  if (ref) p.set('tr', ref.slice(0, 35))
  return `upi://pay?${p.toString().replace(/\+/g, '%20')}`
}

/** WhatsApp click-to-chat with the message typed in; the user presses send in their own WhatsApp. */
export function waLink(phone: string | undefined, text: string) {
  // No usable number: wa.me without one lets the user pick the chat in WhatsApp.
  return `https://wa.me/${normPhone(phone)}?text=${encodeURIComponent(text)}`
}
export function mailLink(email: string | undefined, subject: string, body: string) {
  return `mailto:${encodeURIComponent(email ?? '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export function QR({ text, size = 168, label }: { text: string; size?: number; label?: string }) {
  const m = useMemo(() => { try { return qrMatrix(text) } catch { return null } }, [text])
  if (!m) return null
  const n = m.length + 8
  return (
    <svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} role="img" aria-label={label ?? 'QR code'} shapeRendering="crispEdges" className="rounded-md bg-white">
      <rect width={n} height={n} fill="#fff" />
      <path d={qrPath(m)} fill="#101828" />
    </svg>
  )
}

/** What a record needs to be collected by UPI and chased on WhatsApp or email. */
export interface Collectable {
  amount: number
  /** short payment note, e.g. "Invoice INV-0012" */
  note: string
  /** transaction reference, e.g. the invoice number */
  ref: string
  to?: { name?: string; phone?: string; email?: string }
  subject: string
  /** the message text; `upi` is the business UPI ID, or '' when none is set (upi:// links don't open from chat apps, so give the ID) */
  message: (upi: string) => string
}

/** UPI QR and link, plus WhatsApp and email buttons, for one record. Lives in the record drawer. */
export function CollectPanel({ c }: { c: Collectable }) {
  const { user } = useAuth()
  const [vpa, setVpa] = useState(getBusinessUpi())
  const [draft, setDraft] = useState('')
  const [copied, setCopied] = useState(false)
  const ready = UPI_RE.test(vpa)
  const link = ready ? upiLink({ vpa, amount: c.amount, note: c.note, ref: c.ref }) : ''
  const text = c.message(ready ? vpa : '')
  const isOwner = user?.role === 'owner' || user?.role === 'manager'
  return (
    <div className="mt-8 border-t border-line pt-5">
      <p className="kicker mb-3 flex items-center gap-1.5"><QrCode size={13} />Collect {money(c.amount)}</p>
      <div className="flex flex-wrap items-start gap-5">
        {ready
          ? <div className="rounded-lg border border-line p-1.5"><QR text={link} size={150} label={`UPI QR for ${money(c.amount)}`} /></div>
          : <div className="grid h-[162px] w-[162px] place-items-center rounded-lg border border-dashed border-line2 p-3 text-center text-[12px] text-mute">Add your business UPI ID to show a scan-to-pay QR here</div>}
        <div className="min-w-[200px] flex-1 space-y-2.5">
          {ready ? (
            <>
              <p className="text-[12.5px] text-mute">Any UPI app opens with <b className="text-ink">{vpa}</b> and {money(c.amount)} filled in.</p>
              <button className="btn btn-ghost w-full justify-center" onClick={() => { navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy UPI payment link'}</button>
            </>
          ) : isOwner ? (
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (UPI_RE.test(draft)) { setBusinessUpi(draft); setVpa(draft.trim()) } }}>
              <label className="block text-[12.5px] font-semibold" htmlFor="upi-id">Business UPI ID</label>
              <input id="upi-id" className="input" placeholder="yourname@okhdfcbank" value={draft} onChange={(e) => setDraft(e.target.value)} />
              {draft && !UPI_RE.test(draft) && <p className="text-[12px] text-red-700">A UPI ID looks like name@bank.</p>}
              <button className="btn btn-ghost" disabled={!UPI_RE.test(draft)}>Save UPI ID</button>
            </form>
          ) : <p className="text-[12.5px] text-mute">An Owner or Manager can add the business UPI ID in Settings.</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            <a className="btn btn-primary" href={waLink(c.to?.phone, text)} target="_blank" rel="noreferrer"><MessageCircle size={15} />WhatsApp</a>
            <a className="btn btn-ghost" href={mailLink(c.to?.email, c.subject, text)}><Mail size={15} />Email</a>
          </div>
          <p className="text-[11.5px] text-faint">Opens your own WhatsApp or mail app with the message ready{c.to?.name ? ` for ${c.to.name}` : ''}. You check it and press send.</p>
        </div>
      </div>
    </div>
  )
}

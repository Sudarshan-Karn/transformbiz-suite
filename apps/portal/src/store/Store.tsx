import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Copy, Mail, ShoppingCart, Smartphone, Trash2 } from 'lucide-react'
import { ALL_MODULES } from '@tb/modules'
import { Logo, themeStyle } from '@tb/core/src/Login'
import { QR, upiLink, mailLink } from '@tb/core/src/paylink'
import pricing from '../pricing.json'
import cfg from './store.json'

/* The buy page (/store). A buyer picks modules or the 360° CRM, enters their details, pays the
   exact total to the UPI ID in store.json, then types the UPI reference (UTR). The order goes to
   /api/store-order, which emails a setup email to the buyer and a notice to the owner.
   A UPI QR can't report back, so every order shows "payment to be confirmed" until the owner
   matches the UTR in his UPI app. */

const env = import.meta.env
const OWNER_EMAIL = ((env.VITE_STORE_OWNER_EMAIL as string) || '').trim()
const CONSULT = 'https://www.transformbiz.co.in/contact-us/'
const KEY = 'tb:store'

const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)

type Plan = { name: string; for: string; setup: number | null; monthly: number | null; featured?: boolean; includes: string[] }
type Product = { id: string; name: string; blurb: string; price: number; monthly: number | null; accent: string; points: string[]; bundle?: boolean }
type Buyer = { name: string; business: string; email: string; phone: string; gstin: string; notes: string }
type Result = { ok: boolean; configured?: boolean; emailed?: { buyer: boolean; owner: boolean }; error?: string }
type Saved = { cart: string[]; step: Step; buyer: Buyer; ref: string; utr: string; result?: Result; total?: number }
type Step = 'shop' | 'details' | 'pay' | 'done'

const MOD_PRICE = pricing.modulePrices as Record<string, number>
const CRM = (pricing.plans as Plan[]).find((p) => p.featured)
/** The modules the 360° CRM package covers. Checklist and Delegation are bought on their own. */
const PACKAGE = new Set((pricing as { package?: string[] }).package ?? [])
const SUPPORT = cfg.support

const PRODUCTS: Product[] = [
  ...(CRM && CRM.setup != null ? [{ id: 'crm', name: '360° CRM package', blurb: CRM.for, price: CRM.setup, monthly: CRM.monthly, accent: '#4338ca', points: CRM.includes, bundle: true }] : []),
  ...(typeof MOD_PRICE.crm360 === 'number' ? [{ id: 'crm360', name: '360° CRM on its own', blurb: 'Customers, contacts, follow-ups and one view of each customer. Add modules later and they join the same records.', price: MOD_PRICE.crm360, monthly: null, accent: '#4338ca', points: ['Every customer, contact and follow-up in one place', 'One login, one set of roles, one audit trail', 'Modules you add later connect to the same records'] }] : []),
  ...ALL_MODULES.filter((m) => typeof MOD_PRICE[m.id] === 'number').map((m) => ({ id: m.id, name: m.name, blurb: m.tagline, price: MOD_PRICE[m.id], monthly: null, accent: m.accent, points: m.features.slice(0, 3) })),
]
const BY_ID = Object.fromEntries(PRODUCTS.map((p) => [p.id, p])) as Record<string, Product>
const GST = Number(cfg.gstPercent) || 0

const EMPTY: Buyer = { name: '', business: '', email: '', phone: '', gstin: '', notes: '' }
function newRef() {
  const d = new Date(), a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = new Uint32Array(5)
  crypto.getRandomValues(r)
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  return `TB-${ymd}-${Array.from(r, (x) => a[x % a.length]).join('')}`
}
function load(): Saved {
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Array.isArray(s.cart)) return { ...s, buyer: { ...EMPTY, ...s.buyer } } } catch {}
  return { cart: [], step: 'shop', buyer: EMPTY, ref: '', utr: '' }
}
/** The 360° CRM package includes six modules, so it replaces those in the cart. Checklist and Delegation stay. */
const normalise = (ids: string[]) => { const l = [...new Set(ids)].filter((id) => BY_ID[id]); return l.includes('crm') ? l.filter((id) => id === 'crm' || !PACKAGE.has(id)) : l }

function totals(cart: string[]) {
  const items = cart.map((id) => BY_ID[id]).filter(Boolean)
  const subtotal = items.reduce((s, x) => s + x.price, 0)
  const gst = Math.round((subtotal * GST) / 100)
  return { items, subtotal, gst, total: subtotal + gst }
}

function CopyBtn({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return <button type="button" onClick={() => { navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }, () => {}) }} className="inline-flex items-center gap-1 text-[12.5px] text-mute hover:text-ink" aria-label={`Copy ${label}`}>{done ? <Check size={13} /> : <Copy size={13} />}{done ? 'Copied' : 'Copy'}</button>
}

const STEPS: [Step, string][] = [['shop', 'Choose'], ['details', 'Your details'], ['pay', 'Pay by UPI'], ['done', 'Order placed']]

export function Store() {
  const [s, setS] = useState<Saved>(load)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<Saved>) => setS((x) => ({ ...x, ...p }))
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch {} }, [s])
  useEffect(() => { window.scrollTo(0, 0) }, [s.step])
  // /store?add=inventory puts that product in the cart (links from the pricing section).
  useEffect(() => {
    const add = new URLSearchParams(location.search).get('add')
    if (add && BY_ID[add]) setS((x) => x.step === 'done' ? x : { ...x, cart: normalise([...x.cart, add]), step: 'shop' })
    if (add) history.replaceState(null, '', '/store')
  }, [])

  const t = useMemo(() => totals(s.cart), [s.cart])
  const locked = s.step === 'pay' || s.step === 'done'
  const shownTotal = s.step === 'done' && s.total != null ? s.total : t.total
  const toggle = (id: string) => set({ cart: s.cart.includes(id) ? s.cart.filter((x) => x !== id) : normalise([...s.cart, id]) })

  const b = s.buyer
  const detailsOk = b.name.trim().length > 1 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(b.email.trim()) && /^(\+?91[\s-]?)?[6-9]\d{9}$/.test(b.phone.replace(/[\s-]/g, ''))
  const utr = s.utr.replace(/\s/g, '')
  const utrOk = /^[A-Za-z0-9]{10,22}$/.test(utr)
  const note = `${cfg.brand} ${s.ref}`
  const link = s.ref ? upiLink({ vpa: cfg.upiId, name: cfg.payeeName, amount: t.total, note }) : ''

  async function place(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!utrOk || busy) return
    const hp = (new FormData(e.currentTarget).get('website') as string) || ''
    setBusy(true); setErr('')
    let result: Result = { ok: true, emailed: { buyer: false, owner: false } }
    try {
      const r = await fetch('/api/store-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: s.ref, items: s.cart, buyer: b, utr, total: t.total, website: hp }) })
      const data = await r.json().catch(() => null)
      if (r.status === 400 || r.status === 429) { setErr(data?.error || 'Please check your details and the UPI reference.'); setBusy(false); return }
      if (r.ok && data?.ok) result = data
    } catch { /* no order service (e.g. local preview): the buyer still gets the steps on screen */ }
    setBusy(false)
    set({ step: 'done', result, total: t.total })
  }

  const ownerMail = mailLink(OWNER_EMAIL, `Order ${s.ref}: ${inr(shownTotal)} paid by UPI`, [
    `Order ${s.ref}`, ...t.items.map((x) => `- ${x.name}: ${inr(x.price)}`), GST ? `GST ${GST}%: ${inr(t.gst)}` : '', `Total paid by UPI: ${inr(shownTotal)}`, `UPI reference: ${utr}`, '',
    `Name: ${b.name}`, b.business && `Business: ${b.business}`, `Email: ${b.email}`, `Phone: ${b.phone}`, b.gstin && `GSTIN: ${b.gstin}`, b.notes && `Notes: ${b.notes}`,
  ].filter(Boolean).join('\n'))

  const summary = (
    <aside className="lg:sticky lg:top-6 lg:self-start">
      <div className="border border-line2 bg-surface p-5">
        <p className="kicker mb-3 flex items-center gap-1.5"><ShoppingCart size={13} />Your order</p>
        {t.items.length === 0
          ? <p className="text-[14px] text-mute">Nothing in your cart yet. Pick the 360° CRM or any module.</p>
          : <ul className="divide-y divide-line border-y border-line text-[14px]">
              {t.items.map((x) => (
                <li key={x.id} className="flex items-start justify-between gap-3 py-2.5">
                  <span className="flex min-w-0 items-start gap-2"><i className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: x.accent }} /><span>{x.name}{x.monthly ? <span className="block text-[12px] text-mute">+ {inr(x.monthly)} a month, billed separately</span> : null}</span></span>
                  <span className="flex shrink-0 items-center gap-2"><span className="mono font-medium">{inr(x.price)}</span>{!locked && <button onClick={() => toggle(x.id)} className="text-faint hover:text-ink" aria-label={`Remove ${x.name}`}><Trash2 size={14} /></button>}</span>
                </li>
              ))}
            </ul>}
        {t.items.length > 0 && <div className="mt-3 space-y-1 text-[14px]">
          {GST > 0 && <><p className="flex justify-between text-mute"><span>Subtotal</span><span className="mono">{inr(t.subtotal)}</span></p><p className="flex justify-between text-mute"><span>GST {GST}%</span><span className="mono">{inr(t.gst)}</span></p></>}
          <p className="flex items-baseline justify-between pt-1"><span className="font-semibold">Total to pay</span><span className="display mono text-[26px] font-semibold">{inr(shownTotal)}</span></p>
          <p className="text-[12px] text-faint">One-time payment by UPI.{GST ? '' : ' GST is not added at checkout.'}</p>
        </div>}
        {s.step === 'shop' && <button disabled={!t.items.length} onClick={() => set({ step: 'details' })} className="btn btn-primary mt-4 w-full justify-center !py-2.5">Checkout<ArrowRight size={15} /></button>}
      </div>
      <div className="mt-4 border border-line2 bg-surface p-5">
        <p className="kicker mb-2">What you get</p>
        <ul className="space-y-1.5 text-[13.5px] leading-snug">{cfg.included.map((x) => <li key={x} className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-[#16803c]" />{x}</li>)}</ul>
      </div>
    </aside>
  )

  return (
    <div className="min-h-full bg-paper text-ink">
      <header className="mx-auto flex max-w-[1240px] items-center justify-between px-6 py-5">
        <a href="/" aria-label="TransformBiz home"><Logo /></a>
        <nav className="flex items-center gap-5 text-[14px]">
          <a href="/" className="hidden text-mute hover:text-ink sm:inline">Try the demos</a>
          <a href={CONSULT} target="_blank" rel="noreferrer" className="text-mute hover:text-ink">Talk to us first</a>
        </nav>
      </header>

      <main className="mx-auto max-w-[1240px] px-6 pb-20 pt-4">
        <ol className="mb-8 flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
          {STEPS.map(([k, label], i) => {
            const at = STEPS.findIndex(([x]) => x === s.step)
            return <li key={k} className={`flex items-center gap-2 ${i === at ? 'font-semibold text-ink' : i < at ? 'text-mute' : 'text-faint'}`}><span className={`grid h-5 w-5 place-items-center rounded-full text-[11px] ${i <= at ? 'bg-ink text-paper' : 'border border-line2'}`}>{i < at ? <Check size={11} /> : i + 1}</span>{label}</li>
          })}
        </ol>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0">
            {s.step === 'shop' && <>
              <p className="kicker mb-3">Buy the software</p>
              <h1 className="display max-w-[760px] text-[34px] font-medium leading-tight sm:text-[44px]">Runs in your own Google Cloud. Your data stays yours.</h1>
              <p className="mt-4 max-w-[640px] text-[16px] leading-relaxed text-mute">Pick the 360° CRM package or just the modules you need. Pay once by UPI and we email your license key and setup steps. Your records live in your own Google Cloud; the software stays licensed to your business.</p>
              <div className="mt-8 grid gap-4 sm:grid-cols-2">
                {PRODUCTS.map((p) => {
                  const inCart = s.cart.includes(p.id), covered = !p.bundle && PACKAGE.has(p.id) && s.cart.includes('crm')
                  return (
                    <div key={p.id} style={themeStyle(p.accent)} className={`flex flex-col border bg-surface p-5 ${p.bundle ? 'border-2 border-ink sm:col-span-2' : 'border-line2'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div><p className="display text-[20px] font-semibold leading-snug">{p.name}</p>{p.bundle && <p className="kicker mt-1" style={{ color: p.accent }}>Seven tools, one set of records</p>}</div>
                        <div className="shrink-0 text-right"><p className="display mono text-[22px] font-semibold leading-none">{inr(p.price)}</p><p className="mt-1 text-[12px] text-mute">{p.monthly ? `+ ${inr(p.monthly)} a month` : 'one-time'}</p></div>
                      </div>
                      <p className="mt-2 text-[13.5px] leading-relaxed text-mute">{p.blurb}</p>
                      <ul className={`mt-3 flex-1 text-[13px] ${p.bundle ? 'grid gap-x-6 gap-y-1 sm:grid-cols-2' : 'space-y-1'}`}>{p.points.map((x) => <li key={x} className="flex gap-2"><span style={{ color: p.accent }}>—</span>{x}</li>)}</ul>
                      {covered
                        ? <p className="mt-4 text-[13px] text-mute">Included in the 360° CRM package in your cart</p>
                        : <button onClick={() => toggle(p.id)} className={`btn mt-4 justify-center !py-2 ${inCart ? 'btn-ghost' : 'btn-primary'}`}>{inCart ? <><Check size={15} />In your cart</> : p.bundle && s.cart.some((id) => PACKAGE.has(id)) ? 'Swap my modules for the package' : 'Add to cart'}</button>}
                    </div>
                  )
                })}
              </div>
              <p className="mt-6 text-[13.5px] text-mute">Need steps only your business has? <a href={CONSULT} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">Custom workflows are priced on a free consult.</a></p>
              <p className="mt-2 text-[13.5px] text-mute">Questions before you buy? <a href={`https://wa.me/${SUPPORT.whatsapp}`} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">WhatsApp {SUPPORT.whatsappShown}</a> or email <a href={`mailto:${SUPPORT.email}`} className="underline underline-offset-2 hover:text-ink">{SUPPORT.email}</a>.</p>
            </>}

            {s.step === 'details' && (
              <form onSubmit={(e) => { e.preventDefault(); if (detailsOk) set({ step: 'pay', ref: s.ref || newRef() }) }} className="max-w-[560px]">
                <button type="button" onClick={() => set({ step: 'shop' })} className="mb-4 inline-flex items-center gap-1 text-[13.5px] text-mute hover:text-ink"><ArrowLeft size={14} />Back to products</button>
                <h1 className="display text-[30px] font-semibold leading-tight">Your details</h1>
                <p className="mt-2 text-[14.5px] text-mute">We send your setup email here and use these details on your invoice.</p>
                <div className="mt-6 grid gap-4 sm:grid-cols-2">
                  <label className="block text-[13px] font-medium">Your name *<input className="input mt-1" required autoComplete="name" value={b.name} onChange={(e) => set({ buyer: { ...b, name: e.target.value } })} /></label>
                  <label className="block text-[13px] font-medium">Business name<input className="input mt-1" autoComplete="organization" value={b.business} onChange={(e) => set({ buyer: { ...b, business: e.target.value } })} /></label>
                  <label className="block text-[13px] font-medium">Email *<input className="input mt-1" required type="email" autoComplete="email" value={b.email} onChange={(e) => set({ buyer: { ...b, email: e.target.value } })} /></label>
                  <label className="block text-[13px] font-medium">Mobile number *<input className="input mt-1" required type="tel" inputMode="tel" autoComplete="tel" placeholder="98xxxxxxxx" value={b.phone} onChange={(e) => set({ buyer: { ...b, phone: e.target.value } })} /></label>
                  <label className="block text-[13px] font-medium">GSTIN <span className="font-normal text-faint">(optional)</span><input className="input mt-1 uppercase" maxLength={15} value={b.gstin} onChange={(e) => set({ buyer: { ...b, gstin: e.target.value } })} /></label>
                  <label className="block text-[13px] font-medium sm:col-span-2">Anything we should know? <span className="font-normal text-faint">(optional)</span><textarea className="input mt-1" rows={3} maxLength={500} placeholder="Team size, the software you use today, a good time to call" value={b.notes} onChange={(e) => set({ buyer: { ...b, notes: e.target.value } })} /></label>
                </div>
                <button disabled={!detailsOk} className="btn btn-primary mt-6 !px-6 !py-2.5">Continue to payment<ArrowRight size={15} /></button>
                {!detailsOk && (b.email || b.phone) ? <p className="mt-2 text-[12.5px] text-faint">Enter your name, a valid email and a 10-digit mobile number.</p> : null}
              </form>
            )}

            {s.step === 'pay' && (
              <form onSubmit={place} className="max-w-[620px]">
                <button type="button" onClick={() => set({ step: 'details' })} className="mb-4 inline-flex items-center gap-1 text-[13.5px] text-mute hover:text-ink"><ArrowLeft size={14} />Change my details</button>
                <h1 className="display text-[30px] font-semibold leading-tight">Pay {inr(t.total)} by UPI</h1>
                <p className="mt-2 text-[14.5px] text-mute">Scan the code with any UPI app: Paytm, PhonePe, Google Pay or BHIM. Check that the payee shows <b className="text-ink">{cfg.payeeName}</b> and the amount is <b className="text-ink">{inr(t.total)}</b>.</p>
                <div className="mt-6 flex flex-wrap items-start gap-6 border border-line2 bg-surface p-5">
                  <div className="rounded-lg border border-line p-2"><QR text={link} size={210} label={`UPI QR to pay ${inr(t.total)}`} /></div>
                  <dl className="min-w-[220px] flex-1 space-y-3 text-[14px]">
                    <div><dt className="kicker">Amount</dt><dd className="flex items-center justify-between gap-3"><span className="display mono text-[24px] font-semibold">{inr(t.total)}</span><CopyBtn text={String(t.total)} label="amount" /></dd></div>
                    <div><dt className="kicker">UPI ID</dt><dd className="flex items-center justify-between gap-3"><span className="mono">{cfg.upiId}</span><CopyBtn text={cfg.upiId} label="UPI ID" /></dd></div>
                    <div><dt className="kicker">Order reference</dt><dd className="flex items-center justify-between gap-3"><span className="mono">{s.ref}</span><CopyBtn text={s.ref} label="order reference" /></dd><p className="mt-0.5 text-[12px] text-faint">It is in the payment note. If you pay to the UPI ID by hand, add it to the note.</p></div>
                    <a href={link} className="btn btn-ghost w-full justify-center sm:hidden"><Smartphone size={15} />Open my UPI app</a>
                  </dl>
                </div>
                <div className="mt-6 border border-line2 bg-surface p-5">
                  <label className="block text-[14px] font-semibold" htmlFor="utr">After paying, enter the UPI reference</label>
                  <p className="mt-1 text-[13px] text-mute">It is the 12-digit number your UPI app shows on the payment receipt, called UPI Ref No., UTR or transaction ID.</p>
                  <input id="utr" className="input mono mt-3 max-w-[320px]" inputMode="numeric" autoComplete="off" placeholder="e.g. 412345678901" value={s.utr} onChange={(e) => set({ utr: e.target.value })} />
                  <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 opacity-0" />
                  {err && <p className="mt-3 text-[13.5px] text-[#c42b2b]">{err}</p>}
                  <button disabled={!utrOk || busy} className="btn btn-primary mt-4 flex !px-6 !py-2.5">{busy ? 'Placing your order…' : <>I've paid, place my order<ArrowRight size={15} /></>}</button>
                  <p className="mt-3 text-[12.5px] leading-snug text-faint">We confirm each payment by hand against this reference, so your order shows as "payment to be confirmed" until we have matched it.</p>
                </div>
              </form>
            )}

            {s.step === 'done' && (
              <div className="max-w-[620px]">
                <span className="tag" style={{ color: '#c2750c' }}><i style={{ background: '#c2750c' }} />Payment to be confirmed</span>
                <h1 className="display mt-3 text-[30px] font-semibold leading-tight">Thank you, {b.name.split(' ')[0] || 'your order is in'}. Order {s.ref} is placed.</h1>
                <p className="mt-3 text-[15px] leading-relaxed text-mute">
                  {s.result?.emailed?.buyer
                    ? <>We have emailed your setup steps to <b className="text-ink">{b.email}</b>. Your access follows as soon as we have matched your payment ({inr(shownTotal)}, UPI reference <span className="mono">{utr}</span>).</>
                    : <>Your access follows as soon as we have matched your payment ({inr(shownTotal)}, UPI reference <span className="mono">{utr}</span>). Keep this page or a screenshot of it until you hear from us.</>}
                </p>
                {!s.result?.emailed?.owner && (
                  <div className="mt-5 border border-line2 bg-surface p-5">
                    <p className="text-[14.5px] font-semibold">One more step: send us your order</p>
                    <p className="mt-1 text-[13.5px] text-mute">Our order system could not reach us just now, so please send your order details, already filled in, from your own email.</p>
                    {OWNER_EMAIL
                      ? <a href={ownerMail} className="btn btn-primary mt-3 inline-flex"><Mail size={15} />Email my order</a>
                      : <a href={CONSULT} target="_blank" rel="noreferrer" className="btn btn-primary mt-3 inline-flex">Send us your order reference<ArrowRight size={15} /></a>}
                  </div>
                )}
                <div className="mt-6 border border-line2 bg-surface p-5">
                  <p className="kicker mb-2">What happens next</p>
                  <ol className="space-y-2 text-[14px] leading-snug">{cfg.nextSteps.map((x, i) => <li key={x} className="flex gap-3"><span className="mono text-faint">{String(i + 1).padStart(2, '0')}</span>{x}</li>)}</ol>
                </div>
                <button onClick={() => { setS({ cart: [], step: 'shop', buyer: b, ref: '', utr: '' }) }} className="btn btn-ghost mt-6">Start a new order</button>
              </div>
            )}
          </div>
          {summary}
        </div>
      </main>
      <footer className="mx-auto flex max-w-[1240px] flex-wrap justify-between gap-3 px-6 py-8 text-[12.5px] text-faint">
        <span>© {new Date().getFullYear()} {cfg.brand} · payments by UPI to {cfg.payeeName}</span>
        <a href={CONSULT} target="_blank" rel="noreferrer" className="hover:text-ink">Questions before you buy? Talk to us</a>
      </footer>
    </div>
  )
}

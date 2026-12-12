import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { ALL_MODULES } from '@tb/modules'
import { themeStyle, Logo } from '@tb/core/src/Login'
import '@tb/core/src/styles.css'
import fallback from './demos.json'
import pricing from './pricing.json'
import stories from './stories.json'
import store from './store/store.json'
import { Store } from './store/Store'

const env = import.meta.env
// A demo button is live only when the module is marked ready in demos.json AND it has a URL
// (set VITE_DEMO_<MODULE> in Vercel, or put the URL in demos.json).
const demos = Object.fromEntries(Object.entries(fallback).map(([k, v]) => {
  const url = ((env[`VITE_DEMO_${k.toUpperCase()}`] as string) || v.url || '').trim()
  return [k, { url, live: v.ready && /^https?:\/\//.test(url) }]
})) as Record<keyof typeof fallback, { url: string; live: boolean }>

const SITE = 'https://www.transformbiz.co.in'
const CONSULT = `${SITE}/contact-us/`

function Demo({ id, label, primary = true }: { id: keyof typeof fallback; label: string; primary?: boolean }) {
  const d = demos[id]
  const cls = `btn ${primary ? 'btn-primary' : 'btn-ghost'} !px-5 !py-2.5`
  return d.live
    ? <a href={d.url} className={cls}>{label}<ArrowRight size={15} /></a>
    : <button disabled className={cls} title="This demo is being finished">{label} — coming soon</button>
}

const ROLES = [
  ['Owner', 'Sees everything, including team, roles and settings.'],
  ['Manager', 'Creates, edits and approves. Cannot delete or change roles.'],
  ['Staff', 'Does the day-to-day entry. Can raise requests, cannot approve them.'],
  ['Viewer', 'Read-only. For your CA, auditor or a partner.'],
]

const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n)
type Plan = { name: string; for: string; setup: number | null; setupMax?: number; unit?: string; monthly: number | null; from?: boolean; featured?: boolean; showModules?: boolean; includes: string[] }
const MOD_PRICE = pricing.modulePrices as Record<string, number>
const PLANS = pricing.plans as Plan[]

const STEPS = [
  ['Free consult', 'We look at how you work today: the Tally or Excel files, the WhatsApp groups, and who approves what.'],
  ['Set up around your process', 'Approval levels, roles, invoice formats and reorder levels are set to match how you already work.'],
  ['Bring your data in', 'Customers, suppliers, items, opening stock and unpaid invoices come in from Tally, Excel or Google Sheets. We check the totals against your books before you switch.'],
  ['Train, then go live', 'Each person practises on your own data in the screens their role uses, then you switch over.'],
]
const SAFETY = [
  ['Each role sees only its part', 'Staff can’t see payroll; a viewer can’t change anything. You decide who is Owner, Manager, Staff or Viewer.'],
  ['Every change is logged', 'Who created, edited or approved what, and when, is kept in the audit trail.'],
  ['Your data is never locked in', 'Every register downloads as a CSV file whenever you want it.'],
  ['Hosting and backups', 'We go through where your data is kept and how it is backed up on the consult, before anything goes live.'],
]

function Browser({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="overflow-hidden border border-line2 bg-surface shadow-[0_30px_60px_-30px_rgba(26,24,18,.35)]">
      <div className="flex items-center gap-1.5 border-b border-line bg-paper2 px-3 py-2"><i className="h-2 w-2 rounded-full bg-line2" /><i className="h-2 w-2 rounded-full bg-line2" /><i className="h-2 w-2 rounded-full bg-line2" /></div>
      <img src={src} alt={alt} className="block w-full" loading="lazy" />
    </div>
  )
}

function App() {
  const [i, setI] = useState(0)
  const mods = ALL_MODULES
  const m = mods[i]
  const id = m.id as keyof typeof fallback
  return (
    <div className="min-h-full bg-paper text-ink">
      <header className="mx-auto flex max-w-[1240px] items-center justify-between px-6 py-5">
        <Logo />
        <nav className="flex items-center gap-6 text-[14px]">
          <a href="#week" className="hidden text-mute hover:text-ink sm:inline">Your week</a>
          <a href="#crm" className="hidden text-mute hover:text-ink sm:inline">360° CRM</a>
          <a href="#live" className="hidden text-mute hover:text-ink md:inline">Going live</a>
          <a href="#pricing" className="hidden text-mute hover:text-ink sm:inline">Pricing</a>
          <a href="/store" className="text-mute hover:text-ink">Buy now</a>
          <a href={CONSULT} target="_blank" rel="noreferrer" className="btn btn-primary">Book a free consult</a>
        </nav>
      </header>

      <section className="mx-auto max-w-[1240px] px-6 pb-16 pt-14 sm:pt-20">
        <p className="kicker mb-5" style={{ color: '#b45309' }}>Built for MSMEs moving off Excel and WhatsApp</p>
        <h1 className="display max-w-[960px] text-[44px] font-medium leading-[1.05] sm:text-[84px]">The business runs on <em className="italic" style={{ color: '#b45309' }}>memory</em>. It shouldn’t have to.</h1>
        <p className="mt-7 max-w-[620px] text-[18px] leading-relaxed text-mute">Approvals stuck on someone’s desk. Payments you chase by phone. Stock you count by eye. Try the tools we build to fix each one — real screens, sample data, and a login for every role on your team.</p>
        <div className="mt-9 flex flex-wrap items-center gap-3">
          <a href="#week" className="btn btn-primary !px-6 !py-3">Find your problem<ArrowRight size={16} /></a>
          <Demo id="crm" label="Open the 360° CRM" primary={false} />
        </div>
      </section>

      <section id="week" className="border-y border-line2 bg-paper2/60">
        <div className="mx-auto max-w-[1240px] px-6 py-16">
          <p className="kicker mb-3">Which of these sounds like your week?</p>
          <div className="grid gap-10 lg:grid-cols-[400px_minmax(0,1fr)]">
            <ol className="border-t border-line2">
              {mods.map((x, k) => (
                <li key={x.id} className="border-b border-line2">
                  <button onClick={() => setI(k)} aria-pressed={k === i} className="group flex w-full items-start gap-4 py-4 text-left">
                    <span className="mono mt-1 w-6 text-[12px]" style={{ color: k === i ? x.accent : '#98a2b3' }}>{String(k + 1).padStart(2, '0')}</span>
                    <span className="min-w-0 flex-1">
                      <span className={`display block text-[20px] leading-snug transition ${k === i ? '' : 'text-mute group-hover:text-ink'}`}>“{x.quote}”</span>
                      {k === i && <span className="kicker mt-2 block" style={{ color: x.accent }}>{x.name}</span>}
                    </span>
                    <i className="mt-2 h-2 w-2 shrink-0 rounded-full transition" style={{ background: k === i ? x.accent : 'transparent', boxShadow: k === i ? 'none' : 'inset 0 0 0 1px #cbd2dd' }} />
                  </button>
                </li>
              ))}
            </ol>

            <div key={m.id} className="fade-in lg:sticky lg:top-6 lg:self-start" style={themeStyle(m.accent)}>
              <Browser src={`${import.meta.env.BASE_URL}shots/${m.id}.jpg`} alt={`${m.name} — ${m.homeLabel} screen`} />
              <div className="mt-7 grid gap-8 sm:grid-cols-[1fr_1fr]">
                <div>
                  <h2 className="display text-[30px] font-semibold leading-tight">{m.name}</h2>
                  <p className="mt-2 text-[15px] leading-relaxed text-mute">{m.tagline}</p>
                  <ul className="mt-4 space-y-1.5 text-[14px]">{m.features.map((f) => <li key={f} className="flex gap-2"><span style={{ color: m.accent }}>—</span>{f}</li>)}</ul>
                </div>
                <div>
                  <div className="grid grid-cols-2 gap-5 border-t-2 border-ink pt-4">
                    {m.proof.map((p) => <div key={p.label}><p className="display text-[34px] font-semibold leading-none" style={{ color: m.accent }}>{p.big}</p><p className="mt-1.5 text-[12.5px] leading-snug text-mute">{p.label}</p></div>)}
                  </div>
                  <p className="mt-2 text-[11.5px] text-faint">Typical results our clients target — not a guarantee.</p>
                  <div className="mt-5 flex flex-wrap items-center gap-3"><Demo id={id} label={`Try the ${m.homeLabel}`} />{MOD_PRICE[m.id] && <a href={`/store?add=${m.id}`} className="text-[13.5px] text-mute hover:text-ink">Buy for <b className="mono text-ink">{inr(MOD_PRICE[m.id])}</b> one-time</a>}</div>
                  <p className="mt-3 text-[12px] leading-snug text-faint">The demo opens for anyone, with no sign-up, and runs on sample data in your browser. Reminder and quote buttons show you the exact message, but nothing is actually sent.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="crm" className="bg-ink text-paper">
        <div className="mx-auto grid max-w-[1240px] items-center gap-12 px-6 py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div>
            <p className="kicker mb-4" style={{ color: '#e8a14a' }}>Or take the package</p>
            <h2 className="display text-[40px] font-medium leading-[1.08] sm:text-[56px]">One set of records. Every module reads from it.</h2>
            <p className="mt-6 max-w-[480px] text-[17px] leading-relaxed text-paper/70">Change a customer once and approvals, invoices, reminders and reports all see it. The 360° CRM package puts Sales, Inventory, Procurement, Payments, KPI tracker and Payroll on a shared foundation, with one login, one set of roles and one audit trail. Checklist and Delegation plug into the same records when you add them.</p>
            <div className="mt-8 flex flex-wrap items-center gap-4"><Demo id="crm" label="Open the 360° CRM" /><a href="#pricing" className="text-[14px] text-paper/70 hover:text-paper"><b className="mono text-paper">{inr(PLANS.find((p) => p.featured)?.setup ?? 0)}</b> + {inr(PLANS.find((p) => p.featured)?.monthly ?? 0)} a month</a></div>
          </div>
          <div><img src={`${import.meta.env.BASE_URL}shots/crm.jpg`} alt="360° CRM command centre" className="w-full border border-paper/15 shadow-2xl" loading="lazy" /></div>
        </div>
      </section>

      <section className="mx-auto max-w-[1240px] px-6 py-20">
        <p className="kicker mb-3">Role control, built in</p>
        <h2 className="display max-w-[760px] text-[34px] font-medium leading-tight sm:text-[44px]">Your accountant shouldn’t see payroll. Your new hire shouldn’t approve their own leave.</h2>
        <div className="mt-10 grid border-t-2 border-ink sm:grid-cols-4">
          {ROLES.map(([r, d], k) => (
            <div key={r} className={`py-5 sm:px-6 ${k ? 'sm:border-l sm:border-line2' : 'sm:pl-0'}`}><p className="display text-[24px] font-semibold">{r}</p><p className="mt-2 text-[14px] leading-snug text-mute">{d}</p></div>
          ))}
        </div>
        <p className="mt-6 text-[14px] text-mute">Every demo has a “Viewing as” switch at the top, so you can try each role in one click.</p>
      </section>

      <section id="live" className="border-t border-line2 bg-paper2/60">
        <div className="mx-auto max-w-[1240px] px-6 py-20">
          <p className="kicker mb-3">How you go live</p>
          <h2 className="display max-w-[760px] text-[34px] font-medium leading-tight sm:text-[44px]">From your spreadsheets to a working system, without retyping a thing.</h2>
          <ol className="mt-10 grid gap-8 border-t-2 border-ink pt-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map(([t, d], k) => (
              <li key={t}><p className="mono text-[12px] text-faint">{String(k + 1).padStart(2, '0')}</p><p className="display mt-1 text-[22px] font-semibold leading-snug">{t}</p><p className="mt-2 text-[14px] leading-relaxed text-mute">{d}</p></li>
            ))}
          </ol>
          <div className="mt-14 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div>
              <p className="display text-[24px] font-semibold">Support</p>
              <p className="mt-2 text-[14px] leading-relaxed text-mute">You talk to the people who set your system up, not a call centre, and there is no monthly support fee.</p>
            </div>
            <div>
              <p className="display text-[24px] font-semibold">Keeping your data safe</p>
              <ul className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2">
                {SAFETY.map(([t, d]) => <li key={t}><p className="text-[14.5px] font-semibold">{t}</p><p className="mt-1 text-[13.5px] leading-relaxed text-mute">{d}</p></li>)}
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-[1240px] px-6 py-20">
        <p className="kicker mb-3">Pricing</p>
        <h2 className="display max-w-[760px] text-[34px] font-medium leading-tight sm:text-[44px]">Start with one module, or take the 360° CRM package.</h2>
        <div className="mt-10 grid gap-5 lg:grid-cols-3">
          {PLANS.map((p) => (
            <div key={p.name} className={`flex flex-col border bg-surface p-6 ${p.featured ? 'border-ink border-2' : 'border-line2'}`}>
              <p className="display text-[24px] font-semibold">{p.name}</p>
              <p className="mt-1 text-[14px] text-mute">{p.for}</p>
              <div className="mt-5 border-t border-line2 pt-4">
                {p.setup == null && p.monthly == null
                  ? <p className="display text-[28px] font-semibold leading-none">Price on consult</p>
                  : <>
                      {p.setup != null && <p>{p.from && <span className="text-[13px] text-mute">From </span>}<span className="display text-[32px] font-semibold leading-none">{inr(p.setup)}{p.setupMax ? <> to {inr(p.setupMax)}</> : null}</span> <span className="text-[13px] text-mute">{p.unit ?? 'one-time setup'}</span></p>}
                      {p.monthly != null && <p className="mt-1"><span className="display text-[22px] font-semibold">{p.setup != null ? '+ ' : ''}{inr(p.monthly)}</span> <span className="text-[13px] text-mute">a month</span></p>}
                      <p className="mt-1 text-[11.5px] text-faint">Excluding GST</p>
                    </>}
              </div>
              {p.showModules && (
                <ul className="mt-4 divide-y divide-line border-y border-line text-[13.5px]">
                  {MOD_PRICE.crm360 ? <li className="flex items-center justify-between gap-3 py-1.5"><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full" style={{ background: '#4338ca' }} />360° CRM on its own</span><span className="mono font-medium">{inr(MOD_PRICE.crm360)}</span></li> : null}
                  {mods.filter((x) => MOD_PRICE[x.id]).map((x) => <li key={x.id} className="flex items-center justify-between gap-3 py-1.5"><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full" style={{ background: x.accent }} />{x.name}</span><span className="mono font-medium">{inr(MOD_PRICE[x.id])}</span></li>)}
                </ul>
              )}
              <ul className="mt-5 flex-1 space-y-1.5 text-[14px]">{p.includes.map((x) => <li key={x} className="flex gap-2"><span className="text-faint">—</span>{x}</li>)}</ul>
              {p.setup != null
                ? <a href={p.featured ? '/store?add=crm' : '/store'} className={`btn ${p.featured ? 'btn-primary' : 'btn-ghost'} mt-6 justify-center !py-2.5`}>Buy now<ArrowRight size={15} /></a>
                : <a href={CONSULT} target="_blank" rel="noreferrer" className="btn btn-ghost mt-6 justify-center !py-2.5">Get a quote<ArrowUpRight size={15} /></a>}
            </div>
          ))}
        </div>
      </section>

      <section id="stories" className="border-t border-line2">
        <div className="mx-auto max-w-[1240px] px-6 py-20">
          <p className="kicker mb-3">Who builds it</p>
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div>
              <p className="display text-[24px] font-semibold">{stories.founder.name}</p>
              <p className="text-[13.5px] text-mute">{stories.founder.role}</p>
              <p className="mt-4 text-[15px] leading-relaxed">{stories.founder.note}</p>
              <p className="mt-4 text-[13.5px] text-mute"><a className="underline underline-offset-2 hover:text-ink" href={`https://wa.me/${store.support.whatsapp}`} target="_blank" rel="noreferrer">WhatsApp {store.support.whatsappShown}</a> · <a className="underline underline-offset-2 hover:text-ink" href={`mailto:${store.support.email}`}>{store.support.email}</a></p>
            </div>
            <div>
              <div className="grid gap-4 sm:grid-cols-3">
                {stories.stories.map((x) => (
                  <div key={x.business} className="flex flex-col border border-line2 bg-surface p-5">
                    {x.sample && <p className="kicker mb-2 text-faint">Sample story</p>}
                    <p className="text-[14.5px] font-semibold leading-snug">{x.business}</p>
                    <p className="mt-1 text-[12.5px] text-mute">{x.modules.join(' + ')}</p>
                    <p className="mt-3 text-[13.5px] leading-relaxed text-mute">{x.before}</p>
                    <p className="mt-2 text-[13.5px] leading-relaxed">{x.after}</p>
                  </div>
                ))}
              </div>
              {stories.stories.some((x) => x.sample) && <p className="mt-3 text-[12.5px] text-faint">Sample stories show what the software is built to do. They are examples, not named clients. Real client stories will replace them.</p>}
            </div>
          </div>
        </div>
      </section>

      <section className="border-t border-line2 bg-paper2/60">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-6 px-6 py-14">
          <h2 className="display max-w-[640px] text-[32px] font-medium leading-tight sm:text-[40px]">Want this running around <em>your</em> business?</h2>
          <a href={CONSULT} target="_blank" rel="noreferrer" className="btn btn-primary !px-6 !py-3">Book a free consult<ArrowUpRight size={16} /></a>
        </div>
      </section>
      <footer className="mx-auto flex max-w-[1240px] flex-wrap justify-between gap-3 px-6 py-8 text-[12.5px] text-faint">
        <span>© {new Date().getFullYear()} TransformBiz · <a className="underline-offset-2 hover:underline" href={SITE} target="_blank" rel="noreferrer">transformbiz.co.in</a></span>
        <span>Support: <a className="underline-offset-2 hover:underline" href={`https://wa.me/${store.support.whatsapp}`} target="_blank" rel="noreferrer">WhatsApp {store.support.whatsappShown}</a> · <a className="underline-offset-2 hover:underline" href={`mailto:${store.support.email}`}>{store.support.email}</a> · Demos use made-up data that resets when you reload.</span>
      </footer>
    </div>
  )
}
// /store is the buy page; every other path shows the showcase.
const isStore = location.pathname.replace(/\/+$/, '') === '/store'
if (isStore) document.title = 'Buy · TransformBiz'
createRoot(document.getElementById('root')!).render(<StrictMode>{isStore ? <Store /> : <App />}</StrictMode>)

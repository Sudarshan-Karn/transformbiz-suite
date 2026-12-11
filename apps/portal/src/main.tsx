import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { ALL_MODULES } from '@tb/modules'
import { themeStyle, Logo } from '@tb/core/src/Login'
import '@tb/core/src/styles.css'
import fallback from './demos.json'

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
                    <span className="mono mt-1 w-6 text-[12px]" style={{ color: k === i ? x.accent : '#a29b8a' }}>{String(k + 1).padStart(2, '0')}</span>
                    <span className="min-w-0 flex-1">
                      <span className={`display block text-[20px] leading-snug transition ${k === i ? '' : 'text-mute group-hover:text-ink'}`}>“{x.quote}”</span>
                      {k === i && <span className="kicker mt-2 block" style={{ color: x.accent }}>{x.name}</span>}
                    </span>
                    <i className="mt-2 h-2 w-2 shrink-0 rounded-full transition" style={{ background: k === i ? x.accent : 'transparent', boxShadow: k === i ? 'none' : 'inset 0 0 0 1px #cfc7b2' }} />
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
                  <div className="mt-5 flex flex-wrap items-center gap-3"><Demo id={id} label={`Try the ${m.homeLabel}`} /></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="crm" className="bg-ink text-paper">
        <div className="mx-auto grid max-w-[1240px] items-center gap-12 px-6 py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div>
            <p className="kicker mb-4" style={{ color: '#e8a14a' }}>Or take all eight</p>
            <h2 className="display text-[40px] font-medium leading-[1.08] sm:text-[56px]">One set of records. Every module reads from it.</h2>
            <p className="mt-6 max-w-[480px] text-[17px] leading-relaxed text-paper/70">Change a customer once and approvals, invoices, reminders and reports all see it. The 360° CRM is the eight tools above on a shared foundation, with one login, one set of roles and one audit trail.</p>
            <div className="mt-8"><Demo id="crm" label="Open the 360° CRM" /></div>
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

      <section className="border-t border-line2 bg-paper2/60">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-6 px-6 py-14">
          <h2 className="display max-w-[640px] text-[32px] font-medium leading-tight sm:text-[40px]">Want this running around <em>your</em> business?</h2>
          <a href={CONSULT} target="_blank" rel="noreferrer" className="btn btn-primary !px-6 !py-3">Book a free consult<ArrowUpRight size={16} /></a>
        </div>
      </section>
      <footer className="mx-auto flex max-w-[1240px] flex-wrap justify-between gap-3 px-6 py-8 text-[12.5px] text-faint">
        <span>© {new Date().getFullYear()} TransformBiz · <a className="underline-offset-2 hover:underline" href={SITE} target="_blank" rel="noreferrer">transformbiz.co.in</a></span>
        <span>Demo environment — all data is fictional and stays in your browser.</span>
      </footer>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

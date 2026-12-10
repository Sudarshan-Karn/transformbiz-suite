import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, CheckCircle2, Layers, Sparkles, TrendingUp } from 'lucide-react'
import { ALL_MODULES } from '@tb/modules'
import { icon } from '@tb/core'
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
const ID: Record<string, keyof typeof fallback> = { delegation: 'delegation', kpi: 'kpi', sales: 'sales', payments: 'payments', inventory: 'inventory', procurement: 'procurement', payroll: 'payroll', workflow: 'workflow' }
const hue = (h: number) => ({ ['--accent' as any]: `hsl(${h} 78% 56%)`, ['--accent-strong' as any]: `hsl(${h} 78% 44%)`, ['--accent-soft' as any]: `hsl(${h} 100% 97%)` })

function Wrapper({ live, href, children, ...rest }: { live: boolean; href: string; children: React.ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return live ? <a href={href} {...(rest as any)}>{children}</a> : <div aria-disabled="true" {...(rest as any)}>{children}</div>
}

function App() {
  const crm = demos.crm
  return (
    <div className="min-h-full">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5"><div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-accent to-accent-strong text-white"><Sparkles size={18} /></div><span className="text-lg font-extrabold tracking-tight">Transform<span className="text-accent">Biz</span></span></div>
        <a href={`${SITE}/contact-us/`} target="_blank" rel="noreferrer" className="btn btn-primary">Book a free consult</a>
      </header>
      <section className="relative mx-auto max-w-7xl px-6 pb-14 pt-10 text-center">
        <p className="mx-auto mb-4 inline-flex items-center gap-2 rounded-full bg-accent-soft px-4 py-1.5 text-sm font-semibold text-accent"><TrendingUp size={15} />Built for growing MSMEs</p>
        <h1 className="mx-auto max-w-4xl text-4xl font-extrabold leading-[1.1] tracking-tight sm:text-6xl">Stop running your business on <span className="text-accent">Excel & WhatsApp.</span></h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">Try the same tools we build for MSME owners — live, with real-looking data and role-based logins. Pick a problem below and click through it yourself.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {crm.live
            ? <a href={crm.url} className="btn btn-primary !px-6 !py-3 text-base"><Layers size={18} />Open the 360° CRM</a>
            : <button disabled className="btn btn-primary !px-6 !py-3 text-base"><Layers size={18} />360° CRM — coming soon</button>}
          <a href="#modules" className="btn btn-ghost !px-6 !py-3 text-base">Explore single modules</a>
        </div>
        <p className="mt-4 text-sm text-slate-500">No sign-up. One click logs you in as Owner, Manager, Staff or Viewer.</p>
      </section>

      <section className="mx-auto max-w-7xl px-6 pb-8">
        <Wrapper live={crm.live} href={crm.url} style={hue(245)} className={`group relative block overflow-hidden rounded-3xl bg-slate-950 p-8 text-white shadow-xl sm:p-12 ${crm.live ? '' : 'cursor-not-allowed'}`}>
          <div className="pointer-events-none absolute -right-20 -top-20 h-80 w-80 rounded-full bg-accent/40 blur-3xl" />
          <p className="relative text-sm font-bold uppercase tracking-wider text-accent">All-in-one</p>
          <h2 className="relative mt-2 max-w-2xl text-3xl font-extrabold tracking-tight sm:text-4xl">TransformBiz 360° CRM</h2>
          <p className="relative mt-3 max-w-2xl text-slate-300">Delegation, KPIs, sales, payments, inventory, purchase, payroll and custom workflows — one login, one shared customer & product database, one command centre.</p>
          <div className="relative mt-6 flex flex-wrap gap-2">{ALL_MODULES.map((m) => <span key={m.id} className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold ring-1 ring-white/15">{m.short}</span>)}</div>
          {crm.live
            ? <span className="relative mt-7 inline-flex items-center gap-2 font-bold">Launch live demo <ArrowRight size={18} className="transition group-hover:translate-x-1" /></span>
            : <span className="relative mt-7 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-sm font-bold ring-1 ring-white/20">Coming soon — being finalised</span>}
        </Wrapper>
      </section>

      <section id="modules" className="mx-auto max-w-7xl px-6 py-12">
        <h2 className="text-center text-3xl font-extrabold tracking-tight">Or start with just the problem that hurts most</h2>
        <p className="mx-auto mt-2 max-w-xl text-center text-slate-500">Every module works standalone — and plugs into the 360° CRM when you're ready.</p>
        <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {ALL_MODULES.map((m) => { const I = icon(m.icon); const d = demos[ID[m.id]]; const [r1, r2] = m.results.split('|').map((s) => s.trim()); return (
            <div key={m.id} style={hue(m.hue)} className="card flex flex-col p-6 transition hover:-translate-y-1 hover:shadow-xl">
              <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent"><I size={24} /></div>
              <h3 className="text-lg font-bold">{m.name}</h3>
              <p className="mt-1.5 text-sm font-medium text-rose-600">{m.problem}</p>
              <ul className="mt-4 space-y-2">{m.features.map((x) => <li key={x} className="flex items-start gap-2 text-sm text-slate-600"><CheckCircle2 size={16} className="mt-0.5 shrink-0 text-accent" />{x}</li>)}</ul>
              <div className="mt-5 rounded-xl bg-emerald-50 p-3 text-xs font-semibold leading-relaxed text-emerald-700">{r1}<br />{r2}</div>
              {d.live
                ? <a href={d.url} className="btn btn-primary mt-5 justify-center">Try live demo <ArrowRight size={15} /></a>
                : <button disabled aria-disabled className="btn btn-ghost mt-5 justify-center">Demo coming soon</button>}
            </div>) })}
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white py-8 text-center text-sm text-slate-500">
        Demo data is fictional. Want this configured for your business? <a className="font-semibold text-accent hover:underline" href={`${SITE}/contact-us/`} target="_blank" rel="noreferrer">Talk to TransformBiz →</a>
      </footer>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

import { useState } from 'react'
import { ArrowRight, CheckCircle2, Layers, ShieldCheck, Sparkles } from 'lucide-react'
import type { ModuleDef, User } from './types'
import { useRows } from './db'
import { useAuth, ROLE_INFO } from './auth'
import { Avatar, Badge } from './ui'
import { icon } from './icons'

export const BRAND_URL = 'https://www.transformbiz.co.in'

export function Logo({ light }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-accent to-accent-strong text-white shadow-lg shadow-accent/30"><Sparkles size={18} /></div>
      <span className={`text-lg font-extrabold tracking-tight ${light ? 'text-white' : 'text-slate-900'}`}>Transform<span className="text-accent">Biz</span></span>
    </div>
  )
}

export function Login({ mod, suite }: { mod: ModuleDef; suite?: boolean }) {
  const users = (useRows('_users') as unknown as User[]).filter((u) => u.active)
  const { login } = useAuth()
  const [email, setEmail] = useState('owner@demo.transformbiz.in')
  const [pw, setPw] = useState('demo123')
  const [err, setErr] = useState('')
  const Ic = suite ? Layers : icon(mod.icon)
  const submit = (ev: React.FormEvent) => {
    ev.preventDefault()
    const u = users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase())
    if (!u || pw !== 'demo123') return setErr('Use any demo account below — password is demo123')
    login(u)
  }
  return (
    <div className="grid min-h-full lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-slate-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-accent/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-teal-500/20 blur-3xl" />
        <Logo light />
        <div className="relative">
          <div className="mb-6 grid h-14 w-14 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/20 backdrop-blur"><Ic size={28} /></div>
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight">{suite ? 'One platform to run your entire business.' : mod.name}</h1>
          <p className="mt-4 max-w-lg text-lg text-slate-300">{suite ? 'Delegation, KPIs, sales, payments, inventory, purchase, payroll and custom workflows — connected in a single 360° CRM built for growing MSMEs.' : mod.tagline}</p>
          {!suite && (
            <ul className="mt-8 grid max-w-lg gap-3">
              {mod.features.map((f) => <li key={f} className="flex items-center gap-3 text-slate-200"><CheckCircle2 size={18} className="shrink-0 text-accent" />{f}</li>)}
            </ul>
          )}
          <div className="mt-8 inline-flex max-w-lg items-start gap-3 rounded-2xl bg-white/5 p-4 text-sm ring-1 ring-white/10">
            <ShieldCheck className="mt-0.5 shrink-0 text-emerald-400" size={18} />
            <span className="text-slate-300"><b className="text-white">Typical results:</b> {suite ? 'faster approvals, fewer stockouts, quicker collections and 100% payroll accuracy.' : mod.results}</span>
          </div>
        </div>
        <p className="relative text-sm text-slate-500">© {new Date().getFullYear()} TransformBiz · Digital transformation for MSMEs</p>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h2 className="text-2xl font-bold tracking-tight">Welcome back</h2>
          <p className="mt-1 text-sm text-slate-500">Sign in to the <b>{suite ? 'TransformBiz 360° CRM' : mod.name}</b> demo.</p>

          <p className="mb-2 mt-7 text-xs font-semibold uppercase tracking-wider text-slate-400">Try it as a role · one click</p>
          <div className="grid gap-2.5">
            {users.slice(0, 4).map((u) => (
              <button key={u.id} onClick={() => login(u)} className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:border-accent hover:shadow-md">
                <Avatar name={u.name} size={38} />
                <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{u.name} <span className="ml-1"><Badge value={ROLE_INFO[u.role].label} tone={u.role === 'owner' ? 'violet' : u.role === 'manager' ? 'blue' : u.role === 'staff' ? 'teal' : 'slate'} /></span></p><p className="truncate text-xs text-slate-500">{ROLE_INFO[u.role].desc}</p></div>
                <ArrowRight size={18} className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-accent" />
              </button>
            ))}
          </div>

          <div className="my-6 flex items-center gap-3 text-xs text-slate-400"><div className="h-px flex-1 bg-slate-200" />or sign in with email<div className="h-px flex-1 bg-slate-200" /></div>
          <form onSubmit={submit} className="space-y-3">
            <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" autoComplete="off" />
            <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password" />
            {err && <p className="text-sm font-medium text-rose-600">{err}</p>}
            <button className="btn btn-primary w-full justify-center py-2.5">Sign in</button>
          </form>
          <p className="mt-6 text-center text-sm text-slate-500">Want this for your business? <a className="font-semibold text-accent hover:underline" href={`${BRAND_URL}/contact-us/`} target="_blank" rel="noreferrer">Talk to TransformBiz →</a></p>
        </div>
      </div>
    </div>
  )
}

import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { ModuleDef, Role, User } from './types'
import { useRows } from './db'
import { useAuth, ROLE_INFO } from './auth'
import { Avatar } from './ui'

export const BRAND_URL = 'https://www.transformbiz.co.in'

export function Logo({ sub }: { sub?: string }) {
  return (
    <div className="leading-none">
      <p className="wordmark text-[22px] font-semibold tracking-tight">Transform<span className="italic text-accent">Biz</span></p>
      {sub && <p className="kicker mt-1.5 !text-[10px]">{sub}</p>}
    </div>
  )
}

export function themeStyle(accent: string) {
  return { ['--accent' as any]: accent, ['--accent-ink' as any]: `color-mix(in srgb, ${accent} 80%, #000)`, ['--accent-soft' as any]: `color-mix(in srgb, ${accent} 11%, #f4f6fa)` }
}

const CAN: Record<Role, string> = {
  owner: 'Everything — including team, roles and settings',
  manager: 'Create, edit and approve. Cannot delete or change roles',
  staff: 'Day-to-day entry. Can raise requests, cannot approve them',
  viewer: 'Read-only — for auditors, CAs and partners',
}

export function Login({ mod, suite }: { mod: ModuleDef; suite?: boolean }) {
  const users = (useRows('_users') as unknown as User[]).filter((u) => u.active)
  const { login } = useAuth()
  const [email, setEmail] = useState('owner@demo.transformbiz.in')
  const [pw, setPw] = useState('demo123')
  const [err, setErr] = useState('')
  const submit = (ev: React.FormEvent) => {
    ev.preventDefault()
    const u = users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase())
    if (!u || pw !== 'demo123') return setErr('Use one of the demo accounts above. Password is demo123.')
    login(u)
  }
  const quote = suite ? 'Our numbers live in five places, and no two of them agree.' : mod.quote
  const proof = suite ? [{ big: '8', label: 'connected modules' }, { big: '1', label: 'set of customers, stock, people & invoices' }, { big: '0', label: 'double entry' }] : mod.proof.slice(0, 3)
  const features = suite ? ['Approvals, KPIs, sales, collections, stock, buying, payroll and automations', 'Change a customer once — every module sees it', 'One login, one set of roles, one audit trail'] : mod.features
  return (
    <div className="grid min-h-full lg:grid-cols-[1.2fr_1fr]">
      <div className="flex flex-col justify-between border-line2 bg-paper px-8 py-9 sm:px-14 lg:border-r">
        <div className="flex items-baseline justify-between gap-4"><Logo sub={suite ? '360° CRM' : mod.name} /><a href={BRAND_URL} className="hidden text-[13px] text-mute hover:text-ink sm:block">transformbiz.co.in ↗</a></div>
        <div className="py-12 lg:py-0">
          <p className="kicker mb-5 text-accent-ink">Sound familiar?</p>
          <blockquote className="display max-w-2xl text-[38px] font-medium leading-[1.12] sm:text-[52px]"><span className="text-accent">“</span>{quote}<span className="text-accent">”</span></blockquote>
          <div className="mt-10 grid max-w-2xl grid-cols-1 gap-x-8 gap-y-6 border-t-[3px] border-double border-line2 pt-6 sm:grid-cols-3">
            {proof.map((p) => (
              <div key={p.big + p.label}><p className="display text-[26px] font-semibold leading-tight">{p.big}</p><p className="mt-1 text-[12.5px] leading-snug text-mute">{p.label}</p></div>
            ))}
          </div>
          <ul className="mt-8 max-w-xl space-y-1.5 text-[13.5px] text-mute">{features.map((f) => <li key={f}>— {f}</li>)}</ul>
        </div>
        <p className="hidden text-[12px] text-faint lg:block">Demo environment · all data is fictional · changes last until you reload</p>
      </div>

      <div className="flex items-center bg-surface px-8 py-12 sm:px-14">
        <div className="mx-auto w-full max-w-md">
          <p className="kicker mb-2">Step in as</p>
          <h2 className="display text-[30px] font-semibold leading-tight">Pick a role and see what each person sees.</h2>
          <div className="mt-6 divide-y divide-line border-y border-line2">
            {users.slice(0, 4).map((u) => (
              <button key={u.id} onClick={() => login(u)} className="group flex w-full items-center gap-4 py-4 text-left transition hover:bg-paper/70 sm:px-2">
                <Avatar name={u.name} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-2"><span className="font-semibold">{ROLE_INFO[u.role].label}</span><span className="truncate text-[12.5px] text-mute">{u.name}</span></p>
                  <p className="mt-0.5 text-[12.5px] leading-snug text-mute">{CAN[u.role]}</p>
                </div>
                <ArrowRight size={17} className="shrink-0 text-faint transition group-hover:translate-x-1 group-hover:text-accent" />
              </button>
            ))}
          </div>
          <details className="mt-5 text-[13px]">
            <summary className="cursor-pointer text-mute hover:text-ink">Sign in with email instead</summary>
            <form onSubmit={submit} className="mt-3 space-y-2.5">
              <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" autoComplete="off" />
              <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password" />
              {err && <p className="text-[13px] text-red-700">{err}</p>}
              <button className="btn btn-primary w-full justify-center">Sign in</button>
            </form>
          </details>
          <p className="mt-8 text-[13px] text-mute">Want this running in your business? <a className="font-medium text-ink underline decoration-accent decoration-2 underline-offset-4" href={`${BRAND_URL}/contact-us/`} target="_blank" rel="noreferrer">Talk to TransformBiz</a></p>
        </div>
      </div>
    </div>
  )
}

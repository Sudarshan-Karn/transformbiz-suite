import { Component, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ChevronDown, ExternalLink, LogOut, Menu, Search, X, ArrowRight } from 'lucide-react'
import type { Entity, ModuleDef, Role, User } from './types'
import { getRows, initDB, useRows } from './db'
import { setRegistry, cell } from './registry'
import { AuthProvider, ROLE_INFO, ROLES, permsFor, useAuth } from './auth'
import { Login, Logo, BRAND_URL } from './Login'
import { Dashboard, Kpi } from './Dashboard'
import { EntityPage } from './EntityPage'
import { ActivityPage, SettingsPage, TeamPage } from './Admin'
import { icon } from './icons'
import { Avatar, Badge } from './ui'
import { cn } from './util'
import './styles.css'

class Boundary extends Component<{ children: ReactNode }, { err: boolean }> {
  state = { err: false }
  static getDerivedStateFromError() { return { err: true } }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div className="grid h-full place-items-center p-6 text-center">
        <div><h1 className="text-xl font-bold">Something went wrong</h1><p className="mt-1 text-sm text-slate-500">Your data is safe. Reload to continue, or reset the demo data if this keeps happening.</p>
          <div className="mt-4 flex justify-center gap-2"><button className="btn btn-primary" onClick={() => location.reload()}>Reload</button>
            <button className="btn btn-ghost" onClick={() => { Object.keys(localStorage).filter((k) => k.startsWith('tb:')).forEach((k) => localStorage.removeItem(k)); location.href = '/' }}>Reset demo data</button></div></div>
      </div>
    )
  }
}

function uniq(mods: ModuleDef[]): Entity[] {
  const m = new Map<string, Entity>()
  mods.forEach((x) => x.entities.forEach((e) => m.set(e.key, m.get(e.key) ?? e)))
  return [...m.values()]
}

const hueStyle = (h: number) => ({ ['--hue' as any]: h, ['--accent' as any]: `hsl(${h} 78% 56%)`, ['--accent-strong' as any]: `hsl(${h} 78% 44%)`, ['--accent-soft' as any]: `hsl(${h} 100% 97%)` })

function NavItem({ to, icon: ic, label, end, onClick }: { to: string; icon: string; label: string; end?: boolean; onClick?: () => void }) {
  const I = icon(ic)
  return (
    <NavLink to={to} end={end} onClick={onClick} className={({ isActive }) => cn('flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition', isActive ? 'bg-accent text-white shadow-md shadow-accent/25' : 'text-slate-400 hover:bg-white/5 hover:text-white')}>
      <I size={18} />{label}
    </NavLink>
  )
}

function Shell({ mods, suite, children }: { mods: ModuleDef[]; suite: boolean; children: ReactNode }) {
  const { user, logout, login } = useAuth()
  const users = (useRows('_users') as unknown as User[]).filter((u) => u.active)
  const loc = useLocation(); const nav = useNavigate()
  const [open, setOpen] = useState(false)
  const [menu, setMenu] = useState(false)
  const [q, setQ] = useState('')
  useEffect(() => { setOpen(false); setMenu(false) }, [loc.pathname])
  const activeId = loc.pathname.match(/^\/m\/([^/]+)/)?.[1]
  const active = mods.find((m) => m.id === activeId)
  const ents = useMemo(() => uniq(mods), [mods])
  useEffect(() => { document.title = `${active?.name ?? (suite ? '360° CRM' : mods[0].name)} · TransformBiz Demo` }, [active, suite, mods])

  const results = useMemo(() => {
    const s = q.trim().toLowerCase(); if (s.length < 2) return []
    const out: { e: Entity; mod: ModuleDef; row: any }[] = []
    for (const m of mods) for (const e of m.entities) {
      if (permsFor(e, user!.role).length === 0) continue
      for (const r of getRows(e.key)) {
        if (String(r[e.titleField] ?? '').toLowerCase().includes(s) || (e.subtitleField && cell(e.fields.find((f) => f.key === e.subtitleField)!, r).toLowerCase().includes(s))) out.push({ e, mod: m, row: r })
        if (out.length >= 8) return out
      }
    }
    return out
  }, [q, mods, user])

  const sidebar = (
    <div className="flex h-full flex-col bg-slate-950 px-3 py-4">
      <div className="px-2 pb-5"><Logo light /></div>
      <nav className="flex-1 space-y-5 overflow-y-auto pr-1">
        {suite && <NavItem to="/" end icon="dashboard" label="360° Command Centre" />}
        {mods.map((m) => {
          const isOpen = !suite || m.id === activeId
          const vis = m.entities.filter((e) => permsFor(e, user!.role).includes('view'))
          const pages = (m.pages ?? []).filter((p) => !p.roles || p.roles.includes(user!.role))
          return (
            <div key={m.id}>
              {suite && (
                <Link to={`/m/${m.id}`} className="mb-1 flex items-center justify-between rounded-lg px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-300">
                  <span className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full" style={{ background: `hsl(${m.hue} 80% 62%)` }} />{m.short}</span>
                  <ChevronDown size={14} className={cn('transition', isOpen && 'rotate-180')} />
                </Link>
              )}
              {isOpen && (
                <div className="space-y-0.5" style={hueStyle(m.hue)}>
                  <NavItem to={`/m/${m.id}`} end icon="dashboard" label="Dashboard" />
                  {vis.map((e) => <NavItem key={e.key} to={`/m/${m.id}/e/${e.key}`} icon={e.icon} label={e.plural} />)}
                  {pages.map((p) => <NavItem key={p.path} to={`/m/${m.id}/p/${p.path}`} icon={p.icon} label={p.label} />)}
                </div>
              )}
            </div>
          )
        })}
        <div>
          <p className="mb-1 px-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">Administration</p>
          <div className="space-y-0.5" style={hueStyle(active?.hue ?? 245)}>
            <NavItem to="/team" icon="usercog" label="Team & Roles" />
            <NavItem to="/activity" icon="history" label="Activity log" />
            <NavItem to="/settings" icon="settings" label="Settings" />
          </div>
        </div>
      </nav>
      <a href={`${BRAND_URL}/contact-us/`} target="_blank" rel="noreferrer" className="mt-4 block rounded-2xl bg-gradient-to-br from-accent to-accent-strong p-4 text-white shadow-lg">
        <p className="text-sm font-bold">Want this for your business?</p>
        <p className="mt-0.5 text-xs text-white/80">Get it set up and customised by TransformBiz.</p>
        <span className="mt-3 inline-flex items-center gap-1 text-xs font-bold">Book a free consult <ArrowRight size={14} /></span>
      </a>
    </div>
  )

  return (
    <div className="flex h-full" style={hueStyle(active?.hue ?? 245)}>
      <aside className="hidden w-64 shrink-0 lg:block">{sidebar}</aside>
      {open && <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} /><div className="absolute inset-y-0 left-0 w-64">{sidebar}</div></div>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="z-30 flex items-center gap-3 border-b border-slate-200/70 bg-white/80 px-4 py-3 backdrop-blur sm:px-8">
          <button aria-label="Open menu" className="rounded-lg p-2 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)}><Menu size={20} /></button>
          <div className="relative max-w-md flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input !rounded-full bg-slate-50 pl-9" placeholder={suite ? 'Search customers, invoices, products, people…' : 'Search records…'} value={q} onChange={(e) => setQ(e.target.value)} />
            {q && <button className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" onClick={() => setQ('')}><X size={14} /></button>}
            {results.length > 0 && (
              <div className="card absolute left-0 right-0 top-12 z-50 overflow-hidden p-1.5 shadow-xl">
                {results.map(({ e, mod, row }, i) => { const I = icon(e.icon); return (
                  <button key={i} onClick={() => { setQ(''); nav(`/m/${mod.id}/e/${e.key}`) }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-slate-50">
                    <I size={16} className="text-slate-400" /><span className="flex-1 truncate text-sm font-medium">{String(row[e.titleField])}</span><span className="text-xs text-slate-400">{e.label}</span>
                  </button>) })}
              </div>
            )}
          </div>
          <div className="ml-auto flex items-center gap-3">
            <a href={BRAND_URL} target="_blank" rel="noreferrer" className="hidden items-center gap-1 text-sm font-medium text-slate-500 hover:text-accent sm:flex">transformbiz.co.in<ExternalLink size={13} /></a>
            <div className="relative">
              <button onClick={() => setMenu(!menu)} className="flex items-center gap-2.5 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-3 hover:shadow-sm">
                <Avatar name={user!.name} size={30} />
                <div className="hidden text-left sm:block"><p className="text-sm font-semibold leading-tight">{user!.name}</p><p className="text-[11px] leading-tight text-slate-500">{ROLE_INFO[user!.role].label}</p></div>
                <ChevronDown size={14} className="text-slate-400" />
              </button>
              {menu && (
                <div className="card absolute right-0 top-12 z-50 w-72 p-2 shadow-xl">
                  <p className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Switch demo role</p>
                  {ROLES.map((r) => { const u = users.find((x) => x.role === r); return u ? (
                    <button key={r} onClick={() => login(u)} className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-slate-50', u.id === user!.id && 'bg-accent-soft')}>
                      <Avatar name={u.name} size={28} /><div className="flex-1"><p className="text-sm font-semibold">{u.name}</p></div><Badge value={ROLE_INFO[r].label} tone={r === 'owner' ? 'violet' : r === 'manager' ? 'blue' : r === 'staff' ? 'teal' : 'slate'} />
                    </button>) : null })}
                  <div className="my-1 h-px bg-slate-100" />
                  <button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"><LogOut size={16} />Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-4 sm:p-8">{children}</main>
      </div>
    </div>
  )
}

function ModuleRoute({ mods, kind }: { mods: ModuleDef[]; kind: 'dash' | 'entity' | 'page' }) {
  const { moduleId, key } = useParams()
  const { user } = useAuth()
  const mod = mods.find((m) => m.id === moduleId)
  if (!mod) return <Navigate to="/" replace />
  if (kind === 'dash') return <Dashboard mod={mod} base={`/m/${mod.id}/e`} />
  if (kind === 'entity') {
    const e = mod.entities.find((x) => x.key === key)
    if (!e) return <Navigate to={`/m/${mod.id}`} replace />
    if (!permsFor(e, user!.role).includes('view')) return <NoAccess what={e.plural} />
    return <EntityPage key={e.key} entity={e} />
  }
  const p = mod.pages?.find((x) => x.path === key)
  if (!p) return <Navigate to={`/m/${mod.id}`} replace />
  if (p.roles && !p.roles.includes(user!.role)) return <NoAccess what={p.label} />
  return <>{p.element}</>
}

function NoAccess({ what }: { what: string }) {
  const { user } = useAuth()
  return (
    <div className="grid place-items-center py-24 text-center fade-in">
      <div className="mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-rose-50 text-rose-500"><X size={28} /></div>
      <h2 className="text-xl font-bold">No access to {what}</h2>
      <p className="mt-1 max-w-sm text-sm text-slate-500">Your role (<b>{ROLE_INFO[user!.role].label}</b>) doesn't include this area. Switch role from the top-right menu to see how access changes.</p>
    </div>
  )
}

function Home({ mods }: { mods: ModuleDef[] }) {
  const { user } = useAuth()
  return (
    <div className="fade-in">
      <div className="relative mb-8 overflow-hidden rounded-3xl bg-slate-950 p-8 text-white sm:p-10">
        <div className="pointer-events-none absolute -right-16 -top-16 h-72 w-72 rounded-full bg-accent/40 blur-3xl" />
        <p className="relative text-sm font-semibold text-accent">TransformBiz 360° CRM</p>
        <h1 className="relative mt-2 max-w-2xl text-3xl font-extrabold tracking-tight sm:text-4xl">Welcome, {user!.name.split(' ')[0]}. Your whole business, one screen.</h1>
        <p className="relative mt-3 max-w-2xl text-slate-300">Eight connected modules share the same customers, products, people and invoices — so nothing is typed twice and nothing falls through the cracks.</p>
      </div>
      <h2 className="mb-4 text-lg font-bold">Business health at a glance</h2>
      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {mods.map((m) => { const k = m.dashboard.find((w) => w.type === 'kpi'); const kk = m.dashboard.filter((w) => w.type === 'kpi')[1]; return (
          <div key={m.id} style={hueStyle(m.hue)} className="contents">
            {k && k.type === 'kpi' && <Link to={`/m/${m.id}`} aria-label={`Open ${m.name}`} className="block transition hover:-translate-y-0.5"><Kpi w={{ ...k, hint: `${m.short} →` }} /></Link>}
            {kk && kk.type === 'kpi' && mods.indexOf(m) < 0 && <Kpi w={kk} />}
          </div>) })}
      </div>
      <h2 className="mb-4 text-lg font-bold">Your modules</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {mods.map((m) => { const I = icon(m.icon); return (
          <Link key={m.id} to={`/m/${m.id}`} style={hueStyle(m.hue)} className="card group p-5 transition hover:-translate-y-1 hover:shadow-lg">
            <div className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-accent-soft text-accent"><I size={22} /></div>
            <h3 className="font-bold text-slate-900">{m.name}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{m.tagline}</p>
            <p className="mt-3 text-xs font-semibold text-emerald-600">{m.results.split('|')[0]}</p>
            <span className="mt-4 inline-flex items-center gap-1 text-sm font-bold text-accent">Open module <ArrowRight size={15} className="transition group-hover:translate-x-1" /></span>
          </Link>) })}
      </div>
    </div>
  )
}

function Gate({ ns, mods, suite }: { ns: string; mods: ModuleDef[]; suite: boolean }) {
  const { user } = useAuth()
  const ents = useMemo(() => uniq(mods), [mods])
  if (!user) return <div style={hueStyle(mods[0].hue)} className="h-full"><Login mod={mods[0]} suite={suite} /></div>
  return (
    <Shell mods={mods} suite={suite}>
      <Routes>
        <Route path="/" element={suite ? <Home mods={mods} /> : <Navigate to={`/m/${mods[0].id}`} replace />} />
        <Route path="/m/:moduleId" element={<ModuleRoute mods={mods} kind="dash" />} />
        <Route path="/m/:moduleId/e/:key" element={<ModuleRoute mods={mods} kind="entity" />} />
        <Route path="/m/:moduleId/p/:key" element={<ModuleRoute mods={mods} kind="page" />} />
        <Route path="/team" element={user.role === 'viewer' ? <NoAccess what="Team & Roles" /> : <TeamPage entities={ents} />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  )
}

export function createApp(opts: { ns: string; modules: ModuleDef[]; suite?: boolean }) {
  const ents = uniq(opts.modules)
  setRegistry(ents)
  initDB(opts.ns, ents)
  const suite = !!opts.suite
  return function App() {
    return (
      <BrowserRouter>
        <Boundary><AuthProvider ns={opts.ns}><Gate ns={opts.ns} mods={opts.modules} suite={suite} /></AuthProvider></Boundary>
      </BrowserRouter>
    )
  }
}

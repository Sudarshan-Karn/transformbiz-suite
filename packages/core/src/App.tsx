import { Component, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ChevronDown, LogOut, Menu, Search, X, ArrowUpRight } from 'lucide-react'
import type { Entity, ModuleDef, User } from './types'
import { getRows, initDB, useRows, useDataVersion, useSyncState, dismissConflict } from './db'
import { CLOUD } from './cloud'
import { CloudBoot, NotOnTeam } from './CloudBoot'
import { AlertBell, type Alert } from './blocks'
import { setRegistry, cell, setActiveModules } from './registry'
import { AuthProvider, ROLE_INFO, ROLES, permsFor, useAuth } from './auth'
import { Login, Logo, BRAND_URL, themeStyle } from './Login'
import { EntityPage } from './EntityPage'
import { ActivityPage, SettingsPage, TeamPage } from './Admin'
import { icon } from './icons'
import { Avatar } from './ui'
import { LicenseGate } from './LicenseGate'
import { appId } from './license'
import { Brief, Hl, Panel } from './viz'
import { cn, moneyCompact, todayISO, daysBetween } from './util'
import './styles.css'

class Boundary extends Component<{ children: ReactNode }, { err: boolean }> {
  state = { err: false }
  static getDerivedStateFromError() { return { err: true } }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <div className="grid h-full place-items-center p-6 text-center">
        <div><h1 className="display text-2xl font-semibold">Something went wrong</h1><p className="mt-1 text-sm text-mute">{CLOUD ? 'Your saved records are safe on your server. Reload to continue.' : 'Reload to continue. The demo starts again with its sample data.'}</p>
          <div className="mt-4 flex justify-center gap-2"><button className="btn btn-primary" onClick={() => { location.href = '/' }}>Reload</button></div></div>
      </div>
    )
  }
}

function uniq(mods: ModuleDef[]): Entity[] {
  const m = new Map<string, Entity>()
  mods.forEach((x) => x.entities.forEach((e) => m.set(e.key, m.get(e.key) ?? e)))
  return [...m.values()]
}

function NavItem({ to, icon: ic, label, end, count }: { to: string; icon: string; label: string; end?: boolean; count?: number }) {
  const I = icon(ic)
  return (
    <NavLink to={to} end={end} className={({ isActive }) => cn('group flex items-center gap-2.5 border-l-2 py-[7px] pl-3 pr-3 text-[13.5px] transition', isActive ? 'border-accent bg-surface font-semibold text-ink' : 'border-transparent text-mute hover:bg-paper/70 hover:text-ink')}>
      <I size={16} strokeWidth={1.7} className="shrink-0" /><span className="flex-1 truncate">{label}</span>{count ? <span className="mono text-[11px] text-faint">{count}</span> : null}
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
  useEffect(() => { document.title = `${active?.name ?? (suite ? '360° CRM' : mods[0].name)} · TransformBiz${CLOUD ? '' : ' Demo'}` }, [active, suite, mods])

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

  const accent = active?.accent ?? (suite ? '#4338ca' : mods[0].accent)
  const sidebar = (
    <div className="side flex h-full flex-col border-r">
      <div className="px-5 pb-5 pt-6"><Logo sub={suite ? '360° CRM' : mods[0].name} /></div>
      <nav className="flex-1 space-y-5 overflow-y-auto pb-4">
        {suite && <NavItem to="/" end icon="dashboard" label="Command centre" />}
        {mods.map((m) => {
          const isOpen = !suite || m.id === activeId
          const vis = m.entities.filter((e) => permsFor(e, user!.role).includes('view'))
          const pages = (m.pages ?? []).filter((p) => !p.roles || p.roles.includes(user!.role))
          return (
            <div key={m.id} style={themeStyle(m.accent)}>
              {suite && (
                <Link to={`/m/${m.id}`} className="mb-0.5 flex items-center justify-between px-5 py-1.5 hover:text-ink">
                  <span className="kicker flex items-center gap-2"><i className="inline-block h-2 w-2 rounded-full" style={{ background: m.accent }} />{m.short}</span>
                  <ChevronDown size={13} className={cn('text-faint transition', isOpen && 'rotate-180')} />
                </Link>
              )}
              {isOpen && (
                <div>
                  <NavItem to={`/m/${m.id}`} end icon={m.icon} label={m.homeLabel} />
                  {vis.map((e) => <NavItem key={e.key} to={`/m/${m.id}/e/${e.key}`} icon={e.icon} label={e.plural} />)}
                  {pages.map((p) => <NavItem key={p.path} to={`/m/${m.id}/p/${p.path}`} icon={p.icon} label={p.label} />)}
                </div>
              )}
            </div>
          )
        })}
        <div style={themeStyle(accent)}>
          <p className="kicker px-5 pb-1">Administration</p>
          <NavItem to="/team" icon="usercog" label="Team & roles" />
          <NavItem to="/activity" icon="history" label="Audit trail" />
          <NavItem to="/settings" icon="settings" label="Settings" />
        </div>
      </nav>
      {!CLOUD && <a href={`${BRAND_URL}/contact-us/`} target="_blank" rel="noreferrer" className="m-3 block rounded-xl border border-line2 bg-surface p-4 transition hover:border-ink">
        <p className="display text-[16px] font-semibold leading-tight">Want this in your business?</p>
        <p className="mt-1 text-[12px] text-mute">We configure it around how you already work.</p>
        <span className="mt-2.5 inline-flex items-center gap-1 text-[12.5px] font-semibold">Book a free consult <ArrowUpRight size={14} /></span>
      </a>}
    </div>
  )

  return (
    <div className="flex h-full" style={themeStyle(accent)}>
      <aside className="hidden w-[252px] shrink-0 lg:block">{sidebar}</aside>
      {open && <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-ink/50" onClick={() => setOpen(false)} /><div className="absolute inset-y-0 left-0 w-[270px]">{sidebar}</div></div>}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="z-30 flex items-center gap-3 border-b border-line bg-surface px-4 py-2.5 sm:px-8">
          <button aria-label="Open menu" className="rounded-md p-2 hover:bg-paper2 lg:hidden" onClick={() => setOpen(true)}><Menu size={20} /></button>
          <div className="relative max-w-sm flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
            <input className="input !border-line !bg-surface/60 !pl-9" placeholder={suite ? 'Find a customer, invoice, item, person…' : 'Find a record…'} value={q} onChange={(e) => setQ(e.target.value)} />
            {q && <button aria-label="Clear" className="absolute right-3 top-1/2 -translate-y-1/2 text-faint" onClick={() => setQ('')}><X size={14} /></button>}
            {results.length > 0 && (
              <div className="card absolute left-0 right-0 top-11 z-50 p-1 shadow-xl">
                {results.map(({ e, mod, row }, i) => { const I = icon(e.icon); return (
                  <button key={i} onClick={() => { setQ(''); nav(recordPath(mods, mod, e, row)) }} className="flex w-full items-center gap-3 rounded px-3 py-2 text-left hover:bg-paper">
                    <I size={15} className="text-faint" /><span className="flex-1 truncate text-[13.5px] font-medium">{String(row[e.titleField])}</span><span className="text-[12px] text-faint">{e.label}</span>
                  </button>) })}
              </div>
            )}
          </div>
          <div className="ml-auto flex items-center gap-3">
            {CLOUD && <SyncNote />}
            <SuiteBell mods={mods} />
            {!CLOUD && <div className="hidden items-center gap-2.5 md:flex">
              <span className="kicker">Viewing as</span>
              <div className="flex overflow-hidden rounded-md border border-line2 bg-surface" role="group" aria-label="Switch demo role">
                {ROLES.map((r) => { const u = users.find((x) => x.role === r); return u ? (
                  <button key={r} onClick={() => login(u)} aria-pressed={u.id === user!.id || (user!.role === r)} className={cn('border-l border-line2 px-3 py-1.5 text-[12.5px] font-medium transition first:border-l-0', user!.role === r ? 'bg-ink text-paper' : 'text-mute hover:bg-paper hover:text-ink')}>{ROLE_INFO[r].label}</button>) : null })}
              </div>
            </div>}
            <div className="relative">
              <button onClick={() => setMenu(!menu)} aria-label="Account menu" className="flex items-center gap-2 rounded-full py-0.5 pl-0.5 pr-2 hover:bg-paper2">
                <Avatar name={user!.name} size={30} /><span className="hidden text-[13px] font-medium sm:block">{user!.name.split(' ')[0]}</span><ChevronDown size={14} className="text-faint" />
              </button>
              {menu && (
                <div className="card absolute right-0 top-11 z-50 w-64 p-1.5 shadow-xl">
                  <p className="px-3 pb-1 pt-2 text-[12px] text-mute">{user!.name}<br /><span className="text-faint">{ROLE_INFO[user!.role].label} · {user!.title}</span></p>
                  {!CLOUD && <><p className="kicker px-3 pb-1 pt-3 md:hidden">Switch role</p>
                  <div className="md:hidden">{ROLES.map((r) => { const u = users.find((x) => x.role === r); return u ? <button key={r} onClick={() => login(u)} className={cn('flex w-full items-center justify-between rounded px-3 py-2 text-left text-[13.5px] hover:bg-paper', user!.role === r && 'font-semibold')}>{ROLE_INFO[r].label}{user!.role === r && <span className="text-accent">●</span>}</button> : null })}</div></>}
                  <div className="my-1 h-px bg-line" />
                  <button onClick={logout} className="flex w-full items-center gap-2 rounded px-3 py-2 text-[13.5px] text-mute hover:bg-paper hover:text-ink"><LogOut size={15} />Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto px-4 py-7 sm:px-8 sm:py-9">{CLOUD && <ConflictNote />}{children}</main>
      </div>
    </div>
  )
}

/** Cloud copies: whether the latest changes have reached the buyer's server. */
/** Shown when a teammate saved the same record first, so nobody's work is overwritten without a word. */
function ConflictNote() {
  const s = useSyncState()
  if (!s.conflict) return null
  return (
    <div role="alert" className="mb-5 flex items-start justify-between gap-4 border border-[#e8a14a] bg-[#fff7ec] px-4 py-3 text-[13.5px] text-ink">
      <span>{s.conflict}</span>
      <button className="shrink-0 text-[13px] font-medium underline underline-offset-2" onClick={dismissConflict}>OK</button>
    </div>
  )
}

function SyncNote() {
  const s = useSyncState()
  const label = s.s === 'saving' ? 'Saving…' : s.s === 'offline' ? 'Offline, will retry' : s.s === 'error' ? 'Not saved' : 'All changes saved'
  return <span title={s.message} className={cn('hidden text-[12px] sm:inline', s.s === 'saved' ? 'text-faint' : s.s === 'saving' ? 'text-mute' : 'font-medium text-[#c42b2b]')}>{label}</span>
}

/** Every module's alerts in one bell; recomputed whenever any record changes. */
function SuiteBell({ mods }: { mods: ModuleDef[] }) {
  const v = useDataVersion()
  const alerts = useMemo(() => {
    const out: Alert[] = []
    for (const m of mods) {
      if (!m.alerts) continue
      try { for (const a of m.alerts()) out.push({ module: m.short, ...a }) } catch { /* one module's alert bug must not break the shell */ }
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mods, v])
  if (!mods.some((m) => m.alerts)) return null
  return <AlertBell alerts={alerts} />
}

function ModuleRoute({ mods, kind }: { mods: ModuleDef[]; kind: 'dash' | 'entity' | 'page' }) {
  const { moduleId, key } = useParams()
  const { user } = useAuth()
  const mod = mods.find((m) => m.id === moduleId)
  if (!mod) return <Navigate to="/" replace />
  if (kind === 'dash') { const H = mod.home; return H ? <div className="fade-in"><H /></div> : null }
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
    <div className="fade-in mx-auto max-w-md py-24 text-center">
      <p className="kicker mb-3">Restricted</p>
      <h2 className="display text-[30px] font-semibold leading-tight">{what} isn't available to a {ROLE_INFO[user!.role].label}.</h2>
      <p className="mt-3 text-[13.5px] text-mute">{CLOUD ? 'Ask your Owner if you need it. Roles are set under Team & roles.' : <>This is the role control working as designed. Use <b className="text-ink">Viewing as</b> at the top to see the same screen as an Owner or Manager.</>}</p>
    </div>
  )
}

/** Cross-module briefing for the 360° CRM: what needs a human today, drawn from every module. */
function Home({ mods }: { mods: ModuleDef[] }) {
  const { user } = useAuth()
  const approvals = useRows('approvals'), invoices = useRows('invoices'), products = useRows('products'), leaves = useRows('leaves')
  const kpis = useRows('kpis'), follow = useRows('followUps'), pos = useRows('purchaseOrders'), runs = useRows('runs'), fil = useRows('statutory')
  const customers = useRows('customers'), vendors = useRows('vendors'), employees = useRows('employees'), leads = useRows('leads')
  const pend = approvals.filter((r) => r.status === 'Pending'), over = invoices.filter((r) => r.status === 'Overdue')
  const overAmt = over.reduce((a, r) => a + (+r.balance || 0), 0), reorder = products.filter((r) => r.status !== 'In Stock')
  const items = [
    { m: 'delegation', t: `${pend.length} approvals waiting for a decision`, v: moneyCompact(pend.reduce((a, r) => a + (+r.amount || 0), 0)), to: '/m/delegation', n: pend.length },
    { m: 'payments', t: `${over.length} invoices past due`, v: moneyCompact(overAmt), to: '/m/payments', n: over.length },
    { m: 'inventory', t: `${reorder.length} items at or below reorder level`, v: '', to: '/m/inventory', n: reorder.length },
    { m: 'sales', t: `${follow.filter((r) => r.status === 'Overdue').length} follow-ups missed, ${leads.filter((r) => r.risk === 'High' && !['Won', 'Lost'].includes(r.stage)).length} deals going cold`, v: moneyCompact(leads.filter((r) => r.risk === 'High' && !['Won', 'Lost'].includes(r.stage)).reduce((a, r) => a + (+r.value || 0), 0)), to: '/m/sales', n: follow.filter((r) => r.status === 'Overdue').length + 1 },
    { m: 'kpi', t: `${kpis.filter((r) => r.status === 'Off Track').length} KPIs off target`, v: '', to: '/m/kpi', n: kpis.filter((r) => r.status === 'Off Track').length },
    { m: 'procurement', t: `${pos.filter((r) => r.status === 'Draft').length} purchase order${pos.filter((r) => r.status === 'Draft').length === 1 ? '' : 's'} in draft`, v: moneyCompact(pos.filter((r) => r.status === 'Draft').reduce((a, r) => a + (+r.amount || 0), 0)), to: '/m/procurement', n: pos.filter((r) => r.status === 'Draft').length },
    { m: 'payroll', t: `${leaves.filter((r) => r.status === 'Pending').length} leave requests, ${fil.filter((r) => r.status !== 'Filed').length} statutory filings open`, v: '', to: '/m/payroll', n: leaves.filter((r) => r.status === 'Pending').length + fil.filter((r) => r.status !== 'Filed').length },
    { m: 'workflow', t: `${runs.filter((r) => r.status === 'Failed').length} automation runs failed`, v: '', to: '/m/workflow', n: runs.filter((r) => r.status === 'Failed').length },
  ].filter((x) => x.n > 0 && mods.some((m) => m.id === x.m))
  const first = user!.name.split(' ')[0]
  return (
    <div className="fade-in">
      <Brief kicker={`Command centre · ${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}`}>
        {first}, <Hl>{pend.length} approvals</Hl> are waiting on you and customers owe <Hl tone="bad">{moneyCompact(overAmt)}</Hl> past due. <Hl tone="warn">{reorder.length} items</Hl> need reordering.
      </Brief>
      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <Panel title="Needs a human today" kicker="Across all modules" pad={false}>
          <ul className="divide-y divide-line">
            {items.map((it) => { const m = mods.find((x) => x.id === it.m)!; return (
              <li key={it.m}><Link to={it.to} className="group flex items-center gap-4 px-5 py-3.5 transition hover:bg-paper/70">
                <i className="h-8 w-[3px] shrink-0 rounded-full" style={{ background: m.accent }} />
                <div className="min-w-0 flex-1"><p className="kicker !text-[10.5px]">{m.short}</p><p className="truncate text-[14px] font-medium">{it.t}</p></div>
                {it.v && <span className="mono text-[13px] text-mute">{it.v}</span>}
                <ArrowUpRight size={16} className="text-faint transition group-hover:text-ink" />
              </Link></li>) })}
          </ul>
        </Panel>
        <Panel title="One set of records" kicker="Shared by every module">
          <p className="mb-4 text-[13.5px] leading-relaxed text-mute">Change a customer, product or person once and every module sees it. Nothing is typed twice.</p>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-5">
            {[['Customers', customers.length], ['Suppliers', vendors.length], ['Products', products.length], ['People', employees.length], ['Invoices', invoices.length], ['Open deals', leads.filter((r) => !['Won', 'Lost'].includes(r.stage)).length]].map(([l, n]) => (
              <div key={l as string}><dt className="kicker">{l}</dt><dd className="display text-[30px] font-semibold leading-tight">{n}</dd></div>
            ))}
          </dl>
        </Panel>
      </div>
      <h2 className="kicker mb-3 mt-10">{CLOUD ? 'Your modules' : 'The eight modules'}</h2>
      <ol className="divide-y divide-line2 border-y border-line2">
        {mods.map((m, i) => (
          <li key={m.id}><Link to={`/m/${m.id}`} style={themeStyle(m.accent)} className="group grid items-baseline gap-x-6 gap-y-1 py-5 transition hover:bg-surface/70 sm:grid-cols-[48px_1.1fr_1.6fr_auto] sm:px-3">
            <span className="display text-[22px] text-faint">{String(i + 1).padStart(2, '0')}</span>
            <span className="display text-[22px] font-semibold leading-tight group-hover:text-accent-ink">{m.name}</span>
            <span className="text-[13.5px] text-mute">{m.problem}. <span className="text-ink">{m.proof[0].big} {m.proof[0].label}.</span></span>
            <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-accent-ink">{m.homeLabel}<ArrowUpRight size={15} /></span>
          </Link></li>
        ))}
      </ol>
    </div>
  )
}

function Gate({ mods, suite, home: CustomHome }: { mods: ModuleDef[]; suite: boolean; home?: () => ReactNode }) {
  const { user, email } = useAuth()
  const ents = useMemo(() => uniq(mods), [mods])
  if (!user && CLOUD) return <NotOnTeam email={email ?? ''} />
  if (!user) return <div style={themeStyle(suite ? '#b45309' : mods[0].accent)} className="h-full overflow-y-auto"><Login mod={mods[0]} suite={suite} /></div>
  return (
    <Shell mods={mods} suite={suite}>
      <Routes>
        <Route path="/" element={suite ? (CustomHome ? <div className="fade-in"><CustomHome /></div> : <Home mods={mods} />) : <Navigate to={`/m/${mods[0].id}`} replace />} />
        <Route path="/m/:moduleId" element={<ModuleRoute mods={mods} kind="dash" />} />
        <Route path="/m/:moduleId/e/:key" element={<ModuleRoute mods={mods} kind="entity" />} />
        <Route path="/m/:moduleId/p/:key" element={<ModuleRoute mods={mods} kind="page" />} />
        <Route path="/team" element={user.role === 'viewer' ? <NoAccess what="Team & roles" /> : <TeamPage entities={ents} />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  )
}

/** home: optional landing page for the suite's '/' route; the built-in command centre is the default. */
/** Where a search result opens: a customer opens on its Customer 360 page when a module has one; anything else on its list. */
function recordPath(mods: ModuleDef[], mod: ModuleDef, e: Entity, row: any) {
  if (e.key === 'customers') { const m = mods.find((x) => x.pages?.some((p) => p.path === 'customer-360')); if (m) return `/m/${m.id}/p/customer-360?c=${row.id}` }
  return `/m/${mod.id}/e/${e.key}`
}

/** The app folder each module is sold as; a cloud copy shows only the modules its license covers. */
export const MODULE_APP: Record<string, string> = { delegation: 'delegation', kpi: 'kpi-tracker', sales: 'sales-workflow', payments: 'payment-manager', inventory: 'inventory', procurement: 'procurement', payroll: 'hr-payroll', workflow: 'workflow-automation' }
const licensedMods = (mods: ModuleDef[], apps: string[]) => {
  const own = apps.includes('*') ? mods : mods.filter((m) => apps.includes(MODULE_APP[m.id] ?? m.id))
  const out = own.length ? own : mods
  setActiveModules(out.map((m) => m.id))
  return out
}

export function createApp(opts: { ns: string; modules: ModuleDef[]; suite?: boolean; home?: () => ReactNode }) {
  const ents = uniq(opts.modules)
  setRegistry(ents)
  initDB(opts.ns, ents)
  const suite = !!opts.suite
  if (CLOUD) return function App() {
    return (
      <BrowserRouter>
        <Boundary><CloudBoot>{(s) => <AuthProvider ns={opts.ns} email={s.email}><Gate mods={licensedMods(opts.modules, s.apps)} suite={suite} home={opts.home} /></AuthProvider>}</CloudBoot></Boundary>
      </BrowserRouter>
    )
  }
  return function App() {
    return (
      <BrowserRouter>
        <Boundary><LicenseGate app={appId(opts.ns)}><AuthProvider ns={opts.ns}><Gate mods={opts.modules} suite={suite} home={opts.home} /></AuthProvider></LicenseGate></Boundary>
      </BrowserRouter>
    )
  }
}
export { todayISO, daysBetween }

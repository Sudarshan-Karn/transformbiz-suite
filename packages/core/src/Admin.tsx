import { getBusinessUpi, setBusinessUpi, UPI_RE } from './paylink'
import { useState } from 'react'
import { Check, Download, Minus, Plus, Pencil, Trash2, RotateCcw } from 'lucide-react'
import type { Entity, Role, User } from './types'
import { removeUser, resetDB, saveUser, useRows, setSetting, useSetting } from './db'
import { CLOUD } from './cloud'
import { SELLER } from './util'
import { ROLES, ROLE_INFO, permsFor, useAuth } from './auth'
import { Avatar, Badge, Button, Drawer, Modal, PageHeader } from './ui'
import { cn, fmtTime } from './util'

const ROLE_TONE: Record<Role, any> = { owner: 'violet', manager: 'blue', staff: 'teal', viewer: 'slate' }

export function TeamPage({ entities }: { entities: Entity[] }) {
  const users = useRows('_users') as unknown as User[]
  const { user, isAdmin } = useAuth()
  const [tab, setTab] = useState<'team' | 'matrix'>('team')
  const [edit, setEdit] = useState<Partial<User> | null>(null)
  const [del, setDel] = useState<User | null>(null)
  const [err, setErr] = useState('')
  const submit = () => {
    if (!edit?.name?.trim() || !edit?.email?.trim()) return setErr('Name and email are required')
    const em = edit.email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return setErr('Enter a full email address')
    if (users.some((u) => u.id !== edit.id && String(u.email).trim().toLowerCase() === em)) return setErr('Someone on the team already has this email')
    if (CLOUD && edit.id === user?.id && (edit.role !== 'owner' || edit.active === false)) return setErr('You can’t remove your own Owner access. Make someone else Owner first, then ask them to change yours.')
    edit.email = em
    saveUser({ role: 'staff', title: '', ...edit }, user!.name); setEdit(null); setErr('')
  }
  return (
    <div className="fade-in">
      <PageHeader kicker="Administration" title="Team & roles" subtitle="Decide who can see, add, change and delete — module by module."
        actions={isAdmin ? <Button variant="primary" onClick={() => setEdit({ role: 'staff', active: true })}><Plus size={15} />{CLOUD ? 'Add member' : 'Invite member'}</Button> : <span className="border border-line2 px-3 py-1.5 text-[12.5px] text-mute">Only the Owner can change roles</span>} />
      <div className="mb-6 grid divide-line2 border-b border-line2 pb-5 sm:grid-cols-4 sm:divide-x">
        {ROLES.map((r) => (
          <div key={r} className="py-2 sm:px-6 sm:first:pl-0"><div className="flex items-baseline justify-between"><Badge value={ROLE_INFO[r].label} tone={ROLE_TONE[r]} /><span className="display text-[28px] font-semibold leading-none">{users.filter((u) => u.role === r && u.active).length}</span></div><p className="mt-2 text-[12.5px] leading-snug text-mute">{ROLE_INFO[r].desc}</p></div>
        ))}
      </div>
      <div className="card overflow-hidden">
        <div className="flex gap-0.5 border-b border-line px-3">
          {([['team', 'Team members'], ['matrix', 'Permission matrix']] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={cn('border-b-2 px-3 py-2.5 text-[13px]', tab === k ? 'border-accent font-semibold' : 'border-transparent text-mute hover:text-ink')}>{l}</button>)}
        </div>
        {tab === 'team' ? (
          <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Member</th><th>Role</th><th>Title</th><th>Status</th><th className="text-right">Actions</th></tr></thead><tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><div className="flex items-center gap-3"><Avatar name={u.name} /><div><p className="font-medium">{u.name}{u.id === user?.id && <span className="ml-2 text-[12px] font-normal text-accent-ink">you</span>}</p><p className="text-[12px] text-faint">{u.email}</p></div></div></td>
                <td><Badge value={ROLE_INFO[u.role].label} tone={ROLE_TONE[u.role]} /></td>
                <td className="text-mute">{u.title}</td>
                <td><Badge value={u.active ? 'Active' : 'Inactive'} /></td>
                <td className="text-right">{isAdmin && <div className="inline-flex gap-1"><button aria-label="Edit member" onClick={() => setEdit(u)} className="rounded p-1.5 text-faint hover:bg-paper hover:text-ink"><Pencil size={15} /></button>{u.id !== user?.id && <button aria-label="Remove member" onClick={() => setDel(u)} className="rounded p-1.5 text-faint hover:bg-red-50 hover:text-red-700"><Trash2 size={15} /></button>}</div>}</td>
              </tr>
            ))}
          </tbody></table></div>
        ) : (
          <div className="overflow-x-auto"><table className="tbl w-full"><thead><tr><th>Record type</th>{ROLES.map((r) => <th key={r} className="text-center">{ROLE_INFO[r].label}<span className="block text-[10px] font-normal normal-case tracking-normal text-faint">view · add · edit · delete</span></th>)}</tr></thead><tbody>
            {entities.map((e) => (
              <tr key={e.key}><td className="font-medium">{e.plural}</td>
                {ROLES.map((r) => { const p = permsFor(e, r); return <td key={r}><div className="flex justify-center gap-3">{(['view', 'create', 'edit', 'delete'] as const).map((a) => p.includes(a) ? <Check key={a} size={15} className="text-emerald-700" /> : <Minus key={a} size={15} className="text-line2" />)}</div></td> })}
              </tr>
            ))}
          </tbody></table></div>
        )}
      </div>
      <Drawer open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit member' : CLOUD ? 'Add a team member' : 'Invite a team member'} subtitle="Roles apply instantly across every module"
        footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={submit}>{edit?.id ? 'Save' : CLOUD ? 'Add' : 'Send invite'}</Button></>}>
        {edit && <div className="space-y-4">
          {CLOUD && <p className="border border-line2 bg-paper p-3 text-[12.5px] leading-snug text-mute">Use the person’s Google Workspace email. They sign in with that Google account at this same web address. No invite email is sent, so share the address with them yourself.</p>}
          {([['name', 'Full name'], ['email', 'Email'], ['title', 'Job title']] as const).map(([k, l]) => <div key={k}><label className="mb-1.5 block text-[12.5px] font-semibold">{l}</label><input className="input" value={(edit as any)[k] ?? ''} onChange={(ev) => setEdit({ ...edit, [k]: ev.target.value })} /></div>)}
          <div><label className="mb-1.5 block text-[12.5px] font-semibold">Role</label>
            <div className="grid gap-2">{ROLES.map((r) => <button key={r} onClick={() => setEdit({ ...edit, role: r })} className={cn('border p-3 text-left transition', edit.role === r ? 'border-ink bg-accent-soft' : 'border-line2 hover:border-ink')}><p className="text-[13.5px] font-semibold">{ROLE_INFO[r].label}</p><p className="text-[12.5px] text-mute">{ROLE_INFO[r].desc}</p></button>)}</div></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active !== false} onChange={(ev) => setEdit({ ...edit, active: ev.target.checked })} className="h-4 w-4 accent-[var(--accent)]" />Account active</label>
          {err && <p className="text-[13px] font-medium text-red-700">{err}</p>}
        </div>}
      </Drawer>
      <Modal open={!!del} onClose={() => setDel(null)} title="Remove team member?" footer={<><Button onClick={() => setDel(null)}>Cancel</Button><Button variant="danger" onClick={() => { removeUser(del!.id, user!.name); setDel(null) }}>Remove</Button></>}>
        <b className="text-ink">{del?.name}</b> will lose access immediately.
      </Modal>
    </div>
  )
}

export function ActivityPage() {
  const rows = useRows('_activity') as any[]
  const { user } = useAuth()
  const COL: Record<string, string> = { created: '#16a34a', updated: '#2563eb', deleted: '#dc2626', approved: '#7c3aed', rejected: '#dc2626' }
  return (
    <div className="fade-in">
      <PageHeader kicker="Administration" title="Audit trail" subtitle={CLOUD ? 'The latest 150 changes, approvals and deletions: who did it and when. Every entry ever made stays in your BigQuery.' : 'Every addition, change, approval and deletion: who did it and when.'}
        actions={CLOUD && user?.role === 'owner' ? <a className="btn" href="/api/activity/export" download><Download size={15} />Download full history</a> : undefined} />
      <div className="card divide-y divide-line">
        {rows.map((a) => (
          <div key={a.id} className="flex items-center gap-4 px-5 py-3">
            <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: COL[a.action] ?? '#98a2b3' }} />
            <Avatar name={a.user} size={26} />
            <p className="min-w-0 flex-1 text-[13.5px] text-mute"><b className="font-medium text-ink">{a.user}</b> {a.action} {a.entity?.toLowerCase()} <b className="font-medium text-ink">{a.label}</b></p>
            <span className="mono shrink-0 text-[12px] text-faint">{fmtTime(a.at)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

const COMPANY_FIELDS = [['name', 'Business name'], ['gstin', 'GSTIN'], ['address', 'Address on invoices'], ['state', 'State code (2 digits)'], ['email', 'Accounts email'], ['phone', 'Phone']] as const
type Company = Partial<Record<(typeof COMPANY_FIELDS)[number][0], string>>

export function SettingsPage() {
  const { user, isAdmin } = useAuth()
  const saved = useSetting<Company>('company')
  const [c, setC] = useState<Company>(() => ({ name: SELLER.name, gstin: SELLER.gstin, address: SELLER.address, state: SELLER.state, ...(saved ?? {}) }))
  const [ok, setOk] = useState(false)
  const [err, setErr] = useState('')
  const [confirm, setConfirm] = useState(false)
  const save = () => {
    const gst = (c.gstin ?? '').trim().toUpperCase()
    if (gst && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gst)) return setErr('A GSTIN has 15 characters, like 27ABCDE1234F1Z5.')
    const next = { ...c, gstin: gst, state: gst ? gst.slice(0, 2) : (c.state ?? '').trim() }
    setSetting('company', next, user!.name, 'Company profile')
    Object.assign(SELLER, Object.fromEntries(Object.entries(next).filter(([, v]) => typeof v === 'string' && v.trim())))
    setErr(''); setOk(true); setTimeout(() => setOk(false), 2000)
  }
  return (
    <div className="fade-in max-w-3xl">
      <PageHeader kicker="Administration" title="Settings" subtitle={CLOUD ? 'Company profile and where your data is kept.' : 'Company profile and demo controls.'} />
      <div className="card mb-5 p-6">
        <h3 className="display mb-4 text-[19px] font-semibold">Company profile</h3>
        <p className="-mt-2 mb-4 text-[13px] text-mute">Printed on invoices, quotations and payslips.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {COMPANY_FIELDS.map(([k, l]) => (
            <div key={k} className={k === 'address' ? 'sm:col-span-2' : ''}><label className="mb-1.5 block text-[12.5px] font-semibold">{l}</label><input className="input" value={c[k] ?? ''} disabled={!isAdmin} onChange={(e) => setC({ ...c, [k]: e.target.value })} /></div>
          ))}
        </div>
        {!isAdmin && <p className="mt-3 text-[12.5px] text-mute">Only the Owner can edit company settings.</p>}
        {err && <p className="mt-3 text-[12.5px] font-medium text-red-700">{err}</p>}
        {isAdmin && <div className="mt-4 flex items-center gap-3"><Button variant="primary" onClick={save}>Save changes</Button>{ok && <span className="text-[13px] font-medium text-emerald-700">Saved</span>}</div>}
      </div>
      <UpiCard canEdit={isAdmin} />
      {CLOUD ? (
        <div className="card p-6">
          <h3 className="display text-[19px] font-semibold">Your data</h3>
          <p className="mt-1 text-[13.5px] leading-relaxed text-mute">Every record is stored in BigQuery in your own Google Cloud project, in the data set <span className="mono">transformbiz</span>. You own it: you can query it, export it or back it up from the Google Cloud console at any time. TransformBiz does not receive a copy. Every change is kept with who made it and when, so nothing is lost when a record is edited or deleted.</p>
        </div>
      ) : <div className="card p-6">
        <h3 className="display text-[19px] font-semibold">Demo data</h3>
        <p className="mt-1 text-[13.5px] text-mute">This is a demo: changes last until you reload the page and are never saved. Reset any time to restore the original sample data.</p>
        <Button className="mt-4" onClick={() => setConfirm(true)} disabled={!isAdmin}><RotateCcw size={15} />Reset demo data</Button>
        {!isAdmin && <p className="mt-2 text-[12px] text-faint">Signed in as {user?.role}. Switch to Owner to reset.</p>}
      </div>}
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Reset all demo data?" footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" onClick={() => { resetDB(); setConfirm(false) }}>Reset</Button></>}>Everything you added or changed will be replaced with the original sample data.</Modal>
    </div>
  )
}

function UpiCard({ canEdit }: { canEdit: boolean }) {
  const { user } = useAuth()
  const [v, setV] = useState(getBusinessUpi())
  const [ok, setOk] = useState(false)
  const bad = !!v && !UPI_RE.test(v)
  return (
    <div className="card mb-5 p-6">
      <h3 className="display text-[19px] font-semibold">Payments by UPI</h3>
      <p className="mt-1 text-[13.5px] text-mute">Invoices with money due show a scan-to-pay QR and a UPI payment link for this ID, on screen and on the printed invoice.</p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[240px] flex-1"><label htmlFor="biz-upi" className="mb-1.5 block text-[12.5px] font-semibold">Business UPI ID</label><input id="biz-upi" className="input" placeholder="yourname@okhdfcbank" value={v} disabled={!canEdit} onChange={(e) => setV(e.target.value.trim())} /></div>
        {canEdit && <Button variant="primary" disabled={bad} onClick={() => { setBusinessUpi(v, user?.name); setOk(true); setTimeout(() => setOk(false), 2000) }}>Save</Button>}
        {ok && <span className="text-[13px] font-medium text-emerald-700">Saved</span>}
      </div>
      {bad && <p className="mt-2 text-[12px] font-medium text-red-700">A UPI ID looks like name@bank.</p>}
    </div>
  )
}
